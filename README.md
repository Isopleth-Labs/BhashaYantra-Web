# BhashaYantra Web · भाषायंत्र

BhashaYantra is a browser-based typing and document workstation for Indian languages. Arena offers multilingual typing drills and training. Workstation covers typing tests, exam practice, stenography, editing and spreadsheet workflows.

[Hosted website (V1)](https://bhashayantra.isoplethlabs.workers.dev) · [Architecture](docs/ARCHITECTURE.md) · [Roadmap](ROADMAP.md) · [Windows desktop project](https://github.com/Isopleth-Labs/BhashaYantra)

## Screenshots

| Arena typing practice | Workstation |
| --- | --- |
| ![Arena typing passage and timer](docs/media/arena.png) | ![Workstation editor and training navigation](docs/media/workstation.png) |

These screenshots show V2 using local sample data. The [homepage screenshot](docs/media/homepage-wide.png) shows the website artwork and main entry points.

## Run locally

Use Node.js 22.13 or later and npm. Check the installed version first and upgrade Node.js if it is older, then clone the repository and install from the two checked-in lockfiles.

~~~sh
node --version # expect v22.13.0 or later
git clone https://github.com/Isopleth-Labs/BhashaYantra-Web.git
cd BhashaYantra-Web
node scripts/setup-local.mjs
npm ci
npm run workstation:install
npm run dev -- --port 5173
~~~

Open [Arena](http://127.0.0.1:5173/play) for Solo and Training. The [Workstation development fixture](http://127.0.0.1:5174/workstation/?preview=1) uses synthetic data and works only in a development build on loopback. For authentication and licence integration, use a separate test backend with the [backend setup notes](backend/README.md) and the configuration names in [.env.example](.env.example). The [first-run verification record](docs/first-run-verification.md) documents a clean-checkout pass on Debian 12, including the Node.js version check above.

## Verify the source

~~~sh
npm run check
npm run build
npm run security:built
~~~

## Contribute

Use [issues](https://github.com/Isopleth-Labs/BhashaYantra-Web/issues/new/choose) for bugs, feature requests, accessibility and language improvements. Fork the repo and send a focused pull request for code or documentation changes. [Contribution guide](CONTRIBUTING.md)

Report security findings through the private channel in [SECURITY.md](SECURITY.md).

## Licensing

The original code listed in the licence inventory uses Apache-2.0. Workstation and backend files outside that scope retain their applicable terms. Branding, artwork, fonts, data and third-party components retain their applicable terms. [Licence scope](LICENSING.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Brand policy](TRADEMARKS.md)

The official hosted service has separate release and acceptance controls. The [desktop project](https://github.com/Isopleth-Labs/BhashaYantra) is maintained in its own repository.
