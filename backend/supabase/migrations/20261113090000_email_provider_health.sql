-- Provider authentication maintenance is distinct from SMTP/email delivery.
-- No credential, account response, recipient or message content is stored here.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;

create table public.email_provider_health (
  provider text primary key default 'brevo-api'
    constraint email_provider_health_provider_check check (provider = 'brevo-api'),
  status text not null
    constraint email_provider_health_status_check check (status in (
      'api-authenticated', 'unconfigured', 'provider-rejected',
      'rate-limited', 'network-error', 'limiter-unavailable'
    )),
  last_attempt_at timestamptz not null,
  last_provider_success_at timestamptz,
  provider_http_status integer
    constraint email_provider_health_http_status_check
      check (provider_http_status between 100 and 599),
  consecutive_failures integer not null default 0
    constraint email_provider_health_failure_count_check check (consecutive_failures >= 0),
  constraint email_provider_health_success_check check (
    (status = 'api-authenticated') = (provider_http_status is not distinct from 200)
  )
);

alter table public.email_provider_health enable row level security;
revoke all on table public.email_provider_health from public, anon, authenticated, service_role;
grant select on table public.email_provider_health to service_role;

comment on table public.email_provider_health is
  'Service-only singleton API-authentication observations; not SMTP activity or inbox-delivery proof.';

create function public.record_email_provider_health(p_status text, p_http_status integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempted_at timestamptz := pg_catalog.statement_timestamp();
begin
  if p_status is null or p_status not in (
    'api-authenticated', 'unconfigured', 'provider-rejected',
    'rate-limited', 'network-error', 'limiter-unavailable'
  ) then
    raise exception using errcode = '22023', message = 'Invalid email health status';
  end if;
  if p_http_status is not null and (p_http_status < 100 or p_http_status > 599) then
    raise exception using errcode = '22023', message = 'Invalid email health HTTP status';
  end if;
  if (p_status = 'api-authenticated') <> (p_http_status is not distinct from 200) then
    raise exception using errcode = '22023', message = 'Invalid email health success state';
  end if;

  insert into public.email_provider_health as health (
    provider, status, last_attempt_at, last_provider_success_at,
    provider_http_status, consecutive_failures
  ) values (
    'brevo-api', p_status, attempted_at,
    case when p_status = 'api-authenticated' then attempted_at else null end,
    p_http_status, case when p_status = 'api-authenticated' then 0 else 1 end
  )
  on conflict (provider) do update set
    status = excluded.status,
    last_attempt_at = excluded.last_attempt_at,
    last_provider_success_at = case
      when excluded.status = 'api-authenticated' then excluded.last_provider_success_at
      else health.last_provider_success_at
    end,
    provider_http_status = excluded.provider_http_status,
    consecutive_failures = case
      when excluded.status = 'api-authenticated' then 0
      else least(health.consecutive_failures::bigint + 1, 2147483647)::integer
    end;
end;
$$;

alter function public.record_email_provider_health(text, integer) owner to postgres;
revoke all on function public.record_email_provider_health(text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.record_email_provider_health(text, integer) to service_role;

-- This function only enqueues HTTP. A successful enqueue is not a healthy
-- provider check; email-health records the actual provider observation later.
create function public.dispatch_email_health_check()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  url_count bigint;
  secret_count bigint;
  target_url text;
  request_secret text;
  request_id bigint;
begin
  select count(*), max(decrypted_secret)
    into url_count, target_url
    from vault.decrypted_secrets
    where name = 'bhashayantra_email_health_url';
  select count(*), max(decrypted_secret)
    into secret_count, request_secret
    from vault.decrypted_secrets
    where name = 'bhashayantra_email_health_secret';

  if url_count <> 1 or secret_count <> 1
    or target_url is null
    or target_url !~ '^https://[a-z0-9]{20}\.supabase\.co/functions/v1/email-health$'
    or request_secret is null or pg_catalog.length(request_secret) < 32 then
    raise exception using errcode = 'P0001', message = 'Email health scheduler configuration is unavailable';
  end if;

  select net.http_post(
    url := target_url,
    headers := pg_catalog.jsonb_build_object(
      'Content-Type', 'application/json',
      'x-email-health-secret', request_secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  ) into request_id;
  if request_id is null or request_id < 1 then
    raise exception using errcode = 'P0001', message = 'Email health request could not be queued';
  end if;
  return request_id;
end;
$$;

alter function public.dispatch_email_health_check() owner to postgres;
revoke all on function public.dispatch_email_health_check()
  from public, anon, authenticated, service_role;

comment on function public.dispatch_email_health_check() is
  'Administrative scheduler dispatch using Vault values; returns an HTTP queue ID, never provider-health success.';
