// ═══════════════════════════════════════════════════════════════════════════
// Source aggregator — fan out to all data sources, normalize to snapshot
// Returns uniform snapshot shape regardless of which sources fail
// ═══════════════════════════════════════════════════════════════════════════

import { API, TIER, SEI, CHAINS_COMPARE } from '../lib/constants.js';
import { tieredFetch, lcdFetch, evmRpcCall, etherscanV2, githubFetch, usei } from '../lib/fetch.js';

/**
 * Fetch fast-changing data: price, depth, funding, OI, EVM block state
 * Runs every 5 minutes via cron
 */
export async function fetchFastSnapshot(env) {
  const start = Date.now();

  const [
    ticker, depth, funding, oi, ls, cgMulti,
    dlChains, dlProtos,
    poolRes, supplyRes, paramsRes, valsRes,
  ] = await Promise.all([
    tieredFetch(API.binanceTicker,  { tier: TIER.PRIMARY,  source: 'binance-spot',     timeout: 5000 }),
    tieredFetch(API.binanceDepth,   { tier: TIER.PRIMARY,  source: 'binance-depth',    timeout: 5000 }),
    tieredFetch(API.binanceFunding, { tier: TIER.PRIMARY,  source: 'binance-funding',  timeout: 5000 }),
    tieredFetch(API.binanceOI,      { tier: TIER.PRIMARY,  source: 'binance-oi',       timeout: 5000 }),
    tieredFetch(API.binanceLS,      { tier: TIER.PRIMARY,  source: 'binance-ls',       timeout: 5000 }),
    tieredFetch(API.cgPrice,        { tier: TIER.MEASURED, source: 'coingecko',        timeout: 6000 }),
    tieredFetch(API.dlChains,       { tier: TIER.MEASURED, source: 'defillama-chains', timeout: 6000 }),
    tieredFetch(API.dlProtocols,    { tier: TIER.MEASURED, source: 'defillama-protos', timeout: 6000 }),
    lcdFetch(API.lcdProviders, API.lcdPool),
    lcdFetch(API.lcdProviders, API.lcdSupply),
    lcdFetch(API.lcdProviders, API.lcdStakingParams),
    lcdFetch(API.lcdProviders, API.lcdValidators),
  ]);

  // Normalize into structured snapshot
  const snapshot = {
    type: 'fast',
    ts: new Date().toISOString(),
    fetchLatencyMs: Date.now() - start,
    sources: {},  // per-source diagnostics
    market: {},
    onchain: {},
    crossChain: {},
  };

  // Record source health
  const recordSource = (key, res) => {
    snapshot.sources[key] = {
      ok: res.ok, latencyMs: res.latencyMs, tier: res.tier, error: res.error,
    };
  };
  recordSource('binance-spot', ticker);
  recordSource('binance-depth', depth);
  recordSource('binance-funding', funding);
  recordSource('binance-oi', oi);
  recordSource('binance-ls', ls);
  recordSource('coingecko', cgMulti);
  recordSource('defillama-chains', dlChains);
  recordSource('defillama-protos', dlProtos);
  recordSource('lcd-pool', poolRes);
  recordSource('lcd-supply', supplyRes);
  recordSource('lcd-params', paramsRes);
  recordSource('lcd-validators', valsRes);

  // Market data
  if (ticker.ok) {
    snapshot.market.price      = { v: parseFloat(ticker.data.lastPrice),          src: 'binance',  tier: TIER.PRIMARY };
    snapshot.market.change24h  = { v: parseFloat(ticker.data.priceChangePercent), src: 'binance',  tier: TIER.PRIMARY };
    snapshot.market.volume24h  = { v: parseFloat(ticker.data.quoteVolume),        src: 'binance',  tier: TIER.PRIMARY };
    snapshot.market.high24h    = { v: parseFloat(ticker.data.highPrice),          src: 'binance',  tier: TIER.PRIMARY };
    snapshot.market.low24h     = { v: parseFloat(ticker.data.lowPrice),           src: 'binance',  tier: TIER.PRIMARY };
  }
  if (depth.ok && depth.data.bids && depth.data.asks) {
    snapshot.market.bids = depth.data.bids.slice(0, 10);
    snapshot.market.asks = depth.data.asks.slice(0, 10);
    const bb = parseFloat(depth.data.bids[0]?.[0]);
    const ba = parseFloat(depth.data.asks[0]?.[0]);
    if (bb && ba) {
      snapshot.market.spread = { v: ((ba - bb) / ba) * 100, src: 'binance', tier: TIER.PRIMARY };
    }
  }
  if (funding.ok) {
    snapshot.market.fundingRate = { v: parseFloat(funding.data.lastFundingRate), src: 'binance', tier: TIER.PRIMARY };
    snapshot.market.markPrice   = { v: parseFloat(funding.data.markPrice),       src: 'binance', tier: TIER.PRIMARY };
    snapshot.market.indexPrice  = { v: parseFloat(funding.data.indexPrice),      src: 'binance', tier: TIER.PRIMARY };
  }
  if (oi.ok) {
    const price = snapshot.market.price?.v || 0.05;
    snapshot.market.openInterest = { v: parseFloat(oi.data.openInterest) * price, src: 'binance', tier: TIER.PRIMARY };
  }
  if (ls.ok && ls.data[0]) {
    snapshot.market.longShortRatio = { v: parseFloat(ls.data[0].longShortRatio), src: 'binance', tier: TIER.PRIMARY };
  }
  if (cgMulti.ok && cgMulti.data['sei-network']) {
    const sei = cgMulti.data['sei-network'];
    snapshot.market.marketCap = { v: sei.usd_market_cap, src: 'coingecko', tier: TIER.MEASURED };
    // Fallback price if Binance failed
    if (!snapshot.market.price) {
      snapshot.market.price = { v: sei.usd, src: 'coingecko', tier: TIER.MEASURED };
    }
    // Cross-chain data
    for (const ch of CHAINS_COMPARE) {
      const d = cgMulti.data[ch.id];
      if (d) {
        snapshot.crossChain[ch.sym] = {
          price:     { v: d.usd,              src: 'coingecko', tier: TIER.MEASURED },
          mcap:      { v: d.usd_market_cap,   src: 'coingecko', tier: TIER.MEASURED },
          change24h: { v: d.usd_24h_change,   src: 'coingecko', tier: TIER.MEASURED },
          vol24h:    { v: d.usd_24h_vol,      src: 'coingecko', tier: TIER.MEASURED },
        };
      }
    }
  }

  // DefiLlama
  if (dlChains.ok && Array.isArray(dlChains.data)) {
    const seiChain = dlChains.data.find(c => c.name === 'Sei' || c.gecko_id === 'sei-network');
    if (seiChain) {
      snapshot.onchain.chainTvl = { v: seiChain.tvl, src: 'defillama', tier: TIER.MEASURED };
    }
    // Cross-chain TVL
    for (const ch of CHAINS_COMPARE) {
      const d = dlChains.data.find(c => c.name === ch.dlName);
      if (d && snapshot.crossChain[ch.sym]) {
        snapshot.crossChain[ch.sym].tvl = { v: d.tvl, src: 'defillama', tier: TIER.MEASURED };
      }
    }
  }
  if (dlProtos.ok && Array.isArray(dlProtos.data)) {
    const seiProtos = dlProtos.data
      .filter(p => p.chains?.includes('Sei'))
      .sort((a, b) => (b.tvl || 0) - (a.tvl || 0))
      .slice(0, 12)
      .map(p => ({ name: p.name, tvl: p.tvl, category: p.category }));
    snapshot.onchain.protocols = { v: seiProtos, src: 'defillama', tier: TIER.MEASURED };
  }

  // Sei LCD
  if (poolRes.ok) {
    snapshot.onchain.stakedSei    = { v: usei(poolRes.data?.pool?.bonded_tokens),     src: 'lcd', tier: TIER.PRIMARY };
    snapshot.onchain.notBondedSei = { v: usei(poolRes.data?.pool?.not_bonded_tokens), src: 'lcd', tier: TIER.PRIMARY };
    snapshot.onchain.lcdProvider  = poolRes.provider;
  }
  if (supplyRes.ok) {
    snapshot.onchain.totalSupplySei = { v: usei(supplyRes.data?.amount?.amount), src: 'lcd', tier: TIER.PRIMARY };
  }
  if (paramsRes.ok && paramsRes.data?.params?.unbonding_time) {
    const secs = parseInt(paramsRes.data.params.unbonding_time.replace('s', ''));
    snapshot.onchain.unbondingDays = { v: Math.round(secs / 86400), src: 'lcd', tier: TIER.PRIMARY };
  }
  if (valsRes.ok) {
    snapshot.onchain.activeValidators = { v: parseInt(valsRes.data?.pagination?.total) || 0, src: 'lcd', tier: TIER.PRIMARY };
    // Validator concentration — Nakamoto coefficient
    if (valsRes.data?.validators) {
      const tokens = valsRes.data.validators
        .map(v => parseInt(v.tokens) || 0)
        .sort((a, b) => b - a);
      const total = tokens.reduce((s, t) => s + t, 0);
      let cumulative = 0, nakamoto = 0;
      for (let i = 0; i < tokens.length; i++) {
        cumulative += tokens[i];
        if (cumulative > total / 3) { nakamoto = i + 1; break; }
      }
      snapshot.onchain.nakamotoCoeff = { v: nakamoto, src: 'computed', tier: TIER.MEASURED };
      snapshot.onchain.top10Pct = { v: tokens.slice(0, 10).reduce((s, t) => s + t, 0) / total * 100, src: 'computed', tier: TIER.MEASURED };
    }
  }

  // EVM block state via Etherscan V2 (only if key provided)
  if (env.ETHERSCAN_V2_KEY) {
    const [blockRes, gasRes] = await Promise.all([
      etherscanV2(env.ETHERSCAN_V2_KEY, 'eth_blockNumber'),
      etherscanV2(env.ETHERSCAN_V2_KEY, 'eth_gasPrice'),
    ]);
    if (blockRes.ok && blockRes.data?.result) {
      snapshot.onchain.latestBlock = { v: parseInt(blockRes.data.result, 16), src: 'etherscan-v2', tier: TIER.PRIMARY };
    }
    if (gasRes.ok && gasRes.data?.result) {
      snapshot.onchain.gasPriceGwei = { v: parseInt(gasRes.data.result, 16) / 1e9, src: 'etherscan-v2', tier: TIER.PRIMARY };
    }

    // Block time sampling — verifies Jay's 20% claim
    if (snapshot.onchain.latestBlock) {
      const latest = snapshot.onchain.latestBlock.v;
      const blocks = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          etherscanV2(env.ETHERSCAN_V2_KEY, 'eth_getBlockByNumber', {
            tag: '0x' + (latest - i).toString(16),
            boolean: 'false',
          })
        )
      );
      const stamps = blocks
        .map(b => b.ok && b.data?.result?.timestamp ? parseInt(b.data.result.timestamp, 16) : null)
        .filter(Boolean)
        .sort((a, b) => b - a);
      if (stamps.length >= 2) {
        const deltas = [];
        for (let i = 0; i < stamps.length - 1; i++) deltas.push(stamps[i] - stamps[i + 1]);
        const sorted = [...deltas].sort((a, b) => a - b);
        const mean = deltas.reduce((s, d) => s + d, 0) / deltas.length;
        snapshot.onchain.blockTimeMean   = { v: mean, src: 'rpc-sample', tier: TIER.PRIMARY };
        snapshot.onchain.blockTimeMedian = { v: sorted[Math.floor(sorted.length / 2)], src: 'rpc-sample', tier: TIER.PRIMARY };
        snapshot.onchain.blockTimeP95    = { v: sorted[Math.floor(sorted.length * 0.95)], src: 'rpc-sample', tier: TIER.PRIMARY };
        snapshot.onchain.blockSamples    = { v: deltas.length, src: 'rpc-sample', tier: TIER.PRIMARY };
      }
    }
  }

  return snapshot;
}

/**
 * Fetch slow-changing data: governance, GitHub, releases, TVL history
 * Runs every 15 minutes via cron
 */
export async function fetchSlowSnapshot(env) {
  const start = Date.now();

  const [
    gov1, gov2,
    ghRepos, ghCommits, ghReleases, ghPRs, ghIssues, ghRate,
    dlTvlHist, dlStables, dlFees,
  ] = await Promise.all([
    lcdFetch(API.lcdProviders, API.lcdGovV1),
    lcdFetch(API.lcdProviders, API.lcdGovV1Beta1),
    githubFetch(API.ghOrgRepos,  env.GITHUB_TOKEN),
    githubFetch(API.ghCommits,   env.GITHUB_TOKEN),
    githubFetch(API.ghReleases,  env.GITHUB_TOKEN),
    githubFetch(API.ghPRs,       env.GITHUB_TOKEN),
    githubFetch(API.ghIssues,    env.GITHUB_TOKEN),
    githubFetch(API.ghRateLimit, env.GITHUB_TOKEN),
    tieredFetch(API.dlChainTvlHist, { tier: TIER.MEASURED, source: 'defillama-hist',    timeout: 8000 }),
    tieredFetch(API.dlStablesChain, { tier: TIER.MEASURED, source: 'defillama-stables', timeout: 8000 }),
    tieredFetch(API.dlFees,         { tier: TIER.MEASURED, source: 'defillama-fees',    timeout: 8000 }),
  ]);

  const snapshot = {
    type: 'slow',
    ts: new Date().toISOString(),
    fetchLatencyMs: Date.now() - start,
    sources: {},
    governance: {},
    delivery: {},
    defi: {},
  };

  const recordSource = (key, res) => {
    snapshot.sources[key] = { ok: res.ok, latencyMs: res.latencyMs, tier: res.tier, error: res.error };
  };
  recordSource('lcd-gov-v1', gov1);
  recordSource('lcd-gov-v1beta1', gov2);
  recordSource('gh-repos', ghRepos);
  recordSource('gh-commits', ghCommits);
  recordSource('gh-releases', ghReleases);
  recordSource('gh-prs', ghPRs);
  recordSource('gh-issues', ghIssues);
  recordSource('gh-ratelimit', ghRate);
  recordSource('defillama-hist', dlTvlHist);
  recordSource('defillama-stables', dlStables);
  recordSource('defillama-fees', dlFees);

  // Governance — prefer v1, fall back to v1beta1
  if (gov1.ok && gov1.data?.proposals?.length > 0) {
    snapshot.governance.proposals = gov1.data.proposals;
    snapshot.governance.source = 'lcd-v1';
  } else if (gov2.ok && gov2.data?.proposals?.length > 0) {
    snapshot.governance.proposals = gov2.data.proposals;
    snapshot.governance.source = 'lcd-v1beta1';
  }

  // GitHub
  if (ghRepos.ok) snapshot.delivery.repos = ghRepos.data;
  if (ghCommits.ok) snapshot.delivery.commits = ghCommits.data;
  if (ghReleases.ok) snapshot.delivery.releases = ghReleases.data;
  if (ghPRs.ok) {
    const prs = ghPRs.data;
    const last30d = Date.now() - 30 * 86400 * 1000;
    const last7d  = Date.now() - 7 * 86400 * 1000;
    const merged  = prs.filter(p => p.merged_at);
    snapshot.delivery.prVelocity = {
      last7dMerged:  merged.filter(p => new Date(p.merged_at).getTime() > last7d).length,
      last30dMerged: merged.filter(p => new Date(p.merged_at).getTime() > last30d).length,
      openCount:     prs.filter(p => p.state === 'open').length,
    };
  }
  if (ghIssues.ok) {
    const issues = ghIssues.data.filter(i => !i.pull_request);  // exclude PRs
    const open = issues.filter(i => i.state === 'open');
    snapshot.delivery.issueState = {
      openCount: open.length,
      recentOpen: open.slice(0, 5).map(i => ({ number: i.number, title: i.title, created_at: i.created_at, labels: i.labels?.map(l => l.name) || [] })),
    };
  }
  if (ghRate.ok) {
    snapshot.delivery.rateLimit = {
      remaining: ghRate.data?.rate?.remaining,
      reset: ghRate.data?.rate?.reset,
    };
  }

  // DefiLlama
  if (dlTvlHist.ok && Array.isArray(dlTvlHist.data)) {
    snapshot.defi.tvlHistory = dlTvlHist.data.slice(-90);  // last 90 days
    const latest = dlTvlHist.data[dlTvlHist.data.length - 1];
    const ago7d  = dlTvlHist.data[dlTvlHist.data.length - 8];
    const ago30d = dlTvlHist.data[dlTvlHist.data.length - 31];
    const peak = Math.max(...dlTvlHist.data.map(d => d.tvl));
    if (latest) {
      snapshot.defi.tvlNow = { v: latest.tvl, src: 'defillama', tier: TIER.MEASURED };
      snapshot.defi.tvlPeak = { v: peak, src: 'defillama', tier: TIER.MEASURED };
      snapshot.defi.tvlDropFromPeakPct = { v: ((latest.tvl - peak) / peak) * 100, src: 'computed', tier: TIER.MEASURED };
      if (ago7d)  snapshot.defi.tvlChange7dPct  = { v: ((latest.tvl - ago7d.tvl) / ago7d.tvl) * 100,  src: 'computed', tier: TIER.MEASURED };
      if (ago30d) snapshot.defi.tvlChange30dPct = { v: ((latest.tvl - ago30d.tvl) / ago30d.tvl) * 100, src: 'computed', tier: TIER.MEASURED };
    }
  }
  if (dlFees.ok && dlFees.data?.total24h != null) {
    snapshot.defi.fees24h  = { v: dlFees.data.total24h,  src: 'defillama', tier: TIER.MEASURED };
    snapshot.defi.fees7d   = { v: dlFees.data.total7d,   src: 'defillama', tier: TIER.MEASURED };
    snapshot.defi.fees30d  = { v: dlFees.data.total30d,  src: 'defillama', tier: TIER.MEASURED };
  }

  return snapshot;
}
