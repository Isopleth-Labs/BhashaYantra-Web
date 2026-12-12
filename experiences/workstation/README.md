# BhashaYantra browser workstation

Owner-authorized local migration of the existing desktop React/domain/UI.
Read [migration status](../../docs/BROWSER_MIGRATION.md) for parity, access,
privacy and production release blockers. Original desktop source remains safe.

Use root `npm run workstation:install`, `npm run dev`, `npm run check` and
`npm run build`. Each app has its own npm lock and TypeScript scope. The website
entry is `/workspace`; local development inspection is explicit and loopback-only.
Production always retains the real account/device gate, without copied secrets.

Preserve [LICENSE](./LICENSE.md) and [third-party notices](./THIRD_PARTY_NOTICES.md).
Do not copy environment values, private data, native code or database tooling here.
