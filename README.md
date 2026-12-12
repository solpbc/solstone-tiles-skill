# solstone-tiles-skill

an [Agent Skill](https://agentskills.io) and zero-dependency authoring kit for building, testing, and syncing [solstone](https://solstone.app) journal Web Tiles (`journal.v1`), layered on [`solpbc/web-tiles-skill`](https://github.com/solpbc/web-tiles-skill).

maintained by [sol pbc](https://solpbc.org).

## what is inside

- `skills/solstone-tiles/SKILL.md`: Agent Skill instructions for building private journal tiles and shareable dual-use tiles.
- `skills/solstone-tiles/assets/client/solstone-tile.js`: verbatim MIT client shim for `journal.v1` reads, single-message JPEG thumbnails, per-tile preference storage, and native record navigation.
- `skills/solstone-tiles/references/`: protocol reference (`journal-v1.md`), viewer-marker fallback guide (`dual-use-fallback.md`), MCP sync guide (`mcp-sync.md`), hardened viewer UI conventions (`ui-conventions.md`), and all executable Draft 2020-12 JSON Schemas (`references/schemas/`).
- `skills/solstone-tiles/assets/william-sample/` and `assets/demo-runtime/`: a 14-day synthetic William Shakespeare diary sample (`2025-10-16` through `2025-10-29`) and pure-JavaScript `journal.v1` evaluator for offline preview and standalone gallery fallback.
- `skills/solstone-tiles/scripts/build-demo.mjs`: deterministic Node 18+ generator that installs `/lib/solstone-tile.js` (and `/demo/*` modules in `--mode shareable`).
- `skills/solstone-tiles/scripts/journal-mock.mjs`: line-delimited JSON mock handler for `web-tiles` `tile-kit preview --mock-handler`, supporting eight test scenarios (`normal`, `empty`, `partial`, `lower_bound`, `large`, `zero_vs_missing`, `removed_record`, `error`) and optional `--persist-store`.
- `skills/solstone-tiles/assets/starter-private/` and `starter-shareable/`: minimal private and dual-use starter tiles ready to copy, validate, preview, and pack.
- plugin and marketplace manifests at `.claude-plugin/` and `plugin.json` / `.agents/plugins/marketplace.json`.

## prerequisites and status

install [`solpbc/web-tiles-skill`](https://github.com/solpbc/web-tiles-skill) alongside this skill for `tile-kit` (`init`, `icon`, `validate`, `preview`, `pack`, `unpack`, and `inspect`).

offline authoring, schema validation, local preview mocks, and standalone William fallback work today with Node 18+ and Python 3.10+. live journal tile viewing requires a `solstone-journal` release with journal tiles enabled and a supporting solstone app release; MCP sync (`read_tiles` and `edit_tile`) additionally requires a journal build with MCP tile suggestions enabled.

## install

### Agent Skills CLI (Claude Code, Codex, Cursor, Gemini CLI, and others)

```bash
npx skills add solpbc/web-tiles-skill
npx skills add solpbc/solstone-tiles-skill
```

### GitHub CLI (`gh skill`)

```bash
gh skill install solpbc/web-tiles-skill
gh skill install solpbc/solstone-tiles-skill
```

### Claude Code / Claude on the web

from Claude Code:

```bash
claude plugin marketplace add solpbc/solstone-tiles-skill
claude plugin install solstone-tiles@solpbc-solstone-tiles
```

from Claude on the web (`claude.ai/customize/plugins/yours`): choose **Add > Add marketplace** and enter `https://github.com/solpbc/solstone-tiles-skill`, or upload `solstone-tiles-skill-v<version>.zip` from [GitHub Releases](https://github.com/solpbc/solstone-tiles-skill/releases) under **Customize > Skills**.

### Codex / ChatGPT plugins

from Codex:

```bash
codex plugin marketplace add solpbc/solstone-tiles-skill
codex plugin add solstone-tiles@solpbc-solstone-tiles
```

from ChatGPT Work (`chatgpt.com/plugins`): upload `solstone-tiles-agent-plugin-v<version>.zip` from [GitHub Releases](https://github.com/solpbc/solstone-tiles-skill/releases).

### direct clone or copy

clone the repository and point your agent at `skills/solstone-tiles/SKILL.md`. both helper scripts run directly on Node 18+ with no `npm install`.

## quick start

```bash
# start a private journal tile (no bundled sample bytes)
cp -r skills/solstone-tiles/assets/starter-private ./my-tile
node skills/solstone-tiles/scripts/build-demo.mjs ./my-tile --mode private

# or generate a shareable dual-use tile with the labelled William sample fallback
cp -r skills/solstone-tiles/assets/starter-shareable ./my-shareable-tile
node skills/solstone-tiles/scripts/build-demo.mjs ./my-shareable-tile --mode shareable

# validate and pack using tile-kit from solpbc/web-tiles-skill
python3 /path/to/web-tiles-skill/skills/web-tiles/scripts/tile-kit.py validate ./my-tile --profile locked --strict
python3 /path/to/web-tiles-skill/skills/web-tiles/scripts/tile-kit.py preview ./my-tile --strict --promise-reply \
  --mock-handler skills/solstone-tiles/scripts/journal-mock.mjs -- --scenario normal
python3 /path/to/web-tiles-skill/skills/web-tiles/scripts/tile-kit.py pack ./my-tile --out ./my-tile.tile --profile locked --strict
```

## development and testing

```bash
make install   # verify local Python, Node, ruff, and pytest
make format    # auto-format Python scripts and tests
make test      # run pytest and node --test suites offline
make ci        # syntax checks, lint, format check, all tests, and dist build
make dist      # build deterministic release ZIPs in dist/
make clean     # remove dist/ and caches
```

all tests run completely offline without network access.

## license

licensed under [MIT](LICENSE). see [CONTRIBUTING.md](CONTRIBUTING.md), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), and [skills/solstone-tiles/PROVENANCE.md](skills/solstone-tiles/PROVENANCE.md).
