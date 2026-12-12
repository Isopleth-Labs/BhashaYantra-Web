# BhashaYantra Web · भाषायंत्र

BhashaYantra Web is a browser-based typing and document workstation for Indian languages. Practice in Arena, prepare for typing and stenography exams, convert between KrutiDev and Unicode, or work with documents and spreadsheets in Workstation.

[Windows desktop edition](https://github.com/Isopleth-Labs/BhashaYantra) · [Architecture](docs/ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md) · [Roadmap](ROADMAP.md)

Founded by [@amitkumar-bit](https://github.com/amitkumar-bit) and published by [Isopleth Labs](https://github.com/Isopleth-Labs). See [project credits](AUTHORS.md) for maintenance and contributor attribution.

## Screenshots

| Arena typing practice | Workstation |
| --- | --- |
| ![Arena typing passage and timer](docs/media/arena.png) | ![Workstation editor and training navigation](docs/media/workstation.png) |

These screenshots show V2 using local sample data. The [homepage screenshot](docs/media/homepage-wide.png) shows the website artwork and main entry points.

## Run locally

Use Node.js 22.13 or later and npm. Clone the repository and install from the two checked-in lockfiles.

~~~sh
git clone https://github.com/Isopleth-Labs/BhashaYantra-Web.git
cd BhashaYantra-Web
node scripts/setup-local.mjs
npm ci
npm run workstation:install
npm run dev -- --port 5173
~~~

Open [Arena](http://127.0.0.1:5173/play) for Solo and Training. The [Workstation development fixture](http://127.0.0.1:5174/workstation/?preview=1) uses synthetic data and works only in a development build on loopback. For authentication and licence integration, use a separate test backend with the [backend setup notes](backend/README.md) and the configuration names in [.env.example](.env.example).

## Verify the source

~~~sh
npm run check
npm run build
npm run security:built
~~~

The [publication checksums](https://github.com/Isopleth-Labs/BhashaYantra-Web/blob/29188941caaa4c27ab511bb5e08fb9e9444789b2/release/SHA256SUMS.txt) cover the initial public source snapshot.

## Contribute

Use [issues](https://github.com/Isopleth-Labs/BhashaYantra-Web/issues/new/choose) for bugs, feature requests, accessibility and language improvements. Fork the repo and send a focused pull request for code or documentation changes. [Contribution guide](CONTRIBUTING.md)

Report security findings through the private channel in [SECURITY.md](SECURITY.md).

## Licensing

The original code listed in the licence inventory uses Apache-2.0. Workstation and backend files outside that scope retain their applicable terms. Branding, artwork, fonts, data and third-party components retain their applicable terms. [Licence scope](LICENSING.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Brand policy](TRADEMARKS.md)

## Windows desktop edition

The [desktop repository](https://github.com/Isopleth-Labs/BhashaYantra) covers the Windows application, including Hindi typing, KrutiDev conversion, practice, and stenography. Use that repository for Windows-specific documentation and issues.
