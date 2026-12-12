#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 sol pbc

// web-tiles `tile-kit preview --strict --promise-reply --mock-handler` NDJSON bridge.
// Reuses the pure-JS `demo-runtime/engine.js` against `assets/william-sample/`
// with test scenario overlays kept outside any `.tile` archive.
//
// Usage:
//   python3 tile-kit.py preview ./my-tile --strict --promise-reply \
//     --mock-handler ./scripts/journal-mock.mjs -- --scenario normal
//
// Scenarios:
//   normal | empty | partial | lower_bound | large | zero_vs_missing | removed_record | error
// Extra flags:
//   --error-code <temporary_failure|quota|not_available|expired_continuation>
//   --persist-store <path.json>

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {fileURLToPath} from 'node:url';
import {createJournalEngine} from '../assets/demo-runtime/engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(__dirname, '..');
const SAMPLE_DIR = path.join(SKILL_ROOT, 'assets', 'william-sample');

const VALID_SCENARIOS = new Set([
  'normal',
  'empty',
  'partial',
  'lower_bound',
  'large',
  'zero_vs_missing',
  'removed_record',
  'error',
]);

const VALID_ERROR_CODES = new Set([
  'temporary_failure',
  'quota',
  'not_available',
  'expired_continuation',
  'invalid',
  'partial',
]);

function parseArgs(argv) {
  const cfg = {
    scenario: 'normal',
    errorCode: 'temporary_failure',
    persistStore: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      console.log(
        'Usage: node journal-mock.mjs [--scenario normal|empty|partial|lower_bound|large|zero_vs_missing|removed_record|error] [--error-code <code>] [--persist-store <path.json>]'
      );
      process.exit(0);
    } else if (a === '--scenario' && argv[i + 1]) {
      cfg.scenario = argv[++i];
    } else if (a === '--error-code' && argv[i + 1]) {
      cfg.errorCode = argv[++i];
    } else if (a === '--persist-store' && argv[i + 1]) {
      cfg.persistStore = argv[++i];
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  if (!VALID_SCENARIOS.has(cfg.scenario)) {
    throw new Error(
      `Invalid --scenario '${cfg.scenario}' (expected one of: ${[...VALID_SCENARIOS].join(', ')})`
    );
  }
  if (!VALID_ERROR_CODES.has(cfg.errorCode)) {
    throw new Error(
      `Invalid --error-code '${cfg.errorCode}' (expected one of: ${[...VALID_ERROR_CODES].join(', ')})`
    );
  }
  return cfg;
}

function applyScenario(dataset, cfg) {
  const ds = structuredClone(dataset);
  const engineOpts = {scenario: cfg.scenario};

  if (cfg.scenario === 'empty') {
    ds.directory.facets = [];
    ds.directory.entities = [];
    ds.directory.notesByEntity = {};
    ds.days = [];
    ds.indexed.photos = [];
    ds.indexed.snippets = [];
  } else if (cfg.scenario === 'partial') {
    ds.days = ds.days.slice(3);
    engineOpts.forcePartial = true;
  } else if (cfg.scenario === 'lower_bound') {
    engineOpts.forceLowerBound = true;
  } else if (cfg.scenario === 'large') {
    // Repeat rekeyed rows in memory to force multi-page continuations and byte-budget caps.
    for (const d of ds.days) {
      const origActs = d.activities || [];
      const expandedActs = [];
      for (let copy = 0; copy < 5; copy++) {
        for (const a of origActs) {
          expandedActs.push({...a, id: copy === 0 ? a.id : `${a.id}_dup${copy}`});
        }
      }
      d.activities = expandedActs;
      const origLines = d.lines || [];
      const expandedLines = [];
      for (let copy = 0; copy < 6; copy++) {
        for (const l of origLines) {
          expandedLines.push({...l, text: copy === 0 ? l.text : `${l.text} (${copy})`});
        }
      }
      d.lines = expandedLines;
    }
  } else if (cfg.scenario === 'zero_vs_missing') {
    for (const d of ds.days) {
      if (d.day === '2025-10-20') {
        d.bodyDays = {movement: [], readings: [], nights: []};
      } else if (d.day === '2025-10-21') {
        d.bodyDays.movement = [
          {source: 'Apple Health · imported', steps: 0, distance_m: 0, active_energy_kcal: 0},
        ];
      }
    }
  } else if (cfg.scenario === 'removed_record') {
    engineOpts.onOpenRecord = () => ({
      ok: false,
      error: {code: 'not_available', message: 'record was removed'},
    });
  } else if (cfg.scenario === 'error') {
    engineOpts.injectError = cfg.errorCode;
  }

  if (cfg.scenario !== 'removed_record') {
    engineOpts.onOpenRecord = target => ({ok: true, result: {opened: true, target_kind: target.kind}});
  }

  if (cfg.persistStore) {
    if (fs.existsSync(cfg.persistStore)) {
      const parsed = JSON.parse(fs.readFileSync(cfg.persistStore, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(`Invalid --persist-store JSON object in ${cfg.persistStore}`);
      }
      engineOpts.initialStore = parsed;
    }
    engineOpts.onStoreChange = snapshot => {
      fs.mkdirSync(path.dirname(path.resolve(cfg.persistStore)), {recursive: true});
      fs.writeFileSync(cfg.persistStore, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
    };
  }

  return {ds, engineOpts};
}

function main() {
  const cfg = parseArgs(process.argv.slice(2));
  const raw = JSON.parse(fs.readFileSync(path.join(SAMPLE_DIR, 'dataset.json'), 'utf8'));
  const {ds, engineOpts} = applyScenario(raw, cfg);

  const thumbCache = new Map();
  async function loadThumb(id) {
    if (thumbCache.has(id)) return thumbCache.get(id);
    const info = ds.indexed.thumbsById[id];
    const jpgPath = path.join(SAMPLE_DIR, 'thumbs', `${id}.jpg`);
    if (!info || !fs.existsSync(jpgPath)) return null;
    const buf = fs.readFileSync(jpgPath);
    const obj = {
      id,
      width: info.width,
      height: info.height,
      total_bytes: buf.length,
      bytes_b64: buf.toString('base64'),
    };
    thumbCache.set(id, obj);
    return obj;
  }

  const engine = createJournalEngine({
    meta: ds.meta,
    directory: ds.directory,
    days: ds.days,
    indexed: ds.indexed,
    loadThumb,
    options: engineOpts,
  });

  const rl = readline.createInterface({input: process.stdin, crlfDelay: Infinity});
  let queue = Promise.resolve();
  rl.on('line', line => {
    const trimmed = line.trim();
    if (!trimmed) return;
    queue = queue
      .then(async () => {
        let msg;
        try {
          msg = JSON.parse(trimmed);
        } catch {
          process.stdout.write(JSON.stringify({replies: []}) + '\n');
          return;
        }
        if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
          process.stdout.write(JSON.stringify({replies: []}) + '\n');
          return;
        }
        if (msg.event === 'ready') {
          // Pull-idempotent discovery: client calls sys.discover explicitly.
          process.stdout.write(JSON.stringify({replies: []}) + '\n');
          return;
        }
        if (msg.event === 'data' && msg.payload !== undefined) {
          const reply = await engine.dispatch(msg.payload);
          process.stdout.write(JSON.stringify({replies: [reply]}) + '\n');
          return;
        }
        process.stdout.write(JSON.stringify({replies: []}) + '\n');
      })
      .catch(err => {
        process.stderr.write(`journal-mock error: ${err?.message || String(err)}\n`);
        process.stdout.write(JSON.stringify({replies: []}) + '\n');
      });
  });
}

main();
