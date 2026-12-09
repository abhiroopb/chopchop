-- Chop Chop's store: one Cloudflare D1 (SQLite) database, bound to the Worker as DB.
-- Apply with: python3 scripts/chopchop.py d1-setup   (or: npx wrangler d1 execute DB --remote --file schema.sql)
-- Every statement is idempotent, so applying it again is safe.
-- Times: text columns are ISO 8601 UTC; "expires" columns are Unix milliseconds. Expired rows are never read as valid,
-- and the Worker sweeps them at most once a day.

-- Paired devices, keyed by the SHA-256 of the device token (the token itself is never stored).
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  paired TEXT NOT NULL,
  seen TEXT,
  operator INTEGER NOT NULL DEFAULT 0,
  expires INTEGER NOT NULL
);

-- One-time pairing codes, keyed by the SHA-256 of the code.
CREATE TABLE IF NOT EXISTS pair_codes (
  id TEXT PRIMARY KEY,
  uses INTEGER NOT NULL,
  expires INTEGER NOT NULL
);

-- Windowed counters: failed pairings per address, imports per hour.
CREATE TABLE IF NOT EXISTS counters (
  k TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  expires INTEGER NOT NULL
);

-- Short-lived flags: a drawing run in progress per recipe, a picture that failed lately.
CREATE TABLE IF NOT EXISTS flags (
  k TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
);

-- The AI cost log. Spend checks are one SUM over the month, served from the covering index.
CREATE TABLE IF NOT EXISTS costs (
  id TEXT PRIMARY KEY,
  month TEXT NOT NULL,
  at TEXT NOT NULL,
  usd REAL NOT NULL,
  recipe TEXT,
  purpose TEXT,
  meta TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS costs_month ON costs (month, usd);
CREATE INDEX IF NOT EXISTS costs_recipe ON costs (recipe);

-- The library: each recipe's JSON, plus the few columns the library list shows.
CREATE TABLE IF NOT EXISTS recipes (
  id TEXT PRIMARY KEY,
  title TEXT,
  site TEXT,
  created_at TEXT,
  updated_at TEXT,
  steps INTEGER,
  flags INTEGER,
  body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS recipes_updated ON recipes (updated_at);

-- The source as read at import, so the quality judge can compare without fetching again.
CREATE TABLE IF NOT EXISTS sources (id TEXT PRIMARY KEY, body TEXT NOT NULL);

-- Operator comparison runs: the Sonnet rewrite kept beside the stored one.
CREATE TABLE IF NOT EXISTS alts (id TEXT PRIMARY KEY, body TEXT NOT NULL);

-- Saved recipes, shared by every paired device.
CREATE TABLE IF NOT EXISTS saved (id TEXT PRIMARY KEY, at TEXT NOT NULL);

-- The shared picture library: one sanitized SVG per key (gear/pot, mise/onion--diced, dish/beef-stew).
CREATE TABLE IF NOT EXISTS art (
  key TEXT PRIMARY KEY,
  svg TEXT NOT NULL,
  at TEXT,
  model TEXT,
  label TEXT
);

-- Recipe photos under random tokens, base64 text (at most 1.4 MB of image, so a row stays under D1's 2 MB).
CREATE TABLE IF NOT EXISTS photos (
  token TEXT PRIMARY KEY,
  recipe TEXT,
  type TEXT NOT NULL,
  at TEXT,
  data TEXT NOT NULL
);
