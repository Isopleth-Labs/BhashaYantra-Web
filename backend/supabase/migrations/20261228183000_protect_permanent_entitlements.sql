-- Forward only. The preceding production reconciliation stays byte-for-byte intact.
-- A payment and the delivery of its benefit are separate facts. Keep the
-- original amount, currency, plan and days on the order pending resolution.
-- No inferred backfill, automatic refund or alteration of existing grants.
alter table public.payment_orders add column benefit_status text
  check (benefit_status is null or
    (status = 'paid' and benefit_status in ('applied','review_required','credited','refunded')));

-- Also protect direct/legacy order creation before provider I/O. A profile
-- can still change after reservation, so check again under lock at settlement.
create function public.check_paid_checkout_eligibility() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  permanent boolean;
begin
  select account_status = 'active' and plan_tier in ('pro','institution') and trial_ends_at is null
    into strict permanent from public.profiles where user_id = new.user_id for update;
  if permanent then
    raise exception 'Permanent account cannot start a dated checkout' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.check_paid_checkout_eligibility() from public, anon, authenticated;
create trigger check_paid_checkout_eligibility before insert on public.payment_orders
  for each row when (new.status in ('created','link_created'))
  execute function public.check_paid_checkout_eligibility();

-- profiles.device_limit is an independently administered server allowance.
-- The product term neither assigns seats nor revokes existing registrations.
CREATE OR REPLACE FUNCTION public.activate_paid_plan(p_order_id uuid, p_provider_link_id text, p_paid_at timestamp with time zone)
 RETURNS TABLE(activated boolean, entitlement_expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  target_order public.payment_orders%rowtype;
  current_expiry timestamptz;
  permanent_access boolean;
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

  select trial_ends_at,
      account_status is not distinct from 'active'
      and plan_tier in ('pro','institution')
      and trial_ends_at is null
  into current_expiry, permanent_access
  from public.profiles
  where user_id = target_order.user_id
  for update;

  if not found then
    raise exception 'account profile not found';
  end if;

  if not permanent_access then
    next_expiry := greatest(now(), coalesce(current_expiry, now()))
      + make_interval(days => target_order.duration_days);
  end if;

  update public.payment_orders
  set status = 'paid',
      paid_at = coalesce(p_paid_at, now()),
      benefit_status = case when permanent_access then 'review_required' else 'applied' end,
      entitlement_expires_at = next_expiry,
      updated_at = now()
  where id = target_order.id;

  if permanent_access then
    return query select false, null::timestamptz;
    return;
  end if;

  update public.profiles
  set account_status = 'active',
      plan_tier = 'pro',
      trial_ends_at = next_expiry
  where user_id = target_order.user_id;

  if not found then
    raise exception 'account profile not found';
  end if;

  return query select true, next_expiry;
end;
$function$;
revoke execute on function public.activate_paid_plan(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.activate_paid_plan(uuid, text, timestamptz) to service_role;
