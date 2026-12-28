# Next lint compatibility fork

Reviewed: 7 October 2026. Private project-local package; not an upstream release or public npm publication.

## Origin and scope

- Source: the published npm package `@next/eslint-plugin-next@16.3.6`, mechanically copied from its `dist/` directory into `lib/`.
- Upstream repository/tag: [vercel/next.js v16.3.6](https://github.com/vercel/next.js/tree/v16.3.6/packages/eslint-plugin-next).
- Licence: [upstream MIT licence](https://github.com/vercel/next.js/blob/v16.3.6/license.md), retained verbatim in `LICENSE.txt`.
- `upstream-sha256.json` records the original published file bytes before modification. Paths in that manifest are relative to the original `dist/` directory and the corresponding local `lib/` directory.
- The 22-rule inventory, severity maps and TypeScript declarations are unchanged. Only the two implementation files listed below differ from the upstream file inventory. No rule is disabled or removed by this fork.

## Local code changes

**lib/rules/google-font-preconnect.js** parses literal URLs with the project's Node 22 runtime. It checks the HTTPS protocol and exact Google Fonts origin. This avoids false positives for unrelated hosts, userinfo pointing to another host and nonstandard ports. Malformed URLs are ignored. The integrity test pins the local file and reconstructs the upstream condition before checking the original digest.

`lib/utils/get-root-dirs.js` replaces `require("fast-glob")` with `require("tinyglobby")`, renames the local binding, and calls `globSync` with the existing `onlyDirectories: true` plus `expandDirectories: false`. The latter preserves fast-glob's literal-directory behavior: tinyglobby otherwise expands directory patterns by default. It also sets `absolute: path.isAbsolute(pattern)` using Node's built-in path module, preserving fast-glob's absolute-input/absolute-output behavior; tinyglobby otherwise returns relative paths for an absolute pattern. The helper's Windows-separator normalization, array handling and default `context.cwd` behavior are unchanged.

The package manifest removes fast-glob and declares the already-compatible `tinyglobby@0.2.17` dependency. Package metadata identifies the private fork as `16.3.6-bhashayantra.1`, and the published `dist/` directory is named `lib/` to keep the source export policy separate from generated build output. These are packaging changes, not additional rule changes.

## Why this fork exists

The [braces stack-exhaustion advisory GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) covers every published braces release through 3.0.3 and lists no patched release at this checkpoint. Next's lint package uses fast-glob, which uses micromatch, which uses braces. Stable Next lint 16.4.0 and canary 16.5.0-canary.2 still declare fast-glob 3.3.1; upgrading only the wrapper does not remove the vulnerable implementation. This fork removes that implementation from this dependency chain instead of suppressing the advisory, pretending development tools are harmless, or downgrading all Next lint rules to 14.x.

Primary evidence:

- [Next's root-directory helper, v16.3.6](https://github.com/vercel/next.js/blob/v16.3.6/packages/eslint-plugin-next/src/utils/get-root-dirs.ts).
- [Next's plugin package manifest, v16.3.6](https://github.com/vercel/next.js/blob/v16.3.6/packages/eslint-plugin-next/package.json).
- [Open braces security issue](https://github.com/micromatch/braces/issues/70).
- [tinyglobby source and documented globSync replacement](https://github.com/SuperchupuDev/tinyglobby).
- [tinyglobby options, including expandDirectories](https://superchupu.dev/tinyglobby/documentation).

## Verification and maintenance

Run `node --test scripts/next-lint-regression.test.mjs` after installation. Tests lock the 22-rule inventory and both configuration severity maps, verify that the active parent ESLint configuration resolves this local fork, exercise absolute/relative directory/glob/array/Windows-separator cases, and prove representative Next rule violations still report. Internal-link fixtures cover the existing homepage and a temporary Pages Router route using a custom root glob; they do not assert detection of every App Router path. A deeply nested pattern runs in a timeout-bounded child process rather than risking the test runner.

The regression tests verify every unchanged vendored file against its recorded upstream hash and allow exactly the two documented changes. Published source uses LF line endings; verification normalizes CRLF to LF solely to tolerate Git checkout line-ending conversion. Root-directory comparisons normalize a cosmetic trailing slash because tinyglobby returns directory names with a slash; the rule joins filesystem paths identically. They do not independently certify tinyglobby, every glob expression, every lint rule, or the application runtime. Preserve normal build, type, audit and application checks too.

Recheck upstream advisories/package manifests before any Next lint upgrade. Prefer a compatible upstream release that removes or patches this dependency chain, then remove the local package and override only after the same coverage/behavior checks pass. Do not change rule implementations silently, fabricate an upstream patch version, or publish this private fork as if maintained by Vercel.
