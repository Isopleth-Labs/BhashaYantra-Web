-- Only a new checkout may reserve an order. Recovery is pinned to one existing
-- owner/plan pair, even if cancellation or settlement won the race.
-- Serialize reservations under the profile lock. Never take an order lock
-- while holding it: settlement locks in the opposite direction.
create or replace function public.reserve_payment_order(
  p_user uuid, p_plan text, p_amount integer, p_days integer,
  p_key uuid, p_cancel uuid, p_recover uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  account public.profiles%rowtype;
  item public.payment_orders%rowtype;
  fresh boolean := false;
begin
  select * into strict account from public.profiles where user_id=p_user for update;
  if num_nonnulls(p_key,p_cancel,p_recover)>1 then
    return '{"error":"CHECKOUT_CONFLICT"}';
  end if;
  if p_cancel is not null then
    select * into item from public.payment_orders where user_id=p_user and id=p_cancel;
    if not found then return '{"error":"ORDER_NOT_FOUND"}'; end if;
    if item.plan_code is distinct from p_plan or item.amount_paise is distinct from p_amount
       or item.duration_days is distinct from p_days or item.currency <> 'INR' then
      return '{"error":"CHECKOUT_CONFLICT"}';
    end if;
  else
    if account.account_status is null or account.plan_tier is null then
      raise exception 'Payment profile unavailable';
    end if;
    if account.account_status='active' and account.plan_tier in ('pro','institution') and account.trial_ends_at is null then
      if account.plan_tier='institution' then
        return '{"error":"ALREADY_PERMANENT_INSTITUTION"}';
      end if;
      return '{"error":"ALREADY_PERMANENT_PRO"}';
    end if;
    perform public.require_protected_activation();
    if p_recover is not null then
      select * into item from public.payment_orders where user_id=p_user and id=p_recover;
      if not found then return '{"error":"ORDER_NOT_FOUND"}'; end if;
    elsif p_key is not null then
      select * into item from public.payment_orders where user_id=p_user and checkout_key=p_key;
    end if;
    if item.id is null then
      -- Earlier clients send only a plan. Coalesce open checkouts, including
      -- ambiguous legacy failures. Age alone cannot prove nonpayment.
      select * into item from public.payment_orders where user_id=p_user and (
        status in ('created','link_created')
        or (status='failed' and provider_link_id is null)
        or (status='paid' and paid_at>now()-interval '10 minutes')
      ) order by created_at desc limit 1;
    end if;
    if item.id is null then
      item.id := gen_random_uuid();
      insert into public.payment_orders(id,user_id,plan_code,amount_paise,duration_days,provider_reference,checkout_key)
      values(item.id,p_user,p_plan,p_amount,p_days,'by_'||replace(item.id::text,'-',''),p_key)
      returning * into item;
      fresh := true;
    elsif item.plan_code <> p_plan and item.status in ('created','link_created','failed')
       and p_key is null and p_recover is null then
      -- Only an open order selected under p_user is eligible. The handler
      -- verifies the catalog and exposes only the order ID and original plan.
      return jsonb_build_object('error','PENDING_CHECKOUT','user_id',item.user_id,
        'id',item.id,'plan_code',item.plan_code,'amount_paise',item.amount_paise,
        'duration_days',item.duration_days,'currency',item.currency);
    elsif item.plan_code is distinct from p_plan or item.amount_paise is distinct from p_amount
       or item.duration_days is distinct from p_days or item.currency is distinct from 'INR'
       or (p_key is not null and item.checkout_key is distinct from p_key) then
      return '{"error":"CHECKOUT_CONFLICT"}';
    end if;
  end if;
  return jsonb_build_object('id',item.id,'user_id',item.user_id,'status',item.status,'fresh',fresh,
    'provider_reference',item.provider_reference,'provider_link_id',item.provider_link_id,
    'plan_code',item.plan_code,'duration_days',item.duration_days,'amount_paise',item.amount_paise,'currency',item.currency,
    'retry_create',item.status='created' and item.provider_reference is not null
      and item.provider_link_id is null and item.created_at < now()-interval '45 seconds');
end;
$$;

revoke all on function public.reserve_payment_order(uuid,text,integer,integer,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.reserve_payment_order(uuid,text,integer,integer,uuid,uuid,uuid) to service_role;

-- Preserve existing six-argument callers and their service-only grant.
create or replace function public.reserve_payment_order(
  p_user uuid, p_plan text, p_amount integer, p_days integer,
  p_key uuid, p_cancel uuid
) returns jsonb language sql security invoker set search_path = '' as $$
  select public.reserve_payment_order(p_user,p_plan,p_amount,p_days,p_key,p_cancel,null::uuid)
$$;
