// ═══════════════════════════════════════════════════════════════════════════
// /api/claims routes — claim tracking, auto-resolution, source scoring
// ═══════════════════════════════════════════════════════════════════════════

import { Hono } from 'hono';
import { KV_KEYS } from '../lib/constants.js';

const app = new Hono();

/**
 * GET /api/claims
 * List all tracked claims with latest verification status
 */
app.get('/', async (c) => {
  const category = c.req.query('category');
  const status   = c.req.query('status');
  const db = c.env.DB;

  let query = 'SELECT * FROM claims WHERE 1=1';
  const params = [];
  if (category) { query += ' AND category = ?'; params.push(category); }
  if (status)   { query += ' AND status = ?';   params.push(status); }
  query += ' ORDER BY updated_at DESC';

  const { results } = await db.prepare(query).bind(...params).all();

  // Parse stated_metric JSON
  const claims = results.map(c => ({
    ...c,
    stated_metric: c.stated_metric ? JSON.parse(c.stated_metric) : null,
  }));

  return c.json({ count: claims.length, claims });
});

/**
 * GET /api/claims/:id
 * Full claim detail with outcome history
 */
app.get('/:id', async (c) => {
  const id = c.req.param('id');
  const db = c.env.DB;

  const claim = await db.prepare('SELECT * FROM claims WHERE id = ?').bind(id).first();
  if (!claim) return c.json({ error: 'Claim not found' }, 404);

  const { results: outcomes } = await db
    .prepare('SELECT * FROM claim_outcomes WHERE claim_id = ? ORDER BY checked_at DESC LIMIT 30')
    .bind(id)
    .all();

  return c.json({
    ...claim,
    stated_metric: claim.stated_metric ? JSON.parse(claim.stated_metric) : null,
    outcomes,
  });
});

/**
 * POST /api/claims
 * Add a new tracked claim
 */
app.post('/', async (c) => {
  const body = await c.req.json();
  const db = c.env.DB;

  const required = ['id', 'category', 'claim_text', 'source_name', 'source_tier', 'claim_date', 'verify_method'];
  for (const k of required) {
    if (!body[k]) return c.json({ error: `Missing required field: ${k}` }, 400);
  }

  try {
    await db.prepare(
      `INSERT INTO claims (id, category, claim_text, source_name, source_url, source_tier, claim_date, stated_metric, verify_method, live_metric_key, status, falsify_cond)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      body.id,
      body.category,
      body.claim_text,
      body.source_name,
      body.source_url || null,
      body.source_tier,
      body.claim_date,
      body.stated_metric ? JSON.stringify(body.stated_metric) : null,
      body.verify_method,
      body.live_metric_key || null,
      body.status || 'unverified',
      body.falsify_cond || null,
    ).run();
    return c.json({ ok: true, id: body.id });
  } catch (e) {
    return c.json({ error: e.message }, 400);
  }
});

/**
 * POST /api/claims/:id/resolve
 * Manually resolve a claim outcome (or cron triggers this for live_metric claims)
 */
app.post('/:id/resolve', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json();
  const db = c.env.DB;

  const { verdict, live_value, delta_pct, notes } = body;
  if (!verdict) return c.json({ error: 'verdict required' }, 400);

  await db.prepare(
    `INSERT INTO claim_outcomes (claim_id, live_value, verdict, delta_pct, notes) VALUES (?, ?, ?, ?, ?)`
  ).bind(id, live_value ? JSON.stringify(live_value) : null, verdict, delta_pct || null, notes || null).run();

  // Update status on claim
  const newStatus =
    verdict === 'consistent' ? 'live-verified' :
    verdict === 'partial'    ? 'partial-verified' :
    verdict === 'inconsistent' ? 'disputed-by-live' :
    'unverified';
  await db.prepare(`UPDATE claims SET status = ?, updated_at = unixepoch() WHERE id = ?`).bind(newStatus, id).run();

  return c.json({ ok: true, claim_id: id, verdict, new_status: newStatus });
});

/**
 * GET /api/claims/sources/scores
 * Source credibility scores — derived from outcomes
 */
app.get('/sources/scores', async (c) => {
  const db = c.env.DB;
  const { results } = await db.prepare(`SELECT * FROM source_scores ORDER BY hit_rate DESC`).all();
  return c.json({ count: results.length, scores: results });
});

/**
 * Internal helper — auto-resolve claims with live_metric_key
 * Called by hourly cron trigger
 */
export async function autoResolveClaims(env) {
  const db = env.DB;
  const latestRaw = await env.SNAPSHOTS.get(`${KV_KEYS.latest}:fast`);
  if (!latestRaw) return { resolved: 0, skipped: 'no snapshot' };
  const snapshot = JSON.parse(latestRaw);

  // Flatten snapshot into lookup: metric_key -> value
  const lookup = {};
  for (const [section, data] of Object.entries({
    market: snapshot.market,
    onchain: snapshot.onchain,
    defi: snapshot.defi,
  })) {
    if (!data) continue;
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === 'object' && 'v' in v) lookup[k] = v.v;
    }
  }

  const { results: claims } = await db
    .prepare(`SELECT * FROM claims WHERE live_metric_key IS NOT NULL AND live_metric_key != ''`)
    .all();

  let resolved = 0;
  for (const claim of claims) {
    const liveValue = lookup[claim.live_metric_key];
    if (liveValue == null) continue;

    let verdict = 'n/a';
    let delta_pct = null;
    const stated = claim.stated_metric ? JSON.parse(claim.stated_metric) : null;

    // Claim-specific resolution logic
    if (claim.id === 'v64-blocktime-20' && stated?.after_s) {
      delta_pct = ((liveValue - stated.after_s) / stated.after_s) * 100;
      verdict = Math.abs(delta_pct) < 10 ? 'consistent'
              : Math.abs(delta_pct) < 25 ? 'partial'
              : 'inconsistent';
    } else if (claim.id === 'rwa-146m' && stated?.total_usd) {
      // Compare claimed RWA vs actual chain TVL
      delta_pct = ((liveValue - stated.total_usd) / stated.total_usd) * 100;
      verdict = Math.abs(delta_pct) < 15 ? 'consistent'
              : delta_pct < -50 ? 'inconsistent'
              : 'partial';
    } else if (claim.id === 'daa-2m-peak' && stated?.daa_peak) {
      // DAA auto-resolves stale if current < peak * 0.8
      delta_pct = ((liveValue - stated.daa_peak) / stated.daa_peak) * 100;
      verdict = delta_pct > -20 ? 'consistent'
              : delta_pct > -50 ? 'partial'
              : 'inconsistent';
    }

    await db.prepare(
      `INSERT INTO claim_outcomes (claim_id, live_value, verdict, delta_pct, notes) VALUES (?, ?, ?, ?, ?)`
    ).bind(
      claim.id,
      JSON.stringify({ metric: claim.live_metric_key, value: liveValue }),
      verdict,
      delta_pct,
      `Auto-resolved at ${new Date().toISOString()}`,
    ).run();

    resolved++;
  }

  return { resolved, total_eligible: claims.length };
}

export default app;
