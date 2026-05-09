// ═══════════════════════════════════════════════════════════════════════════
// Shared constants used across routes and sources
// ═══════════════════════════════════════════════════════════════════════════

// Source tier classification — must match schema.sql and frontend
export const TIER = {
  PRIMARY:  'primary',   // on-chain RPC, audited measurement
  MEASURED: 'measured',  // DefiLlama, CoinGecko, Tokenomist
  MARKET:   'market',    // Polymarket, Kalshi, options-implied
  PRESS:    'press',     // Sei Labs blog, news outlet
  SOCIAL:   'social',    // Twitter/X, Discord
  MODELED:  'modeled',   // our own framework
};

// Signal severity for alerts / deltas
export const SEVERITY = {
  CRITICAL: 'critical',
  HIGH:     'high',
  MEDIUM:   'medium',
  LOW:      'low',
  INFO:     'info',
};

// Endpoint catalog — single source of truth
export const API = {
  // Binance — open CORS, live market data
  binanceTicker:  'https://api.binance.com/api/v3/ticker/24hr?symbol=SEIUSDT',
  binanceDepth:   'https://api.binance.com/api/v3/depth?symbol=SEIUSDT&limit=20',
  binanceKlines:  (interval, limit) => `https://api.binance.com/api/v3/klines?symbol=SEIUSDT&interval=${interval}&limit=${limit}`,
  binanceFunding: 'https://fapi.binance.com/fapi/v1/premiumIndex?symbol=SEIUSDT',
  binanceOI:      'https://fapi.binance.com/fapi/v1/openInterest?symbol=SEIUSDT',
  binanceLS:      'https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=SEIUSDT&period=1h&limit=1',

  // CoinGecko — market cap, supply
  cgPrice:        'https://api.coingecko.com/api/v3/simple/price?ids=sei-network,solana,ethereum,avalanche-2,sui&vs_currencies=usd&include_market_cap=true&include_24hr_vol=true&include_24hr_change=true',
  cgCoin:         'https://api.coingecko.com/api/v3/coins/sei-network?localization=false&tickers=false&community_data=false&developer_data=false',

  // DefiLlama — TVL, stablecoins, fees
  dlChains:       'https://api.llama.fi/v2/chains',
  dlProtocols:    'https://api.llama.fi/protocols',
  dlChainTvlHist: 'https://api.llama.fi/v2/historicalChainTvl/sei',
  dlStablesChain: 'https://stablecoins.llama.fi/stablecoincharts/Sei',
  dlFees:         'https://api.llama.fi/overview/fees/sei',

  // GitHub — delivery metrics
  ghOrgRepos:     'https://api.github.com/orgs/sei-protocol/repos?sort=stars&per_page=12',
  ghCommits:      'https://api.github.com/repos/sei-protocol/sei-chain/commits?per_page=20',
  ghReleases:     'https://api.github.com/repos/sei-protocol/sei-chain/releases?per_page=8',
  ghPRs:          'https://api.github.com/repos/sei-protocol/sei-chain/pulls?state=all&per_page=20&sort=updated',
  ghIssues:       'https://api.github.com/repos/sei-protocol/sei-chain/issues?state=all&per_page=20&sort=updated',
  ghRateLimit:    'https://api.github.com/rate_limit',

  // Sei LCD — Cosmos REST (CORS-blocked from browser, fine from Worker)
  lcdProviders: [
    'https://sei-api.polkachu.com',
    'https://rest.sei-apis.com',
    'https://sei-rest.brocha.in',
    'https://rest-sei.ecostake.com',
  ],
  lcdPool:          '/cosmos/staking/v1beta1/pool',
  lcdSupply:        '/cosmos/bank/v1beta1/supply/by_denom?denom=usei',
  lcdStakingParams: '/cosmos/staking/v1beta1/params',
  lcdValidators:    '/cosmos/staking/v1beta1/validators?status=BOND_STATUS_BONDED&pagination.limit=200&pagination.count_total=true',
  lcdGovV1:         '/cosmos/gov/v1/proposals?pagination.limit=10&pagination.reverse=true',
  lcdGovV1Beta1:    '/cosmos/gov/v1beta1/proposals?pagination.limit=10&pagination.reverse=true',
  lcdParams:        '/cosmos/distribution/v1beta1/params',

  // Sei EVM RPC
  evmRpc: 'https://evm-rpc.sei-apis.com',

  // Etherscan V2 — unified multichain, chainid 1329 for Sei
  etherscanV2: 'https://api.etherscan.io/v2/api',

  // Polymarket — live prediction market odds
  polymarketClarity: 'https://clob.polymarket.com/simplified-markets?condition_id=clarity-act-2026',
  polymarketSearch:  (q) => `https://gamma-api.polymarket.com/markets?q=${encodeURIComponent(q)}`,

  // Seistream — Sei explorer API
  seistreamStats: 'https://api.seistream.app/accounts/top-statistics',
};

// KV keys — snapshot storage pattern
export const KV_KEYS = {
  latest:           'snapshot:latest',                              // most recent snapshot
  byTimestamp:      (ts) => `snapshot:${ts}`,                       // specific snapshot
  fastIndex:        'index:fast',                                   // recent fast snapshots
  slowIndex:        'index:slow',                                   // recent slow snapshots
  claimCache:       (id) => `claim:${id}:latest`,                   // latest outcome per claim
  sourceCache:      (name) => `source:${name}`,                     // cached source response
};

// Snapshot types
export const SNAPSHOT_TYPE = {
  FAST: 'fast',   // every 5 min: price, ticker, on-chain state
  SLOW: 'slow',   // every 15 min: TVL, governance, releases
};

// SEI chain identifiers
export const SEI = {
  EVM_CHAIN_ID: 1329,
  COSMOS_CHAIN_ID: 'pacific-1',
  USEI_DENOM: 'usei',
  USEI_DECIMALS: 1e6,
};

// Cross-chain comparison set
export const CHAINS_COMPARE = [
  { id: 'sei-network',  sym: 'SEI',  dlName: 'Sei' },
  { id: 'solana',       sym: 'SOL',  dlName: 'Solana' },
  { id: 'ethereum',     sym: 'ETH',  dlName: 'Ethereum' },
  { id: 'avalanche-2',  sym: 'AVAX', dlName: 'Avalanche' },
  { id: 'sui',          sym: 'SUI',  dlName: 'Sui' },
];
