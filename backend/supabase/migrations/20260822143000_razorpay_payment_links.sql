create table public.payment_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_code text not null check (plan_code in ('exam-30', 'exam-90', 'pro-annual')),
  provider text not null default 'razorpay' check (provider = 'razorpay'),
  provider_reference text unique,
  provider_link_id text unique,
  amount_paise integer not null check (amount_paise > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  duration_days integer not null check (duration_days in (30, 90, 365)),
  status text not null default 'created'
    check (status in ('created', 'link_created', 'paid', 'cancelled', 'expired', 'failed')),
  checkout_url text,
  paid_at timestamptz,
  entitlement_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index payment_orders_user_created_idx on public.payment_orders (user_id, created_at desc);
create index payment_orders_status_idx on public.payment_orders (status);

create table public.payment_events (
  provider_event_id text primary key,
  event_type text not null,
  payload_hash text not null,
  payment_order_id uuid references public.payment_orders(id) on delete set null,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

alter table public.payment_orders enable row level security;
alter table public.payment_events enable row level security;

create policy payment_orders_select_own
on public.payment_orders for select
to authenticated
using ((select auth.uid()) = user_id);

-- No client policy exists for payment_events. Only the service role can read or
-- write provider events, which intentionally makes the default RLS decision deny.
revoke insert, update, delete on public.payment_orders from anon, authenticated;
revoke all on public.payment_events from anon, authenticated;
grant select on public.payment_orders to authenticated;

create or replace function public.activate_paid_plan(
  p_order_id uuid,
  p_provider_link_id text,
  p_paid_at timestamptz
)
returns table (activated boolean, entitlement_expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_order public.payment_orders%rowtype;
  current_expiry timestamptz;
  next_expiry timestamptz;
begin
  if p_provider_link_id is null or length(p_provider_link_id) < 3 then
    raise exception 'invalid provider reference';
  end if;

  select * into target_order
  from public.payment_orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'payment order not found';
  end if;

  if target_order.provider_link_id is distinct from p_provider_link_id then
    raise exception 'provider reference mismatch';
  end if;

  if target_order.status = 'paid' then
    return query select false, target_order.entitlement_expires_at;
    return;
  end if;

  select trial_ends_at into current_expiry
  from public.profiles
  where user_id = target_order.user_id
  for update;

  next_expiry := greatest(now(), coalesce(current_expiry, now()))
    + make_interval(days => target_order.duration_days);

  update public.payment_orders
  set status = 'paid',
      paid_at = coalesce(p_paid_at, now()),
      entitlement_expires_at = next_expiry,
      updated_at = now()
  where id = target_order.id;

  update public.profiles
  set account_status = 'active',
      plan_tier = 'pro',
      trial_ends_at = next_expiry,
      device_limit = 1
  where user_id = target_order.user_id;

  if not found then
    raise exception 'account profile not found';
  end if;

  return query select true, next_expiry;
end;
$$;

revoke execute on function public.activate_paid_plan(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.activate_paid_plan(uuid, text, timestamptz) to service_role;

create or replace function public.has_product_access()
returns boolean
language sql
stable
set search_path = ''
as $$
  select (select auth.jwt() ->> 'account_status') in ('active', 'trialing')
    and coalesce(((select auth.jwt() ->> 'trial_ends_at')::timestamptz > now()), false);
$$;

revoke execute on function public.has_product_access() from public, anon;
grant execute on function public.has_product_access() to authenticated;

