# Narrow dynamic-import scanner security fork

This private package is based on the MIT-licensed, published
`vite-plugin-dynamic-import@1.6.0` distribution. The parser, resolver, dynamic
import transformation, prebundle hook, public exports and TypeScript
declarations are unchanged. Published files are stored under `lib/` so the
repository does not mistake reviewed source for ignored build output.

Only the synchronous file matcher changes: `fast-glob.sync` is replaced with
`tinyglobby.globSync` in both the CommonJS and ESM entry points. The dependency
changes accordingly. `expandDirectories: false` is intentional: tinyglobby's
default expands directory patterns, unlike fast-glob. Other matching defaults
used by this plugin (relative results, files only, case sensitivity, hidden-file
exclusion and symlink following) remain equivalent.

This plugin's validated glob patterns are relative: `dynamicImportToGlob`
rejects variable absolute/drive-prefix imports before scanning, and the
resolver rewrites absolute alias locations to `./` or `../` paths. Therefore
tinyglobby's different default result mode for an absolute input cannot affect
this adapter. Regression fixtures cover absolute-input rejection, absolute
alias resolution and native Windows importer/replacement separators. Direct
matcher comparison separately confirms that other consumers of absolute
patterns must request `absolute: true`; this fork does not silently expand
the plugin's existing import contract.

The reason is [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm):
`braces` through 3.0.3 has no published patched version at this checkpoint.
Replacing the actual scanner removes its `fast-glob → micromatch → braces`
chain; no advisory is suppressed or package renamed to evade audit detection.

## Provenance and verification

`PROVENANCE.json` records the official npm tarball integrity, upstream Git
commit and SHA-256 digests of original distribution bytes and committed fork
bytes. `LICENSE.txt` preserves the original copyright and MIT licence.
The wildcard `dist/` subpath export maps to the corresponding `lib/` files
for compatibility with existing callers.

Run `node --test scripts/dynamic-import-regression.test.mjs` from the repository
root. Tests exercise the actual exported plugin's transform and prebundle
hooks, dispatch generated imports, check default `node_modules` exclusion,
loose/strict directory matching, extension braces and callbacks. They also
check declared upstream hashes and the maintained fork's file digests.

This fork introduces a maintenance obligation, not a general security
certification. Reevaluate it when upstream adopts a safe matcher, preserve
licence/provenance on upgrades and rerun regression/build checks before release.

Primary references:

- [Upstream tagged implementation and API](https://github.com/vite-plugin/vite-plugin-dynamic-import/tree/v1.6.0)
- [Official npm 1.6.0 archive](https://registry.npmjs.org/vite-plugin-dynamic-import/-/vite-plugin-dynamic-import-1.6.0.tgz)
- [tinyglobby migration guide](https://superchupu.dev/tinyglobby/migration)
- [tinyglobby matcher options](https://superchupu.dev/tinyglobby/documentation)
