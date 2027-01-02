# BhashaYantra Web architecture

The public site and Arena run under Vinext on Vite, with React and TypeScript. Workstation builds as a separate Vite application and is served under the same website origin in its own frame. PostgreSQL, Supabase Auth and Edge Functions supply the hosted account boundary. The public website, Arena and Workstation can be understood and tested independently.

| Surface | Source | Data |
| --- | --- | --- |
| Site and Arena | `app/` | Public page content, bundled corpus, browser-local practice and settings |
| Workstation | `experiences/workstation/` | Local drafts and training. Explicit authenticated operations for hosted services |
| Service boundary | `backend/` | Account authorization, device and licence rules, validation, rate controls and database policies |
| Release checks | `scripts/`, `.github/` | Synthetic tests, reproducible builds and source/artifact checks |

Arena processes input locally. It keeps distinct scoring policies for practice and exact transcription, uses browser composition events and loads script-specific corpus data. Workstation uses ProseMirror for document editing and a dependency-aware calculation engine for spreadsheet exercises. Import, DOCX and XLSX exports use browser-side file handling.

Hosted service access requires a valid identity and the applicable server-side authorization. The browser publishable key identifies the project. Restricted credentials, account data and deployment configuration live in the hosted environment. The client build checks prevent backend source from entering public assets. Workstation’s loopback fixture requires a development build and exact loopback hostname. The release build does not admit that fixture.

Publicly served content and the hosted account interface retain separate caching and framing policies. Local CI uses synthetic fixtures. Hosted OTP, account isolation, licences, devices and any future race pilot require separate acceptance. See [SECURITY.md](../SECURITY.md).

## Dependency-aware engineering

Read [decisions](DECISIONS.md), [security invariants](SECURITY_INVARIANTS.md), [regressions](REGRESSION_REGISTRY.md) and [handoff](SESSION_HANDOFF.md) together. The existing [V2 guide](v2-turnstile.md) owns activation and rollback requirements.

Use [Graphify](https://github.com/Graphify-Labs/graphify) through its local AST extractor. Install the two existing npm lockfiles following the README. Use a trusted sibling directory named `graphify-local` outside version control. This Windows example checks the [published wheel](https://pypi.org/project/graphifyy/0.9.140/) before installation. Use the existing environment when present. For offline reinstall, use an approved local wheel cache including dependencies.

```powershell
python -m venv ../graphify-local/venv
$python = '../graphify-local/venv/Scripts/python.exe'
& $python -m pip --isolated download --only-binary=:all: --no-deps graphifyy==0.9.140 -d ../graphify-local
$wheel = '../graphify-local/graphifyy-0.9.140-py3-none-any.whl'
if ((Get-FileHash $wheel -Algorithm SHA256).Hash -ne 'da6c54ee7393978771b4cdc0499d52968f3bee65a86a28a1e53b40ea783bc95b') { throw 'Wheel mismatch' }
& $python -m pip --isolated install --only-binary=:all: $wheel
& $python -m pip check
```

Run from the approved worktree. On POSIX the adapter locates `venv/bin/python`. Do not invoke a general-purpose agent installer or point a repository crawler at a parent folder.

```sh
node --test tools/engineering/graph.test.mjs
node tools/engineering/graph.mjs build
node tools/engineering/graph.mjs impact publishVerifiedSession
node tools/engineering/graph.mjs impact experiences/workstation/src/data/supabase/client.ts
node tools/engineering/graph.mjs impact checkOtpCaptcha
node tools/engineering/graph.mjs check
```

Build at the start if stale and after every meaningful commit. For comparisons, append a full approved ancestor SHA to build and impact. The check uses HEAD and its parent by default. Supply the full base SHA for a range. It verifies a clean tree, the extractor signature, both file digests and the eight added handoff fields. Read the entry for substantive evidence. This is an explicit local gate, with no global hooks, remote uploads or CI permissions. Query results on a dirty tree describe committed code only.

### Evidence model

- `../graphify-local/graphs/<SHA>/` holds graph.json, metrics.json and manifest.json. The manifest binds source commit, tree, extractor, parser versions and SHA-256 digests. Rebuild derived files locally after a tool change. The digest detects drift, without authenticating an untrusted writer.
- Only eligible regular Git blobs enter analysis. The backend inventory and repository deny rules apply. Source eligibility is path-based plus heuristic secret checks. Review new tracked inputs before building. Environment files, deployment metadata, backups, customer records, logs, credentials and private configurations are forbidden. The adapter extracts scripts in a temporary external directory with network and subprocess audit guards. On abnormal termination inspect that directory privately before further use. No hosted model, graph service or collected telemetry is required.
- Graphify supplies symbol and intra-file AST edges. The TypeScript pass resolves local import aliases, static, type, dynamic and literal require links, symbol-resolved calls, selected module bindings and React state, awaits and scheduled callbacks. SQL declarations are lexical. The explicit cross-service, frame and fixture links in tools/engineering/report.mjs must be checked whenever endpoints or test boundaries change. CSS, workflows, shell, documentation, binary and data files have path-level coverage only. Never infer that a hosted setting is enabled.
- Match functions by name or exact node ID. Check both file and function results, including nested callbacks, mocks and sibling definitions. Direct and reverse-reachable test files are candidates to run. Edges do not prove a test reaches a branch. Component rendering, computed dispatch, re-exports, lazy loads, SDK internals, SQL overloads and event ordering require manual review.

## Architecture measurements

The same extractor compared the parent `713aefe` and merged [PR #47](https://github.com/Isopleth-Labs/BhashaYantra-Web/pull/47) at `6ac6a72`. Product scope includes the site, Workstation and backend JS/TS, including declarations and build modules in those directories. It excludes tests, vendors, scripts and developer tools. Counts are review signals, not delivery targets.

| Measure | Parent | Merged | With local workflow |
| --- | ---: | ---: | ---: |
| Product modules | 257 | 259 | 259 |
| Functions with bodies | 4,037 | 4,131 | 4,131 |
| Physical lines, trailing blanks removed | 38,713 | 39,607 | 39,607 |
| Branch and short-circuit sites | 9,706 | 10,055 | 10,055 |
| Await sites | 262 | 299 | 299 |
| Distinct static dependencies summed per product module | 504 | 507 | 507 |
| Resolved static import cycles across the graph | 0 | 0 | 0 |

Function score is one plus if, conditional, loop, case, catch, logical AND, OR and nullish decisions, excluding nested function bodies. Static fan-in excludes test importers. Tarjan components exclude type-only and dynamic edges. The only unresolved relative import on main is the intentionally private hosting input in vite.config.ts line 7. No first-party non-test function bodies of at least ten lines matched byte-for-byte. Similar intent still requires review.

### Priority findings

1. **Authentication ownership.** Under experiences/workstation/src, data/supabase/client.ts grew from 53 to 459 lines, 7 to 138 decisions and 0 to 18 awaits. features/settings/useWorkspaceAuth.tsx grew from 748 to 888 lines, 197 to 282 decisions and 50 to 62 awaits. Imports barely changed. The principal review cost is ordering across storage, SDK lock ownership and React state. The OTP callback at line 626 alone has 40 direct awaits and a score of 79. Both password and OTP call publishVerifiedSession. The SDK can still be awaiting lookup before writing. See R1–R5 in the registry before changing either caller.
2. **Related logic with distinct authority.** The create, sign-in and reset flows repeat proof, generation guard, invocation and challenge publication around lines 532, 570 and 607. Their intent and payload validation differ. The SDK clients isolate persistence and cleanup rights. Do not merge these solely to reduce lines. The observed overlap worth addressing is the separation of operation start and committed ownership, already reproduced in the isolated follow-up.
3. **Shared effects.** data/browser-storage.ts has 16 non-test importers across auth, Office, billing and training. The shared button has 21. Backend security and rate-limit helpers have 12 each. Inspect downstream consumers before changing failure semantics. Check the state scope at claims publication, the expiry timer and delayed peer events independently.
4. **Other review concentrations.** ExamExperience.tsx has 36 static targets and its session component scores 139. WorkspaceLoginPanel scores 124. The checkout handler and ArenaWorkspace score 108 each. spreadsheet-formula.ts spans 931 lines and 506 decisions. butterfly-relay.tsx spans 1,059 lines. These numbers warrant focused regression selection when touched. They establish no defect or need for a rewrite.
5. **Release separation.** experiences/workstation/build-cloud-config.ts lines 31–51 distinguish offline and pinned V2 builds. The shared backend request-email-otp handler enforces proof before challenge creation. Rebuilding V1 from this tree or deploying that handler in isolation risks blocking its existing authentication. Preserve the versioned V1 artifacts and independent rollback paths.
