-- BhashaYantra uses passwordless Email OTP. Existing beta password hashes are
-- replaced with high-entropy unknown credentials so the public password grant
-- cannot authenticate legacy accounts. Supabase sessions and OTP identities
-- remain intact.
update auth.users
set encrypted_password = extensions.crypt(
  encode(extensions.gen_random_bytes(48), 'hex'),
  extensions.gen_salt('bf', 12)
),
updated_at = now()
where encrypted_password is not null
  and encrypted_password <> '';
