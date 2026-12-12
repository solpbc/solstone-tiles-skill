# dual-use shareable tiles and viewer-marker fallback

one `.tile` can run against your journal in the solstone app (on releases with journal tiles enabled) and fall back cleanly to a labelled 14-day William Shakespeare sample on external web galleries (`webtil.es`, Appmosphere, `mu.social`, standalone local servers) using the same unchanged MIT `lib/solstone-tile.js` interface.

## when to include vs. omit `/demo/*`

- **private tile (default for owner tiles and agent suggestions):** omit `/demo/*` entirely. use `assets/starter-private/` (`connect()` only). native apps assemble every package byte eagerly, so private tiles stay lean and carry no sample data.
- **shareable gallery or demo tile (opt-in):** use `assets/starter-shareable/` and run `node scripts/build-demo.mjs <tile-dir> --mode shareable`. keep the total packed CAR at or below `246 KB` and every single file at or below `64 KB`.

## source selector pattern

supporting solstone app releases serve a static 2-line marker at `/.well-known/web-tiles/solstone.js` (`export const proto = 'solstone.journal.tile'; export const v = 1`). never guess from `window.self !== window.top`, user-agent strings, hostnames, or discovery timeouts.

```js
import {connect} from './lib/solstone-tile.js';

const MARKER_PATH = '/.well-known/web-tiles/solstone.js';

async function hostOnly(marker) {
  const api = await connect(p => (p === MARKER_PATH ? Promise.resolve(marker) : import(p)));
  if (!api) return unavailable();
  try {
    return await mount(api);
  } catch (err) {
    api.close();
    throw err;
  }
}

async function start() {
  let marker;
  try {
    marker = await import(MARKER_PATH);
  } catch {
    const h = location.hostname;
    const legacy =
      location.protocol === 'tile:' || h === 'tile.invalid' || h.endsWith('.tile.invalid');
    if (legacy) return hostOnly(null);
    const check = await fetch(MARKER_PATH, {
      mode: 'same-origin', cache: 'no-store', redirect: 'error', credentials: 'omit'
    });
    if (check.status !== 404) return unavailable();
    showSampleContext();
    const {createLocal} = await import('./demo/local.js');
    const local = createLocal();
    let api = null;
    try {
      api = await connect(local.load);
      if (!api) {
        local.dispose();
        return unavailable();
      }
      return await mount(api, local.dispose);
    } catch (err) {
      api?.close();
      local.dispose();
      throw err;
    }
  }
  if (marker?.proto !== 'solstone.journal.tile' || marker?.v !== 1) return incompatible();
  return hostOnly(marker);
}
```

## non-negotiable rules

1. **select once at open; never fall back on error.** if the marker loads, any subsequent lock, empty journal, timeout, or error stays on the journal path and shows retry or unavailable. never swap to William after startup.
2. **legacy native protection:** earlier solstone app viewers without the marker route launch on `tile:` or `*.tile.invalid` and return `404` for `solstone.js`. the `legacy` guard keeps them strictly host-only.
3. **confirmed `404` only:** dynamic `import()` hides HTTP status (`404`, `500`, and blocked requests all throw `TypeError`). the single queryless same-origin `GET` confirms `status === 404` before loading `./demo/local.js`. any non-`404` status or fetch failure stays unavailable.
4. **zero sample execution on the live journal path:** keep `./demo/*` out of top-level imports, `<link rel="modulepreload">`, HTML, and CSS so live journal opens never fetch or parse sample code.
5. **visible sample labeling:** keep an accessible banner (`role="status"`) visible whenever William's fictional 1595/2025 sample is active, noting that preferences are temporary and opening records is unavailable outside the solstone app.
6. **never shadow `/.well-known/web-tiles/*`:** `demo/local.js` passes an in-memory test double to `connect(local.load)`. no file inside the `.tile` archive may live under `/.well-known/web-tiles/`.

## testing both modes with `web-tiles` `tile-kit preview`

- **standalone demo mode:** serve with `python3 <web-tiles>/scripts/tile-kit.py preview <tile-dir> --strict --promise-reply` (no marker route returns `404`, so the selector activates `./demo/local.js` immediately with zero `data.js` requests).
- **live bridge and scenarios mode:** run `--mock-handler <solstone-tiles>/scripts/journal-mock.mjs -- --scenario <normal|empty|partial|lower_bound|large|zero_vs_missing|removed_record|error>` and serve the 2-line marker at `/.well-known/web-tiles/solstone.js` in Playwright (for example via `page.route`), asserting **0 requests to `/demo/*`**.
