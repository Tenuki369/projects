import { useState, useEffect, useCallback } from "react";

// ═══════════════════════════════════════════════════════════════════════════
// SEI TERMINAL v1.0 — Decision Surface
// Consumes live backend at sei-terminal-api.grirajbains62.workers.dev
// ═══════════════════════════════════════════════════════════════════════════

const API_BASE = "https://sei-terminal-api.grirajbains62.workers.dev";

const P = {
  bg: "#020408", s0: "#060a12", s1: "#0a0f18",
  bdr: "#151d2e",
  acc: "#e11d48", accD: "rgba(225,29,72,0.08)",
  g: "#22c55e", gD: "rgba(34,197,94,0.10)",
  r: "#ef4444", rD: "rgba(239,68,68,0.10)",
  a: "#eab308", aD: "rgba(234,179,8,0.10)",
  b: "#3b82f6", bD: "rgba(59,130,246,0.10)",
  p: "#a78bfa", pD: "rgba(167,139,250,0.10)",
  cy: "#22d3ee", cyD: "rgba(34,211,238,0.10)",
  w: "#f1f5f9", d: "#94a3b8", m: "#475569", k: "#1e293b",
};

const F = {
  mono: "'IBM Plex Mono','JetBrains Mono',monospace",
  sans: "'Instrument Sans','DM Sans',system-ui,sans-serif",
};

const TIER_COLOR = {
  primary: P.g, measured: P.cy, market: P.p,
  press: P.b, social: P.a, modeled: P.acc, computed: P.cy,
};

// ═══ UTILS ═══════════════════════════════════════════════════════════════════

const fmt = (n, d = 2) => {
  if (n == null || isNaN(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1e9) return (n / 1e9).toFixed(d) + "B";
  if (abs >= 1e6) return (n / 1e6).toFixed(d) + "M";
  if (abs >= 1e3) return (n / 1e3).toFixed(d) + "K";
  if (abs >= 1)   return n.toFixed(d);
  if (abs >= 0.01) return n.toFixed(4);
  return n.toFixed(6);
};

const fmtUsd = (n, d = 2) => n == null ? "—" : "$" + fmt(n, d);
const fmtPct = (n, d = 2) => n == null ? "—" : (n >= 0 ? "+" : "") + n.toFixed(d) + "%";
const ago = (iso) => {
  if (!iso) return "—";
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return s + "s ago";
  if (s < 3600) return Math.floor(s / 60) + "m ago";
  if (s < 86400) return Math.floor(s / 3600) + "h ago";
  return Math.floor(s / 86400) + "d ago";
};

// ═══ PRIMITIVES ══════════════════════════════════════════════════════════════

const Badge = ({ label, c = P.d, small = false }) => (
  <span style={{
    display: "inline-block", padding: small ? "1px 4px" : "2px 6px", borderRadius: 2,
    fontSize: small ? 7 : 8, fontFamily: F.mono, fontWeight: 700,
    letterSpacing: "0.05em", textTransform: "uppercase",
    color: c, background: c + "22", whiteSpace: "nowrap",
  }}>{label}</span>
);

const TierBadge = ({ tier }) => tier ? <Badge label={tier} c={TIER_COLOR[tier] || P.d} small /> : null;

const Sec = ({ label, color = P.d, children, right }) => (
  <div style={{ marginBottom: 14 }}>
    <div style={{
      display: "flex", justifyContent: "space-between", alignItems: "baseline",
      borderBottom: `1px solid ${P.bdr}`, paddingBottom: 4, marginBottom: 8,
    }}>
      <span style={{
        fontSize: 10, fontFamily: F.mono, color,
        letterSpacing: "0.1em", textTransform: "uppercase", fontWeight: 700,
      }}>{label}</span>
      {right && <span style={{ fontSize: 8, fontFamily: F.mono, color: P.m }}>{right}</span>}
    </div>
    {children}
  </div>
);

const Row = ({ l, v, c, tag, tagC, sub }) => (
  <div style={{ padding: "3px 0", borderBottom: `1px solid ${P.bdr}` }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
      <span style={{ color: P.m, fontFamily: F.mono, fontSize: 10 }}>{l}</span>
      <span style={{ color: c || P.w, fontFamily: F.mono, fontSize: 10, fontWeight: 600, display: "flex", alignItems: "center", gap: 5 }}>
        {tag && <Badge label={tag} c={tagC || P.d} small />}
        {v}
      </span>
    </div>
    {sub && <div style={{ fontSize: 8, fontFamily: F.mono, color: P.m, marginTop: 1 }}>{sub}</div>}
  </div>
);

const DataPt = ({ dp, suffix = "", prefix = "" }) => {
  if (!dp) return <span style={{ color: P.m }}>—</span>;
  const v = typeof dp.v === "number" ? fmt(dp.v, 2) : dp.v;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
      <TierBadge tier={dp.tier} />
      <span style={{ color: P.w, fontWeight: 600 }}>{prefix}{v}{suffix}</span>
    </span>
  );
};

// ═══ BACKEND HOOK ════════════════════════════════════════════════════════════

function useBackend() {
  const [snapshot, setSnapshot]   = useState(null);
  const [delta, setDelta]         = useState(null);
  const [claims, setClaims]       = useState([]);
  const [health, setHealth]       = useState(null);
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState(null);
  const [lastFetch, setLastFetch] = useState(null);

  const fetchAll = useCallback(async () => {
    try {
      const [snapR, deltaR, claimsR, healthR] = await Promise.all([
        fetch(`${API_BASE}/api/snapshot`),
        fetch(`${API_BASE}/api/delta?since=${Math.floor(Date.now() / 1000) - 86400}`).catch(() => null),
        fetch(`${API_BASE}/api/claims`),
        fetch(`${API_BASE}/api/health`),
      ]);
      const snap  = await snapR.json();
      const dlt   = deltaR ? await deltaR.json().catch(() => null) : null;
      const claim = await claimsR.json();
      const hlt   = await healthR.json();

      setSnapshot(snap);
      setDelta(dlt);
      setClaims(claim.claims || []);
      setHealth(hlt);
      setLastFetch(new Date().toISOString());
      setError(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
    const id = setInterval(fetchAll, 60000);
    return () => clearInterval(id);
  }, [fetchAll]);

  return { snapshot, delta, claims, health, loading, error, lastFetch, refresh: fetchAll };
}

// ═══ SURFACE 1 — SIGNAL BOARD ════════════════════════════════════════════════

function SignalBoard({ snapshot, delta, lastFetch }) {
  const price      = snapshot?.market?.price?.v;
  const change24h  = snapshot?.market?.change24h?.v;
  const funding    = snapshot?.market?.fundingRate?.v;
  const oi         = snapshot?.market?.openInterest?.v;
  const chainTvl   = snapshot?.onchain?.chainTvl?.v;
  const nakamoto   = snapshot?.onchain?.nakamotoCoeff?.v;
  const blockTime  = snapshot?.onchain?.blockTimeMean?.v;
  const activeVals = snapshot?.onchain?.activeValidators?.v;
  const fees24h    = snapshot?.defi?.fees24h?.v;
  const tvlDropPct = snapshot?.defi?.tvlDropFromPeakPct?.v;
  const marketCap  = snapshot?.market?.marketCap?.v;

  const pF = fees24h && marketCap ? marketCap / (fees24h * 365) : null;

  const cards = [
    {
      label: "SEI / USD",
      value: price != null ? `$${price.toFixed(5)}` : "—",
      delta: change24h,
      tier: snapshot?.market?.price?.tier,
      color: change24h > 0 ? P.g : change24h < 0 ? P.r : P.w,
    },
    { label: "24h Volume", value: fmtUsd(snapshot?.market?.volume24h?.v, 1), tier: "primary" },
    {
      label: "Funding (1h)",
      value: funding != null ? `${(funding * 100).toFixed(4)}%` : "—",
      sub: funding > 0 ? "longs pay" : funding < 0 ? "shorts pay" : "neutral",
      tier: "primary",
      color: funding > 0 ? P.a : funding < 0 ? P.b : P.w,
    },
    { label: "Open Interest", value: fmtUsd(oi, 1), tier: "primary" },
    {
      label: "Chain TVL",
      value: fmtUsd(chainTvl, 1),
      sub: tvlDropPct != null ? `${tvlDropPct.toFixed(0)}% from peak` : null,
      tier: "measured",
      color: tvlDropPct != null && tvlDropPct < -50 ? P.r : P.w,
    },
    {
      label: "24h Fees",
      value: fmtUsd(fees24h, 0),
      sub: pF != null ? `P/F: ${fmt(pF, 0)}x` : null,
      tier: "measured",
      color: pF != null && pF > 10000 ? P.r : P.w,
    },
    {
      label: "Block Time",
      value: blockTime != null ? `${blockTime.toFixed(2)}s` : "—",
      sub: "20-block mean",
      tier: "primary",
    },
    {
      label: "Nakamoto Coeff",
      value: nakamoto != null ? `${nakamoto}` : "—",
      sub: activeVals != null ? `of ${activeVals} validators` : null,
      tier: "measured",
      color: nakamoto != null && nakamoto < 5 ? P.r : nakamoto < 10 ? P.a : P.g,
    },
  ];

  const signals = delta?.signals || [];
  const elapsedHrs = delta ? Math.floor((delta.elapsed_seconds || 0) / 3600) : null;

  return (
    <div>
      <Sec label="◆ SIGNAL BOARD" color={P.cy} right={`fetched ${ago(lastFetch)}`}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6, marginBottom: 12 }}>
          {cards.map((c, i) => (
            <div key={i} style={{ background: P.s1, border: `1px solid ${P.bdr}`, borderRadius: 3, padding: "8px 10px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                <span style={{ fontSize: 8, fontFamily: F.mono, color: P.m, letterSpacing: "0.08em", textTransform: "uppercase" }}>
                  {c.label}
                </span>
                <TierBadge tier={c.tier} />
              </div>
              <div style={{ fontSize: 14, fontFamily: F.mono, color: c.color || P.w, fontWeight: 700, lineHeight: 1.1 }}>
                {c.value}
              </div>
              {(c.delta != null || c.sub) && (
                <div style={{
                  fontSize: 8, fontFamily: F.mono,
                  color: c.delta != null ? (c.delta > 0 ? P.g : P.r) : P.m,
                  marginTop: 2,
                }}>
                  {c.delta != null ? fmtPct(c.delta) : c.sub}
                </div>
              )}
            </div>
          ))}
        </div>
      </Sec>

      <Sec
        label="▶ CHANGES SINCE 24h AGO"
        color={P.acc}
        right={elapsedHrs != null ? `span: ${elapsedHrs}h` : "history building"}
      >
        {signals.length === 0 ? (
          <div style={{ padding: 10, background: P.s1, border: `1px solid ${P.bdr}`, borderRadius: 3, fontSize: 9, fontFamily: F.mono, color: P.d, textAlign: "center", lineHeight: 1.5 }}>
            {delta?.error
              ? <>
                  <div style={{ color: P.a, marginBottom: 4 }}>{delta.error}</div>
                  <div>{delta.hint || "Snapshot history is building. Check back in 24h for full delta."}</div>
                </>
              : "No material moves detected in last 24h."}
          </div>
        ) : (
          signals.map((s, i) => (
            <div key={i} style={{
              padding: "8px 10px", marginBottom: 4,
              background: s.severity === "critical" ? P.rD : s.severity === "high" ? P.aD : P.s1,
              border: `1px solid ${s.severity === "critical" ? P.r + "40" : s.severity === "high" ? P.a + "40" : P.bdr}`,
              borderRadius: 3,
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 2 }}>
                <span style={{ fontSize: 10, fontFamily: F.mono, color: P.w, fontWeight: 700 }}>{s.metric}</span>
                <Badge label={s.severity} c={
                  s.severity === "critical" ? P.r :
                  s.severity === "high" ? P.a :
                  s.severity === "medium" ? P.b : P.m
                } />
              </div>
              <div style={{ fontSize: 9, fontFamily: F.mono, color: P.d, marginBottom: 2 }}>
                {s.from} → {s.to} <span style={{ color: s.deltaPct > 0 ? P.g : P.r, fontWeight: 700 }}>({fmtPct(s.deltaPct)})</span>
              </div>
              <div style={{ fontSize: 8, fontFamily: F.mono, color: P.m, fontStyle: "italic" }}>{s.interpretation}</div>
            </div>
          ))
        )}
      </Sec>
    </div>
  );
}

// ═══ SURFACE 2 — RISK GAUGES ═════════════════════════════════════════════════

function Gauge({ label, value, unit = "", min, max, thresholds = [], color = P.cy, sub, valueFmt }) {
  if (value == null) {
    return (
      <div style={{ background: P.s1, border: `1px solid ${P.bdr}`, borderRadius: 3, padding: 10 }}>
        <div style={{ fontSize: 8, fontFamily: F.mono, color: P.m, letterSpacing: "0.08em", textTransform: "uppercase" }}>
          {label}
        </div>
        <div style={{ fontSize: 14, fontFamily: F.mono, color: P.m, marginTop: 4 }}>no data</div>
      </div>
    );
  }

  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  const active = thresholds.filter(t => value >= t.at).pop();
  const displayValue = valueFmt ? valueFmt(value) : (typeof value === "number" ? value.toFixed(2) : value);

  return (
    <div style={{ background: P.s1, border: `1px solid ${P.bdr}`, borderRadius: 3, padding: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
        <span style={{ fontSize: 8, fontFamily: F.mono, color: P.m, letterSpacing: "0.08em", textTransform: "uppercase" }}>
          {label}
        </span>
        {active && <Badge label={active.label} c={active.color} small />}
      </div>

      <div style={{ fontSize: 14, fontFamily: F.mono, color: active?.color || color, fontWeight: 700, lineHeight: 1, marginBottom: 6 }}>
        {displayValue}{unit}
      </div>

      <div style={{ position: "relative", height: 4, background: P.k, borderRadius: 2, marginBottom: 4 }}>
        <div style={{
          position: "absolute", top: 0, left: 0, bottom: 0, width: `${pct}%`,
          background: active?.color || color, borderRadius: 2,
        }} />
        {thresholds.map((t, i) => {
          const p = ((t.at - min) / (max - min)) * 100;
          if (p < 0 || p > 100) return null;
          return <div key={i} style={{ position: "absolute", top: -1, bottom: -1, left: `${p}%`, width: 1, background: t.color, opacity: 0.6 }} />;
        })}
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 7, fontFamily: F.mono, color: P.m }}>
        <span>{min}{unit}</span>
        <span>{max}{unit}</span>
      </div>

      {sub && <div style={{ fontSize: 8, fontFamily: F.mono, color: P.m, marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

function RiskGauges({ snapshot }) {
  const funding    = snapshot?.market?.fundingRate?.v;
  const fundingPct = funding != null ? funding * 100 : null;
  const change24h  = snapshot?.market?.change24h?.v;
  const nakamoto   = snapshot?.onchain?.nakamotoCoeff?.v;
  const top10Pct   = snapshot?.onchain?.top10Pct?.v;
  const marketCap  = snapshot?.market?.marketCap?.v;
  const fees24h    = snapshot?.defi?.fees24h?.v;
  const tvlNow     = snapshot?.defi?.tvlNow?.v || snapshot?.onchain?.chainTvl?.v;
  const tvlPeak    = snapshot?.defi?.tvlPeak?.v;
  const tvlPct     = tvlNow && tvlPeak ? (tvlNow / tvlPeak) * 100 : null;
  const pF         = fees24h && marketCap ? marketCap / (fees24h * 365) : null;

  return (
    <div>
      <Sec label="◈ RISK GAUGES" color={P.p}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6, marginBottom: 10 }}>
          <Gauge
            label="Funding rate"
            value={fundingPct} unit="%" min={-0.05} max={0.05} color={P.cy}
            thresholds={[
              { at: -0.03, label: "SHORTS HEAVY", color: P.b },
              { at: -0.01, label: "shorts pay", color: P.cy },
              { at: 0.01, label: "longs pay", color: P.a },
              { at: 0.03, label: "LONGS HEAVY", color: P.r },
            ]}
            sub={funding != null ? (funding > 0 ? "Longs pay shorts" : "Shorts pay longs") : null}
          />

          <Gauge
            label="24h price change"
            value={change24h} unit="%" min={-10} max={10} color={P.cy}
            thresholds={[
              { at: -5, label: "DOWN", color: P.r },
              { at: 5,  label: "UP",   color: P.g },
            ]}
          />

          <Gauge
            label="Nakamoto coeff"
            value={nakamoto} min={1} max={30}
            color={nakamoto != null && nakamoto < 5 ? P.r : nakamoto != null && nakamoto < 10 ? P.a : P.g}
            thresholds={[
              { at: 1,  label: "CENTRAL",   color: P.r },
              { at: 10, label: "OK",        color: P.a },
              { at: 20, label: "DECENTRAL", color: P.g },
            ]}
            sub="Min validators to halt"
          />

          <Gauge
            label="Top-10 validator %"
            value={top10Pct} unit="%" min={0} max={100}
            color={top10Pct != null && top10Pct > 67 ? P.r : top10Pct != null && top10Pct > 50 ? P.a : P.g}
            thresholds={[
              { at: 50, label: "CONCERN",  color: P.a },
              { at: 67, label: "CRITICAL", color: P.r },
            ]}
          />

          <Gauge
            label="P/F ratio"
            value={pF} unit="x" min={0} max={50000}
            valueFmt={(v) => fmt(v, 0)}
            color={pF != null && pF > 10000 ? P.r : pF != null && pF > 1000 ? P.a : P.g}
            thresholds={[
              { at: 100,   label: "MATURE",  color: P.g },
              { at: 1000,  label: "RICH",    color: P.a },
              { at: 10000, label: "EXTREME", color: P.r },
            ]}
            sub="Lower = better fee capture"
          />

          <Gauge
            label="TVL vs peak"
            value={tvlPct} unit="%" min={0} max={100}
            color={tvlPct != null && tvlPct < 20 ? P.r : P.cy}
            thresholds={[
              { at: 20, label: "RESET",    color: P.r },
              { at: 50, label: "DRAWDOWN", color: P.a },
              { at: 80, label: "HEALTHY",  color: P.g },
            ]}
            sub={tvlPeak ? `Peak: ${fmtUsd(tvlPeak, 0)}` : null}
          />
        </div>

        <div style={{ padding: 8, background: P.s1, border: `1px solid ${P.bdr}`, borderRadius: 2, fontSize: 8, fontFamily: F.mono, color: P.m, lineHeight: 1.5 }}>
          Gauges show position in threshold bands. Percentile-vs-history gauges activate once backend has 30+ days snapshot history.
        </div>
      </Sec>
    </div>
  );
}

// ═══ SURFACE 3 — COUNTER-THESIS ══════════════════════════════════════════════

const BEAR_THESES = [
  {
    thesis: "TVL collapse signals capital exit",
    liveCheck: (s) => {
      const now = s?.defi?.tvlNow?.v || s?.onchain?.chainTvl?.v;
      const peak = s?.defi?.tvlPeak?.v;
      if (!now || !peak) return { status: "awaiting-data", evidence: null };
      const pct = ((now - peak) / peak) * 100;
      return {
        status: pct < -70 ? "STRONG" : pct < -40 ? "DEVELOPING" : "WEAKENING",
        evidence: `TVL: ${fmtUsd(now, 1)} vs peak ${fmtUsd(peak, 1)} (${fmtPct(pct)})`,
      };
    },
    falsify: "TVL recovers to 50%+ of peak within 90 days",
    severity: "critical",
  },
  {
    thesis: "Real yield is deeply negative",
    liveCheck: () => ({
      status: "STRONG",
      evidence: "~5% staking APR vs 10-22% estimated annual emissions = −5% to −17% real yield",
    }),
    falsify: "Emissions reduced via governance OR fee revenue scales 50x",
    severity: "critical",
  },
  {
    thesis: "Fee capture negligible vs market cap",
    liveCheck: (s) => {
      const fees = s?.defi?.fees24h?.v;
      const mcap = s?.market?.marketCap?.v;
      if (!fees || !mcap) return { status: "awaiting-data", evidence: null };
      const pf = mcap / (fees * 365);
      return {
        status: pf > 10000 ? "STRONG" : pf > 1000 ? "DEVELOPING" : "WEAKENING",
        evidence: `P/F = ${fmt(pf, 0)}x ($${fmt(fees, 0)}/day fees vs ${fmtUsd(mcap, 0)} market cap)`,
      };
    },
    falsify: "Daily fees scale to $10K+ sustainably (50x current)",
    severity: "high",
  },
  {
    thesis: "Marketing overstates vs measurement",
    liveCheck: () => ({
      status: "STRONG",
      evidence: "sei.io: 200K TPS advertised (Giga TARGET, not current). Real: 12.5K–20K. RWA $146M press vs ~$41–65M on-chain",
    }),
    falsify: "Independent third-party benchmark confirms marketing claims",
    severity: "medium",
  },
  {
    thesis: "IBC migration strand risk",
    liveCheck: (s) => {
      const proposals = s?.governance?.proposals || [];
      const hasIbc = proposals.some(p => {
        const t = p?.content?.title || p?.title || p?.messages?.[0]?.content?.title || "";
        return /IBC|disable/i.test(t);
      });
      return {
        status: hasIbc ? "STRONG" : "DEVELOPING",
        evidence: hasIbc ? "IBC-related governance proposal detected in live feed" : "v6.4 kill switch armed — awaiting gov vote",
      };
    },
    falsify: "Migration window extends OR rollback mechanism added",
    severity: "critical",
  },
  {
    thesis: "SOL / Hyperliquid compete in same niche with deeper liquidity",
    liveCheck: () => ({
      status: "STRONG",
      evidence: "Hyperliquid leads perp-DEX category. SOL has ~100x Sei TVL.",
    }),
    falsify: "Sei wins meaningful share in HFT/perps DEX category in 2026",
    severity: "high",
  },
];

function CounterThesis({ snapshot }) {
  const order = { STRONG: 0, DEVELOPING: 1, WEAKENING: 2, "awaiting-data": 3 };
  const evaluated = BEAR_THESES
    .map(b => ({ ...b, ...b.liveCheck(snapshot) }))
    .sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));

  return (
    <div>
      <div style={{ background: P.rD, border: `1px solid ${P.r}40`, borderRadius: 3, padding: 10, marginBottom: 14 }}>
        <div style={{ fontSize: 10, fontFamily: F.mono, color: P.r, fontWeight: 700, letterSpacing: "0.08em", marginBottom: 4 }}>
          ▼ COUNTER-THESIS BOARD
        </div>
        <div style={{ fontSize: 9, fontFamily: F.mono, color: P.w, lineHeight: 1.5 }}>
          Every bear case, falsification condition, and current live status. Evaluated against snapshot data every minute.
        </div>
      </div>

      <Sec label={`BEAR CASES · ${evaluated.length}`} color={P.r}>
        {evaluated.map((b, i) => (
          <div key={i} style={{
            padding: 8, marginBottom: 6,
            background: b.status === "STRONG" ? P.rD : P.s1,
            border: `1px solid ${b.status === "STRONG" ? P.r + "40" : P.bdr}`,
            borderRadius: 3,
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 6, marginBottom: 4 }}>
              <span style={{ fontSize: 10, fontFamily: F.mono, color: P.w, fontWeight: 600, flex: 1 }}>
                {b.thesis}
              </span>
              <Badge label={b.status.replace("-", " ")} c={
                b.status === "STRONG" ? P.r :
                b.status === "DEVELOPING" ? P.a :
                b.status === "WEAKENING" ? P.g : P.m
              } small />
            </div>
            {b.evidence && (
              <div style={{ fontSize: 9, fontFamily: F.mono, color: P.d, marginBottom: 4, lineHeight: 1.4 }}>
                <span style={{ color: P.cy }}>evidence: </span>{b.evidence}
              </div>
            )}
            <div style={{ fontSize: 8, fontFamily: F.mono, color: P.acc, lineHeight: 1.4 }}>
              <span style={{ color: P.m }}>falsify: </span>{b.falsify}
            </div>
          </div>
        ))}
      </Sec>
    </div>
  );
}

// ═══ SURFACE 4 — CALIBRATION LOG ═════════════════════════════════════════════

function Calibration({ claims }) {
  const [filter, setFilter] = useState("ALL");
  const cats = ["ALL", "PERF", "ADOP", "BIZ"];
  const list = filter === "ALL" ? claims : claims.filter(c => c.category === filter);

  const statusColor = s => {
    if (!s) return P.m;
    if (s.includes("live-verified"))    return P.g;
    if (s.includes("disputed") || s.includes("vanity") || s.includes("marketing")) return P.r;
    if (s.includes("unverified"))       return P.a;
    if (s.includes("stale") || s.includes("partial")) return P.a;
    if (s.includes("future"))           return P.p;
    if (s.includes("spec"))             return P.cy;
    if (s.includes("press"))            return P.b;
    return P.m;
  };

  return (
    <div>
      <div style={{ background: P.pD, border: `1px solid ${P.p}40`, borderRadius: 3, padding: 10, marginBottom: 14 }}>
        <div style={{ fontSize: 10, fontFamily: F.mono, color: P.p, fontWeight: 700, letterSpacing: "0.08em", marginBottom: 4 }}>
          ◆ CALIBRATION LOG
        </div>
        <div style={{ fontSize: 9, fontFamily: F.mono, color: P.w, lineHeight: 1.5 }}>
          Every tracked claim with current status. Auto-resolves hourly against live snapshot data where possible.
        </div>
      </div>

      <div style={{ display: "flex", gap: 4, marginBottom: 10 }}>
        {cats.map(c => (
          <button key={c} onClick={() => setFilter(c)} style={{
            flex: 1, padding: "4px 6px",
            background: filter === c ? P.p + "22" : P.s1,
            border: `1px solid ${filter === c ? P.p : P.bdr}`,
            borderRadius: 2, fontSize: 8, fontFamily: F.mono, fontWeight: 700,
            color: filter === c ? P.p : P.d, cursor: "pointer",
          }}>{c}</button>
        ))}
      </div>

      <Sec label={`CLAIMS · ${list.length} of ${claims.length}`} color={P.p}>
        {list.length === 0 && (
          <div style={{ padding: 10, background: P.s1, fontSize: 9, fontFamily: F.mono, color: P.d, textAlign: "center" }}>
            No claims loaded yet.
          </div>
        )}
        {list.map((c, i) => {
          let stated = c.stated_metric;
          if (stated && typeof stated === "string") {
            try { stated = JSON.parse(stated); } catch { /* keep as string */ }
          }
          return (
            <div key={c.id || i} style={{
              background: P.s1, border: `1px solid ${P.bdr}`, borderRadius: 2, padding: 8, marginBottom: 6,
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 6, marginBottom: 4 }}>
                <span style={{ fontSize: 10, fontFamily: F.mono, color: P.w, fontWeight: 600, lineHeight: 1.4, flex: 1 }}>
                  "{c.claim_text}"
                </span>
                <div style={{ display: "flex", flexDirection: "column", gap: 2, alignItems: "flex-end" }}>
                  <Badge label={(c.status || "").replace(/-/g, " ")} c={statusColor(c.status)} small />
                  <TierBadge tier={c.source_tier} />
                </div>
              </div>
              <div style={{ fontSize: 8, fontFamily: F.mono, color: P.m, marginBottom: 3 }}>
                {c.source_name} · {c.claim_date} · <span style={{ color: P.cy }}>{c.category}</span>
              </div>
              {stated && (
                <div style={{ fontSize: 9, fontFamily: F.mono, color: P.cy, marginBottom: 2 }}>
                  ◇ {typeof stated === "object" ? JSON.stringify(stated).slice(0, 120) : String(stated).slice(0, 120)}
                </div>
              )}
              <div style={{ fontSize: 8, fontFamily: F.mono, color: P.m, marginTop: 4, paddingTop: 4, borderTop: `1px solid ${P.bdr}`, lineHeight: 1.4 }}>
                <span style={{ color: P.cy }}>verify: </span>{c.verify_method}
              </div>
              {c.falsify_cond && (
                <div style={{ fontSize: 8, fontFamily: F.mono, color: P.acc, marginTop: 2, lineHeight: 1.4 }}>
                  <span style={{ color: P.m }}>falsify: </span>{c.falsify_cond}
                </div>
              )}
            </div>
          );
        })}
      </Sec>
    </div>
  );
}

// ═══ SURFACE 5 — REFERENCE ═══════════════════════════════════════════════════

function Reference({ snapshot, health }) {
  const releases    = snapshot?.delivery?.releases?.slice(0, 5) || [];
  const proposals   = snapshot?.governance?.proposals?.slice(0, 5) || [];
  const protocols   = snapshot?.onchain?.protocols?.v?.slice(0, 8) || [];
  const prVelocity  = snapshot?.delivery?.prVelocity || {};
  const rateLimit   = snapshot?.delivery?.rateLimit || {};
  const tvlHistory  = snapshot?.defi?.tvlHistory || [];

  const fundingPct = snapshot?.market?.fundingRate ? { ...snapshot.market.fundingRate, v: snapshot.market.fundingRate.v * 100 } : null;

  return (
    <div>
      <Sec label="MARKET SNAPSHOT" color={P.cy}>
        <Row l="Price" v={<DataPt dp={snapshot?.market?.price} prefix="$" />} />
        <Row l="24h Change" v={<DataPt dp={snapshot?.market?.change24h} suffix="%" />} />
        <Row l="24h Volume" v={<DataPt dp={snapshot?.market?.volume24h} prefix="$" />} />
        <Row l="24h High" v={<DataPt dp={snapshot?.market?.high24h} prefix="$" />} />
        <Row l="24h Low" v={<DataPt dp={snapshot?.market?.low24h} prefix="$" />} />
        <Row l="Spread" v={<DataPt dp={snapshot?.market?.spread} suffix="%" />} />
        <Row l="Market Cap" v={<DataPt dp={snapshot?.market?.marketCap} prefix="$" />} />
        <Row l="Funding Rate" v={<DataPt dp={fundingPct} suffix="%" />} />
        <Row l="Mark Price" v={<DataPt dp={snapshot?.market?.markPrice} prefix="$" />} />
        <Row l="Open Interest" v={<DataPt dp={snapshot?.market?.openInterest} prefix="$" />} />
        <Row l="L/S Ratio" v={<DataPt dp={snapshot?.market?.longShortRatio} />} />
      </Sec>

      <Sec label="ON-CHAIN STATE" color={P.g}>
        <Row l="Chain TVL" v={<DataPt dp={snapshot?.onchain?.chainTvl} prefix="$" />} />
        <Row l="Latest Block" v={<DataPt dp={snapshot?.onchain?.latestBlock} />} />
        <Row l="Block Time Mean" v={<DataPt dp={snapshot?.onchain?.blockTimeMean} suffix="s" />} />
        <Row l="Block Time Median" v={<DataPt dp={snapshot?.onchain?.blockTimeMedian} suffix="s" />} />
        <Row l="Staked SEI" v={<DataPt dp={snapshot?.onchain?.stakedSei} />} />
        <Row l="Total Supply SEI" v={<DataPt dp={snapshot?.onchain?.totalSupplySei} />} />
        <Row l="Active Validators" v={<DataPt dp={snapshot?.onchain?.activeValidators} />} />
        <Row l="Nakamoto Coeff" v={<DataPt dp={snapshot?.onchain?.nakamotoCoeff} />} />
        <Row l="Top-10 Validator %" v={<DataPt dp={snapshot?.onchain?.top10Pct} suffix="%" />} />
        <Row l="Unbonding Days" v={<DataPt dp={snapshot?.onchain?.unbondingDays} suffix="d" />} />
        <Row l="Gas Price" v={<DataPt dp={snapshot?.onchain?.gasPriceGwei} suffix=" gwei" />} />
      </Sec>

      {protocols.length > 0 && (
        <Sec label={`TOP PROTOCOLS · ${protocols.length}`} color={P.b}>
          {protocols.map((p, i) => (
            <Row
              key={i}
              l={<span>{p.name} <span style={{ color: P.m }}>· {p.category}</span></span>}
              v={<span style={{ color: P.w }}>{fmtUsd(p.tvl, 1)}</span>}
            />
          ))}
        </Sec>
      )}

      <Sec label="DEFI" color={P.cy}>
        <Row l="TVL Now" v={<DataPt dp={snapshot?.defi?.tvlNow} prefix="$" />} />
        <Row l="TVL Peak" v={<DataPt dp={snapshot?.defi?.tvlPeak} prefix="$" />} />
        <Row l="TVL vs Peak" v={<DataPt dp={snapshot?.defi?.tvlDropFromPeakPct} suffix="%" />} />
        <Row l="7d TVL Change" v={<DataPt dp={snapshot?.defi?.tvlChange7dPct} suffix="%" />} />
        <Row l="30d TVL Change" v={<DataPt dp={snapshot?.defi?.tvlChange30dPct} suffix="%" />} />
        <Row l="24h Fees" v={<DataPt dp={snapshot?.defi?.fees24h} prefix="$" />} />
        <Row l="7d Fees" v={<DataPt dp={snapshot?.defi?.fees7d} prefix="$" />} />
        <Row l="TVL History" v={<span style={{ color: P.cy }}>{tvlHistory.length} days</span>} />
      </Sec>

      {releases.length > 0 && (
        <Sec label={`RECENT RELEASES · ${releases.length}`} color={P.acc}>
          {releases.map((r, i) => (
            <div key={i} style={{ padding: "4px 0", borderBottom: i < releases.length - 1 ? `1px solid ${P.bdr}` : "none" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 10, fontFamily: F.mono, color: P.acc, fontWeight: 700 }}>{r.tag_name}</span>
                <span style={{ fontSize: 9, fontFamily: F.mono, color: P.m }}>{(r.published_at || "").split("T")[0]}</span>
              </div>
              <div style={{ fontSize: 9, fontFamily: F.mono, color: P.d, marginTop: 2 }}>
                {(r.name || "").substring(0, 80)}
              </div>
            </div>
          ))}
        </Sec>
      )}

      {proposals.length > 0 && (
        <Sec label={`GOVERNANCE · ${proposals.length}`} color={P.a}>
          {proposals.map((p, i) => {
            const id = p.id || p.proposal_id || "?";
            const title = p.content?.title || p.title || p.messages?.[0]?.content?.title || "(untitled)";
            const status = (p.status || "").replace("PROPOSAL_STATUS_", "");
            const statusC = /PASSED/.test(status) ? P.g : /REJECTED|FAILED/.test(status) ? P.r : /VOTING/.test(status) ? P.a : P.m;
            return (
              <div key={i} style={{ padding: "4px 0", borderBottom: i < proposals.length - 1 ? `1px solid ${P.bdr}` : "none" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: 10, fontFamily: F.mono, color: P.a, fontWeight: 700 }}>#{id}</span>
                  <Badge label={status || "UNKNOWN"} c={statusC} small />
                </div>
                <div style={{ fontSize: 9, fontFamily: F.mono, color: P.d, marginTop: 2 }}>
                  {title.substring(0, 90)}
                </div>
              </div>
            );
          })}
        </Sec>
      )}

      <Sec label="DELIVERY" color={P.b}>
        <Row l="PRs merged (7d)" v={prVelocity.last7dMerged ?? "—"} />
        <Row l="PRs merged (30d)" v={prVelocity.last30dMerged ?? "—"} />
        <Row l="PRs open" v={prVelocity.openCount ?? "—"} />
        <Row l="Issues open" v={snapshot?.delivery?.issueState?.openCount ?? "—"} />
        <Row l="GitHub rate-limit left" v={rateLimit.remaining ?? "—"} />
      </Sec>

      <Sec label="BACKEND HEALTH" color={P.m}>
        <Row l="Snapshot age" v={`${health?.kv?.age_seconds ?? "—"}s`} tag={health?.kv?.age_status} tagC={
          health?.kv?.age_status === "fresh" ? P.g :
          health?.kv?.age_status === "stale" ? P.a : P.r
        } />
        <Row l="Sources healthy" v={`${health?.kv?.sources_healthy ?? "—"} / ${health?.kv?.sources_total ?? "—"}`} />
        <Row l="Claims in DB" v={health?.d1?.claims ?? "—"} />
        <Row l="Snapshot index rows" v={health?.d1?.snapshot_index_rows ?? "—"} />
      </Sec>
    </div>
  );
}

// ═══ ORCHESTRATOR ════════════════════════════════════════════════════════════

export default function App() {
  const [tab, setTab] = useState("signal");
  const { snapshot, delta, claims, health, loading, error, lastFetch, refresh } = useBackend();

  const tabs = [
    { id: "signal", label: "SIGNAL", color: P.cy },
    { id: "risk",   label: "RISK",   color: P.p  },
    { id: "bear",   label: "BEAR",   color: P.r  },
    { id: "calib",  label: "CALIB",  color: P.p  },
    { id: "ref",    label: "REF",    color: P.d  },
  ];

  return (
    <div style={{ minHeight: "100vh", background: P.bg, color: P.w, fontFamily: F.sans }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600;700&family=Instrument+Sans:wght@400;500;600;700&display=swap');*{box-sizing:border-box;margin:0;padding:0}::-webkit-scrollbar{width:0;display:none}`}</style>

      {/* Header */}
      <div style={{
        display: "flex", justifyContent: "space-between", alignItems: "center",
        padding: "8px 12px", borderBottom: `1px solid ${P.bdr}`, background: P.s0,
      }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
          <span style={{ fontSize: 14, fontFamily: F.mono, fontWeight: 700, color: P.acc, letterSpacing: "0.08em" }}>SEI</span>
          <span style={{ fontSize: 8, fontFamily: F.mono, color: P.m, letterSpacing: "0.05em" }}>TERMINAL v1.0 · LIVE</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{
            display: "inline-block", width: 6, height: 6, borderRadius: "50%",
            background: error ? P.r : loading ? P.a : P.g,
          }} />
          <span style={{ fontSize: 8, fontFamily: F.mono, color: P.m }}>
            {error ? "error" : loading ? "loading" : `updated ${ago(lastFetch)}`}
          </span>
          <button onClick={refresh} style={{
            padding: "2px 6px", background: P.s1, border: `1px solid ${P.bdr}`, borderRadius: 2,
            color: P.d, fontSize: 8, fontFamily: F.mono, cursor: "pointer",
          }}>refresh</button>
        </div>
      </div>

      {/* Tab bar */}
      <div style={{ display: "flex", borderBottom: `1px solid ${P.bdr}`, background: P.s0 }}>
        {tabs.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)} style={{
            flex: 1, padding: "8px 4px",
            background: tab === t.id ? P.s1 : "transparent",
            border: "none",
            borderBottom: tab === t.id ? `2px solid ${t.color}` : "2px solid transparent",
            color: tab === t.id ? P.w : P.m,
            fontSize: 9, fontFamily: F.mono, fontWeight: 700,
            cursor: "pointer", letterSpacing: "0.08em",
          }}>{t.label}</button>
        ))}
      </div>

      {/* Content */}
      <div style={{ padding: "12px 12px 20px", maxWidth: 760, margin: "0 auto" }}>
        {error && (
          <div style={{
            padding: 10, marginBottom: 12,
            background: P.rD, border: `1px solid ${P.r}60`, borderRadius: 3,
            fontSize: 9, fontFamily: F.mono, color: P.r,
          }}>
            Backend error: {error}
          </div>
        )}

        {loading && !snapshot && (
          <div style={{ padding: 40, textAlign: "center", fontSize: 10, fontFamily: F.mono, color: P.m }}>
            Loading from backend...
          </div>
        )}

        {snapshot && (
          <>
            {tab === "signal" && <SignalBoard snapshot={snapshot} delta={delta} lastFetch={lastFetch} />}
            {tab === "risk"   && <RiskGauges  snapshot={snapshot} />}
            {tab === "bear"   && <CounterThesis snapshot={snapshot} />}
            {tab === "calib"  && <Calibration claims={claims} />}
            {tab === "ref"    && <Reference snapshot={snapshot} health={health} />}
          </>
        )}
      </div>

      {/* Footer */}
      <div style={{ padding: "8px 12px", borderTop: `1px solid ${P.bdr}`, background: P.s0 }}>
        <div style={{ fontSize: 7, fontFamily: F.mono, color: P.m, textAlign: "center", lineHeight: 1.6 }}>
          LIVE · Binance + CoinGecko + DefiLlama + Sei LCD + Etherscan V2 + GitHub · polls every 60s
          <br />
          Backend: sei-terminal-api.grirajbains62.workers.dev · Snapshots every 5 min · Delta engine builds with history
        </div>
      </div>
    </div>
  );
}
