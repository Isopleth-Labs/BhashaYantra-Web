# Security invariants

Use [SECURITY](../SECURITY.md) for reporting and [the V2 release guide](v2-turnstile.md) for operational gates. These are obligations for reviewers, not evidence of hosted enforcement.

| Change surface | Property to preserve | Evidence required before acceptance |
| --- | --- | --- |
| Build and release | V1 and frozen V13 stay on separately approved artifacts. Connected V2 needs independent target, project, frame, CSP and widget pins. Never reuse a V2-only handler or manifest in V1. | Synthetic drift tests, independent hosted checks only under authorization, matching rollback assets and behavior. |
| Challenge frame | Exact independent origins, frame source, action, schema and nonce, one proof, cleanup on cancellation. No provider bootstrap in Workstation, no account or session data in messages. | Frame/browser tests, focus return, CSP and frame policy on both origins. |
| Native Auth and custom OTP | Separate widgets. Native enforcement belongs to hosted Auth. Custom verification must bind hostname, action, freshness and single-use proof before generation or mail. No fallback on unavailable verification. | Direct native rejection and valid nested-frame acceptance under separate approval. Offline verification alone is insufficient. |
| Admission and email | IP, Origin and supplied identifiers confer no identity. Preserve global budget, leases, probe ownership, atomic replay, recipient, send and attempt limits, positive storage acknowledgement and provider separation. | Concurrent fixtures, expiry and failure paths including the actual limiter call. Never consume live mail for local testing. |
| Session ownership | Recheck operation, current stored credential, subject and expiry at publication. Keep revision, grant, user and token distinct. Logout is local unless explicitly authorized. Never revive retired grants or remove a successor. | Delayed peer notifications, rotation, session replacement, write refusal and reload. Verify the account scope and visible error, not only the promise result. |
| Private data | A browser role, payment callback or cached plan is never authority. Require fresh service authorization, registered device and appropriate RLS/RPC grants. Preserve permanent licences, independent device allowances, signed idempotent settlement and the creation switch. | Isolated synthetic regression evidence. No hosted mutations, shared quota changes or live payments. |
| Engineering | Source snapshots are local. No private adapters, owner data, logs, raw calls, environment values, credentials or release artifacts enter the graph or Git. | Inspect file eligibility, graph integrity and tracked-file checks. Stop and quarantine suspicious input before extraction. |

A refused write and a missed tab notification can coexist. A marker can prevent a read without erasing the bytes. Do not promise remote revocation or durable logout from a browser event. Treat a failed precondition as a hold.

For local extraction, validate exact Git identities and reject ambiguous input before requesting any blob contents. Give both parsers the same approved script bytes. Never stage those bytes on disk. Fail on unsupported or changing tooling. Only install a verified complete generation. Keep the interpreter and cache operator-controlled. Neither Python auditing nor an unsigned hash supplies isolation from a hostile host.

Disallow Git transport and lazy object fetches during graph operations. Screen filenames before reading selected blobs. Only accept a clean status bracketed by checks of the intended revision and tooling.
