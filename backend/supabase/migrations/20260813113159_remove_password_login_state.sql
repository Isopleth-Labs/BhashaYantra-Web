-- The former username/password Edge Function is now a 410 compatibility
-- tombstone. Remove its server-only attempt ledger; native Supabase OTP send
-- and verification endpoints retain their platform rate limits.
drop table if exists public.login_rate_limits;
