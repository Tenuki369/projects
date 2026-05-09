-- ═══════════════════════════════════════════════════════════════════════════
-- SEI TERMINAL — D1 SCHEMA
-- Run: wrangler d1 execute sei-terminal --file=./schema.sql
-- ═══════════════════════════════════════════════════════════════════════════

-- ── Claims registry ──
-- Every tracked claim with source, stated metric, and verification state
CREATE TABLE IF NOT EXISTS claims (
  id              TEXT PRIMARY KEY,
  category        TEXT NOT NULL,           -- PERF | ADOP | BIZ | REG
  claim_text      TEXT NOT NULL,
  source_name     TEXT NOT NULL,
  source_url      TEXT,
  source_tier     TEXT NOT NULL,           -- primary | measured | market | press | social | modeled
  claim_date      TEXT NOT NULL,           -- ISO 8601
  stated_metric   TEXT,                    -- JSON blob of stated values
  verify_method   TEXT NOT NULL,
  live_metric_key TEXT,                    -- If claim is auto-verifiable, key in snapshots.data
  status          TEXT NOT NULL DEFAULT 'unverified',
  falsify_cond    TEXT,
  created_at      INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at      INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_claims_category ON claims(category);
CREATE INDEX IF NOT EXISTS idx_claims_status ON claims(status);
CREATE INDEX IF NOT EXISTS idx_claims_tier ON claims(source_tier);

-- ── Claim outcomes history ──
-- Every resolution check (hourly cron) appends a row
CREATE TABLE IF NOT EXISTS claim_outcomes (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  claim_id        TEXT NOT NULL,
  checked_at      INTEGER NOT NULL DEFAULT (unixepoch()),
  live_value      TEXT,                    -- Measured value at check time
  verdict         TEXT NOT NULL,           -- consistent | partial | inconsistent | future | n/a
  delta_pct       REAL,                    -- % diff from claim if numeric
  notes           TEXT,
  FOREIGN KEY (claim_id) REFERENCES claims(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_outcomes_claim ON claim_outcomes(claim_id);
CREATE INDEX IF NOT EXISTS idx_outcomes_time ON claim_outcomes(checked_at);

-- ── Source credibility scores ──
-- Derived from historical claim outcomes; updated hourly by cron
CREATE TABLE IF NOT EXISTS source_scores (
  source_name     TEXT PRIMARY KEY,
  tier            TEXT NOT NULL,
  total_claims    INTEGER NOT NULL DEFAULT 0,
  verified        INTEGER NOT NULL DEFAULT 0,
  disputed        INTEGER NOT NULL DEFAULT 0,
  hit_rate        REAL NOT NULL DEFAULT 0.0,
  last_updated    INTEGER NOT NULL DEFAULT (unixepoch())
);

-- ── Snapshot index ──
-- Lightweight index of KV snapshots for fast queries
-- Full data lives in SNAPSHOTS KV; this is just timestamps + summaries
CREATE TABLE IF NOT EXISTS snapshot_index (
  timestamp       INTEGER PRIMARY KEY,     -- unix seconds
  kv_key          TEXT NOT NULL,           -- key in SNAPSHOTS KV
  price_usd       REAL,
  market_cap      REAL,
  chain_tvl       REAL,
  daa             INTEGER,
  latest_block    INTEGER,
  block_time_mean REAL,
  fast_snapshot   INTEGER NOT NULL DEFAULT 1  -- 1 = 5min, 0 = 15min
);

CREATE INDEX IF NOT EXISTS idx_snapshot_time ON snapshot_index(timestamp DESC);

-- ── Alert rules ──
-- User-defined thresholds; cron evaluates each snapshot
CREATE TABLE IF NOT EXISTS alert_rules (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT NOT NULL,
  metric_key      TEXT NOT NULL,           -- e.g. "price_usd", "funding_rate"
  condition       TEXT NOT NULL,           -- gt | lt | change_pct | cross
  threshold       REAL NOT NULL,
  webhook_url     TEXT,
  enabled         INTEGER NOT NULL DEFAULT 1,
  last_triggered  INTEGER,
  created_at      INTEGER NOT NULL DEFAULT (unixepoch())
);

-- ── Alert events ──
CREATE TABLE IF NOT EXISTS alert_events (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_id         INTEGER NOT NULL,
  triggered_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  metric_value    REAL NOT NULL,
  delivered       INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (rule_id) REFERENCES alert_rules(id)
);

-- ── Seed claims from pocket v1.1 ──
INSERT OR IGNORE INTO claims (id, category, claim_text, source_name, source_url, source_tier, claim_date, stated_metric, verify_method, live_metric_key, status, falsify_cond) VALUES
  ('v64-blocktime-20',
   'PERF',
   '20% reduction in avg block time after v6.4',
   '@jayendra_jog (Sei co-founder)',
   'https://x.com/jayendra_jog',
   'social',
   '2026-04-14',
   '{"before_s":0.524,"after_s":0.419,"delta_pct":-20.0,"percentiles":{"p50":-20,"p75":-22,"p95":-16,"p99":-23}}',
   'Live RPC eth_getBlockByNumber timestamp deltas (last 100 blocks)',
   'block_time_mean',
   'unverified-no-rpc',
   'Independent RPC sample shows mean >0.5s sustained over 7d'),

  ('giga-200k-tps',
   'PERF',
   'Giga target: 200K+ TPS, sub-400ms finality',
   'docs.sei.io',
   'https://docs.sei.io/learn',
   'press',
   '2026-01',
   '{"value":200000,"unit":"TPS"}',
   'Future event. Devnet validated 5 gigagas Aug 2025.',
   NULL,
   'future',
   'Mainnet launch slips beyond Q3 2026'),

  ('sei-homepage-200k',
   'PERF',
   '200K+ TPS, 400ms finality advertised as current on sei.io',
   'sei.io homepage',
   'https://www.sei.io',
   'press',
   '2026',
   '{"tps":200000,"finality_ms":400}',
   'Independent benchmark via Chainspect or third-party',
   NULL,
   'marketing-disputed',
   '200K is the GIGA TARGET. Measured: 12.5K (docs) to 20K (Thirdweb). Misrepresented as current.'),

  ('daa-2m-peak',
   'ADOP',
   'DAA crossed 2M (all-time high)',
   'Sei Labs / Token Terminal',
   'https://blog.sei.io/ecosystem/the-roundup030926/',
   'press',
   '2026-03-12',
   '{"daa_peak":2000000}',
   'Token Terminal independent measurement',
   'daa',
   'verified-stale',
   'Current DAA per Token Terminal is 1.0-1.2M (Apr 2026). Peak crossed but did not sustain.'),

  ('rwa-146m',
   'ADOP',
   'RWA on Sei ~$146M+ aggregate',
   'Sei Labs press',
   'https://blog.sei.io',
   'press',
   '2026-Q1',
   '{"total_usd":146000000,"breakdown":{"ondo":100000000,"kaio":200000000,"securitize":112000000}}',
   'DefiLlama TVL Sei chain = $41.6M. Discrepancy unexplained.',
   'chain_tvl',
   'disputed',
   'DefiLlama RWA-on-Sei category independent measurement'),

  ('robinhood-25m-users',
   'BIZ',
   'Robinhood listing reaches 25M+ users',
   'Sei Labs',
   'https://blog.sei.io',
   'press',
   '2025-Q4',
   '{"users":25000000}',
   'VANITY METRIC — 25M is Robinhood total user base, not SEI-specific engagement',
   NULL,
   'irrelevant-vanity',
   'Sei publishes Robinhood-attributed wallet activations'),

  ('clarity-act-2026',
   'BIZ',
   'CLARITY Act 2026 signing probability',
   'Polymarket',
   'https://polymarket.com/event/clarity-act-signed-into-law-in-2026',
   'market',
   '2026-04-17',
   '{"implied_pct":59,"depth_usd":533000,"history":{"2026-01":54,"2026-03":68,"2026-04":59}}',
   'Live market-implied probability',
   'polymarket_clarity_pct',
   'live-verified',
   'Market repriced — check anytime');

-- ── Bootstrap source scores ──
INSERT OR IGNORE INTO source_scores (source_name, tier) VALUES
  ('DefiLlama', 'measured'),
  ('CoinGecko', 'measured'),
  ('Binance', 'primary'),
  ('Etherscan V2', 'primary'),
  ('Sei LCD', 'primary'),
  ('GitHub', 'primary'),
  ('Polymarket', 'market'),
  ('Kalshi', 'market'),
  ('Token Terminal', 'measured'),
  ('Tokenomist', 'measured'),
  ('Sei Labs blog', 'press'),
  ('@jayendra_jog', 'social'),
  ('Token Relations', 'press');
