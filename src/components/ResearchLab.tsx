"use client";

import Link from "next/link";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { TopNav } from "@/components/TopNav";
import { STRATEGY_CATALOG, type BacktestResult, type StrategyId } from "@/quant/backtest";
import { formatPrice } from "@/quant/format";
import type { Bar, DataSourceInfo, Instrument } from "@/quant/types";

interface ResearchLabProps {
  initialData: {
    instrument: Instrument;
    source: DataSourceInfo;
    bars: Bar[];
    backtest: BacktestResult;
  };
}

function fmtPct(v: number | null, signed = true): string {
  if (v === null || !Number.isFinite(v)) return "N/A";
  const p = v * 100;
  return `${signed && p > 0 ? "+" : ""}${p.toFixed(2)}%`;
}

function fmtDate(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

export function ResearchLab({ initialData }: ResearchLabProps) {
  const [data, setData] = useState(initialData);
  const [symbol, setSymbol] = useState(initialData.instrument.symbol);
  const [strategyId, setStrategyId] = useState<Exclude<StrategyId, "custom">>("linearity-breakout");
  const [feeBps, setFeeBps] = useState(10);
  const [slippageBps, setSlippageBps] = useState(5);
  const [accMode, setAccMode] = useState<"product" | "sum">("product");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [chartW, setChartW] = useState(800);

  const runFetch = useCallback(
    (sym: string, strat: Exclude<StrategyId, "custom">, fee: number, slip: number, debounceMs = 0) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      const execute = async () => {
        abortRef.current?.abort();
        const ctrl = new AbortController();
        abortRef.current = ctrl;
        setLoading(true);
        setErrorMsg(null);
        try {
          const qs = new URLSearchParams({
            symbol: sym,
            strategy: strat,
            feeBps: String(fee),
            slippageBps: String(slip),
          });
          const res = await fetch(`/api/backtest?${qs.toString()}`, { signal: ctrl.signal });
          if (!res.ok) throw new Error(`Backtest request failed (HTTP ${res.status})`);
          const json = await res.json();
          if (ctrl.signal.aborted) return;
          setData(json);
          setSymbol(json.instrument.symbol);
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") return;
          setErrorMsg(err instanceof Error ? err.message : "Failed to update backtest.");
        } finally {
          if (!ctrl.signal.aborted) setLoading(false);
        }
      };
      if (debounceMs > 0) {
        debounceRef.current = setTimeout(execute, debounceMs);
      } else {
        execute();
      }
    },
    [],
  );

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = Math.floor(entries[0]?.contentRect.width ?? 800);
      if (w > 120) setChartW(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const H = 310;
    const W = chartW;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const padL = 14;
    const padR = 64;
    const padT = 18;
    const eqH = 195;
    const ddTop = eqH + 22;
    const ddH = H - ddTop - 22;

    ctx.fillStyle = "#080a0e";
    ctx.fillRect(0, 0, W, H);

    const stratCurve =
      accMode === "product" ? data.backtest.equityCurveCompound : data.backtest.equityCurveArithmetic;
    const bhCurve = data.backtest.buyAndHoldCurve;
    const ddCurve = data.backtest.underwaterCurve;
    const n = stratCurve.length;
    if (n < 2) return;

    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      if (stratCurve[i] < minY) minY = stratCurve[i];
      if (stratCurve[i] > maxY) maxY = stratCurve[i];
      if (bhCurve[i] < minY) minY = bhCurve[i];
      if (bhCurve[i] > maxY) maxY = bhCurve[i];
    }
    const span = Math.max(0.05, maxY - minY);
    minY -= span * 0.08;
    maxY += span * 0.08;

    const xOf = (i: number) => padL + (i / (n - 1)) * (W - padL - padR);
    const yOf = (v: number) => padT + ((maxY - v) / (maxY - minY)) * (eqH - padT);

    // Baseline 1.0 line
    ctx.strokeStyle = "rgba(241, 237, 228, 0.12)";
    ctx.setLineDash([4, 4]);
    const y1 = Math.round(yOf(1)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(padL, y1);
    ctx.lineTo(W - padR, y1);
    ctx.stroke();
    ctx.setLineDash([]);

    // Right axis ticks
    ctx.fillStyle = "#98a4b3";
    ctx.font = "10px 'JetBrains Mono', monospace";
    for (const v of [maxY, 1.0, minY]) {
      ctx.fillText(`${((v - 1) * 100).toFixed(0)}%`, W - padR + 8, yOf(v) + 3);
    }

    // Buy & Hold line
    ctx.strokeStyle = "rgba(152, 164, 179, 0.55)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      if (i === 0) ctx.moveTo(xOf(i), yOf(bhCurve[i]));
      else ctx.lineTo(xOf(i), yOf(bhCurve[i]));
    }
    ctx.stroke();

    // Strategy Equity Curve
    ctx.strokeStyle = "#e59a3c";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      if (i === 0) ctx.moveTo(xOf(i), yOf(stratCurve[i]));
      else ctx.lineTo(xOf(i), yOf(stratCurve[i]));
    }
    ctx.stroke();

    // Legend
    ctx.fillStyle = "#e59a3c";
    ctx.fillText(
      accMode === "product" ? "STRATEGY (COMPOUNDED NET)" : "STRATEGY (QLIB SUM MODE)",
      padL + 4,
      13,
    );
    ctx.fillStyle = "#98a4b3";
    ctx.fillText("BUY & HOLD", padL + 205, 13);

    // Drawdown underwater pane
    ctx.strokeStyle = "rgba(241, 237, 228, 0.14)";
    ctx.beginPath();
    ctx.moveTo(padL, ddTop);
    ctx.lineTo(W - padR, ddTop);
    ctx.stroke();

    const minDd = Math.min(-0.05, data.backtest.maxDrawdown * 1.15);
    const yD = (v: number) => ddTop + (v / minDd) * ddH;
    ctx.beginPath();
    ctx.moveTo(xOf(0), ddTop);
    for (let i = 0; i < n; i++) ctx.lineTo(xOf(i), yD(ddCurve[i]));
    ctx.lineTo(xOf(n - 1), ddTop);
    ctx.closePath();
    ctx.fillStyle = "rgba(228, 93, 82, 0.2)";
    ctx.fill();
    ctx.strokeStyle = "#e45d52";
    ctx.lineWidth = 1.3;
    ctx.stroke();

    ctx.fillStyle = "#98a4b3";
    ctx.fillText("UNDERWATER DRAWDOWN", padL + 4, ddTop + 12);
    ctx.fillText(`${(minDd * 100).toFixed(0)}%`, W - padR + 8, ddTop + ddH);
  }, [data, chartW, accMode]);

  const bt = data.backtest;

  return (
    <div className="min-h-screen flex flex-col">
      <TopNav
        symbol={symbol}
        source={data.source}
        onSelectSymbol={(s) => runFetch(s, strategyId, feeBps, slippageBps)}
      />

      <main id="main-content" className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">
        <section
          data-reveal="up"
          data-intro=""
          className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--line)] pb-5"
        >
          <div>
            <h1 className="font-display text-3xl font-medium tracking-[-0.03em] text-[var(--ink)] sm:text-4xl">
              Walk-Forward Research Lab
            </h1>
            <p className="mt-1 max-w-[70ch] text-sm text-[var(--muted)]">
              Preregistered causal rule testing on {data.instrument.name} ({data.instrument.symbol}). Decisions evaluate strictly at close[t] and fill at open[t+1] with transaction costs and fold stability disclosure.
            </p>
          </div>
          <Link href={`/?symbol=${encodeURIComponent(symbol)}`} className="btn-instrument text-xs">
            <span>Return to Operate Chart</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </section>

        {/* Strategy & Friction Controls */}
        <section aria-label="Backtest configuration" className="mb-6 rounded-[3px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-5">
              <label htmlFor="strategy-select" className="block font-mono-num text-[11px] uppercase tracking-[0.06em] text-[var(--muted)]">
                Preregistered Rule
              </label>
              <select
                id="strategy-select"
                value={strategyId}
                onChange={(e) => {
                  const next = e.target.value as Exclude<StrategyId, "custom">;
                  setStrategyId(next);
                  runFetch(symbol, next, feeBps, slippageBps);
                }}
                className="mt-1.5 h-10 w-full rounded-[3px] border border-[var(--line)] bg-[var(--well)] px-3 text-sm text-[var(--ink)]"
              >
                {(Object.keys(STRATEGY_CATALOG) as Array<Exclude<StrategyId, "custom">>).map((id) => (
                  <option key={id} value={id} className="bg-[var(--surface)]">
                    {STRATEGY_CATALOG[id].name}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-[var(--muted)]">{bt.ruleDescription}</p>
            </div>

            <div className="grid grid-cols-2 gap-3 lg:col-span-4">
              <label className="text-xs text-[var(--muted)]">
                Fee (bps / leg): <strong className="font-mono-num text-[var(--ink)]">{feeBps}</strong>
                <input
                  type="range"
                  min={0}
                  max={50}
                  step={1}
                  value={feeBps}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setFeeBps(v);
                    runFetch(symbol, strategyId, v, slippageBps, 180);
                  }}
                  className="mt-2 block w-full accent-[var(--accent)]"
                />
              </label>
              <label className="text-xs text-[var(--muted)]">
                Slippage (bps / leg): <strong className="font-mono-num text-[var(--ink)]">{slippageBps}</strong>
                <input
                  type="range"
                  min={0}
                  max={50}
                  step={1}
                  value={slippageBps}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setSlippageBps(v);
                    runFetch(symbol, strategyId, feeBps, v, 180);
                  }}
                  className="mt-2 block w-full accent-[var(--accent)]"
                />
              </label>
            </div>

            <div className="flex flex-col gap-1.5 lg:col-span-3">
              <span className="font-mono-num text-[11px] uppercase tracking-[0.06em] text-[var(--muted)]">
                Return Accumulation
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setAccMode("product")}
                  data-active={accMode === "product" ? "true" : "false"}
                  className="btn-instrument flex-1 text-xs"
                >
                  Product
                </button>
                <button
                  type="button"
                  onClick={() => setAccMode("sum")}
                  data-active={accMode === "sum" ? "true" : "false"}
                  className="btn-instrument flex-1 text-xs"
                >
                  Qlib Sum
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Evidence Note & Sample Size Disclosure */}
        {errorMsg && (
          <div role="alert" className="mb-4 rounded-[3px] border border-[var(--negative)] bg-[var(--negative-soft)] px-4 py-2.5 text-xs text-[var(--ink)]">
            {errorMsg}
          </div>
        )}
        <div className="mb-5 flex items-start gap-2.5 rounded-[3px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-xs text-[var(--muted)]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <div>
            <strong className="text-[var(--ink)]">{bt.icLabel}:</strong>{" "}
            IC = <span className="font-mono-num text-[var(--ink)]">{bt.timeSeriesIc !== null ? bt.timeSeriesIc.toFixed(3) : "N/A"}</span> ·
            Rank IC = <span className="font-mono-num text-[var(--ink)]">{bt.timeSeriesRankIc !== null ? bt.timeSeriesRankIc.toFixed(3) : "N/A"}</span>.{" "}
            {bt.evidenceNote}
          </div>
        </div>

        {/* Main Charts & KPI Table */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className={`lg:col-span-8 ${loading ? "opacity-60" : ""}`}>
            <div ref={wrapRef} className="overflow-hidden rounded-[3px] border border-[var(--line)] bg-[var(--well)]">
              <canvas
                ref={canvasRef}
                style={{ width: chartW, height: 310 }}
                role="img"
                aria-label="Strategy equity curve compared with buy and hold plus underwater drawdown"
                className="block"
              />
            </div>

            {/* Walk-Forward Fold Stability */}
            <div className="mt-5 overflow-x-auto rounded-[3px] border border-[var(--line)] bg-[var(--surface)]">
              <div className="border-b border-[var(--line)] px-4 py-3">
                <h2 className="font-display text-lg font-medium text-[var(--ink)]">
                  Walk-Forward Fold Stability
                </h2>
              </div>
              <table className="w-full min-w-[520px] border-collapse text-left font-mono-num text-xs">
                <thead>
                  <tr className="border-b border-[var(--line)] bg-[var(--well)] text-[11px] text-[var(--muted)]">
                    <th className="px-4 py-2.5">Fold</th>
                    <th className="px-4 py-2.5">Window</th>
                    <th className="px-4 py-2.5 text-right">Strategy Net</th>
                    <th className="px-4 py-2.5 text-right">Buy &amp; Hold</th>
                    <th className="px-4 py-2.5 text-right">Max DD</th>
                    <th className="px-4 py-2.5 text-right">Trades / Exp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {bt.folds.map((f) => (
                    <tr key={f.foldIndex}>
                      <td className="px-4 py-2.5 font-semibold text-[var(--ink)]">Fold {f.foldIndex}</td>
                      <td className="px-4 py-2.5 text-[var(--muted)]">
                        {fmtDate(f.startTimestamp)} to {fmtDate(f.endTimestamp)}
                      </td>
                      <td
                        className="px-4 py-2.5 text-right"
                        style={{ color: f.strategyReturnCompound >= 0 ? "var(--positive)" : "var(--negative)" }}
                      >
                        {fmtPct(f.strategyReturnCompound)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[var(--muted)]">
                        {fmtPct(f.buyAndHoldReturn)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[var(--negative)]">
                        {fmtPct(f.maxDrawdown)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[var(--ink)]">
                        {f.tradeCount} · {f.exposurePct.toFixed(0)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right Summary & Trade Ledger */}
          <aside className="flex flex-col gap-5 lg:col-span-4">
            <div className="rounded-[3px] border border-[var(--line)] bg-[var(--surface)] p-5">
              <h2 className="font-display text-lg font-medium text-[var(--ink)]">
                Diagnostic Ledger
              </h2>
              <dl className="mt-3 divide-y divide-[var(--line)] text-sm">
                {[
                  ["Strategy Net (Product)", fmtPct(bt.totalReturnCompound)],
                  ["Strategy Net (Qlib Sum)", fmtPct(bt.totalReturnArithmetic)],
                  ["Buy & Hold Baseline", fmtPct(bt.buyAndHoldReturn)],
                  ["Strategy Max Drawdown", fmtPct(bt.maxDrawdown)],
                  ["Strategy Sharpe", bt.sharpeRatio !== null ? bt.sharpeRatio.toFixed(2) : "N/A"],
                  ["Time Exposed", `${bt.exposurePct.toFixed(1)}%`],
                  ["Closed Trades / Win Rate", `${bt.tradeCount} · ${bt.winRate !== null ? fmtPct(bt.winRate, false) : "N/A"}`],
                ].map(([label, val]) => (
                  <div key={label} className="flex items-baseline justify-between py-2.5">
                    <dt className="text-xs text-[var(--muted)]">{label}</dt>
                    <dd className="font-mono-num text-sm font-semibold text-[var(--ink)]">{val}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="rounded-[3px] border border-[var(--line)] bg-[var(--surface)] p-5">
              <h2 className="font-display text-lg font-medium text-[var(--ink)]">
                Executed Next-Open Trades
              </h2>
              {bt.trades.length === 0 ? (
                <p className="mt-2 text-xs text-[var(--muted)]">
                  No closed round-trip trades triggered under this rule during the sample window.
                </p>
              ) : (
                <div className="mt-3 max-h-[280px] space-y-2 overflow-y-auto pr-1 font-mono-num text-xs">
                  {bt.trades.map((tr, i) => (
                    <div
                      key={`${tr.entryBarIndex}-${i}`}
                      className="rounded-[2px] border border-[var(--line)] bg-[var(--well)] p-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--muted)]">
                          {fmtDate(tr.entryTimestamp)} → {fmtDate(tr.exitTimestamp)}
                        </span>
                        <span
                          className="font-semibold"
                          style={{ color: tr.netReturn >= 0 ? "var(--positive)" : "var(--negative)" }}
                        >
                          {fmtPct(tr.netReturn)}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--muted)]">
                        Fill ${formatPrice(tr.entryPrice)} → ${formatPrice(tr.exitPrice)} ({tr.barsHeld} bars)
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
