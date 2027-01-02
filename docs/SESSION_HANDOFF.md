# Engineering handoff

Append a dated or named entry for each engineering change. Use the eight labels below verbatim. Include the base, affected environments, verification status and safe reversal. Never include account data, keys, tokens, logs, raw graphs or machine paths. The external manifest records the resulting SHA after commit, avoiding a self-referential hash.

## Local graph bootstrap on merged #47

- Reason — Make callers and security obligations visible before another repair.
- Modules — AGENTS, CHANGELOG, this handoff and tools/engineering. No application changes.
- Dependencies — Approved base 6ac6a72bf1baa0a566d87bf14ebad2739ec028ea, local Graphify 0.9.140 and existing TypeScript 6.0.3.
- Before — Review depended on separately maintained notes and source searches.
- After — A local Git snapshot produces symbol, dependency, trust and test edges, metrics and a digest manifest.
- Evidence — Four offline tests passed. Both Git revisions analyzed. All 461 merged JS/TS files entered both parsers. Two publication callers and the proof admission path were verified in source.
- Risks — Four unresolved import locations in the bootstrap. Static edges cannot establish ordering. V2 activation stays on hold. The separate local authentication follow-up is excluded.
- Rollback — Revert the workflow commits newest first on this isolated branch. No service or data rollback needed. Retain approved snapshots outside Git.

## Dependency coverage and architecture audit

- Reason — The bootstrap graph missed three declaration links, state setters and reverse-reachable tests. Some private filename variants passed the path filter.
- Modules — tools/engineering graph, structure, report and tests. Existing architecture extended with decisions, security obligations and the regression registry.
- Dependencies — Bootstrap b7c6042, Graphify AST extraction, TypeScript symbol binding, approved Git trees and existing release evidence. No package changes.
- Before — Four unresolved local imports and direct-only test selection. The OTP and storage follow-up was absent from merged source.
- After — Three declaration edges resolved. The hosting input stays excluded. React setters and indirect tests are queryable. The product tree is unchanged.
- Evidence — All seven local tooling cases passed after three added cases initially failed. Full repository check during bootstrap passed 722 root and 877 Workstation tests. Two root skips cover OS link creation and the absent legacy scanner. The production build and built boundary check passed. Targeted final tooling lint and three standalone V1 fallback tests passed locally. See [architecture](ARCHITECTURE.md) for the same-extractor comparison.
- Risks — See [regressions](REGRESSION_REGISTRY.md). Review the separate five-file local follow-up for R1–R3 before new auth work. No hosted activation. The nested Workstation instructions refer to a missing docs/BROWSER_MIGRATION.md. Recover the approved reference before future Workstation edits.
- Rollback — Revert this documentation and tooling change, then the bootstrap if retiring the workflow. Rebuild graphs with the matching extractor when reverting just this step. No runtime rollback.

Next change starts with [security invariants](SECURITY_INVARIANTS.md), [decisions](DECISIONS.md) and graph impact queries. Keep approved source, unpublished fixes and activation decisions separate.

## PR 51 · Offline graph integrity

- Reason — Synthetic fixtures reproduced a tab-truncated Git path, mixed generations, a stale extractor identity, leftover source after forced exit, split records and missing callback and state edges.
- Modules — tools/engineering entry point, admission, Python adapter, compiler, pipeline, snapshot store and tests. Documentation only outside those tools.
- Dependencies — Base 4b66c93. The two source policies, pinned TypeScript wrapper and compiler, Graphify and the imported parser packages are verified before extraction.
- Before — A worktree could replace another toolchain's cache, and an interrupted publication could invalidate a verified graph. Hook calls and shorthand reads could be missing.
- After — Exact blob admission and in-memory parsing bind data to each path. Captured implementation bytes and runtime pins namespace one verified immutable generation per commit. Entries are checked individually. The curated translation link restores reverse test discovery.
- Evidence — See the paired original-source measurements in ARCHITECTURE.md and the focused offline cases in graph.test.mjs. A second checkout exposed ambient module resolution through the TypeScript wrapper. Resolve directly to the verified compiler buffer. Independent architecture review remains separate.
- Risks — Static evidence cannot prove timing. Trust the launcher, interpreter, native loader and private cache ACLs. No remote enforcement, service activation or application changes.
- Rollback — Revert this tooling change as a unit. The legacy cache files remain intact. Use the matching older extractor or rebuild its local graph in a trusted environment.

## PR 51 · First handoff range check

- Reason — A full comparison with main starts before this file was created. The title and introduction caused a false failure despite complete entries.
- Modules — Local publication.mjs handoff gate, graph tests and this record.
- Dependencies — checkHandoff, CLI check range and the pre-workflow main baseline.
- Before — Parent checks passed, but an initial file with an introduction failed the range check.
- After — Only a new file may start with introductory text. Every heading still requires its own eight fields. Existing files must append new entries.
- Evidence — Reproduced the main-range error and a failing fixture. Test the introduction alone, valid first entry, incomplete first entry followed by a complete neighbour and an invalid second preamble.
- Risks — Structural validation cannot judge evidence quality. Keep manual review and advisory enforcement.
- Rollback — Revert just this change if necessary and inspect initial ranges manually. No application or service action.

## PR 51 · Follow-up from the independent review

- Reason — Reproduction exposed lazy object retrieval, an unscreened path, a checkout race, masked short writes and incomplete helper traversal.
- Modules — Offline graph launcher, inputs, pipeline, publication, report and regression tests.
- Dependencies — Local Git objects, the existing secret scanner, the HEAD and tooling guard, exclusive file creation and the reverse dependency set.
- Before — A file-only partial clone fetched a promised blob. A flagged filename reached the batch reader. A simulated checkout change during status let the previous revision pass. A short metrics write left a partial stage and hid its failure. A test behind a helper was absent.
- After — Disable lazy fetching and Git transports, check admitted names before blob reads, bracket final status with revision checks, track staging files on exclusive open and traverse test helpers once per path.
- Evidence — Five regression cases pass alongside the original 22. The synthetic clone uses a temporary local file remote only. Strict tool lint passes. Repeat both check ranges after commit.
- Risks — The guard samples a checkout and cannot lock it against an adversarial writer. Require a trusted, stationary checkout, a complete object store and a Git version supporting --no-lazy-fetch. Skip no required application tests based on this graph.
- Rollback — Revert this follow-up independently and use a complete offline clone. Inspect staging failures and test dependencies manually. No application rollback.
