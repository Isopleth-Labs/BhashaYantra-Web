-- Forward only. Do not replace activate_paid_plan. Fail closed on the older
-- function definitions that lack permanent-tier and benefit protection.
create function public.require_protected_activation() returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc p
    where p.oid = 'public.activate_paid_plan(uuid,text,timestamptz)'::regprocedure
      and p.prosecdef and p.proconfig @> array['search_path=""']
      and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') =
        'effccd774f2744888220d95f79f9ce8a7834146b0b237b5d20f457e2906494a2'
      and has_function_privilege('service_role',p.oid,'EXECUTE')
      and not has_function_privilege('anon',p.oid,'EXECUTE')
      and not has_function_privilege('authenticated',p.oid,'EXECUTE')
  ) then
    raise exception 'Protected activation prerequisite missing';
  end if;
end;
$$;

alter table public.payment_orders add column checkout_key uuid;
create unique index payment_orders_user_checkout_key
  on public.payment_orders(user_id,checkout_key) where checkout_key is not null;

-- Serialize reservations under the profile lock. Never take an order lock
-- while holding it: settlement locks in the opposite direction.
create function public.reserve_payment_order(
  p_user uuid, p_plan text, p_amount integer, p_days integer,
  p_key uuid, p_cancel uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  account public.profiles%rowtype;
  item public.payment_orders%rowtype;
  fresh boolean := false;
begin
  select * into strict account from public.profiles where user_id=p_user for update;
  if p_cancel is not null then
    select * into item from public.payment_orders where user_id=p_user and id=p_cancel;
    if not found then return '{"error":"ORDER_NOT_FOUND"}'; end if;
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
    if p_key is not null then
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
    elsif item.plan_code is distinct from p_plan or item.amount_paise is distinct from p_amount
       or item.duration_days is distinct from p_days or item.status='paid'
       or (p_key is not null and item.checkout_key is distinct from p_key) then
      return '{"error":"CHECKOUT_CONFLICT"}';
    end if;
  end if;
  return jsonb_build_object('id',item.id,'status',item.status,'fresh',fresh,
    'provider_reference',item.provider_reference,'provider_link_id',item.provider_link_id,
    'plan_code',item.plan_code,'amount_paise',item.amount_paise,'currency',item.currency,
    'retry_create',item.status='created' and item.provider_reference is not null
      and item.provider_link_id is null and item.created_at < now()-interval '45 seconds');
end;
$$;

-- A provider read can bind a link but cannot grant access. Only the signed
-- webhook path supplies a reserved event. Settlement and event completion
-- commit together even if the caller loses the database response.
create function public.reconcile_payment_link(
  p_reference text, p_link text, p_status text, p_amount integer, p_currency text,
  p_paid integer, p_notes jsonb, p_url text, p_event text, p_hash text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  receipt public.payment_events%rowtype;
  item public.payment_orders%rowtype;
begin
  if p_reference is null or p_reference !~ '^by_[0-9a-f]{32}$'
     or p_link is null or p_link !~ '^plink_[A-Za-z0-9]+$'
     or p_status is null or p_status not in ('created','paid','cancelled','expired') then
    return '{"error":"INVALID_LINK"}';
  end if;
  if p_event is not null then
    select * into strict receipt from public.payment_events where provider_event_id=p_event for update;
    if receipt.payload_hash is distinct from p_hash or receipt.event_type is distinct from ('payment_link.'||p_status)
       or p_status='created' then return '{"error":"EVENT_MISMATCH"}'; end if;
    if receipt.processed_at is not null then return '{"duplicate":true}'; end if;
  end if;
  select * into strict item from public.payment_orders
    where id=substr(p_reference,4)::uuid for update;
  if item.provider <> 'razorpay' or item.currency <> 'INR'
     or item.currency is distinct from p_currency or item.amount_paise is distinct from p_amount
     or (p_status='paid' and p_paid is distinct from item.amount_paise)
     or (p_status<>'paid' and p_paid is distinct from 0)
     or (item.provider_reference is not null and item.provider_reference<>p_reference)
     or (item.provider_link_id is not null and item.provider_link_id<>p_link)
     or ((item.provider_link_id is null or p_event is null or p_notes is not null) and (
          p_notes->>'order_id' is distinct from item.id::text
       or p_notes->>'user_id' is distinct from item.user_id::text
       or p_notes->>'plan_code' is distinct from item.plan_code)) then
    return '{"error":"ORDER_MISMATCH"}';
  end if;
  if item.status <> 'paid' then
    if item.status in ('cancelled','expired') and item.status<>p_status then
      return '{"error":"TERMINAL_CONFLICT"}';
    end if;
    update public.payment_orders set provider_reference=p_reference,provider_link_id=p_link,
      status=case when p_status in ('cancelled','expired') then p_status else 'link_created' end,
      checkout_url=case when p_status='created' then p_url end, updated_at=now()
      where id=item.id returning * into item;
    if p_status='paid' and p_event is not null then
      perform public.require_protected_activation();
      perform public.activate_paid_plan(item.id,p_link,now());
      select * into strict item from public.payment_orders where id=item.id;
      if item.status<>'paid' or item.benefit_status is null
         or item.benefit_status not in ('applied','review_required') then
        raise exception 'Unconfirmed settlement disposition';
      end if;
    end if;
  end if;
  if p_event is not null then
    update public.payment_events set payment_order_id=item.id,processed_at=now() where provider_event_id=p_event;
  end if;
  return jsonb_build_object('id',item.id,'status',item.status,'link',item.provider_link_id,
    'benefit_status',item.benefit_status);
end;
$$;

revoke all on function public.require_protected_activation() from public, anon, authenticated;
revoke all on function public.reserve_payment_order(uuid,text,integer,integer,uuid,uuid) from public, anon, authenticated;
revoke all on function public.reconcile_payment_link(text,text,text,integer,text,integer,jsonb,text,text,text) from public, anon, authenticated;
grant execute on function public.reserve_payment_order(uuid,text,integer,integer,uuid,uuid) to service_role;
grant execute on function public.reconcile_payment_link(text,text,text,integer,text,integer,jsonb,text,text,text) to service_role;
