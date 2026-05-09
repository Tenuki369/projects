// ═══════════════════════════════════════════════════════════════════════════
// SEI TERMINAL API — main Worker entry point
// Mounts all routes under /api/*, handles CORS, dispatches cron triggers
// ═══════════════════════════════════════════════════════════════════════════

import { Hono } from 'hono';
import { cors } from 'hono/cors';

import snapshotRoutes from './routes/snapshot.js';
import deltaRoutes    from './routes/delta.js';
import claimsRoutes, { autoResolveClaims } from './routes/claims.js';
import healthRoutes   from './routes/health.js';

import { KV_KEYS } from './lib/constants.js';
import { fetchFastSnapshot, fetchSlowSnapshot } from './sources/aggregate.js';

const app = new Hono();

// ── CORS ──
// During dev, allow everything. Tighten to your frontend origin before going public.
app.use('/api/*', cors({
  origin: '*',
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization'],
  maxAge: 600,
}));

// ── Root ──
app.get('/', (c) => c.json({
  name: 'sei-terminal-api',
  version: '0.1.0',
  docs: 'https://github.com/your-handle/sei-terminal-api',
  endpoints: [
    'GET  /api/snapshot',
    'GET  /api/snapshot/history?limit=24&type=fast',
    'GET  /api/snapshot/:timestamp',
    'POST /api/snapshot/refresh?type=fast',
    'GET  /api/delta?since=<unix_ts>',
    'GET  /api/claims',
    'GET  /api/claims/:id',
    'POST /api/claims',
    'POST /api/claims/:id/resolve',
    'GET  /api/claims/sources/scores',
    'GET  /api/health',
    'GET  /api/health/sources',
  ],
}));

// ── Mount routes ──
app.route('/api/snapshot', snapshotRoutes);
app.route('/api/delta',    deltaRoutes);
app.route('/api/claims',   claimsRoutes);
app.route('/api/health',   healthRoutes);

// ── Uniform error handler ──
app.onError((err, c) => {
  console.error('Unhandled error:', err);
  return c.json({
    error: err.message || 'Internal error',
    status: 500,
  }, 500);
});

app.notFound((c) => c.json({ error: 'Not found', path: c.req.path }, 404));

// ═══════════════════════════════════════════════════════════════════════════
// Cron handler — Cloudflare invokes this on scheduled triggers
// Dispatches based on which cron expression fired
// ═══════════════════════════════════════════════════════════════════════════
async function scheduled(controller, env, ctx) {
  const cronExpr = controller.cron;
  console.log(`[cron] fired: ${cronExpr}`);

  try {
    if (cronExpr === '*/5 * * * *') {
      // Fast snapshot
      const snapshot = await fetchFastSnapshot(env);
      const ts = Math.floor(Date.now() / 1000);
      const kvKey = `snapshot:fast:${ts}`;

      await env.SNAPSHOTS.put(kvKey, JSON.stringify(snapshot), {
        expirationTtl: parseInt(env.SNAPSHOT_TTL_SECONDS || '7776000'),
      });
      await env.SNAPSHOTS.put(`${KV_KEYS.latest}:fast`, JSON.stringify(snapshot));

      // Index in D1
      await env.DB.prepare(
        `INSERT OR REPLACE INTO snapshot_index
         (timestamp, kv_key, price_usd, market_cap, chain_tvl, latest_block, block_time_mean, fast_snapshot)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      ).bind(
        ts,
        kvKey,
        snapshot.market?.price?.v || null,
        snapshot.market?.marketCap?.v || null,
        snapshot.onchain?.chainTvl?.v || null,
        snapshot.onchain?.latestBlock?.v || null,
        snapshot.onchain?.blockTimeMean?.v || null,
      ).run();

      console.log(`[cron] fast snapshot stored, ${Object.keys(snapshot.sources || {}).length} sources`);
    }

    else if (cronExpr === '*/15 * * * *') {
      // Slow snapshot
      const snapshot = await fetchSlowSnapshot(env);
      const ts = Math.floor(Date.now() / 1000);
      const kvKey = `snapshot:slow:${ts}`;

      await env.SNAPSHOTS.put(kvKey, JSON.stringify(snapshot), {
        expirationTtl: parseInt(env.SNAPSHOT_TTL_SECONDS || '7776000'),
      });
      await env.SNAPSHOTS.put(`${KV_KEYS.latest}:slow`, JSON.stringify(snapshot));

      await env.DB.prepare(
        `INSERT OR REPLACE INTO snapshot_index
         (timestamp, kv_key, chain_tvl, fast_snapshot)
         VALUES (?, ?, ?, 0)`
      ).bind(ts, kvKey, snapshot.defi?.tvlNow?.v || null).run();

      console.log(`[cron] slow snapshot stored`);
    }

    else if (cronExpr === '0 * * * *') {
      // Hourly claim resolution
      const result = await autoResolveClaims(env);
      console.log(`[cron] auto-resolved ${result.resolved} claims`);

      // Update source scores
      await env.DB.prepare(`
        UPDATE source_scores SET
          total_claims = (SELECT COUNT(DISTINCT c.id) FROM claims c WHERE c.source_name = source_scores.source_name),
          verified = (SELECT COUNT(*) FROM claim_outcomes o JOIN claims c ON c.id = o.claim_id WHERE c.source_name = source_scores.source_name AND o.verdict = 'consistent'),
          disputed = (SELECT COUNT(*) FROM claim_outcomes o JOIN claims c ON c.id = o.claim_id WHERE c.source_name = source_scores.source_name AND o.verdict = 'inconsistent'),
          hit_rate = CASE WHEN total_claims > 0 THEN CAST(verified AS REAL) / total_claims ELSE 0 END,
          last_updated = unixepoch()
      `).run();
    }
  } catch (e) {
    console.error(`[cron] error for ${cronExpr}:`, e);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// Worker export — Cloudflare's Module Worker format
// ═══════════════════════════════════════════════════════════════════════════
export default {
  fetch: app.fetch,
  scheduled,
};
