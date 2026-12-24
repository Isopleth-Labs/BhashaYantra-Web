---
id: by-security
paths:
  - "backend/supabase/**"
  - "app/workspace/**"
  - "experiences/workstation/**"
  - "public/_headers"
  - "scripts/**"
  - ".github/workflows/**"
---

Flag changes that expose secrets or server code to the browser, weaken CSP or framing restrictions, or make local preview privileges available in production. Check that Workstation still opens through a fresh document with its own security policy.

For backend changes, verify server-side identity and resource ownership, RLS, OTP expiry and atomic consumption, and enforcement of licence and device limits. Flag renewals that shorten permanent access or change an existing allowance. Ask for a focused isolated regression test for any concrete gap. Never use production accounts or real payments.
