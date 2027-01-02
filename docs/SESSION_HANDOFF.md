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
