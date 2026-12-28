"use client";

import Link from "next/link";
import { ArrowRight, ArrowUpRight, BookOpen, Calculator, FlaskConical, ShieldAlert, TrendingDown, TrendingUp } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChartCanvas } from "@/components/ChartCanvas";
import { TapeFibresCanvas } from "@/components/TapeFibresCanvas";
import { TopNav } from "@/components/TopNav";
import { CountUp } from "@/components/react-bits/CountUp";
import { DecryptedText } from "@/components/react-bits/DecryptedText";
import { SpotlightSurface } from "@/components/react-bits/SpotlightSurface";
import { formatNum as fmtNum, formatPct as fmtPct, formatPrice as fmtPrice, formatPriceInput } from "@/quant/format";
import { computeStraddleBreakevens } from "@/quant/jpm-models";
import type { AnalysisSnapshot, EvidenceClaim, Interval } from "@/quant/types";

interface OperateWorkbenchProps {
  initialSnapshot: AnalysisSnapshot;
}

export function OperateWorkbench({ initialSnapshot }: OperateWorkbenchProps) {
  const [snapshot, setSnapshot] = useState<AnalysisSnapshot>(initialSnapshot);
  const [symbol, setSymbol] = useState(initialSnapshot.instrument.symbol);
  const [interval, setInterval] = useState<Interval>(initialSnapshot.interval);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // UI-01 fix: separate hover preview from click/tap pinned claim so touch taps never self-cancel
  const [hoveredClaim, setHoveredClaim] = useState<EvidenceClaim | null>(null);
  const [pinnedClaim, setPinnedClaim] = useState<EvidenceClaim | null>(null);
  const activeClaim = hoveredClaim ?? pinnedClaim;
  const abortRef = useRef<AbortController | null>(null);

  // Chart overlay controls
  const [showBollinger, setShowBollinger] = useState(true);
  const [showRegression, setShowRegression] = useState(true);
  const [showCone, setShowCone] = useState(true);
  const [subPane, setSubPane] = useState<"rsi" | "macd" | "volume" | "drawdown">("rsi");

  // Analytical deck tab
  const [deckTab, setDeckTab] = useState<"alpha158" | "risk" | "scenarios">("alpha158");

  // JPMorgan manual IV + straddle calculator state
  const [manualIvPct, setManualIvPct] = useState<string>("");
  const lastClose = snapshot.bars[snapshot.bars.length - 1]?.close ?? 100;
  const [straddleStrike, setStraddleStrike] = useState<string>(formatPriceInput(lastClose));
  const [callPrem, setCallPrem] = useState<string>(formatPriceInput(lastClose * 0.035));
  const [putPrem, setPutPrem] = useState<string>(formatPriceInput(lastClose * 0.032));

  useEffect(() => {
    const c = snapshot.bars[snapshot.bars.length - 1]?.close ?? 100;
    setStraddleStrike(formatPriceInput(c));
    setCallPrem(formatPriceInput(c * 0.035));
    setPutPrem(formatPriceInput(c * 0.032));
  }, [snapshot.id, snapshot.bars]);

  const fetchSnapshot = useCallback(
    async (nextSymbol: string, nextInterval: Interval, ivDecimal?: number | null) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      setErrorMsg(null);
      try {
        const qs = new URLSearchParams({
          symbol: nextSymbol,
          interval: nextInterval,
        });
        if (ivDecimal && ivDecimal > 0) qs.set("iv", String(ivDecimal));
        const res = await fetch(`/api/analyze?${qs.toString()}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as AnalysisSnapshot;
        if (ctrl.signal.aborted) return;
        setSnapshot(data);
        setSymbol(data.instrument.symbol);
        setInterval(data.interval);
        setHoveredClaim(null);
        setPinnedClaim(null);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setErrorMsg(err instanceof Error ? err.message : "Could not load market data.");
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    },
    [],
  );

  const lastIdx = snapshot.bars.length - 1;
  const prevClose = snapshot.bars[Math.max(0, lastIdx - 1)]?.close ?? lastClose;
  const oneBarRet = prevClose > 0 ? lastClose / prevClose - 1 : 0;
  const roc20 = snapshot.factors.roc20[lastIdx];

  const straddleCalc = computeStraddleBreakevens(
    Number(straddleStrike) || lastClose,
    Math.max(0, Number(callPrem) || 0),
    Math.max(0, Number(putPrem) || 0),
  );

  const regimeColor =
    snapshot.regime.direction === "bullish"
      ? "var(--positive)"
      : snapshot.regime.direction === "bearish"
        ? "var(--negative)"
        : "var(--accent)";

  return (
    <div className="min-h-screen flex flex-col">
      <TopNav
        symbol={symbol}
        interval={interval}
        source={snapshot.source}
        onSelectSymbol={(s) => fetchSnapshot(s, interval)}
        onSelectInterval={(iv) => fetchSnapshot(symbol, iv)}
      />

      <main id="main-content" className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">
        {/* Asset Headline Strip */}
        <section
          data-reveal="up"
          data-intro=""
          className="mb-5 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--line)] pb-5"
        >
          <div>
            <div className="flex flex-wrap items-baseline gap-3">
              <h1 className="font-display text-3xl font-medium tracking-[-0.03em] text-[var(--ink)] sm:text-4xl">
                {snapshot.instrument.name}
              </h1>
              <span className="font-mono-num text-sm text-[var(--muted)]">
                {snapshot.instrument.symbol}
              </span>
              <span className="rounded-[2px] border border-[var(--line)] bg-[var(--surface)] px-2 py-0.5 font-mono-num text-[11px] uppercase tracking-[0.06em] text-[var(--muted)]">
                {snapshot.instrument.assetClass} · {snapshot.conventions.annualizationFactor}d basis
              </span>
            </div>
            <p className="mt-1.5 max-w-[70ch] text-sm text-[var(--muted)]">
              Select or focus any claim in the Market Reading to highlight the exact candle window, structural level, and formula on the chart.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 sm:gap-5">
            <div className="text-left sm:text-right">
              <div className="font-mono-num text-2xl font-semibold tracking-[-0.02em] text-[var(--ink)] sm:text-3xl">
                $<CountUp value={lastClose} format={fmtPrice} />
              </div>
              <div className="mt-0.5 flex items-center justify-start gap-3 font-mono-num text-xs sm:justify-end">
                <span style={{ color: oneBarRet >= 0 ? "var(--positive)" : "var(--negative)" }}>
                  {oneBarRet >= 0 ? "▲" : "▼"} {fmtPct(oneBarRet)} 1B
                </span>
                <span className="text-[var(--muted)]">
                  20B: <strong className="text-[var(--ink)]">{fmtPct(roc20)}</strong>
                </span>
              </div>
            </div>

            <SpotlightSurface className="rounded-[3px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2">
              <div className="font-mono-num text-[11px] uppercase tracking-[0.06em] text-[var(--muted)]">
                Regime Classification
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-sm font-semibold" style={{ color: regimeColor }}>
                {snapshot.regime.direction === "bullish" && <TrendingUp className="h-4 w-4" aria-hidden="true" />}
                {snapshot.regime.direction === "bearish" && <TrendingDown className="h-4 w-4" aria-hidden="true" />}
                <DecryptedText text={snapshot.regime.label} />
              </div>
            </SpotlightSurface>
          </div>
        </section>

        {/* Subtle Ambrel ambient copper-fibre horizon ribbon (driven on GSAP single clock) */}
        <div className="mb-4 overflow-hidden rounded-[3px] border border-[var(--line)] bg-[var(--well)]">
          <TapeFibresCanvas mode="ambient" height={54} />
        </div>

        {errorMsg && (
          <div role="alert" className="mb-4 rounded-[3px] border border-[var(--negative)] bg-[var(--negative-soft)] px-4 py-2.5 text-sm text-[var(--ink)]">
            {errorMsg}
          </div>
        )}

        {snapshot.warnings.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-[3px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-xs text-[var(--muted)]">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
            <span>{snapshot.warnings[0]}</span>
            <span className="ml-auto font-mono-num text-[11px]">
              Source: {snapshot.source.provider}
            </span>
          </div>
        )}

        {/* Primary Asymmetric Desk: 66% Chart + 34% Claim-to-Evidence Reading */}
        <section
          aria-label="Live technical chart and structured market reading"
          className="grid grid-cols-1 gap-5 lg:grid-cols-12"
        >
          <div className="flex flex-col gap-3 lg:col-span-8">
            {/* Overlay & Sub-Pane Instrument Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Chart overlays">
                <button
                  type="button"
                  onClick={() => setShowBollinger((v) => !v)}
                  data-active={showBollinger ? "true" : "false"}
                  className="btn-instrument text-xs"
                >
                  Bollinger(20,2)
                </button>
                <button
                  type="button"
                  onClick={() => setShowRegression((v) => !v)}
                  data-active={showRegression ? "true" : "false"}
                  className="btn-instrument text-xs"
                >
                  OLS Trend(20)
                </button>
                <button
                  type="button"
                  onClick={() => setShowCone((v) => !v)}
                  data-active={showCone ? "true" : "false"}
                  className="btn-instrument text-xs"
                >
                  {snapshot.volatilityCone.volSource === "manual-iv" ? "Implied-Vol Cone" : "Realized-Vol Cone"}
                </button>
              </div>

              <div className="flex items-center gap-1 rounded-[3px] border border-[var(--line)] bg-[var(--well)] p-0.5" role="group" aria-label="Sub-pane indicator">
                {(
                  [
                    { id: "rsi", label: "RSI(14)" },
                    { id: "macd", label: "MACD" },
                    { id: "volume", label: "Volume" },
                    { id: "drawdown", label: "Drawdown" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSubPane(tab.id)}
                    data-active={subPane === tab.id ? "true" : "false"}
                    className="min-h-[30px] rounded-[2px] px-2.5 font-mono-num text-[11px] text-[var(--muted)] transition-colors hover:text-[var(--ink)] data-[active=true]:bg-[var(--surface-raised)] data-[active=true]:text-[var(--accent)]"
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
              <ChartCanvas
                snapshot={snapshot}
                activeClaim={activeClaim}
                showBollinger={showBollinger}
                showRegression={showRegression}
                showCone={showCone}
                subPane={subPane}
              />
            </div>

            {/* Active Claim Formula Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-xs">
              <span className="text-[var(--muted)]">
                {activeClaim ? (
                  <>
                    <strong className="text-[var(--accent)]">{activeClaim.title}:</strong>{" "}
                    <span className="font-mono-num text-[var(--ink)]">{activeClaim.formula}</span>
                  </>
                ) : (
                  <>
                    Conventions: <span className="font-mono-num text-[var(--ink)]">Closed bars only · ddof=1 · {snapshot.conventions.annualizationFactor} periods/yr · zero-drift GBM cone</span>
                  </>
                )}
              </span>
              <Link href="/method" className="nav-link py-0 text-xs">
                <span>Calculation audit</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>

          {/* Right Rail: Structured 5-Part Market Reading */}
          <aside aria-label="Structured market reading" className="flex flex-col gap-3 lg:col-span-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-medium tracking-[-0.02em] text-[var(--ink)]">
                Market Reading
              </h2>
              <span className="font-mono-num text-[11px] text-[var(--muted)]">
                {snapshot.bars.length} closed bars
              </span>
            </div>

            <div className="flex flex-col gap-2.5">
              {snapshot.claims.map((claim) => {
                const isSelected = activeClaim?.id === claim.id;
                const badgeTone =
                  claim.category === "invalidation"
                    ? "text-[var(--negative)]"
                    : claim.category === "counter"
                      ? "text-[var(--accent)]"
                      : claim.category === "supporting"
                        ? "text-[var(--positive)]"
                        : "text-[var(--muted)]";
                return (
                  <button
                    key={claim.id}
                    type="button"
                    onPointerEnter={(e) => {
                      if (e.pointerType === "mouse") setHoveredClaim(claim);
                    }}
                    onPointerLeave={(e) => {
                      if (e.pointerType === "mouse") setHoveredClaim(null);
                    }}
                    onFocus={() => setHoveredClaim(claim)}
                    onBlur={() => setHoveredClaim(null)}
                    onClick={() => setPinnedClaim((prev) => (prev?.id === claim.id ? null : claim))}
                    data-active={isSelected ? "true" : "false"}
                    aria-pressed={pinnedClaim?.id === claim.id}
                    className="claim-row"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-mono-num text-[11px] font-medium uppercase tracking-[0.06em] ${badgeTone}`}>
                        {claim.title}
                      </span>
                      <span className="font-mono-num text-[11px] text-[var(--ink)]">
                        {claim.metricValue}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[13.5px] leading-[1.52] text-[var(--ink)]/90">
                      {claim.text}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-[var(--line)] bg-[var(--surface)] p-3.5">
              <div>
                <div className="text-sm font-medium text-[var(--ink)]">
                  Test your reading before acting
                </div>
                <p className="text-xs text-[var(--muted)]">
                  Freeze this snapshot in Jane Street Socratic mode with masked indicators.
                </p>
              </div>
              <Link
                href={`/learn?symbol=${encodeURIComponent(symbol)}`}
                className="btn-primary text-xs"
              >
                <span>Learn this setup</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </aside>
        </section>

        {/* Below-the-Fold Analytical Instrument Deck */}
        <section aria-label="Quantitative factor and risk deck" className="mt-10 border-t border-[var(--line)] pt-7">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Analytical modules">
              <button
                type="button"
                role="tab"
                aria-selected={deckTab === "alpha158"}
                onClick={() => setDeckTab("alpha158")}
                data-active={deckTab === "alpha158" ? "true" : "false"}
                className="btn-instrument text-xs"
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Alpha158 Factors (Qlib)</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={deckTab === "risk"}
                onClick={() => setDeckTab("risk")}
                data-active={deckTab === "risk" ? "true" : "false"}
                className="btn-instrument text-xs"
              >
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Risk &amp; Econometrics (GS-Quant)</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={deckTab === "scenarios"}
                onClick={() => setDeckTab("scenarios")}
                data-active={deckTab === "scenarios" ? "true" : "false"}
                className="btn-instrument text-xs"
              >
                <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Volatility Cone &amp; Altman Z&prime;&prime; (JPMorgan)</span>
              </button>
            </div>

            <Link
              href={`/research?symbol=${encodeURIComponent(symbol)}`}
              className="nav-link text-xs"
            >
              <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open Walk-Forward Backtest Lab</span>
            </Link>
          </div>

          {deckTab === "alpha158" && (() => {
            const alphaRows = [
              {
                name: "KMID2 / KUP2 / KLOW2",
                family: "K-Bar Geometry",
                val: `${fmtNum(snapshot.factors.kbar.kmid2[lastIdx])} / ${fmtNum(snapshot.factors.kbar.kup2[lastIdx])} / ${fmtNum(snapshot.factors.kbar.klow2[lastIdx])}`,
                note: "Range-normalized body, upper wick, and lower wick ratios (scale-invariant across assets).",
              },
              {
                name: "BETA20 (Trend Slope)",
                family: "OLS Regression",
                val: `${fmtPct(snapshot.factors.ols20.beta[lastIdx])}/bar`,
                note: "Normalized 20-bar linear regression slope (slope / C_t). Distinct from market beta vs benchmark.",
              },
              {
                name: "RSQR20 (Linearity)",
                family: "OLS Regression",
                val: fmtNum(snapshot.factors.ols20.rsqr[lastIdx]),
                note: "R² of 20-bar price fit [0..1]. Measures consistency, never direction; uses relative std guard.",
              },
              {
                name: "RESI20 (Trend Residual)",
                family: "OLS Regression",
                val: fmtPct(snapshot.factors.ols20.resi[lastIdx]),
                note: "(C_t - Fitted_t) / C_t. Isolates short-term stretch away from the prevailing trend line.",
              },
              {
                name: "ROC20 (Signed vs Qlib)",
                family: "Momentum",
                val: `${fmtPct(snapshot.factors.roc20[lastIdx])} (Qlib: ${fmtNum(snapshot.factors.qlibRoc20[lastIdx], 3)})`,
                note: "Displays conventional C_t/C_{t-20} - 1 alongside raw Qlib C_{t-20}/C_t (<1 means rally).",
              },
              {
                name: "RSV20 / IMAX20 / IMIN20",
                family: "Range & Recency",
                val: `${fmtPct(snapshot.factors.rsv20[lastIdx], false)} · Hi ${fmtNum(snapshot.factors.imax20[lastIdx])} · Lo ${fmtNum(snapshot.factors.imin20[lastIdx])}`,
                note: "Stochastic position in 20-bar range plus Aroon-style recency (1.0 = today).",
              },
              {
                name: "CORR20 / CORD20",
                family: "Price-Volume Flow",
                val: `${fmtNum(snapshot.factors.corr20[lastIdx])} / ${fmtNum(snapshot.factors.cord20[lastIdx])}`,
                note: "20-bar correlation of price with log volume (CORR) and returns with log volume changes (CORD).",
              },
            ];
            return (
              <>
                {/* Mobile stacked layout (< md): zero horizontal clipping at 390px */}
                <div className="divide-y divide-[var(--line)] rounded-[3px] border border-[var(--line)] bg-[var(--surface)] md:hidden">
                  {alphaRows.map((row) => (
                    <div key={row.name} className="p-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-mono-num text-xs font-semibold text-[var(--ink)]">{row.name}</span>
                        <span className="font-mono-num text-xs text-[var(--ink)]">{row.val}</span>
                      </div>
                      <div className="mt-1 text-[11px] font-medium text-[var(--accent)]">{row.family}</div>
                      <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">{row.note}</p>
                    </div>
                  ))}
                </div>

                {/* Desktop tabular matrix (>= md) */}
                <div className="hidden overflow-x-auto rounded-[3px] border border-[var(--line)] bg-[var(--surface)] md:block">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[var(--line)] bg-[var(--well)] font-mono-num text-[11px] uppercase tracking-[0.06em] text-[var(--muted)]">
                        <th className="px-4 py-3">Factor</th>
                        <th className="px-4 py-3">Family</th>
                        <th className="px-4 py-3 text-right">Latest Value</th>
                        <th className="px-4 py-3">Formula &amp; Upstream Convention</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {alphaRows.map((row) => (
                        <tr key={row.name} className="hover:bg-[var(--surface-raised)]/60">
                          <td className="px-4 py-3 font-mono-num text-xs font-semibold text-[var(--ink)]">{row.name}</td>
                          <td className="px-4 py-3 text-xs text-[var(--accent)]">{row.family}</td>
                          <td className="px-4 py-3 text-right font-mono-num text-xs text-[var(--ink)]">{row.val}</td>
                          <td className="px-4 py-3 text-xs text-[var(--muted)]">{row.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            );
          })()}

          {deckTab === "risk" && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-[3px] border border-[var(--line)] bg-[var(--surface)] p-5">
                <h3 className="font-display text-lg font-medium text-[var(--ink)]">
                  Volatility &amp; Drawdown Profile
                </h3>
                <dl className="mt-4 divide-y divide-[var(--line)] text-sm">
                  {[
                    ["Realized Vol (20B)", fmtPct(snapshot.indicators.realizedVol20[lastIdx], false), `Log returns ddof=1 × √${snapshot.conventions.annualizationFactor}`],
                    ["EWMA Volatility (λ=0.94)", fmtPct(snapshot.risk.ewmaVolatility, false), "Exponentially weighted variance (faster regime response)"],
                    ["Peak-to-Trough Max DD", fmtPct(snapshot.risk.maxDrawdown), `Current DD: ${fmtPct(snapshot.risk.currentDrawdown)}`],
                    ["Required Recovery Gain", fmtPct(snapshot.risk.requiredRecovery), "Convex burden: 1 / (1 + DD) - 1"],
                    ["ATR(14) Wilder", `$${fmtPrice(snapshot.indicators.atr14[lastIdx] ?? 0)}`, `${fmtPct((snapshot.indicators.atr14[lastIdx] ?? 0) / lastClose, false)} of spot`],
                  ].map(([label, val, sub]) => (
                    <div key={label} className="flex items-baseline justify-between gap-4 py-2.5">
                      <div>
                        <dt className="text-xs font-medium text-[var(--ink)]">{label}</dt>
                        <dd className="text-[11px] text-[var(--muted)]">{sub}</dd>
                      </div>
                      <dd className="font-mono-num text-sm font-semibold text-[var(--ink)]">{val}</dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div className="rounded-[3px] border border-[var(--line)] bg-[var(--surface)] p-5">
                <h3 className="font-display text-lg font-medium text-[var(--ink)]">
                  Return Ratios &amp; Benchmark Alignment
                </h3>
                <dl className="mt-4 divide-y divide-[var(--line)] text-sm">
                  {[
                    ["Annualized Return (Compounded)", fmtPct(snapshot.risk.annualizedReturnCompound), `Geometric growth across ${snapshot.risk.sampleBars} closed bars`],
                    ["Annualized Return (Arithmetic)", fmtPct(snapshot.risk.annualizedReturnArithmetic), "Qlib sum-mode diagnostic (uncompounded)"],
                    ["Sharpe Ratio (rf = 4.0%)", fmtNum(snapshot.risk.sharpeRatio), "Periodic risk-free adjustment matching annualization basis"],
                    ["Sortino Ratio (Downside)", fmtNum(snapshot.risk.sortinoRatio), "Penalizes negative excess return variance only"],
                    [`Beta & Corr vs ${snapshot.risk.benchmarkSymbol}`, `${fmtNum(snapshot.risk.betaVsBenchmark)} · r = ${fmtNum(snapshot.risk.correlationVsBenchmark)}`, "Joined on shared UTC dates before computing returns"],
                  ].map(([label, val, sub]) => (
                    <div key={label} className="flex items-baseline justify-between gap-4 py-2.5">
                      <div>
                        <dt className="text-xs font-medium text-[var(--ink)]">{label}</dt>
                        <dd className="text-[11px] text-[var(--muted)]">{sub}</dd>
                      </div>
                      <dd className="font-mono-num text-sm font-semibold text-[var(--ink)]">{val}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          )}

          {deckTab === "scenarios" && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="rounded-[3px] border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg font-medium text-[var(--ink)]">
                      {snapshot.volatilityCone.volSource === "manual-iv"
                        ? "Manual Implied-Volatility Cone (GBM)"
                        : "Realized-Volatility Scenario Cone (GBM, μ=0)"}
                    </h3>
                    <p className="text-xs text-[var(--muted)]">
                      Closed-form lognormal quantiles plus 300 seeded Monte Carlo paths. Enter option IV below to switch from realized to implied mode.
                    </p>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const v = Number(manualIvPct);
                      fetchSnapshot(symbol, interval, v > 0 ? v / 100 : null);
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <label htmlFor="manual-iv" className="font-mono-num text-[11px] text-[var(--muted)]">
                      IV %
                    </label>
                    <input
                      id="manual-iv"
                      type="number"
                      step="1"
                      min="1"
                      max="300"
                      value={manualIvPct}
                      onChange={(e) => setManualIvPct(e.target.value)}
                      placeholder={(snapshot.volatilityCone.sigmaAnnual * 100).toFixed(0)}
                      className="h-8 w-20 rounded-[2px] border border-[var(--line)] bg-[var(--well)] px-2 font-mono-num text-xs text-[var(--ink)]"
                    />
                    <button type="submit" className="btn-instrument h-8 px-2.5 text-xs">
                      Apply
                    </button>
                  </form>
                </div>

                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[480px] border-collapse text-left font-mono-num text-xs">
                    <thead>
                      <tr className="border-b border-[var(--line)] text-[11px] text-[var(--muted)]">
                        <th className="py-2 pr-3">Horizon</th>
                        <th className="py-2 px-2 text-right">Straddle E[|ΔS|]</th>
                        <th className="py-2 px-2 text-right">P05</th>
                        <th className="py-2 px-2 text-right">P25</th>
                        <th className="py-2 px-2 text-right">P50</th>
                        <th className="py-2 px-2 text-right">P75</th>
                        <th className="py-2 pl-2 text-right">P95</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {snapshot.volatilityCone.horizons.map((h) => (
                        <tr key={h.days}>
                          <td className="py-2.5 pr-3 font-semibold text-[var(--ink)]">{h.days}D</td>
                          <td className="py-2.5 px-2 text-right text-[var(--accent)]">
                            ±{fmtPct(h.straddleExpectedMovePct, false)}
                          </td>
                          <td className="py-2.5 px-2 text-right text-[var(--negative)]">${fmtPrice(h.quantiles.p05)}</td>
                          <td className="py-2.5 px-2 text-right text-[var(--muted)]">${fmtPrice(h.quantiles.p25)}</td>
                          <td className="py-2.5 px-2 text-right text-[var(--ink)]">${fmtPrice(h.quantiles.p50)}</td>
                          <td className="py-2.5 px-2 text-right text-[var(--muted)]">${fmtPrice(h.quantiles.p75)}</td>
                          <td className="py-2.5 pl-2 text-right text-[var(--positive)]">${fmtPrice(h.quantiles.p95)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Straddle Expiration Breakeven Calculator */}
                <div className="mt-5 border-t border-[var(--line)] pt-4">
                  <div className="text-xs font-medium text-[var(--ink)]">
                    Long Straddle Expiration Breakevens (K ± (Call + Put))
                  </div>
                  <div className="mt-2.5 grid grid-cols-3 gap-2.5">
                    <label className="text-[11px] text-[var(--muted)]">
                      Strike (K)
                      <input
                        type="number"
                        step="any"
                        value={straddleStrike}
                        onChange={(e) => setStraddleStrike(e.target.value)}
                        className="mt-1 block w-full rounded-[2px] border border-[var(--line)] bg-[var(--well)] px-2.5 py-1.5 font-mono-num text-xs text-[var(--ink)]"
                      />
                    </label>
                    <label className="text-[11px] text-[var(--muted)]">
                      Call Premium
                      <input
                        type="number"
                        step="any"
                        value={callPrem}
                        onChange={(e) => setCallPrem(e.target.value)}
                        className="mt-1 block w-full rounded-[2px] border border-[var(--line)] bg-[var(--well)] px-2.5 py-1.5 font-mono-num text-xs text-[var(--ink)]"
                      />
                    </label>
                    <label className="text-[11px] text-[var(--muted)]">
                      Put Premium
                      <input
                        type="number"
                        step="any"
                        value={putPrem}
                        onChange={(e) => setPutPrem(e.target.value)}
                        className="mt-1 block w-full rounded-[2px] border border-[var(--line)] bg-[var(--well)] px-2.5 py-1.5 font-mono-num text-xs text-[var(--ink)]"
                      />
                    </label>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[2px] bg-[var(--well)] px-3 py-2 font-mono-num text-xs">
                    <span>
                      Lower BE: <strong className="text-[var(--negative)]">${fmtPrice(straddleCalc.lowerBreakeven)}</strong>
                    </span>
                    <span>
                      Upper BE: <strong className="text-[var(--positive)]">${fmtPrice(straddleCalc.upperBreakeven)}</strong>
                    </span>
                    <span className="text-[var(--accent)]">
                      Move Needed: ±{fmtPct(straddleCalc.moveRequiredPct, false)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Altman Z'' Credit Health Guardrail */}
              <div className="rounded-[3px] border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-5">
                <h3 className="font-display text-lg font-medium text-[var(--ink)]">
                  Altman Z&prime;&prime; Credit Solvency Guardrail
                </h3>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  Non-manufacturer book-equity model (JPMorgan Python Training, 1995 specification): Z&prime;&prime; = 6.56x₁ + 3.26x₂ + 6.72x₃ + 1.05x₄.
                </p>

                {snapshot.creditHealth.status === "available" ? (
                  <div className="mt-4 space-y-4">
                    <div className="flex items-baseline justify-between rounded-[3px] border border-[var(--line)] bg-[var(--well)] p-4">
                      <div>
                        <div className="font-mono-num text-[11px] uppercase tracking-[0.06em] text-[var(--muted)]">
                          Book-Equity Z&prime;&prime; Score
                        </div>
                        <div className="mt-1 font-mono-num text-3xl font-semibold text-[var(--ink)]">
                          {snapshot.creditHealth.score.toFixed(2)}
                        </div>
                      </div>
                      <div className="text-right">
                        <span
                          className="inline-block rounded-[2px] px-2.5 py-1 font-mono-num text-xs font-semibold uppercase"
                          style={{
                            backgroundColor:
                              snapshot.creditHealth.zone === "safe"
                                ? "var(--positive-soft)"
                                : snapshot.creditHealth.zone === "grey"
                                  ? "var(--accent-soft)"
                                  : "var(--negative-soft)",
                            color:
                              snapshot.creditHealth.zone === "safe"
                                ? "var(--positive)"
                                : snapshot.creditHealth.zone === "grey"
                                  ? "var(--accent)"
                                  : "var(--negative)",
                          }}
                        >
                          {snapshot.creditHealth.zone} · ~{snapshot.creditHealth.indicativeRating}
                        </span>
                        <div className="mt-1 font-mono-num text-[11px] text-[var(--muted)]">
                          Filed {snapshot.creditHealth.filedDate}
                        </div>
                      </div>
                    </div>

                    <dl className="grid grid-cols-2 gap-2 font-mono-num text-xs">
                      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--well)] p-2.5">
                        <dt className="text-[var(--muted)]">x₁ Working Cap / Assets</dt>
                        <dd className="mt-0.5 text-sm text-[var(--ink)]">{snapshot.creditHealth.ratios.x1.toFixed(3)}</dd>
                      </div>
                      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--well)] p-2.5">
                        <dt className="text-[var(--muted)]">x₂ Retained Earn / Assets</dt>
                        <dd className="mt-0.5 text-sm text-[var(--ink)]">{snapshot.creditHealth.ratios.x2.toFixed(3)}</dd>
                      </div>
                      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--well)] p-2.5">
                        <dt className="text-[var(--muted)]">x₃ EBIT / Assets</dt>
                        <dd className="mt-0.5 text-sm text-[var(--ink)]">{snapshot.creditHealth.ratios.x3.toFixed(3)}</dd>
                      </div>
                      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--well)] p-2.5">
                        <dt className="text-[var(--muted)]">x₄ Book Eq / Liabilities</dt>
                        <dd className="mt-0.5 text-sm text-[var(--ink)]">{snapshot.creditHealth.ratios.x4.toFixed(3)}</dd>
                      </div>
                    </dl>
                    <p className="text-[11px] text-[var(--muted)]">
                      Source: {snapshot.creditHealth.sourceLabel} (period end {snapshot.creditHealth.periodEnd}). Safe &gt; 2.6 · Grey 1.1 to 2.6 · Distress &lt; 1.1.
                    </p>
                  </div>
                ) : (
                  <div className="mt-4 rounded-[3px] border border-[var(--line)] bg-[var(--well)] p-4">
                    <div className="font-mono-num text-xs font-semibold uppercase tracking-[0.06em] text-[var(--accent)]">
                      {snapshot.creditHealth.status === "not_applicable"
                        ? "Not Applicable to Asset Class"
                        : "Filing Inputs Unavailable"}
                    </div>
                    <p className="mt-2 text-sm text-[var(--ink)]">
                      {snapshot.creditHealth.reason}
                    </p>
                    {"educationalNote" in snapshot.creditHealth && (
                      <p className="mt-2 text-xs leading-relaxed text-[var(--muted)]">
                        {snapshot.creditHealth.educationalNote}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </main>

      <footer className="mt-12 border-t border-[var(--line)] bg-[var(--well)]">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-5 text-xs text-[var(--muted)] sm:px-6">
          <div className="flex items-center gap-3">
            <span className="font-display text-sm text-[var(--ink)]">Tape &amp; Chalk</span>
            <span>Educational quantitative analysis &amp; Socratic research bench. Not financial advice.</span>
          </div>
          <div className="flex items-center gap-4 font-mono-num text-[11px]">
            <Link href="/learn" prefetch={false} className="hover:text-[var(--ink)]">Socratic Studio</Link>
            <Link href="/research" prefetch={false} className="hover:text-[var(--ink)]">Walk-Forward Lab</Link>
            <Link href="/method" prefetch={false} className="hover:text-[var(--ink)]">4-Repo Audit</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
