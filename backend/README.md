# Backend

This directory contains the server-side contracts, migrations and functions used by BhashaYantra Web. Development uses synthetic fixtures or a local Supabase instance with the scoped configuration in supabase/config.toml. See the [architecture](../docs/ARCHITECTURE.md) and [project security policy](../SECURITY.md).

Run npm run backend:check and npm run backend:test at the repository root. Review each migration and grant in isolation. This repository includes no hosted credentials or database records.

For an isolated, browser-only hosted beta, set `BHASHAYANTRA_WEB_ORIGIN` in the Edge Functions environment to the approved HTTPS origin without a trailing slash or path. When present, it replaces the local and desktop browser origin list. Missing configuration keeps the existing origins. An invalid value denies requests carrying an Origin header. Calls without Origin still need each handler's authorization. Keep the isolated setting out of shared production configuration.
