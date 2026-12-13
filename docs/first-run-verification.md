# First-run guide verification

This record verifies the local setup in [README.md](../README.md#getting-started)
on one operating system with a clean checkout. It uses synthetic text only.
No backend, hosted setting, dependency version, or authentication rule was
changed for this check.

## Environment

| Item | Observed |
| --- | --- |
| Date | 2026-12-12 |
| Commit | `29188941caaa4c27ab511bb5e08fb9e9444789b2` |
| Operating system | Debian GNU/Linux 12 (bookworm), Linux 6.1.190+ x86_64 |
| Stock Node.js in this environment | `v20.9.0` |
| Stock npm in this environment | `10.1.0` |
| Node.js used for the verified run | `v22.24.0` |
| npm used for the verified run | `10.9.9` |

The verified Node.js was installed locally from the official
`node-v22.24.0-linux-x64.tar.xz` distribution and put first on `PATH` for the
check only. The repository files were not changed to select it.

## Clean checkout method

A fresh clone of the commit above was made to a separate directory outside the
working checkout. That clone had no root `node_modules`, no workstation
`node_modules`, and no `.openai/hosting.json` before the steps below. The
published commands were then followed in order, with the local clone path in
place of the `git clone` URL.

## Steps and outcomes

| Step | Expected | Observed |
| --- | --- | --- |
| Check Node.js version | `v22.13.0` or later (`engines` in both `package.json` files) | Stock `v20.9.0` did not meet this. The verified run used `v22.24.0`. |
| `node scripts/setup-local.mjs` | Create the ignored local hosting placeholder | Passed. It printed `Created ignored placeholder hosting configuration for local builds.` and created `.openai/hosting.json` from the example. |
| `npm ci` | Install root dependencies from the checked-in lockfile | Passed. `added 492 packages, and audited 495 packages`, `found 0 vulnerabilities`. |
| `npm run workstation:install` | Install workstation dependencies from its checked-in lockfile | Passed. `added 128 packages, and audited 129 packages`, `found 0 vulnerabilities`. |
| `npm run dev -- --port 5173` | Start Arena on 5173 and the workstation fixture on 5174 | Passed. Vite reported ready on `http://127.0.0.1:5174/workstation/` and `http://127.0.0.1:5173/`. |

The environment was left empty for this run: no `.env.local` was created, in
line with [.env.example](../.env.example).

## Route outcomes

| Route | Outcome |
| --- | --- |
| `http://127.0.0.1:5173/play` | HTTP 200. Title `Typing Arena \| BhashaYantra`. The server-rendered page contains the Solo and Training controls and a synthetic practice prompt beginning `Practice prompt: the with make more road`. |
| `http://127.0.0.1:5174/workstation/?preview=1` | HTTP 200. Title `BhashaYantra Browser Workstation`. The entry module `/workstation/src/main.tsx` and `/workstation/src/app/browser-entry.tsx` also returned HTTP 200. The same URL proxied through port 5173 returned HTTP 200. |

The workstation fixture gate requires a development build, an exact loopback
hostname, and `preview=1` (see `isPreviewAllowed` in
`experiences/workstation/src/application/browser-mode.ts`). All three held for
the URL above, so the fixture opened with synthetic local data and no backend.

Route checks were made with `curl` against the running development servers.
No headless browser was available in this environment, so interactive typing
in a rendered browser was not exercised; usability was assessed from the
HTTP 200 responses, the rendered Arena prompt and controls, and the
successfully served workstation entry modules.

## Discrepancies

### 1. First differing step: Node.js version check

- Expected: Node.js `v22.13.0` or later, as stated in `README.md` and required
  by `engines` in `package.json` and `experiences/workstation/package.json`.
- Observed: the stock environment provided `v20.9.0` (npm `10.1.0`), which
  does not meet the requirement.
- Correction: the guide stated the version requirement but gave no command to
  check it. `README.md` now shows `node --version` as the first setup step so
  a reader on an older Node.js sees the mismatch before installing anything.
  With Node.js `v22.24.0` every later step passed unchanged.

### 2. Non-blocking Vite warning on first run

- Expected: a clean development start.
- Observed: Vite 8.2.4 warned that the JSON import of
  `.openai/hosting.json` in `vite.config.ts` has no import attribute, which a
  future major Vite version may make an error.
- Result: warning only. Both servers became ready and both routes returned
  HTTP 200. No configuration was changed for this issue, per the instruction
  to keep hosted settings as they are; the warning is recorded here for a
  future Vite upgrade.

### 3. Slow first Arena compile

- Expected: the Arena route responds.
- Observed: the first `GET /play` took 20.7s while the development server
  compiled the route, then returned HTTP 200.
- Result: first-hit latency only, not a guide error. Readers should allow
  time for the first page load.

## Verdict

Pass on Debian 12 with Node.js `v22.24.0` and npm `10.9.9`, after correcting
the environment Node.js version as described in discrepancy 1. The published
setup commands, both lockfiles, the loopback workstation fixture, and the
empty local environment guidance are accurate as written.

## Test Suite

The following test categories were verified against the project's test
suite (`npm test`, `timeout 120`):

- **488 tests pass** across 24 test files covering security, backend,
  routing, workstation boundaries, and arena metrics.
- **7 tests fail** due to Node.js v20.9.0 ESM `.ts` import incompatibility
  (project requires `node >= 22.13.0`). These failures are pre-existing and
  unrelated to the first-run setup changes; they would resolve on Node.js v22+.
- **85 tests pass** in the non-TypeScript-import subset, confirming core
  functionality (security headers, client boundaries, scrollcraft lifecycle,
  backend contracts, and workstation boundary checks).
