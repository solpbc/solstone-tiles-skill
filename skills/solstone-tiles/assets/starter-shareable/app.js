// Dual-use entry implementing the viewer-marker selector:
//   1. Import /.well-known/web-tiles/solstone.js -> valid marker stays host-only.
//   2. On import rejection, legacy native spaces (tile:, *.tile.invalid) stay host-only.
//   3. Elsewhere, one queryless same-origin GET confirming 404 loads lazy ./demo/local.js.
//   4. Any ambiguous status or failure stays unavailable and never swaps to William.

import {connect} from './lib/solstone-tile.js';

const MARKER_PATH = '/.well-known/web-tiles/solstone.js';
const root = document.getElementById('app');
const sampleBanner = document.getElementById('sample-banner');

const COVERAGE_LABELS = {
  exact: 'exact',
  no_data: 'no data',
  partial: 'partial',
  lower_bound: 'at least',
};

function el(tag, attrs = {}, text = null) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined) node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = String(text);
  return node;
}

function shiftIsoDay(iso, deltaDays) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function coverageLabel(code) {
  return Object.hasOwn(COVERAGE_LABELS, code) ? COVERAGE_LABELS[code] : 'partial';
}

function showMessage(title, detail) {
  const card = el('section', {class: 'card'});
  card.append(el('h1', {}, title), el('p', {class: 'muted'}, detail));
  root.replaceChildren(card);
}

function showSampleContext() {
  sampleBanner.hidden = false;
}

function incompatible() {
  showMessage('update required', 'update the solstone app to open this tile.');
}

function unavailable() {
  showMessage('journal unavailable', 'reopen this tile in the solstone app to try again.');
}

// Shared renderer: sees only the verbatim solstone-tile.js API (zero source branches).
async function mount(api, dispose) {
  let closed = false;
  let renderSeq = 0;
  let activeFacet = '';
  let statusText = '';

  const teardown = () => {
    if (closed) return;
    closed = true;
    renderSeq += 1;
    window.removeEventListener('pagehide', teardown);
    api.close();
    dispose?.();
  };

  const failTerminal = () => {
    if (closed) return;
    teardown();
    unavailable();
  };

  window.addEventListener('pagehide', teardown, {once: true});
  api.onError = failTerminal;

  const today = api.ready?.context?.today;
  if (typeof today !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(today)) {
    teardown();
    unavailable();
    return;
  }

  try {
    const saved = await api.store.get('facet');
    if (closed) return;
    if (typeof saved?.value === 'string') activeFacet = saved.value;
  } catch {
    if (closed) return;
    // Ignore preference read errors.
  }

  const from = shiftIsoDay(today, -13);
  let facets = [];

  function refresh() {
    if (closed) return;
    const seq = renderSeq + 1;
    render().catch(() => {
      if (!closed && renderSeq === seq) failTerminal();
    });
  }

  async function render() {
    const seq = ++renderSeq;
    const rangeParams = activeFacet
      ? {from, to: today, facet: activeFacet, limit: 20}
      : {from, to: today, limit: 20};
    const [speakersPage, bodyPage, photosPage] = await Promise.all([
      api.read('speakers', rangeParams),
      api.read('bodyDays', {from, to: today, limit: 14}),
      api.read('photos', rangeParams),
    ]);
    if (closed || seq !== renderSeq) return;

    const nodes = [];
    const header = el('section', {class: 'card'});
    const topRow = el('div', {class: 'row'});
    topRow.append(
      el('h1', {}, 'last 14 days'),
      el('span', {class: 'badge', 'data-testid': 'range'}, `${from} to ${today}`),
      el('span', {class: 'badge', 'data-testid': 'coverage'}, coverageLabel(speakersPage.coverage))
    );
    header.append(topRow);

    const pills = el('div', {class: 'row'});
    const addPill = (id, label) => {
      const btn = el(
        'button',
        {type: 'button', 'aria-pressed': id === activeFacet ? 'true' : 'false'},
        label
      );
      btn.addEventListener('click', async () => {
        if (closed) return;
        activeFacet = id;
        try {
          if (id) await api.store.put('facet', id);
          else await api.store.delete('facet');
        } catch {
          // Preferences are best-effort.
        }
        refresh();
      });
      pills.append(btn);
    };
    addPill('', 'all facets');
    for (const f of facets) addPill(f.id, f.name);
    header.append(pills);
    if (statusText) header.append(el('p', {class: 'muted', role: 'status'}, statusText));
    nodes.push(header);

    const spCard = el('section', {class: 'card'});
    spCard.append(el('h2', {}, 'conversations'));
    if (!speakersPage.items.length) {
      spCard.append(el('p', {class: 'muted'}, 'no spoken lines in this window.'));
    } else {
      const ul = el('ul', {class: 'list', 'data-testid': 'speakers'});
      for (const sp of speakersPage.items.slice(0, 6)) {
        const li = el('li');
        li.append(el('span', {}, `${sp.name} (${sp.lines} lines)`));
        if (sp.latest_open_handle) {
          const openBtn = el('button', {type: 'button'}, 'open');
          openBtn.addEventListener('click', async () => {
            if (closed) return;
            try {
              await api.openRecord(sp.latest_open_handle);
            } catch (err) {
              if (closed) return;
              statusText =
                err?.code === 'not_available'
                  ? 'opening records is unavailable right now.'
                  : 'could not open that record.';
              refresh();
            }
          });
          li.append(openBtn);
        }
        ul.append(li);
      }
      spCard.append(ul);
    }
    nodes.push(spCard);

    const bodyCard = el('section', {class: 'card'});
    bodyCard.append(el('h2', {}, 'movement & sleep'));
    const bodyItems = bodyPage.items || [];
    if (!bodyItems.length) {
      bodyCard.append(el('p', {class: 'muted'}, 'no body readings in this window.'));
    } else {
      const latest = bodyItems[bodyItems.length - 1];
      const steps = latest.movement?.[0]?.steps;
      const asleep = latest.nights?.[0]?.asleep_seconds;
      const stepsLabel =
        typeof steps === 'number' ? `${steps.toLocaleString()} steps` : 'steps missing';
      const sleepLabel =
        typeof asleep === 'number' ? `${(asleep / 3600).toFixed(1)} h asleep` : 'sleep missing';
      bodyCard.append(
        el('p', {class: 'muted', 'data-testid': 'body-summary'}, `${latest.day}: ${stepsLabel} · ${sleepLabel}`)
      );
    }
    nodes.push(bodyCard);

    const photoCard = el('section', {class: 'card'});
    photoCard.append(el('h2', {}, 'photos'));
    const photos = (photosPage.items || []).filter(p => p.has_thumb).slice(0, 6);
    if (!photos.length) {
      photoCard.append(el('p', {class: 'muted'}, 'no thumbnails available in this selection.'));
    } else {
      const grid = el('div', {class: 'grid', 'data-testid': 'photos'});
      for (const p of photos) {
        const box = el('div', {class: 'photo-card'});
        const img = el('img', {class: 'thumb', alt: p.title});
        box.append(img, el('p', {class: 'muted'}, p.title));
        grid.append(box);
        api
          .thumbnail(p.ref)
          .then(src => {
            if (!closed && seq === renderSeq && src) img.src = src;
          })
          .catch(() => {});
      }
      photoCard.append(grid);
    }
    nodes.push(photoCard);

    root.replaceChildren(...nodes);
  }

  try {
    const facetsPage = await api.read('facets', {limit: 50});
    if (closed) return;
    facets = facetsPage.items || [];
    if (activeFacet && !facets.some(f => f.id === activeFacet)) activeFacet = '';
    await render();
  } catch (err) {
    if (closed) return;
    teardown();
    throw err;
  }
}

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
      mode: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      credentials: 'omit',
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

start().catch(unavailable);
