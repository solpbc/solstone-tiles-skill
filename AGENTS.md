# AGENTS.md

Guidance for coding agents and human contributors working in `solstone-tiles-skill`.

## Purpose and scope

This repository provides the solstone journal [Agent Skill](https://agentskills.io) (`skills/solstone-tiles/`) layered on [`solpbc/web-tiles-skill`](https://github.com/solpbc/web-tiles-skill). It bundles the `journal.v1` JSON Schemas, the MIT `solstone-tile.js` client shim, a pure-JavaScript synthetic William Shakespeare sample fallback for shareable tiles, local preview mock scenarios, and private and shareable starter tiles.

Keep generic DASL Web Tile tooling (`tile-kit.py` and `tile-kit.mjs`) in `solpbc/web-tiles-skill`. Do not copy or fork CARv1, DRISL, or MASL codecs into this repository.

## Engineering principles

- **Zero runtime dependencies.** `skills/solstone-tiles/scripts/*.mjs`, `skills/solstone-tiles/assets/demo-runtime/*.js`, and `scripts/build-dist.py` use Node 18+ and Python 3.10+ standard libraries only. Never add third-party runtime imports, vendored packages, or lockfiles.
- **Canonical client parity.** Never edit `skills/solstone-tiles/assets/client/solstone-tile.js` locally. Sync it verbatim from `solstone-journal/contracts/tiles/client/solstone-tile.js` and keep its SHA-256 test assertion updated when a deliberate protocol revision lands.
- **Schema fidelity.** Keep `skills/solstone-tiles/references/schemas/` byte-for-byte aligned with `solstone-journal/contracts/tiles/` (`vocabulary-envelope.v1.schema.json`, all 13 `journal.v1` operation `*.schema.json` files, and `vectors.json`). Keep `assets/demo-runtime/engine.js` conforming to those schemas and byte budgets (`49,152` B max page, `65,536` B max message, `45,056` B max raw thumbnail).
- **Viewer-marker fallback discipline.** Shareable starter code must select the source once at startup using `/.well-known/web-tiles/solstone.js`, preserve the `tile:` and `*.tile.invalid` legacy native host guard, require a confirmed same-origin HTTP `404` before dynamically importing `./demo/local.js`, close the client and dispose local state on startup failure or unmount, and never shadow `/.well-known/web-tiles/` with packaged files.
- **Starter template safety.** Render all journal text using `textContent` and DOM constructors. Never use `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval`, `new Function`, WebAssembly, Web Workers, `localStorage`, `sessionStorage`, `IndexedDB`, or remote URLs.
- **Fail loud.** Reject unknown CLI flags, unknown mock scenarios, corrupt `--persist-store` JSON, symlinked target paths (including dangling symlinks) in `build-demo.mjs`, oversized or malformed request envelopes in `engine.js`, and manifest version mismatches in `build-dist.py`.
- **Verify before claiming.** Run `make ci` before committing or reporting work done. Tests must run completely offline without network access.
- **Scanner-safe tree.** Keep every file under `skills/solstone-tiles/` below 256 KiB, keep generated demo modules at or below 64 KiB each, and commit no symlinks or nested `.tile` / `.zip` archives inside `skills/`.
- **Operator-driven releases.** Do not add `.github/workflows/` or automated publishing pipelines. Build release archives deterministically via `make dist` and publish manually.
- **No real personal data or secrets.** No real person's data enters this repository at any stage (fixtures, sample data, thumbnails, scripts, tests, logs, or telemetry), including in anonymized, aggregated, pseudonymized, encrypted, or otherwise transformed form. Every fixture, sample record, image, and test token in this repository must be wholly synthetic.

## Repository layout

- `skills/solstone-tiles/SKILL.md`: Primary Agent Skill specification.
- `skills/solstone-tiles/PROVENANCE.md`: Licensing and synthetic sample provenance.
- `skills/solstone-tiles/references/`: `journal.v1`, dual-use fallback, MCP sync, UI conventions, and executable JSON Schemas under `schemas/`.
- `skills/solstone-tiles/assets/client/solstone-tile.js`: Verbatim MIT client shim.
- `skills/solstone-tiles/assets/william-sample/`: 14-day synthetic diary dataset (`dataset.json`) and six metadata-stripped JPEG thumbnails (`thumbs/01..06.jpg`).
- `skills/solstone-tiles/assets/demo-runtime/`: Pure-JavaScript `engine.js` evaluator and `local.js` in-memory transport double.
- `skills/solstone-tiles/assets/starter-private/` and `starter-shareable/`: Ready-to-copy private and dual-use starter tiles.
- `skills/solstone-tiles/scripts/`: `build-demo.mjs` generator and `journal-mock.mjs` NDJSON preview mock handler.
- `assets/`: Plugin icon (`128x128`) and logo (`512x512`).
- `.claude-plugin/` and `plugin.json` / `.agents/plugins/`: Claude and Agent Plugins 1.0.0 manifests.
- `scripts/build-dist.py`: Deterministic release ZIP builder.
- `tests/`: Python (`pytest`) and Node (`node --test`) offline test suites.

## Commands

```bash
make install   # check local toolchains
make format    # format Python scripts and tests with ruff
make test      # run pytest and node --test offline
make ci        # full syntax, lint, format, test, and dist check
make dist      # generate deterministic dist/*.zip + SHA256SUMS.txt
make clean     # remove generated dist/ and caches
```
