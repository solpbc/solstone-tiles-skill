#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 sol pbc

// Deterministic generator that populates a tile directory with either:
//   --mode shareable (default): verbatim MIT lib/solstone-tile.js + generated /demo/* William fallback
//   --mode private:             verbatim MIT lib/solstone-tile.js only (removes /demo/* if present)
//
// Zero external dependencies (Node 18+ stdlib only).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(__dirname, '..');
const CLIENT_SRC = path.join(SKILL_ROOT, 'assets', 'client', 'solstone-tile.js');
const RUNTIME_DIR = path.join(SKILL_ROOT, 'assets', 'demo-runtime');
const SAMPLE_DIR = path.join(SKILL_ROOT, 'assets', 'william-sample');

function safeJsonModule(exportHeader, obj) {
  const raw = JSON.stringify(obj)
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029')
    .replaceAll('<', '\\u003c');
  return `${exportHeader}${raw};\n`;
}

function parseArgs(argv) {
  const out = {target: null, mode: 'shareable', json: false};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--mode' && argv[i + 1]) out.mode = argv[++i];
    else if (a === '--json') out.json = true;
    else if (a === '-h' || a === '--help') {
      console.log('Usage: node build-demo.mjs <tile-dir> [--mode shareable|private] [--json]');
      process.exit(0);
    } else if (!a.startsWith('-') && !out.target) {
      out.target = a;
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  if (!out.target) throw new Error('Missing <tile-dir> argument');
  if (out.mode !== 'shareable' && out.mode !== 'private') {
    throw new Error(`Invalid --mode '${out.mode}' (expected shareable or private)`);
  }
  return out;
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function rejectSymlink(targetPath) {
  let st;
  try {
    st = fs.lstatSync(targetPath);
  } catch (err) {
    if (err?.code === 'ENOENT') return;
    throw err;
  }
  if (st.isSymbolicLink()) {
    throw new Error(`Refusing to operate on symlink path: ${targetPath}`);
  }
}

function assertNoSymlinkAncestors(rootDir, relPath) {
  const parts = relPath.split('/').filter(Boolean);
  let cur = rootDir;
  rejectSymlink(cur);
  for (const part of parts) {
    cur = path.join(cur, part);
    rejectSymlink(cur);
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const tileDir = path.resolve(args.target);
  rejectSymlink(tileDir);
  fs.mkdirSync(tileDir, {recursive: true});

  // Always install verbatim MIT lib/solstone-tile.js
  assertNoSymlinkAncestors(tileDir, 'lib/solstone-tile.js');
  const libDir = path.join(tileDir, 'lib');
  fs.mkdirSync(libDir, {recursive: true});
  const clientBytes = fs.readFileSync(CLIENT_SRC);
  const clientDst = path.join(libDir, 'solstone-tile.js');
  fs.writeFileSync(clientDst, clientBytes);

  const demoDir = path.join(tileDir, 'demo');
  const report = {
    ok: true,
    mode: args.mode,
    tile_dir: tileDir,
    client_sha256: sha256(clientBytes),
    client_bytes: clientBytes.length,
    files: [{path: 'lib/solstone-tile.js', bytes: clientBytes.length}],
  };

  if (args.mode === 'private') {
    rejectSymlink(demoDir);
    if (fs.existsSync(demoDir)) {
      fs.rmSync(demoDir, {recursive: true, force: true});
      report.removed_demo = true;
    }
    if (args.json) console.log(JSON.stringify(report, null, 2));
    else console.log(`Installed private lib/solstone-tile.js (${clientBytes.length} B) in ${tileDir}`);
    return;
  }

  // Shareable mode: generate /demo/{local,engine,directory,days,indexed,thumbs/01..06}.js
  const dataset = JSON.parse(fs.readFileSync(path.join(SAMPLE_DIR, 'dataset.json'), 'utf8'));
  assertNoSymlinkAncestors(tileDir, 'demo/thumbs');
  const thumbsOut = path.join(demoDir, 'thumbs');
  fs.mkdirSync(thumbsOut, {recursive: true});

  const writeFile = (rel, content) => {
    assertNoSymlinkAncestors(tileDir, rel);
    const abs = path.join(tileDir, rel);
    fs.mkdirSync(path.dirname(abs), {recursive: true});
    const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    fs.writeFileSync(abs, buf);
    report.files.push({path: rel, bytes: buf.length});
  };

  writeFile('demo/engine.js', fs.readFileSync(path.join(RUNTIME_DIR, 'engine.js')));
  writeFile('demo/local.js', fs.readFileSync(path.join(RUNTIME_DIR, 'local.js')));

  const header =
    '// Generated synthetic 1595/2025 demo data (MIT, copyright sol pbc; derived from solpbc/william_journal).\n';
  writeFile(
    'demo/directory.js',
    header +
      safeJsonModule('export const meta = ', dataset.meta) +
      safeJsonModule('export const directory = ', dataset.directory)
  );
  writeFile('demo/days.js', header + safeJsonModule('export const days = ', dataset.days));
  writeFile('demo/indexed.js', header + safeJsonModule('export const indexed = ', dataset.indexed));

  const thumbIds = Object.keys(dataset.indexed.thumbsById).sort();
  for (const id of thumbIds) {
    const info = dataset.indexed.thumbsById[id];
    const jpgPath = path.join(SAMPLE_DIR, 'thumbs', `${id}.jpg`);
    const raw = fs.readFileSync(jpgPath);
    if (raw.length > 9000) {
      throw new Error(`Thumbnail ${id}.jpg is ${raw.length} B (> 9,000 B budget)`);
    }
    const payload = {
      id,
      width: info.width,
      height: info.height,
      total_bytes: raw.length,
      bytes_b64: raw.toString('base64'),
    };
    writeFile(`demo/thumbs/${id}.js`, header + safeJsonModule('export const thumb = ', payload));
  }

  report.total_demo_bytes = report.files
    .filter(f => f.path.startsWith('demo/'))
    .reduce((sum, f) => sum + f.bytes, 0);
  report.max_single_file_bytes = Math.max(...report.files.map(f => f.bytes));

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Generated shareable William demo in ${tileDir}:`);
    for (const f of report.files) console.log(`  ${f.path.padEnd(24)} ${String(f.bytes).padStart(6)} B`);
    console.log(
      `  demo total: ${report.total_demo_bytes} B (max single file: ${report.max_single_file_bytes} B)`
    );
  }
}

main();
