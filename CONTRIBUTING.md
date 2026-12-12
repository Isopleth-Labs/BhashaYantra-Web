# Contributing to BhashaYantra Web

Use the repository's issue forms for bugs, features, documentation, accessibility and language support. Search existing issues first. Use [private security reporting](SECURITY.md) for vulnerabilities and the service support channel for account or licence questions.

1. Fork the repository and create a branch for one change. Discuss broad changes in an issue before writing a large patch.
2. Use the [local setup](README.md#run-locally), the committed lockfiles and synthetic data. For an integration change, use an isolated development backend.
3. For a language or script change, include the affected locale, keyboard layout and a short example. Cover the relevant composition, corrections and display behavior. For content or dataset additions, identify the source, version and licence.
4. Run `npm run check`, `npm run build` and `npm run security:built`. Summarize the change, test results and relevant accessibility or input-method checks in your pull request.
5. Submit material you have authority to contribute under the applicable repository terms. Keep third-party attribution with the material. Use synthetic examples in screenshots, issues, patches and logs.

A maintainer reviews each change before it can merge into `main`.
