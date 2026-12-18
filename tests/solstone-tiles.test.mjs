// SPDX-License-Identifier: MIT
// Copyright (c) 2026 sol pbc

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import test from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SKILL_ROOT = path.join(REPO_ROOT, 'skills', 'solstone-tiles');
const BUILD_DEMO = path.join(SKILL_ROOT, 'scripts', 'build-demo.mjs');
const JOURNAL_MOCK = path.join(SKILL_ROOT, 'scripts', 'journal-mock.mjs');

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function runNode(scriptPath, args, input = null) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    input,
    encoding: 'utf8',
    timeout: 15000,
  });
}

test('build-demo generates shareable and private trees deterministically and matches starters', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'solstone-tiles-test-'));
  try {
    const shareDir = path.join(tmp, 'shareable');
    const resShare = runNode(BUILD_DEMO, [shareDir, '--mode', 'shareable', '--json']);
    assert.equal(resShare.status, 0, resShare.stderr);
    const report = JSON.parse(resShare.stdout);
    assert.equal(report.ok, true);
    assert.equal(report.mode, 'shareable');
    assert.ok(report.max_single_file_bytes <= 65536, `max file ${report.max_single_file_bytes} > 65536`);
    assert.ok(report.total_demo_bytes <= 200000, `demo total ${report.total_demo_bytes} too large`);

    const starterShare = path.join(SKILL_ROOT, 'assets', 'starter-shareable');
    for (const f of report.files) {
      assert.equal(
        sha256File(path.join(shareDir, f.path)),
        sha256File(path.join(starterShare, f.path)),
        `starter-shareable drift on ${f.path}`
      );
    }

    // Switching shareable -> private removes /demo/* and preserves verbatim client
    const resPriv = runNode(BUILD_DEMO, [shareDir, '--mode', 'private', '--json']);
    assert.equal(resPriv.status, 0, resPriv.stderr);
    const privReport = JSON.parse(resPriv.stdout);
    assert.equal(privReport.removed_demo, true);
    assert.equal(fs.existsSync(path.join(shareDir, 'demo')), false);
    assert.equal(
      sha256File(path.join(shareDir, 'lib', 'solstone-tile.js')),
      sha256File(path.join(SKILL_ROOT, 'assets', 'starter-private', 'lib', 'solstone-tile.js'))
    );
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('build-demo refuses live, dangling, and nested symlinks as well as invalid modes', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'solstone-tiles-sym-'));
  try {
    const realDir = path.join(tmp, 'real');
    const linkDir = path.join(tmp, 'link');
    fs.mkdirSync(realDir);
    fs.symlinkSync(realDir, linkDir);

    assert.notEqual(runNode(BUILD_DEMO, [linkDir, '--mode', 'private']).status, 0);
    assert.notEqual(runNode(BUILD_DEMO, [realDir, '--mode', 'bogus']).status, 0);

    // Dangling root symlink
    const outsideTarget = path.join(tmp, 'outside-does-not-exist');
    const danglingRoot = path.join(tmp, 'dangling-root');
    fs.symlinkSync(outsideTarget, danglingRoot);
    assert.notEqual(runNode(BUILD_DEMO, [danglingRoot, '--mode', 'private']).status, 0);
    assert.equal(fs.existsSync(outsideTarget), false);

    // Dangling nested leaf symlink inside lib/
    const nestedDir = path.join(tmp, 'nested');
    fs.mkdirSync(path.join(nestedDir, 'lib'), {recursive: true});
    const outsideFile = path.join(tmp, 'outside-client.js');
    fs.symlinkSync(outsideFile, path.join(nestedDir, 'lib', 'solstone-tile.js'));
    assert.notEqual(runNode(BUILD_DEMO, [nestedDir, '--mode', 'private']).status, 0);
    assert.equal(fs.existsSync(outsideFile), false);

    // Dangling demo symlink under --mode private
    const privDir = path.join(tmp, 'priv-dangling-demo');
    fs.mkdirSync(privDir, {recursive: true});
    fs.symlinkSync(path.join(tmp, 'nonexistent-demo-target'), path.join(privDir, 'demo'));
    assert.notEqual(runNode(BUILD_DEMO, [privDir, '--mode', 'private']).status, 0);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('connect(local.load) executes journal.v1 ops, store quotas, paging, and media', async () => {
  const clientMod = await import(
    pathToFileURL(path.join(SKILL_ROOT, 'assets', 'starter-shareable', 'lib', 'solstone-tile.js')).href
  );
  const localMod = await import(
    pathToFileURL(path.join(SKILL_ROOT, 'assets', 'starter-shareable', 'demo', 'local.js')).href
  );

  const local = localMod.createLocal();
  const api = await clientMod.connect(local.load);
  assert.ok(api, 'connect(local.load) should return an api object');
  assert.equal(api.ready.context.today, '2025-10-29');
  assert.equal(api.ready.context.timezone, 'Europe/London');
  const vectors = JSON.parse(fs.readFileSync(path.join(SKILL_ROOT, 'references/schemas/vectors.json')));
  const builtins = ['sys.discover', 'host.openRecord', 'store.get', 'store.put', 'store.delete', 'store.list'];
  assert.deepEqual([...api.ready.capabilities.ops].sort(), [...builtins, ...vectors.map(v => v.op)].sort());
  const glowRange = {from: '2025-10-16', to: api.ready.context.today, limit: 1};
  const glowPage = await api.read('glows', glowRange);
  assert.equal(glowPage.coverage, 'exact');
  assert.equal(glowPage.items.length, 1);
  assert.ok(glowPage.has_more && glowPage.next_cursor);
  const moreGlows = await api.read('glows', {...glowRange, cursor: glowPage.next_cursor});
  assert.notEqual(glowPage.items[0].text, moreGlows.items[0].text);
  for (const row of [...glowPage.items, ...moreGlows.items]) {
    assert.deepEqual(Object.keys(row).sort(), ['day', 'text']);
    assert.ok(row.text.length > 0);
  }
  await assert.rejects(api.read('glows', {...glowRange, facet: 'work'}), {code: 'invalid'});
  await assert.rejects(
    api.read('glows', {...glowRange, from: '2025-10-17', cursor: glowPage.next_cursor}),
    {code: 'expired_continuation'}
  );

  const facets = await api.read('facets', {limit: 50});
  assert.equal(facets.items.length, 4);

  const entities = await api.read('entities', {limit: 50});
  assert.ok(entities.items.length >= 10);

  const ent = await api.read('entity', {ref: entities.items[0].ref});
  assert.equal(ent.id, entities.items[0].id);

  const range = {from: '2025-10-16', to: '2025-10-29', limit: 25};
  const speakers = await api.read('speakers', range);
  assert.ok(speakers.items.length >= 2);

  const lines = await api.read('transcriptLines', {from: '2025-10-16', to: '2025-10-29', limit: 5});
  assert.equal(lines.items.length, 5);
  assert.equal(lines.has_more, true);
  assert.ok(lines.next_cursor);
  const linesPage2 = await api.read('transcriptLines', {
    from: '2025-10-16',
    to: '2025-10-29',
    limit: 5,
    cursor: lines.next_cursor,
  });
  assert.equal(linesPage2.items.length, 5);
  assert.notEqual(linesPage2.items[0].text, lines.items[0].text);

  await assert.rejects(
    () =>
      api.read('transcriptLines', {
        from: '2025-10-16',
        to: '2025-10-29',
        limit: 5,
        cursor: 'bad-cursor',
      }),
    err => err?.code === 'expired_continuation'
  );

  const bodyDays = await api.read('bodyDays', {from: '2025-10-16', to: '2025-10-29', limit: 14});
  assert.equal(bodyDays.items.length, 14);

  const places = await api.read('places', range);
  assert.ok(places.places.length >= 1);

  const photos = await api.read('photos', range);
  assert.ok(photos.items.length >= 6);
  const thumbPhoto = photos.items.find(p => p.has_thumb);
  assert.ok(thumbPhoto);
  const mediaRes = await api.read('media', {ref: thumbPhoto.ref, variant: 'thumb'});
  assert.equal(mediaRes.state, 'ok');
  assert.equal(mediaRes.mime, 'image/jpeg');
  assert.equal(mediaRes.eof, true);
  assert.ok(mediaRes.total_bytes <= 9000);

  const activities = await api.read('activities', range);
  assert.ok(activities.items.length >= 10);

  const rollup = await api.read('activityRollup', {
    from: '2025-10-16',
    to: '2025-10-29',
    group_by: 'person',
  });
  assert.ok(rollup.total >= 1);

  const coPresence = await api.read('coPresence', {from: '2025-10-16', to: '2025-10-29'});
  assert.ok(coPresence.people.length >= 1);

  const search = await api.read('search', {from: '2025-10-16', to: '2025-10-29', q: 'Rose'});
  assert.ok(search.items.length >= 1);

  // Store round-trip and quota checks
  await api.store.put('facet', 'theatre');
  assert.equal((await api.store.get('facet')).value, 'theatre');
  const listed = await api.store.list();
  assert.ok(listed.keys.includes('facet'));
  await api.store.delete('facet');
  assert.equal((await api.store.get('facet')).value, null);
  await assert.rejects(
    () => api.store.put('oversized', 'x'.repeat(4097)),
    err => err?.code === 'quota'
  );

  // Opening a record in standalone demo fails honestly with not_available
  await assert.rejects(
    () => api.openRecord(speakers.items[0].latest_open_handle),
    err => err?.code === 'not_available'
  );

  api.close();
  local.dispose();
});

test('client and preview agree with the journal glow vector on its own date', async () => {
  const {connect} = await import('../skills/solstone-tiles/assets/client/solstone-tile.js');
  const {createJournalEngine} = await import('../skills/solstone-tiles/assets/demo-runtime/engine.js');
  const vectors = JSON.parse(fs.readFileSync(path.join(SKILL_ROOT, 'references/schemas/vectors.json')));
  const vector = vectors.find(v => v.op === 'journal.v1.glows');
  assert.ok(vector?.result.items.length);
  const day = vector.params.to;
  const engine = createJournalEngine({
    meta: {from: day, today: day, timezone: 'UTC'},
    directory: {facets: [], entities: []},
    days: [{day, glows: vector.result.items.map(row => row.text), lines: [{text: 'unrelated transcript'}]}],
  });
  const wire = {
    addDataHandler() {},
    listen() {},
    async sendData(request) {
      if (request.op === 'sys.discover') return engine.dispatch(request);
      assert.equal(request.op, vector.op);
      assert.deepEqual(request.params, vector.params);
      const reply = await engine.dispatch(request);
      assert.deepEqual(reply.result, vector.result);
      return reply;
    },
  };
  const api = await connect(async p => p.endsWith('/data.js') ? wire : null);
  assert.ok(api.ready.capabilities.ops.includes(vector.op));
  assert.deepEqual(await api.read('glows', {from: day, to: day}), vector.result);
  api.close();
  engine.dispose();
  const unavailable = createJournalEngine({
    meta: {from: day, today: day, timezone: 'UTC'},
    directory: {facets: [], entities: []},
    days: [],
    options: {injectError: 'not_available'},
  });
  const offline = await connect(async p => p.endsWith('/data.js')
    ? {...wire, sendData: request => unavailable.dispatch(request)} : null);
  await assert.rejects(offline.read('glows', vector.params), {code: 'not_available'});
  offline.close();
  unavailable.dispose();
});

test('glow lines split at UTF-8 boundaries, page without loss and flag shortened prefixes', async () => {
  const {createJournalEngine} = await import('../skills/solstone-tiles/assets/demo-runtime/engine.js');
  const from = '2025-10-27', to = '2025-10-29';
  const fullLines = Array.from({length: 6}, (_, i) => String(i).repeat(8192));
  const prefix = 'a'.repeat(8191);
  // Escaping this line in JSON pushes one row past the page budget.
  const escaped = '🍂' + '\u0001'.repeat(8188);
  const engine = createJournalEngine({
    meta: {from, today: to, timezone: 'UTC'},
    directory: {facets: [], entities: []},
    days: [
      {day: from, glows: [escaped]},
      {day: '2025-10-28', glows: [prefix + '🍂']},
      {day: to, glows: fullLines},
    ],
  });
  const read = async params => {
    const reply = await engine.dispatch({proto: 'solstone.journal.tile', v: 1, id: 1, op: 'journal.v1.glows', params});
    assert.ok(reply.ok);
    assert.ok(Buffer.byteLength(JSON.stringify(reply)) <= 49152);
    return reply.result;
  };
  const first = await read({from, to});
  assert.ok(first.has_more && first.next_cursor);
  assert.equal(first.returned, 5);
  assert.equal(first.coverage, 'exact');
  const second = await read({from, to, cursor: first.next_cursor});
  assert.equal(second.coverage, 'exact');
  assert.deepEqual([...first.items, ...second.items], [
    ...fullLines.map(text => ({day: to, text})),
    {day: '2025-10-28', text: prefix},
    {day: '2025-10-28', text: '🍂'},
  ]);
  assert.ok(second.has_more && second.next_cursor);
  const last = await read({from, to, cursor: second.next_cursor});
  assert.equal(last.coverage, 'partial');
  assert.equal(last.has_more, false);
  assert.equal(last.returned, 1);
  const [row] = last.items;
  assert.ok(row.truncated && row.text.length && row.text.length < escaped.length && escaped.startsWith(row.text));
  engine.dispose();
});

test('engine enforces 65536 B envelope cap, strict top-level keys, valid id, and synchronized shortening', async () => {
  const engineMod = await import(
    pathToFileURL(path.join(SKILL_ROOT, 'assets', 'demo-runtime', 'engine.js')).href
  );
  const ds = JSON.parse(
    fs.readFileSync(path.join(SKILL_ROOT, 'assets', 'william-sample', 'dataset.json'), 'utf8')
  );
  const engine = engineMod.createJournalEngine({
    meta: ds.meta,
    directory: ds.directory,
    days: ds.days,
    indexed: ds.indexed,
    loadThumb: async () => null,
  });

  // Oversized 70 KB id must be rejected with bounded error envelope (id coerced to 0)
  const hugeReply = await engine.dispatch({
    proto: 'solstone.journal.tile',
    v: 1,
    id: 'x'.repeat(70000),
    op: 'sys.discover',
    params: {},
  });
  assert.equal(hugeReply.ok, false);
  assert.equal(hugeReply.id, 0);
  assert.equal(hugeReply.error.code, 'invalid');
  assert.ok(Buffer.byteLength(JSON.stringify(hugeReply), 'utf8') <= 65536);

  // Non-string/non-integer id is coerced to 0, empty string id rejected, unknown top-level key rejected
  const objIdReply = await engine.dispatch({
    proto: 'solstone.journal.tile',
    v: 1,
    id: {bad: 1},
    op: 'sys.discover',
    params: {},
  });
  assert.equal(objIdReply.ok, false);
  assert.equal(objIdReply.id, 0);

  const emptyIdReply = await engine.dispatch({
    proto: 'solstone.journal.tile',
    v: 1,
    id: '',
    op: 'sys.discover',
    params: {},
  });
  assert.equal(emptyIdReply.ok, false);
  assert.equal(emptyIdReply.id, 0);

  const extraKeyReply = await engine.dispatch({
    proto: 'solstone.journal.tile',
    v: 1,
    id: 7,
    op: 'sys.discover',
    params: {},
    unexpected: true,
  });
  assert.equal(extraKeyReply.ok, false);
  assert.equal(extraKeyReply.id, 7);
  assert.equal(extraKeyReply.error.code, 'invalid');

  // Shortening test: oversized activity participants keeps participants and participant_ids same length,
  // and oversized places detail array halves cleanly instead of returning quota.
  const synthDir = {
    facets: [{id: 'f1', name: 'Work'}],
    entities: [{id: 'e1', name: 'A'.repeat(40), facets: ['f1'], has_photo: false}],
    notesByEntity: {},
  };
  const manyPids = Array.from({length: 1500}, () => 'e1');
  const manyVisits = Array.from({length: 32}, (_, idx) => ({
    place_id: `p_${idx}_${'x'.repeat(120)}`,
    name: `Place ${idx} ${'y'.repeat(180)}`,
  }));
  const synthEngine = engineMod.createJournalEngine({
    meta: {revision: 'synth-1', from: '2025-10-29', today: '2025-10-29', timezone: 'UTC'},
    directory: synthDir,
    days: [
      {
        day: '2025-10-29',
        activities: [{id: 'a1', title: 'Big', facet: 'f1', participant_ids: manyPids}],
        visits: manyVisits,
      },
    ],
    indexed: {photos: [], snippets: [], thumbsById: {}},
    loadThumb: async () => null,
  });

  const actReply = await synthEngine.dispatch({
    proto: 'solstone.journal.tile',
    v: 1,
    id: 11,
    op: 'journal.v1.activities',
    params: {from: '2025-10-29', to: '2025-10-29', limit: 10},
  });
  assert.equal(actReply.ok, true);
  assert.equal(actReply.result.coverage, 'partial');
  const firstAct = actReply.result.items[0];
  assert.equal(firstAct.truncated, true);
  assert.equal(firstAct.participants.length, firstAct.participant_ids.length);

  const placesReply = await synthEngine.dispatch({
    proto: 'solstone.journal.tile',
    v: 1,
    id: 12,
    op: 'journal.v1.places',
    params: {from: '2025-10-29', to: '2025-10-29', limit: 10},
  });
  assert.equal(placesReply.ok, true);
  assert.equal(placesReply.result.coverage, 'partial');
  assert.ok(placesReply.result.places.length > 0 && placesReply.result.places.length < 32);

  engine.dispose();
  synthEngine.dispose();
});

test('journal-mock NDJSON bridge verifies all 8 scenarios, survives non-object lines, and fails loud on corrupt persist-store', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'solstone-mock-test-'));
  try {
    const storePath = path.join(tmp, 'kv.json');

    // 1. normal + persist-store + malformed non-object line resilience (`null` followed by valid request)
    const glows = JSON.stringify({
      event: 'data',
      payload: {
        proto: 'solstone.journal.tile', v: 1, id: 3, op: 'journal.v1.glows',
        params: {from: '2025-10-16', to: '2025-10-29'},
      },
    });
    const normalMsgs = [
      JSON.stringify({event: 'ready'}),
      'null',
      '123',
      JSON.stringify({
        event: 'data',
        payload: {proto: 'solstone.journal.tile', v: 1, id: 1, op: 'sys.discover', params: {}},
      }),
      JSON.stringify({
        event: 'data',
        payload: {
          proto: 'solstone.journal.tile',
          v: 1,
          id: 2,
          op: 'store.put',
          params: {key: 'view', value: 'week'},
        },
      }),
      glows,
    ];
    const normalRes = runNode(
      JOURNAL_MOCK,
      ['--scenario', 'normal', '--persist-store', storePath],
      normalMsgs.join('\n') + '\n'
    );
    assert.equal(normalRes.status, 0, normalRes.stderr);
    const normalLines = normalRes.stdout.trim().split('\n').map(l => JSON.parse(l));
    assert.equal(normalLines.length, 6);
    assert.ok(normalLines[3].replies[0].result.capabilities.ops.includes('journal.v1.glows'));
    assert.ok(normalLines[5].replies[0].result.items.length > 0);
    assert.equal(normalLines[1].replies.length, 0);
    assert.equal(normalLines[2].replies.length, 0);
    assert.equal(normalLines[3].replies[0].ok, true);
    assert.equal(normalLines[4].replies[0].ok, true);
    assert.equal(JSON.parse(fs.readFileSync(storePath, 'utf8')).view, 'week');

    // 2. empty, partial, lower_bound, error
    for (const [name, extra, check] of [
      ['empty', [], r => assert.equal(r.result.items.length, 0)],
      ['partial', [], r => assert.equal(r.result.coverage, 'partial')],
      ['lower_bound', [], r => assert.equal(r.result.coverage, 'lower_bound')],
      ['error', ['--error-code', 'quota'], r => assert.equal(r.error.code, 'quota')],
    ]) {
      const msgs = [
        JSON.stringify({
          event: 'data',
          payload: {
            proto: 'solstone.journal.tile',
            v: 1,
            id: 1,
            op: 'journal.v1.speakers',
            params: {from: '2025-10-16', to: '2025-10-29', limit: 10},
          },
        }),
        glows,
      ];
      const res = runNode(JOURNAL_MOCK, ['--scenario', name, ...extra], msgs.join('\n') + '\n');
      assert.equal(res.status, 0, `${name}: ${res.stderr}`);
      const replies = res.stdout.trim().split('\n');
      assert.equal(replies.length, 2);
      check(JSON.parse(replies[0]).replies[0]);
      const glow = JSON.parse(replies[1]).replies[0];
      if (name === 'empty') assert.equal(glow.result.coverage, 'no_data');
      if (name === 'lower_bound') assert.equal(glow.result.coverage, 'exact');
      else check(glow);
    }

    // 3. zero_vs_missing: 2025-10-20 absent, 2025-10-21 present with steps === 0
    const zvmRes = runNode(
      JOURNAL_MOCK,
      ['--scenario', 'zero_vs_missing'],
      JSON.stringify({
        event: 'data',
        payload: {
          proto: 'solstone.journal.tile',
          v: 1,
          id: 1,
          op: 'journal.v1.bodyDays',
          params: {from: '2025-10-20', to: '2025-10-21', limit: 10},
        },
      }) + '\n'
    );
    assert.equal(zvmRes.status, 0, zvmRes.stderr);
    const zvmItems = JSON.parse(zvmRes.stdout.trim()).replies[0].result.items;
    assert.equal(zvmItems.length, 1);
    assert.equal(zvmItems[0].day, '2025-10-21');
    assert.equal(zvmItems[0].movement[0].steps, 0);

    // 4. large: activities expand 5x (545 vs 109 normal), carry _dup ids, and paginate across pages
    const largePair = spawnSync(
      process.execPath,
      [
        '-e',
        `
        import {spawn} from 'node:child_process';
        const p = spawn(process.execPath, [${JSON.stringify(JOURNAL_MOCK)}, '--scenario', 'large'], {stdio: ['pipe', 'pipe', 'pipe']});
        let buf = '';
        let step = 0;
        const out = {};
        p.stdout.on('data', chunk => {
          buf += chunk.toString();
          let nl;
          while ((nl = buf.indexOf('\\n')) !== -1) {
            const line = JSON.parse(buf.slice(0, nl));
            buf = buf.slice(nl + 1);
            if (step === 0) {
              step = 1;
              out.rollup = line.replies[0].result;
              p.stdin.write(JSON.stringify({event: 'data', payload: {proto: 'solstone.journal.tile', v: 1, id: 2, op: 'journal.v1.activities', params: {from: '2025-10-16', to: '2025-10-29', limit: 100}}}) + '\\n');
            } else if (step === 1) {
              step = 2;
              out.page1 = line.replies[0].result;
              p.stdin.write(JSON.stringify({event: 'data', payload: {proto: 'solstone.journal.tile', v: 1, id: 3, op: 'journal.v1.activities', params: {from: '2025-10-16', to: '2025-10-29', limit: 100, cursor: out.page1.next_cursor}}}) + '\\n');
              p.stdin.end();
            } else {
              out.page2 = line.replies[0].result;
              console.log(JSON.stringify(out));
            }
          }
        });
        p.stdin.write(JSON.stringify({event: 'data', payload: {proto: 'solstone.journal.tile', v: 1, id: 1, op: 'journal.v1.activityRollup', params: {from: '2025-10-16', to: '2025-10-29', group_by: 'day'}}}) + '\\n');
        `,
      ],
      {encoding: 'utf8', timeout: 15000, input: ''}
    );
    assert.equal(largePair.status, 0, largePair.stderr);
    const largeOut = JSON.parse(largePair.stdout.trim());
    assert.ok(largeOut.rollup.total > 109, `expected expanded rollup total > 109, got ${largeOut.rollup.total}`);
    assert.equal(largeOut.page1.has_more, true);
    assert.ok(largeOut.page1.next_cursor);
    assert.ok(largeOut.page1.items.some(item => item.id.includes('_dup')));
    assert.ok(largeOut.page2.items.length > 0);
    assert.notEqual(largeOut.page2.items[0].id, largeOut.page1.items[0].id);

    // 5. removed_record: host.openRecord with a freshly minted handle returns not_available
    const rrPair = spawnSync(
      process.execPath,
      [
        '-e',
        `
        import {spawn} from 'node:child_process';
        const p = spawn(process.execPath, [${JSON.stringify(JOURNAL_MOCK)}, '--scenario', 'removed_record'], {stdio: ['pipe', 'pipe', 'pipe']});
        let buf = '';
        let step = 0;
        p.stdout.on('data', chunk => {
          buf += chunk.toString();
          let nl;
          while ((nl = buf.indexOf('\\n')) !== -1) {
            const line = JSON.parse(buf.slice(0, nl));
            buf = buf.slice(nl + 1);
            if (step === 0) {
              step = 1;
              const h = line.replies[0].result.items[0].latest_open_handle;
              p.stdin.write(JSON.stringify({event: 'data', payload: {proto: 'solstone.journal.tile', v: 1, id: 2, op: 'host.openRecord', params: {handle: h}}}) + '\\n');
              p.stdin.end();
            } else {
              console.log(JSON.stringify(line.replies[0]));
            }
          }
        });
        p.stdin.write(JSON.stringify({event: 'data', payload: {proto: 'solstone.journal.tile', v: 1, id: 1, op: 'journal.v1.speakers', params: {from: '2025-10-16', to: '2025-10-29', limit: 5}}}) + '\\n');
        `,
      ],
      {encoding: 'utf8', timeout: 15000, input: ''}
    );
    assert.equal(rrPair.status, 0, rrPair.stderr);
    const rrOpen = JSON.parse(rrPair.stdout.trim());
    assert.equal(rrOpen.ok, false);
    assert.equal(rrOpen.error.code, 'not_available');

    // 6. Corrupt persist-store fails loud instead of silently overwriting
    const corruptPath = path.join(tmp, 'corrupt.json');
    fs.writeFileSync(corruptPath, '{not valid json', 'utf8');
    const corruptRes = runNode(
      JOURNAL_MOCK,
      ['--scenario', 'normal', '--persist-store', corruptPath],
      ''
    );
    assert.notEqual(corruptRes.status, 0);
    assert.equal(fs.readFileSync(corruptPath, 'utf8'), '{not valid json');

    // 7. Unknown scenario rejected
    assert.notEqual(runNode(JOURNAL_MOCK, ['--scenario', 'does_not_exist'], '').status, 0);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});
