# BhashaYantra Web development

Use the instructions in README.md, CONTRIBUTING.md and SECURITY.md. Keep the two npm lockfiles, build boundaries and synthetic fixture behavior. Clone and build locally with an isolated backend or no backend. Do not target the operator’s production environment from development or CI.

## Dependency-aware changes

Keep all applicable nested AGENTS instructions. Read docs/SESSION_HANDOFF.md, docs/DECISIONS.md, docs/SECURITY_INVARIANTS.md and docs/REGRESSION_REGISTRY.md before edits. Follow the offline setup and coverage limits in docs/ARCHITECTURE.md.

1. Establish the exact Git base. Build the external graph with `node tools/engineering/graph.mjs build` if absent or stale. Before editing a function, run `node tools/engineering/graph.mjs impact <name>` and repeat for its repository-relative path. Trace callers and dependencies through shared state, callbacks, trust boundaries and tests. Validate edges against source and inspect the working diff separately. If extraction fails or the snapshot is unavailable, restore the local tooling before changing behavior.
2. Reproduce the problem in isolation. Record expected behavior and a failing regression first. Check affected invariants. Choose the smallest correction. Review automation is evidence, never automatic authority to patch, waive tests or activate services.
3. Run the targeted tests and repository checks in CONTRIBUTING.md. Run `node --test tools/engineering/graph.test.mjs` for the workflow. Compare complexity and behavior to the base. Record skips explicitly.
4. Append a separate level-two heading and all eight nonempty fields to docs/SESSION_HANDOFF.md for each engineering change. Update the changelog, decisions, architecture, invariants and regression records where applicable. After committing, rebuild the graph and run `node tools/engineering/graph.mjs check` on the clean tree. Never publish the graph, snapshots, local reports or secrets. Preserve V1, frozen builds and V2 approval boundaries.
5. Follow the pinned local tooling prerequisites in docs/ARCHITECTURE.md. Use the approved committed extractor and policy. On pin failure, cache corruption or missing impact evidence, stop and investigate. Keep remote graph enforcement advisory pending independent validation.
