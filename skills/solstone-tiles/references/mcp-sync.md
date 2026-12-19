# syncing tiles with a live journal via MCP

when connected to a solstone journal build that exposes `read_tiles` and `edit_tile`, use these two tools to inspect, fork, or suggest updates. tiles is included in the `everyday` and `everything` agent permission presets, unchecked in `custom` on `/authorize`, and off for new keys until the owner allows it at `/app/agents/` or via `solstone journal mcp permission set` (using `--preset everyday` or `--preset everything` with any `--facet` flags, or passing `--tiles` alone or alongside any existing `--category`, `--facet`, and `--places-precision` flags; `--preset` cannot be combined with `--category` or `--places-precision`, and `set` replaces the connection's whole permission set). when those tools are unavailable on a connection, pack a `.tile` archive with `web-tiles` so the owner can add it at `/app/tiles/` on a journal release that supports tiles.

## 1. inspect before editing (`read_tiles`, read-only)

- `read_tiles()` *(optional `state`: `suggested|installed`; `origin`: `this_agent|other_agent|owner_file|public_record|bundled`)*: list tiles, CIDs, sizes, and origins.
- `read_tiles({ tile_id, version? })`: read the full MASL manifest and resource index (no file bodies). `version` accepts `"active"` (default), `"pending"`, or a manifest CID bound to that tile.
- `read_tiles({ tile_id, path, version?, start_line?, line_count?, offset?, max_bytes?, encoding? })`: read a bounded slice (`max_bytes` `1..=131072`, default `65536`; `encoding` defaults to `"utf8"` for text and `"base64"` otherwise).

## 2. create, fork, or copy-on-write edit (`edit_tile`)

- **required `operation_id` to save:** pass `operation_id` matching `^[a-zA-Z0-9._:-]{1,128}$` on every non-`dry_run` call. reuse the same `operation_id` **only** when retrying the identical edit after a transport error.
- **create a new suggestion:** omit `tile_id`, and pass `operation_id`, `manifest`, and `resources` (or `car_base64` to submit a whole `.tile` archive in place of deltas).
- **edit your connection's own tile:** pass `tile_id`, **`base_manifest_cid`** (**pending-first:** pass `pending_manifest_cid` from `read_tiles` if present, otherwise `active_manifest_cid`), `operation_id`, and only what changed: `delete_paths`, `resources` (upserted after deletions), `patches: [{ path, old_text, new_text }]` (applied in order after `resources`, requiring a unique exact match in the UTF-8 file; `maxItems: 128` each for `resources`, `delete_paths`, and `patches`), and `manifest` (partial merge). untouched blobs and unknown top-level manifest keys (including `protocols`) are preserved by CID.
- **remix another tile:** `other_agent`, `owner_file`, `bundled`, and `public_record` tiles are read-only for your connection. pass `fork_from: { tile_id, manifest_cid }` (omitting `tile_id`) to fork into a new suggestion with your deltas applied.
- **validate first:** pass `dry_run: true` to check MASL, icon, byte caps, and WASM rules without saving.

## 3. package limits, private vs. shareable sizing, and the `200 KiB` HTTP/1 ceiling

- **unified package limits (identical across `.tile` upload, ATProto import, and MCP `edit_tile` on tiles-enabled journal releases):** at most **`128` files**, **`1 MiB`** per file, **`1 MiB`** manifest, and **`4 MiB` total counted across every resource path** (repeated identical blobs count once per path). resource paths must use safe ASCII `[A-Za-z0-9/._~-]` (leading `/`, `1..=512` bytes, no trailing `/` except `/`). `tile-kit validate --profile locked --strict` and `tile-kit pack --profile locked --strict` enforce these exact limits. `.tile` uploads accept up to **`6 MiB`** on the wire to accommodate the manifest and CAR framing.
- every HTTP/1 MCP request is capped at **`200 KiB`** (`204,800 B` serialized JSON), so keep each inline file at or below ~120 KiB raw (and generated demo modules at or below `64 KB` each).
- **private suggestions (default):** build from `assets/starter-private/` (`node scripts/build-demo.mjs <dir> --mode private`) so no `/demo/*` files are uploaded.
- **shareable multi-file suggestions (`> 200 KiB` total, up to `4 MiB` across all paths):** create the working private base first, then chain `edit_tile` calls using each returned `manifest_cid` as `base_manifest_cid` (adding `/demo/*` batches under `150 KiB` per request and switching `app.js` last). use a fresh `operation_id` per logical edit, retry with the same `operation_id` on transport errors, and re-read on `conflict`.
- **converting shareable to private:** replace `app.js` with the host-only entry and pass all `/demo/*` paths in `delete_paths` in one atomic `edit_tile` call.
- **larger single assets (`> ~120 KiB`, up to `1 MiB`) or offline delivery:** pack a `.tile` archive with `web-tiles` `tile-kit pack --profile locked --strict` and let the owner upload it at `/app/tiles/` (same package limits: **`128` files, `1 MiB` per file, `4 MiB` total across all paths, `6 MiB` `.tile` upload**).

## 4. owner-action boundaries

- nothing is added or replaces a live tile until the owner reviews and approves it at `/app/tiles/`. always tell the owner no live change happened yet and point them to `/app/tiles/`.
- `read_tiles` and `edit_tile` never read live journal records or per-tile runtime `api.store` preferences.
