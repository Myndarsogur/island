-- Innsendingar af islandcomics.org. Skrárnar sjálfar eru í R2 undir <id>/<n>.
CREATE TABLE IF NOT EXISTS innsendingar (
  id TEXT PRIMARY KEY,
  timi TEXT NOT NULL,
  nafn TEXT NOT NULL,
  netfang TEXT NOT NULL,
  eyja TEXT NOT NULL DEFAULT '',
  hvad TEXT NOT NULL,
  hlekkur TEXT NOT NULL DEFAULT '',
  tungumal TEXT NOT NULL DEFAULT 'en',
  stada TEXT NOT NULL,              -- a-leidinni (skrár að berast) | komin
  lykill TEXT,                      -- SHA-256 upphalslykilsins; tæmt þegar sendingu lýkur
  lykill_gildir INTEGER,
  uppruni TEXT NOT NULL DEFAULT '', -- SHA-256 af IP og degi, aðeins til að hefta flóð
  lesid INTEGER NOT NULL DEFAULT 0,
  svarad INTEGER NOT NULL DEFAULT 0,
  safnad INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS innsendingar_timi ON innsendingar (timi DESC);
CREATE INDEX IF NOT EXISTS innsendingar_uppruni ON innsendingar (uppruni, timi);
CREATE TABLE IF NOT EXISTS skrar (
  innsending TEXT NOT NULL,
  n INTEGER NOT NULL,
  nafn TEXT NOT NULL,
  tegund TEXT NOT NULL,
  staerd INTEGER NOT NULL,
  komin INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (innsending, n)
);
