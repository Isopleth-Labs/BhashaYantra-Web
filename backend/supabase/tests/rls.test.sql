begin;
select plan(32);

select has_table('public', 'profiles', 'profiles table exists');
select has_table('public', 'keyboard_layouts', 'keyboard layouts table exists');
select has_table('public', 'conversion_jobs', 'conversion jobs table exists');
select has_table('public', 'practice_attempts', 'practice attempts table exists');
select has_table('public', 'institutions', 'institutions table exists');
select has_table('public', 'institution_members', 'institution members table exists');
select has_table('public', 'student_profiles', 'student profiles table exists');
select has_column('public', 'profiles', 'username', 'profiles include a unique login username');
select has_column('public', 'profiles', 'login_email', 'profiles include a server-managed username lookup address');
select has_column('public', 'profiles', 'account_status', 'profiles include server-managed account status');
select has_column('public', 'profiles', 'trial_ends_at', 'profiles include trial expiry');
select has_column('public', 'profiles', 'device_limit', 'profiles include a server-managed device allowance');
select has_table('public', 'registered_devices', 'registered devices table exists');
select has_table('public', 'payment_orders', 'payment orders table exists');
select has_table('public', 'payment_events', 'payment event ledger exists');
select has_function('public', 'custom_access_token_hook', array['jsonb'], 'JWT custom-claims hook exists');
select has_function('public', 'has_product_access', array[]::text[], 'JWT entitlement helper exists');
select has_function('public', 'activate_paid_plan', array['uuid', 'text', 'timestamp with time zone'], 'server-only paid-plan activation exists');
select has_function('public', 'register_current_device', array['uuid', 'text', 'text'], 'server-only atomic device registration function exists');
select has_function('private', 'handle_new_user', array[]::text[], 'signup trigger is outside the exposed API schema');
select has_function('private', 'is_institution_owner', array['uuid'], 'institute owner helper is private');
select has_function('private', 'is_active_institution_member', array['uuid', 'uuid'], 'membership helper is private');

select policies_are(
  'public',
  'registered_devices',
  array['registered_devices_read_own'],
  'users can only read their own registered devices'
);

select policies_are(
  'public',
  'payment_orders',
  array['payment_orders_select_own'],
  'payment orders are visible only to their owner'
);

select policies_are(
  'public',
  'payment_events',
  array[]::text[],
  'payment events expose no client policy'
);

select policies_are(
  'public',
  'profiles',
  array['profiles_auth_hook_read', 'profiles_select_own', 'profiles_update_own'],
  'profiles exposes owner policies plus the isolated Auth hook policy'
);

select policies_are(
  'public',
  'institutions',
  array['institutions_create_own', 'institutions_delete_owner', 'institutions_read_membership', 'institutions_update_owner'],
  'institutions are member-readable and owner-managed'
);

select policies_are(
  'public',
  'institution_members',
  array[
    'institution_members_delete_owner',
    'institution_members_insert_owner',
    'institution_members_select',
    'institution_members_update_owner'
  ],
  'institution membership is owner managed'
);

select policies_are(
  'public',
  'student_profiles',
  array[
    'student_profiles_delete_own',
    'student_profiles_insert_own',
    'student_profiles_select',
    'student_profiles_update_own'
  ],
  'student profiles are private except verified institute reporting'
);

select policies_are(
  'public',
  'keyboard_layouts',
  array[
    'layouts_delete_own',
    'layouts_insert_own',
    'layouts_select_system_or_own',
    'layouts_update_own'
  ],
  'keyboard layouts has system-read and owner-write policies'
);

select policies_are(
  'public',
  'conversion_jobs',
  array['conversion_jobs_delete_own', 'conversion_jobs_insert_own', 'conversion_jobs_select_own', 'conversion_jobs_update_own'],
  'conversion history is owner-scoped'
);

select policies_are(
  'public',
  'user_dictionary_entries',
  array['dictionary_delete_own', 'dictionary_insert_own', 'dictionary_select_own', 'dictionary_update_own'],
  'dictionary entries are owner-scoped'
);

select * from finish();
rollback;
