// ═══════════════════════════════════════════════════════════════════════════
// Fetch utilities — timeout, error tracking, tiered source wrapping
// Every response gets: {value, source, tier, asOf, ok, error, latencyMs}
// ═══════════════════════════════════════════════════════════════════════════

import { TIER } from './constants.js';

/**
 * Tiered fetch — wraps fetch() with:
 *  - AbortController timeout (default 8s)
 *  - Automatic JSON parsing
 *  - Source tier tagging
 *  - Latency measurement
 *  - Uniform error shape
 *
 * Returns: {
 *   ok: boolean,
 *   data: parsed JSON or null,
 *   status: HTTP status,
 *   latencyMs: number,
 *   source: string,
 *   tier: string,
 *   asOf: ISO timestamp,
 *   error: string | null
 * }
 */
export async function tieredFetch(url, opts = {}) {
  const {
    tier = TIER.MEASURED,
    source = 'unknown',
    timeout = 8000,
    headers = {},
    method = 'GET',
    body = null,
  } = opts;

  const start = Date.now();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    const fetchOpts = {
      method,
      headers: {
        'User-Agent': 'sei-terminal-api/0.1 (+https://github.com/sei-terminal)',
        'Accept': 'application/json',
        ...headers,
      },
      signal: controller.signal,
    };
    if (body) fetchOpts.body = typeof body === 'string' ? body : JSON.stringify(body);

    const res = await fetch(url, fetchOpts);
    clearTimeout(timeoutId);

    const latencyMs = Date.now() - start;
    const asOf = new Date().toISOString();

    if (!res.ok) {
      return {
        ok: false, data: null, status: res.status, latencyMs,
        source, tier, asOf,
        error: `HTTP ${res.status} ${res.statusText}`,
      };
    }

    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('json')
      ? await res.json()
      : await res.text();

    return { ok: true, data, status: res.status, latencyMs, source, tier, asOf, error: null };
  } catch (e) {
    clearTimeout(timeoutId);
    return {
      ok: false, data: null, status: 0,
      latencyMs: Date.now() - start,
      source, tier, asOf: new Date().toISOString(),
      error: e.name === 'AbortError' ? `Timeout after ${timeout}ms` : (e.message || String(e)),
    };
  }
}

/**
 * LCD fetch with fallback — tries providers in order
 * Returns first success or final failure
 */
export async function lcdFetch(providers, path, opts = {}) {
  for (const base of providers) {
    const r = await tieredFetch(base + path, {
      ...opts,
      tier: TIER.PRIMARY,
      source: `lcd:${base.replace('https://', '').split('/')[0]}`,
      timeout: opts.timeout || 6000,
    });
    if (r.ok) return { ...r, provider: base };
  }
  return {
    ok: false, data: null,
    tier: TIER.PRIMARY,
    source: 'lcd:all-failed',
    asOf: new Date().toISOString(),
    error: 'All LCD providers failed',
  };
}

/**
 * EVM RPC fetch — JSON-RPC POST to Sei EVM node
 */
export async function evmRpcCall(rpcUrl, method, params = []) {
  return tieredFetch(rpcUrl, {
    method: 'POST',
    body: { jsonrpc: '2.0', id: 1, method, params },
    headers: { 'Content-Type': 'application/json' },
    tier: TIER.PRIMARY,
    source: 'evm-rpc',
    timeout: 6000,
  });
}

/**
 * Etherscan V2 helper — chainid 1329 for Sei
 */
export async function etherscanV2(apiKey, action, extraParams = {}, chainId = 1329) {
  const params = new URLSearchParams({
    chainid: String(chainId),
    module: 'proxy',
    action,
    apikey: apiKey || '',
    ...extraParams,
  });
  return tieredFetch(`https://api.etherscan.io/v2/api?${params}`, {
    tier: TIER.PRIMARY,
    source: 'etherscan-v2',
    timeout: 6000,
  });
}

/**
 * GitHub authed fetch — uses token if provided, 5000/hr vs 60/hr
 */
export async function githubFetch(url, token) {
  const headers = { 'Accept': 'application/vnd.github.v3+json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return tieredFetch(url, {
    headers,
    tier: TIER.PRIMARY,
    source: 'github',
    timeout: 8000,
  });
}

/**
 * Parallel fetch with Promise.all — returns array in input order
 * Each result has the shape returned by tieredFetch
 */
export async function parallelFetch(requests) {
  return Promise.all(requests.map(r => tieredFetch(r.url, r)));
}

/**
 * usei → SEI conversion (LCD returns micro-units as strings)
 */
export const usei = (s) => s ? parseInt(s) / 1e6 : 0;

/**
 * Percentage change helper — returns null if either value missing
 */
export const pctChange = (prev, curr) => {
  if (prev == null || curr == null || prev === 0) return null;
  return ((curr - prev) / prev) * 100;
};

/**
 * Source reliability scoring — given past outcomes, compute hit rate
 */
export function computeHitRate(verified, disputed, total) {
  if (!total) return 0;
  return verified / total;
}
