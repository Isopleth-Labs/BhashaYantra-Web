<div align="center">
  <img src="public/bhashayantra-medallion.png" width="84" height="84" alt="BhashaYantra medallion">
  <h1>BhashaYantra · <span lang="hi">भाषायंत्र</span></h1>
  <p><strong>Type in your language. Work without barriers.</strong></p>
  <p>Published by <a href="https://github.com/Isopleth-Labs">Isopleth Labs</a></p>
  <p>
    <a href="https://github.com/Isopleth-Labs/BhashaYantra-Web/actions/workflows/ci.yml?query=event%3Apull_request"><img src="https://github.com/Isopleth-Labs/BhashaYantra-Web/actions/workflows/ci.yml/badge.svg?event=pull_request" alt="Website checks for pull requests"></a>
    <a href="https://github.com/Isopleth-Labs/BhashaYantra-Web/actions/workflows/github-code-scanning/codeql"><img src="https://github.com/Isopleth-Labs/BhashaYantra-Web/actions/workflows/github-code-scanning/codeql/badge.svg?branch=main" alt="CodeQL on main"></a>
  </p>
  <p>
    <a href="#getting-started">Getting started</a> ·
    <a href="#product-features">Features</a> ·
    <a href="#language-support">Languages</a> ·
    <a href="docs/ARCHITECTURE.md">Architecture</a> ·
    <a href="CONTRIBUTING.md">Contribute</a> ·
    <a href="ROADMAP.md">Roadmap</a>
  </p>
  <img src="docs/media/homepage-wide.png" width="1200" alt="BhashaYantra homepage with gold Devanagari artwork and the Workstation and Arena entry points">
</div>

## Product features

BhashaYantra Web brings Indian-language typing, exam training, and document tools into one browser-based workstation.

| Arena | Workstation |
| --- | --- |
| ![Arena practice with a live passage and timer](docs/media/arena.png) | ![Workstation document editor and training navigation](docs/media/workstation.png) |
| Practice with 25 language–script packs and run timed typing tests. Arena processes input locally and stores practice activity in the browser. | Prepare for typing exams, practise stenography, convert between Unicode and KrutiDev, edit documents, and work with spreadsheets. Export documents as DOCX and spreadsheets as XLSX. |

Screenshots show the V2 interface with sample data. The official hosted service remains on V1. V2 is in isolated hosted acceptance. See the [roadmap](ROADMAP.md) for the remaining checks and planned work.

## Getting started

Use Node.js 22.13 or later and npm. Check the installed version first and upgrade Node.js if it is older, then clone the repository and install from both checked-in lockfiles.

```sh
node --version # expect v22.13.0 or later
git clone https://github.com/Isopleth-Labs/BhashaYantra-Web.git
cd BhashaYantra-Web
node scripts/setup-local.mjs
npm ci
npm run workstation:install
npm run dev -- --port 5173
```

Open [Arena](http://127.0.0.1:5173/play) for Solo and Training or the [Workstation development fixture](http://127.0.0.1:5174/workstation/?preview=1) for local sample data. The fixture works only in a loopback development build. Leave cloud settings unset for offline development and tests as described in [.env.example](.env.example). The [first-run verification record](docs/first-run-verification.md) documents a clean-checkout pass on Debian 12, including the Node.js version check above.

Loopback HTTP does not support connected sign-in. For authentication and licence testing, follow the [isolated backend setup](backend/README.md) and [protected V2 build instructions](docs/v2-turnstile.md). Use separate HTTPS origins for Workstation and CAPTCHA, the approved release manifest and both public widget keys.

```sh
npm run check
npm run build
npm run security:built
```

The [publication checksums](https://github.com/Isopleth-Labs/BhashaYantra-Web/blob/29188941caaa4c27ab511bb5e08fb9e9444789b2/release/SHA256SUMS.txt) cover the initial public source snapshot.

## Language support

Arena has 25 language–script packs, including Hindi in Devanagari, Tamil, Malayalam, Kannada, Punjabi in Gurmukhi, Urdu in Arabic script, and Santali in both Ol Chiki and Devanagari. Packs provide practice content. Keyboard layouts and input methods depend on the device and the selected mode.

See the [full catalogue](app/play/linguistics/catalogue.ts), [corpus and licence notices](public/arena-corpus/v1/NOTICE.txt), and [language contribution guide](CONTRIBUTING.md#language-and-input-methods).

## Architecture and security

The website and Arena use React and TypeScript with Vinext and Vite. Workstation is a separate Vite application served on the same origin. Supabase Auth, PostgreSQL policies, and Edge Functions enforce account access, licence entitlements, and registered installation limits on the server. [Architecture](docs/ARCHITECTURE.md) · [Backend setup](backend/README.md)

Report vulnerabilities through [GitHub private vulnerability reporting](https://github.com/Isopleth-Labs/BhashaYantra-Web/security/advisories/new). For other reports use the [issue forms](https://github.com/Isopleth-Labs/BhashaYantra-Web/issues/new/choose). [Security policy](SECURITY.md) · [Product support](SUPPORT.md)

## Contribute

Developers, translators, language experts, and designers can start with the [contributor tasks](docs/CONTRIBUTOR_TASKS.md) or the [contribution guide](CONTRIBUTING.md).

[@amitkumar-bit](https://github.com/amitkumar-bit) founded BhashaYantra and maintains the web project. See [project credits](AUTHORS.md) for contributor attribution.

## Licensing

Apache-2.0 covers the original source identified in the [path-level licence inventory](licence-inventory.json). Workstation and backend source outside that scope, and independently licensed code, fonts, data, and artwork, retain their applicable terms. The brand has a separate usage policy. [Licence scope](LICENSING.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Brand policy](TRADEMARKS.md)
