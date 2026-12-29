// Island Comics · móttakan. Fólk á eyjunum sendir inn af islandcomics.org: nafn, netfang, eyju, hvað það langar
// að gera, og verk sem skrár, hlekk eða hvort tveggja. Gögnin fara í D1, skrárnar streyma beint í R2.
// Stjórnborðið (lib/islandcomics.mjs, flipinn Island Comics) les með STJORN_LYKILL. Stjórnborðsappið í símanum
// (appþjónninn á post.líf.is) hefur eigin lykil, SIMI_LYKILL, með sömu aðgerðum; hvorum má loka án hins.
//
//  POST   /v1/innsending                  {nafn, netfang, eyja, hvad, hlekkur, tungumal, skrar:[{nafn,tegund,staerd}]}
//                                         → {id, lykill?}  (lykill aðeins ef skrár fylgja)
//  PUT    /v1/innsending/<id>/skra/<n>    Authorization: Upphal <lykill>; meginmálið er skráin sjálf
//  POST   /v1/innsending/<id>/lok         Authorization: Upphal <lykill> → {ok, vantar}
//  GET    /v1/stjorn/innsendingar          Authorization: Bearer <STJORN_LYKILL eða SIMI_LYKILL> → {innsendingar, olesnar}
//  PATCH  /v1/stjorn/innsendingar/<id>     {lesid, svarad, safnad}
//  DELETE /v1/stjorn/innsendingar/<id>     eyðir færslunni og skránum
//  GET    /v1/stjorn/skra/<id>/<n>         skráin, með upprunalegu nafni
//  GET    /v1/folk                         fólkið á eyjunum (birt): kynning á hverju máli, verk og myndir. Opið öllum.
//  GET    /v1/mynd/eyjar/<höfundur>/<skrá> mynd af eyjusíðu úr R2. Aðeins eyjar/ er opið, aldrei innsendar skrár.
//  GET    /heilsa
//
// Villur eru stutt kóðaheiti (villa) svo síðan geti sagt þær á tungumáli lesandans.

import { MEST_SKRA, MEST_ALLS, MEST_SKRAR, KLST_HAMARK } from './hamork.js';

const LYKILL_GILDIR = 6 * 3600_000;
const TUNGUMAL = ['en', 'is', 'da', 'pt', 'es', 'fo', 'ga', 'kl', 'fr']; // fr: verkefnasíðan /fr/1627/
const UPPRUNAR = ['https://islandcomics.org', 'https://www.islandcomics.org'];
const TEGUNDIR = {
  'image/jpeg': b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': b => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  'image/gif': b => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38,
  'image/webp': b => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP',
  'image/tiff': b => (b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a && b[3] === 0) || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0 && b[3] === 0x2a),
  'image/heic': b => ascii(b, 4, 8) === 'ftyp',
  'application/pdf': b => ascii(b, 0, 5) === '%PDF-',
};
const ID = /^[0-9a-f]{32}$/;
const enc = new TextEncoder();
const ascii = (b, a, z) => String.fromCharCode(...b.slice(a, z));
const hex = buf => [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha256 = async t => hex(await crypto.subtle.digest('SHA-256', enc.encode(t)));
const nytt = (n = 16) => hex(crypto.getRandomValues(new Uint8Array(n)));

class Villa extends Error { constructor(status, kodi, reitur) { super(kodi); this.status = status; this.reitur = reitur; } }

function uppruni(req, env) {
  const o = req.headers.get('Origin');
  if (!o) return null;
  if (UPPRUNAR.includes(o)) return o;
  if (env.LEYFA_STADBUNDID === '1' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) return o;
  return false;
}
const corsHausar = o => o ? {
  'Access-Control-Allow-Origin': o,
  'Access-Control-Allow-Methods': 'POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
} : {};
const json = (gogn, status = 200, hausar = {}) => new Response(JSON.stringify(gogn), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...hausar } });

async function jafnt(a, b) {
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let mun = 0;
  for (let i = 0; i < u.length; i++) mun |= u[i] ^ v[i];
  return mun === 0;
}

// --- Innsendingin --------------------------------------------------------------------------------------------

const texti = (v, mest) => (typeof v === 'string' ? v : '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, mest);
const einlina = (v, mest) => texti(v, mest).replace(/\s+/g, ' ');
// Skráarnafnið er aðeins sýnt og notað við niðurhal: engar möppur, engir stýristafir.
export const skraarnafn = v => einlina(v, 160).replace(/[\\/]/g, '-').replace(/^\.+/, '') || 'skra';

export function hlekkurinn(v) {
  let s = einlina(v, 600);
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { throw new Villa(400, 'ogilt', 'hlekkur'); }
  if (!['http:', 'https:'].includes(u.protocol) || !u.hostname.includes('.')) throw new Villa(400, 'ogilt', 'hlekkur');
  return u.href;
}

export function lesaInnsendingu(g) {
  if (!g || typeof g !== 'object') throw new Villa(400, 'ogilt');
  const nafn = einlina(g.nafn, 120), netfang = einlina(g.netfang, 200), eyja = einlina(g.eyja, 120), hvad = texti(g.hvad, 5000);
  if (!nafn) throw new Villa(400, 'ogilt', 'nafn');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(netfang)) throw new Villa(400, 'ogilt', 'netfang');
  if (!hvad) throw new Villa(400, 'ogilt', 'hvad');
  const hlekkur = hlekkurinn(g.hlekkur);
  const tungumal = TUNGUMAL.includes(g.tungumal) ? g.tungumal : 'en';
  const listi = Array.isArray(g.skrar) ? g.skrar : [];
  if (listi.length > MEST_SKRAR) throw new Villa(413, 'of-margar-skrar');
  const skrar = listi.map((s, n) => {
    const tegund = String(s?.tegund || '').toLowerCase(), staerd = Number(s?.staerd);
    if (!TEGUNDIR[tegund]) throw new Villa(415, 'tegund');
    if (!Number.isSafeInteger(staerd) || staerd < 1) throw new Villa(400, 'ogilt');
    if (staerd > MEST_SKRA) throw new Villa(413, 'of-stor');
    return { n, nafn: skraarnafn(s?.nafn), tegund, staerd };
  });
  if (skrar.reduce((a, s) => a + s.staerd, 0) > MEST_ALLS) throw new Villa(413, 'of-stor');
  return { nafn, netfang, eyja, hvad, hlekkur, tungumal, skrar };
}

async function senda(req, env) {
  let g;
  try { g = await req.json(); } catch { throw new Villa(400, 'ogilt'); }
  // Gildra: reiturinn „vefsida“ er falinn fólki. Vél sem fyllir hann fær kvittun en ekkert er geymt.
  if (typeof g?.vefsida === 'string' && g.vefsida.trim()) return { id: nytt() };
  const inn = lesaInnsendingu(g);
  const ip = req.headers.get('CF-Connecting-IP') || '';
  const nu = new Date(), dagur = nu.toISOString().slice(0, 10);
  const upp = ip ? await sha256(`islandcomics:${dagur}:${ip}`) : '';
  if (upp) {
    const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM innsendingar WHERE uppruni = ? AND timi > ?')
      .bind(upp, new Date(nu.getTime() - 3600_000).toISOString()).first();
    if ((r?.n || 0) >= KLST_HAMARK) throw new Villa(429, 'of-oft');
  }
  const id = nytt(), lykill = inn.skrar.length ? nytt(24) : null;
  const skipanir = [
    env.DB.prepare('INSERT INTO innsendingar (id, timi, nafn, netfang, eyja, hvad, hlekkur, tungumal, stada, lykill, lykill_gildir, uppruni) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, nu.toISOString(), inn.nafn, inn.netfang, inn.eyja, inn.hvad, inn.hlekkur, inn.tungumal, lykill ? 'a-leidinni' : 'komin', lykill ? await sha256(lykill) : null, lykill ? nu.getTime() + LYKILL_GILDIR : null, upp),
    ...inn.skrar.map(s => env.DB.prepare('INSERT INTO skrar (innsending, n, nafn, tegund, staerd) VALUES (?, ?, ?, ?, ?)').bind(id, s.n, s.nafn, s.tegund, s.staerd)),
  ];
  await env.DB.batch(skipanir);
  return lykill ? { id, lykill } : { id };
}

async function upphal(req, env, id) {
  const lykill = (req.headers.get('Authorization') || '').match(/^Upphal ([0-9a-f]{48})$/)?.[1];
  if (!lykill) throw new Villa(401, 'lykill');
  const r = await env.DB.prepare('SELECT lykill, lykill_gildir FROM innsendingar WHERE id = ?').bind(id).first();
  if (!r?.lykill || !(r.lykill_gildir > Date.now()) || !(await jafnt(await sha256(lykill), r.lykill))) throw new Villa(401, 'lykill');
}

async function skra(req, env, id, n) {
  await upphal(req, env, id);
  const s = await env.DB.prepare('SELECT * FROM skrar WHERE innsending = ? AND n = ?').bind(id, n).first();
  if (!s) throw new Villa(404, 'fannst-ekki');
  if (s.komin) return { ok: true };
  const lengd = Number(req.headers.get('Content-Length'));
  const tegund = (req.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (lengd !== s.staerd || tegund !== s.tegund || !req.body) throw new Villa(400, 'ogilt');
  const lykill = `${id}/${n}`;
  const hlutur = await env.SKRAR.put(lykill, req.body, { httpMetadata: { contentType: s.tegund }, customMetadata: { nafn: s.nafn } });
  if (!hlutur || hlutur.size !== s.staerd) { await env.SKRAR.delete(lykill); throw new Villa(400, 'ogilt'); }
  // Aðeins fyrstu bætin eru lesin, til að staðfesta að skráin sé það sem hún segist vera.
  const byrjun = await env.SKRAR.get(lykill, { range: { offset: 0, length: 16 } });
  const b = new Uint8Array(byrjun ? await byrjun.arrayBuffer() : []);
  if (!TEGUNDIR[s.tegund](b)) { await env.SKRAR.delete(lykill); throw new Villa(415, 'tegund'); }
  await env.DB.prepare('UPDATE skrar SET komin = 1 WHERE innsending = ? AND n = ?').bind(id, n).run();
  return { ok: true };
}

async function lok(req, env, id) {
  await upphal(req, env, id);
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM skrar WHERE innsending = ? AND komin = 0').bind(id).first();
  const vantar = r?.n || 0;
  if (!vantar) await env.DB.prepare("UPDATE innsendingar SET stada = 'komin', lykill = NULL, lykill_gildir = NULL WHERE id = ?").bind(id).run();
  return { ok: !vantar, vantar };
}

// --- Stjórnborðið --------------------------------------------------------------------------------------------

async function stjorn(req, env) {
  const lyklar = [env.STJORN_LYKILL, env.SIMI_LYKILL].filter(l => typeof l === 'string' && l.length >= 16);
  if (!lyklar.length) throw new Villa(503, 'ekki-uppsett');
  const k = (req.headers.get('Authorization') || '').match(/^Bearer (\S+)$/)?.[1] || '';
  let rett = false;
  for (const l of lyklar) if (k && await jafnt(k, l)) rett = true;
  if (!rett) throw new Villa(401, 'lykill');
}

const birta = (r, skrar) => ({
  id: r.id, timi: r.timi, nafn: r.nafn, netfang: r.netfang, eyja: r.eyja, hvad: r.hvad, hlekkur: r.hlekkur,
  tungumal: r.tungumal, stada: r.stada, lesid: !!r.lesid, svarad: !!r.svarad, safnad: !!r.safnad,
  skrar: skrar.filter(s => s.innsending === r.id).map(({ n, nafn, tegund, staerd, komin }) => ({ n, nafn, tegund, staerd, komin: !!komin })),
});

async function listi(env, url) {
  const takmark = Math.min(500, Math.max(1, Number(url.searchParams.get('takmark')) || 200));
  const { results: rows } = await env.DB.prepare('SELECT * FROM innsendingar ORDER BY timi DESC LIMIT ?').bind(takmark).all();
  const ids = rows.map(r => r.id);
  const skrar = ids.length ? (await env.DB.prepare(`SELECT * FROM skrar WHERE innsending IN (${ids.map(() => '?').join(',')}) ORDER BY n`).bind(...ids).all()).results : [];
  const o = await env.DB.prepare('SELECT COUNT(*) AS n FROM innsendingar WHERE lesid = 0').first();
  return { innsendingar: rows.map(r => birta(r, skrar)), olesnar: o?.n || 0 };
}

async function merkja(req, env, id) {
  let g;
  try { g = await req.json(); } catch { throw new Villa(400, 'ogilt'); }
  const reitir = ['lesid', 'svarad', 'safnad'].filter(k => k in (g || {}));
  if (!reitir.length) throw new Villa(400, 'ogilt');
  const r = await env.DB.prepare(`UPDATE innsendingar SET ${reitir.map(k => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...reitir.map(k => (g[k] ? 1 : 0)), id).run();
  if (!r.meta?.changes) throw new Villa(404, 'fannst-ekki');
  const rad = await env.DB.prepare('SELECT * FROM innsendingar WHERE id = ?').bind(id).first();
  const { results } = await env.DB.prepare('SELECT * FROM skrar WHERE innsending = ? ORDER BY n').bind(id).all();
  return { innsending: birta(rad, results) };
}

async function eyda(env, id) {
  const { results } = await env.DB.prepare('SELECT n FROM skrar WHERE innsending = ?').bind(id).all();
  if (results.length) await env.SKRAR.delete(results.map(s => `${id}/${s.n}`));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM skrar WHERE innsending = ?').bind(id),
    env.DB.prepare('DELETE FROM innsendingar WHERE id = ?').bind(id),
  ]);
  return { ok: true };
}

async function saekja(env, id, n) {
  const s = await env.DB.prepare('SELECT * FROM skrar WHERE innsending = ? AND n = ? AND komin = 1').bind(id, n).first();
  const hlutur = s && await env.SKRAR.get(`${id}/${n}`);
  if (!hlutur) throw new Villa(404, 'fannst-ekki');
  const nafn = encodeURIComponent(s.nafn).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return new Response(hlutur.body, { headers: {
    'Content-Type': s.tegund, 'Content-Length': String(hlutur.size), 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="skra-${n}"; filename*=UTF-8''${nafn}`, 'X-Content-Type-Options': 'nosniff',
  } });
}

// --- Fólkið á eyjunum (opinbert) --------------------------------------------------------------------------------
// Höfundarnir sem taka virkan þátt, kynntir á síðu eyjunnar sinnar. Kynningin er á frummáli höfundarins og þýdd;
// síðan velur mál lesandans. Þetta eru birt gögn, svo hver sem er má lesa þau.

const MYND = /^eyjar\/[a-z0-9-]+\/[a-z0-9-]+\.(jpg|png|webp)$/;
const MYNDATEGUND = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const OPID = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS', 'Access-Control-Max-Age': '86400' };
const lesaJson = (v, annars) => { try { return JSON.parse(v) ?? annars; } catch { return annars; } };
const myndin = (lykill, breidd, haed, lysing) => lykill
  ? { slod: `/v1/mynd/${lykill}`, breidd: breidd || null, haed: haed || null, lysing: lesaJson(lysing, {}) }
  : null;

export async function folk(env) {
  const [h, k, v] = await Promise.all([
    env.DB.prepare('SELECT * FROM hofundar WHERE birt = 1 ORDER BY eyja, rod, nafn').all(),
    env.DB.prepare('SELECT k.* FROM kynningar k JOIN hofundar h ON h.id = k.hofundur WHERE h.birt = 1').all(),
    env.DB.prepare('SELECT v.* FROM verk v JOIN hofundar h ON h.id = v.hofundur WHERE h.birt = 1 ORDER BY v.rod').all(),
  ]);
  return {
    folk: h.results.map(r => ({
      id: r.id, nafn: r.nafn, eyja: r.eyja, stadur: r.stadur,
      hlutverk: lesaJson(r.hlutverk, []), tenglar: lesaJson(r.tenglar, []), frummal: r.frummal,
      mynd: myndin(r.mynd, r.mynd_breidd, r.mynd_haed, r.mynd_lysing),
      kynning: Object.fromEntries(k.results.filter(x => x.hofundur === r.id).map(x => [x.mal, x.texti])),
      verk: v.results.filter(x => x.hofundur === r.id).map(x => ({
        titill: x.titill, lysing: lesaJson(x.lysing, {}), slod: x.slod,
        mynd: myndin(x.mynd, x.mynd_breidd, x.mynd_haed, x.mynd_lysing),
      })),
    })),
  };
}

async function mynd(env, lykill) {
  if (!MYND.test(lykill)) throw new Villa(404, 'fannst-ekki');
  const hlutur = await env.SKRAR.get(lykill);
  if (!hlutur) throw new Villa(404, 'fannst-ekki');
  return new Response(hlutur.body, { headers: {
    'Content-Type': MYNDATEGUND[lykill.split('.').pop()], 'Content-Length': String(hlutur.size),
    'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', ...OPID,
  } });
}

// --- Leiðirnar -----------------------------------------------------------------------------------------------

export default {
  async fetch(req, env) {
    const url = new URL(req.url), slod = url.pathname, o = uppruni(req, env);
    const opinbert = slod.startsWith('/v1/innsending');
    const hausar = opinbert ? corsHausar(o) : {};
    try {
      if (slod === '/v1/folk' || slod.startsWith('/v1/mynd/')) {
        if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: OPID });
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new Villa(405, 'adferd');
        if (slod === '/v1/folk') return json(await folk(env), 200, { ...OPID, 'Cache-Control': 'public, max-age=300' });
        return await mynd(env, slod.slice('/v1/mynd/'.length));
      }
      if (opinbert) {
        if (o === false) throw new Villa(403, 'uppruni');
        if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: hausar });
        if (slod === '/v1/innsending' && req.method === 'POST') return json(await senda(req, env), 200, hausar);
        let m = slod.match(/^\/v1\/innsending\/([0-9a-f]{32})\/skra\/([0-7])$/);
        if (m && req.method === 'PUT') return json(await skra(req, env, m[1], Number(m[2])), 200, hausar);
        m = slod.match(/^\/v1\/innsending\/([0-9a-f]{32})\/lok$/);
        if (m && req.method === 'POST') return json(await lok(req, env, m[1]), 200, hausar);
        throw new Villa(404, 'fannst-ekki');
      }
      if (slod === '/heilsa') return json({ ok: true });
      if (slod.startsWith('/v1/stjorn/')) {
        await stjorn(req, env);
        if (slod === '/v1/stjorn/innsendingar' && req.method === 'GET') return json(await listi(env, url));
        let m = slod.match(/^\/v1\/stjorn\/innsendingar\/([0-9a-f]{32})$/);
        if (m && req.method === 'PATCH') return json(await merkja(req, env, m[1]));
        if (m && req.method === 'DELETE') return json(await eyda(env, m[1]));
        m = slod.match(/^\/v1\/stjorn\/skra\/([0-9a-f]{32})\/([0-7])$/);
        if (m && req.method === 'GET') return saekja(env, m[1], Number(m[2]));
      }
      throw new Villa(404, 'fannst-ekki');
    } catch (e) {
      if (!(e instanceof Villa)) { console.error(e); return json({ villa: 'bilun' }, 500, hausar); }
      return json(e.reitur ? { villa: e.message, reitur: e.reitur } : { villa: e.message }, e.status, hausar);
    }
  },
};
