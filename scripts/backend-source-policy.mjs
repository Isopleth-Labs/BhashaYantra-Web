// Review this fixed selection before adding backend source. A manifest supplied
// by a caller cannot grant publication rights to another file or local state.
export const backendSourcePaths = Object.freeze([
  'supabase/config.toml',
  'supabase/functions/_shared/authorization.ts',
  'supabase/functions/_shared/brevo-transport.ts',
  'supabase/functions/_shared/otp-cache.ts',
  'supabase/functions/_shared/payment.ts',
  'supabase/functions/_shared/rate-limit.ts',
  'supabase/functions/_shared/security.ts',
  'supabase/functions/_shared/turnstile.ts',
  'supabase/functions/account-me/index.ts',
  'supabase/functions/create-payment-link/index.ts',
  'supabase/functions/email-health/index.ts',
  'supabase/functions/keep-alive/index.ts',
  'supabase/functions/login-with-username/index.ts',
  'supabase/functions/payment-status/index.ts',
  'supabase/functions/razorpay-webhook/index.ts',
  'supabase/functions/register-device/index.ts',
  'supabase/functions/request-email-otp/index.ts',
  'supabase/functions/translate-text/index.ts',
  'supabase/functions/verify-email-otp/index.ts',
  'supabase/migrations/20260803092709_initial_schema.sql',
  'supabase/migrations/20260803093000_auth_rls.sql',
  'supabase/migrations/20260810141000_account_workspaces.sql',
  'supabase/migrations/20260810175500_auth_workspace_roles.sql',
  'supabase/migrations/20260811233000_jwt_trials_and_usernames.sql',
  'supabase/migrations/20260812013000_device_licensing.sql',
  'supabase/migrations/20260812023000_security_advisor_hardening.sql',
  'supabase/migrations/20260813105019_security_contract_hardening.sql',
  'supabase/migrations/20260813113054_retire_legacy_password_credentials.sql',
  'supabase/migrations/20260813113159_remove_password_login_state.sql',
  'supabase/migrations/20260813113337_enforce_passwordless_token_methods.sql',
  'supabase/migrations/20260813144624_enable_password_and_otp_login.sql',
  'supabase/migrations/20260822143000_razorpay_payment_links.sql',
  'supabase/migrations/20260822183000_permanent_paid_entitlements.sql',
  'supabase/migrations/20261107193000_fresh_entitlement_and_device_revocation.sql',
  'supabase/migrations/20261113090000_email_provider_health.sql',
  'supabase/migrations/20261206160000_arena_private_rooms.sql',
  'supabase/migrations/20261206170000_arena_challenge_agreement.sql',
  'supabase/migrations/20261224211500_protect_paid_renewals.sql',
  'supabase/migrations/20261228183000_protect_permanent_entitlements.sql',
  'supabase/migrations/20261228185500_payment_link_recovery.sql',
  'supabase/migrations/20261229170000_checkout_switch_recovery.sql',
  'supabase/migrations/20261229174000_checkout_order_recovery.sql',
  'supabase/migrations/meta/20260803092709_snapshot.json',
  'supabase/migrations/meta/_journal.json',
  'supabase/templates/confirmation.html',
  'supabase/templates/passwordless.html',
  'supabase/tests/fresh-authorization.test.sql',
  'supabase/tests/email-health.test.sql',
  'supabase/tests/rls.test.sql',
]);

export const webSourcePaths = Object.freeze([
  'supabase/functions/_shared/authorization.ts',
  'supabase/functions/_shared/brevo-transport.ts',
  'supabase/functions/_shared/turnstile.ts',
  'supabase/functions/email-health/index.ts',
  'supabase/migrations/20261107193000_fresh_entitlement_and_device_revocation.sql',
  'supabase/migrations/20261113090000_email_provider_health.sql',
  'supabase/migrations/20261206160000_arena_private_rooms.sql',
  'supabase/migrations/20261206170000_arena_challenge_agreement.sql',
  'supabase/migrations/20261224211500_protect_paid_renewals.sql',
  'supabase/migrations/20261228183000_protect_permanent_entitlements.sql',
  'supabase/migrations/20261228185500_payment_link_recovery.sql',
  'supabase/migrations/20261229170000_checkout_switch_recovery.sql',
  'supabase/migrations/20261229174000_checkout_order_recovery.sql',
  'supabase/tests/fresh-authorization.test.sql',
  'supabase/tests/email-health.test.sql',
]);

export const backendMetadataPaths = Object.freeze([
  'AGENTS.md', 'LICENSE.md', 'README.md', 'THIRD_PARTY_NOTICES.md',
  'provenance.json', 'runtime.d.ts', 'source-files.json', 'tsconfig.json',
]);
export const backendPublishPaths = Object.freeze([
  ...backendSourcePaths, ...backendMetadataPaths,
].map(relative => `backend/${relative}`).sort());
const reviewed = new Set(backendPublishPaths);

export function isReviewedBackendPath(relative) {
  return reviewed.has(relative);
}

export function isBackendPath(relative) {
  return /(^|\/)backend(?:\/|$)/i.test(relative.replaceAll('\\', '/'));
}
