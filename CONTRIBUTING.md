# Contributing to BhashaYantra Web

Use the [issue forms](https://github.com/Isopleth-Labs/BhashaYantra-Web/issues/new/choose) for bugs, features, documentation, accessibility, and language support. Search existing issues first. Use [private security reporting](SECURITY.md) for vulnerabilities and [product support](SUPPORT.md) for account or licence questions.

## Where to start

- **Developers** can work on documentation, reproducible fixes, or tests for a specific workflow. [Getting started](README.md#getting-started) · [Architecture](docs/ARCHITECTURE.md)
- **Translators and language experts** can review phrasing, practice passages, script rendering, or input behaviour for one locale. [Language catalogue](app/play/linguistics/catalogue.ts)
- **Designers and accessibility reviewers** can document an interaction, keyboard or screen-reader workflow, or wording issue with a concrete example. The approved website design is the baseline for any review.

The [contributor tasks](docs/CONTRIBUTOR_TASKS.md) include small starting points and review requests.

## Language and input methods

Include the pack ID, script, device, browser, and keyboard or input method. Provide short sample text and the expected result. If you add or correct practice content, include its source and licence. For a language review, describe the change in a form a second speaker can check.

## Pull requests

1. Fork the repository and create a branch for one change. Discuss broad changes in an issue before writing a large patch.
2. Use the [local setup](README.md#getting-started), the committed lockfiles, and synthetic data. For an integration change, use an isolated development backend.
3. Include before-and-after evidence for a visible change. For a language or script change, cover the relevant composition, corrections, and display behaviour.
4. For source changes, run `npm run check`, `npm run build`, and `npm run security:built`. For documentation, verify the commands, links, and rendered Markdown. Summarize the checks you ran in your pull request.
5. Submit material you have authority to contribute under the applicable repository terms. Keep third-party attribution with the material. Use synthetic examples in screenshots, issues, patches and logs.

A maintainer reviews each change before it can merge into `main`.
