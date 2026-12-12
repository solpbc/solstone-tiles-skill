# Contributing to solstone-tiles-skill

Thank you for contributing to `solstone-tiles-skill`.

## Standards

- Keep this skill layered on [`solpbc/web-tiles-skill`](https://github.com/solpbc/web-tiles-skill). Do not duplicate generic CARv1, MASL, or DRISL tooling here.
- Keep `skills/solstone-tiles/assets/client/solstone-tile.js` byte-for-byte identical to the canonical client in `solstone-journal`.
- Maintain zero external runtime dependencies in `skills/solstone-tiles/scripts/*.mjs`, `skills/solstone-tiles/assets/demo-runtime/*.js`, and `scripts/build-dist.py`.
- Keep schemas under `skills/solstone-tiles/references/schemas/`, documentation, starter templates, and tests in sync.
- Run `make ci` before opening a pull request and confirm all Python and Node tests pass offline.
- Use only synthetic fixtures in sample data and tests. Never include real personal data, credentials, or secrets.

## License and DCO

Contributions are submitted under the same license as this repository (MIT, inbound = outbound).

Sign off your commits with the Developer Certificate of Origin (`git commit -s`), certifying that you have the right to submit the work under the repository license.

## Local setup

```bash
make install
make format
make ci
```

See [AGENTS.md](AGENTS.md) for architecture invariants and coding conventions.
