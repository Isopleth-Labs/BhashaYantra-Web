# Turnstile for isolated V2 authentication

This branch is for review. Do not publish it to V1 or use it as a standalone replacement for a hosted authentication bundle. An existing cloud client without both public site keys cannot start a new sign-in with this build. Existing session hydration, device checks and OTP verification do not consume Turnstile tokens.

## Trust boundaries

| Journey | Browser action | Enforcing service |
| --- | --- | --- |
| Password | `password` | Supabase Auth, with Turnstile enabled in the isolated project |
| Sign in by email | `otp_sign_in` | `request-email-otp` |
| Create account | `otp_signup` | `request-email-otp` |
| Password recovery | `otp_recovery` | `request-email-otp` |

Every resend requires a fresh proof for the original intent. Password sign-in forwards the proof through the SDK's `options.captchaToken`. The password grant remains directly reachable. The client cannot enforce it. Supabase must reject missing or invalid proofs even on direct requests. Supabase's native verifier does not expose a per-action comparison to this application. Use an Auth-only widget restricted to the exact V2 host, separate from the OTP widget. Do not claim exact action checking on native grants. If independent action checking on those grants is required, keep release blocked until the provider can enforce it.

For custom OTP the server compares the returned hostname, action and challenge time. It rejects missing, malformed, future, expired and replayed proofs before generating a challenge. A single atomic, 300-second claim on the token digest covers concurrent requests across recipients. A rejected proof returns 403. Unavailable verification or a failed claim store returns 503. Neither sends mail. After an interruption obtain a new proof. Never reuse a token or switch off verification on error. Keep existing OTP counters, storage acknowledgement, email limits, role validation, session checks and device enforcement.

## Preparation for an independently authorized V2 window

1. Verify the isolated project name and ID, Worker, expected hostname and current release hashes. Save the previous frontend, static headers, Worker policies, function with its helpers and Auth configuration. Keep rollback material private. Stop on drift or missing rollback evidence.
2. Use two distinct managed widgets restricted to that V2 hostname. Only `VITE_TURNSTILE_AUTH_SITE_KEY` and `VITE_TURNSTILE_OTP_SITE_KEY` belong in the browser alongside existing public project configuration. Run `npm run workstation:preflight` offline with those public values. Never put a secret, proof or response payload in client configuration, telemetry, source control or review evidence.
3. Reserve the Auth widget secret exclusively for Supabase Auth CAPTCHA settings. Supply the separate OTP secret as `TURNSTILE_SECRET_KEY` in isolated Edge Function secrets. Set `TURNSTILE_EXPECTED_HOSTNAME` to the canonical lowercase hostname without scheme or path. Check that the V2 allowed origin is exactly HTTPS on that hostname. Do not change mail or cache providers.
4. Apply only the shared verifier and the request gate to the V2 handler, before its recipient check and challenge creation. Retain the V2 recipient restrictions, mail transport and atomic cache adapter. Do not replace the private V2 helpers with repository defaults.
5. During private V2 packaging call `prepareV2Headers(policies, headers)` from `scripts/v2-turnstile-csp.mjs` with the existing Worker policy map and LF static header text. Use both returned values. Only the Workstation document needs `https://challenges.cloudflare.com` in script-src and frame-src. Stop on policy drift. Preserve parent framing restrictions, HSTS and the rest of the CSP.
6. Keep V2 restricted during transition. After preparing the compatible frontend and function, coordinate their release with native Turnstile enforcement in **V2 only**. Do not enable native enforcement ahead of compatible clients. Never promote this change through an ordinary production build.

## Acceptance and rollback

Run `npm run backend:test`, `npm run workstation:check`, `node --test scripts/security-headers.test.mjs` and the normal repository build and security gates locally. These use synthetic inputs. They cannot certify hosted enforcement.

For later authorized acceptance use isolated QA only. Require rejection without a proof for native password and any enabled native registration or recovery routes. Confirm password login, the three OTP intents, resend, one-time verification, refresh and device enforcement. Check invalid, cross-widget, wrong-action, stale and replayed OTP proofs, including concurrent delivery, with a controlled mail sink. Verify no challenge or email on failure. Check the real iframe, Tab order, Cancel, Escape, focus return and narrow portrait and landscape layouts. Record sanitized outcomes only.

Stop on an unprotected route, unexpected delivery, authentication or recovery failure, duplicate consumption, provider outage, CSP failure or credential disclosure. Keep V2 restricted. Restore the matched prior V2 function, frontend and header snapshots and prior native Auth settings together under rollback authorization. Restore only changed V2 configuration, verify hashes and original access controls, then reopen only after acceptance. Do not clear counters, compatibility-test with V1 accounts or disable protection as a fallback.

References include [Cloudflare Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/), [Turnstile CSP](https://developers.cloudflare.com/turnstile/reference/content-security-policy/) and [Supabase CAPTCHA](https://supabase.com/docs/guides/auth/auth-captcha).
