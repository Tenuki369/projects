import { useState, useEffect, useCallback, useRef, useMemo } from "react";

// ═══════════════════════════════════════════════════════════════
// SEI TERMINAL v8.1 — INSTITUTIONAL EDITION
// ═══════════════════════════════════════════════════════════════

const T = {
  bg:   "#010810", s1: "#060f1a", s2: "#0c1825", s3: "#101e2e",
  bdr:  "rgba(255,255,255,0.08)", bdrH: "rgba(255,255,255,0.14)",
  acc:  "#e8132e", accG: "rgba(232,19,46,0.06)", accB: "rgba(232,19,46,0.15)",
  g:    "#05d48a", gD:   "rgba(5,212,138,0.09)",  gB: "rgba(5,212,138,0.16)",
  a:    "#f5a623", aD:   "rgba(245,166,35,0.09)",
  r:    "#ff3860", rD:   "rgba(255,56,96,0.09)",
  b:    "#4d9eff", bD:   "rgba(77,158,255,0.09)", bB: "rgba(77,158,255,0.16)",
  p:    "#c084fc", pD:   "rgba(192,132,252,0.09)",
  cyan: "#22d3ee", cyanD:"rgba(34,211,238,0.09)",
  gold: "#d4a843", goldD:"rgba(212,168,67,0.09)",
  txt:  "#eef5ff", dim:  "#6b8fa8", mut: "#1e3045",
};
const M = `'IBM Plex Mono','JetBrains Mono','Fira Code',monospace`;
const S = `'Inter','DM Sans',sans-serif`;

const LCD_PROVIDERS = [
  "https://sei-api.polkachu.com",
  "https://rest.sei-apis.com",
  "https://sei-rest.brocha.in",
  "https://rest-sei.ecostake.com",
];
const ETHERSCAN_V2 = "https://api.etherscan.io/v2/api";
const SEI_CHAINID = 1329;
const AUTO_REFRESH_SEC = 60;
const API_KEY_STORAGE = "sei_dashboard_etherscan_key";

// ── Fetch helpers ──
const tryFetch = async (url, opts = {}, timeout = 8000) => {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeout);
  const start = Date.now();
  try {
    const r = await fetch(url, { ...opts, signal: c.signal });
    clearTimeout(t);
    const ms = Date.now() - start;
    if (!r.ok) return { ok: false, ms, status: r.status, error: `HTTP ${r.status}` };
    const data = await r.json();
    return { ok: true, ms, data, status: r.status };
  } catch (e) {
    clearTimeout(t);
    const ms = Date.now() - start;
    return { ok: false, ms, error: e.name === "AbortError" ? "timeout" : (e.message || "network"), status: 0 };
  }
};
const tf = async (url, opts, timeout) => { const r = await tryFetch(url, opts, timeout); return r.ok ? r.data : null; };
const lcdFetch = async (path, timeout = 6000) => {
  try {
    return await Promise.any(
      LCD_PROVIDERS.map(base =>
        tryFetch(base + path, {}, timeout).then(r => {
          if (!r.ok) throw new Error(r.error);
          return { data: r.data, provider: base };
        })
      )
    );
  } catch { return { data: null, provider: null }; }
};

// ── Formatters ──
const fmt = n => { if (n == null || isNaN(n)) return "—"; if (Math.abs(n) >= 1e9) return (n/1e9).toFixed(2)+"B"; if (Math.abs(n) >= 1e6) return (n/1e6).toFixed(1)+"M"; if (Math.abs(n) >= 1e3) return (n/1e3).toFixed(1)+"K"; return n.toFixed(n < 1 ? 4 : 0); };
const pct = n => n != null ? (n >= 0 ? "+" : "") + n.toFixed(2) + "%" : "—";
const daysAgo = iso => { if (!iso) return "—"; const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000); if (d === 0) return "today"; if (d === 1) return "1d ago"; return d + "d ago"; };
const usei = s => s ? parseFloat(s) / 1e6 : null;

// ─────────────────────────────────────────────
// PRIMITIVE COMPONENTS
// ─────────────────────────────────────────────

function Sparkline({ prices, width = 260, height = 54, color }) {
  if (!prices || prices.length < 2) return null;
  const min = Math.min(...prices), max = Math.max(...prices);
  const range = max - min || 1;
  const pts = prices.map((p, i) => [
    (i / (prices.length - 1)) * width,
    height - ((p - min) / range) * (height - 6) - 3,
  ]);
  const pathD = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const areaD = pathD + ` L${width},${height} L0,${height} Z`;
  const isUp = prices[prices.length - 1] >= prices[0];
  const c = color || (isUp ? T.g : T.r);
  const gid = "sg" + c.replace(/[^a-z0-9]/gi, "");
  return (
    <svg width={width} height={height} style={{ display: "block", flexShrink: 0 }}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={c} stopOpacity="0.22" />
          <stop offset="100%" stopColor={c} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <path d={areaD} fill={`url(#${gid})`} />
      <path d={pathD} fill="none" stroke={c} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="2.5" fill={c} />
    </svg>
  );
}

function FlashVal({ value, color, style = {} }) {
  const [flash, setFlash] = useState(false);
  const prev = useRef(value);
  useEffect(() => {
    if (prev.current !== value) {
      prev.current = value;
      setFlash(true);
      const t = setTimeout(() => setFlash(false), 600);
      return () => clearTimeout(t);
    }
  }, [value]);
  return <span style={{ transition: "background 0.3s", background: flash ? (color || T.g) + "28" : "transparent", borderRadius: 2, padding: "0 2px", color: color || T.txt, ...style }}>{value}</span>;
}

function HeatBar({ buyPct }) {
  const p = Math.max(0, Math.min(100, buyPct ?? 50));
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ height: 8, background: T.rD, borderRadius: 4, overflow: "hidden", border: `1px solid ${T.bdr}` }}>
        <div style={{ width: `${p}%`, height: "100%", background: `linear-gradient(90deg, ${T.g}bb, ${T.g})`, borderRadius: 4, transition: "width 0.6s ease" }} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4 }}>
        <span style={{ fontSize: 11, fontFamily: S, color: T.g, fontWeight: 600 }}>▲ Bid {p.toFixed(0)}%</span>
        <span style={{ fontSize: 11, fontFamily: S, color: T.r, fontWeight: 600 }}>Ask {(100 - p).toFixed(0)}% ▼</span>
      </div>
    </div>
  );
}

function BigStat({ label, value, sub, color, delta }) {
  return (
    <div style={{
      padding: "16px 18px",
      background: "linear-gradient(145deg, rgba(255,255,255,0.035) 0%, transparent 100%)",
      borderRadius: 10,
      border: `1px solid ${T.bdr}`,
      borderLeft: color ? `2px solid ${color}70` : `1px solid ${T.bdr}`,
    }}>
      <div style={{ fontSize: 11, fontFamily: S, color: T.dim, fontWeight: 500, marginBottom: 8, letterSpacing: "0.02em" }}>{label}</div>
      <div style={{ fontSize: 22, fontFamily: M, fontWeight: 700, color: color || T.txt, lineHeight: 1, letterSpacing: "-0.02em" }}>{value}</div>
      {(sub || delta != null) && (
        <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 6 }}>
          {delta != null && <span style={{ fontSize: 11, fontFamily: M, color: parseFloat(delta) >= 0 ? T.g : T.r }}>{parseFloat(delta) >= 0 ? "▲ +" : "▼ "}{Math.abs(parseFloat(delta)).toFixed(2)}%</span>}
          {sub && <span style={{ fontSize: 11, fontFamily: S, color: T.dim }}>{sub}</span>}
        </div>
      )}
    </div>
  );
}

function Grid2({ children, gap = 8, style = {} }) {
  return <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap, ...style }}>{children}</div>;
}
function Grid3({ children, gap = 8 }) {
  return <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap }}>{children}</div>;
}

function Tag({ c = T.dim, bg, label }) {
  return <span style={{ display: "inline-flex", alignItems: "center", padding: "3px 9px", borderRadius: 20, background: bg || T.s2, color: c, fontSize: 10, fontFamily: M, fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase", border: `1px solid ${c}25` }}>{label}</span>;
}

function Hdr({ title, agent, icon, badge }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 24, paddingBottom: 16, borderBottom: `1px solid ${T.bdr}` }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ width: 36, height: 36, borderRadius: 8, background: T.s2, border: `1px solid ${T.bdr}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, flexShrink: 0 }}>{icon}</div>
        <div>
          <h2 style={{ margin: 0, fontSize: 15, fontFamily: M, color: T.txt, fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase" }}>{title}</h2>
          <span style={{ fontSize: 11, fontFamily: S, color: T.dim, fontWeight: 400 }}>{agent}</span>
        </div>
      </div>
      {badge && <Tag {...badge} />}
    </div>
  );
}

function Box({ children, glow, accent, style = {} }) {
  const glowC = glow ? T.acc : accent;
  return (
    <div style={{
      background: T.s1,
      border: `1px solid ${glowC ? glowC + "40" : T.bdr}`,
      borderRadius: 12,
      padding: "22px 24px",
      position: "relative",
      overflow: "hidden",
      boxShadow: glowC
        ? `0 0 48px ${glowC}0a, 0 2px 16px rgba(0,0,0,0.5)`
        : "0 2px 16px rgba(0,0,0,0.4)",
      ...style,
    }}>
      {glowC && (
        <div style={{ position: "absolute", top: 0, left: "15%", right: "15%", height: 1, background: `linear-gradient(90deg, transparent, ${glowC}90, transparent)`, pointerEvents: "none" }} />
      )}
      {children}
    </div>
  );
}

function SL({ label, color }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
      <span style={{ fontSize: 10, fontFamily: S, color: color || T.dim, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", whiteSpace: "nowrap" }}>{label}</span>
      <div style={{ flex: 1, height: 1, background: `linear-gradient(90deg, ${(color || T.dim) + "40"}, transparent)` }} />
    </div>
  );
}

function R({ label, value, tag, delta, dir }) {
  return (
    <div className="sei-r" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", gap: 8 }}>
      <span style={{ fontSize: 12, fontFamily: S, color: T.dim, flexShrink: 0, fontWeight: 400 }}>{label}</span>
      <div style={{ display: "flex", alignItems: "center", gap: 7, textAlign: "right" }}>
        {tag && <Tag {...tag} />}
        <span style={{ fontSize: 13, fontFamily: M, color: T.txt, fontWeight: 600 }}>{value}</span>
        {delta && <span style={{ fontSize: 11, fontFamily: M, color: dir === "up" ? T.g : dir === "down" ? T.r : T.dim }}>{dir === "up" ? "▲" : "▼"} {delta}</span>}
      </div>
    </div>
  );
}

function MiniBar({ data, color = T.b }) {
  const mx = Math.max(...data.map(d => d.v), 1);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
      {data.map((d, i) => (
        <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 11, fontFamily: S, color: T.dim, minWidth: 72, textAlign: "right" }}>{d.l}</span>
          <div style={{ flex: 1, background: T.s2, borderRadius: 3, height: 16, position: "relative", overflow: "hidden" }}>
            <div style={{ width: `${Math.max(2, (d.v / mx) * 100)}%`, height: "100%", background: d.c || color, borderRadius: 3, opacity: 0.75 }} />
            <span style={{ position: "absolute", right: 6, top: 2, fontSize: 10, fontFamily: M, color: T.txt, fontWeight: 600 }}>{d.d || fmt(d.v)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

// ─────────────────────────────────────────────
// AGENTS
// ─────────────────────────────────────────────

function QuantAgent({ data: d }) {
  const obImbalance = useMemo(() => {
    if (!d.bids || !d.asks) return null;
    const bidVol = d.bids.slice(0, 10).reduce((s, b) => s + parseFloat(b[1]), 0);
    const askVol = d.asks.slice(0, 10).reduce((s, a) => s + parseFloat(a[1]), 0);
    const total = bidVol + askVol;
    return total > 0 ? (bidVol / total) * 100 : 50;
  }, [d.bids, d.asks]);

  const priceColor = d.priceChange24h == null ? T.txt : d.priceChange24h >= 0 ? T.g : T.r;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Hdr title="Market Microstructure" agent="Agent 1 / Binance + CoinGecko Live" icon="📊"
        badge={{ c: d.priceSource === "live" ? T.g : T.a, bg: d.priceSource === "live" ? T.gD : T.aD, label: d.priceSource === "live" ? "● LIVE" : "LOADING" }} />

      <Box glow>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 11, fontFamily: S, color: T.dim, letterSpacing: "0.04em", textTransform: "uppercase", marginBottom: 5, fontWeight: 500 }}>SEI / USDT · BINANCE</div>
            <FlashVal value={"$" + (d.price?.toFixed(5) || "---")} color={priceColor}
              style={{ fontSize: 32, fontFamily: M, fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1 }} />
            <div style={{ marginTop: 5, display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ fontSize: 13, fontFamily: M, color: priceColor, fontWeight: 600 }}>
                {d.priceChange24h == null ? "—" : (d.priceChange24h >= 0 ? "▲ +" : "▼ ") + d.priceChange24h.toFixed(2) + "%"}
              </span>
              <span style={{ fontSize: 11, fontFamily: S, color: T.dim }}>24h change</span>
            </div>
          </div>
          {d.klines && d.klines.length > 1 && (
            <div style={{ paddingTop: 2 }}>
              <Sparkline prices={d.klines} width={170} height={55} />
              <div style={{ fontSize: 10, fontFamily: S, color: T.dim, textAlign: "right", marginTop: 2 }}>48h close</div>
            </div>
          )}
        </div>
        <Grid3 gap={6}>
          <BigStat label="24h Volume" value={"$" + fmt(d.volume24h)} />
          <BigStat label="Market Cap" value={"$" + fmt(d.marketCap)} />
          <BigStat label="Bid/Ask Spread" value={d.spread != null ? d.spread.toFixed(3) + "%" : "—"} />
        </Grid3>
        {d.high24h && d.low24h && (
          <div style={{ marginTop: 8 }}>
            <div style={{ fontSize: 11, fontFamily: S, color: T.dim, marginBottom: 3, letterSpacing: "0.02em", textTransform: "uppercase", fontWeight: 500 }}>24h Range</div>
            <div style={{ position: "relative", height: 6, background: T.s2, borderRadius: 3, overflow: "hidden", border: `1px solid ${T.bdr}` }}>
              {(() => {
                const pos = d.price && d.high24h !== d.low24h ? ((d.price - d.low24h) / (d.high24h - d.low24h)) * 100 : 50;
                return <div style={{ position: "absolute", left: 0, width: `${pos}%`, height: "100%", background: `linear-gradient(90deg, ${T.r}60, ${T.g}60)` }} />;
              })()}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 2 }}>
              <span style={{ fontSize: 10, fontFamily: M, color: T.r }}>${d.low24h.toFixed(4)}</span>
              <span style={{ fontSize: 10, fontFamily: M, color: T.g }}>${d.high24h.toFixed(4)}</span>
            </div>
          </div>
        )}
      </Box>

      <Box>
        <SL label="Perpetuals + Funding" color={T.cyan} />
        <Grid2 gap={6} style={{ marginBottom: 8 }}>
          <BigStat label="Funding Rate (8h)"
            value={d.fundingRate != null ? (d.fundingRate * 100).toFixed(4) + "%" : "—"}
            color={d.fundingRate != null ? (d.fundingRate > 0 ? T.g : T.r) : T.txt}
            sub={d.fundingRate != null ? (d.fundingRate > 0 ? "longs pay" : "shorts pay") : ""} />
          <BigStat label="Open Interest" value={d.openInterest ? "$" + fmt(d.openInterest) : "—"} />
        </Grid2>
        <R label="Mark Price" value={d.markPrice ? "$" + d.markPrice.toFixed(5) : "—"} />
        <R label="Index Price" value={d.indexPrice ? "$" + d.indexPrice.toFixed(5) : "—"} />
        <R label="Long / Short Ratio" value={d.longShortRatio || "—"}
          tag={d.longShortRatio ? { c: parseFloat(d.longShortRatio) >= 1 ? T.g : T.r, bg: parseFloat(d.longShortRatio) >= 1 ? T.gD : T.rD, label: parseFloat(d.longShortRatio) >= 1 ? "LONGS LEAD" : "SHORTS LEAD" } : null} />
      </Box>

      {d.bids && d.asks && (
        <Box>
          <SL label="Order Book Depth · Top 10 Levels" color={T.p} />
          {obImbalance != null && <div style={{ marginBottom: 10 }}><HeatBar buyPct={obImbalance} /></div>}
          <div style={{ display: "flex", gap: 10 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 11, fontFamily: S, color: T.g, marginBottom: 4, letterSpacing: "0.04em", fontWeight: 600 }}>BIDS</div>
              {d.bids.slice(0, 7).map((b, i) => {
                const sz = parseFloat(b[1]);
                const mx = Math.max(...d.bids.slice(0, 7).map(x => parseFloat(x[1])));
                return (
                  <div key={i} style={{ position: "relative", display: "flex", justifyContent: "space-between", fontSize: 11, fontFamily: M, padding: "2px 0" }}>
                    <div style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: `${(sz / mx) * 100}%`, background: T.gD, borderRadius: 1 }} />
                    <span style={{ color: T.g, position: "relative" }}>${parseFloat(b[0]).toFixed(4)}</span>
                    <span style={{ color: T.dim, position: "relative" }}>{fmt(sz)}</span>
                  </div>
                );
              })}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 11, fontFamily: S, color: T.r, marginBottom: 4, letterSpacing: "0.04em", fontWeight: 600 }}>ASKS</div>
              {d.asks.slice(0, 7).map((a, i) => {
                const sz = parseFloat(a[1]);
                const mx = Math.max(...d.asks.slice(0, 7).map(x => parseFloat(x[1])));
                return (
                  <div key={i} style={{ position: "relative", display: "flex", justifyContent: "space-between", fontSize: 11, fontFamily: M, padding: "2px 0" }}>
                    <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${(sz / mx) * 100}%`, background: T.rD, borderRadius: 1 }} />
                    <span style={{ color: T.r, position: "relative" }}>${parseFloat(a[0]).toFixed(4)}</span>
                    <span style={{ color: T.dim, position: "relative" }}>{fmt(sz)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </Box>
      )}
    </div>
  );
}

// ═══ RISK ═══
function RiskAgent({ data: d }) {
  const metrics = useMemo(() => {
    if (!d.klines || d.klines.length < 10) return null;
    const prices = d.klines;
    const returns = prices.slice(1).map((p, i) => Math.log(p / prices[i]));
    const mean = returns.reduce((s, r) => s + r, 0) / returns.length;
    const variance = returns.reduce((s, r) => s + (r - mean) ** 2, 0) / returns.length;
    const hourlyVol = Math.sqrt(variance);
    const annVol = hourlyVol * Math.sqrt(8760) * 100;
    const dayVol = hourlyVol * Math.sqrt(24) * 100;
    let peak = prices[0], maxDD = 0;
    for (const p of prices) { if (p > peak) peak = p; const dd = (peak - p) / peak * 100; if (dd > maxDD) maxDD = dd; }
    const var95 = 1.645 * (dayVol / 100) * (d.price || 0.053);
    const var99 = 2.326 * (dayVol / 100) * (d.price || 0.053);
    const annReturn = mean * 8760 * 100;
    const sharpe = annVol > 0 ? annReturn / annVol : null;
    return { annVol, dayVol, maxDD, var95, var99, sharpe, annReturn };
  }, [d.klines, d.price]);

  const volColor = metrics ? (metrics.annVol > 120 ? T.r : metrics.annVol > 80 ? T.a : T.g) : T.dim;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Hdr title="Risk + Volatility" agent="Agent R / Binance Klines · 48h Sample" icon="⚡"
        badge={metrics ? { c: volColor, bg: volColor + "20", label: metrics.annVol.toFixed(0) + "% AVOL" } : undefined} />

      {metrics ? (
        <>
          <Box glow>
            <SL label="Realized Volatility" color={T.r} />
            <Grid2 gap={6} style={{ marginBottom: 8 }}>
              <BigStat label="Annualized Vol" value={metrics.annVol.toFixed(1) + "%"} color={volColor} sub="48h window" />
              <BigStat label="Daily Vol (1σ)" value={metrics.dayVol.toFixed(2) + "%"} sub={"±$" + metrics.var95.toFixed(4)} />
            </Grid2>
            <R label="Expected Daily Move (1σ)" value={"±$" + metrics.var95.toFixed(4)} />
            <R label="Max Drawdown (48h)" value={metrics.maxDD.toFixed(2) + "%"}
              tag={{ c: metrics.maxDD > 15 ? T.r : metrics.maxDD > 7 ? T.a : T.g, bg: metrics.maxDD > 15 ? T.rD : metrics.maxDD > 7 ? T.aD : T.gD, label: metrics.maxDD > 15 ? "HIGH" : metrics.maxDD > 7 ? "MOD" : "LOW" }} />
            <R label="Approx. Sharpe (Ann.)" value={metrics.sharpe != null ? metrics.sharpe.toFixed(2) : "—"}
              tag={metrics.sharpe != null ? { c: metrics.sharpe > 1 ? T.g : metrics.sharpe > 0 ? T.a : T.r, bg: metrics.sharpe > 1 ? T.gD : metrics.sharpe > 0 ? T.aD : T.rD, label: metrics.sharpe > 1 ? "GOOD" : metrics.sharpe > 0 ? "WEAK" : "NEG" } : null} />
            <R label="Ann. Return (48h extrap.)" value={metrics.annReturn.toFixed(1) + "%"} dir={metrics.annReturn >= 0 ? "up" : "down"} />
          </Box>

          <Box>
            <SL label="Value at Risk — Parametric, 1-Day" color={T.a} />
            <Grid2 gap={6} style={{ marginBottom: 8 }}>
              <BigStat label="VaR 95%" value={"$" + metrics.var95.toFixed(5)} color={T.a} sub="per token" />
              <BigStat label="VaR 99%" value={"$" + metrics.var99.toFixed(5)} color={T.r} sub="per token" />
            </Grid2>
            <R label="$100K position VaR 95%" value={"$" + fmt((metrics.var95 / (d.price || 0.053)) * 100000 * (metrics.dayVol / 100))} />
            <R label="$1M position VaR 95%" value={"$" + fmt((metrics.var95 / (d.price || 0.053)) * 1000000 * (metrics.dayVol / 100))} />
          </Box>
        </>
      ) : (
        <Box><div style={{ fontSize: 12, fontFamily: S, color: T.dim, textAlign: "center", padding: 24 }}>Waiting for klines data...</div></Box>
      )}

      {(d.ath || d.atl) && (
        <Box>
          <SL label="Price Levels" color={T.gold} />
          {d.ath && <>
            <R label="All-Time High" value={"$" + d.ath.toFixed(4)} tag={{ c: T.dim, bg: T.s2, label: d.athDate ? daysAgo(d.athDate) : "" }} />
            <R label="Distance from ATH" value={d.price ? ((d.price - d.ath) / d.ath * 100).toFixed(1) + "%" : "—"} dir="down" />
          </>}
          {d.atl && <>
            <R label="All-Time Low" value={"$" + d.atl.toFixed(5)} tag={{ c: T.dim, bg: T.s2, label: d.atlDate ? daysAgo(d.atlDate) : "" }} />
            <R label="Return from ATL" value={d.price ? ("+" + ((d.price - d.atl) / d.atl * 100).toFixed(1) + "%") : "—"} dir="up" />
          </>}
        </Box>
      )}

      {(d.btcPrice || d.fng) && (
        <Box>
          <SL label="Macro Context" color={T.b} />
          {d.btcPrice && <R label="Bitcoin" value={"$" + fmt(d.btcPrice)} delta={d.btcChange24h?.toFixed(2)} dir={d.btcChange24h >= 0 ? "up" : "down"} />}
          {d.ethPrice && <R label="Ethereum" value={"$" + fmt(d.ethPrice)} delta={d.ethChange24h?.toFixed(2)} dir={d.ethChange24h >= 0 ? "up" : "down"} />}
          {d.btcDominance && <R label="BTC Dominance" value={d.btcDominance.toFixed(1) + "%"} />}
          {d.fng && <R label="Fear & Greed Index" value={d.fng.value + " — " + d.fng.label}
            tag={{ c: d.fng.value > 60 ? T.g : d.fng.value < 30 ? T.r : T.a, bg: d.fng.value > 60 ? T.gD : d.fng.value < 30 ? T.rD : T.aD, label: d.fng.value > 60 ? "GREED" : d.fng.value < 30 ? "FEAR" : "NEUTRAL" }} />}
        </Box>
      )}
    </div>
  );
}

// ═══ POSITION SIZING ═══
function PositionAgent({ data: d }) {
  const price = d.price || 0.053;
  const [account, setAccount] = useState("100000");
  const [riskPct, setRiskPct] = useState("1");
  const [stopPct, setStopPct] = useState("5");
  const [targetPct, setTargetPct] = useState("10");

  const calc = useMemo(() => {
    const acc = parseFloat(account) || 0;
    const risk = parseFloat(riskPct) / 100;
    const stop = parseFloat(stopPct) / 100;
    const tgt = parseFloat(targetPct) / 100;
    if (!acc || !risk || !stop) return null;
    const dollarRisk = acc * risk;
    const positionSize = dollarRisk / (price * stop);
    const positionValue = positionSize * price;
    const stopPrice = price * (1 - stop);
    const targetPrice = price * (1 + tgt);
    const rr = tgt / stop;
    return { dollarRisk, positionSize, positionValue, stopPrice, targetPrice, rr };
  }, [account, riskPct, stopPct, targetPct, price]);

  const inp = {
    width: "100%", padding: "10px 12px", background: T.s2, border: `1px solid ${T.bdr}`,
    borderRadius: 4, color: T.txt, fontSize: 13, fontFamily: M, outline: "none",
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Hdr title="Position Sizing" agent="Agent P / Risk Calculator" icon="🎯" />

      <Box glow>
        <SL label="Parameters" color={T.b} />
        <Grid2 gap={10}>
          {[
            { label: "Account Size ($)", val: account, set: setAccount },
            { label: "Risk Per Trade (%)", val: riskPct, set: setRiskPct },
            { label: "Stop Loss (%)", val: stopPct, set: setStopPct },
            { label: "Take Profit (%)", val: targetPct, set: setTargetPct },
          ].map((f, i) => (
            <div key={i}>
              <div style={{ fontSize: 12, fontFamily: S, color: T.dim, marginBottom: 4, fontWeight: 500 }}>{f.label}</div>
              <input value={f.val} onChange={e => f.set(e.target.value)} style={inp} />
            </div>
          ))}
        </Grid2>
        <div style={{ marginTop: 10, padding: "6px 12px", background: T.s2, borderRadius: 4, border: `1px solid ${T.bdr}` }}>
          <div style={{ fontSize: 12, fontFamily: S, color: T.dim }}>Current Price</div>
          <div style={{ fontSize: 18, fontFamily: M, fontWeight: 700, color: T.txt }}>${price.toFixed(5)}</div>
        </div>
      </Box>

      {calc && (
        <>
          <Box accent={T.g}>
            <SL label="Position Output" color={T.g} />
            <Grid2 gap={6} style={{ marginBottom: 10 }}>
              <BigStat label="Position Size" value={fmt(calc.positionSize) + " SEI"} color={T.g} />
              <BigStat label="Position Value" value={"$" + fmt(calc.positionValue)} />
            </Grid2>
            <R label="Dollar Risk" value={"$" + fmt(calc.dollarRisk)} tag={{ c: T.r, bg: T.rD, label: riskPct + "% acct" }} />
            <R label="Entry" value={"$" + price.toFixed(5)} />
            <R label="Stop Loss" value={"$" + calc.stopPrice.toFixed(5)} tag={{ c: T.r, bg: T.rD, label: "−" + stopPct + "%" }} />
            <R label="Take Profit" value={"$" + calc.targetPrice.toFixed(5)} tag={{ c: T.g, bg: T.gD, label: "+" + targetPct + "%" }} />
            <R label="Risk / Reward" value={calc.rr.toFixed(2) + " : 1"}
              tag={{ c: calc.rr >= 2 ? T.g : calc.rr >= 1 ? T.a : T.r, bg: calc.rr >= 2 ? T.gD : calc.rr >= 1 ? T.aD : T.rD, label: calc.rr >= 2 ? "FAVORABLE" : calc.rr >= 1 ? "ACCEPTABLE" : "POOR" }} />
          </Box>

          <Box>
            <SL label="Risk Scenarios at Current Stop" color={T.p} />
            {[
              { label: "Conservative — 0.5% risk", r: 0.005 },
              { label: "Standard — 1% risk", r: 0.010 },
              { label: "Aggressive — 2% risk", r: 0.020 },
              { label: "Speculative — 5% risk", r: 0.050 },
            ].map((s, i) => {
              const acc = parseFloat(account) || 0;
              const stop = parseFloat(stopPct) / 100;
              const sz = stop > 0 ? (acc * s.r) / (price * stop) : 0;
              return <R key={i} label={s.label} value={fmt(sz) + " SEI"} tag={{ c: T.dim, bg: T.s2, label: "$" + fmt(acc * s.r) + " at risk" }} />;
            })}
          </Box>
        </>
      )}
    </div>
  );
}

// ═══ ON-CHAIN ═══
function OnChainAgent({ data: d }) {
  const staked = d.stakedSei, notBonded = d.notBondedSei, total = d.totalSupplySei;
  const ratio = staked && total ? (staked / total) * 100 : null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Hdr title="On-Chain Network" agent="Agent 2 / LCD + Seiscan Live" icon="🔗" />
      <Box glow>
        <SL label="Network State" color={T.g} />
        <Grid2 gap={6} style={{ marginBottom: 8 }}>
          <BigStat label="EVM Block" value={d.latestBlock ? "#" + d.latestBlock.toLocaleString() : "—"} color={d.latestBlock ? T.g : T.dim} />
          <BigStat label="Gas Price" value={d.gasPriceGwei != null ? d.gasPriceGwei.toFixed(3) + " gwei" : "—"} />
        </Grid2>
        <R label="Block Finality" value="~400ms" tag={{ c: T.cyan, bg: T.cyanD, label: "spec" }} />
        <R label="Giga TPS Target" value="200,000+" tag={{ c: T.b, bg: T.bD, label: "roadmap" }} />
        <R label="Architecture" value="Twin-Turbo EVM" tag={{ c: T.g, bg: T.gD, label: "live" }} />
      </Box>
      <Box>
        <SL label="Staking Pool (LCD Live)" color={T.b} />
        {ratio && (
          <div style={{ marginBottom: 10 }}>
            <div style={{ background: T.s2, borderRadius: 3, height: 6, overflow: "hidden", border: `1px solid ${T.bdr}` }}>
              <div style={{ width: `${ratio}%`, height: "100%", background: `linear-gradient(90deg, ${T.b}, ${T.cyan})` }} />
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 3 }}>
              <span style={{ fontSize: 11, fontFamily: S, color: T.b }}>Bonded {ratio.toFixed(1)}%</span>
              <span style={{ fontSize: 11, fontFamily: S, color: T.dim }}>Liquid {(100 - ratio).toFixed(1)}%</span>
            </div>
          </div>
        )}
        <R label="Bonded" value={staked ? fmt(staked) + " SEI" : "—"} tag={{ c: staked ? T.g : T.a, bg: staked ? T.gD : T.aD, label: d.lcdProvider ? d.lcdProvider.replace("https://", "").split(".")[0] : "pending" }} />
        <R label="Not Bonded" value={notBonded ? fmt(notBonded) + " SEI" : "—"} />
        <R label="Total Supply" value={total ? fmt(total) + " SEI" : "—"} />
        <R label="Active Validators" value={d.activeValidators || "—"} />
        <R label="Unbonding Period" value={d.unbondingDays ? d.unbondingDays + "d" : "—"} />
      </Box>
      <Box>
        <SL label="DeFi TVL (DefiLlama Live)" color={T.cyan} />
        {d.protocols.length > 0
          ? <MiniBar data={d.protocols.slice(0, 8).map(p => ({ l: p.name?.substring(0, 12), v: p.tvl || 0, d: "$" + fmt(p.tvl), c: T.cyan }))} />
          : <div style={{ fontSize: 12, fontFamily: S, color: T.dim }}>Loading protocols...</div>}
        <div style={{ marginTop: 8 }}><R label="Chain TVL" value={d.chainTvl ? "$" + fmt(d.chainTvl) : "—"} /></div>
      </Box>
    </div>
  );
}

// ═══ SUPPLY ═══
function SupplyAgent({ data: d }) {
  const price = d.price || 0.053;
  const staked = d.stakedSei || 0, total = d.totalSupplySei || 0;
  const liquid = total - staked;
  const ratio = staked && total ? (staked / total) * 100 : null;
  const live = staked > 0 && total > 0;
  const fdv = total * price;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Hdr title="Supply + Tokenomics" agent="Agent 3 / LCD Live" icon="💰" />
      <Box glow>
        <SL label="Supply Decomposition" color={T.acc} />
        {live && (
          <div style={{ marginBottom: 10 }}>
            <div style={{ display: "flex", height: 8, borderRadius: 3, overflow: "hidden", gap: 1, border: `1px solid ${T.bdr}` }}>
              <div style={{ width: `${ratio}%`, background: T.b }} />
              <div style={{ flex: 1, background: T.g + "60" }} />
            </div>
            <div style={{ display: "flex", gap: 14, marginTop: 3 }}>
              <span style={{ fontSize: 11, fontFamily: S, color: T.b }}>■ Staked {ratio?.toFixed(1)}%</span>
              <span style={{ fontSize: 11, fontFamily: S, color: T.g }}>■ Liquid {(100 - ratio).toFixed(1)}%</span>
            </div>
          </div>
        )}
        <Grid2 gap={6} style={{ marginBottom: 8 }}>
          <BigStat label="Market Cap" value={d.marketCap ? "$" + fmt(d.marketCap) : "—"} />
          <BigStat label="Fully Diluted Val." value={fdv ? "$" + fmt(fdv) : "—"} sub="10B max supply" />
        </Grid2>
        <R label="Bank Total Supply" value={live ? fmt(total) + " SEI" : "—"} tag={{ c: live ? T.g : T.a, bg: live ? T.gD : T.aD, label: live ? "live" : "pending" }} />
        <R label="Bonded (Staked)" value={live ? fmt(staked) + " SEI" : "—"} />
        <R label="Liquid (Circulating)" value={live ? fmt(liquid) + " SEI" : "—"} />
        <R label="Max Supply" value="10,000,000,000 SEI" tag={{ c: T.dim, label: "fixed" }} />
      </Box>
      <Box>
        <SL label="Emissions + Dilution" color={T.a} />
        <Grid2 gap={6} style={{ marginBottom: 8 }}>
          <BigStat label="Monthly Unlock" value="55.56M SEI" sub={"$" + fmt(55560000 * price)} />
          <BigStat label="Annual Dilution" value="~6.7%" color={T.r} sub="staking APR ~5%" />
        </Grid2>
        <R label="Monthly Unlock (USD)" value={"$" + fmt(55560000 * price)} />
        <R label="Staking APR" value="~5%" />
        <R label="Inflation-Adj. Real Yield" value="−1.7%" tag={{ c: T.r, bg: T.rD, label: "negative carry" }} />
      </Box>
      {live && (
        <Box>
          <SL label="Liquidity Impact Model" color={T.g} />
          <Grid2 gap={6} style={{ marginBottom: 8 }}>
            <BigStat label="Liquid MCap" value={"$" + fmt(liquid * price)} />
            <BigStat label="$1M Impact" value={((1000000 / (liquid * price)) * 100).toFixed(3) + "%"} />
          </Grid2>
          <R label="$1M Trade Price Impact" value={((1000000 / (liquid * price)) * 100).toFixed(3) + "%"} />
          <R label="$10M Trade Price Impact" value={((10000000 / (liquid * price)) * 100).toFixed(2) + "%"} />
          <R label="$100M Trade Price Impact" value={((100000000 / (liquid * price)) * 100).toFixed(1) + "%"} />
        </Box>
      )}
    </div>
  );
}

// ═══ GHOST FLOAT ═══
function GhostFloatAgent({ data: d }) {
  const price = d.price || 0.053;
  const total = d.totalSupplySei || 0;
  const cats = [
    { name: "Unassociated Cosmos Wallets", lo: 100e6, hi: 400e6, status: "growing", note: "EVM migration gap — Cosmos addr holders who never associated" },
    { name: "Stranded USDC.n", lo: 2e6, hi: 15e6, status: "locked", note: "Noble bridge deprecated, tokens stuck in Cosmos-side contracts" },
    { name: "CosmWasm Contract Balances", lo: 10e6, hi: 50e6, status: "locked", note: "v6.4 sunset — contracts no longer executable" },
    { name: "IBC Stuck Assets", lo: 0.5e6, hi: 5e6, status: "locked", note: "Unprocessed IBC packets post-kill" },
    { name: "Unassociated Staked SEI", lo: 50e6, hi: 300e6, status: "growing", note: "Cosmos-only stakers who cannot claim EVM rewards" },
    { name: "Dust + Abandoned Wallets", lo: 20e6, hi: 80e6, status: "permanent", note: "Lost keys, exchange wallets, airdrop unclaimed" },
  ];
  const lo = cats.reduce((s, c) => s + c.lo, 0);
  const hi = cats.reduce((s, c) => s + c.hi, 0);
  const mid = (lo + hi) / 2;
  const colors = { growing: T.r, locked: T.a, permanent: T.mut };
  const pctOfSupply = total > 0 ? (mid / total * 100).toFixed(1) : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Hdr title="Ghost Float Analysis" agent="Agent 5 / Modeled Estimates" icon="👻" badge={{ c: T.a, bg: T.aD, label: "⚠ MODEL" }} />
      <Box glow>
        <SL label="Total Illiquid Float" color={T.acc} />
        <Grid2 gap={6} style={{ marginBottom: 10 }}>
          <BigStat label="Low Estimate" value={fmt(lo) + " SEI"} sub={"$" + fmt(lo * price)} color={T.a} />
          <BigStat label="High Estimate" value={fmt(hi) + " SEI"} sub={"$" + fmt(hi * price)} color={T.r} />
        </Grid2>
        <div style={{ padding: "10px 12px", background: T.s2, borderRadius: 5, border: `1px solid ${T.acc}22` }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <span style={{ fontSize: 12, fontFamily: S, color: T.dim }}>Midpoint Estimate</span>
            <span style={{ fontSize: 18, fontFamily: M, color: T.acc, fontWeight: 700 }}>{fmt(mid)} SEI</span>
          </div>
          <div style={{ fontSize: 11, fontFamily: S, color: T.dim, marginTop: 2 }}>${fmt(mid * price)} · {pctOfSupply}% of total supply</div>
          {pctOfSupply && (
            <div style={{ marginTop: 6, background: T.bg, borderRadius: 2, height: 5, overflow: "hidden" }}>
              <div style={{ width: `${Math.min(100, parseFloat(pctOfSupply) * 3)}%`, height: "100%", background: T.acc }} />
            </div>
          )}
        </div>
      </Box>
      {cats.map((c, i) => (
        <Box key={i}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
            <span style={{ fontSize: 12, fontFamily: S, color: T.txt, fontWeight: 700 }}>{c.name}</span>
            <Tag c={colors[c.status]} bg={colors[c.status] + "18"} label={c.status} />
          </div>
          <div style={{ fontSize: 12, fontFamily: S, color: T.dim, marginBottom: 8, lineHeight: 1.5 }}>{c.note}</div>
          <Grid2 gap={6}>
            <BigStat label="Low" value={fmt(c.lo) + " SEI"} sub={"$" + fmt(c.lo * price)} />
            <BigStat label="High" value={fmt(c.hi) + " SEI"} sub={"$" + fmt(c.hi * price)} />
          </Grid2>
        </Box>
      ))}
    </div>
  );
}

// ═══ DELIVERY ═══
function DeliveryAgent({ data: d }) {
  const roadmap = [
    { ver: "v6.3", name: "EVM Staking Module", date: "Feb 8, 2026", status: "shipped", pct: 100 },
    { ver: "v6.4", name: "IBC Kill / Cosmos Sunset", date: "Apr 6–8, 2026", status: "in-progress", pct: 85 },
    { ver: "v6.5", name: "Oracle Sunset", date: "Q2 2026", status: "planned", pct: 20 },
    { ver: "v6.6", name: "Parallel EVM Alpha", date: "Q2 2026", status: "planned", pct: 35 },
    { ver: "v7.0", name: "Giga Testnet", date: "Q2–Q3 2026", status: "in-progress", pct: 55 },
    { ver: "Giga", name: "Giga Mainnet", date: "Mid-2026", status: "planned", pct: 25 },
  ];
  const gantt = [
    { name: "v6.3 EVM Staking", start: 0, end: 0.3, status: "shipped" },
    { name: "v6.4 IBC Kill", start: 1.5, end: 2.3, status: "active" },
    { name: "v6.5 Oracle Sunset", start: 2.5, end: 4, status: "planned" },
    { name: "v6.6 Parallel", start: 3, end: 5, status: "planned" },
    { name: "v7.0 Giga Testnet", start: 3, end: 6, status: "planned" },
    { name: "Giga Mainnet", start: 5, end: 8, status: "planned" },
  ];
  const months = ["Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const todayIdx = 2.1;
  const barColor = { shipped: T.g, active: T.acc, planned: T.b };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Hdr title="Delivery + Governance" agent="Agent 6 / GitHub + LCD Gov" icon="⚙️" />
      <Box glow>
        <SL label="GitHub (Live)" color={T.g} />
        {d.ghRepos.length > 0 ? (
          <>
            <Grid2 gap={6} style={{ marginBottom: 8 }}>
              <BigStat label="sei-chain Stars" value={(d.ghRepos[0]?.stargazers_count || 0).toLocaleString()} />
              <BigStat label="Last Push" value={daysAgo(d.ghRepos[0]?.pushed_at)} color={T.cyan} />
            </Grid2>
            <MiniBar data={d.ghRepos.slice(0, 6).map(r => ({ l: r.name?.substring(0, 12), v: r.stargazers_count || 0, d: (r.stargazers_count || 0) + "★", c: T.g }))} />
            <div style={{ marginTop: 8 }}>
              <R label="Forks" value={d.ghRepos[0]?.forks_count?.toLocaleString() || "—"} />
              <R label="Open Issues" value={d.ghRepos[0]?.open_issues_count?.toLocaleString() || "—"} />
            </div>
          </>
        ) : <div style={{ fontSize: 12, fontFamily: S, color: T.dim }}>Loading GitHub...</div>}
      </Box>
      <Box>
        <SL label="Recent Commits" color={T.cyan} />
        {d.commits?.length > 0 ? d.commits.slice(0, 8).map((c, i) => {
          const msg = c.commit?.message?.split("\n")[0] || "—";
          const author = c.commit?.author?.name || c.author?.login || "—";
          return (
            <div key={i} style={{ padding: "5px 0", borderBottom: `1px solid ${T.bdr}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span style={{ fontSize: 12, fontFamily: S, color: T.txt, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{msg.substring(0, 58)}{msg.length > 58 ? "…" : ""}</span>
                <span style={{ fontSize: 10, fontFamily: S, color: T.dim }}>{daysAgo(c.commit?.author?.date)}</span>
              </div>
              <div style={{ fontSize: 10, fontFamily: M, color: T.cyan, marginTop: 2 }}>{c.sha?.substring(0, 7)} — {author}</div>
            </div>
          );
        }) : <div style={{ fontSize: 12, fontFamily: S, color: T.dim }}>Loading commits...</div>}
      </Box>
      <Box>
        <SL label="Roadmap" color={T.b} />
        {roadmap.map((m, i) => {
          const sc = m.status === "shipped" ? T.g : m.status === "in-progress" ? T.a : T.mut;
          const sb = m.status === "shipped" ? T.gD : m.status === "in-progress" ? T.aD : T.s2;
          return (
            <div key={i} style={{ marginBottom: 10, paddingBottom: 10, borderBottom: i < roadmap.length - 1 ? `1px solid ${T.bdr}` : "none" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 3 }}>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <span style={{ fontSize: 12, fontFamily: M, color: T.acc, fontWeight: 700 }}>{m.ver}</span>
                  <span style={{ fontSize: 12, fontFamily: S, color: T.txt, fontWeight: 600 }}>{m.name}</span>
                </div>
                <Tag c={sc} bg={sb} label={m.status} />
              </div>
              <div style={{ fontSize: 12, fontFamily: S, color: T.dim, marginBottom: 4 }}>{m.date}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <div style={{ flex: 1, background: T.s2, borderRadius: 2, height: 6, overflow: "hidden" }}>
                  <div style={{ width: `${m.pct}%`, height: "100%", background: sc }} />
                </div>
                <span style={{ fontSize: 11, fontFamily: M, color: T.dim, minWidth: 28, textAlign: "right" }}>{m.pct}%</span>
              </div>
            </div>
          );
        })}
      </Box>
      <Box>
        <SL label="Gantt to Giga" color={T.p} />
        <div style={{ display: "flex", marginLeft: 100, marginBottom: 4 }}>
          {months.map((m, i) => <div key={i} style={{ flex: 1, fontSize: 10, fontFamily: S, color: T.dim, textAlign: "center", borderLeft: i === 0 ? "none" : `1px solid ${T.bdr}` }}>{m}</div>)}
        </div>
        {gantt.map((g, i) => {
          const l = (g.start / months.length) * 100;
          const w = ((g.end - g.start) / months.length) * 100;
          return (
            <div key={i} style={{ display: "flex", alignItems: "center", marginBottom: 5 }}>
              <span style={{ fontSize: 10, fontFamily: S, color: T.dim, width: 100, paddingRight: 6, textAlign: "right", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.name}</span>
              <div style={{ flex: 1, position: "relative", height: 11, background: T.s2, borderRadius: 2 }}>
                <div style={{ position: "absolute", left: `${l}%`, width: `${w}%`, height: "100%", background: barColor[g.status], borderRadius: 2, opacity: g.status === "planned" ? 0.5 : 1 }} />
                <div style={{ position: "absolute", left: `${(todayIdx / months.length) * 100}%`, top: -2, bottom: -2, width: 1, background: T.acc }} />
              </div>
            </div>
          );
        })}
      </Box>
      <Box>
        <SL label="Governance (LCD Live)" color={T.p} />
        {d.proposals?.length > 0 ? d.proposals.slice(0, 6).map((p, i) => {
          const status = (p.status || "").replace("PROPOSAL_STATUS_", "") || "UNKNOWN";
          const sc = status.includes("PASSED") ? T.g : status.includes("REJECT") || status.includes("FAIL") ? T.r : status.includes("VOTING") ? T.a : T.mut;
          const tally = p.final_tally_result || p.tally || {};
          const yes = parseFloat(tally.yes_count || tally.yes || 0);
          const no = parseFloat(tally.no_count || tally.no || 0);
          const abs = parseFloat(tally.abstain_count || tally.abstain || 0);
          const tot = yes + no + abs;
          const yPct = tot > 0 ? (yes / tot) * 100 : 0;
          const title = p.title || p.content?.title || p.messages?.[0]?.content?.title || `Proposal #${p.id || p.proposal_id}`;
          return (
            <div key={i} style={{ padding: "6px 0", borderBottom: i < 5 ? `1px solid ${T.bdr}` : "none" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 3 }}>
                <span style={{ fontSize: 11, fontFamily: M, color: T.cyan }}>#{p.id || p.proposal_id}</span>
                <Tag c={sc} bg={sc + "18"} label={status} />
              </div>
              <div style={{ fontSize: 12, fontFamily: S, color: T.txt, marginBottom: 4, overflow: "hidden", textOverflow: "ellipsis", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>{title}</div>
              {tot > 0 && (
                <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                  <div style={{ flex: 1, background: T.s2, borderRadius: 2, height: 4, overflow: "hidden" }}>
                    <div style={{ width: `${yPct}%`, height: "100%", background: yPct >= 50 ? T.g : T.r }} />
                  </div>
                  <span style={{ fontSize: 10, fontFamily: M, color: T.dim, minWidth: 44, textAlign: "right" }}>{yPct.toFixed(0)}% yes</span>
                </div>
              )}
            </div>
          );
        }) : <div style={{ fontSize: 12, fontFamily: S, color: T.dim }}>Loading governance...</div>}
      </Box>
    </div>
  );
}

// ═══ NARRATIVE ═══
function NarrativeAgent({ data: d }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Hdr title="Narrative + Ecosystem" agent="Agent 4 / Research + Live Sentiment" icon="🌐" />

      {d.fng && (
        <Box glow>
          <SL label="Market Sentiment — Fear & Greed Index" color={T.p} />
          <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
            <div style={{ position: "relative", width: 60, height: 60 }}>
              <svg width="60" height="60" viewBox="0 0 60 60">
                <circle cx="30" cy="30" r="24" fill="none" stroke={T.s2} strokeWidth="6" />
                <circle cx="30" cy="30" r="24" fill="none" stroke={d.fng.value > 60 ? T.g : d.fng.value < 30 ? T.r : T.a}
                  strokeWidth="6" strokeDasharray={`${d.fng.value * 1.508} 150.8`}
                  strokeLinecap="round" transform="rotate(-90 30 30)" />
              </svg>
              <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                <span style={{ fontSize: 14, fontFamily: M, fontWeight: 700, color: T.txt }}>{d.fng.value}</span>
              </div>
            </div>
            <div>
              <div style={{ fontSize: 18, fontFamily: M, fontWeight: 700, color: d.fng.value > 60 ? T.g : d.fng.value < 30 ? T.r : T.a, lineHeight: 1 }}>{d.fng.label}</div>
              <div style={{ fontSize: 11, fontFamily: S, color: T.dim, marginTop: 4 }}>alternative.me · updated {d.fng.ts}</div>
            </div>
          </div>
        </Box>
      )}

      <Box>
        <SL label="Key Catalysts" color={T.b} />
        {[
          { d: "Apr 6–8", e: "EVM-only migration (v6.4)", i: "CRITICAL", c: T.acc },
          { d: "Apr 15", e: "55.56M SEI monthly unlock", i: "LOW", c: T.mut },
          { d: "Q2 2026", e: "Giga Mainnet launch", i: "CRITICAL", c: T.acc },
          { d: "Q2–Q3", e: "SEI ETF decision (SEC)", i: "HIGH", c: T.a },
        ].map((x, i) => (
          <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "7px 9px", borderRadius: 4, background: x.i === "CRITICAL" ? T.accG : "transparent", marginBottom: 3, border: `1px solid ${x.i === "CRITICAL" ? T.acc + "20" : "transparent"}` }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <span style={{ fontSize: 11, fontFamily: S, color: T.dim, minWidth: 54 }}>{x.d}</span>
              <span style={{ fontSize: 12, fontFamily: S, color: T.txt, fontWeight: 500 }}>{x.e}</span>
            </div>
            <Tag c={x.c} bg={x.c + "18"} label={x.i} />
          </div>
        ))}
      </Box>

      <Box>
        <SL label="Ecosystem Integrations" color={T.p} />
        <R label="Binance Validator" value="Active" tag={{ c: T.g, bg: T.gD, label: "live" }} />
        <R label="Robinhood" value="Listed" tag={{ c: T.g, bg: T.gD, label: "live" }} />
        <R label="MetaMask" value="Native Support" tag={{ c: T.g, bg: T.gD, label: "live" }} />
        <R label="Seiscan (Etherscan)" value="Live" tag={{ c: T.g, bg: T.gD, label: "sep 2025" }} />
        <R label="Giga (200K TPS)" value="In Development" tag={{ c: T.a, bg: T.aD, label: "Q2–Q3" }} />
      </Box>

      <div style={{ padding: 8, background: T.accG, borderRadius: 4, border: `1px solid ${T.acc}20` }}>
        <div style={{ fontSize: 11, fontFamily: S, color: T.acc }}>⚠ Catalyst data is research/press-sourced except where tagged LIVE</div>
      </div>
    </div>
  );
}

// ═══ AUDIT ═══
function AuditAgent({ data, apiKey, setApiKey, testResults, runTests, testing, autoRefresh, setAutoRefresh, countdown }) {
  const sources = useMemo(() => [
    { name: "SEI Price", live: data.priceSource === "live", ep: "api.binance.com" },
    { name: "Market Cap", live: !!data.marketCap, ep: "api.coingecko.com" },
    { name: "Orderbook", live: !!data.bids, ep: "api.binance.com" },
    { name: "Funding Rate", live: data.fundingRate != null, ep: "fapi.binance.com" },
    { name: "Open Interest", live: !!data.openInterest, ep: "fapi.binance.com" },
    { name: "Klines (48h)", live: !!data.klines, ep: "api.binance.com" },
    { name: "BTC/ETH Macro", live: !!data.btcPrice, ep: "api.coingecko.com" },
    { name: "Fear & Greed", live: !!data.fng, ep: "api.alternative.me" },
    { name: "ATH / ATL", live: !!data.ath, ep: "api.coingecko.com" },
    { name: "Chain TVL", live: !!data.chainTvl, ep: "api.llama.fi" },
    { name: "Protocols TVL", live: data.protocols.length > 0, ep: "api.llama.fi" },
    { name: "Staked SEI", live: !!data.stakedSei, ep: "LCD" },
    { name: "Total Supply", live: !!data.totalSupplySei, ep: "LCD" },
    { name: "Validators", live: !!data.activeValidators, ep: "LCD" },
    { name: "Proposals", live: data.proposals?.length > 0, ep: "LCD" },
    { name: "EVM Block", live: !!data.latestBlock, ep: "Etherscan V2" },
    { name: "Gas Price", live: data.gasPriceGwei != null, ep: "Etherscan V2" },
    { name: "GitHub Repos", live: data.ghRepos.length > 0, ep: "api.github.com" },
    { name: "GitHub Commits", live: data.commits.length > 0, ep: "api.github.com" },
  ], [data]);

  const liveCount = sources.filter(s => s.live).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Hdr title="Data Audit + Self-Test" agent="Transparency Layer" icon="🔍" />
      <Box glow>
        <SL label="Live Data Health" color={T.acc} />
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 10 }}>
          {sources.map((s, i) => (
            <div key={i} title={s.name + ": " + (s.live ? "LIVE" : "PENDING")}
              style={{ width: 12, height: 12, borderRadius: 2, background: s.live ? T.g : T.mut, transition: "background 0.3s", cursor: "default" }} />
          ))}
        </div>
        <R label="Live Endpoints" value={`${liveCount} / ${sources.length}`} tag={{ c: liveCount > 14 ? T.g : liveCount > 8 ? T.a : T.r, bg: liveCount > 14 ? T.gD : liveCount > 8 ? T.aD : T.rD, label: Math.round(liveCount / sources.length * 100) + "%" }} />
        <R label="LCD Provider" value={data.lcdProvider ? data.lcdProvider.replace("https://", "") : "none responding"} />
        <R label="Last Refresh" value={data.ts ? new Date(data.ts).toLocaleTimeString() : "—"} />
        <R label="Auto-Refresh" value={autoRefresh ? `ON (${countdown}s)` : "OFF"} tag={{ c: autoRefresh ? T.g : T.mut, bg: autoRefresh ? T.gD : T.s2, label: `${AUTO_REFRESH_SEC}s interval` }} />
      </Box>
      <Box>
        <SL label="Controls" color={T.cyan} />
        <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
          <button onClick={() => setAutoRefresh(!autoRefresh)} style={{ flex: 1, background: autoRefresh ? T.gD : T.s2, border: `1px solid ${autoRefresh ? T.g : T.bdr}`, borderRadius: 5, padding: "10px", color: autoRefresh ? T.g : T.dim, fontSize: 11, fontFamily: S, cursor: "pointer", fontWeight: 700 }}>
            {autoRefresh ? "◉ AUTO-REFRESH ON" : "◯ AUTO-REFRESH OFF"}
          </button>
          <button onClick={runTests} disabled={testing} style={{ flex: 1, background: testing ? T.s2 : T.bD, border: `1px solid ${T.b}`, borderRadius: 5, padding: "10px", color: testing ? T.dim : T.b, fontSize: 11, fontFamily: S, cursor: testing ? "wait" : "pointer", fontWeight: 700 }}>
            {testing ? "⏱ RUNNING..." : "▶ ENDPOINT SELF-TEST"}
          </button>
        </div>
      </Box>
      {testResults && (
        <Box>
          <SL label={`Self-Test (${testResults.filter(r => r.ok).length}/${testResults.length} passed)`} color={T.p} />
          {testResults.map((r, i) => (
            <div key={i} style={{ padding: "4px 0", borderBottom: i < testResults.length - 1 ? `1px solid ${T.bdr}` : "none" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 12, fontFamily: S, color: T.txt }}>{r.name}</span>
                <Tag c={r.ok ? T.g : T.r} bg={r.ok ? T.gD : T.rD} label={r.ok ? `✓ ${r.ms}ms` : `✗ ${r.error}`} />
              </div>
              <div style={{ fontSize: 10, fontFamily: M, color: T.dim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.url}</div>
            </div>
          ))}
        </Box>
      )}
      <Box>
        <SL label="Etherscan V2 / Seiscan API Key" color={T.cyan} />
        <div style={{ fontSize: 12, fontFamily: S, color: T.dim, lineHeight: 1.7, marginBottom: 8 }}>Free key at <span style={{ color: T.cyan }}>etherscan.io/myapikey</span> · Chain ID 1329 · Stored in localStorage</div>
        <input type="text" value={apiKey} onChange={e => setApiKey(e.target.value)} placeholder="Paste Etherscan V2 API key..."
          style={{ width: "100%", padding: "8px 10px", background: T.s2, border: `1px solid ${T.bdr}`, borderRadius: 5, color: T.txt, fontSize: 12, fontFamily: S, outline: "none" }} />
        <div style={{ fontSize: 11, fontFamily: S, color: apiKey ? T.g : T.dim, marginTop: 4 }}>{apiKey ? "✓ Key active — EVM block/gas enabled" : "⚠ No key — EVM block/gas disabled"}</div>
      </Box>
      <Box>
        <SL label="All Data Sources" color={T.b} />
        {sources.map((s, i) => (
          <div key={i} style={{ padding: "4px 0", borderBottom: i < sources.length - 1 ? `1px solid ${T.bdr}` : "none" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 12, fontFamily: S, color: T.txt }}>{s.name}</span>
              <Tag c={s.live ? T.g : T.a} bg={s.live ? T.gD : T.aD} label={s.live ? "LIVE" : "PENDING"} />
            </div>
            <div style={{ fontSize: 11, fontFamily: M, color: T.dim }}>{s.ep}</div>
          </div>
        ))}
      </Box>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// MAIN APP
// ═══════════════════════════════════════════════════════════════
export default function App() {
  const [tab, setTab] = useState("quant");
  const [apiKey, setApiKey] = useState(() => { try { return localStorage.getItem(API_KEY_STORAGE) || ""; } catch { return ""; } });
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [countdown, setCountdown] = useState(AUTO_REFRESH_SEC);
  const [testResults, setTestResults] = useState(null);
  const [testing, setTesting] = useState(false);
  const [data, setData] = useState({
    loading: true, ts: null,
    price: 0.053, priceSource: "fallback", priceChange24h: null, volume24h: null,
    high24h: null, low24h: null, marketCap: null,
    fundingRate: null, markPrice: null, indexPrice: null,
    openInterest: null, longShortRatio: null, spread: null,
    bids: null, asks: null, klines: null,
    chainTvl: null, protocols: [],
    stakedSei: null, notBondedSei: null, totalSupplySei: null,
    activeValidators: null, unbondingDays: null, proposals: [],
    lcdProvider: null, latestBlock: null, latestBlockSrc: null, gasPriceGwei: null,
    ghRepos: [], commits: [],
    btcPrice: null, ethPrice: null, btcChange24h: null, ethChange24h: null,
    btcDominance: null, fng: null,
    ath: null, athDate: null, atl: null, atlDate: null,
  });

  useEffect(() => {
    try { if (apiKey) localStorage.setItem(API_KEY_STORAGE, apiKey); else localStorage.removeItem(API_KEY_STORAGE); } catch {}
  }, [apiKey]);

  const apiKeyRef = useRef(apiKey);
  apiKeyRef.current = apiKey;
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);

  const fetchAll = useCallback(async () => {
    const s = {
      loading: false, ts: new Date().toISOString(),
      price: 0.053, priceSource: "fallback", priceChange24h: null, volume24h: null,
      high24h: null, low24h: null, marketCap: null,
      fundingRate: null, markPrice: null, indexPrice: null,
      openInterest: null, longShortRatio: null, spread: null,
      bids: null, asks: null, klines: null, chainTvl: null, protocols: [],
      stakedSei: null, notBondedSei: null, totalSupplySei: null,
      activeValidators: null, unbondingDays: null, proposals: [],
      lcdProvider: null, latestBlock: null, latestBlockSrc: null, gasPriceGwei: null,
      ghRepos: [], commits: [],
      btcPrice: null, ethPrice: null, btcChange24h: null, ethChange24h: null,
      btcDominance: null, fng: null,
      ath: null, athDate: null, atl: null, atlDate: null,
    };
    const key = apiKeyRef.current;

    const [
      ticker, book, fp, fOI, fLS,
      cgMarkets, klines,
      chains, protos, fng,
      poolRes, supplyRes, paramsRes, valsRes, gov1, gov2,
      gh, commits
    ] = await Promise.all([
      tf("https://api.binance.com/api/v3/ticker/24hr?symbol=SEIUSDT"),
      tf("https://api.binance.com/api/v3/depth?symbol=SEIUSDT&limit=20"),
      tf("https://fapi.binance.com/fapi/v1/premiumIndex?symbol=SEIUSDT"),
      tf("https://fapi.binance.com/fapi/v1/openInterest?symbol=SEIUSDT"),
      tf("https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=SEIUSDT&period=1h&limit=1"),
      tf("https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=sei-network,bitcoin,ethereum&order=market_cap_desc&per_page=3&page=1&sparkline=false&price_change_percentage=24h"),
      tf("https://api.binance.com/api/v3/klines?symbol=SEIUSDT&interval=1h&limit=48"),
      tf("https://api.llama.fi/v2/chains"),
      tf("https://api.llama.fi/protocols"),
      tf("https://api.alternative.me/fng/?limit=1"),
      lcdFetch("/cosmos/staking/v1beta1/pool"),
      lcdFetch("/cosmos/bank/v1beta1/supply/by_denom?denom=usei"),
      lcdFetch("/cosmos/staking/v1beta1/params"),
      lcdFetch("/cosmos/staking/v1beta1/validators?status=BOND_STATUS_BONDED&pagination.limit=1&pagination.count_total=true"),
      lcdFetch("/cosmos/gov/v1/proposals?pagination.limit=10&pagination.reverse=true"),
      lcdFetch("/cosmos/gov/v1beta1/proposals?pagination.limit=10&pagination.reverse=true"),
      tf("https://api.github.com/orgs/sei-protocol/repos?sort=stars&per_page=8"),
      tf("https://api.github.com/repos/sei-protocol/sei-chain/commits?per_page=10"),
    ]);

    if (ticker) { s.price = parseFloat(ticker.lastPrice); s.priceSource = "live"; s.priceChange24h = parseFloat(ticker.priceChangePercent); s.volume24h = parseFloat(ticker.quoteVolume); s.high24h = parseFloat(ticker.highPrice); s.low24h = parseFloat(ticker.lowPrice); }
    if (book?.bids && book?.asks) { s.bids = book.bids; s.asks = book.asks; if (book.bids[0] && book.asks[0]) { const bb = parseFloat(book.bids[0][0]), ba = parseFloat(book.asks[0][0]); s.spread = ((ba - bb) / ba) * 100; } }
    if (fp) { s.fundingRate = parseFloat(fp.lastFundingRate); s.markPrice = parseFloat(fp.markPrice); s.indexPrice = parseFloat(fp.indexPrice); }
    if (fOI) s.openInterest = parseFloat(fOI.openInterest) * (s.price || 0.053);
    if (fLS?.[0]) s.longShortRatio = parseFloat(fLS[0].longShortRatio).toFixed(2);

    if (cgMarkets && Array.isArray(cgMarkets)) {
      const seiData = cgMarkets.find(c => c.id === "sei-network");
      const btcData = cgMarkets.find(c => c.id === "bitcoin");
      const ethData = cgMarkets.find(c => c.id === "ethereum");
      if (seiData) {
        if (!ticker) { s.price = seiData.current_price; s.priceSource = "live"; }
        s.marketCap = seiData.market_cap;
        s.ath = seiData.ath;
        s.athDate = seiData.ath_date;
        s.atl = seiData.atl;
        s.atlDate = seiData.atl_date;
      }
      if (btcData) { s.btcPrice = btcData.current_price; s.btcChange24h = btcData.price_change_percentage_24h; s.btcDominance = btcData.market_cap_dominance; }
      if (ethData) { s.ethPrice = ethData.current_price; s.ethChange24h = ethData.price_change_percentage_24h; }
    }

    if (klines && Array.isArray(klines)) s.klines = klines.map(k => parseFloat(k[4]));
    if (fng?.data?.[0]) s.fng = { value: parseInt(fng.data[0].value), label: fng.data[0].value_classification, ts: fng.data[0].timestamp ? new Date(parseInt(fng.data[0].timestamp) * 1000).toLocaleDateString() : "" };
    if (chains) { const sei = chains.find(c => c.name === "Sei" || c.gecko_id === "sei-network"); if (sei) s.chainTvl = sei.tvl; }
    if (protos) s.protocols = protos.filter(p => p.chains?.includes("Sei")).sort((a, b) => (b.tvl || 0) - (a.tvl || 0)).slice(0, 12);
    if (poolRes.data?.pool) { s.stakedSei = usei(poolRes.data.pool.bonded_tokens); s.notBondedSei = usei(poolRes.data.pool.not_bonded_tokens); s.lcdProvider = poolRes.provider; }
    if (supplyRes.data?.amount) { s.totalSupplySei = usei(supplyRes.data.amount.amount); if (!s.lcdProvider) s.lcdProvider = supplyRes.provider; }
    if (paramsRes.data?.params?.unbonding_time) { const secs = parseInt(paramsRes.data.params.unbonding_time.replace("s", "")); s.unbondingDays = Math.round(secs / 86400); }
    if (valsRes.data?.pagination?.total) s.activeValidators = parseInt(valsRes.data.pagination.total);
    if (gov1.data?.proposals) s.proposals = gov1.data.proposals;
    else if (gov2.data?.proposals) s.proposals = gov2.data.proposals;
    if (gh && Array.isArray(gh)) s.ghRepos = gh;
    if (commits && Array.isArray(commits)) s.commits = commits;
    if (key) {
      const [blkR, gasR] = await Promise.all([
        tf(`${ETHERSCAN_V2}?chainid=${SEI_CHAINID}&module=proxy&action=eth_blockNumber&apikey=${key}`),
        tf(`${ETHERSCAN_V2}?chainid=${SEI_CHAINID}&module=proxy&action=eth_gasPrice&apikey=${key}`),
      ]);
      if (blkR?.result) { s.latestBlock = parseInt(blkR.result, 16); s.latestBlockSrc = "seiscan"; }
      if (gasR?.result) s.gasPriceGwei = parseInt(gasR.result, 16) / 1e9;
    }
    if (mountedRef.current) setData(s);
  }, []);

  const runTests = useCallback(async () => {
    setTesting(true);
    const tests = [
      { name: "Binance Spot", url: "https://api.binance.com/api/v3/ticker/24hr?symbol=SEIUSDT" },
      { name: "Binance Orderbook", url: "https://api.binance.com/api/v3/depth?symbol=SEIUSDT&limit=5" },
      { name: "Binance Klines", url: "https://api.binance.com/api/v3/klines?symbol=SEIUSDT&interval=1h&limit=5" },
      { name: "Binance Futures", url: "https://fapi.binance.com/fapi/v1/premiumIndex?symbol=SEIUSDT" },
      { name: "CoinGecko Markets", url: "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=sei-network,bitcoin,ethereum&per_page=3" },
      { name: "Fear & Greed Index", url: "https://api.alternative.me/fng/?limit=1" },
      { name: "DefiLlama Chains", url: "https://api.llama.fi/v2/chains" },
      { name: "DefiLlama Protocols", url: "https://api.llama.fi/protocols" },
      { name: "LCD: Polkachu", url: "https://sei-api.polkachu.com/cosmos/staking/v1beta1/pool" },
      { name: "LCD: Official", url: "https://rest.sei-apis.com/cosmos/staking/v1beta1/pool" },
      { name: "LCD: Brocha", url: "https://sei-rest.brocha.in/cosmos/staking/v1beta1/pool" },
      { name: "LCD: Ecostake", url: "https://rest-sei.ecostake.com/cosmos/staking/v1beta1/pool" },
      { name: "LCD: Gov v1", url: "https://sei-api.polkachu.com/cosmos/gov/v1/proposals?pagination.limit=3" },
      { name: "GitHub Repos", url: "https://api.github.com/orgs/sei-protocol/repos?per_page=1" },
      { name: "GitHub Commits", url: "https://api.github.com/repos/sei-protocol/sei-chain/commits?per_page=1" },
    ];
    if (apiKey) tests.push({ name: "Etherscan V2", url: `${ETHERSCAN_V2}?chainid=${SEI_CHAINID}&module=proxy&action=eth_blockNumber&apikey=${apiKey}` });
    const results = await Promise.all(tests.map(async t => { const r = await tryFetch(t.url, {}, 7000); return { ...t, ok: r.ok, ms: r.ms, error: r.error, status: r.status }; }));
    setTestResults(results);
    setTesting(false);
  }, [apiKey]);

  useEffect(() => { fetchAll(); }, [fetchAll]);
  useEffect(() => {
    if (!autoRefresh) return;
    setCountdown(AUTO_REFRESH_SEC);
    const interval = setInterval(() => {
      setCountdown(c => { if (c <= 1) { fetchAll(); return AUTO_REFRESH_SEC; } return c - 1; });
    }, 1000);
    return () => clearInterval(interval);
  }, [autoRefresh, fetchAll]);

  const manualRefresh = () => { setData(d => ({ ...d, loading: true })); setCountdown(AUTO_REFRESH_SEC); fetchAll(); };

  const tabs = [
    { id: "quant", label: "Quant", icon: "📊" },
    { id: "risk", label: "Risk", icon: "⚡" },
    { id: "position", label: "Position", icon: "🎯" },
    { id: "chain", label: "Chain", icon: "🔗" },
    { id: "supply", label: "Supply", icon: "💰" },
    { id: "ghost", label: "Ghost", icon: "👻" },
    { id: "delivery", label: "Delivery", icon: "⚙️" },
    { id: "narrative", label: "Narrative", icon: "🌐" },
    { id: "audit", label: "Audit", icon: "🔍" },
  ];

  const isStale = data.ts && (Date.now() - new Date(data.ts).getTime()) > 180000;
  const priceColor = data.priceChange24h == null ? T.txt : data.priceChange24h >= 0 ? T.g : T.r;

  const tickerItems = [
    { l: "SEI/USDT", v: "$" + (data.price?.toFixed(4) || "---"), c: priceColor },
    { l: "24h", v: pct(data.priceChange24h), c: priceColor },
    { l: "VOL", v: "$" + fmt(data.volume24h), c: T.dim },
    { l: "MCAP", v: "$" + fmt(data.marketCap), c: T.dim },
    { l: "BTC", v: "$" + fmt(data.btcPrice), c: data.btcChange24h >= 0 ? T.g : T.r },
    { l: "ETH", v: "$" + fmt(data.ethPrice), c: data.ethChange24h >= 0 ? T.g : T.r },
    { l: "BTC.D", v: data.btcDominance ? data.btcDominance.toFixed(1) + "%" : "—", c: T.dim },
    { l: "F&G", v: data.fng ? data.fng.value + " " + data.fng.label : "—", c: data.fng ? (data.fng.value > 60 ? T.g : data.fng.value < 30 ? T.r : T.a) : T.dim },
    { l: "TVL", v: "$" + fmt(data.chainTvl), c: T.cyan },
    { l: "BONDED", v: data.stakedSei ? fmt(data.stakedSei) + " SEI" : "—", c: T.b },
    { l: "OI", v: data.openInterest ? "$" + fmt(data.openInterest) : "—", c: T.p },
    { l: "FUNDING", v: data.fundingRate != null ? (data.fundingRate * 100).toFixed(4) + "%" : "—", c: data.fundingRate > 0 ? T.g : T.r },
    { l: "ATH DIST", v: data.price && data.ath ? ((data.price - data.ath) / data.ath * 100).toFixed(1) + "%" : "—", c: T.dim },
  ];

  return (
    <div style={{ minHeight: "100vh", background: T.bg, color: T.txt, fontFamily: S }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600;700&family=Inter:wght@300;400;500;600;700&display=swap');
        @keyframes fadeIn  { from { opacity:0; transform:translateY(4px) } to { opacity:1; transform:translateY(0) } }
        @keyframes fadeTab { from { opacity:0; transform:translateX(-4px) } to { opacity:1; transform:translateX(0) } }
        @keyframes pulse   { 0%,100%{opacity:1} 50%{opacity:.15} }
        @keyframes ticker  { from { transform:translateX(0) } to { transform:translateX(-50%) } }
        * { box-sizing:border-box; margin:0; padding:0; }
        ::-webkit-scrollbar { width:3px; height:3px; }
        ::-webkit-scrollbar-track { background:transparent; }
        ::-webkit-scrollbar-thumb { background:rgba(255,255,255,0.1); border-radius:3px; }
        input:focus { border-color:${T.b} !important; box-shadow:0 0 0 3px ${T.b}20 !important; outline:none; }
        button { transition: all 0.15s; }
        .sei-r { border-bottom: 1px solid ${T.bdr}; transition: background 0.1s; }
        .sei-r:last-child { border-bottom: none; }
        .sei-r:hover { background: rgba(255,255,255,0.02); margin: 0 -6px; padding-left: 6px; padding-right: 6px; border-radius: 5px; }
        .sei-tab { transition: color 0.15s, border-color 0.15s; }
        .sei-tab:hover { color: ${T.txt} !important; }
        .sei-srcbadge { transition: all 0.3s; }
        .sei-srcbadge:hover { transform: scale(1.05); }
        .sei-btn:hover:not(:disabled) { filter: brightness(1.15); }
        .sei-btn:active:not(:disabled) { transform: scale(0.98); }
      `}</style>

      {/* ── TICKER TAPE ── */}
      {!data.loading && (
        <div style={{ background: T.s1, borderBottom: `1px solid ${T.bdr}`, overflow: "hidden", height: 26, display: "flex", alignItems: "center" }}>
          <div style={{ display: "flex", animation: "ticker 50s linear infinite", whiteSpace: "nowrap" }}>
            {[...tickerItems, ...tickerItems].map((item, i) => (
              <div key={i} style={{ display: "flex", gap: 6, alignItems: "center", padding: "0 20px", borderRight: `1px solid ${T.bdr}` }}>
                <span style={{ fontSize: 10, fontFamily: S, color: T.mut, letterSpacing: "0.06em", fontWeight: 600, textTransform: "uppercase" }}>{item.l}</span>
                <span style={{ fontSize: 11, fontFamily: M, color: item.c, fontWeight: 600 }}>{item.v}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── HEADER ── */}
      <div style={{ borderBottom: `1px solid ${T.bdr}`, padding: "0 24px", display: "flex", justifyContent: "space-between", alignItems: "stretch", background: T.s1, minHeight: 56 }}>
        {/* LEFT: Logo */}
        <div style={{ display: "flex", alignItems: "center", gap: 14, borderRight: `1px solid ${T.bdr}`, paddingRight: 24 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ width: 8, height: 8, borderRadius: "50%", background: data.loading ? T.a : T.g, boxShadow: `0 0 10px ${data.loading ? T.a : T.g}88`, animation: data.loading ? "pulse 1.2s ease-in-out infinite" : "none", flexShrink: 0 }} />
            <div>
              <div style={{ fontSize: 14, fontFamily: M, fontWeight: 700, letterSpacing: "0.08em", color: T.txt, lineHeight: 1 }}>SEI TERMINAL</div>
              <div style={{ fontSize: 10, fontFamily: S, color: T.dim, marginTop: 2, letterSpacing: "0.04em" }}>INSTITUTIONAL · v8.1</div>
            </div>
          </div>
          {isStale && <Tag c={T.r} bg={T.rD} label="STALE DATA" />}
        </div>

        {/* CENTER: Source status */}
        <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "0 24px", flex: 1 }}>
          {[
            { l: "BINANCE", ok: data.priceSource === "live" },
            { l: "COINGECKO", ok: !!data.marketCap },
            { l: "LCD", ok: !!data.stakedSei },
            { l: "SEISCAN", ok: !!data.latestBlock },
            { l: "GITHUB", ok: data.ghRepos.length > 0 },
            { l: "F&G", ok: !!data.fng },
          ].map((s, i) => (
            <div key={i} className="sei-srcbadge" style={{ display: "flex", alignItems: "center", gap: 5, padding: "4px 10px", borderRadius: 20, background: s.ok ? T.gD : T.mut + "30", border: `1px solid ${s.ok ? T.g + "35" : T.bdr}` }}>
              <div style={{ width: 5, height: 5, borderRadius: "50%", background: s.ok ? T.g : T.dim, boxShadow: s.ok ? `0 0 5px ${T.g}` : "none" }} />
              <span style={{ fontSize: 10, fontFamily: S, color: s.ok ? T.g : T.dim, fontWeight: 600, letterSpacing: "0.05em" }}>{s.l}</span>
            </div>
          ))}
        </div>

        {/* RIGHT: Price + refresh */}
        <div style={{ display: "flex", alignItems: "center", gap: 20, borderLeft: `1px solid ${T.bdr}`, paddingLeft: 24 }}>
          <div style={{ textAlign: "right" }}>
            <FlashVal value={"$" + (data.price?.toFixed(5) || "—")} color={priceColor} style={{ fontSize: 20, fontFamily: M, fontWeight: 700, lineHeight: 1, letterSpacing: "-0.01em" }} />
            <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "flex-end", marginTop: 3 }}>
              {data.priceChange24h != null && (
                <span style={{ fontSize: 12, fontFamily: M, color: priceColor, fontWeight: 600 }}>{data.priceChange24h >= 0 ? "▲ +" : "▼ "}{data.priceChange24h.toFixed(2)}%</span>
              )}
              <span style={{ fontSize: 10, fontFamily: S, color: T.dim }}>{autoRefresh ? `↻ ${countdown}s` : "manual"}</span>
            </div>
          </div>
          <button onClick={manualRefresh} className="sei-btn" style={{ background: T.s2, border: `1px solid ${T.bdr}`, borderRadius: 8, padding: "8px 14px", color: T.dim, fontSize: 13, fontFamily: M, cursor: "pointer", lineHeight: 1 }}>↻</button>
        </div>
      </div>

      {/* ── TABS ── */}
      <div style={{ display: "flex", borderBottom: `1px solid ${T.bdr}`, overflowX: "auto", background: T.s1 }}>
        {tabs.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)} style={{
            flex: "1 0 auto", minWidth: 64, padding: "11px 8px",
            background: tab === t.id ? T.bg : "transparent",
            border: "none",
            borderBottom: tab === t.id ? `2px solid ${T.acc}` : "2px solid transparent",
            color: tab === t.id ? T.txt : T.dim,
            fontSize: 11, fontFamily: S, fontWeight: tab === t.id ? 700 : 400,
            cursor: "pointer", letterSpacing: "0.03em", textTransform: "uppercase", whiteSpace: "nowrap",
          }}>{t.icon} {t.label}</button>
        ))}
      </div>

      {/* ── CONTENT ── */}
      <div style={{ padding: "14px 16px", maxWidth: 720, margin: "0 auto", animation: "fadeIn 0.15s ease-out" }} key={tab}>
        {data.loading ? (
          <div style={{ padding: 80, textAlign: "center", fontFamily: S, color: T.dim }}>
            <div style={{ fontSize: 22, marginBottom: 10 }}>⚡</div>
            <div style={{ fontSize: 12, letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 6 }}>INITIALIZING INTELLIGENCE RAILS</div>
            <div style={{ fontSize: 11, color: T.dim }}>Binance · CoinGecko · DefiLlama · LCD · GitHub · Seiscan · F&G</div>
          </div>
        ) : (
          <>
            {tab === "quant" && <QuantAgent data={data} />}
            {tab === "risk" && <RiskAgent data={data} />}
            {tab === "position" && <PositionAgent data={data} />}
            {tab === "chain" && <OnChainAgent data={data} />}
            {tab === "supply" && <SupplyAgent data={data} />}
            {tab === "ghost" && <GhostFloatAgent data={data} />}
            {tab === "delivery" && <DeliveryAgent data={data} />}
            {tab === "narrative" && <NarrativeAgent data={data} />}
            {tab === "audit" && <AuditAgent data={data} apiKey={apiKey} setApiKey={setApiKey}
              testResults={testResults} runTests={runTests} testing={testing}
              autoRefresh={autoRefresh} setAutoRefresh={setAutoRefresh} countdown={countdown} />}
          </>
        )}
      </div>

      <div style={{ borderTop: `1px solid ${T.bdr}`, padding: "6px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12 }}>
        <p style={{ margin: 0, fontSize: 10, fontFamily: S, color: T.dim, letterSpacing: "0.02em" }}>
          RAILS: Binance · CoinGecko · DefiLlama · LCD (Polkachu/Official/Brocha/Ecostake) · GitHub · Etherscan V2 (Seiscan 1329) · alternative.me
        </p>
        <p style={{ margin: 0, fontSize: 10, fontFamily: S, color: T.dim }}>Not financial advice</p>
      </div>
    </div>
  );
}
