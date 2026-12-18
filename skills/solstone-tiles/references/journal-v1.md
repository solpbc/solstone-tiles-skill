# reading a solstone journal (`journal.v1`)

bundle verbatim `assets/client/solstone-tile.js` (MIT) at `/lib/solstone-tile.js`. use external ES module scripts and render all journal strings with `textContent` (never `innerHTML`).

## client API (`lib/solstone-tile.js`)

```js
import {connect} from './lib/solstone-tile.js';

const api = await connect();
if (!api) {
  // no host bridge present
}
const {today, timezone} = api.ready.context;
const page = await api.read('activities', {from: today, to: today, limit: 20});
```

- `connect(load?, timeout?)` checks `/.well-known/web-tiles/solstone.js` first, then `/.well-known/web-tiles/data.js`, runs pull-idempotent `sys.discover` (with empty params `{}`), and limits concurrent `read()` calls to 3 (leaving room for `openRecord` and `store`).
- **never `await data.listen()`** for an initial payload. always use `solstone-tile.js` (`connect()` and `api.discover()`).
- check `api.ready?.capabilities?.ops` for full operation names (`journal.v1.photos`), and pass only the short suffix (`'photos'`) to `api.read(name, params)`.
- optional manifest declaration `"protocols": { "solstone.journal": { "version": 1 } }` describes compatibility only; it grants no access.

## `journal.v1.*` read operations

inclusive dates `from` and `to` use ISO `YYYY-MM-DD` in `api.ready.context.timezone`, spanning `1..=366` days through `today`. omit unused optional parameters (`additionalProperties: false` on params).

| short name | params (besides `limit`, `cursor` where paged) | result shape |
|---|---|---|
| `facets` | none | `items: [{ id, name, description? }]` |
| `entities` | `facet?`, `q?` | `items: [{ id, ref, name, type?, facets[], has_photo, open_handle }]` |
| `entity` | `ref` *(from `entities`)* | `{ id, ref, name, type?, facets[], has_photo, description?, open_handle, notes_page }` |
| `speakers` | `from`, `to`, `facet?` | `items: [{ id, name, lines, latest_open_handle? }]` *(includes `owner`, `unknown`)* |
| `transcriptLines` | `from`, `to`, `facet?` | `items: [{ day, time?, speaker?, speaker_id?, speaker_candidate?, untimed?, text, open_handle, screen_ref? }]` |
| `glows` (optional) | `from`, `to` | `items: [{ day, text, truncated? }]` |
| `bodyDays` | `from`, `to` | `items: [{ day, open_handle, movement[], readings[], nights[] }]` *(per-source arrays; sleep on waking morning; missing !== `0`)* |
| `places` | `from`, `to` | `items` *(stays/visits)* + ranked `places: [{ id, name, visits }]` |
| `photos` | `from`, `to`, `facet?`, `q?`, `entity?` | `items: [{ day, time?, ref, title, description?, facet_ids?, has_thumb, open_handle }]` |
| `activities` | `from`, `to`, `facet?`, `entity?` | `items: [{ id, ref, day, start?, end?, duration_sec?, kind?, title, facet, participants[], participant_ids[], open_handle }]` |
| `activityRollup` | `from`, `to`, `group_by`, `facet?`, `entity?` | `groups: [{ key, count }]`, `total` *(`group_by`: `month\|day\|hour\|facet\|activity\|person`; `facet` and `person` keys are IDs, join via `facets`/`entities` for display names)* |
| `coPresence` | `from`, `to`, `facet?` | `people[]` + `edges: [{ a, b, activities, days }]` |
| `search` | `from`, `to`, `q`, `facet?` | `items: [{ day, kind, snippet, ref, open_handle }]` *(`calendar\|notes\|documents\|transcripts\|messages\|experiences`)* |
| `media` | `ref`, `variant?` (`"thumb"`) *(no `limit`/`cursor`)* | `{ state: "ok", eof: true, mime: "image/jpeg", width, height, served: "thumb", bytes_b64, total_bytes }` or `{ state: "unavailable"\|"unsupported", eof: true }` |

## glow text

check `api.ready?.capabilities?.ops?.includes('journal.v1.glows')` before calling `await api.read('glows', {from, to})`. if the operation is missing or the read rejects with `err.code === 'not_available'`, show that glows are unavailable. `no_data` means the range has no glow lines. never switch to sample data in the viewer.

each row contains the day and words the owner typed or spoke, with speech transcribed. days come newest first, with recordings in time order, then lines in time order within each recording. a long line can span rows of up to 8,192 UTF-8 bytes each. count rows as lines or fragments, never as individual glows. the read returns no audio, camera descriptions or handles. coverage can be `partial` while speech is still being transcribed or if transcription failed.

## paging, coverage, media, store, and errors

- **paging:** `limit` is `1..=100` (default `50`). when `has_more` is `true`, repeat the exact query with `cursor: page.next_cursor`. wire limits: `65,536 B` max message, `49,152 B` max page, `45,056 B` max raw JPEG thumbnail (`60,076` base64 chars).
- **coverage honesty:** always inspect `coverage` (`exact`, `no_data`, `partial`, `lower_bound`) and row `truncated: true`. never render `partial` or missing days as zero. allow extra response fields and unknown enum values.
- **thumbnails:** use `await api.thumbnail(ref)` on `photos[].ref`, `entities[].ref`, `entity.ref`, or `transcriptLines[].screen_ref`. do **not** pass `activities[].ref` or `search[].ref` (`media` returns `unsupported`; `thumbnail()` returns `null`).
- **navigation and tokens:** call `api.openRecord(handle)` **only** in response to an explicit owner click or tap. never cache `ref`, `open_handle`, or `cursor` across tile reopenings.
- **per-tile preferences (`api.store`):** strings only (`1..=128 B` keys, `<= 4,096 B` values, `64` keys, `65,536 B` total). store UI preferences only. never write journal content into `api.store`, and never use browser `localStorage`, `IndexedDB`, or `store.js`.
- **errors (`err.code`):** `invalid` (fix request), `expired_continuation` (restart paging from page 1), `not_available` (unavailable state), `quota` (back off or shrink request), `partial` (incomplete result), `temporary_failure` (offer retry). always call `api.close()` on `pagehide` or unmount.

exact executable JSON Schemas and golden vectors live in `references/schemas/`.
