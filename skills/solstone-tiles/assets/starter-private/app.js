import {connect} from './lib/solstone-tile.js';

const root = document.getElementById('app');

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

async function mount(api) {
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
  };

  const failTerminal = () => {
    if (closed) return;
    teardown();
    showMessage('unable to refresh', 'reopen this tile in the solstone app to try again.');
  };

  window.addEventListener('pagehide', teardown, {once: true});
  api.onError = failTerminal;

  const today = api.ready?.context?.today;
  if (typeof today !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(today)) {
    teardown();
    showMessage('journal unavailable', 'reopen this tile in the solstone app to try again.');
    return;
  }

  try {
    const saved = await api.store.get('facet');
    if (closed) return;
    if (typeof saved?.value === 'string') activeFacet = saved.value;
  } catch {
    if (closed) return;
    // Ignore preference read errors and use all facets.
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
      el('span', {class: 'badge'}, `${from} to ${today}`),
      el('span', {class: 'badge'}, coverageLabel(speakersPage.coverage))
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

    // Speakers card
    const spCard = el('section', {class: 'card'});
    spCard.append(el('h2', {}, 'conversations'));
    if (!speakersPage.items.length) {
      spCard.append(el('p', {class: 'muted'}, 'no spoken lines in this window.'));
    } else {
      const ul = el('ul', {class: 'list'});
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

    // Body summary card (missing vs 0 kept distinct)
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
      bodyCard.append(el('p', {class: 'muted'}, `${latest.day}: ${stepsLabel} · ${sleepLabel}`));
    }
    nodes.push(bodyCard);

    // Photos contact sheet
    const photoCard = el('section', {class: 'card'});
    photoCard.append(el('h2', {}, 'photos'));
    const photos = (photosPage.items || []).filter(p => p.has_thumb).slice(0, 6);
    if (!photos.length) {
      photoCard.append(el('p', {class: 'muted'}, 'no thumbnails available in this selection.'));
    } else {
      const grid = el('div', {class: 'grid'});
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

async function start() {
  const api = await connect();
  if (!api) {
    showMessage('journal unavailable', 'open this tile in the solstone app to view your journal.');
    return;
  }
  try {
    await mount(api);
  } catch (err) {
    api.close();
    throw err;
  }
}

start().catch(() =>
  showMessage('unable to connect', 'reopen this tile in the solstone app to try again.')
);
