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
