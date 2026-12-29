// Móttakan prófuð með D1 úr node:sqlite og R2 í minni, gegnum sömu fetch-leið og Cloudflare notar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { lesaInnsendingu, hlekkurinn, skraarnafn } from '../src/index.js';
import { KLST_HAMARK } from '../src/hamork.js';

function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_innsendingar.sql', import.meta.url), 'utf8'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return {
    db,
    prepare: sql => stmt(sql),
    batch: async list => { db.exec('BEGIN'); try { const r = []; for (const s of list) r.push(await s.run()); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } },
  };
}
function r2() {
  const geymt = new Map();
  const lesa = async b => typeof b === 'string' ? Buffer.from(b) : b instanceof ReadableStream ? Buffer.from(await new Response(b).arrayBuffer()) : Buffer.from(b);
  return {
    geymt,
    async put(k, body, opt = {}) { const data = await lesa(body); geymt.set(k, { data, ...opt }); return { key: k, size: data.length }; },
    async get(k, opt = {}) {
      const h = geymt.get(k); if (!h) return null;
      const data = opt.range ? h.data.subarray(opt.range.offset, opt.range.offset + opt.range.length) : h.data;
      return { size: h.data.length, body: new Response(data).body, arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.length) };
    },
    async delete(k) { for (const x of [].concat(k)) geymt.delete(x); },
  };
}
const LYKILL = 'stjorn-lykill-til-profunar-1234567890';
const umhverfi = () => ({ DB: d1(), SKRAR: r2(), STJORN_LYKILL: LYKILL, LEYFA_STADBUNDID: '0' });
const O = 'https://islandcomics.org';
const kalla = (env, slod, { method = 'GET', gogn, body, hausar = {}, ip = '10.0.0.1', origin = O } = {}) => worker.fetch(new Request('https://islandcomics.myndarsogur.workers.dev' + slod, {
  method, duplex: 'half',
  headers: { ...(origin ? { Origin: origin } : {}), 'CF-Connecting-IP': ip, ...(gogn ? { 'Content-Type': 'application/json' } : {}), ...hausar },
  body: gogn ? JSON.stringify(gogn) : body,
}), env);
const stjorn = (env, slod, opt = {}) => kalla(env, slod, { origin: null, ...opt, hausar: { Authorization: 'Bearer ' + LYKILL, ...(opt.hausar || {}) } });
const grunnur = { nafn: 'Ana Silva', netfang: 'ana@example.pt', eyja: 'Açores', hvad: 'Desenho banda desenhada em Ponta Delgada.', tungumal: 'pt' };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

test('innsending án skráa er strax komin og sést í Stjórnborðinu', async () => {
  const env = umhverfi();
  const r = await kalla(env, '/v1/innsending', { method: 'POST', gogn: { ...grunnur, hlekkur: 'instagram.com/ana' } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), O);
  const { id, lykill } = await r.json();
  assert.match(id, /^[0-9a-f]{32}$/);
  assert.equal(lykill, undefined);
  const l = await (await stjorn(env, '/v1/stjorn/innsendingar')).json();
  assert.equal(l.olesnar, 1);
  assert.equal(l.innsendingar[0].nafn, 'Ana Silva');
  assert.equal(l.innsendingar[0].stada, 'komin');
  assert.equal(l.innsendingar[0].hlekkur, 'https://instagram.com/ana');
  assert.equal(l.innsendingar[0].tungumal, 'pt');
  assert.equal('uppruni' in l.innsendingar[0], false);
});

test('skrá streymir í R2, er staðfest og sótt aftur með nafni', async () => {
  const env = umhverfi();
  const { id, lykill } = await (await kalla(env, '/v1/innsending', { method: 'POST', gogn: { ...grunnur, skrar: [{ nafn: 'Ilha/página 1.png', tegund: 'image/png', staerd: PNG.length }] } })).json();
  assert.match(lykill, /^[0-9a-f]{48}$/);
  const rangur = await kalla(env, `/v1/innsending/${id}/skra/0`, { method: 'PUT', body: PNG, hausar: { Authorization: 'Upphal ' + '0'.repeat(48), 'Content-Type': 'image/png', 'Content-Length': String(PNG.length) } });
  assert.equal(rangur.status, 401);
  const r = await kalla(env, `/v1/innsending/${id}/skra/0`, { method: 'PUT', body: PNG, hausar: { Authorization: 'Upphal ' + lykill, 'Content-Type': 'image/png', 'Content-Length': String(PNG.length) } });
  assert.equal(r.status, 200, await r.clone().text());
  assert.deepEqual(await (await kalla(env, `/v1/innsending/${id}/lok`, { method: 'POST', hausar: { Authorization: 'Upphal ' + lykill } })).json(), { ok: true, vantar: 0 });
  const l = await (await stjorn(env, '/v1/stjorn/innsendingar')).json();
  assert.equal(l.innsendingar[0].stada, 'komin');
  assert.deepEqual(l.innsendingar[0].skrar, [{ n: 0, nafn: 'Ilha-página 1.png', tegund: 'image/png', staerd: PNG.length, komin: true }]);
  const s = await stjorn(env, `/v1/stjorn/skra/${id}/0`);
  assert.equal(s.status, 200);
  assert.equal(s.headers.get('Content-Type'), 'image/png');
  assert.match(s.headers.get('Content-Disposition'), /filename\*=UTF-8''Ilha-p%C3%A1gina%201\.png/);
  assert.deepEqual(Buffer.from(await s.arrayBuffer()), PNG);
  // Lykillinn gildir ekki eftir lok.
  const aftur = await kalla(env, `/v1/innsending/${id}/lok`, { method: 'POST', hausar: { Authorization: 'Upphal ' + lykill } });
  assert.equal(aftur.status, 401);
});

test('skrá sem er ekki það sem hún segist vera er hent', async () => {
  const env = umhverfi();
  const falsk = Buffer.from('<script>alert(1)</script>');
  const { id, lykill } = await (await kalla(env, '/v1/innsending', { method: 'POST', gogn: { ...grunnur, skrar: [{ nafn: 'a.pdf', tegund: 'application/pdf', staerd: falsk.length }] } })).json();
  const r = await kalla(env, `/v1/innsending/${id}/skra/0`, { method: 'PUT', body: falsk, hausar: { Authorization: 'Upphal ' + lykill, 'Content-Type': 'application/pdf', 'Content-Length': String(falsk.length) } });
  assert.equal(r.status, 415);
  assert.equal(env.SKRAR.geymt.size, 0);
  const lok = await (await kalla(env, `/v1/innsending/${id}/lok`, { method: 'POST', hausar: { Authorization: 'Upphal ' + lykill } })).json();
  assert.deepEqual(lok, { ok: false, vantar: 1 });
  const l = await (await stjorn(env, '/v1/stjorn/innsendingar')).json();
  assert.equal(l.innsendingar[0].stada, 'a-leidinni');
});

test('lengd og tegund verða að passa við það sem var boðað', async () => {
  const env = umhverfi();
  const { id, lykill } = await (await kalla(env, '/v1/innsending', { method: 'POST', gogn: { ...grunnur, skrar: [{ nafn: 'a.png', tegund: 'image/png', staerd: PNG.length + 5 }] } })).json();
  const r = await kalla(env, `/v1/innsending/${id}/skra/0`, { method: 'PUT', body: PNG, hausar: { Authorization: 'Upphal ' + lykill, 'Content-Type': 'image/png', 'Content-Length': String(PNG.length) } });
  assert.equal(r.status, 400);
});

test('gildran geymir ekkert', async () => {
  const env = umhverfi();
  const r = await kalla(env, '/v1/innsending', { method: 'POST', gogn: { ...grunnur, vefsida: 'http://spam.example' } });
  assert.equal(r.status, 200);
  assert.equal(env.DB.db.prepare('SELECT COUNT(*) AS n FROM innsendingar').get().n, 0);
});

test('reitir eru staðfestir og villur bera kóða', async () => {
  const env = umhverfi();
  const r = await kalla(env, '/v1/innsending', { method: 'POST', gogn: { ...grunnur, netfang: 'ekki-netfang' } });
  assert.equal(r.status, 400);
  assert.deepEqual(await r.json(), { villa: 'ogilt', reitur: 'netfang' });
  assert.throws(() => lesaInnsendingu({ ...grunnur, hvad: '   ' }), { message: 'ogilt' });
  assert.throws(() => lesaInnsendingu({ ...grunnur, skrar: [{ nafn: 'a.exe', tegund: 'application/x-msdownload', staerd: 10 }] }), { message: 'tegund' });
  assert.throws(() => lesaInnsendingu({ ...grunnur, skrar: [{ nafn: 'a.pdf', tegund: 'application/pdf', staerd: 200 * 1024 * 1024 }] }), { message: 'of-stor' });
  assert.throws(() => hlekkurinn('javascript:alert(1)'), { message: 'ogilt' });
  assert.equal(hlekkurinn('  www.example.com/verk  '), 'https://www.example.com/verk');
  assert.equal(hlekkurinn(''), '');
  assert.equal(skraarnafn('../../etc/passwd'), '-..-etc-passwd');
  assert.equal(lesaInnsendingu({ ...grunnur, tungumal: 'xx' }).tungumal, 'en');
  assert.equal(lesaInnsendingu({ ...grunnur, tungumal: 'fr' }).tungumal, 'fr');
});

test('aðrir uppruna fá ekki að senda; forflug svarar', async () => {
  const env = umhverfi();
  assert.equal((await kalla(env, '/v1/innsending', { method: 'POST', gogn: grunnur, origin: 'https://evil.example' })).status, 403);
  const f = await kalla(env, '/v1/innsending', { method: 'OPTIONS' });
  assert.equal(f.status, 204);
  assert.match(f.headers.get('Access-Control-Allow-Headers'), /Authorization/);
});

test('sami staður getur ekki sent endalaust', async () => {
  const env = umhverfi();
  for (let i = 0; i < KLST_HAMARK; i++) assert.equal((await kalla(env, '/v1/innsending', { method: 'POST', gogn: grunnur, ip: '10.0.0.9' })).status, 200);
  const r = await kalla(env, '/v1/innsending', { method: 'POST', gogn: grunnur, ip: '10.0.0.9' });
  assert.equal(r.status, 429);
  assert.deepEqual(await r.json(), { villa: 'of-oft' });
  assert.equal((await kalla(env, '/v1/innsending', { method: 'POST', gogn: grunnur, ip: '10.0.0.10' })).status, 200);
});

test('Stjórnborðið þarf lykil, merkir og eyðir', async () => {
  const env = umhverfi();
  assert.equal((await kalla(env, '/v1/stjorn/innsendingar', { origin: null })).status, 401);
  assert.equal((await kalla(env, '/v1/stjorn/innsendingar', { origin: null, hausar: { Authorization: 'Bearer rangur-lykill-1234567' } })).status, 401);
  const { id, lykill } = await (await kalla(env, '/v1/innsending', { method: 'POST', gogn: { ...grunnur, skrar: [{ nafn: 'a.png', tegund: 'image/png', staerd: PNG.length }] } })).json();
  await kalla(env, `/v1/innsending/${id}/skra/0`, { method: 'PUT', body: PNG, hausar: { Authorization: 'Upphal ' + lykill, 'Content-Type': 'image/png', 'Content-Length': String(PNG.length) } });
  const m = await (await stjorn(env, `/v1/stjorn/innsendingar/${id}`, { method: 'PATCH', gogn: { lesid: true, svarad: true } })).json();
  assert.equal(m.innsending.lesid, true);
  assert.equal(m.innsending.svarad, true);
  assert.equal((await (await stjorn(env, '/v1/stjorn/innsendingar')).json()).olesnar, 0);
  assert.equal(env.SKRAR.geymt.size, 1);
  assert.equal((await stjorn(env, `/v1/stjorn/innsendingar/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal(env.SKRAR.geymt.size, 0);
  assert.equal((await (await stjorn(env, '/v1/stjorn/innsendingar')).json()).innsendingar.length, 0);
  assert.equal((await stjorn(env, `/v1/stjorn/innsendingar/${'a'.repeat(32)}`, { method: 'PATCH', gogn: { lesid: true } })).status, 404);
});

test('sími Stjórnborðsins hefur eigin lykil; hvorum má loka án hins', async () => {
  const SIMI = 'simi-lykill-til-profunar-0987654321';
  const sima = (env, slod, opt = {}) => kalla(env, slod, { origin: null, ...opt, hausar: { Authorization: 'Bearer ' + SIMI } });
  const env = { ...umhverfi(), SIMI_LYKILL: SIMI };
  const { id } = await (await kalla(env, '/v1/innsending', { method: 'POST', gogn: grunnur })).json();
  assert.equal((await (await sima(env, '/v1/stjorn/innsendingar')).json()).innsendingar[0].id, id);
  assert.equal((await (await sima(env, `/v1/stjorn/innsendingar/${id}`, { method: 'PATCH', gogn: { safnad: true } })).json()).innsending.safnad, true);
  assert.equal((await stjorn(env, '/v1/stjorn/innsendingar')).status, 200, 'lykill tölvunnar virkar áfram');
  assert.equal((await sima({ ...env, SIMI_LYKILL: undefined }, '/v1/stjorn/innsendingar')).status, 401, 'án SIMI_LYKILL er símalykillinn ógildur');
  assert.equal((await stjorn({ ...env, STJORN_LYKILL: undefined }, '/v1/stjorn/innsendingar')).status, 401, 'án STJORN_LYKILL er tölvulykillinn ógildur');
  assert.equal((await sima({ ...env, SIMI_LYKILL: 'stutt' }, '/v1/stjorn/innsendingar')).status, 401, 'of stuttur lykill gildir ekki');
  assert.equal((await kalla({ ...env, STJORN_LYKILL: undefined, SIMI_LYKILL: undefined }, '/v1/stjorn/innsendingar', { origin: null, hausar: { Authorization: 'Bearer ' + SIMI } })).status, 503);
});
