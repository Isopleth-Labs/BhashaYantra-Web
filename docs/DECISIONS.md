# Architecture decisions

## D1 — Derive impact from approved source

Use local Graphify extraction for symbol evidence and the existing TypeScript compiler for resolved source relationships. Keep both evidence types separate. Use explicit links across the browser, RPC and database boundaries, where an import cannot establish ownership. Accept incomplete static coverage in exchange for no remote processing. Keep snapshots outside Git and the browser build.

## D2 — Require behavior evidence before a security repair

Use an isolated reproduction and a regression that reaches the intended decision. Check ordering, side effects and the winning session. A passing status assertion, a risk score or a resolved thread alone cannot establish the result. Record a distinct finding once, with a source base and test. Prefer one owner for each transition over another flag. Keep independent review and production acceptance separate.

## D3 — Preserve meaningful separation

Keep the OTP exchange, claims verifier, guarded session publisher and main SDK client separate while each has a different persistence or cleanup authority. Distinguish a pending operation from a committed credential write. Prefer guards at the write and account-scope publication points. Shared code must preserve V1 packaging independence. Never infer release compatibility from a successful offline build.

## D4 — Bound service work and state the availability limit

Keep distributed admission, proof consumption and failure recovery authoritative on the server. Local throttles reduce work and cannot allocate fair shares among unrelated users. Do not add per-header trust or relax rejection during failure. Revisit anonymous capacity only with isolated evidence, explicit ingress guarantees and a legitimate-user success measurement.

## D5 — Pin the implementation and publish immutable generations

Capture the approved local modules and compiler payloads before use. Fail closed on unlisted modules. Check the pinned Python dependency bytes before importing them and keep script inputs in memory. Give each source commit and extractor pair its own directory. Validate a complete candidate before renaming it into place. Accept an existing generation only if the results agree. This costs additional memory and local cache space but removes replacement races and the need for locks or a shared current pointer. Treat the trusted host and private cache writer as explicit prerequisites.
