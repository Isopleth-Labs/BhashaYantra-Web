-- Keep applied history intact. Registration uses the current profile under the
-- existing per-account lock and never reactivates a revoked installation.
create or replace function public.register_current_device(
  p_user_id uuid,
  p_device_hash text,
  p_device_label text default 'Windows device'
)
returns table (allowed boolean, active_devices integer, allowed_devices integer, new_registration boolean)
language plpgsql security definer set search_path = '' as $$
declare
  current_profile public.profiles%rowtype;
  current_count integer;
  existing_device_id uuid;
  existing_revoked_at timestamptz;
  current_access boolean;
begin
  if p_user_id is null then raise exception 'Authentication required'; end if;
  if p_device_hash is null or p_device_hash !~ '^[a-f0-9]{64}$' then raise exception 'Invalid device identifier'; end if;
  if p_device_label is null or char_length(trim(p_device_label)) not between 1 and 80 then raise exception 'Invalid device label'; end if;

  select * into current_profile from public.profiles where user_id = p_user_id for update;
  if not found then raise exception 'Account profile is unavailable'; end if;
  select count(*)::integer into current_count from public.registered_devices where user_id = p_user_id and revoked_at is null;
  current_access :=
    (current_profile.account_status = 'active' and current_profile.plan_tier in ('pro', 'institution') and current_profile.trial_ends_at is null)
    or (current_profile.account_status in ('active', 'trialing') and current_profile.trial_ends_at > now());
  -- A reduced allowance must not grandfather every previously registered seat.
  -- Fail closed until explicit server-side revocations resolve over-allocation.
  if not coalesce(current_access, false) or current_count > current_profile.device_limit then
    return query select false, current_count, current_profile.device_limit, false;
    return;
  end if;

  select id, revoked_at into existing_device_id, existing_revoked_at
  from public.registered_devices where user_id = p_user_id and device_hash = p_device_hash;
  if existing_device_id is not null then
    if existing_revoked_at is not null then
      return query select false, current_count, current_profile.device_limit, false;
      return;
    end if;
    update public.registered_devices set last_seen_at = now(), device_label = trim(p_device_label)
      where id = existing_device_id and revoked_at is null;
    return query select found, current_count, current_profile.device_limit, false;
    return;
  end if;
  if current_count >= current_profile.device_limit then
    return query select false, current_count, current_profile.device_limit, false;
    return;
  end if;
  insert into public.registered_devices (user_id, device_hash, device_label)
    values (p_user_id, p_device_hash, trim(p_device_label)) on conflict (user_id, device_hash) do nothing;
  if not found then
    return query select false, current_count, current_profile.device_limit, false;
    return;
  end if;
  return query select true, current_count + 1, current_profile.device_limit, true;
end;
$$;
revoke execute on function public.register_current_device(uuid, text, text) from public, anon, authenticated;
grant execute on function public.register_current_device(uuid, text, text) to service_role;
