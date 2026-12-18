// SPDX-License-Identifier: MIT
// Copyright (c) 2026 sol pbc

// Pure-JS journal.v1 evaluator shared by tile-bundled William demos and local preview mocks.
// Zero dependencies, no persistent storage, strict UTF-8 byte caps matching solstone-core-tiles.

export const PROTO = 'solstone.journal.tile';
export const VERSION = 1;
export const MAX_MESSAGE_BYTES = 65536;
export const MAX_PAGE_BYTES = 49152;
export const RESULT_BUDGET = MAX_PAGE_BYTES - 1024; // 48,128 B
export const MAX_THUMBNAIL_RAW_BYTES = 45056;
export const STORE_LIMITS = Object.freeze({
  max_key_bytes: 128,
  max_value_bytes: 4096,
  max_keys: 64,
  max_total_bytes: 65536,
});

export const BUILTIN_OPS = Object.freeze([
  'sys.discover',
  'store.get',
  'store.put',
  'store.delete',
  'store.list',
  'host.openRecord',
]);

export const READ_OPS = Object.freeze([
  'journal.v1.facets',
  'journal.v1.speakers',
  'journal.v1.bodyDays',
  'journal.v1.places',
  'journal.v1.photos',
  'journal.v1.entities',
  'journal.v1.entity',
  'journal.v1.media',
  'journal.v1.activities',
  'journal.v1.activityRollup',
  'journal.v1.coPresence',
  'journal.v1.search',
  'journal.v1.transcriptLines',
  'journal.v1.glows',
]);

const encoder = new TextEncoder();
const utf8Len = s => encoder.encode(s).length;
const jsonBytes = v => utf8Len(JSON.stringify(v));
const clone = v => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const GROUP_BY_SET = new Set(['month', 'day', 'hour', 'facet', 'activity', 'person']);

function err(code, message) {
  return {ok: false, error: {code, message: message || code}};
}
function ok(result) {
  return {ok: true, result};
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function parseIsoDay(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  if (y < 1 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const ms = Date.UTC(y, m - 1, d);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return ms;
}

function validateStoreKey(key, allowEmpty = false) {
  if (typeof key !== 'string') return false;
  const len = utf8Len(key);
  if ((!allowEmpty && len === 0) || len > STORE_LIMITS.max_key_bytes) return false;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return false;
  }
  return true;
}

function cmpUtf8(a, b) {
  const ab = encoder.encode(a);
  const bb = encoder.encode(b);
  const n = Math.min(ab.length, bb.length);
  for (let i = 0; i < n; i++) {
    if (ab[i] !== bb[i]) return ab[i] - bb[i];
  }
  return ab.length - bb.length;
}

const decoder = new TextDecoder('utf-8', {ignoreBOM: true});

function utf8Boundary(bytes, end) {
  while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;
  return end;
}

function truncateUtf8Half(s) {
  const bytes = encoder.encode(s);
  return decoder.decode(bytes.subarray(0, utf8Boundary(bytes, Math.floor(bytes.length / 2))));
}

// Each glow line can span multiple complete rows. Only page shortening loses text.
function glowRows(days) {
  const rows = [];
  for (const {day, glows} of days.sort((a, b) => cmpUtf8(b.day, a.day))) {
    for (const text of glows || []) {
      if (!text.trim()) continue;
      const bytes = encoder.encode(text);
      for (let start = 0; start < bytes.length;) {
        const end = utf8Boundary(bytes, Math.min(start + 8192, bytes.length));
        rows.push({day, text: decoder.decode(bytes.subarray(start, end))});
        start = end;
      }
    }
  }
  return rows;
}

const SHORTEN_KEYS = new Set([
  'text', 'title', 'description', 'snippet', 'name', 'participants',
  'movement', 'readings', 'nights', 'facets',
  'speaker', 'speaker_candidate', 'area',
]);

function shortenItem(item) {
  if (Array.isArray(item)) {
    if (item.length === 0) return false;
    item.length = Math.floor(item.length / 2);
    return true;
  }
  if (!isPlainObject(item)) return false;
  let bestKey = null;
  let bestScore = 0;
  for (const [k, v] of Object.entries(item)) {
    if (!SHORTEN_KEYS.has(k)) continue;
    const score = typeof v === 'string' ? v.length : Array.isArray(v) ? v.length : 0;
    if (score > bestScore) {
      bestScore = score;
      bestKey = k;
    }
  }
  if (!bestKey || bestScore === 0) return false;
  const val = item[bestKey];
  if (typeof val === 'string') item[bestKey] = truncateUtf8Half(val);
  else if (Array.isArray(val)) {
    val.length = Math.floor(val.length / 2);
    if (bestKey === 'participants' && Array.isArray(item.participant_ids)) {
      item.participant_ids.length = Math.min(item.participant_ids.length, val.length);
    }
  } else return false;
  item.truncated = true;
  return true;
}

const MAX_TOKENS = 4096;
const ENVELOPE_KEYS = new Set(['proto', 'v', 'id', 'op', 'params']);

function isValidRequestId(id) {
  if (Number.isSafeInteger(id)) return true;
  return typeof id === 'string' && id.length > 0 && utf8Len(id) <= 128;
}

function safeErrorId(req) {
  return isValidRequestId(req?.id) ? req.id : 0;
}

function boundedSet(map, key, value) {
  if (!map.has(key) && map.size >= MAX_TOKENS) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function checkAllowedKeys(params, allowed) {
  if (!isPlainObject(params)) return false;
  for (const k of Object.keys(params)) {
    if (!allowed.has(k)) return false;
  }
  return true;
}

function validateNonEmptyString(v, maxLen) {
  return typeof v === 'string' && v.trim().length > 0 && utf8Len(v) <= maxLen;
}

export function createJournalEngine({
  meta,
  directory,
  days,
  indexed,
  loadThumb,
  options = {},
}) {
  const sessionTag = 's' + Math.random().toString(36).slice(2, 10);
  let seq = 0;
  const refs = new Map();
  const handles = new Map();
  const cursors = new Map();
  const kv = new Map();
  if (options.initialStore && isPlainObject(options.initialStore)) {
    for (const [k, v] of Object.entries(options.initialStore)) {
      if (validateStoreKey(k) && typeof v === 'string') kv.set(k, v);
    }
  }

  const facetById = new Map(directory.facets.map(f => [f.id, f]));
  const entityById = new Map(directory.entities.map(e => [e.id, e]));
  const revision = String(meta.revision || 'sample-v1');

  const mintRef = payload => {
    const token = `ref_${sessionTag}_${++seq}`;
    boundedSet(refs, token, payload);
    return token;
  };
  const mintHandle = target => {
    const token = `hdl_${sessionTag}_${++seq}`;
    boundedSet(handles, token, target);
    return token;
  };
  const mintCursor = (sig, nextIndex) => {
    const token = `cur_${sessionTag}_${++seq}`;
    boundedSet(cursors, token, {sig, revision, nextIndex});
    return token;
  };

  function storeStats() {
    let usedBytes = 0;
    for (const [k, v] of kv.entries()) usedBytes += utf8Len(k) + utf8Len(v);
    return {used_keys: kv.size, used_bytes: usedBytes};
  }

  function persistStore() {
    if (typeof options.onStoreChange === 'function') {
      options.onStoreChange(Object.fromEntries(kv.entries()));
    }
  }

  function handleStore(op, params) {
    if (!isPlainObject(params)) return err('invalid', 'params must be an object');
    if (op === 'store.get') {
      if (!checkAllowedKeys(params, new Set(['key'])) || !validateStoreKey(params.key)) {
        return err('invalid', 'invalid store key');
      }
      return ok({value: kv.has(params.key) ? kv.get(params.key) : null});
    }
    if (op === 'store.put') {
      if (!checkAllowedKeys(params, new Set(['key', 'value'])) || !validateStoreKey(params.key) || typeof params.value !== 'string') {
        return err('invalid', 'invalid store key or value');
      }
      const valBytes = utf8Len(params.value);
      if (valBytes > STORE_LIMITS.max_value_bytes) {
        return err('quota', `value exceeds ${STORE_LIMITS.max_value_bytes} bytes`);
      }
      const keyBytes = utf8Len(params.key);
      const cur = storeStats();
      const existed = kv.has(params.key);
      const oldBytes = existed ? keyBytes + utf8Len(kv.get(params.key)) : 0;
      const nextKeys = existed ? cur.used_keys : cur.used_keys + 1;
      const nextBytes = cur.used_bytes - oldBytes + keyBytes + valBytes;
      if (nextKeys > STORE_LIMITS.max_keys || nextBytes > STORE_LIMITS.max_total_bytes) {
        return err('quota', 'store quota exceeded');
      }
      kv.set(params.key, params.value);
      persistStore();
      return ok({ok: true, used_keys: nextKeys, used_bytes: nextBytes});
    }
    if (op === 'store.delete') {
      if (!checkAllowedKeys(params, new Set(['key'])) || !validateStoreKey(params.key)) {
        return err('invalid', 'invalid store key');
      }
      const deleted = kv.delete(params.key);
      if (deleted) persistStore();
      return ok({deleted, ...storeStats()});
    }
    if (op === 'store.list') {
      if (!checkAllowedKeys(params, new Set(['prefix']))) return err('invalid', 'unknown parameter');
      const prefix = params.prefix === undefined ? '' : params.prefix;
      if (!validateStoreKey(prefix, true)) return err('invalid', 'invalid store prefix');
      const keys = [...kv.keys()].filter(k => k.startsWith(prefix)).sort(cmpUtf8);
      return ok({keys, ...storeStats()});
    }
    return err('not_available', `unsupported op ${op}`);
  }

  function handleDiscover(params) {
    if (!isPlainObject(params) || Object.keys(params).length > 0) {
      return err('invalid', 'sys.discover takes no parameters');
    }
    const features = {};
    for (const op of READ_OPS) features[op] = 'available';
    return ok({
      proto: PROTO,
      v: VERSION,
      capabilities: {
        features,
        ops: [...BUILTIN_OPS, ...READ_OPS],
        max_message_bytes: MAX_MESSAGE_BYTES,
        max_page_bytes: MAX_PAGE_BYTES,
        max_thumbnail_raw_bytes: MAX_THUMBNAIL_RAW_BYTES,
        store: {...STORE_LIMITS},
      },
      context: {
        timezone: meta.timezone,
        today: meta.today,
        params: {},
      },
    });
  }

  function parsePaging(params) {
    let limit = 50;
    if (params.limit !== undefined) {
      if (!Number.isInteger(params.limit) || params.limit < 1 || params.limit > 100) {
        return {error: err('invalid', 'limit must be integer 1..100')};
      }
      limit = params.limit;
    }
    let cursor = null;
    if (params.cursor !== undefined) {
      if (!validateNonEmptyString(params.cursor, 8192)) {
        return {error: err('invalid', 'invalid cursor')};
      }
      cursor = params.cursor;
    }
    return {limit, cursor};
  }

  function parseRange(params) {
    const fromMs = parseIsoDay(params.from);
    const toMs = parseIsoDay(params.to);
    const todayMs = parseIsoDay(meta.today);
    if (fromMs === null || toMs === null || todayMs === null) {
      return {error: err('invalid', 'from and to must be valid YYYY-MM-DD dates')};
    }
    if (fromMs > toMs || toMs > todayMs) {
      return {error: err('invalid', 'date range must satisfy from <= to <= today')};
    }
    const diffDays = Math.round((toMs - fromMs) / 86400000);
    if (diffDays > 365) {
      return {error: err('invalid', 'date range exceeds 366 inclusive days')};
    }
    const extendsOutside = params.from < meta.from;
    return {from: params.from, to: params.to, extendsOutside};
  }

  function paginate({op, querySig, rows, limit, cursor, partial = false, lowerBound = false, detail = null, wrap, project}) {
    let start = 0;
    if (cursor !== null) {
      const entry = cursors.get(cursor);
      if (!entry || entry.sig !== querySig || entry.revision !== revision || entry.nextIndex >= rows.length) {
        return err('expired_continuation', 'continuation token is expired or mismatched');
      }
      start = entry.nextIndex;
    }

    let coverage = lowerBound ? 'lower_bound' : partial ? 'partial' : rows.length === 0 ? 'no_data' : 'exact';
    let budget = RESULT_BUDGET - 1024; // 47,104 B before detail
    let det = detail === null ? null : clone(detail);
    if (det !== null) {
      while (jsonBytes(det) > 8192) {
        if (!shortenItem(det)) return err('quota', 'detail exceeds budget');
        coverage = 'partial';
      }
      budget -= jsonBytes(det);
    }

    const items = [];
    let bytes = 0;
    const endCap = Math.min(rows.length, start + limit);
    for (let i = start; i < endCap; i++) {
      const built = project ? project(rows[i], i) : rows[i];
      const item = clone(built);
      const itemBytes = jsonBytes(item);
      if (items.length > 0 && bytes + itemBytes + 1 > budget) break;
      while (jsonBytes(item) + 1 > budget) {
        if (!shortenItem(item)) return err('quota', 'row exceeds page budget');
        coverage = 'partial';
      }
      bytes += jsonBytes(item) + 1;
      items.push(item);
    }

    const end = start + items.length;
    const hasMore = end < rows.length;
    const basePage = {
      items,
      returned: items.length,
      has_more: hasMore,
      coverage,
    };
    if (hasMore) {
      basePage.next_cursor = mintCursor(querySig, end);
    }
    const result = wrap ? wrap(basePage, det) : basePage;
    if (jsonBytes(result) > RESULT_BUDGET) {
      return err('quota', 'page result exceeds budget');
    }
    return ok(result);
  }

  function filterDays(from, to) {
    return days.filter(d => d.day >= from && d.day <= to);
  }

  async function handleRead(shortOp, params) {
    if (!isPlainObject(params)) return err('invalid', 'params must be an object');
    const scenario = options.scenario || 'normal';
    const forcePartial = Boolean(options.forcePartial) || scenario === 'partial';
    const forceLowerBound = Boolean(options.forceLowerBound) || scenario === 'lower_bound';

    if (shortOp === 'media') {
      const allowed = new Set(['ref', 'variant', 'offset_ms', 'byte_offset', 'max_bytes', 'display']);
      if (!checkAllowedKeys(params, allowed) || !validateNonEmptyString(params.ref, 8192)) {
        return err('invalid', 'ref is required');
      }
      if (params.variant !== undefined && params.variant !== 'thumb' && params.variant !== 'full') {
        return err('invalid', 'variant must be thumb or full');
      }
      for (const k of ['offset_ms', 'byte_offset', 'max_bytes']) {
        if (params[k] !== undefined && (!Number.isInteger(params[k]) || params[k] < 0)) {
          return err('invalid', `${k} must be a non-negative integer`);
        }
      }
      if (params.display !== undefined && typeof params.display !== 'string') {
        return err('invalid', 'display must be a string');
      }
      const refEntry = refs.get(params.ref);
      if (!refEntry) return err('not_available', 'media ref is unknown or expired');
      if (
        (params.variant !== undefined && params.variant !== 'thumb') ||
        (params.byte_offset !== undefined && params.byte_offset !== 0) ||
        params.offset_ms !== undefined ||
        params.display !== undefined ||
        !refEntry.mediaCapable
      ) {
        return ok({state: 'unsupported', eof: true});
      }
      if (!refEntry.thumbId || typeof loadThumb !== 'function') {
        return ok({state: 'unavailable', eof: true});
      }
      const thumb = await loadThumb(refEntry.thumbId);
      if (!thumb || !thumb.bytes_b64) {
        return ok({state: 'unavailable', eof: true});
      }
      const limit = Math.min(params.max_bytes ?? MAX_THUMBNAIL_RAW_BYTES, MAX_THUMBNAIL_RAW_BYTES);
      if (thumb.total_bytes > limit) {
        return ok({state: 'unavailable', eof: true});
      }
      return ok({
        state: 'ok',
        eof: true,
        mime: 'image/jpeg',
        width: thumb.width,
        height: thumb.height,
        served: 'thumb',
        bytes_b64: thumb.bytes_b64,
        total_bytes: thumb.total_bytes,
      });
    }

    const paging = parsePaging(params);
    if (paging.error) return paging.error;

    if (shortOp === 'facets') {
      if (!checkAllowedKeys(params, new Set(['limit', 'cursor']))) return err('invalid', 'unknown parameter');
      const rows = directory.facets.map(f => {
        const out = {id: f.id, name: f.name};
        if (f.description) out.description = f.description;
        return out;
      });
      return paginate({
        op: shortOp,
        querySig: JSON.stringify({op: shortOp}),
        rows,
        limit: paging.limit,
        cursor: paging.cursor,
        partial: forcePartial,
      });
    }

    if (shortOp === 'entities') {
      if (!checkAllowedKeys(params, new Set(['limit', 'cursor', 'facet', 'q']))) return err('invalid', 'unknown parameter');
      if (params.facet !== undefined && !validateNonEmptyString(params.facet, 256)) return err('invalid', 'invalid facet');
      if (params.q !== undefined && !validateNonEmptyString(params.q, 256)) return err('invalid', 'invalid q');
      const qLow = params.q ? params.q.toLowerCase() : null;
      const matched = directory.entities.filter(
        e => (!params.facet || e.facets.includes(params.facet)) && (!qLow || e.name.toLowerCase().includes(qLow))
      );
      return paginate({
        op: shortOp,
        querySig: JSON.stringify({op: shortOp, facet: params.facet || null, q: qLow}),
        rows: matched,
        limit: paging.limit,
        cursor: paging.cursor,
        partial: forcePartial,
        project: e => {
          const out = {
            id: e.id,
            ref: mintRef({kind: 'entity', entityId: e.id, mediaCapable: true, thumbId: e.thumb_id || null}),
            name: e.name,
            facets: [...e.facets],
            has_photo: Boolean(e.has_photo),
            open_handle: mintHandle({kind: 'person', id: e.id}),
          };
          if (e.type) out.type = e.type;
          return out;
        },
      });
    }

    if (shortOp === 'entity') {
      if (!checkAllowedKeys(params, new Set(['limit', 'cursor', 'ref'])) || !validateNonEmptyString(params.ref, 8192)) {
        return err('invalid', 'ref is required');
      }
      const refEntry = refs.get(params.ref);
      if (!refEntry || refEntry.kind !== 'entity') return err('not_available', 'unknown entity ref');
      const e = entityById.get(refEntry.entityId);
      if (!e) return err('not_available', 'entity not available');
      const notes = (directory.notesByEntity[e.id] || []).map(n => {
        const out = {text: n.text, facet: n.facet};
        if (n.day) out.day = n.day;
        return out;
      });
      const detail = {
        id: e.id,
        ref: params.ref,
        name: e.name,
        facets: [...e.facets],
        has_photo: Boolean(e.has_photo),
        open_handle: mintHandle({kind: 'person', id: e.id}),
      };
      if (e.type) detail.type = e.type;
      if (e.description) detail.description = e.description;
      return paginate({
        op: shortOp,
        querySig: JSON.stringify({op: shortOp, entityId: e.id}),
        rows: notes,
        limit: paging.limit,
        cursor: paging.cursor,
        partial: forcePartial,
        detail,
        wrap: (page, det) => ({...det, notes_page: page}),
      });
    }

    // All remaining ops require inclusive [from, to]
    const range = parseRange(params);
    if (range.error) return range.error;
    const partialRange = forcePartial || range.extendsOutside;
    const subDays = filterDays(range.from, range.to);

    if (shortOp === 'glows') {
      if (!checkAllowedKeys(params, new Set(['limit', 'cursor', 'from', 'to']))) return err('invalid', 'unknown parameter');
      return paginate({
        op: shortOp,
        querySig: JSON.stringify({op: shortOp, from: range.from, to: range.to}),
        rows: glowRows(subDays),
        limit: paging.limit,
        cursor: paging.cursor,
        partial: partialRange,
      });
    }

    if (shortOp === 'speakers') {
      if (!checkAllowedKeys(params, new Set(['limit', 'cursor', 'from', 'to', 'facet']))) return err('invalid', 'unknown parameter');
      if (params.facet !== undefined && !validateNonEmptyString(params.facet, 256)) return err('invalid', 'invalid facet');
      const counts = new Map();
      for (const d of subDays) {
        for (const l of d.lines || []) {
          if (params.facet && l.facet !== params.facet) continue;
          const id = l.speaker_id || 'unknown';
          const name = id === 'owner' ? 'Owner' : id === 'unknown' ? 'Unknown' : (entityById.get(id)?.name || 'Unknown');
          const cur = counts.get(id) || {id, name, lines: 0, latestDay: d.day};
          cur.lines += 1;
          cur.latestDay = d.day;
          counts.set(id, cur);
        }
      }
      const matched = [...counts.values()].sort((a, b) => (b.lines - a.lines) || cmpUtf8(a.id, b.id));
      return paginate({
        op: shortOp,
        querySig: JSON.stringify({op: shortOp, from: range.from, to: range.to, facet: params.facet || null}),
        rows: matched,
        limit: paging.limit,
        cursor: paging.cursor,
        partial: partialRange,
        lowerBound: forceLowerBound,
        project: s => ({
          id: s.id,
          name: s.name,
          lines: s.lines,
          latest_open_handle: mintHandle({kind: 'recording', day: s.latestDay, speaker: s.id}),
        }),
      });
    }

    if (shortOp === 'transcriptLines') {
      if (!checkAllowedKeys(params, new Set(['limit', 'cursor', 'from', 'to', 'facet']))) return err('invalid', 'unknown parameter');
      if (params.facet !== undefined && !validateNonEmptyString(params.facet, 256)) return err('invalid', 'invalid facet');
      const matched = [];
      for (const d of subDays) {
        for (const l of d.lines || []) {
          if (params.facet && l.facet !== params.facet) continue;
          matched.push({day: d.day, l});
        }
      }
      return paginate({
        op: shortOp,
        querySig: JSON.stringify({op: shortOp, from: range.from, to: range.to, facet: params.facet || null}),
        rows: matched,
        limit: paging.limit,
        cursor: paging.cursor,
        partial: partialRange,
        project: ({day, l}) => {
          const id = l.speaker_id || 'unknown';
          const speaker = id === 'owner' ? 'William Shakespeare' : id === 'unknown' ? undefined : entityById.get(id)?.name;
          const row = {
            day,
            speaker_id: id,
            untimed: Boolean(l.untimed),
            text: l.text,
            open_handle: mintHandle({kind: 'recording', day}),
          };
          if (l.time) row.time = l.time;
          if (speaker) row.speaker = speaker;
          if (l.speaker_candidate) row.speaker_candidate = l.speaker_candidate;
          if (l.screen_thumb_id) {
            row.screen_ref = mintRef({kind: 'screen', mediaCapable: true, thumbId: l.screen_thumb_id});
          }
          return row;
        },
      });
    }

    if (shortOp === 'bodyDays') {
      if (!checkAllowedKeys(params, new Set(['limit', 'cursor', 'from', 'to']))) return err('invalid', 'unknown parameter');
      const matched = [];
      for (const d of subDays) {
        const b = d.bodyDays;
        if (!b || (!b.movement?.length && !b.readings?.length && !b.nights?.length)) continue;
        matched.push({day: d.day, b});
      }
      return paginate({
        op: shortOp,
        querySig: JSON.stringify({op: shortOp, from: range.from, to: range.to}),
        rows: matched,
        limit: paging.limit,
        cursor: paging.cursor,
        partial: partialRange,
        project: ({day, b}) => ({
          day,
          open_handle: mintHandle({kind: 'day', day}),
          movement: clone(b.movement || []),
          readings: clone(b.readings || []),
          nights: clone(b.nights || []),
        }),
      });
    }

    if (shortOp === 'places') {
      if (!checkAllowedKeys(params, new Set(['limit', 'cursor', 'from', 'to']))) return err('invalid', 'unknown parameter');
      const matched = [];
      const rankMap = new Map();
      for (const d of subDays) {
        for (const v of d.visits || []) {
          matched.push({day: d.day, v});
          if (v.place_id) {
            const cur = rankMap.get(v.place_id) || {id: v.place_id, name: v.name || v.place_id, visits: 0};
            cur.visits += 1;
            rankMap.set(v.place_id, cur);
          }
        }
      }
      const ranked = [...rankMap.values()].sort((a, b) => (b.visits - a.visits) || cmpUtf8(a.id, b.id));
      const placesPartial = partialRange || ranked.length > 32;
      const topPlaces = ranked.slice(0, 32);
      return paginate({
        op: shortOp,
        querySig: JSON.stringify({op: shortOp, from: range.from, to: range.to}),
        rows: matched,
        limit: paging.limit,
        cursor: paging.cursor,
        partial: placesPartial,
        detail: topPlaces,
        wrap: (page, det) => ({...page, places: det || []}),
        project: ({day, v}) => {
          const item = {day, open_handle: mintHandle({kind: 'day', day})};
          for (const k of ['place_id', 'name', 'area', 'lat', 'lon', 'start', 'end']) {
            if (v[k] !== undefined && v[k] !== null) item[k] = v[k];
          }
          return item;
        },
      });
    }

    if (shortOp === 'photos') {
      if (!checkAllowedKeys(params, new Set(['limit', 'cursor', 'from', 'to', 'facet', 'q', 'entity']))) {
        return err('invalid', 'unknown parameter');
      }
      if (params.facet !== undefined && !validateNonEmptyString(params.facet, 256)) return err('invalid', 'invalid facet');
      if (params.q !== undefined && !validateNonEmptyString(params.q, 256)) return err('invalid', 'invalid q');
      if (params.entity !== undefined) {
        if (!validateNonEmptyString(params.entity, 256)) return err('invalid', 'invalid entity');
        if (!entityById.has(params.entity)) return err('not_available', 'unknown entity');
      }
      const qLow = params.q ? params.q.toLowerCase() : null;
      const matched = (indexed.photos || []).filter(p => {
        if (p.day < range.from || p.day > range.to) return false;
        if (params.facet && !(p.facet_ids || []).includes(params.facet)) return false;
        if (params.entity && !(p.entities || []).includes(params.entity)) return false;
        if (qLow && !`${p.title} ${p.description || ''}`.toLowerCase().includes(qLow)) return false;
        return true;
      });
      return paginate({
        op: shortOp,
        querySig: JSON.stringify({op: shortOp, from: range.from, to: range.to, facet: params.facet || null, q: qLow, entity: params.entity || null}),
        rows: matched,
        limit: paging.limit,
        cursor: paging.cursor,
        partial: partialRange,
        project: p => {
          const out = {
            day: p.day,
            ref: mintRef({kind: 'photo', photoId: p.id, mediaCapable: true, thumbId: p.thumb_id || null}),
            title: p.title,
            open_handle: mintHandle({kind: 'day', day: p.day}),
            has_thumb: Boolean(p.has_thumb),
          };
          if (p.time) out.time = p.time;
          if (p.description) out.description = p.description;
          if (p.facet_ids?.length) out.facet_ids = [...p.facet_ids];
          return out;
        },
      });
    }

    if (shortOp === 'activities' || shortOp === 'activityRollup') {
      const allowed = shortOp === 'activities'
        ? new Set(['limit', 'cursor', 'from', 'to', 'facet', 'entity'])
        : new Set(['limit', 'cursor', 'from', 'to', 'facet', 'entity', 'group_by']);
      if (!checkAllowedKeys(params, allowed)) return err('invalid', 'unknown parameter');
      if (params.facet !== undefined && !validateNonEmptyString(params.facet, 256)) return err('invalid', 'invalid facet');
      if (params.entity !== undefined && !validateNonEmptyString(params.entity, 256)) return err('invalid', 'invalid entity');
      if (shortOp === 'activityRollup' && !GROUP_BY_SET.has(params.group_by)) {
        return err('invalid', 'group_by must be month, day, hour, facet, activity, or person');
      }

      const matched = [];
      for (const d of subDays) {
        for (const a of d.activities || []) {
          if (params.facet && a.facet !== params.facet) continue;
          const pids = a.participant_ids || [];
          if (params.entity && !pids.includes(params.entity)) continue;
          matched.push({day: d.day, a, pids});
        }
      }

      if (shortOp === 'activityRollup') {
        const groups = new Map();
        const total = matched.length;
        for (const {day, a, pids} of matched) {
          let keys = [];
          if (params.group_by === 'month') keys = [day.slice(0, 7)];
          else if (params.group_by === 'day') keys = [day];
          else if (params.group_by === 'hour') keys = a.start ? [a.start.slice(0, 2)] : [];
          else if (params.group_by === 'facet') keys = [a.facet];
          else if (params.group_by === 'activity') keys = a.kind ? [a.kind] : [];
          else if (params.group_by === 'person') keys = pids;
          for (const k of keys) groups.set(k, (groups.get(k) || 0) + 1);
        }
        const rows = [...groups.entries()]
          .sort((a, b) => cmpUtf8(a[0], b[0]))
          .map(([key, count]) => ({key, count}));
        return paginate({
          op: shortOp,
          querySig: JSON.stringify({op: shortOp, from: range.from, to: range.to, facet: params.facet || null, entity: params.entity || null, group_by: params.group_by}),
          rows,
          limit: paging.limit,
          cursor: paging.cursor,
          partial: partialRange,
          lowerBound: forceLowerBound,
          wrap: page => {
            const out = {groups: page.items, total, returned: page.returned, has_more: page.has_more, coverage: page.coverage};
            if (page.next_cursor) out.next_cursor = page.next_cursor;
            return out;
          },
        });
      }

      return paginate({
        op: shortOp,
        querySig: JSON.stringify({op: shortOp, from: range.from, to: range.to, facet: params.facet || null, entity: params.entity || null}),
        rows: matched,
        limit: paging.limit,
        cursor: paging.cursor,
        partial: partialRange,
        project: ({day, a, pids}) => {
          const participants = pids.map(id => entityById.get(id)?.name || id);
          const out = {
            id: a.id,
            ref: mintRef({kind: 'activity', activityId: a.id, mediaCapable: false}),
            day,
            title: a.title,
            facet: a.facet,
            participants,
            participant_ids: [...pids],
            open_handle: mintHandle({kind: 'activity', facet: a.facet, day, id: a.id}),
          };
          if (a.start) out.start = a.start;
          if (a.end) out.end = a.end;
          if (a.duration_sec !== undefined) out.duration_sec = a.duration_sec;
          if (a.kind) out.kind = a.kind;
          return out;
        },
      });
    }

    if (shortOp === 'coPresence') {
      if (!checkAllowedKeys(params, new Set(['limit', 'cursor', 'from', 'to', 'facet']))) return err('invalid', 'unknown parameter');
      if (params.facet !== undefined && !validateNonEmptyString(params.facet, 256)) return err('invalid', 'invalid facet');
      const pStats = new Map();
      const eStats = new Map();
      for (const d of subDays) {
        for (const a of d.activities || []) {
          if (params.facet && a.facet !== params.facet) continue;
          const uniq = [...new Set(a.participant_ids || [])].filter(id => entityById.has(id)).sort(cmpUtf8);
          for (const id of uniq) {
            const cur = pStats.get(id) || {id, days: new Set(), activities: 0, facets: new Set()};
            cur.days.add(d.day);
            cur.activities += 1;
            cur.facets.add(a.facet);
            pStats.set(id, cur);
          }
          for (let i = 0; i < uniq.length; i++) {
            for (let k = i + 1; k < uniq.length; k++) {
              const key = `${uniq[i]}\0${uniq[k]}`;
              const cur = eStats.get(key) || {a: uniq[i], b: uniq[k], days: new Set(), activities: 0};
              cur.days.add(d.day);
              cur.activities += 1;
              eStats.set(key, cur);
            }
          }
        }
      }
      const peopleAll = [...pStats.values()]
        .sort((x, y) => (y.activities - x.activities) || (y.days.size - x.days.size) || cmpUtf8(x.id, y.id))
        .map(s => {
          const ent = entityById.get(s.id);
          return {
            id: s.id,
            name: ent.name,
            days: s.days.size,
            activities: s.activities,
            facets: [...s.facets].sort(cmpUtf8),
            has_photo: Boolean(ent.has_photo),
          };
        });
      const people = [];
      const keptIds = new Set();
      let pPartial = partialRange;
      let used = 2;
      for (const p of peopleAll) {
        used += jsonBytes(p) + 1;
        if (used > 8192) {
          pPartial = true;
          break;
        }
        people.push(p);
        keptIds.add(p.id);
      }
      const edges = [];
      for (const e of [...eStats.values()].sort((x, y) => (y.activities - x.activities) || cmpUtf8(x.a, y.a) || cmpUtf8(x.b, y.b))) {
        if (keptIds.has(e.a) && keptIds.has(e.b)) {
          edges.push({a: e.a, b: e.b, activities: e.activities, days: e.days.size});
        } else {
          pPartial = true;
        }
      }
      return paginate({
        op: shortOp,
        querySig: JSON.stringify({op: shortOp, from: range.from, to: range.to, facet: params.facet || null}),
        rows: edges,
        limit: paging.limit,
        cursor: paging.cursor,
        partial: pPartial,
        detail: people,
        wrap: (page, det) => {
          const out = {edges: page.items, people: det || [], returned: page.returned, has_more: page.has_more, coverage: page.coverage};
          if (page.next_cursor) out.next_cursor = page.next_cursor;
          return out;
        },
      });
    }

    if (shortOp === 'search') {
      if (!checkAllowedKeys(params, new Set(['limit', 'cursor', 'from', 'to', 'facet', 'q'])) || !validateNonEmptyString(params.q, 256)) {
        return err('invalid', 'q is required');
      }
      if (params.facet !== undefined && !validateNonEmptyString(params.facet, 256)) return err('invalid', 'invalid facet');
      const terms = params.q.toLowerCase().split(/\s+/).filter(Boolean);
      const matched = (indexed.snippets || []).filter(s => {
        if (s.day < range.from || s.day > range.to) return false;
        if (params.facet && s.facet !== params.facet) return false;
        const hay = s.snippet.toLowerCase();
        return terms.every(t => hay.includes(t));
      });
      return paginate({
        op: shortOp,
        querySig: JSON.stringify({op: shortOp, from: range.from, to: range.to, facet: params.facet || null, q: terms.join(' ')}),
        rows: matched,
        limit: paging.limit,
        cursor: paging.cursor,
        partial: partialRange,
        project: (s, idx) => ({
          day: s.day,
          kind: s.kind,
          snippet: s.snippet,
          ref: mintRef({kind: 'search', idx, mediaCapable: false}),
          open_handle: mintHandle({kind: 'day', day: s.day}),
        }),
      });
    }

    return err('not_available', `unsupported operation journal.v1.${shortOp}`);
  }

  async function dispatch(req) {
    const errId = safeErrorId(req);
    if (!isPlainObject(req)) {
      return {proto: PROTO, v: VERSION, id: 0, ...err('invalid', 'invalid request envelope')};
    }
    let reqBytes = 0;
    try {
      reqBytes = jsonBytes(req);
    } catch {
      return {proto: PROTO, v: VERSION, id: errId, ...err('invalid', 'request is not JSON-serializable')};
    }
    if (reqBytes > MAX_MESSAGE_BYTES) {
      return {proto: PROTO, v: VERSION, id: errId, ...err('invalid', 'request exceeds 65536 bytes')};
    }
    if (
      !checkAllowedKeys(req, ENVELOPE_KEYS) ||
      req.proto !== PROTO ||
      req.v !== VERSION ||
      !isValidRequestId(req.id) ||
      typeof req.op !== 'string' ||
      !req.op.length
    ) {
      return {proto: PROTO, v: VERSION, id: errId, ...err('invalid', 'invalid request envelope')};
    }
    const params = req.params === undefined ? {} : req.params;
    let outcome;
    try {
      if (options.injectError && req.op !== 'sys.discover') {
        outcome = err(options.injectError, `simulated ${options.injectError}`);
      } else if (req.op === 'sys.discover') {
        outcome = handleDiscover(params);
      } else if (req.op.startsWith('store.')) {
        outcome = handleStore(req.op, params);
      } else if (req.op === 'host.openRecord') {
        if (!checkAllowedKeys(params, new Set(['handle'])) || !validateNonEmptyString(params.handle, 8192)) {
          outcome = err('invalid', 'handle is required');
        } else if (!handles.has(params.handle)) {
          outcome = err('not_available', 'record handle is unknown or expired');
        } else if (typeof options.onOpenRecord === 'function') {
          outcome = options.onOpenRecord(handles.get(params.handle), params.handle);
        } else {
          outcome = err('not_available', 'record navigation is unavailable in sample mode');
        }
      } else if (req.op.startsWith('journal.v1.')) {
        outcome = await handleRead(req.op.slice('journal.v1.'.length), params);
      } else {
        outcome = err('not_available', `unsupported operation ${req.op}`);
      }
    } catch {
      outcome = err('temporary_failure', 'internal sample evaluator failure');
    }

    const reply = {proto: PROTO, v: VERSION, id: req.id, ...outcome};
    if (jsonBytes(reply) > MAX_MESSAGE_BYTES) {
      return {proto: PROTO, v: VERSION, id: req.id, ...err('temporary_failure', 'reply exceeds 65536 bytes')};
    }
    return clone(reply);
  }

  function dispose() {
    refs.clear();
    handles.clear();
    cursors.clear();
    kv.clear();
  }

  return {dispatch, dispose, facetById};
}
