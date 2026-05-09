// ═══════════════════════════════════════════════════════════════════════════
// /api/delta routes — core of Signal Board
// Given a timestamp, returns what materially changed since then
// ═══════════════════════════════════════════════════════════════════════════

import { Hono } from 'hono';
import { KV_KEYS } from '../lib/constants.js';
import { pctChange } from '../lib/fetch.js';

const app = new Hono();

/**
 * GET /api/delta?since=<ts>
 * Returns structured signals comparing latest snapshot against the one
 * at-or-before the given timestamp.
 */
app.get('/', async (c) => {
  const sinceParam = c.req.query('since');
  const since = sinceParam ? parseInt(sinceParam) : Math.floor(Date.now() / 1000) - 86400;  // default: 24h ago
  const env = c.env;

  // Pull latest
  const latestRaw = await env.SNAPSHOTS.get(`${KV_KEYS.latest}:fast`);
  if (!latestRaw) return c.json({ error: 'No current snapshot', hint: 'Cron may not have run yet' }, 503);
  const latest = JSON.parse(latestRaw);

  // Find snapshot at-or-before `since` from D1 index
  const { results } = await env.DB
    .prepare(`SELECT * FROM snapshot_index WHERE timestamp <= ? AND fast_snapshot = 1 ORDER BY timestamp DESC LIMIT 1`)
    .bind(since)
    .all();

  if (!results?.length) {
    return c.json({
      error: 'No historical snapshot found before given timestamp',
      since,
      hint: 'Snapshot history may not extend back that far yet',
    }, 404);
  }

  const previous = results[0];

  // Compute signals
  const signals = [];
  const currentPrice     = latest.market?.price?.v;
  const currentChange24h = latest.market?.change24h?.v;
  const currentFunding   = latest.market?.fundingRate?.v;
  const currentOI        = latest.market?.openInterest?.v;
  const currentTvl       = latest.onchain?.chainTvl?.v;
  const currentBlockTime = latest.onchain?.blockTimeMean?.v;

  // Price delta
  if (currentPrice && previous.price_usd) {
    const change = pctChange(previous.price_usd, currentPrice);
    if (Math.abs(change) > 2) {
      signals.push({
        key:        'price_move',
        severity:   Math.abs(change) > 10 ? 'critical' : Math.abs(change) > 5 ? 'high' : 'medium',
        direction:  change > 0 ? 'up' : 'down',
        metric:     'SEI price',
        from:       `$${previous.price_usd.toFixed(5)}`,
        to:         `$${currentPrice.toFixed(5)}`,
        deltaPct:   change,
        interpretation: Math.abs(change) > 10
          ? `Major move: ${change > 0 ? '+' : ''}${change.toFixed(1)}% since ${new Date(previous.timestamp * 1000).toISOString()}`
          : `${change > 0 ? 'Up' : 'Down'} ${Math.abs(change).toFixed(1)}%`,
      });
    }
  }

  // TVL delta
  if (currentTvl && previous.chain_tvl) {
    const change = pctChange(previous.chain_tvl, currentTvl);
    if (Math.abs(change) > 3) {
      signals.push({
        key:      'tvl_move',
        severity: Math.abs(change) > 15 ? 'critical' : Math.abs(change) > 8 ? 'high' : 'medium',
        direction: change > 0 ? 'up' : 'down',
        metric:   'Chain TVL',
        from:     `$${(previous.chain_tvl / 1e6).toFixed(1)}M`,
        to:       `$${(currentTvl / 1e6).toFixed(1)}M`,
        deltaPct: change,
        interpretation: change > 0 ? 'Capital inflow' : 'Capital exit',
      });
    }
  }

  // Block time delta (verifies Jay's claim over time)
  if (currentBlockTime && previous.block_time_mean) {
    const change = pctChange(previous.block_time_mean, currentBlockTime);
    if (Math.abs(change) > 5) {
      signals.push({
        key:      'blocktime_move',
        severity: Math.abs(change) > 20 ? 'high' : 'medium',
        direction: change > 0 ? 'up' : 'down',
        metric:   'Block time mean',
        from:     `${previous.block_time_mean.toFixed(3)}s`,
        to:       `${currentBlockTime.toFixed(3)}s`,
        deltaPct: change,
        interpretation: change < 0 ? 'Network getting faster' : 'Network getting slower',
      });
    }
  }

  // Funding flip detection (sign change)
  if (currentFunding != null) {
    // Need to pull previous snapshot's full data for funding
    const prevFullRaw = await env.SNAPSHOTS.get(previous.kv_key);
    if (prevFullRaw) {
      const prevFull = JSON.parse(prevFullRaw);
      const prevFunding = prevFull.market?.fundingRate?.v;
      if (prevFunding != null && Math.sign(prevFunding) !== Math.sign(currentFunding)) {
        signals.push({
          key:      'funding_flip',
          severity: 'high',
          direction: currentFunding > 0 ? 'longs_pay' : 'shorts_pay',
          metric:   'Funding rate',
          from:     `${(prevFunding * 100).toFixed(4)}%`,
          to:       `${(currentFunding * 100).toFixed(4)}%`,
          interpretation: currentFunding > 0
            ? 'Funding flipped positive — longs now paying shorts'
            : 'Funding flipped negative — shorts now paying longs',
        });
      }
    }
  }

  return c.json({
    since: previous.timestamp,
    since_iso: new Date(previous.timestamp * 1000).toISOString(),
    now: Math.floor(Date.now() / 1000),
    now_iso: new Date().toISOString(),
    elapsed_seconds: Math.floor(Date.now() / 1000) - previous.timestamp,
    signal_count: signals.length,
    signals: signals.sort((a, b) => {
      const order = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
      return order[a.severity] - order[b.severity];
    }),
  });
});

export default app;
