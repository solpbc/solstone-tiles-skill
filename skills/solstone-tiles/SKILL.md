---
name: solstone-tiles
description: build, test, and sync solstone journal Web Tiles (journal.v1) layered on web-tiles. bundles verbatim MIT solstone-tile.js, journal.v1 schemas, a 14-day synthetic William sample for viewer-marker fallback and offline preview, and journal MCP sync.
license: MIT
compatibility: works offline with Node 18+ using standard libraries only. requires the generic web-tiles skill (solpbc/web-tiles-skill) for tile-kit init, validate, preview, and pack.
metadata:
  author: sol pbc
  version: "0.1.0"
---

# solstone journal Web Tiles (`solstone-tiles`)

this skill layers on top of the generic **`web-tiles`** skill (`solpbc/web-tiles-skill`). never duplicate `tile-kit`. use `web-tiles` for `init`, `icon`, `validate`, `preview`, `pack`, `unpack`, and `inspect`, and use this skill for everything specific to solstone journals.

if `web-tiles` is not loaded in your workspace yet, install or fetch it from `https://github.com/solpbc/web-tiles-skill` before proceeding.

## choose private vs. shareable first

1. **private journal tile (default for owner tiles and agent suggestions):** start from `assets/starter-private/` and omit `/demo/*` so native apps never carry sample bytes on every open.
   - install client only: `node ${CLAUDE_SKILL_DIR}/scripts/build-demo.mjs <tile-dir> --mode private` *(or relative `node scripts/build-demo.mjs <tile-dir> --mode private`)*.
2. **shareable dual-use tile (opt-in for web galleries and demos):** start from `assets/starter-shareable/` and bundle the labelled 14-day William sample fallback (~183 KB demo modules, `<= 64 KB` per file, `<= 246 KB` packed CAR).
   - generate client and demo modules: `node ${CLAUDE_SKILL_DIR}/scripts/build-demo.mjs <tile-dir> --mode shareable` *(or relative `node scripts/build-demo.mjs <tile-dir> --mode shareable`)*.

## authoring workflow

1. **scaffold:** copy `assets/starter-private/` or `assets/starter-shareable/` into a clean working directory, or use `tile-kit init <dir> --template <starter-dir>`, and run `build-demo.mjs` to install verbatim MIT `/lib/solstone-tile.js` (and `/demo/*` if shareable). update `short_name` in `manifest.json`, and when generating a raster icon with `tile-kit icon` against a light `theme_color`, pass explicit contrasting `--bg` and `--fg` colors.
2. **read the contract:** load `references/journal-v1.md` (and exact schemas under `references/schemas/`) for `journal.v1.*` reads, `api.thumbnail(ref)`, `api.openRecord(handle)`, `api.store`, and error codes. check discovery before using optional reads such as `journal.v1.glows`.
   - always render journal text with `textContent` (never `innerHTML`).
   - keep `missing` distinct from `0`, surface `coverage` (`partial`, `lower_bound`, `no_data`), and allow extra fields and unknown enum values.
   - follow `references/ui-conventions.md` (Apple Lockdown Mode safe, `128x128` PNG `/icon.png`, no fake window chrome).
3. **validate strictly with `web-tiles`:**
   ```bash
   python3 <web-tiles>/scripts/tile-kit.py validate <tile-dir> --profile locked --strict
   ```
   fix every error and warning before previewing or packing (`--profile locked` enforces the `128` files, `1 MiB` per file, `4 MiB` per-path total, `1 MiB` manifest, and safe ASCII `[A-Za-z0-9/._~-]` path rules used by tiles-enabled journal releases).
4. **test both live-bridge scenarios and standalone fallback:**
   - **live journal simulation (all scenarios):**
     ```bash
     python3 <web-tiles>/scripts/tile-kit.py preview <tile-dir> --strict --promise-reply \
       --mock-handler ${CLAUDE_SKILL_DIR}/scripts/journal-mock.mjs -- --scenario normal
     ```
     *(or relative `--mock-handler scripts/journal-mock.mjs`.)*
     scenarios: `normal`, `empty`, `partial`, `lower_bound`, `large`, `zero_vs_missing`, `removed_record`, `error` (`--error-code <code?>`), plus optional `--persist-store /tmp/kv.json`.
     note: for a **shareable** tile, serve the 2-line marker (`export const proto = 'solstone.journal.tile'; export const v = 1;`) at `/.well-known/web-tiles/solstone.js` in your test harness (for example Playwright `page.route`) when testing the live bridge, and assert **0 requests to `/demo/*`**.
   - **standalone web gallery fallback (shareable tiles only):** run `tile-kit preview <tile-dir> --strict --promise-reply` without a marker route (`404` on `solstone.js`) and assert the William sample banner is visible, all reads render cleanly, and **0 requests hit `data.js`**.
   - in Playwright checks against `tile-kit preview`, use `waitUntil: 'domcontentloaded'` plus an explicit selector (avoid `'networkidle'`, since the preview SSE stream stays open). check mobile (`390px`) and desktop (`760px+`) viewports with zero runtime `pageerror` events (in standalone mode, the two expected `404` network logs for `solstone.js` are normal).
5. **pack or sync to a journal:**
   - **offline `.tile` delivery:** `python3 <web-tiles>/scripts/tile-kit.py pack <tile-dir> -o <slug>.tile --profile locked --strict`.
   - **connected journal via MCP:** when a connected journal build has MCP tile suggestions enabled and exposes `read_tiles` and `edit_tile`, follow `references/mcp-sync.md` (keeping every HTTP/1 request under `200 KiB`). remind the owner nothing is added or updated until they approve it at `/app/tiles/`.

## reference map

- `references/journal-v1.md`: `solstone-tile.js` client API, `journal.v1.*` ops, paging, limits, and error codes.
- `references/dual-use-fallback.md`: viewer-marker selector, legacy `tile:` and `.tile.invalid` protection, and sample labeling.
- `references/mcp-sync.md`: `read_tiles` and `edit_tile` workflow, forking rules, and `200 KiB` chaining.
- `references/ui-conventions.md`: Apple Lockdown Mode safety, icons, visual palette, and honest coverage UI.
- `references/schemas/`: `vocabulary-envelope.v1.schema.json`, all `journal.v1` operation `*.schema.json` files, and `vectors.json`.
- `PROVENANCE.md`: licensing and synthetic William sample provenance.
