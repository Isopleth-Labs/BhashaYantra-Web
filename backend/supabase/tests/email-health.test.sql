begin;
select plan(64);

-- Run only in the isolated local test database. All status/Vault fixtures and
-- queued HTTP are rolled back: pg_net cannot send an uncommitted request.
delete from public.email_provider_health;
delete from vault.secrets where name in (
  'bhashayantra_email_health_url', 'bhashayantra_email_health_secret'
);

select has_table('public', 'email_provider_health', 'the provider observation table exists');
select has_function('public', 'record_email_provider_health', array['text', 'integer'], 'the bounded status recording RPC exists');
select ok((select relrowsecurity from pg_catalog.pg_class where oid = 'public.email_provider_health'::regclass),
  'RLS is enabled on email health observations');
select policies_are('public', 'email_provider_health', array[]::text[], 'health observations have no client RLS policies');
select ok((select prosecdef from pg_catalog.pg_proc where oid = 'public.record_email_provider_health(text,integer)'::regprocedure),
  'the privileged recording function has its own security context');
select ok(has_function_privilege('service_role', 'public.record_email_provider_health(text,integer)', 'EXECUTE'),
  'the service role can record a provider observation');
select ok(not has_function_privilege('authenticated', 'public.record_email_provider_health(text,integer)', 'EXECUTE'),
  'authenticated callers cannot record arbitrary provider observations');
select ok(not has_function_privilege('anon', 'public.record_email_provider_health(text,integer)', 'EXECUTE'),
  'anonymous callers cannot record arbitrary provider observations');
select ok(has_table_privilege('service_role', 'public.email_provider_health', 'SELECT'), 'the service role can read observation status');
select ok(not has_table_privilege('service_role', 'public.email_provider_health', 'INSERT'), 'service direct insert is not granted');
select ok(not has_table_privilege('service_role', 'public.email_provider_health', 'UPDATE'), 'service direct update is not granted');
select ok(not has_table_privilege('service_role', 'public.email_provider_health', 'DELETE'), 'service direct delete is not granted');

set local role anon;
select throws_ok($$select * from public.email_provider_health$$, '42501', null, 'anonymous callers cannot read provider observations');
select throws_ok($$insert into public.email_provider_health(status,last_attempt_at) values ('unconfigured',now())$$, '42501', null,
  'anonymous callers cannot insert provider observations');
select throws_ok($$update public.email_provider_health set status = 'unconfigured'$$, '42501', null,
  'anonymous callers cannot update provider observations');
select throws_ok($$select public.record_email_provider_health('api-authenticated',200)$$, '42501', null,
  'anonymous callers cannot invoke the recording RPC');
reset role;

set local role authenticated;
select throws_ok($$select * from public.email_provider_health$$, '42501', null, 'authenticated callers cannot read provider observations');
select throws_ok($$insert into public.email_provider_health(status,last_attempt_at) values ('unconfigured',now())$$, '42501', null,
  'authenticated callers cannot insert provider observations');
select throws_ok($$update public.email_provider_health set status = 'unconfigured'$$, '42501', null,
  'authenticated callers cannot update provider observations');
select throws_ok($$select public.record_email_provider_health('api-authenticated',200)$$, '42501', null,
  'authenticated callers cannot invoke the recording RPC');
reset role;

set local role service_role;
select is((select count(*) from public.email_provider_health), 0::bigint, 'no successful or attempted check is invented on migration');
select throws_ok($$insert into public.email_provider_health(status,last_attempt_at) values ('unconfigured',now())$$, '42501', null,
  'the service role uses the validated RPC rather than direct inserts');
select throws_ok($$update public.email_provider_health set status = 'unconfigured'$$, '42501', null,
  'the service role cannot bypass validation with direct updates');
select throws_ok($$delete from public.email_provider_health$$, '42501', null,
  'the service role cannot erase the observation row directly');
select lives_ok($$select public.record_email_provider_health('api-authenticated',200)$$, 'a successful API authentication can be recorded');
select results_eq(
  $$select status,provider_http_status,last_provider_success_at = last_attempt_at,consecutive_failures from public.email_provider_health$$,
  $$values ('api-authenticated'::text,200,true,0)$$,
  'success stores only the status, HTTP code and database-generated success time');
reset role;

create temporary table email_health_previous_success on commit drop as
  select last_provider_success_at from public.email_provider_health;
grant select on table email_health_previous_success to service_role;

set local role service_role;
select lives_ok($$select public.record_email_provider_health('provider-rejected',401)$$, 'a provider rejection can be recorded');
select results_eq(
  $$select status,provider_http_status,consecutive_failures from public.email_provider_health$$,
  $$values ('provider-rejected'::text,401,1)$$,
  'a failed check stores its safe category and increments the failure count');
select is((select last_provider_success_at from public.email_provider_health),
  (select last_provider_success_at from pg_temp.email_health_previous_success), 'a failure preserves the previous actual provider success');
select lives_ok($$select public.record_email_provider_health('rate-limited',429)$$, 'provider rate limiting is a valid failure category');
select lives_ok($$select public.record_email_provider_health('unconfigured',null)$$, 'missing configuration does not invent an HTTP result');
select lives_ok($$select public.record_email_provider_health('limiter-unavailable',null)$$, 'a limiter outage does not invent an HTTP result');
select lives_ok($$select public.record_email_provider_health('network-error',null)$$, 'a network failure can be recorded without an HTTP result');
select results_eq(
  $$select status,provider_http_status,consecutive_failures from public.email_provider_health$$,
  $$values ('network-error'::text,null::integer,5)$$,
  'consecutive failed attempts accumulate independently of successful authentication');
select lives_ok($$select public.record_email_provider_health('api-authenticated',200)$$, 'a later successful API authentication can recover monitoring');
select ok((select status = 'api-authenticated' and provider_http_status = 200 and consecutive_failures = 0
    and last_provider_success_at = last_attempt_at
    and last_provider_success_at >= (select last_provider_success_at from pg_temp.email_health_previous_success)
  from public.email_provider_health), 'recovery advances success time and resets the failure count');
select is((select count(*) from public.email_provider_health), 1::bigint, 'repeated observations retain exactly one provider row');

select throws_ok($$select public.record_email_provider_health(null,200)$$, '22023', null, 'a null status is rejected');
select throws_ok($$select public.record_email_provider_health('delivered',200)$$, '22023', null, 'an unreviewed delivery claim is rejected');
select throws_ok($$select public.record_email_provider_health('api-authenticated',null)$$, '22023', null, 'success requires an actual HTTP200');
select throws_ok($$select public.record_email_provider_health('api-authenticated',201)$$, '22023', null, 'an unrelated success code cannot authenticate the account API');
select throws_ok($$select public.record_email_provider_health('network-error',200)$$, '22023', null, 'a failure category cannot carry a successful account API code');
select throws_ok($$select public.record_email_provider_health('provider-rejected',99)$$, '22023', null, 'HTTP codes below the valid range are rejected');
select throws_ok($$select public.record_email_provider_health('provider-rejected',600)$$, '22023', null, 'HTTP codes above the valid range are rejected');
select results_eq(
  $$select status,provider_http_status,consecutive_failures from public.email_provider_health$$,
  $$values ('api-authenticated'::text,200,0)$$,
  'rejected recording attempts cannot alter the last valid observation');
reset role;

select throws_ok($$insert into public.email_provider_health(provider,status,last_attempt_at) values ('other-provider','unconfigured',now())$$,
  '23514', null, 'the singleton cannot grow arbitrary provider or account rows');
select throws_ok($$update public.email_provider_health set status = 'network-error'$$, '23514', null,
  'table constraints also reject a contradictory API success state');
select throws_ok($$update public.email_provider_health set consecutive_failures = -1$$, '23514', null,
  'failure counts cannot become negative');
select throws_ok($$update public.email_provider_health set status = 'network-error',provider_http_status = 700$$, '23514', null,
  'table constraints reject out-of-range HTTP status values');

select has_function('public', 'dispatch_email_health_check', array[]::text[], 'the administrative dispatch function exists');
select ok(not has_function_privilege('service_role', 'public.dispatch_email_health_check()', 'EXECUTE'),
  'service callers cannot enqueue arbitrary scheduler checks');
select ok(not has_function_privilege('anon', 'public.dispatch_email_health_check()', 'EXECUTE'),
  'anonymous callers cannot invoke the administrative dispatcher');
select ok(not has_function_privilege('authenticated', 'public.dispatch_email_health_check()', 'EXECUTE'),
  'authenticated callers cannot invoke the administrative dispatcher');
set local role service_role;
select throws_ok($$select public.dispatch_email_health_check()$$, '42501', null, 'the service role cannot bypass the Cron-only dispatch boundary');
reset role;
set local role anon;
select throws_ok($$select public.dispatch_email_health_check()$$, '42501', null, 'anonymous dispatch is denied before Vault access');
reset role;
set local role authenticated;
select throws_ok($$select public.dispatch_email_health_check()$$, '42501', null, 'authenticated dispatch is denied before Vault access');
reset role;

select throws_ok($$select public.dispatch_email_health_check()$$, 'P0001', 'Email health scheduler configuration is unavailable',
  'missing Vault configuration does not enqueue HTTP');
do $$begin perform vault.create_secret(repeat('x',40), 'bhashayantra_email_health_secret'); end$$;
select throws_ok($$select public.dispatch_email_health_check()$$, 'P0001', 'Email health scheduler configuration is unavailable',
  'a missing target URL remains closed even when a synthetic secret exists');
do $$begin perform vault.create_secret('https://example.invalid/functions/v1/email-health', 'bhashayantra_email_health_url'); end$$;
select throws_ok($$select public.dispatch_email_health_check()$$, 'P0001', 'Email health scheduler configuration is unavailable',
  'an unrelated host is rejected before HTTP enqueue');
do $$begin
  perform vault.update_secret((select id from vault.secrets where name = 'bhashayantra_email_health_url'),
    'https://' || repeat('x',20) || '.supabase.co/functions/v1/email-health');
  perform vault.update_secret((select id from vault.secrets where name = 'bhashayantra_email_health_secret'), 'short-synthetic');
end$$;
select throws_ok($$select public.dispatch_email_health_check()$$, 'P0001', 'Email health scheduler configuration is unavailable',
  'a short scheduler secret is rejected before HTTP enqueue');
do $$begin
  perform vault.update_secret((select id from vault.secrets where name = 'bhashayantra_email_health_secret'), repeat('x',40));
  perform public.record_email_provider_health('network-error',null);
end$$;
select lives_ok($$create temporary table email_health_dispatch_result on commit drop as
  select public.dispatch_email_health_check() as request_id$$, 'valid synthetic configuration enqueues a transaction-local request');
select is((select count(*) from net.http_request_queue where id = (select request_id from pg_temp.email_health_dispatch_result)),
  1::bigint, 'the dispatcher returns the actual queued request identifier');
select results_eq(
  $$select url,headers ->> 'Content-Type',headers ->> 'x-email-health-secret',
    pg_catalog.convert_from(body,'UTF8')::jsonb,timeout_milliseconds
    from net.http_request_queue where id = (select request_id from pg_temp.email_health_dispatch_result)$$,
  $$values ('https://' || repeat('x',20) || '.supabase.co/functions/v1/email-health',
    'application/json'::text,repeat('x',40),'{}'::jsonb,60000)$$,
  'only the fixed empty request, Vault header and bounded timeout are queued');
select results_eq(
  $$select status,provider_http_status,consecutive_failures from public.email_provider_health$$,
  $$values ('network-error'::text,null::integer,1)$$,
  'a successful enqueue never masquerades as successful provider authentication');

select * from finish();
rollback;
