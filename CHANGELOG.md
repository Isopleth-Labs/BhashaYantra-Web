# Changelog

## v2.0.0-rc.1 — prepared designation

- Arena Fluid improves edit projection, word corrections and caret transitions across 25 language–script packs.
- HyperCore Prime integrates the browser Workstation with production-build validation and repeatable Office export checks.
- Local release acceptance covers Arena, Workstation, corpus, keyboard navigation and build boundaries. Hosted V2 acceptance remains pending.
- V2 authentication keeps password sessions renewable after OTP cancellation and retires a cancelled OTP write only if its original grant still owns the storage slot.
- The V2 storage reader rejects a cancelled grant on reload even while another tab holds the deletion lock, provided the browser allows the retirement marker to persist.
- Independent V2 grant markers protect concurrent cancellations and notify open peers. Local sign-out retires tagged browser credentials before the remote response.

## V1.0

- Initial live website, Arena practice entry and account-gated Workstation.
- Existing hosted account, licence and device infrastructure remains the service of record.
