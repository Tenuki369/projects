// ═══════════════════════════════════════════════════════════════════════════
// /api/health — source diagnostics + infrastructure checks
// ═══════════════════════════════════════════════════════════════════════════

import { Hono } from 'hono';
import { KV_KEYS } from '../lib/constants.js';

const app = new Hono();

/**
 * GET /api/health
 * Quick status: KV reachable, D1 reachable, latest snapshot age, last cron run
 */
app.get('/', async (c) => {
  const env = c.env;
  const start = Date.now();
  const checks = {};

  // KV check — read latest snapshot
  try {
    const raw = await env.SNAPSHOTS.get(`${KV_KEYS.latest}:fast`);
    if (raw) {
      const snap = JSON.parse(raw);
      const ageSec = Math.floor((Date.now() - new Date(snap.ts).getTime()) / 1000);
      checks.kv = {
        ok: true,
        latest_snapshot_iso: snap.ts,
        age_seconds: ageSec,
        age_status: ageSec < 600 ? 'fresh' : ageSec < 1800 ? 'stale' : 'very_stale',
        sources_healthy: Object.entries(snap.sources || {}).filter(([, v]) => v.ok).length,
        sources_total: Object.keys(snap.sources || {}).length,
      };
    } else {
      checks.kv = { ok: true, warning: 'No snapshot yet — cron may not have run' };
    }
  } catch (e) {
    checks.kv = { ok: false, error: e.message };
  }

  // D1 check — count claims
  try {
    const row = await env.DB.prepare('SELECT COUNT(*) as n FROM claims').first();
    const snapIdx = await env.DB.prepare('SELECT COUNT(*) as n FROM snapshot_index').first();
    checks.d1 = { ok: true, claims: row.n, snapshot_index_rows: snapIdx.n };
  } catch (e) {
    checks.d1 = { ok: false, error: e.message };
  }

  // Secrets presence (don't leak values)
  checks.secrets = {
    etherscan_v2: !!env.ETHERSCAN_V2_KEY,
    github_token: !!env.GITHUB_TOKEN,
    token_terminal: !!env.TOKEN_TERMINAL_KEY,
  };

  checks.environment = env.ENVIRONMENT || 'unknown';
  checks.total_check_ms = Date.now() - start;
  checks.ok = checks.kv?.ok && checks.d1?.ok;

  return c.json(checks, checks.ok ? 200 : 503);
});

/**
 * GET /api/health/sources
 * Per-source health from latest snapshot
 */
app.get('/sources', async (c) => {
  const raw = await c.env.SNAPSHOTS.get(`${KV_KEYS.latest}:fast`);
  if (!raw) return c.json({ error: 'No snapshot' }, 503);
  const snap = JSON.parse(raw);
  return c.json({ ts: snap.ts, sources: snap.sources || {} });
});

export default app;
