---
id: by-browser
paths:
  - "app/**"
  - "experiences/workstation/**"
  - "scripts/workstation-*.browser.mjs"
---

Report concrete regressions with a reproduction path. For homepage changes, check deferred loading, reduced motion, native scrolling, duplicate animation work and cleanup across repeated navigation. Require comparable traces for performance claims.

For typing and navigation changes, check keyboard focus after Escape, IME composition, accessible names and touch targets. For Workstation layout changes, check the editor after keyboard resize, visible controls at 568 × 320 and scrolling to the last Exam Practice passage at 390 × 844. Distinguish emulation from physical keyboard evidence. Keep Arena and the separately packaged production Focus Typing runtime distinct.
