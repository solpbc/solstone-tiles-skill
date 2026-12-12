# Third-Party Notices

`solstone-tiles-skill` has **no third-party or vendored runtime dependencies**.

- `skills/solstone-tiles/scripts/build-demo.mjs` and `skills/solstone-tiles/scripts/journal-mock.mjs` use only Node.js 18+ built-in modules.
- `skills/solstone-tiles/assets/client/solstone-tile.js` and `skills/solstone-tiles/assets/demo-runtime/{engine,local}.js` use only standard browser ES modules and Web APIs.
- `scripts/build-dist.py` uses only the Python 3.10+ standard library.
- `skills/solstone-tiles/assets/william-sample/` contains a deterministic 14-day synthetic diary extract and six model-generated thumbnails derived from sol pbc's public synthetic diary repository (`solpbc/william_journal`, commit `90ffa9fc943eaed643ba31837576ca6e9bcfece5`), authored and licensed by sol pbc under the repository [MIT License](LICENSE).
- `assets/` and starter template `icon.png` files are procedurally generated PNG icons authored for this repository.

This skill layers on the open [DASL Web Tiles](https://webtil.es/) specification via [`solpbc/web-tiles-skill`](https://github.com/solpbc/web-tiles-skill) and packages manifests for the open [Agent Skills](https://agentskills.io) and [Agent Plugins 1.0.0](https://agent-plugins.org) specifications.
