-- Password and custom email-OTP authentication are both supported. This hook
-- only enriches JWTs with server-owned account data; it does not decide which
-- valid Supabase Auth method may issue the session.
create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  claims jsonb;
  claim_username text;
  claim_display_name text;
  claim_role public.account_workspace_role;
  claim_status public.account_status;
  claim_plan public.plan_tier;
  claim_trial_ends_at timestamptz;
  claim_device_limit integer;
begin
  select username, display_name, account_role, account_status, plan_tier, trial_ends_at, device_limit
  into claim_username, claim_display_name, claim_role, claim_status, claim_plan, claim_trial_ends_at, claim_device_limit
  from public.profiles
  where user_id = (event ->> 'user_id')::uuid;

  if claim_username is null then
    return jsonb_build_object(
      'error', jsonb_build_object('http_code', 403, 'message', 'Account profile is unavailable')
    );
  end if;

  claims := event -> 'claims';
  claims := jsonb_set(claims, '{username}', to_jsonb(claim_username));
  claims := jsonb_set(claims, '{display_name}', to_jsonb(coalesce(claim_display_name, '')));
  claims := jsonb_set(claims, '{account_role}', to_jsonb(claim_role::text));
  claims := jsonb_set(claims, '{account_status}', to_jsonb(claim_status::text));
  claims := jsonb_set(claims, '{plan_tier}', to_jsonb(claim_plan::text));
  claims := jsonb_set(claims, '{trial_ends_at}', coalesce(to_jsonb(claim_trial_ends_at), 'null'::jsonb));
  claims := jsonb_set(claims, '{device_limit}', to_jsonb(claim_device_limit));
  return jsonb_build_object('claims', claims);
end;
$$;

grant select (user_id, username, display_name, account_role, account_status, plan_tier, trial_ends_at, device_limit)
  on public.profiles to supabase_auth_admin;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook(jsonb) from public, anon, authenticated;
