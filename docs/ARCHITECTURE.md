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

Use [Graphify](https://github.com/Graphify-Labs/graphify) through its local AST extractor. Install the two existing npm lockfiles following the README. Use a trusted sibling directory named `graphify-local` outside version control. Restrict its ACL to the operator before setup. Use Node 24 or a maintained Node 22 release with [synchronous loader hooks](https://nodejs.org/api/module.html#moduleregisterhooksoptions) (22.15 or newer) for these tools. No change to the application runtime is required.

Use the existing verified environment when present. The local adapter checks CPython 3.14 and approved Windows x64 or manylinux x86-64 wheels. Only Windows has been exercised here. This Windows example checks the [published wheel](https://pypi.org/project/graphifyy/0.9.140/) before installation. For offline reinstall, use an approved local wheel cache including dependencies.

```powershell
py -3.14 -m venv ../graphify-local/venv
$python = '../graphify-local/venv/Scripts/python.exe'
& $python -m pip --isolated download --only-binary=:all: --no-deps graphifyy==0.9.140 -d ../graphify-local
$wheel = '../graphify-local/graphifyy-0.9.140-py3-none-any.whl'
if ((Get-FileHash $wheel -Algorithm SHA256).Hash -ne 'da6c54ee7393978771b4cdc0499d52968f3bee65a86a28a1e53b40ea783bc95b') { throw 'Wheel mismatch' }
& $python -m pip --isolated install --only-binary=:all: $wheel networkx==3.7 tree-sitter==0.25.2 tree-sitter-javascript==0.25.0 tree-sitter-typescript==0.23.2
& $python -m pip check
```

Run from a trusted checkout with ordinary Node startup and no preloads. On POSIX the adapter locates `venv/bin/python`. On a different platform or when a pin fails, stop. Compare the distribution to the reviewed wheel and its published SHA-256. For each imported package hash the sorted UTF-8 records `package/relative-path:sha256-of-file` ending in LF for every .py, .so and .pyd. Review new wheel contents, version and tests before updating a pin. Do not derive trusted values from a suspect installation.

```sh
node --test tools/engineering/graph.test.mjs
node tools/engineering/graph.mjs build
node tools/engineering/graph.mjs impact publishVerifiedSession
node tools/engineering/graph.mjs impact experiences/workstation/src/data/supabase/client.ts
node tools/engineering/graph.mjs impact checkOtpCaptcha
node tools/engineering/graph.mjs check
```

Build at the start if stale and after every meaningful commit. For comparisons, append a full approved ancestor SHA to build and impact. The check uses HEAD and its parent by default. Supply the full base SHA for a range. It verifies a clean tree, the extractor signature, both file digests and every new handoff entry individually. Append a separate level-two heading and eight nonempty fields per change. For a range, the operator must reconcile entries against the commit list. This checks structure, not the truth or completeness of the narrative. Query results on a dirty tree describe committed code only. If the tooling itself differs from HEAD, review and commit it locally before rebuilding.

### Evidence model

Use a complete local clone and Git supporting `--no-lazy-fetch`. The launcher disables lazy fetching, Git transports and filesystem monitoring for its own Git calls. Missing objects require explicit repair outside extraction. The secret scanner covers admitted paths before blob selection. Status is sampled between HEAD and tooling checks at the end of verification. Keep the checkout stationary until completion. This does not lock a checkout against an adversarial change and reversal. Impact traverses test helpers transitively, including cycles.

- `../graphify-local/graphs/<commit>/<extractor>/` holds graph.json, metrics.json and manifest.json. A sibling staging directory is read back and checked before a single rename on the same local filesystem. No writer replaces a complete result. A competing writer must match it byte for byte. On interruption ignore orphaned staging directories. Quarantine corrupt generations privately before a clean rebuild. Do not run on shared writable or network filesystems. An interrupted operation cannot select a partial stage. A hostile cache owner can rewrite data and digests, and power-loss durability depends on the filesystem.
- Only regular blobs with unambiguous portable paths enter analysis. The backend inventory and repository deny rules apply. Review new tracked files before building. Path and secret heuristics cannot prove the absence of personal data. Stop on ambiguous names or suspicious content. Never include private deployment inputs, personal records or logs. Commit and tree identify the source. The admission digest covers every accepted pathname, mode and blob ID. Scripts are passed as data, without checking out a source mirror. Both parsers must consume the approved script inputs.
- The launcher checks its listed modules and both source policies against the tooling revision. It serves pinned bytes through a closed module loader, including the TypeScript forwarding module and actual compiler. Parser identity includes the Node runtime version, interpreter, package pins and code. Changes during extraction invalidate publication. A trusted operator, launcher, OS, Git, Node, Python runtime, standard libraries and native extension loader are prerequisites. Use private read-only tools where possible. The parent cannot defend against another principal with control of its process or host.
- Python isolated startup skips site initialization. Verified Python modules load from memory. Audit guards restrict writes, networking and process creation, and block opens while parsing. They are [not an OS sandbox](https://docs.python.org/3/library/sys.html#sys.addaudithook). Native code, crashes, swap and dumps remain host concerns. For stronger containment use a separate unprivileged offline runner with OS-denied egress, read-only trusted inputs and only a private cache writable. No firewall or machine settings change here. Remote enforcement stays advisory pending independent validation of isolation and reproducibility. Never upload graphs or use them as the sole test selector. If imports are unresolved or a service edge is absent, inspect callers manually and run the full suite.
- Graphify supplies symbol and intra-file AST edges. The TypeScript pass resolves local import aliases, static, type, dynamic and literal require links, symbol-resolved calls, selected module bindings and React state, awaits and scheduled callbacks. SQL declarations are lexical. The explicit cross-service, frame and fixture links in tools/engineering/report.mjs must be checked whenever endpoints or test boundaries change. CSS, workflows, shell, documentation, binary and data files have path-level coverage only. Never infer that a hosted setting is enabled.
- Match functions by name or exact node ID. Check both file and function results, including nested callbacks, mocks and sibling definitions. Direct and reverse-reachable test files are candidates to run. Edges do not prove a test reaches a branch. Component rendering, computed dispatch, re-exports, lazy loads, SDK internals, SQL overloads and event ordering require manual review.

### Local graph verification on the PR 51 base

Two successive builds per implementation analyzed the same 466 scripts at `4b66c93` on Windows with Node 24.16 and Python 3.14.5. Each pair reproduced its own graph digest. The second hardened run verified and reused the complete published generation. Totals below are descriptive, not a latency target.

| Measure | Earlier | Hardened |
| --- | ---: | ---: |
| Wall time in seconds | 28.76, 26.37 | 27.34, 27.87 |
| Sampled peak process-tree RSS in MiB | 417.8, 415.3 | 473.6, 493.3 |
| Resolved call edges | 8,528 | 8,627 |
| State references | 9,344 | 9,509 |
| Anonymous function bodies | 5,191 | 5,148 |
| Total edges | 38,226 | 38,491 |

RSS sums the Node process and its children sampled every 50 ms. It can double count shared pages. Budget more memory for the captured inputs. The small sample establishes no speedup. Both parses retained 14,070 nodes and one intentionally excluded hosting import. Edge counts measure coverage, not precision. In useWorkspaceAuth.tsx the signIn callback at 422 now has a name, both hydrateSession calls at 473 and 785 resolve and the shorthand at 844 reads identity. Check the curated link against translation-service.ts at 259. These checks establish specific improvements without inferring complete call coverage.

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
