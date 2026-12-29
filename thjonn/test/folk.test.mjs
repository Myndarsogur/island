// Fólkið á eyjunum: opinberu leiðirnar /v1/folk og /v1/mynd, prófaðar með D1 úr node:sqlite og R2 í minni.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';

function d1() {
  const db = new DatabaseSync(':memory:');
  for (const m of ['0001_innsendingar.sql', '0002_folk.sql']) db.exec(readFileSync(new URL(`../migrations/${m}`, import.meta.url), 'utf8'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return { db, prepare: sql => stmt(sql) };
}
function r2() {
  const geymt = new Map();
  return {
    geymt,
    async get(k) { const data = geymt.get(k); return data ? { size: data.length, body: new Response(data).body } : null; },
  };
}
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const kalla = (env, slod, method = 'GET') => worker.fetch(new Request('https://islandcomics.myndarsogur.workers.dev' + slod, { method }), env);

function umhverfi() {
  const env = { DB: d1(), SKRAR: r2(), LEYFA_STADBUNDID: '0' };
  const nu = '2026-12-29T00:00:00.000Z';
  const h = env.DB.db.prepare(`INSERT INTO hofundar (id, nafn, eyja, stadur, hlutverk, tenglar, frummal, mynd, mynd_breidd, mynd_haed, mynd_lysing, birt, rod, buid, breytt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  h.run('ana-silva', 'Ana Silva', 'azores', 'São Miguel', '["illustration"]', '[{"heiti":"Instagram","slod":"https://instagram.com/ana"}]', 'pt',
    'eyjar/ana-silva/ugla-0a1b2c3d.jpg', 1600, 1131, '{"en":"An owl","is":"Ugla"}', 1, 1, nu, nu);
  h.run('falinn', 'Ekki birtur', 'azores', '', '[]', '[]', 'en', null, null, null, '{}', 0, 2, nu, nu);
  const k = env.DB.db.prepare('INSERT INTO kynningar (hofundur, mal, texti, frumtexti, thyddi) VALUES (?, ?, ?, ?, ?)');
  k.run('ana-silva', 'pt', 'Desenho em Ponta Delgada.', 1, 'hofundur');
  k.run('ana-silva', 'is', 'Ég teikna í Ponta Delgada.', 0, 'claude');
  k.run('falinn', 'en', 'Not yet.', 1, 'hofundur');
  env.DB.db.prepare('INSERT INTO verk (id, hofundur, titill, lysing, mynd, mynd_breidd, mynd_haed, slod, rod) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('ana-1', 'ana-silva', 'Medo', '{"en":"illustrations Ana Silva"}', 'eyjar/ana-silva/medo-1a2b3c4d.jpg', 800, 600, '', 1);
  env.SKRAR.geymt.set('eyjar/ana-silva/ugla-0a1b2c3d.jpg', JPG);
  env.SKRAR.geymt.set('0123456789abcdef0123456789abcdef/0', JPG); // innsend skrá: má aldrei sjást opinberlega
  return env;
}

test('fólkið: aðeins birtir höfundar, kynning á hverju máli, verk og myndir', async () => {
  const r = await kalla(umhverfi(), '/v1/folk');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), '*');
  assert.match(r.headers.get('Cache-Control'), /public/);
  const { folk } = await r.json();
  assert.deepEqual(folk.map(x => x.id), ['ana-silva']);
  const ana = folk[0];
  assert.equal(ana.frummal, 'pt');
  assert.deepEqual(ana.kynning, { pt: 'Desenho em Ponta Delgada.', is: 'Ég teikna í Ponta Delgada.' });
  assert.deepEqual(ana.hlutverk, ['illustration']);
  assert.equal(ana.tenglar[0].heiti, 'Instagram');
  assert.deepEqual(ana.mynd, { slod: '/v1/mynd/eyjar/ana-silva/ugla-0a1b2c3d.jpg', breidd: 1600, haed: 1131, lysing: { en: 'An owl', is: 'Ugla' } });
  assert.equal(ana.verk.length, 1);
  assert.equal(ana.verk[0].titill, 'Medo');
  assert.equal(ana.verk[0].mynd.slod, '/v1/mynd/eyjar/ana-silva/medo-1a2b3c4d.jpg');
});

test('mynd af eyjusíðu er sótt úr R2 með langri geymslu', async () => {
  const r = await kalla(umhverfi(), '/v1/mynd/eyjar/ana-silva/ugla-0a1b2c3d.jpg');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Content-Type'), 'image/jpeg');
  assert.match(r.headers.get('Cache-Control'), /immutable/);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), JPG);
});

test('innsendar skrár fást aldrei gegnum myndaleiðina', async () => {
  const env = umhverfi();
  for (const slod of ['/v1/mynd/0123456789abcdef0123456789abcdef/0', '/v1/mynd/eyjar/../0123456789abcdef0123456789abcdef/0', '/v1/mynd/eyjar/ana-silva/ekki-til.jpg']) {
    const r = await kalla(env, slod);
    assert.equal(r.status, 404, slod);
  }
});

test('fólkið er aðeins lesið', async () => {
  const r = await kalla(umhverfi(), '/v1/folk', 'POST');
  assert.equal(r.status, 405);
  const o = await kalla(umhverfi(), '/v1/folk', 'OPTIONS');
  assert.equal(o.status, 204);
});
