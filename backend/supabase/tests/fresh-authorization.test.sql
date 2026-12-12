begin;
select plan(30);

-- Synthetic users and all effects are transaction-local, never real accounts.
insert into auth.users (id, email, raw_user_meta_data) values
  ('f1111111-1111-4111-8111-111111111111', 'fresh-owner@example.invalid', '{"username":"fresh-owner-test","account_role":"student"}'),
  ('f2222222-2222-4222-8222-222222222222', 'fresh-other@example.invalid', '{"username":"fresh-other-test","account_role":"student"}');
update public.profiles set account_status = 'trialing', plan_tier = 'free', trial_ends_at = now() + interval '1 day', device_limit = 1
  where user_id in ('f1111111-1111-4111-8111-111111111111', 'f2222222-2222-4222-8222-222222222222');

select results_eq(
  $$select * from public.register_current_device('f1111111-1111-4111-8111-111111111111', repeat('a',64), 'Browser test')$$,
  $$values (true, 1, 1, true)$$,
  'a current trial can register its first installation');
select results_eq(
  $$select * from public.register_current_device('f1111111-1111-4111-8111-111111111111', repeat('a',64), 'Browser test')$$,
  $$values (true, 1, 1, false)$$,
  'an existing current installation does not consume another seat');
select results_eq(
  $$select * from public.register_current_device('f1111111-1111-4111-8111-111111111111', repeat('b',64), 'Browser test')$$,
  $$values (false, 1, 1, false)$$,
  'the atomic device limit still denies another installation');

update public.profiles set account_status = 'expired' where user_id = 'f1111111-1111-4111-8111-111111111111';
select is((select allowed from public.register_current_device('f1111111-1111-4111-8111-111111111111', repeat('a',64))), false,
  'current expired status overrides previously valid trial data');
select is((select allowed from public.register_current_device('f1111111-1111-4111-8111-111111111111', repeat('c',64))), false,
  'an expired account cannot register a new installation');
update public.profiles set account_status = 'suspended' where user_id = 'f1111111-1111-4111-8111-111111111111';
select is((select allowed from public.register_current_device('f1111111-1111-4111-8111-111111111111', repeat('a',64))), false,
  'current suspended status denies an existing installation');
update public.profiles set account_status = 'trialing', trial_started_at = now() - interval '2 days', trial_ends_at = now() - interval '1 second' where user_id = 'f1111111-1111-4111-8111-111111111111';
select is((select allowed from public.register_current_device('f1111111-1111-4111-8111-111111111111', repeat('a',64))), false,
  'an elapsed trial is denied using database time');
update public.profiles set account_status = 'active', plan_tier = 'pro', trial_ends_at = null where user_id = 'f1111111-1111-4111-8111-111111111111';
select is((select allowed from public.register_current_device('f1111111-1111-4111-8111-111111111111', repeat('a',64))), true,
  'the existing permanent active Pro contract remains allowed');
update public.profiles set plan_tier = 'free' where user_id = 'f1111111-1111-4111-8111-111111111111';
select is((select allowed from public.register_current_device('f1111111-1111-4111-8111-111111111111', repeat('a',64))), false,
  'an undated free account does not acquire permanent paid access');
update public.profiles set plan_tier = 'pro', trial_ends_at = now() - interval '1 second' where user_id = 'f1111111-1111-4111-8111-111111111111';
select is((select allowed from public.register_current_device('f1111111-1111-4111-8111-111111111111', repeat('a',64))), false,
  'a dated paid entitlement is denied after its existing deadline');
update public.profiles set account_status = 'trialing', trial_ends_at = null where user_id = 'f1111111-1111-4111-8111-111111111111';
select is((select allowed from public.register_current_device('f1111111-1111-4111-8111-111111111111', repeat('a',64))), false,
  'an undated trial does not become permanent access');

-- A synthetic downgrade account keeps this scenario independent of the owner
-- fixtures and lets the transaction roll every setup/change back at the end.
insert into auth.users (id, email, raw_user_meta_data) values
  ('f4444444-4444-4444-8444-444444444444', 'fresh-downgrade@example.invalid', '{"username":"fresh-downgrade-test","account_role":"student"}');
update public.profiles set account_status = 'active', plan_tier = 'pro', trial_ends_at = null, device_limit = 2
  where user_id = 'f4444444-4444-4444-8444-444444444444';
do $$begin
  perform * from public.register_current_device('f4444444-4444-4444-8444-444444444444', repeat('a',64));
  perform * from public.register_current_device('f4444444-4444-4444-8444-444444444444', repeat('b',64));
end$$;
update public.profiles set device_limit = 1 where user_id = 'f4444444-4444-4444-8444-444444444444';
select is((select allowed from public.register_current_device('f4444444-4444-4444-8444-444444444444', repeat('a',64))), false,
  'reducing the current allowance denies the first formerly valid installation');
select is((select allowed from public.register_current_device('f4444444-4444-4444-8444-444444444444', repeat('b',64))), false,
  'reducing the current allowance denies the second formerly valid installation');
select is((select allowed from public.register_current_device('f4444444-4444-4444-8444-444444444444', repeat('c',64))), false,
  'an overallocated account cannot register another installation');
update public.profiles set device_limit = 2 where user_id = 'f4444444-4444-4444-8444-444444444444';
select is((select allowed from public.register_current_device('f4444444-4444-4444-8444-444444444444', repeat('a',64))), true,
  'restoring the allowance restores a current eligible installation');
update public.profiles set device_limit = 1 where user_id = 'f4444444-4444-4444-8444-444444444444';
update public.registered_devices set revoked_at = now()
  where user_id = 'f4444444-4444-4444-8444-444444444444' and device_hash = repeat('b',64);
select is((select allowed from public.register_current_device('f4444444-4444-4444-8444-444444444444', repeat('a',64))), true,
  'explicit revocation of an excess seat restores the remaining eligible installation');
select is((select allowed from public.register_current_device('f4444444-4444-4444-8444-444444444444', repeat('b',64))), false,
  'resolving over-allocation never revives the revoked excess installation');

update public.profiles set account_status = 'active', plan_tier = 'pro', trial_ends_at = null where user_id = 'f1111111-1111-4111-8111-111111111111';
update public.registered_devices set revoked_at = now() where user_id = 'f1111111-1111-4111-8111-111111111111' and device_hash = repeat('a',64);
select results_eq(
  $$select * from public.register_current_device('f1111111-1111-4111-8111-111111111111', repeat('a',64), 'Browser test')$$,
  $$values (false, 0, 1, false)$$,
  'a revoked installation stays denied even with a free seat');
select ok((select revoked_at is not null from public.registered_devices where user_id = 'f1111111-1111-4111-8111-111111111111' and device_hash = repeat('a',64)),
  'registration never clears the revocation marker');
select results_eq(
  $$select * from public.register_current_device('f1111111-1111-4111-8111-111111111111', repeat('b',64), 'Browser test')$$,
  $$values (true, 1, 1, true)$$,
  'a different installation can use a genuinely available seat');
select results_eq(
  $$select * from public.register_current_device('f2222222-2222-4222-8222-222222222222', repeat('a',64), 'Other browser')$$,
  $$values (true, 1, 1, true)$$,
  'installation hashes remain scoped to their authenticated account');
select is((select count(*) from public.registered_devices where user_id = 'f1111111-1111-4111-8111-111111111111'), 2::bigint,
  'denied operations did not add device rows');
select throws_ok($$select * from public.register_current_device(null, repeat('a',64))$$, 'P0001', 'Authentication required',
  'the privileged RPC rejects a missing caller identity');
select throws_ok($$select * from public.register_current_device('f3333333-3333-4333-8333-333333333333', repeat('a',64))$$, 'P0001', 'Account profile is unavailable',
  'the privileged RPC rejects an unknown profile');
select throws_ok($$select * from public.register_current_device('f1111111-1111-4111-8111-111111111111', 'invalid')$$, 'P0001', 'Invalid device identifier',
  'invalid device identifiers cannot reach registration');

set local role anon;
select throws_ok($$select * from public.register_current_device('f1111111-1111-4111-8111-111111111111', repeat('b',64))$$, '42501', null,
  'anonymous clients cannot call the service-only registration RPC');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f1111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$select * from public.register_current_device('f1111111-1111-4111-8111-111111111111', repeat('b',64))$$, '42501', null,
  'authenticated clients cannot impersonate the privileged registration caller');
select is((select count(*) from public.registered_devices where user_id = 'f2222222-2222-4222-8222-222222222222'), 0::bigint,
  'owner RLS hides another account installation');
select is((select count(*) from public.registered_devices), 2::bigint,
  'the owner can inspect only its own current and revoked installation rows');
select throws_ok($$update public.profiles set account_status = 'active' where user_id = 'f1111111-1111-4111-8111-111111111111'$$, '42501', null,
  'an authenticated client cannot grant itself current account status');
reset role;

select * from finish();
rollback;
