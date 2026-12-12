-- Replace broad FOR ALL policies with explicit operation-specific ownership checks.
drop policy if exists shortcuts_manage_own on public.custom_shortcuts;
create policy shortcuts_select_own on public.custom_shortcuts for select to authenticated using ((select auth.uid()) = user_id);
create policy shortcuts_insert_own on public.custom_shortcuts for insert to authenticated with check ((select auth.uid()) = user_id);
create policy shortcuts_update_own on public.custom_shortcuts for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy shortcuts_delete_own on public.custom_shortcuts for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists conversion_jobs_manage_own on public.conversion_jobs;
create policy conversion_jobs_select_own on public.conversion_jobs for select to authenticated using ((select auth.uid()) = user_id);
create policy conversion_jobs_insert_own on public.conversion_jobs for insert to authenticated with check ((select auth.uid()) = user_id);
create policy conversion_jobs_update_own on public.conversion_jobs for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy conversion_jobs_delete_own on public.conversion_jobs for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists dictionary_manage_own on public.user_dictionary_entries;
create policy dictionary_select_own on public.user_dictionary_entries for select to authenticated using ((select auth.uid()) = user_id);
create policy dictionary_insert_own on public.user_dictionary_entries for insert to authenticated with check ((select auth.uid()) = user_id);
create policy dictionary_update_own on public.user_dictionary_entries for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy dictionary_delete_own on public.user_dictionary_entries for delete to authenticated using ((select auth.uid()) = user_id);

-- Persist failed username-login attempts across Edge Function isolates.
create table public.login_rate_limits (
  identifier_hash text primary key check (identifier_hash ~ '^[a-f0-9]{64}$'),
  failures integer not null default 0 check (failures between 0 and 1000),
  window_started timestamptz not null default now()
);
alter table public.login_rate_limits enable row level security;
revoke all on public.login_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on public.login_rate_limits to service_role;
create policy login_rate_limits_deny_all on public.login_rate_limits
as restrictive for all to public using (false) with check (false);

-- Only the server-side licensing function can call the privileged RPC. It
-- authenticates the caller first and then passes the verified user UUID.
drop function public.register_current_device(text, text);
create function public.register_current_device(
  p_user_id uuid,
  p_device_hash text,
  p_device_label text default 'Windows device'
)
returns table (allowed boolean, active_devices integer, allowed_devices integer, new_registration boolean)
language plpgsql security definer set search_path = '' as $$
declare
  current_limit integer;
  current_count integer;
  existing_device_id uuid;
begin
  if p_user_id is null then raise exception 'Authentication required'; end if;
  if p_device_hash !~ '^[a-f0-9]{64}$' then raise exception 'Invalid device identifier'; end if;
  if char_length(trim(p_device_label)) not between 1 and 80 then raise exception 'Invalid device label'; end if;
  select device_limit into current_limit from public.profiles where user_id = p_user_id for update;
  if current_limit is null then raise exception 'Account profile is unavailable'; end if;
  select id into existing_device_id from public.registered_devices where user_id = p_user_id and device_hash = p_device_hash and revoked_at is null;
  if existing_device_id is not null then
    update public.registered_devices set last_seen_at = now(), device_label = trim(p_device_label) where id = existing_device_id;
    select count(*)::integer into current_count from public.registered_devices where user_id = p_user_id and revoked_at is null;
    return query select true, current_count, current_limit, false;
    return;
  end if;
  select count(*)::integer into current_count from public.registered_devices where user_id = p_user_id and revoked_at is null;
  if current_count >= current_limit then return query select false, current_count, current_limit, false; return; end if;
  insert into public.registered_devices (user_id, device_hash, device_label)
  values (p_user_id, p_device_hash, trim(p_device_label))
  on conflict (user_id, device_hash) do update set revoked_at = null, last_seen_at = now(), device_label = excluded.device_label;
  return query select true, current_count + 1, current_limit, true;
end;
$$;
revoke execute on function public.register_current_device(uuid, text, text) from public, anon, authenticated;
grant execute on function public.register_current_device(uuid, text, text) to service_role;
