# Turnstile for isolated V2 authentication

This branch is for V2 review only. Keep V1 on its separately approved frontend and handler. An offline build has no public cloud inputs or release settings and cannot serve as a connected release. Existing session hydration, device checks and OTP verification do not consume Turnstile tokens.

## Connected build gate

Use a protected V2 release environment. Supply `BHASHAYANTRA_AUTH_TARGET=v2`, the canonical HTTPS `BHASHAYANTRA_WEB_ORIGIN` without a trailing slash, and a separately approved `BHASHAYANTRA_V2_AUTH_MANIFEST` through the build process. Keep those fields outside the browser environment. Vite and the offline preflight both check the same manifest. A preflight origin override must also match.

Independently verify the target Worker, Supabase project URL and publishable key, and the two managed widgets with their assigned roles and hostname. Set `BHASHAYANTRA_CAPTCHA_ORIGIN` to a separate canonical HTTPS origin reserved exclusively for challenges. Record exactly seven public fields in a JSON object with keys `target` (value `v2`), `origin`, `captchaOrigin`, `supabaseOrigin`, `publishableKey`, `authSiteKey` and `otpSiteKey`. Use neither secret key. Keep the manifest with the protected release record, separate from the Vite inputs. Never derive it from the current build inputs at build time. A change of project, origin or widget requires a new review. This detects configuration drift. A compromised build environment or incorrect provider settings still need independent controls.

For the connected Workstation build, set all four public variables in the protected build shell. Each value must match the corresponding field in the independently approved manifest. Use public site keys only. Never put a widget secret or a privileged Supabase key in a `VITE_` variable.

| Public build variable | Manifest field |
| --- | --- |
| `VITE_SUPABASE_URL` | `supabaseOrigin` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `publishableKey` |
| `VITE_TURNSTILE_AUTH_SITE_KEY` | `authSiteKey` |
| `VITE_TURNSTILE_OTP_SITE_KEY` | `otpSiteKey` |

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

### Verification capacity and interruption

The anonymous OTP endpoint itself controls admission, including direct requests. There is no authenticated ingress identity on this route. No caller header, email, site identifier or CORS decision creates a separate budget. A proxy-only limiter would leave the direct endpoint reachable. Keep the limits at the common receiver. Introducing an additional trusted ingress would require authenticated provenance at the receiver, exclusive routing and coordinated key management. None is assumed.

Each isolate caps concurrent gate work at 16. A bounded 128-entry digest cache rejects repeats locally for five seconds. Only the central script can admit work. Its first atomic step checks the existing replay claim, rejects an already-admitted proof, checks the breaker, limits outstanding leases to ten across windows, and consumes the existing global ten-per-five-second budget. Only admitted requests allocate digest keys for 300 seconds. A slow admission (two seconds or more) cannot begin the five-second provider request. Leases expire after eight seconds, so a crashed isolate does not strand capacity. The finish command requires the same live lease and returns success only after the original replay key is claimed. There is no automatic proof retry or release on ambiguous failure.

Three unavailable results in a ten-second window open the shared circuit for 15 seconds. One fresh request can probe recovery, under the same budget. A failed probe reopens it, an abandoned probe expires after nine seconds, and inactive breaker state expires after two minutes. Late results cannot close another request's circuit. Ordinary invalid tokens do not count as outages. Local backoff reduces cache pressure after denial or transport failure. A full window returns 429, an uncertain store or unavailable verifier returns 503. Distinct untrusted traffic can still exhaust the shared budget. An outage of the separate static site or provider can block new authentication. This circuit only protects custom verification, never native grants. No existing session or issued OTP is discarded by these controls.

Password grants use an isolated, non-persistent client. Verified grants and OTP sessions commit through a single-use SDK publisher under a short Web Lock, with a fresh comparison of action generation, shared revision and original session at the actual storage write. A new login needs Web Locks over HTTPS. Existing session hydration is independent. Local logout captures the original credentials and checks ownership again before deletion. A stale grant is cleaned up only on its own transient client. Cancellation cannot undo a server request already sent, including code delivery or a password update. Late issuance responses cannot install an obsolete prompt. Test same-profile tabs with both remembered and temporary sessions before opening V2.

## Preparation for an independently authorized V2 window

1. Verify the isolated project name and ID, Worker, expected hostname and current release hashes. Save the previous frontend, static headers, Worker policies, function with its helpers and Auth configuration. Keep rollback material private. Stop on drift or missing rollback evidence.
2. Back up the exact existing hostname restrictions. The old app-only widget assignments are incompatible with this release. Both managed widgets require the dedicated CAPTCHA hostname, with no other apps on that host or its subdomains. Changing the assignments requires separate authorization. Keep the two public site keys in their assigned build roles. Run `npm run workstation:preflight` offline. Never put a secret, proof or response payload in client configuration, telemetry, source control or review evidence.
3. Reserve the Auth widget secret exclusively for Supabase Auth CAPTCHA settings. Supply the separate OTP secret as `TURNSTILE_SECRET_KEY` in isolated Edge Function secrets. Set `TURNSTILE_EXPECTED_HOSTNAME` to the canonical lowercase CAPTCHA hostname without scheme or path. Keep `BHASHAYANTRA_WEB_ORIGIN` set to the different app origin. Never add the frame to the CORS allowlist. Do not change mail or cache providers.
4. Apply `bindV2Handler` and `bindV2Verifier` from `scripts/v2-release.mjs` to the prior V2 handler and limiter sources. Stop on an unexpected source shape. The only limiter change binds the new command to the existing fenced adapter. Before computing the candidate package pin, copy the reviewed `backend/supabase/functions/_shared/turnstile.ts` to `candidate/functions/_shared/turnstile.ts`. Keep the V2 recipient restrictions, mail transport, owner and restart guards. Never replace private helpers with repository defaults.
5. Call `prepareV2Headers(policies, headers, manifest)` from `scripts/v2-turnstile-csp.mjs` with the original Worker policy map, LF static header text and the same validated manifest object. Use the returned `policies` and `headers` for the app. Its only CSP change is the exact CAPTCHA origin in Workstation frame-src. Write the returned `captcha` map into an empty, separate static asset directory as UTF-8 files named `index.html`, `challenge.js` and `_headers`. Verify only that host grants script and frame trust to Cloudflare, that frame-ancestors matches the app, and that no conflicting X-Frame-Options is injected there. Stop on drift.
6. Keep V2 restricted during transition. After preparing the compatible frontend and function, coordinate their release with native Turnstile enforcement in **V2 only**. Do not enable native enforcement ahead of compatible clients. Never promote this change through an ordinary production build.

## Offline transition gate

Use a private directory outside the repository as `BHASHAYANTRA_V2_PACKAGE_ROOT`. Capture the current restricted V2 set as `rollback/` and stage the new set as `candidate/`. Each contains the Workstation distribution in `app/`, including its generated `.vite/manifest.json` and all referenced chunks and assets, plus `worker.mjs`, `policies.json`, `_headers`, the complete `functions/` tree for the OTP endpoint and sanitized `settings.json`. Only the candidate includes the isolated `captcha/` directory. Keep all archives, settings exports and hashes private. Never export secret values.

The settings object uses the manifest's target, origin and supabaseOrigin. Both authWidget and otpWidget contain the corresponding public siteKey, mode managed and domains with only the expected hostname. This transition expects application-host assignments and null nativeCaptcha, nativeWidgetKey, otpWidgetKey and otpExpectedHostname in the prior set. The candidate requires the challenge host on both widgets, nativeCaptcha set to turnstile, the respective public widget keys as assignment identifiers and otpExpectedHostname matching the challenge host. Record the identifiers from independent provider or provisioning records. A masked secret alone cannot prove its binding.

An independent operator reviews both complete file inventories and pins each `packageDigest(directory)` from the release helper outside the artifacts as `BHASHAYANTRA_V2_CANDIDATE_SHA256` and `BHASHAYANTRA_V2_ROLLBACK_SHA256`. The digest covers sorted relative paths and raw SHA-256 values, rejecting symlinks. Never calculate approval pins from the package being checked during preflight. Validate the prepared pair with `npm run workstation:preflight -- --release=prepared`. Stage a fresh independent read-back under `observed/` and use `--release=rollback` before transition, on rehearsal and after recovery, or `--release=candidate` after a separately approved restricted activation. These commands are offline. Partial or mixed states must fail. Even a match stays HOLD pending actual hosted acceptance, including secret pairing, access restrictions, served CSP, session continuity, and restoration. No script writes provider settings.

## Acceptance and rollback

Treat an offline match as an inventory check. It does not execute `worker.mjs` or prove that it serves `policies.json`. Before approving either digest, exercise that exact Worker in an isolated preview and compare the returned Workstation CSP with its reviewed policy. Repeat the comparison on restricted hosted read-back. A missing or mismatched response blocks activation.

Test remembered logout with two active tabs. If the browser refuses deletion, overwrite and marker persistence, the fallback signals only the matching grant to listening tabs over BroadcastChannel. This cannot cover closed or unreachable tabs or guarantee erasure on reload. Treat a storage warning as incomplete logout, keep the profile private and confirm removal after restoring writable storage.

**Drain old clients before either transition.** Restrict V2 and have every QA operator close all Workstation tabs and installed app windows on every profile, including background and suspended documents. Record confirmation for each client. Earlier builds and this build use different logout signals. Publishing assets alone cannot upgrade open documents. If a client cannot be accounted for, keep access restricted.

After either transition, reopen from the V2 origin and match the loaded entry and Workstation bundle hashes to the selected package. Sign in once with **Remember me** on. Open a second fresh tab in the same browser profile and confirm it restores that same remembered session without signing in again. Sign out locally in the first tab. Require both tabs to close the verified workspace and stay signed out after reload.

Separately, with no remembered session, open two fresh tabs independently and sign in separately with **Remember me** off. Sign out in one tab. Verify that only this tab stays signed out on reload and that the other temporary session remains usable. Record both checks for forward and reverse transitions before reopening access. An offline package match cannot satisfy this gate.

From a Linux checkout with Valkey already on PATH, run `bash scripts/v2-verifier.test.sh` to test the checked-in Lua script directly. It starts a disposable process with a private Unix socket, TCP disabled and no persistence. The fixture checks duplicate admission, the shared budget, lease overlap, stale completion and recovery without touching hosted data.

With access restricted, confirm both asset sets and their hashes, CSP outputs, V2 project identity, both origins, native Auth widget assignment and OTP handler fingerprint together. Verify both request paths before reopening. Rehearse the reverse transition using the original matched set and compare its hashes before authorizing a release. A missing rollback component or any V1 target stops the rollout.

Run `npm run backend:test`, `npm run workstation:check`, `node --test scripts/security-headers.test.mjs` and the normal repository build and security gates locally. These use synthetic inputs. They cannot certify hosted enforcement.

For later authorized acceptance use isolated QA only. Require rejection without a proof for native password and any enabled native registration or recovery routes. Confirm password login, the three OTP intents, resend, one-time verification, refresh and device enforcement. Check invalid, cross-widget, wrong-action, stale and replayed OTP proofs, including concurrent delivery, with a controlled mail sink. Verify no challenge or email on failure. Check the real iframe, Tab order, Cancel, Escape, focus return and narrow portrait and landscape layouts. Record sanitized outcomes only.

Stop on an unprotected route, unexpected delivery, authentication or recovery failure, duplicate consumption, provider outage, CSP failure or credential disclosure. Keep V2 restricted. Restore the matched prior V2 function, frontend and header snapshots and prior native Auth settings together under rollback authorization. Restore the previous widget hostname assignments and withdraw the isolated assets only once no served app depends on them. Retain control of the hostname until all trust references expire. Verify hashes and original access controls before reopening. Do not clear counters, compatibility-test with V1 accounts or disable protection as a fallback.

References include [Cloudflare Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/), [Turnstile CSP](https://developers.cloudflare.com/turnstile/reference/content-security-policy/) and [Supabase CAPTCHA](https://supabase.com/docs/guides/auth/auth-captcha).

## PR 50 · Session ownership after cancelling an OTP

- Reason — A cancelled OTP exchange could suppress the next password session's renewals. Cancelling during the final claims read could also leave a written grant for reload.
- Modules — `WorkspaceAuthProvider` in `useWorkspaceAuth.tsx` and `publishVerifiedSession` in `data/supabase/client.ts`.
- Dependencies — The installed Supabase SDK, isolated exchange clients, Web Locks, grant IDs, the remembered and tab-only stores, claims verification and account scope.
- Before — An unfinished exchange could quarantine a later SDK notification by user ID. Cancellation after the storage write did not retire the grant.
- After — A single current operation owns OTP publication. Cancellation releases that ownership immediately. Cleanup rechecks the original slot and grant under lock across rotations. Only the isolated client signs out its own rejected exchange.
- Evidence — Hook regressions cover delayed notifications, both account orderings and logout during renewal. SDK tests rotate both storage modes three times and retry cleanup after replacement. Six alternating local Chrome pairs per layout verified 36 of 36 successor renewals, up from 0 of 36. Reload after cancellation returned to the sign-in form on both layouts. Provider responses and time were simulated.
- Risks — Total storage denial can prevent durable deletion. Preserve the warning and require independent review and isolated hosted acceptance before activation.
- Rollback — Revert the scoped ownership correction with its tests as a unit and keep V2 activation on hold. No schema, credential or service changes.

**Security invariant.** A subject identifies an account. Separate sign-ins for that subject have independent grants. An SDK event alone cannot confer publication or revocation rights. Verify the current generation, stored token and server claims before publishing account scope.

**Regression registry.** Hold the isolated publisher's user lookup, cancel, sign in with a password and deliver SIGNED_IN before, during and after cleanup. Verify each rotation reaches claims verification. Separately hold the claims read after the OTP write, cancel and reload. Retrying cleanup against a replacement must leave it intact. See `useWorkspaceAuth.test.ts` and `client.test.ts`.

## PR 50 · Interrupted cancellation

- Reason — The review identified a reload while another tab holds the session lock.
- Modules — The discard callback in `data/supabase/client.ts` and its SDK regression.
- Dependencies — Existing slot retirement marker, stable grant ID, Web Locks and the normal storage reader.
- Before — Cancelling after the write and reloading before lock acquisition restored the cancelled grant in both Chrome layouts.
- After — Mark only the still-owned grant retired synchronously before queueing physical deletion. Recheck ownership under the lock before deleting anything.
- Evidence — The installed SDK tests failed before the fix and passed afterwards in remembered and temporary storage. Holding the real lock in another tab across a reload left both mobile and desktop signed out. Three rotations of the replacement grant remained verifiable in each layout.
- Risks — A browser refusing every durable write can still prevent persistence. Loss of a document can interrupt remote cleanup. Local retirement is not server revocation.
- Rollback — Revert this follow-up separately and keep activation on hold. Recheck cancellation across a blocked lock before release.

## PR 50 · Overlapping retirements and peer logout

- Reason — A stale marker could hide a newer cancellation. A hydrated peer could outlive an interrupted deletion. Reload could also restore the current browser grant during remote sign-out.
- Modules — `auth-session-storage.ts`, `client.ts` and installed-SDK tests in `client.test.ts`.
- Dependencies — Per-grant storage keys, the original Web Lock, guarded storage events, and the isolated SDK client's local-scope sign-out.
- Before — Forced interleaving exposed the later grant. Browser tests retained the peer workspace in both layouts and restored a session during an outstanding logout.
- After — Use independent marker keys and check the effective grant again on peer receipt. Retire tagged grants including the covered private slot before the network call. Successful locked deletion removes the matching marker.
- Evidence — All three regressions failed before the correction. The 154 focused tests passed afterwards. Both Chrome peers returned to guest while the lock was held. Reload during the outstanding logout returned to guest. The replacement session reached 36 of 36 expected renewal checks.
- Risks — A legacy session without a grant ID still depends on the prior snapshot comparison and completed deletion. A generic marker for such sessions would also block a replacement. Interrupted cleanup can leave a non-secret marker. Denied writes and unconfirmed remote revocation remain separate limits.
- Rollback — Keep activation on hold and revert the follow-up as a unit in review. Never clear unrelated storage or revoke other sessions.
