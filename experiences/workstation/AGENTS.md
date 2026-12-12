# Browser migration boundary

Read root AGENTS and docs/BROWSER_MIGRATION.md first. This is a plain React/Vite
client document, isolated from Vinext SSR/CSS, not the original desktop source.
Preserve its domain/application/data/UI layering and owner licence. Never edit
the original app/EXE, introduce fake paid identity or copy backend/native secrets.

DEV+exact loopback+preview=1 is local inspection only; production retains actual
auth/trial/device gating. Server authorization must protect any cloud feature.
No deployment, production data change or payment action is implied by migration.

From this directory run npm run typecheck, npm test, npm run build. Root lint,
both source/output guards and the website build are also required before handoff.
Keep all dependencies exactly pinned and both locks reproducible. Use apply_patch
for source edits; preserve user changes and original licences/attribution.
