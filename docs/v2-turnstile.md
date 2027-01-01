# Turnstile for isolated V2 authentication

This branch is for V2 review only. Keep V1 on its separately approved frontend and handler. An offline build has no public cloud inputs or release settings and cannot serve as a connected release. Existing session hydration, device checks and OTP verification do not consume Turnstile tokens.

## Connected build gate

Use a protected V2 release environment. Supply `BHASHAYANTRA_AUTH_TARGET=v2`, the canonical HTTPS `BHASHAYANTRA_WEB_ORIGIN` without a trailing slash, and a separately approved `BHASHAYANTRA_V2_AUTH_MANIFEST` through the build process. Keep those fields outside the browser environment. Vite and the offline preflight both check the same manifest. A preflight origin override must also match.

Independently verify the target Worker, Supabase project URL and publishable key, and the two managed widgets with their assigned roles and hostname. Set `BHASHAYANTRA_CAPTCHA_ORIGIN` to a separate canonical HTTPS origin reserved exclusively for challenges. Record exactly seven public fields in a JSON object with keys `target` (value `v2`), `origin`, `captchaOrigin`, `supabaseOrigin`, `publishableKey`, `authSiteKey` and `otpSiteKey`. Use neither secret key. Keep the manifest with the protected release record, separate from the Vite inputs. Never derive it from the current build inputs at build time. A change of project, origin or widget requires a new review. This detects configuration drift. A compromised build environment or incorrect provider settings still need independent controls.

## Isolated static origin

Use an assets-only Cloudflare Workers site on the existing Free account. Reserve a fresh hostname with no application routes, cookies shared with the app, prior service workers, analytics, bindings or secrets. Do not serve these files under a path on the app host. Verify both origins, TLS and domain ownership before use. Disable preview aliases and redirects. Keep the challenge site out of the app package.

Workstation opens one sandboxed iframe per submit. Only scripts and the frame's own origin are allowed. An opaque sandbox origin would prevent exact sender checks. Separate HTTPS origins deny access to the parent DOM and storage. The parent sends only an allowlisted action and random single-use nonce to the pinned frame. The frame loads the provider only after validating the parent. It returns only that nonce and the proof (null on failure). Each side checks the window, exact origin and schema. No wildcard targets, URL parameters or persistent token storage. Closing or aborting destroys the frame and removes the listener. The nonce correlates responses. Only server verification authorizes the operation.

## Trust boundaries

| Journey | Browser action | Enforcing service |
| --- | --- | --- |
| Password | `password` | Supabase Auth, with Turnstile enabled in the isolated project |
| Sign in by email | `otp_sign_in` | `request-email-otp` |
| Create account | `otp_signup` | `request-email-otp` |
| Password recovery | `otp_recovery` | `request-email-otp` |

Every resend requires a fresh proof for the original intent. Password sign-in forwards the proof through the SDK's `options.captchaToken`. The password grant remains directly reachable. The client cannot enforce it. Supabase must reject missing or invalid proofs even on direct requests. Supabase's native verifier does not expose a per-action comparison to this application. Use an Auth-only widget restricted to the isolated CAPTCHA host, separate from the OTP widget. Do not claim exact action checking on native grants. If independent action checking on those grants is required, keep release blocked until the provider can enforce it.

**Hold activation.** The [native verifier](https://github.com/supabase/auth/blob/master/internal/security/captcha.go) sends the token, secret and client IP to the provider. A successful SDK request-format test does not prove that hosted Auth will accept the isolated host. Under separate authorization, check the real widget hostname in the nested frame, a valid password grant and rejection of missing, expired, reused and cross-widget proofs with dedicated V2 QA accounts. Do not consume the Auth proof separately in custom Siteverify. Stop if the provider binds it to the wrong host.

For custom OTP the server compares the returned hostname, action and challenge time. It rejects missing, malformed, future, expired and replayed proofs before generating a challenge. A single atomic, 300-second claim on the token digest covers concurrent requests across recipients. A rejected proof returns 403. Unavailable verification or a failed claim store returns 503. Neither sends mail. After an interruption obtain a new proof. Never reuse a token or switch off verification on error. Keep existing OTP counters, storage acknowledgement, email limits, role validation, session checks and device enforcement.

Before Siteverify, the existing central limiter reserves one slot from a separate fixed window of 10 attempts per five seconds across every OTP intent and instance. This matches the existing global issuance rate on average while shortening the time a burst can occupy one window. Invalid proofs and transport errors consume their slot. The function returns 429 with Retry-After when full and 503 when admission is uncertain. Recipient, cooldown, daily issuance and post-verification replay limits remain independent. Caller-supplied addresses and forwarding headers cannot establish a trusted identity or split the budget. Sustained pressure can still delay legitimate users or consume cache requests. This is a verifier budget, not a per-user fairness guarantee.

## Preparation for an independently authorized V2 window

1. Verify the isolated project name and ID, Worker, expected hostname and current release hashes. Save the previous frontend, static headers, Worker policies, function with its helpers and Auth configuration. Keep rollback material private. Stop on drift or missing rollback evidence.
2. Back up the exact existing hostname restrictions. The old app-only widget assignments are incompatible with this release. Both managed widgets require the dedicated CAPTCHA hostname, with no other apps on that host or its subdomains. Changing the assignments requires separate authorization. Keep the two public site keys in their assigned build roles. Run `npm run workstation:preflight` offline. Never put a secret, proof or response payload in client configuration, telemetry, source control or review evidence.
3. Reserve the Auth widget secret exclusively for Supabase Auth CAPTCHA settings. Supply the separate OTP secret as `TURNSTILE_SECRET_KEY` in isolated Edge Function secrets. Set `TURNSTILE_EXPECTED_HOSTNAME` to the canonical lowercase CAPTCHA hostname without scheme or path. Keep `BHASHAYANTRA_WEB_ORIGIN` set to the different app origin. Never add the frame to the CORS allowlist. Do not change mail or cache providers.
4. Apply only the shared verifier and the request gate to the V2 handler, before its recipient check and challenge creation. Map a limited decision to 429 with Retry-After. Retain the V2 recipient restrictions, mail transport and atomic cache adapter. Do not replace the private V2 helpers with repository defaults.
5. Call `prepareV2Headers(policies, headers, manifest)` from `scripts/v2-turnstile-csp.mjs` with the original Worker policy map, LF static header text and the same validated manifest object. Use the returned `policies` and `headers` for the app. Its only CSP change is the exact CAPTCHA origin in Workstation frame-src. Write the returned `captcha` map into an empty, separate static asset directory as UTF-8 files named `index.html`, `challenge.js` and `_headers`. Verify only that host grants script and frame trust to Cloudflare, that frame-ancestors matches the app, and that no conflicting X-Frame-Options is injected there. Stop on drift.
6. Keep V2 restricted during transition. After preparing the compatible frontend and function, coordinate their release with native Turnstile enforcement in **V2 only**. Do not enable native enforcement ahead of compatible clients. Never promote this change through an ordinary production build.

## Acceptance and rollback

With access restricted, confirm both asset sets and their hashes, CSP outputs, V2 project identity, both origins, native Auth widget assignment and OTP handler fingerprint together. Verify both request paths before reopening. Rehearse the reverse transition using the original matched set and compare its hashes before authorizing a release. A missing rollback component or any V1 target stops the rollout.

Run `npm run backend:test`, `npm run workstation:check`, `node --test scripts/security-headers.test.mjs` and the normal repository build and security gates locally. These use synthetic inputs. They cannot certify hosted enforcement.

For later authorized acceptance use isolated QA only. Require rejection without a proof for native password and any enabled native registration or recovery routes. Confirm password login, the three OTP intents, resend, one-time verification, refresh and device enforcement. Check invalid, cross-widget, wrong-action, stale and replayed OTP proofs, including concurrent delivery, with a controlled mail sink. Verify no challenge or email on failure. Check the real iframe, Tab order, Cancel, Escape, focus return and narrow portrait and landscape layouts. Record sanitized outcomes only.

Stop on an unprotected route, unexpected delivery, authentication or recovery failure, duplicate consumption, provider outage, CSP failure or credential disclosure. Keep V2 restricted. Restore the matched prior V2 function, frontend and header snapshots and prior native Auth settings together under rollback authorization. Restore the previous widget hostname assignments and withdraw the isolated assets only once no served app depends on them. Retain control of the hostname until all trust references expire. Verify hashes and original access controls before reopening. Do not clear counters, compatibility-test with V1 accounts or disable protection as a fallback.

References include [Cloudflare Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/), [Turnstile CSP](https://developers.cloudflare.com/turnstile/reference/content-security-policy/) and [Supabase CAPTCHA](https://supabase.com/docs/guides/auth/auth-captcha).
