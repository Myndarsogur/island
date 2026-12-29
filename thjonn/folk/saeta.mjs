#!/usr/bin/env node
// Setur fólkið á eyjarnar: les folk.json og skrifar höfundana, kynningarnar og verkin í D1 og myndirnar í R2.
//
//   node folk/saeta.mjs <folk.json> --local      í gagnagrunn og geymslu `wrangler dev`
//   node folk/saeta.mjs <folk.json> --remote     á islandcomics.org (aðeins með leyfi eigandans)
//   node folk/saeta.mjs <folk.json> --sql        prentar aðeins SQL-ið, sendir ekkert
//
// folk.json er geymd utan geymslunnar (geymslan er opinber); slóðir mynda í henni eru miðaðar við möppu hennar.
// Hver höfundur í skránni er skrifaður í heild: kynningum og verkum hans er eytt og þau sett inn aftur, svo skráin
// er alltaf frumritið. Höfundur sem er ekki í skránni er látinn í friði.
// Myndirnar fá lykilinn eyjar/<höfundur>/<nafn>-<hash8>.<ending>: nýtt efni fær nýja slóð, svo þær mega geymast í ár.
// Í texta: "@mynd" sem lýsing myndar verks = lýsing andlitsmyndar höfundarins; "@mappa" sem lýsing verks = "mappa" skrárinnar.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const THJONN = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HLUTVERK = new Set(['illustration', 'script', 'writing', 'comics', 'editing']);
const ENDINGAR = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const SLUGG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// --- athugun ---------------------------------------------------------------------------------------------------

export function stadfesta(skra, eyjur) {
  const villur = [];
  const ids = new Set();
  const verkIds = new Set();
  const textar = (v, hvar) => {
    if (typeof v === 'string' && v.startsWith('@')) return;
    if (!v || typeof v !== 'object' || !Object.keys(v).length) villur.push(`${hvar}: vantar texta`);
    else if (!v.en) villur.push(`${hvar}: vantar ensku`);
  };
  const mappa = (skra.folk || []).some((h) => (h.verk || []).some((v) => v.lysing === '@mappa'));
  if (mappa && !skra.mappa?.en) villur.push('"@mappa" er notað en skráin hefur ekkert "mappa" á ensku');
  for (const h of skra.folk || []) {
    const hvar = h.id || h.nafn || '?';
    if (!SLUGG.test(h.id || '')) villur.push(`${hvar}: id á að vera slóðarnafn`);
    if (ids.has(h.id)) villur.push(`${hvar}: tvisvar í skránni`);
    ids.add(h.id);
    if (!h.nafn) villur.push(`${hvar}: vantar nafn`);
    if (!eyjur.includes(h.eyja)) villur.push(`${hvar}: óþekkt eyja ${h.eyja}`);
    for (const x of h.hlutverk || []) if (!HLUTVERK.has(x)) villur.push(`${hvar}: óþekkt hlutverk ${x}`);
    for (const t of h.tenglar || []) if (!/^https:\/\//.test(t.slod || '') || !t.heiti) villur.push(`${hvar}: tengill þarf heiti og https-slóð`);
    if (!h.kynning?.[h.frummal]) villur.push(`${hvar}: vantar kynninguna á frummálinu (${h.frummal})`);
    if (!h.kynning?.en) villur.push(`${hvar}: vantar kynninguna á ensku`);
    if (h.mynd) textar(h.mynd.lysing, `${hvar}: lýsing myndar`);
    for (const v of h.verk || []) {
      if (!SLUGG.test(v.id || '') || verkIds.has(v.id)) villur.push(`${hvar}: verk þarf einstakt id (${v.id})`);
      verkIds.add(v.id);
      if (!v.titill && !v.lysing) villur.push(`${hvar}/${v.id}: verk þarf heiti eða lýsingu`);
      if (v.lysing) textar(v.lysing, `${hvar}/${v.id}`);
      if (v.mynd) textar(v.mynd.lysing, `${hvar}/${v.id}: lýsing myndar`);
      if (v.slod && !/^https:\/\//.test(v.slod)) villur.push(`${hvar}/${v.id}: slóð verks á að vera https`);
    }
  }
  return villur;
}

// --- myndirnar -------------------------------------------------------------------------------------------------

// Lykillinn í R2: nafn skrárinnar sem slóðarnafn og fyrstu 8 stafir SHA-256 af innihaldinu.
export function lykill(hofundur, skraarnafn, gogn) {
  const ending = skraarnafn.split('.').pop().toLowerCase();
  if (!ENDINGAR[ending]) throw new Error(`${skraarnafn}: aðeins jpg, png og webp`);
  const nafn = basename(skraarnafn, `.${skraarnafn.split('.').pop()}`).toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const hash = createHash('sha256').update(gogn).digest('hex').slice(0, 8);
  return `eyjar/${hofundur}/${nafn}-${hash}.${ending === 'jpeg' ? 'jpg' : ending}`;
}

const staerd = (skra) => {
  const ut = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', skra], { encoding: 'utf8' });
  const tala = (k) => Number((ut.match(new RegExp(`${k}: (\\d+)`)) || [])[1]) || null;
  return [tala('pixelWidth'), tala('pixelHeight')];
};

// --- SQL -------------------------------------------------------------------------------------------------------

const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const j = (v) => q(JSON.stringify(v ?? {}));

// myndir: Map frá slóð skrár (eins og hún stendur í folk.json) í { lykill, breidd, haed }.
export function skipanir(skra, myndir, nu = new Date().toISOString()) {
  const ut = [];
  for (const h of skra.folk) {
    const andlit = h.mynd ? myndir.get(h.mynd.skra) : null;
    const lysingAndlits = h.mynd?.lysing ?? {};
    const lysingMyndar = (m) => (m.lysing === '@mynd' ? lysingAndlits : m.lysing);
    const lysingVerks = (v) => (v.lysing === '@mappa' ? skra.mappa : v.lysing);
    ut.push(`DELETE FROM kynningar WHERE hofundur = ${q(h.id)};`, `DELETE FROM verk WHERE hofundur = ${q(h.id)};`);
    ut.push(
      'INSERT INTO hofundar (id, nafn, eyja, stadur, hlutverk, tenglar, frummal, mynd, mynd_breidd, mynd_haed, mynd_lysing, innsending, birt, rod, buid, breytt) VALUES ('
      + [q(h.id), q(h.nafn), q(h.eyja), q(h.stadur || ''), j(h.hlutverk || []), j(h.tenglar || []), q(h.frummal),
        q(andlit?.lykill), q(andlit?.breidd), q(andlit?.haed), j(lysingAndlits), q(h.innsending), q(h.birt ? 1 : 0), q(h.rod || 0), q(nu), q(nu)].join(', ')
      + ') ON CONFLICT (id) DO UPDATE SET nafn = excluded.nafn, eyja = excluded.eyja, stadur = excluded.stadur, hlutverk = excluded.hlutverk, '
      + 'tenglar = excluded.tenglar, frummal = excluded.frummal, mynd = excluded.mynd, mynd_breidd = excluded.mynd_breidd, mynd_haed = excluded.mynd_haed, '
      + 'mynd_lysing = excluded.mynd_lysing, innsending = excluded.innsending, birt = excluded.birt, rod = excluded.rod, breytt = excluded.breytt;'
    );
    for (const [mal, texti] of Object.entries(h.kynning)) {
      const frum = mal === h.frummal;
      ut.push(`INSERT INTO kynningar (hofundur, mal, texti, frumtexti, thyddi) VALUES (${q(h.id)}, ${q(mal)}, ${q(texti)}, ${frum ? 1 : 0}, ${q(frum ? 'hofundur' : 'claude')});`);
    }
    (h.verk || []).forEach((v, i) => {
      const m = v.mynd ? myndir.get(v.mynd.skra) : null;
      ut.push(
        'INSERT INTO verk (id, hofundur, titill, lysing, mynd, mynd_breidd, mynd_haed, mynd_lysing, slod, rod) VALUES ('
        + [q(v.id), q(h.id), q(v.titill || ''), j(lysingVerks(v)), q(m?.lykill), q(m?.breidd), q(m?.haed), j(v.mynd ? lysingMyndar(v.mynd) : {}), q(v.slod || ''), q(i + 1)].join(', ')
        + ');'
      );
    });
  }
  return ut.join('\n') + '\n';
}

// --- keyrslan --------------------------------------------------------------------------------------------------

const wrangler = (args) => execFileSync('npx', ['-y', 'wrangler@4', ...args], { cwd: THJONN, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });

function main() {
  const [slod, hvert] = process.argv.slice(2);
  if (!slod || !['--local', '--remote', '--sql'].includes(hvert)) {
    console.error('Notkun: node folk/saeta.mjs <folk.json> --local|--remote|--sql');
    process.exit(2);
  }
  const skra = JSON.parse(readFileSync(slod, 'utf8'));
  const eyjur = JSON.parse(readFileSync(join(THJONN, '..', 'data', 'islands.json'), 'utf8')).map((e) => e.id);
  const villur = stadfesta(skra, eyjur);
  if (villur.length) {
    console.error(villur.join('\n'));
    process.exit(1);
  }

  const mappa = dirname(resolve(slod));
  const myndir = new Map();
  for (const h of skra.folk) {
    for (const m of [h.mynd, ...(h.verk || []).map((v) => v.mynd)].filter(Boolean)) {
      if (myndir.has(m.skra)) continue;
      const skraarslod = resolve(mappa, m.skra);
      const gogn = readFileSync(skraarslod);
      const [breidd, haed] = staerd(skraarslod);
      myndir.set(m.skra, { lykill: lykill(h.id, m.skra, gogn), breidd, haed, skraarslod });
    }
  }
  const sql = skipanir(skra, myndir);
  if (hvert === '--sql') {
    process.stdout.write(sql);
    return;
  }

  for (const m of myndir.values()) {
    const ending = m.lykill.split('.').pop();
    wrangler(['r2', 'object', 'put', `islandcomics/${m.lykill}`, '--file', m.skraarslod, '--content-type', ENDINGAR[ending],
      '--cache-control', 'public, max-age=31536000, immutable', hvert]);
    console.log(`mynd: ${m.lykill}`);
  }
  const tmp = mkdtempSync(join(tmpdir(), 'folk-'));
  try {
    writeFileSync(join(tmp, 'folk.sql'), sql);
    wrangler(['d1', 'execute', 'islandcomics', hvert, '--file', join(tmp, 'folk.sql')]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`${skra.folk.length} höfundar (${skra.folk.filter((h) => h.birt).length} birtir) skrifaðir ${hvert === '--remote' ? 'á vefinn' : 'staðbundið'}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
