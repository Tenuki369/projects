# SEI Terminal API

Cloudflare Worker backend for the SEI Terminal. Aggregates market, on-chain, governance, and delivery data into unified snapshots. Serves normalized JSON with source tiering, computes deltas between snapshots, auto-resolves tracked claims against live data.

**Cost:** ~$0 on free tier, ~$5/mo at production load.

---

## What this backend unlocks

- **CORS-free access** to Sei LCD, EVM RPC, DefiLlama historical, Etherscan V2
- **Snapshot history** — 90 days of state retained in KV, indexed in D1
- **Delta engine** — `/api/delta?since=<ts>` returns what materially changed
- **Claims auto-resolution** — live metrics compared against tracked claims hourly
- **Source credibility scoring** — hit rate tracked per source over time
- **Scheduled polling** — no user-triggered fetches needed

---

## Quick deploy (15 minutes, first time)

### 1. Prerequisites

- Node.js 20+ installed
- Cloudflare account (free — sign up at https://dash.cloudflare.com/sign-up)

### 2. Install Wrangler CLI

```bash
npm install -g wrangler
wrangler login    # opens browser, authorizes CLI
```

### 3. Install dependencies

```bash
cd sei-terminal-api
npm install
```

### 4. Create KV namespaces

```bash
wrangler kv:namespace create SNAPSHOTS
wrangler kv:namespace create CACHE
```

Each command prints something like:
```
Created namespace with title "sei-terminal-api-SNAPSHOTS"
Add the following to your wrangler.toml:
[[kv_namespaces]]
binding = "SNAPSHOTS"
id = "abc123def456..."
```

Copy the `id` values into `wrangler.toml`, replacing the `REPLACE_WITH_KV_ID_AFTER_CREATE` placeholders.

### 5. Create D1 database

```bash
wrangler d1 create sei-terminal
```

Output:
```
✅ Successfully created DB 'sei-terminal'
[[d1_databases]]
binding = "DB"
database_name = "sei-terminal"
database_id = "xyz789abc..."
```

Copy the `database_id` into `wrangler.toml`.

### 6. Apply schema

```bash
wrangler d1 execute sei-terminal --file=./schema.sql --remote
```

This creates all tables and seeds 7 claims from the audit.

### 7. Set secrets

```bash
wrangler secret put ETHERSCAN_V2_KEY   # get free key at etherscan.io/apis
wrangler secret put GITHUB_TOKEN        # create at github.com/settings/tokens (no scopes needed for public repos)
```

Both are optional — the Worker runs without them but loses EVM RPC block sampling and authenticated GitHub rate limit.

### 8. Deploy

```bash
wrangler deploy
```

Output:
```
Uploaded sei-terminal-api (2.41 sec)
Deployed sei-terminal-api triggers (0.16 sec)
  https://sei-terminal-api.<your-subdomain>.workers.dev
```

### 9. Verify

```bash
curl https://sei-terminal-api.<your-subdomain>.workers.dev/api/health
```

First call may show `warning: "No snapshot yet"` — wait 5 minutes for the first cron trigger, then:

```bash
curl https://sei-terminal-api.<your-subdomain>.workers.dev/api/snapshot | jq .market
```

You should see live Binance + CoinGecko + DefiLlama data. That's it.

---

## Force a first snapshot immediately

If you don't want to wait for cron:

```bash
curl -X POST https://sei-terminal-api.<your-subdomain>.workers.dev/api/snapshot/refresh?type=fast
curl -X POST https://sei-terminal-api.<your-subdomain>.workers.dev/api/snapshot/refresh?type=slow
```

---

## Endpoints

| Method | Path | Description |
|---|---|---|
| GET  | `/` | API metadata |
| GET  | `/api/snapshot` | Latest merged snapshot (fast + slow) |
| GET  | `/api/snapshot/history?limit=24&type=fast` | Recent snapshots from D1 index |
| GET  | `/api/snapshot/:timestamp` | Specific snapshot from KV |
| POST | `/api/snapshot/refresh?type=fast` | Force fresh snapshot now |
| GET  | `/api/delta?since=<unix_ts>` | Structured signals vs snapshot at-or-before timestamp |
| GET  | `/api/claims` | List tracked claims (filter: `?category=PERF&status=disputed`) |
| GET  | `/api/claims/:id` | Claim detail + outcome history |
| POST | `/api/claims` | Add tracked claim |
| POST | `/api/claims/:id/resolve` | Manually resolve outcome |
| GET  | `/api/claims/sources/scores` | Source credibility scores |
| GET  | `/api/health` | KV + D1 + secrets + snapshot age |
| GET  | `/api/health/sources` | Per-source health from latest snapshot |

---

## Local development

```bash
wrangler dev    # local Worker with hot reload
```

Access at `http://localhost:8787`. KV and D1 use local SQLite/in-memory during dev.

For local D1 schema:
```bash
wrangler d1 execute sei-terminal --local --file=./schema.sql
```

---

## Cron schedule

Configured in `wrangler.toml`:

```
*/5  * * * *    # Fast snapshot  — market + on-chain + cross-chain
*/15 * * * *    # Slow snapshot  — governance + GitHub + TVL history
0    * * * *    # Hourly         — claim resolution + source scoring
```

On Cloudflare's free tier, cron triggers are included.

---

## Updating deployed code

```bash
wrangler deploy
```

That's it. Worker updates globally in ~10 seconds.

---

## Logs

```bash
wrangler tail    # stream live logs
```

---

## Security notes

- CORS currently `origin: '*'` for dev. Tighten to your frontend origin before going public.
- `ETHERSCAN_V2_KEY` and `GITHUB_TOKEN` are stored as Cloudflare Secrets — never committed, never exposed in responses.
- No user authentication layer yet — add before making this publicly accessible.

---

## Architecture decisions (from v1.0 spec)

- **Why Hono?** Smallest viable Worker framework (~14KB). Native support for Workers runtime. Familiar Express-style API.
- **Why KV for snapshots?** Cheap, globally replicated, correct TTL support. 25MB/key is plenty for our ~50KB snapshots.
- **Why D1 for index?** SQLite queries make "find snapshot at-or-before X" trivial. Free tier handles way more than we need.
- **Why cron-based snapshots?** User-triggered fetches would hit rate limits quickly. Scheduled polling amortizes cost and enables delta engine.
- **Why separate fast/slow?** Market data moves fast (need 5min), governance/GitHub moves slow (15min is plenty). Keeps snapshot size reasonable.

---

## Next steps (Phase 3+)

Once this is deployed and returning live data, the frontend (pocket v1.1 / alpha v0.1) can point at these endpoints. Phase 3 adds the Signal Board UI consuming `/api/delta`.

See `v1.0-architecture-spec.md` in the parent project for full roadmap.
