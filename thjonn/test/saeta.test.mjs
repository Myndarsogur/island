// Prófin á folk/saeta.mjs: athugunin, lykill myndanna og SQL-ið sem fer í D1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stadfesta, lykill, skipanir } from '../folk/saeta.mjs';

const hofundur = (meira = {}) => ({
  id: 'ana-silva', nafn: 'Ana Silva', eyja: 'azores', stadur: 'São Miguel', hlutverk: ['illustration'],
  tenglar: [{ heiti: 'Instagram', slod: 'https://www.instagram.com/x/' }], frummal: 'pt', birt: 1, rod: 1,
  mynd: { skra: 'myndir/ugla.jpg', lysing: { en: 'An owl', pt: 'Uma coruja' } },
  kynning: { pt: "Sou d'aqui.", en: 'I am from here.' },
  verk: [
    { id: 'ana-ugla', titill: '', mynd: { skra: 'myndir/ugla.jpg', lysing: '@mynd' }, lysing: '@mappa' },
    { id: 'ana-livro', titill: 'Um Livro', mynd: null, lysing: { en: 'A book' }, slod: 'https://example.org/' },
  ],
  ...meira,
});

test('athugunin hleypir góðri skrá í gegn og finnur villur', () => {
  assert.deepEqual(stadfesta({ folk: [hofundur()], mappa: { en: 'From the portfolio' } }, ['azores']), []);
  const villur = stadfesta({ folk: [hofundur({ id: 'Ana Silva', eyja: 'atlantis', hlutverk: ['dancing'], kynning: { en: 'Hi' } })] }, ['azores']);
  assert.ok(villur.some((v) => v.includes('slóðarnafn')));
  assert.ok(villur.some((v) => v.includes('óþekkt eyja')));
  assert.ok(villur.some((v) => v.includes('óþekkt hlutverk')));
  assert.ok(villur.some((v) => v.includes('frummálinu')));
  assert.ok(villur.some((v) => v.includes('"mappa"')), 'vantar mappa þegar @mappa er notað');
  assert.ok(stadfesta({ folk: [hofundur(), hofundur()], mappa: { en: 'x' } }, ['azores']).some((v) => v.includes('tvisvar')));
});

test('lykill myndar: slóðarnafn, hash innihaldsins og leyfð ending', () => {
  const k = lykill('ana-silva', 'myndir/Ugla Grande.JPEG', Buffer.from('mynd'));
  assert.match(k, /^eyjar\/ana-silva\/ugla-grande-[0-9a-f]{8}\.jpg$/);
  assert.notEqual(k, lykill('ana-silva', 'myndir/Ugla Grande.JPEG', Buffer.from('önnur mynd')));
  assert.throws(() => lykill('ana-silva', 'skjal.pdf', Buffer.from('x')));
});

test('SQL-ið: frumtextinn merktur, þýðingar merktar Claude, úrfellingar varðar', () => {
  const myndir = new Map([['myndir/ugla.jpg', { lykill: 'eyjar/ana-silva/ugla-12345678.jpg', breidd: 1600, haed: 1131 }]]);
  const sql = skipanir({ folk: [hofundur()], mappa: { en: 'From the portfolio' } }, myndir, '2026-12-29T00:00:00.000Z');
  assert.match(sql, /DELETE FROM kynningar WHERE hofundur = 'ana-silva';/);
  assert.match(sql, /VALUES \('ana-silva', 'pt', 'Sou d''aqui\.', 1, 'hofundur'\);/);
  assert.match(sql, /VALUES \('ana-silva', 'en', 'I am from here\.', 0, 'claude'\);/);
  assert.match(sql, /'eyjar\/ana-silva\/ugla-12345678\.jpg', 1600, 1131, '\{"en":"An owl","pt":"Uma coruja"\}'/);
  // @mynd tekur lýsingu andlitsmyndarinnar, @mappa tekur "mappa" skrárinnar.
  assert.match(sql, /'ana-ugla', 'ana-silva', '', '\{"en":"From the portfolio"\}', 'eyjar\/ana-silva\/ugla-12345678\.jpg', 1600, 1131, '\{"en":"An owl","pt":"Uma coruja"\}', '', 1\);/);
  assert.match(sql, /'ana-livro', 'ana-silva', 'Um Livro', '\{"en":"A book"\}', NULL, NULL, NULL, '\{\}', 'https:\/\/example\.org\/', 2\);/);
  assert.match(sql, /ON CONFLICT \(id\) DO UPDATE SET nafn = excluded\.nafn/);
  assert.doesNotMatch(sql, /buid = excluded/, 'buid helst við uppfærslu');
});
