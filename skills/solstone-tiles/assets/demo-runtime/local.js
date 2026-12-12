// SPDX-License-Identifier: MIT
// Copyright (c) 2026 sol pbc

// Private in-memory local transport adapter passed to connect(local.load)
// when a shareable dual-use tile confirms the host marker is absent (404).
// Never shadows /.well-known/web-tiles/* on disk; never accesses browser storage.

import {createJournalEngine} from './engine.js';
import {meta, directory} from './directory.js';
import {days} from './days.js';
import {indexed} from './indexed.js';

const SOLSTONE_PATH = '/.well-known/web-tiles/solstone.js';
const DATA_PATH = '/.well-known/web-tiles/data.js';

const THUMB_LOADERS = {
  '01': () => import('./thumbs/01.js'),
  '02': () => import('./thumbs/02.js'),
  '03': () => import('./thumbs/03.js'),
  '04': () => import('./thumbs/04.js'),
  '05': () => import('./thumbs/05.js'),
  '06': () => import('./thumbs/06.js'),
};

const encoder = new TextEncoder();

function safeErrorId(payload) {
  const id = payload?.id;
  if (Number.isSafeInteger(id)) return id;
  if (typeof id === 'string' && id.length > 0 && encoder.encode(id).length <= 128) return id;
  return 0;
}

export function createLocal(options = {}) {
  const thumbCache = new Map();
  let disposed = false;
  const handlers = new Set();

  async function loadThumb(id) {
    if (disposed || !Object.hasOwn(THUMB_LOADERS, id)) return null;
    if (thumbCache.has(id)) return thumbCache.get(id);
    const mod = await THUMB_LOADERS[id]();
    const thumb = mod?.thumb || null;
    if (thumb && !disposed) thumbCache.set(id, thumb);
    return thumb;
  }

  const engine = createJournalEngine({meta, directory, days, indexed, loadThumb, options});

  const data = {
    addDataHandler(fn) {
      if (!disposed && typeof fn === 'function') handlers.add(fn);
    },
    removeDataHandler(fn) {
      handlers.delete(fn);
    },
    listen() {
      return Promise.resolve(true);
    },
    async sendData(payload) {
      if (disposed) {
        return {
          proto: 'solstone.journal.tile',
          v: 1,
          id: safeErrorId(payload),
          ok: false,
          error: {code: 'not_available', message: 'sample session closed'},
        };
      }
      return engine.dispatch(payload);
    },
  };

  function load(path) {
    if (path === SOLSTONE_PATH) return Promise.resolve(null);
    if (path === DATA_PATH) return Promise.resolve(data);
    return Promise.reject(new Error(`blocked local module path: ${path}`));
  }

  function dispose() {
    disposed = true;
    handlers.clear();
    thumbCache.clear();
    engine.dispose();
  }

  return {load, dispose, meta};
}
