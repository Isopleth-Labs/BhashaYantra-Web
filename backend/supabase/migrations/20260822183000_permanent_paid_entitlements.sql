create or replace function public.has_product_access()
returns boolean
language sql
stable
set search_path = ''
as $$
  select case
    when (select auth.jwt() ->> 'account_status') = 'active'
      and (select auth.jwt() ->> 'plan_tier') in ('pro', 'institution')
      and (select auth.jwt() ->> 'trial_ends_at') is null
      then true
    when (select auth.jwt() ->> 'account_status') in ('active', 'trialing')
      then coalesce(((select auth.jwt() ->> 'trial_ends_at')::timestamptz > now()), false)
    else false
  end;
$$;

comment on function public.has_product_access() is
  'Allows current dated entitlements and explicitly active, non-free permanent licences.';
