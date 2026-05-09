// ═══════════════════════════════════════════════════════════════════════════
// /api/snapshot routes
// ═══════════════════════════════════════════════════════════════════════════

import { Hono } from 'hono';
import { KV_KEYS, SNAPSHOT_TYPE } from '../lib/constants.js';
import { fetchFastSnapshot, fetchSlowSnapshot } from '../sources/aggregate.js';

const app = new Hono();

/**
 * GET /api/snapshot
 * Returns latest merged snapshot (fast + slow combined)
 */
app.get('/', async (c) => {
  const env = c.env;
  const [fastRaw, slowRaw] = await Promise.all([
    env.SNAPSHOTS.get(`${KV_KEYS.latest}:fast`),
    env.SNAPSHOTS.get(`${KV_KEYS.latest}:slow`),
  ]);

  const fast = fastRaw ? JSON.parse(fastRaw) : null;
  const slow = slowRaw ? JSON.parse(slowRaw) : null;

  if (!fast && !slow) {
    // Cold start — synthesize live
    const live = await fetchFastSnapshot(env);
    await env.SNAPSHOTS.put(`${KV_KEYS.latest}:fast`, JSON.stringify(live));
    return c.json({
      ts: live.ts,
      cold_start: true,
      ...live,
    });
  }

  // Merge: slow fields don't overwrite fast
  return c.json({
    ts: fast?.ts || slow?.ts,
    fast_ts: fast?.ts,
    slow_ts: slow?.ts,
    sources: { ...(slow?.sources || {}), ...(fast?.sources || {}) },
    market:     fast?.market || {},
    onchain:    fast?.onchain || {},
    crossChain: fast?.crossChain || {},
    governance: slow?.governance || {},
    delivery:   slow?.delivery || {},
    defi:       slow?.defi || {},
  });
});

/**
 * GET /api/snapshot/history?limit=24
 * Returns last N snapshots from index
 */
app.get('/history', async (c) => {
  const limit = parseInt(c.req.query('limit') || '24');
  const type = c.req.query('type') || 'fast';

  const db = c.env.DB;
  const { results } = await db
    .prepare(`SELECT timestamp, price_usd, market_cap, chain_tvl, daa, latest_block, block_time_mean
              FROM snapshot_index
              WHERE fast_snapshot = ?
              ORDER BY timestamp DESC
              LIMIT ?`)
    .bind(type === 'fast' ? 1 : 0, limit)
    .all();

  return c.json({ type, count: results.length, snapshots: results });
});

/**
 * GET /api/snapshot/:timestamp
 * Returns specific snapshot from KV
 */
app.get('/:timestamp', async (c) => {
  const ts = c.req.param('timestamp');
  const key = KV_KEYS.byTimestamp(ts);
  const raw = await c.env.SNAPSHOTS.get(key);
  if (!raw) return c.json({ error: 'Snapshot not found', key }, 404);
  return c.json(JSON.parse(raw));
});

/**
 * POST /api/snapshot/refresh
 * Force fresh snapshot now (bypasses cache, useful for debugging)
 */
app.post('/refresh', async (c) => {
  const type = c.req.query('type') || 'fast';
  const env = c.env;

  const snapshot = type === 'fast'
    ? await fetchFastSnapshot(env)
    : await fetchSlowSnapshot(env);

  const ts = Math.floor(Date.now() / 1000);
  const kvKey = `snapshot:${type}:${ts}`;

  // Store snapshot
  await env.SNAPSHOTS.put(kvKey, JSON.stringify(snapshot), {
    expirationTtl: parseInt(env.SNAPSHOT_TTL_SECONDS || '7776000'),
  });
  await env.SNAPSHOTS.put(`${KV_KEYS.latest}:${type}`, JSON.stringify(snapshot));

  // Index
  if (env.DB) {
    await env.DB.prepare(
      `INSERT OR REPLACE INTO snapshot_index
       (timestamp, kv_key, price_usd, market_cap, chain_tvl, daa, latest_block, block_time_mean, fast_snapshot)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      ts,
      kvKey,
      snapshot.market?.price?.v || null,
      snapshot.market?.marketCap?.v || null,
      snapshot.onchain?.chainTvl?.v || snapshot.defi?.tvlNow?.v || null,
      null, // DAA not yet sourced
      snapshot.onchain?.latestBlock?.v || null,
      snapshot.onchain?.blockTimeMean?.v || null,
      type === 'fast' ? 1 : 0,
    ).run();
  }

  return c.json({ ts, kvKey, snapshot });
});

export default app;
