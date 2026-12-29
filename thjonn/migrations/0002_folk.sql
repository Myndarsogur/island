-- Fólkið á eyjunum: höfundar sem taka virkan þátt í Island Comics, kynntir á síðu eyjunnar sinnar.
-- Gagnagrunnur Island Comics, aðskilinn frá Veggnum á myndarsogur.is (Myndarsögur eru íslenskur vettvangur,
-- Island Comics alþjóðlegur). Myndirnar eru í R2 undir eyjar/<höfundur>/; aðeins sú forskeyting er sýnd opinberlega.
CREATE TABLE IF NOT EXISTS hofundar (
  id TEXT PRIMARY KEY,                  -- slóðarnafn, t.d. joana-ramos
  nafn TEXT NOT NULL,
  eyja TEXT NOT NULL,                   -- auðkenni eyjunnar í data/islands.json, t.d. azores
  stadur TEXT NOT NULL DEFAULT '',      -- staðurinn á eyjunni, eins og hann heitir þar (São Miguel, Mindelo)
  hlutverk TEXT NOT NULL DEFAULT '[]',  -- JSON-listi: illustration, script, writing, comics, editing
  tenglar TEXT NOT NULL DEFAULT '[]',   -- JSON: [{"heiti": "Instagram", "slod": "https://…"}]
  frummal TEXT NOT NULL,                -- málið sem höfundurinn skrifaði kynninguna á
  mynd TEXT,                            -- R2-lykill myndarinnar sem er andlit spjaldsins (verk eða andlitsmynd)
  mynd_breidd INTEGER,
  mynd_haed INTEGER,
  mynd_lysing TEXT NOT NULL DEFAULT '{}', -- JSON {mál: alt-texti}
  innsending TEXT,                      -- innsendingin sem kynningin kom úr, ef einhver
  birt INTEGER NOT NULL DEFAULT 0,
  rod INTEGER NOT NULL DEFAULT 0,
  buid TEXT NOT NULL,
  breytt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS hofundar_eyja ON hofundar (eyja, rod);

-- Kynningin: orð höfundarins sjálfs (frumtexti = 1) og þýðingar á mál síðunnar. Lesandinn sér sitt mál og getur
-- alltaf lesið frumtextann.
CREATE TABLE IF NOT EXISTS kynningar (
  hofundur TEXT NOT NULL REFERENCES hofundar (id) ON DELETE CASCADE,
  mal TEXT NOT NULL,
  texti TEXT NOT NULL,
  frumtexti INTEGER NOT NULL DEFAULT 0,
  thyddi TEXT NOT NULL DEFAULT '',      -- hver þýddi: hofundur, eigandi, claude
  PRIMARY KEY (hofundur, mal)
);

-- Verkin: heitið eins og verkið heitir (ekki þýtt), lýsing á hverju máli, mynd og/eða hlekkur.
CREATE TABLE IF NOT EXISTS verk (
  id TEXT PRIMARY KEY,
  hofundur TEXT NOT NULL REFERENCES hofundar (id) ON DELETE CASCADE,
  titill TEXT NOT NULL DEFAULT '',
  lysing TEXT NOT NULL DEFAULT '{}',    -- JSON {mál: texti}
  mynd TEXT,
  mynd_breidd INTEGER,
  mynd_haed INTEGER,
  mynd_lysing TEXT NOT NULL DEFAULT '{}',
  slod TEXT NOT NULL DEFAULT '',
  rod INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS verk_hofundur ON verk (hofundur, rod);
