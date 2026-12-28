"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatPrice as fmtPrice } from "@/quant/format";
import type { AnalysisSnapshot, EvidenceClaim } from "@/quant/types";

export interface ChartCanvasProps {
  snapshot: AnalysisSnapshot;
  activeClaim?: EvidenceClaim | null;
  highlightRange?: {
    startIndex: number;
    endIndex: number;
    priceLevel?: number;
    overlayFocus?: "regression" | "bollinger" | "rsi" | "volume" | "drawdown" | "cone";
  } | null;
  maskIndicators?: boolean;
  replayHideCount?: number; // hides last N bars behind a chalk curtain for prediction mode
  showCone?: boolean;
  showBollinger?: boolean;
  showRegression?: boolean;
  subPane?: "rsi" | "macd" | "volume" | "drawdown";
}

function fmtDate(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

export function ChartCanvas({
  snapshot,
  activeClaim,
  highlightRange,
  maskIndicators = false,
  replayHideCount = 0,
  showCone = true,
  showBollinger = true,
  showRegression = true,
  subPane = "rsi",
}: ChartCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 760, height: 470 });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(95);

  const effectiveHighlight = activeClaim?.highlightRange ?? highlightRange ?? null;
  const activeSubPane = effectiveHighlight?.overlayFocus === "volume"
    ? "volume"
    : effectiveHighlight?.overlayFocus === "drawdown"
      ? "drawdown"
      : effectiveHighlight?.overlayFocus === "rsi"
        ? "rsi"
        : subPane;

  const totalBars = snapshot.bars.length;
  const revealedBars = Math.max(25, totalBars - replayHideCount);
  const windowStart = Math.max(0, totalBars - Math.min(visibleCount, totalBars));

  const inspectedIdx = useMemo(() => {
    if (hoverIdx !== null && hoverIdx >= windowStart && hoverIdx < revealedBars) return hoverIdx;
    return revealedBars - 1;
  }, [hoverIdx, windowStart, revealedBars]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width < 100) return;
      const w = Math.floor(rect.width);
      const h = w < 520 ? 390 : 470;
      setSize({ width: w, height: h });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const W = size.width;
    const H = size.height;
    const padL = 14;
    const padR = 72;
    const padT = 18;
    const mainH = Math.floor(H * 0.68);
    const subTop = mainH + 14;
    const subH = H - subTop - 26;

    const coneHorizons = snapshot.volatilityCone.horizons;
    const coneExtraCols = showCone && replayHideCount === 0 && coneHorizons.length > 0 ? 14 : 0;
    const shownBars = totalBars - windowStart;
    const totalCols = shownBars + coneExtraCols;
    const plotW = W - padL - padR;
    const colW = plotW / Math.max(1, totalCols);

    const xOf = (barIdx: number) => padL + (barIdx - windowStart + 0.5) * colW;

    // Background well
    ctx.fillStyle = "#030509";
    ctx.fillRect(0, 0, W, H);

    // Compute Y bounds for main price pane
    let minP = Infinity;
    let maxP = -Infinity;
    for (let i = windowStart; i < revealedBars; i++) {
      const b = snapshot.bars[i];
      if (b.low < minP) minP = b.low;
      if (b.high > maxP) maxP = b.high;
      if (showBollinger && !maskIndicators) {
        const u = snapshot.indicators.bollinger20.upper[i];
        const l = snapshot.indicators.bollinger20.lower[i];
        if (u !== null && u > maxP) maxP = u;
        if (l !== null && l < minP) minP = l;
      }
    }
    if (showCone && replayHideCount === 0 && !maskIndicators) {
      const h14 = coneHorizons.find((h) => h.days === 14) ?? coneHorizons[0];
      if (h14) {
        if (h14.quantiles.p95 > maxP) maxP = h14.quantiles.p95;
        if (h14.quantiles.p05 < minP) minP = h14.quantiles.p05;
      }
    }
    if (effectiveHighlight?.priceLevel) {
      if (effectiveHighlight.priceLevel > maxP) maxP = effectiveHighlight.priceLevel;
      if (effectiveHighlight.priceLevel < minP) minP = effectiveHighlight.priceLevel;
    }
    if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP) {
      minP = 0;
      maxP = 100;
    }
    const pMargin = (maxP - minP) * 0.08;
    minP -= pMargin;
    maxP += pMargin;

    const yOf = (price: number) => padT + ((maxP - price) / (maxP - minP)) * (mainH - padT);

    // Subtle horizontal price grid
    ctx.strokeStyle = "rgba(241, 237, 228, 0.06)";
    ctx.lineWidth = 1;
    ctx.font = "11px 'JetBrains Mono', monospace";
    ctx.fillStyle = "#98a4b3";
    ctx.textAlign = "left";
    const gridRows = 5;
    for (let r = 0; r <= gridRows; r++) {
      const price = maxP - (r / gridRows) * (maxP - minP);
      const y = Math.round(yOf(price)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();
      ctx.fillText(fmtPrice(price), W - padR + 8, y + 3);
    }

    // SIGNATURE INTERACTION: Claim-to-Evidence Highlight Bracket on exact bars!
    if (effectiveHighlight) {
      const s = Math.max(windowStart, effectiveHighlight.startIndex);
      const e = Math.min(revealedBars - 1, effectiveHighlight.endIndex);
      if (e >= s) {
        const x1 = xOf(s) - colW * 0.5;
        const x2 = xOf(e) + colW * 0.5;
        ctx.fillStyle = "rgba(56, 189, 248, 0.12)";
        ctx.fillRect(x1, padT, Math.max(4, x2 - x1), mainH - padT);
        ctx.strokeStyle = "rgba(56, 189, 248, 0.62)";
        ctx.lineWidth = 1;
        ctx.strokeRect(x1 + 0.5, padT + 0.5, Math.max(4, x2 - x1) - 1, mainH - padT - 1);

        // Top bracket caption (clamped cleanly inside right plot boundary)
        ctx.fillStyle = "#38bdf8";
        ctx.font = "600 10px 'JetBrains Mono', monospace";
        const label = activeClaim
          ? `EVIDENCE · ${activeClaim.metricLabel.toUpperCase()}`
          : "CHART FOCUS";
        const labelW = ctx.measureText(label).width;
        const labelX = Math.max(padL + 6, Math.min(x1 + 6, W - padR - labelW - 6));
        ctx.fillText(label, labelX, padT + 12);
      }
    }

    // Bollinger Bands translucent channel
    if (showBollinger && !maskIndicators) {
      const bb = snapshot.indicators.bollinger20;
      ctx.beginPath();
      let started = false;
      for (let i = windowStart; i < revealedBars; i++) {
        const u = bb.upper[i];
        if (u === null) continue;
        if (!started) {
          ctx.moveTo(xOf(i), yOf(u));
          started = true;
        } else {
          ctx.lineTo(xOf(i), yOf(u));
        }
      }
      for (let i = revealedBars - 1; i >= windowStart; i--) {
        const l = bb.lower[i];
        if (l === null) continue;
        ctx.lineTo(xOf(i), yOf(l));
      }
      ctx.closePath();
      ctx.fillStyle =
        effectiveHighlight?.overlayFocus === "bollinger"
          ? "rgba(56, 189, 248, 0.16)"
          : "rgba(148, 163, 184, 0.08)";
      ctx.fill();

      // Upper & Lower hairlines
      ctx.strokeStyle =
        effectiveHighlight?.overlayFocus === "bollinger"
          ? "rgba(56, 189, 248, 0.78)"
          : "rgba(148, 163, 184, 0.34)";
      ctx.lineWidth = 1;
      for (const arr of [bb.upper, bb.lower]) {
        ctx.beginPath();
        let st = false;
        for (let i = windowStart; i < revealedBars; i++) {
          const val = arr[i];
          if (val === null) continue;
          if (!st) {
            ctx.moveTo(xOf(i), yOf(val));
            st = true;
          } else {
            ctx.lineTo(xOf(i), yOf(val));
          }
        }
        ctx.stroke();
      }
    }

    // SMA 20 & SMA 50
    if (!maskIndicators) {
      const drawLine = (arr: Array<number | null>, color: string, width = 1.25) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        let st = false;
        for (let i = windowStart; i < revealedBars; i++) {
          const v = arr[i];
          if (v === null) continue;
          if (!st) {
            ctx.moveTo(xOf(i), yOf(v));
            st = true;
          } else {
            ctx.lineTo(xOf(i), yOf(v));
          }
        }
        ctx.stroke();
      };
      drawLine(snapshot.indicators.sma20, "rgba(52, 211, 153, 0.78)", 1.35);
      drawLine(snapshot.indicators.sma50, "rgba(148, 163, 184, 0.52)", 1.15);
    }

    // 20-bar OLS Regression Line (Qlib BETA/RSQR/RESI visual proof!)
    if (showRegression && !maskIndicators && revealedBars >= 20) {
      const idx = revealedBars - 1;
      const slope = snapshot.factors.ols20.rawSlope[idx];
      const intercept = snapshot.factors.ols20.intercept[idx];
      if (slope !== null && intercept !== null) {
        const startI = Math.max(windowStart, idx - 19);
        const yStart = intercept + slope * (startI - (idx - 19));
        const yEnd = intercept + slope * 19;
        ctx.save();
        ctx.strokeStyle =
          effectiveHighlight?.overlayFocus === "regression" ? "#38bdf8" : "rgba(56, 189, 248, 0.78)";
        ctx.lineWidth = effectiveHighlight?.overlayFocus === "regression" ? 2.4 : 1.6;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(xOf(startI), yOf(yStart));
        ctx.lineTo(xOf(idx), yOf(yEnd));
        ctx.stroke();
        ctx.restore();
      }
    }

    // JPMorgan Realized-Volatility GBM Cone (P05-P95 fan + sample Monte Carlo traces)
    if (showCone && replayHideCount === 0 && !maskIndicators && coneHorizons.length > 0) {
      const lastIdx = revealedBars - 1;
      const x0 = xOf(lastIdx);
      const y0 = yOf(snapshot.bars[lastIdx].close);
      const h14 = coneHorizons.find((h) => h.days === 14) ?? coneHorizons[0];
      const xEnd = xOf(lastIdx + Math.min(13, coneExtraCols - 1));

      // Shaded P05-P95 fan
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(xEnd, yOf(h14.quantiles.p95));
      ctx.lineTo(xEnd, yOf(h14.quantiles.p05));
      ctx.closePath();
      ctx.fillStyle =
        effectiveHighlight?.overlayFocus === "cone"
          ? "rgba(52, 211, 153, 0.24)"
          : "rgba(52, 211, 153, 0.1)";
      ctx.fill();

      // Inner P25-P75 band
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(xEnd, yOf(h14.quantiles.p75));
      ctx.lineTo(xEnd, yOf(h14.quantiles.p25));
      ctx.closePath();
      ctx.fillStyle = "rgba(56, 189, 248, 0.13)";
      ctx.fill();

      // Seeded Monte Carlo subtle trace lines
      ctx.strokeStyle = "rgba(241, 237, 228, 0.14)";
      ctx.lineWidth = 0.8;
      for (const path of h14.monteCarloSummary.samplePaths.slice(0, 8)) {
        ctx.beginPath();
        for (let step = 0; step < path.length; step++) {
          const px = x0 + (step / Math.max(1, path.length - 1)) * (xEnd - x0);
          const py = yOf(path[step]);
          if (step === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }

      // P95 / P05 outline labels
      ctx.strokeStyle = "rgba(52, 211, 153, 0.65)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(xEnd, yOf(h14.quantiles.p95));
      ctx.moveTo(x0, y0);
      ctx.lineTo(xEnd, yOf(h14.quantiles.p05));
      ctx.stroke();
    }

    // Candlesticks (drawn strictly up to revealedBars)
    const bodyW = Math.max(2, Math.min(11, colW * 0.62));
    for (let i = windowStart; i < revealedBars; i++) {
      const b = snapshot.bars[i];
      const cx = xOf(i);
      const isUp = b.close >= b.open;
      const color = isUp ? "#34d399" : "#fb7185";

      // Wick
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(cx, yOf(b.high));
      ctx.lineTo(cx, yOf(b.low));
      ctx.stroke();

      // Body
      const top = yOf(Math.max(b.open, b.close));
      const bot = yOf(Math.min(b.open, b.close));
      const bh = Math.max(1.5, bot - top);
      ctx.fillStyle = color;
      ctx.fillRect(cx - bodyW / 2, top, bodyW, bh);
    }

    // Invalidation Price Level line if activeClaim specifies one
    if (effectiveHighlight?.priceLevel && !maskIndicators) {
      const ly = Math.round(yOf(effectiveHighlight.priceLevel)) + 0.5;
      ctx.save();
      ctx.strokeStyle = "#fb7185";
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(padL, ly);
      ctx.lineTo(W - padR, ly);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = "#fb7185";
      ctx.fillRect(W - padR + 2, ly - 9, padR - 4, 18);
      ctx.fillStyle = "#030509";
      ctx.font = "600 10px 'JetBrains Mono', monospace";
      ctx.fillText(fmtPrice(effectiveHighlight.priceLevel), W - padR + 6, ly + 3);
    }

    // Socratic Replay Curtain (hides last N future candles behind chalk hatch!)
    if (replayHideCount > 0 && revealedBars < totalBars) {
      const curtainX = xOf(revealedBars) - colW * 0.5;
      const curtainW = W - padR - curtainX;
      ctx.fillStyle = "rgba(12, 17, 27, 0.92)";
      ctx.fillRect(curtainX, padT, curtainW, H - padT - 26);
      ctx.strokeStyle = "rgba(56, 189, 248, 0.65)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(curtainX, padT);
      ctx.lineTo(curtainX, H - 26);
      ctx.stroke();
      ctx.fillStyle = "#38bdf8";
      ctx.font = "600 11px 'JetBrains Mono', monospace";
      ctx.fillText("FUTURE MASKED", curtainX + 10, padT + 26);
      ctx.fillStyle = "#94a3b8";
      ctx.font = "11px 'Plus Jakarta Sans', sans-serif";
      ctx.fillText(`${replayHideCount} bars hidden`, curtainX + 10, padT + 44);
    }

    // Divider between main pane and sub-pane
    ctx.strokeStyle = "rgba(241, 237, 228, 0.14)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, mainH + 4.5);
    ctx.lineTo(W - padR, mainH + 4.5);
    ctx.stroke();

    // Sub-pane rendering (RSI / MACD / Volume / Drawdown)
    if (maskIndicators && activeSubPane !== "volume") {
      ctx.fillStyle = "rgba(241, 237, 228, 0.03)";
      ctx.fillRect(padL, subTop, plotW, subH);
      ctx.fillStyle = "#98a4b3";
      ctx.font = "11px 'JetBrains Mono', monospace";
      ctx.fillText("CHALK MASK ACTIVE · Reason from price action before unmasking indicator values", padL + 10, subTop + subH / 2 + 4);
    } else if (activeSubPane === "rsi") {
      const yRsi = (val: number) => subTop + ((100 - val) / 100) * subH;
      // 70 / 30 reference lines
      ctx.strokeStyle = "rgba(241, 237, 228, 0.1)";
      ctx.setLineDash([3, 3]);
      for (const lvl of [70, 50, 30]) {
        const y = Math.round(yRsi(lvl)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(W - padR, y);
        ctx.stroke();
        ctx.fillStyle = "#98a4b3";
        ctx.font = "10px 'JetBrains Mono', monospace";
        ctx.fillText(String(lvl), W - padR + 8, y + 3);
      }
      ctx.setLineDash([]);
      ctx.strokeStyle = "#fbbf24";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      let st = false;
      for (let i = windowStart; i < revealedBars; i++) {
        const v = snapshot.indicators.rsi14.values[i];
        if (v === null) continue;
        if (!st) {
          ctx.moveTo(xOf(i), yRsi(v));
          st = true;
        } else {
          ctx.lineTo(xOf(i), yRsi(v));
        }
      }
      ctx.stroke();
      ctx.fillStyle = "#98a4b3";
      ctx.font = "10px 'JetBrains Mono', monospace";
      ctx.fillText("WILDER RSI(14)", padL + 4, subTop + 11);
    } else if (activeSubPane === "macd") {
      // R2-FMT-01 fix: relative floor so sub-cent crypto MACD bars never flatten to 1px
      let maxAbs = 0;
      for (let i = windowStart; i < revealedBars; i++) {
        const l = snapshot.indicators.macd.line[i];
        const s = snapshot.indicators.macd.signal[i];
        const h = snapshot.indicators.macd.histogram[i];
        for (const v of [l, s, h]) if (v !== null && Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
      }
      if (maxAbs <= 1e-18) maxAbs = 1e-12;
      const yM = (v: number) => subTop + subH / 2 - (v / (maxAbs * 1.15)) * (subH / 2);
      ctx.strokeStyle = "rgba(241, 237, 228, 0.14)";
      ctx.beginPath();
      ctx.moveTo(padL, yM(0));
      ctx.lineTo(W - padR, yM(0));
      ctx.stroke();

      for (let i = windowStart; i < revealedBars; i++) {
        const h = snapshot.indicators.macd.histogram[i];
        if (h === null) continue;
        const y0 = yM(0);
        const yh = yM(h);
        ctx.fillStyle = h >= 0 ? "rgba(52, 211, 153, 0.6)" : "rgba(251, 113, 133, 0.6)";
        ctx.fillRect(xOf(i) - bodyW / 2, Math.min(y0, yh), bodyW, Math.max(1, Math.abs(yh - y0)));
      }
      ctx.fillStyle = "#98a4b3";
      ctx.font = "10px 'JetBrains Mono', monospace";
      ctx.fillText("MACD(12,26,9) HISTOGRAM", padL + 4, subTop + 11);
    } else if (activeSubPane === "volume") {
      let maxV = 1;
      for (let i = windowStart; i < revealedBars; i++) {
        if (snapshot.bars[i].volume > maxV) maxV = snapshot.bars[i].volume;
      }
      for (let i = windowStart; i < revealedBars; i++) {
        const b = snapshot.bars[i];
        const vh = (b.volume / maxV) * (subH - 14);
        ctx.fillStyle = b.close >= b.open ? "rgba(52, 211, 153, 0.48)" : "rgba(251, 113, 133, 0.48)";
        ctx.fillRect(xOf(i) - bodyW / 2, subTop + subH - vh, bodyW, vh);
      }
      ctx.fillStyle = "#98a4b3";
      ctx.font = "10px 'JetBrains Mono', monospace";
      ctx.fillText("VOLUME", padL + 4, subTop + 11);
    } else if (activeSubPane === "drawdown") {
      const minDd = Math.min(-0.05, snapshot.risk.maxDrawdown * 1.1);
      const yD = (v: number) => subTop + (v / minDd) * (subH - 12) + 8;
      ctx.beginPath();
      ctx.moveTo(xOf(windowStart), subTop + 8);
      for (let i = windowStart; i < revealedBars; i++) {
        ctx.lineTo(xOf(i), yD(snapshot.risk.underwaterSeries[i]));
      }
      ctx.lineTo(xOf(revealedBars - 1), subTop + 8);
      ctx.closePath();
      ctx.fillStyle = "rgba(251, 113, 133, 0.22)";
      ctx.fill();
      ctx.strokeStyle = "#fb7185";
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.fillStyle = "#98a4b3";
      ctx.font = "10px 'JetBrains Mono', monospace";
      ctx.fillText("UNDERWATER DRAWDOWN", padL + 4, subTop + 11);
      ctx.fillText(`${(minDd * 100).toFixed(0)}%`, W - padR + 8, subTop + subH - 2);
    }

    // X-axis date ticks
    ctx.fillStyle = "#98a4b3";
    ctx.font = "10px 'JetBrains Mono', monospace";
    const tickCount = W < 520 ? 3 : 5;
    for (let t = 0; t < tickCount; t++) {
      const idx = Math.min(
        revealedBars - 1,
        windowStart + Math.floor((t / Math.max(1, tickCount - 1)) * (revealedBars - 1 - windowStart)),
      );
      if (idx >= 0 && snapshot.bars[idx]) {
        ctx.fillText(fmtDate(snapshot.bars[idx].timestamp), Math.max(padL, xOf(idx) - 28), H - 7);
      }
    }

    // Interactive Crosshair
    if (hoverIdx !== null && hoverIdx >= windowStart && hoverIdx < revealedBars) {
      const cx = Math.round(xOf(hoverIdx)) + 0.5;
      const cy = Math.round(yOf(snapshot.bars[hoverIdx].close)) + 0.5;
      ctx.save();
      ctx.strokeStyle = "rgba(241, 237, 228, 0.35)";
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, padT);
      ctx.lineTo(cx, H - 24);
      ctx.moveTo(padL, cy);
      ctx.lineTo(W - padR, cy);
      ctx.stroke();
      ctx.restore();
    }
  }, [
    snapshot,
    size,
    windowStart,
    revealedBars,
    totalBars,
    hoverIdx,
    activeClaim,
    effectiveHighlight,
    maskIndicators,
    replayHideCount,
    showCone,
    showBollinger,
    showRegression,
    activeSubPane,
  ]);

  const bar = snapshot.bars[inspectedIdx];
  const rsiVal = snapshot.indicators.rsi14.values[inspectedIdx];
  const rsqrVal = snapshot.factors.ols20.rsqr[inspectedIdx];

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const padL = 14;
    const padR = 72;
    const coneExtraCols = showCone && replayHideCount === 0 ? 14 : 0;
    const shownBars = totalBars - windowStart;
    const colW = (size.width - padL - padR) / Math.max(1, shownBars + coneExtraCols);
    const rel = Math.floor((x - padL) / colW);
    const idx = windowStart + rel;
    if (idx >= windowStart && idx < revealedBars) {
      setHoverIdx(idx);
    } else {
      setHoverIdx(null);
    }
  }

  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--well)] shadow-[0_16px_44px_rgba(0,0,0,0.45)]">
      {/* Crosshair OHLCV Telemetry Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--surface-solid)] px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-3 font-mono-num">
          <span className="text-[var(--muted)]">{bar ? fmtDate(bar.timestamp) : "--"}</span>
          {bar && (
            <>
              <span>O <strong className="font-medium text-[var(--ink)]">{fmtPrice(bar.open)}</strong></span>
              <span>H <strong className="font-medium text-[var(--ink)]">{fmtPrice(bar.high)}</strong></span>
              <span>L <strong className="font-medium text-[var(--ink)]">{fmtPrice(bar.low)}</strong></span>
              <span>
                C{" "}
                <strong
                  className="font-semibold"
                  style={{ color: bar.close >= bar.open ? "var(--positive)" : "var(--negative)" }}
                >
                  {fmtPrice(bar.close)}
                </strong>
              </span>
            </>
          )}
          {!maskIndicators && (
            <>
              <span className="hidden text-[var(--muted)] sm:inline">
                RSI(14) <strong className="text-[var(--accent)]">{rsiVal !== null ? rsiVal.toFixed(1) : "--"}</strong>
              </span>
              <span className="hidden text-[var(--muted)] md:inline">
                R²(20) <strong className="text-[var(--ink)]">{rsqrVal !== null ? rsqrVal.toFixed(2) : "--"}</strong>
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {[60, 110, 180].map((cnt) => (
            <button
              key={cnt}
              type="button"
              onClick={() => setVisibleCount(cnt)}
              data-active={visibleCount === cnt ? "true" : "false"}
              className="min-h-[30px] rounded-full border border-[var(--line)] px-2.5 py-1 font-mono-num text-[11px] text-[var(--muted)] transition-colors hover:border-[var(--accent-cyan)] hover:text-[var(--ink)] data-[active=true]:border-[var(--accent)] data-[active=true]:bg-[var(--accent-soft)] data-[active=true]:text-[var(--ink)]"
            >
              {cnt}B
            </button>
          ))}
        </div>
      </div>

      <div ref={containerRef} className="relative w-full">
        <canvas
          ref={canvasRef}
          style={{ width: size.width, height: size.height }}
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoverIdx(null)}
          role="img"
          aria-label={`Interactive technical analysis chart for ${snapshot.instrument.name} (${snapshot.instrument.symbol})`}
          className="block cursor-crosshair touch-pan-y"
        />
      </div>
    </div>
  );
}
