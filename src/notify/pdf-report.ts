import { decisionPage, decisionStyle } from "./decision";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { getSiteUrl } from "../lib/site-url";
import { extractNumericLevels, type CouncilReport } from "../quant/council";
import { formatNum, formatPct, formatPrice } from "../quant/format";
import { computeIntradaySeries } from "../quant/intraday";
import type { MarketScanSummary } from "../quant/scanner";
import type { AnalysisSnapshot } from "../quant/types";

export interface PdfRenderResult {
  ok: boolean;
  pdfPath?: string;
  pdfBytes?: number;
  chartPngPath?: string;
  chartPngBytes?: number;
  htmlPath?: string;
  error?: string;
}

function esc(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function trunc(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

function fmtTimeLabel(tsMs: number, isIntraday: boolean): string {
  const d = new Date(tsMs);
  if (isIntraday) {
    const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
    const dy = String(d.getUTCDate()).padStart(2, "0");
    const hh = String(d.getUTCHours()).padStart(2, "0");
    const mm = String(d.getUTCMinutes()).padStart(2, "0");
    return `${mo}/${dy} ${hh}:${mm}`;
  }
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dy = String(d.getUTCDate()).padStart(2, "0");
  return `${mo}/${dy}`;
}

function shortRR(raw: string): string {
  const m = raw.match(/(\d+(?:\.\d+)?\s*:\s*1)/);
  return m ? m[1]! : trunc(raw, 22);
}

function parseTradeLevels(report: CouncilReport): {
  entryLow: number | null;
  entryHigh: number | null;
  stop: number | null;
  tp1: number | null;
  tp2: number | null;
} {
  const pick = report.consensus.recommendedPair;
  const entryNums = extractNumericLevels(pick.entryZone).sort((a, b) => a - b);
  const stopNums = extractNumericLevels(pick.invalidationLevel);
  const tp1Nums = pick.takeProfit1 ? extractNumericLevels(pick.takeProfit1) : [];
  const tp2Nums = pick.takeProfit2 ? extractNumericLevels(pick.takeProfit2) : [];
  const targetNums = extractNumericLevels(pick.targetZone).sort((a, b) => a - b);

  const entryLow = entryNums[0] ?? null;
  const entryHigh = entryNums.length >= 2 ? entryNums[entryNums.length - 1]! : entryLow;
  const stop = stopNums[0] ?? null;

  let tp1: number | null = tp1Nums[0] ?? null;
  let tp2: number | null = tp2Nums[0] ?? null;
  if (tp1 === null && targetNums.length >= 1) {
    tp1 = pick.direction === "SHORT" ? targetNums[targetNums.length - 1]! : targetNums[0]!;
  }
  if (tp2 === null && targetNums.length >= 2) {
    tp2 = pick.direction === "SHORT" ? targetNums[0]! : targetNums[targetNums.length - 1]!;
  }
  // Enforce directional ordering invariant: for SHORT, TP1 (closer) >= TP2 (deeper); for LONG, TP1 <= TP2
  if (tp1 !== null && tp2 !== null) {
    if (pick.direction === "SHORT" && tp1 < tp2) {
      [tp1, tp2] = [tp2, tp1];
    } else if (pick.direction === "LONG" && tp1 > tp2) {
      [tp1, tp2] = [tp2, tp1];
    }
    if (Math.abs(tp1 - tp2) < 1e-9) tp2 = null;
  }

  return { entryLow, entryHigh, stop, tp1, tp2 };
}

function polylinePoints(
  values: Array<number | null>,
  xAt: (idx: number) => number,
  yAt: (val: number) => number,
): string[] {
  const segments: string[] = [];
  let current: string[] = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v !== null && Number.isFinite(v)) {
      current.push(`${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`);
    } else if (current.length >= 2) {
      segments.push(current.join(" "));
      current = [];
    } else {
      current = [];
    }
  }
  if (current.length >= 2) segments.push(current.join(" "));
  return segments;
}

/**
 * Chart 1: High-contrast institutional OHLC Candlestick + EMA 9/21 + SMA 50 + Session VWAP
 * + Bollinger Envelope + Entry Zone Band + Stop Loss + TP1/TP2 + Volume Histogram SVG.
 */
export function buildHeroCandlestickSvg(
  snapshot: AnalysisSnapshot,
  report: CouncilReport,
  options?: { width?: number; height?: number; maxBars?: number },
): string {
  const W = options?.width ?? 748;
  const H = options?.height ?? 322;
  const maxBars = options?.maxBars ?? 64;
  const total = snapshot.bars.length;
  const startIdx = Math.max(0, total - maxBars);
  const bars = snapshot.bars.slice(startIdx);
  const n = bars.length;

  if (n === 0) {
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H}" rx="10" fill="#0B1120"/><text x="${W / 2}" y="${H / 2}" fill="#94A3B8" font-size="12" text-anchor="middle">No closed bars available</text></svg>`;
  }

  const intraday = computeIntradaySeries(snapshot.bars, snapshot.interval);
  const ema9 = intraday.ema9.slice(startIdx);
  const ema21 = intraday.ema21.slice(startIdx);
  const vwap = intraday.vwap.slice(startIdx);
  const rvolLast = intraday.rvol20[total - 1] ?? null;
  const sma50 = snapshot.indicators.sma50.slice(startIdx);
  const bbUpper = snapshot.indicators.bollinger20.upper.slice(startIdx);
  const bbLower = snapshot.indicators.bollinger20.lower.slice(startIdx);
  const levels = parseTradeLevels(report);

  const padL = 14;
  const padR = 76;
  const padT = 32;
  const padB = 24;
  const volH = 44;
  const gapPriceVol = 10;
  const plotW = W - padL - padR;
  const priceH = H - padT - padB - volH - gapPriceVol;
  const volTop = padT + priceH + gapPriceVol;

  let candleMin = Infinity;
  let candleMax = -Infinity;
  let maxVol = 0;
  for (let i = 0; i < n; i++) {
    const b = bars[i]!;
    if (b.low < candleMin) candleMin = b.low;
    if (b.high > candleMax) candleMax = b.high;
    if (b.volume > maxVol) maxVol = b.volume;
    const bu = bbUpper[i];
    const bl = bbLower[i];
    if (bu !== null && Number.isFinite(bu) && bu > candleMax) candleMax = bu;
    if (bl !== null && Number.isFinite(bl) && bl < candleMin) candleMin = bl;
  }

  const rawSpan = Math.max(candleMax - candleMin, candleMin * 0.005, 1e-6);
  // Include trade levels in Y-range if within reasonable visual expansion (<= 1.6x candle span)
  let minP = candleMin;
  let maxP = candleMax;
  const candidateLevels = [levels.entryLow, levels.entryHigh, levels.stop, levels.tp1, levels.tp2].filter(
    (v): v is number => v !== null && Number.isFinite(v),
  );
  for (const lv of candidateLevels) {
    if (lv >= candleMin - rawSpan * 1.1 && lv <= candleMax + rawSpan * 1.1) {
      if (lv < minP) minP = lv;
      if (lv > maxP) maxP = lv;
    }
  }
  const spanP = Math.max(maxP - minP, minP * 0.004, 1e-6);
  minP -= spanP * 0.08;
  maxP += spanP * 0.08;

  const stepX = plotW / Math.max(n, 1);
  const candleW = Math.max(2.4, Math.min(9, stepX * 0.62));
  const xAt = (i: number) => padL + (i + 0.5) * stepX;
  const yAt = (price: number) => padT + ((maxP - price) / (maxP - minP)) * priceH;
  const clampedY = (price: number) => Math.max(padT + 4, Math.min(padT + priceH - 4, yAt(price)));

  const parts: string[] = [];
  parts.push(
    `<svg viewBox="0 0 ${W} ${H}" width="100%" xmlns="http://www.w3.org/2000/svg" style="display:block;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">`,
  );
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" rx="10" fill="#0B1120"/>`);
  parts.push(`<rect x="${padL}" y="${padT}" width="${plotW}" height="${priceH}" fill="#0F172A" rx="4"/>`);
  parts.push(`<rect x="${padL}" y="${volTop}" width="${plotW}" height="${volH}" fill="#0D1526" rx="3"/>`);

  // Legend header bar
  const legendItems = [
    { label: "EMA 9", color: "#38BDF8", dash: false },
    { label: "EMA 21", color: "#F59E0B", dash: false },
    { label: "SMA 50", color: "#A78BFA", dash: false },
    { label: "Session VWAP", color: "#F8FAFC", dash: true },
    { label: "Entry Band", color: "#0EA5E9", dash: false },
    { label: "Stop Loss", color: "#F43F5E", dash: true },
    { label: "Take Profit", color: "#10B981", dash: true },
  ];
  let lx = padL + 4;
  for (const item of legendItems) {
    parts.push(
      `<line x1="${lx}" y1="16" x2="${lx + 12}" y2="16" stroke="${item.color}" stroke-width="2"${item.dash ? ' stroke-dasharray="3,2"' : ""}/>`,
    );
    parts.push(
      `<text x="${lx + 16}" y="19.5" fill="#CBD5E1" font-size="9.5" font-weight="600">${esc(item.label)}</text>`,
    );
    lx += 24 + item.label.length * 5.6;
  }
  const intervalTag = `${snapshot.instrument.symbol} · ${snapshot.interval.toUpperCase()} CLOSED BARS`;
  parts.push(
    `<text x="${W - padR}" y="19.5" fill="#94A3B8" font-size="9.5" font-weight="700" text-anchor="end">${esc(intervalTag)}</text>`,
  );

  // Horizontal price gridlines (5 steps)
  for (let g = 0; g <= 4; g++) {
    const frac = g / 4;
    const y = padT + frac * priceH;
    const pVal = maxP - frac * (maxP - minP);
    parts.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL + plotW}" y2="${y.toFixed(1)}" stroke="#1E293B" stroke-width="1"/>`,
    );
    parts.push(
      `<text x="${padL + plotW + 6}" y="${(y + 3.5).toFixed(1)}" fill="#64748B" font-size="9" font-family="ui-monospace,SFMono-Regular,Consolas,monospace">$${esc(formatPrice(pVal))}</text>`,
    );
  }

  // Bollinger envelope fill
  const upperPts: string[] = [];
  const lowerPts: string[] = [];
  for (let i = 0; i < n; i++) {
    const u = bbUpper[i];
    const l = bbLower[i];
    if (u !== null && l !== null && Number.isFinite(u) && Number.isFinite(l)) {
      upperPts.push(`${xAt(i).toFixed(1)},${yAt(u).toFixed(1)}`);
      lowerPts.unshift(`${xAt(i).toFixed(1)},${yAt(l).toFixed(1)}`);
    }
  }
  if (upperPts.length >= 2) {
    parts.push(
      `<polygon points="${upperPts.join(" ")} ${lowerPts.join(" ")}" fill="rgba(148,163,184,0.08)" stroke="none"/>`,
    );
  }

  // Shaded Entry Zone band
  if (levels.entryLow !== null && levels.entryHigh !== null) {
    const yTop = clampedY(Math.max(levels.entryLow, levels.entryHigh));
    const yBot = clampedY(Math.min(levels.entryLow, levels.entryHigh));
    const bandH = Math.max(4, yBot - yTop);
    parts.push(
      `<rect x="${padL}" y="${yTop.toFixed(1)}" width="${plotW}" height="${bandH.toFixed(1)}" fill="rgba(14,165,233,0.18)" stroke="#38BDF8" stroke-width="0.8" stroke-dasharray="4,3"/>`,
    );
    parts.push(
      `<text x="${padL + 6}" y="${(yTop + Math.min(11, bandH - 1)).toFixed(1)}" fill="#7DD3FC" font-size="8.5" font-weight="700">ENTRY ZONE $${esc(formatPrice(levels.entryLow))}${levels.entryHigh !== levels.entryLow ? ` - $${esc(formatPrice(levels.entryHigh))}` : ""}</text>`,
    );
  }

  // Moving averages & Session VWAP overlays
  for (const seg of polylinePoints(sma50, xAt, yAt)) {
    parts.push(`<polyline points="${seg}" fill="none" stroke="#A78BFA" stroke-width="1.4" opacity="0.85"/>`);
  }
  for (const seg of polylinePoints(ema21, xAt, yAt)) {
    parts.push(`<polyline points="${seg}" fill="none" stroke="#F59E0B" stroke-width="1.5" opacity="0.92"/>`);
  }
  for (const seg of polylinePoints(ema9, xAt, yAt)) {
    parts.push(`<polyline points="${seg}" fill="none" stroke="#38BDF8" stroke-width="1.5" opacity="0.95"/>`);
  }
  for (const seg of polylinePoints(vwap, xAt, yAt)) {
    parts.push(
      `<polyline points="${seg}" fill="none" stroke="#F8FAFC" stroke-width="1.4" stroke-dasharray="4,3" opacity="0.88"/>`,
    );
  }

  // Candlesticks
  for (let i = 0; i < n; i++) {
    const b = bars[i]!;
    const cx = xAt(i);
    const isUp = b.close >= b.open;
    const color = isUp ? "#10B981" : "#F43F5E";
    const yH = yAt(b.high);
    const yL = yAt(b.low);
    const yO = yAt(b.open);
    const yC = yAt(b.close);
    const bodyY = Math.min(yO, yC);
    const bodyH = Math.max(1.4, Math.abs(yC - yO));

    parts.push(
      `<line x1="${cx.toFixed(1)}" y1="${yH.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${yL.toFixed(1)}" stroke="${color}" stroke-width="1.15"/>`,
    );
    parts.push(
      `<rect x="${(cx - candleW / 2).toFixed(1)}" y="${bodyY.toFixed(1)}" width="${candleW.toFixed(1)}" height="${bodyH.toFixed(1)}" fill="${color}" rx="0.6"/>`,
    );
  }

  // Horizontal annotated level overlays (Stop Loss, TP1, TP2, Last Close) with anti-collision pills
  const usedPillYs: number[] = [];
  const drawLevel = (
    price: number | null,
    tag: string,
    color: string,
    dashed: boolean,
    labelSide: "left" | "none" = "left",
  ) => {
    if (price === null || !Number.isFinite(price)) return;
    const inBounds = price >= minP && price <= maxP;
    const y = clampedY(price);
    parts.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL + plotW}" y2="${y.toFixed(1)}" stroke="${color}" stroke-width="1.35"${dashed ? ' stroke-dasharray="5,3"' : ""} opacity="0.95"/>`,
    );
    if (labelSide === "left") {
      const arrow = inBounds ? "" : price > maxP ? " ▲" : " ▼";
      parts.push(
        `<rect x="${padL + 6}" y="${(y - 11).toFixed(1)}" width="${Math.min(185, 62 + tag.length * 5.6 + formatPrice(price).length * 5.5)}" height="13" rx="3" fill="#0B1120" fill-opacity="0.88" stroke="${color}" stroke-width="0.7"/>`,
      );
      parts.push(
        `<text x="${padL + 10}" y="${(y - 2).toFixed(1)}" fill="${color}" font-size="8.5" font-weight="700" font-family="ui-monospace,SFMono-Regular,Consolas,monospace">${esc(tag)} $${esc(formatPrice(price))}${arrow}</text>`,
      );
    }
    let pillY = y;
    for (const prev of usedPillYs) {
      if (Math.abs(pillY - prev) < 14) {
        pillY = prev + (pillY >= prev ? 14 : -14);
      }
    }
    pillY = Math.max(padT + 7, Math.min(padT + priceH - 7, pillY));
    usedPillYs.push(pillY);
    parts.push(
      `<rect x="${padL + plotW + 2}" y="${(pillY - 7).toFixed(1)}" width="${padR - 6}" height="14" rx="3" fill="${color}"/>`,
    );
    parts.push(
      `<text x="${padL + plotW + 6}" y="${(pillY + 3).toFixed(1)}" fill="#04101A" font-size="8.5" font-weight="800" font-family="ui-monospace,SFMono-Regular,Consolas,monospace">$${esc(formatPrice(price))}</text>`,
    );
  };

  const lastClose = bars[n - 1]!.close;
  drawLevel(levels.tp2, "TP2", "#059669", true, "left");
  drawLevel(levels.tp1, "TP1", "#10B981", true, "left");
  drawLevel(levels.stop, "STOP", "#F43F5E", true, "left");
  drawLevel(lastClose, "SPOT", "#E2E8F0", false, "none");

  // Volume histogram + 20-bar mean line
  const volSlice = bars.map((b) => b.volume);
  const avgVol = volSlice.reduce((a, v) => a + v, 0) / Math.max(1, volSlice.length);
  for (let i = 0; i < n; i++) {
    const b = bars[i]!;
    const cx = xAt(i);
    const barH = maxVol > 0 ? (b.volume / maxVol) * (volH - 8) : 0;
    const isUp = b.close >= b.open;
    const isSpike = avgVol > 0 && b.volume >= avgVol * 1.6;
    const fill = isUp ? (isSpike ? "#34D399" : "rgba(16,185,129,0.52)") : isSpike ? "#FB7185" : "rgba(244,63,94,0.52)";
    parts.push(
      `<rect x="${(cx - candleW / 2).toFixed(1)}" y="${(volTop + volH - barH - 2).toFixed(1)}" width="${candleW.toFixed(1)}" height="${Math.max(1, barH).toFixed(1)}" fill="${fill}" rx="0.5"/>`,
    );
  }
  if (maxVol > 0 && avgVol > 0) {
    const avgY = volTop + volH - (avgVol / maxVol) * (volH - 8) - 2;
    parts.push(
      `<line x1="${padL}" y1="${avgY.toFixed(1)}" x2="${padL + plotW}" y2="${avgY.toFixed(1)}" stroke="#64748B" stroke-width="0.9" stroke-dasharray="3,3"/>`,
    );
  }
  parts.push(
    `<text x="${padL + 6}" y="${volTop + 11}" fill="#94A3B8" font-size="8.5" font-weight="700">VOLUME${rvolLast !== null ? ` · RVOL ${rvolLast.toFixed(2)}x` : ""}</text>`,
  );

  // X-axis timestamps (5 evenly spaced ticks)
  const isIntraday = snapshot.interval === "15m" || snapshot.interval === "1h" || snapshot.interval === "4h";
  const tickCount = 5;
  for (let t = 0; t < tickCount; t++) {
    const idx = Math.min(n - 1, Math.round((t / (tickCount - 1)) * (n - 1)));
    const label = fmtTimeLabel(bars[idx]!.timestamp, isIntraday);
    const anchor = t === 0 ? "start" : t === tickCount - 1 ? "end" : "middle";
    parts.push(
      `<text x="${xAt(idx).toFixed(1)}" y="${H - 7}" fill="#94A3B8" font-size="8.5" font-family="ui-monospace,SFMono-Regular,Consolas,monospace" text-anchor="${anchor}">${esc(label)}</text>`,
    );
  }

  parts.push(`</svg>`);
  return parts.join("");
}

/**
 * Chart 2: Aligned 2-Panel Technical Indicator Dashboard (Wilder RSI(14) + MACD(12,26,9)).
 */
export function buildIndicatorStackSvg(
  snapshot: AnalysisSnapshot,
  options?: { width?: number; height?: number; maxBars?: number },
): string {
  const W = options?.width ?? 748;
  const H = options?.height ?? 214;
  const maxBars = options?.maxBars ?? 64;
  const total = snapshot.bars.length;
  const startIdx = Math.max(0, total - maxBars);
  const bars = snapshot.bars.slice(startIdx);
  const n = bars.length;

  const rsi = snapshot.indicators.rsi14.values.slice(startIdx);
  const macdLine = snapshot.indicators.macd.line.slice(startIdx);
  const macdSig = snapshot.indicators.macd.signal.slice(startIdx);
  const macdHist = snapshot.indicators.macd.histogram.slice(startIdx);

  const padL = 14;
  const padR = 54;
  const plotW = W - padL - padR;
  const stepX = plotW / Math.max(n, 1);
  const xAt = (i: number) => padL + (i + 0.5) * stepX;

  const rsiTop = 24;
  const rsiH = 74;
  const macdTop = 122;
  const macdH = 78;

  const lastRsi = rsi[n - 1] ?? null;
  const lastHist = macdHist[n - 1] ?? null;
  const rsiZoneText =
    lastRsi === null
      ? "N/A"
      : lastRsi >= 70
        ? "Overbought (Pullback Risk)"
        : lastRsi >= 52
          ? "Bullish Momentum"
          : lastRsi <= 30
            ? "Oversold (Snapback Risk)"
            : lastRsi <= 48
              ? "Bearish Momentum"
              : "Neutral Balance";

  const parts: string[] = [];
  parts.push(
    `<svg viewBox="0 0 ${W} ${H}" width="100%" xmlns="http://www.w3.org/2000/svg" style="display:block;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">`,
  );
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" rx="10" fill="#0B1120"/>`);

  // --- PANEL A: RSI(14) ---
  parts.push(`<text x="${padL + 4}" y="16" fill="#E2E8F0" font-size="10" font-weight="700">WILDER RSI (14)</text>`);
  parts.push(
    `<text x="${padL + 108}" y="16" fill="#38BDF8" font-size="9.5" font-weight="600">${lastRsi !== null ? `${lastRsi.toFixed(1)} · ${esc(rsiZoneText)}` : "N/A"}</text>`,
  );
  parts.push(`<rect x="${padL}" y="${rsiTop}" width="${plotW}" height="${rsiH}" fill="#0F172A" rx="4"/>`);

  const yRsi = (v: number) => rsiTop + ((100 - Math.max(0, Math.min(100, v))) / 100) * rsiH;
  // Overbought 70-100 & Oversold 0-30 bands
  parts.push(
    `<rect x="${padL}" y="${rsiTop}" width="${plotW}" height="${(yRsi(70) - rsiTop).toFixed(1)}" fill="rgba(244,63,94,0.12)"/>`,
  );
  parts.push(
    `<rect x="${padL}" y="${yRsi(30).toFixed(1)}" width="${plotW}" height="${(rsiTop + rsiH - yRsi(30)).toFixed(1)}" fill="rgba(16,185,129,0.12)"/>`,
  );
  for (const level of [70, 50, 30]) {
    const y = yRsi(level);
    parts.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL + plotW}" y2="${y.toFixed(1)}" stroke="${level === 50 ? "#334155" : "#475569"}" stroke-width="0.9" stroke-dasharray="3,3"/>`,
    );
    parts.push(
      `<text x="${padL + plotW + 6}" y="${(y + 3).toFixed(1)}" fill="#94A3B8" font-size="8.5" font-family="ui-monospace,Consolas,monospace">${level}</text>`,
    );
  }
  for (const seg of polylinePoints(rsi, xAt, yRsi)) {
    parts.push(`<polyline points="${seg}" fill="none" stroke="#38BDF8" stroke-width="1.8"/>`);
  }
  if (lastRsi !== null) {
    const yNow = yRsi(lastRsi);
    parts.push(`<circle cx="${xAt(n - 1).toFixed(1)}" cy="${yNow.toFixed(1)}" r="3.2" fill="#38BDF8"/>`);
  }

  // --- PANEL B: MACD(12, 26, 9) ---
  parts.push(`<text x="${padL + 4}" y="${macdTop - 7}" fill="#E2E8F0" font-size="10" font-weight="700">MACD (12, 26, 9)</text>`);
  parts.push(
    `<text x="${padL + 114}" y="${macdTop - 7}" fill="${(lastHist ?? 0) >= 0 ? "#34D399" : "#FB7185"}" font-size="9.5" font-weight="600">Histogram ${lastHist !== null ? `${lastHist >= 0 ? "+" : ""}${lastHist.toFixed(4)}` : "N/A"}  ·  Blue: MACD  ·  Amber: Signal</text>`,
  );
  parts.push(`<rect x="${padL}" y="${macdTop}" width="${plotW}" height="${macdH}" fill="#0F172A" rx="4"/>`);

  let mAbsMax = 0;
  for (let i = 0; i < n; i++) {
    for (const v of [macdLine[i], macdSig[i], macdHist[i]]) {
      if (v !== null && Number.isFinite(v) && Math.abs(v) > mAbsMax) mAbsMax = Math.abs(v);
    }
  }
  mAbsMax = Math.max(mAbsMax * 1.15, 1e-6);
  const yMacd = (v: number) => macdTop + macdH / 2 - (v / mAbsMax) * (macdH * 0.44);
  const yZero = yMacd(0);
  parts.push(
    `<line x1="${padL}" y1="${yZero.toFixed(1)}" x2="${padL + plotW}" y2="${yZero.toFixed(1)}" stroke="#475569" stroke-width="1"/>`,
  );
  parts.push(
    `<text x="${padL + plotW + 6}" y="${(yZero + 3).toFixed(1)}" fill="#94A3B8" font-size="8.5" font-family="ui-monospace,Consolas,monospace">0.00</text>`,
  );

  const histW = Math.max(2, Math.min(7, stepX * 0.56));
  for (let i = 0; i < n; i++) {
    const h = macdHist[i];
    if (h === null || !Number.isFinite(h)) continue;
    const cx = xAt(i);
    const yV = yMacd(h);
    const top = Math.min(yV, yZero);
    const bh = Math.max(1, Math.abs(yV - yZero));
    const fill = h >= 0 ? "rgba(16,185,129,0.72)" : "rgba(244,63,94,0.72)";
    parts.push(`<rect x="${(cx - histW / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${histW.toFixed(1)}" height="${bh.toFixed(1)}" fill="${fill}" rx="0.6"/>`);
  }
  for (const seg of polylinePoints(macdLine, xAt, yMacd)) {
    parts.push(`<polyline points="${seg}" fill="none" stroke="#38BDF8" stroke-width="1.55"/>`);
  }
  for (const seg of polylinePoints(macdSig, xAt, yMacd)) {
    parts.push(`<polyline points="${seg}" fill="none" stroke="#F59E0B" stroke-width="1.4"/>`);
  }

  parts.push(`</svg>`);
  return parts.join("");
}

/**
 * Chart 3: Top 10 Live Day-Trading Scanner Universe Comparison Horizontal Bar Chart.
 */
export function buildScannerComparisonSvg(
  scanSummary: MarketScanSummary | null | undefined,
  winningSymbol: string,
  options?: { width?: number; height?: number },
): string {
  const W = options?.width ?? 748;
  const rows = scanSummary?.items.slice(0, 10) ?? [];
  const rowH = 22;
  const H = options?.height ?? Math.max(120, 34 + rows.length * rowH + 10);

  if (rows.length === 0) {
    return `<svg viewBox="0 0 ${W} 84" width="100%" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="84" rx="10" fill="#0B1120"/><text x="18" y="46" fill="#94A3B8" font-size="11">Full pair scanner matrix unavailable for this reprocessed snapshot.</text></svg>`;
  }

  const parts: string[] = [];
  parts.push(
    `<svg viewBox="0 0 ${W} ${H}" width="100%" xmlns="http://www.w3.org/2000/svg" style="display:block;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">`,
  );
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" rx="10" fill="#0B1120"/>`);

  // Header labels
  parts.push(`<text x="16" y="21" fill="#94A3B8" font-size="8.8" font-weight="700">PAIR / CLASS</text>`);
  parts.push(`<text x="150" y="21" fill="#94A3B8" font-size="8.8" font-weight="700">BIAS</text>`);
  parts.push(`<text x="206" y="21" fill="#94A3B8" font-size="8.8" font-weight="700">QUANT OPPORTUNITY SCORE (0–100)</text>`);
  parts.push(`<text x="488" y="21" fill="#94A3B8" font-size="8.8" font-weight="700" text-anchor="end">R²</text>`);
  parts.push(`<text x="544" y="21" fill="#94A3B8" font-size="8.8" font-weight="700" text-anchor="end">RSI</text>`);
  parts.push(`<text x="626" y="21" fill="#94A3B8" font-size="8.8" font-weight="700" text-anchor="end">vs VWAP</text>`);
  parts.push(`<text x="732" y="21" fill="#94A3B8" font-size="8.8" font-weight="700" text-anchor="end">1D RANGE</text>`);
  parts.push(`<line x1="14" y1="28" x2="${W - 14}" y2="28" stroke="#1E293B" stroke-width="1"/>`);

  const barX = 206;
  const barMaxW = 220;

  rows.forEach((item, idx) => {
    const y = 34 + idx * rowH;
    const isWin = item.symbol === winningSymbol;
    if (isWin) {
      parts.push(
        `<rect x="10" y="${y - 2}" width="${W - 20}" height="${rowH - 2}" rx="4" fill="rgba(16,185,129,0.14)" stroke="rgba(16,185,129,0.45)" stroke-width="0.8"/>`,
      );
    }

    const biasColor = item.bias === "LONG" ? "#10B981" : item.bias === "SHORT" ? "#F43F5E" : "#F59E0B";
    const fillBar = isWin ? "#10B981" : item.bias === "LONG" ? "#0284C7" : item.bias === "SHORT" ? "#E11D48" : "#64748B";
    const bw = Math.max(4, (Math.max(0, Math.min(100, item.opportunityScore)) / 100) * barMaxW);

    parts.push(
      `<text x="16" y="${y + 12}" fill="${isWin ? "#ECFDF5" : "#E2E8F0"}" font-size="9.8" font-weight="${isWin ? "800" : "600"}">${esc(item.symbol)}${isWin ? " ★" : ""}</text>`,
    );
    parts.push(
      `<text x="96" y="${y + 12}" fill="#64748B" font-size="8" font-weight="700">${esc(item.assetClass.toUpperCase())}</text>`,
    );
    parts.push(
      `<rect x="148" y="${y + 2}" width="44" height="13" rx="3" fill="${biasColor}" fill-opacity="0.18"/>`,
    );
    parts.push(
      `<text x="170" y="${y + 11.5}" fill="${biasColor}" font-size="8" font-weight="800" text-anchor="middle">${esc(item.bias)}</text>`,
    );

    parts.push(`<rect x="${barX}" y="${y + 3}" width="${barMaxW}" height="11" rx="3" fill="#1E293B"/>`);
    parts.push(`<rect x="${barX}" y="${y + 3}" width="${bw.toFixed(1)}" height="11" rx="3" fill="${fillBar}"/>`);
    parts.push(
      `<text x="${barX + barMaxW + 8}" y="${y + 12}" fill="${isWin ? "#34D399" : "#E2E8F0"}" font-size="9.2" font-weight="700" font-family="ui-monospace,Consolas,monospace">${item.opportunityScore}</text>`,
    );

    parts.push(
      `<text x="488" y="${y + 12}" fill="#CBD5E1" font-size="9" font-family="ui-monospace,Consolas,monospace" text-anchor="end">${esc(formatNum(item.rsqr20, 2))}</text>`,
    );
    parts.push(
      `<text x="544" y="${y + 12}" fill="#CBD5E1" font-size="9" font-family="ui-monospace,Consolas,monospace" text-anchor="end">${esc(formatNum(item.rsi14, 1))}</text>`,
    );
    parts.push(
      `<text x="626" y="${y + 12}" fill="${(item.priceVsVwapPct ?? 0) >= 0 ? "#34D399" : "#FB7185"}" font-size="9" font-family="ui-monospace,Consolas,monospace" text-anchor="end">${item.priceVsVwapPct !== null ? esc(formatPct(item.priceVsVwapPct)) : "N/A"}</text>`,
    );
    parts.push(
      `<text x="732" y="${y + 12}" fill="#94A3B8" font-size="9" font-family="ui-monospace,Consolas,monospace" text-anchor="end">±${(item.intradayExpectedMovePct * 100).toFixed(2)}%</text>`,
    );
  });

  parts.push(`</svg>`);
  return parts.join("");
}

/**
 * Chart 4: Dual Council Graphic — Left: 3-Model Confidence & Calibration Bars;
 * Right: Visual Day-Trade Risk vs Reward Payoff Ladder.
 */
export function buildCouncilConfidenceAndPayoffSvg(
  report: CouncilReport,
  options?: { width?: number; height?: number },
): string {
  const W = options?.width ?? 748;
  const H = options?.height ?? 186;
  const leftW = 416;
  const rightX = leftW + 14;
  const rightW = W - rightX;

  const { consensus, seats } = report;
  const pick = consensus.recommendedPair;
  const levels = parseTradeLevels(report);

  const parts: string[] = [];
  parts.push(
    `<svg viewBox="0 0 ${W} ${H}" width="100%" xmlns="http://www.w3.org/2000/svg" style="display:block;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">`,
  );

  // LEFT CARD: Model Confidence Breakdown
  parts.push(`<rect x="0" y="0" width="${leftW}" height="${H}" rx="10" fill="#0B1120"/>`);
  parts.push(`<text x="16" y="22" fill="#E2E8F0" font-size="10.2" font-weight="800">3-MODEL COUNCIL CONFIDENCE &amp; CALIBRATION</text>`);

  const seatColors: Record<string, string> = {
    gemini: "#38BDF8",
    claude: "#A78BFA",
    codex: "#F59E0B",
  };
  const barX = 148;
  const barW = 205;

  seats.forEach((s, idx) => {
    const y = 40 + idx * 28;
    const color = seatColors[s.seatId] ?? "#38BDF8";
    const fillW = Math.max(3, (Math.max(0, Math.min(100, s.confidence)) / 100) * barW);
    parts.push(`<text x="16" y="${y + 9}" fill="#F8FAFC" font-size="9.5" font-weight="700">${esc(s.family)}</text>`);
    parts.push(`<text x="16" y="${y + 19.5}" fill="#94A3B8" font-size="7.8" font-family="ui-monospace,Consolas,monospace">${esc(trunc(s.modelReported, 26))}</text>`);
    parts.push(`<rect x="${barX}" y="${y + 3}" width="${barW}" height="12" rx="4" fill="#1E293B"/>`);
    parts.push(`<rect x="${barX}" y="${y + 3}" width="${fillW.toFixed(1)}" height="12" rx="4" fill="${color}"/>`);
    parts.push(
      `<text x="${barX + barW + 8}" y="${y + 12.5}" fill="${color}" font-size="10.5" font-weight="800" font-family="ui-monospace,Consolas,monospace">${s.confidence}%</text>`,
    );
  });

  // Combined Consensus Row
  const cy = 128;
  const combW = Math.max(4, (Math.max(0, Math.min(100, consensus.combinedConfidence)) / 100) * barW);
  parts.push(`<line x1="16" y1="122" x2="${leftW - 16}" y2="122" stroke="#1E293B" stroke-width="1"/>`);
  parts.push(`<text x="16" y="${cy + 11}" fill="#34D399" font-size="10" font-weight="800">COMBINED SCORE</text>`);
  parts.push(`<text x="16" y="${cy + 21.5}" fill="#94A3B8" font-size="7.8">${consensus.reached ? `${consensus.agreeingCount}/${consensus.participatingCount} Unanimous · R${consensus.roundsUsed}` : "Split Decision"}</text>`);
  parts.push(`<rect x="${barX}" y="${cy + 3}" width="${barW}" height="15" rx="4" fill="#1E293B"/>`);
  parts.push(`<rect x="${barX}" y="${cy + 3}" width="${combW.toFixed(1)}" height="15" rx="4" fill="#10B981"/>`);
  parts.push(
    `<text x="${barX + barW + 8}" y="${cy + 14.5}" fill="#34D399" font-size="12" font-weight="900" font-family="ui-monospace,Consolas,monospace">${consensus.combinedConfidence}%</text>`,
  );
  parts.push(
    `<text x="16" y="${H - 12}" fill="#64748B" font-size="7.7" font-family="ui-monospace,Consolas,monospace">${esc(trunc(consensus.confidenceBreakdown.formulaExplanation, 72))}</text>`,
  );

  // RIGHT CARD: Visual Payoff Ladder
  parts.push(`<rect x="${rightX}" y="0" width="${rightW}" height="${H}" rx="10" fill="#0B1120"/>`);
  parts.push(`<text x="${rightX + 16}" y="22" fill="#E2E8F0" font-size="10.2" font-weight="800">DAY-TRADE RISK / REWARD LADDER</text>`);

  const entryMid =
    levels.entryLow !== null && levels.entryHigh !== null
      ? (levels.entryLow + levels.entryHigh) / 2
      : pick.currentPrice;
  const stopVal = levels.stop ?? entryMid * (pick.direction === "SHORT" ? 1.01 : 0.99);
  const tp1Val = levels.tp1 ?? entryMid * (pick.direction === "SHORT" ? 0.985 : 1.015);
  const tp2Val = levels.tp2 ?? tp1Val;

  const isShort = pick.direction === "SHORT";
  const riskAbs = Math.max(Math.abs(entryMid - stopVal), entryMid * 0.0005);
  const rTp1 = Math.abs(tp1Val - entryMid) / riskAbs;
  const rTp2 = Math.abs(tp2Val - entryMid) / riskAbs;

  const ladderRows: Array<{ label: string; price: string; meta: string; color: string; pct: number }> = [
    {
      label: "TP2 Target",
      price: `$${formatPrice(tp2Val)}`,
      meta: `${isShort ? "-" : "+"}${((Math.abs(tp2Val - entryMid) / entryMid) * 100).toFixed(2)}% (${rTp2.toFixed(1)}R)`,
      color: "#059669",
      pct: Math.min(100, Math.max(20, (rTp2 / Math.max(rTp2, 3)) * 100)),
    },
    {
      label: "TP1 Partial",
      price: `$${formatPrice(tp1Val)}`,
      meta: `${isShort ? "-" : "+"}${((Math.abs(tp1Val - entryMid) / entryMid) * 100).toFixed(2)}% (${rTp1.toFixed(1)}R)`,
      color: "#10B981",
      pct: Math.min(100, Math.max(16, (rTp1 / Math.max(rTp2, 3)) * 100)),
    },
    {
      label: "Entry Mid",
      price: `$${formatPrice(entryMid)}`,
      meta: `Spot $${formatPrice(pick.currentPrice)}`,
      color: "#38BDF8",
      pct: 42,
    },
    {
      label: "Hard Stop",
      price: `$${formatPrice(stopVal)}`,
      meta: `${isShort ? "+" : "-"}${((riskAbs / entryMid) * 100).toFixed(2)}% (-1.0R)`,
      color: "#F43F5E",
      pct: Math.min(100, Math.max(18, (1 / Math.max(rTp2, 3)) * 100)),
    },
  ];

  ladderRows.forEach((row, idx) => {
    const ry = 38 + idx * 31;
    const bw = Math.max(8, (row.pct / 100) * (rightW - 140));
    parts.push(`<text x="${rightX + 16}" y="${ry + 11}" fill="#E2E8F0" font-size="9.2" font-weight="700">${esc(row.label)}</text>`);
    parts.push(`<text x="${rightX + 16}" y="${ry + 22}" fill="${row.color}" font-size="8.2" font-family="ui-monospace,Consolas,monospace">${esc(row.price)}</text>`);
    parts.push(`<rect x="${rightX + 102}" y="${ry + 4}" width="${rightW - 118}" height="15" rx="4" fill="#1E293B"/>`);
    parts.push(`<rect x="${rightX + 102}" y="${ry + 4}" width="${bw.toFixed(1)}" height="15" rx="4" fill="${row.color}" fill-opacity="0.85"/>`);
    parts.push(
      `<text x="${rightX + rightW - 22}" y="${ry + 14.5}" fill="#F8FAFC" font-size="8.3" font-weight="700" font-family="ui-monospace,Consolas,monospace" text-anchor="end">${esc(row.meta)}</text>`,
    );
  });

  parts.push(
    `<text x="${rightX + 16}" y="${H - 12}" fill="#94A3B8" font-size="8.2">Blended R:R: <tspan fill="#34D399" font-weight="700">${esc(shortRR(pick.riskRewardEstimate))}</tspan> <tspan fill="#64748B">(from entry midpoint)</tspan></text>`,
  );

  parts.push(`</svg>`);
  return parts.join("");
}

/**
 * Builds the standalone high-contrast Hero Chart PNG HTML card (1400x820) for inline Slack preview.
 */
export function buildHeroChartCardHtml(params: {
  report: CouncilReport;
  snapshot: AnalysisSnapshot;
}): string {
  const { report, snapshot } = params;
  const { consensus, seats } = report;
  const pick = consensus.recommendedPair;
  const dirBg = pick.direction === "LONG" ? "#059669" : pick.direction === "SHORT" ? "#DC2626" : "#D97706";
  const heroSvg = buildHeroCandlestickSvg(snapshot, report, { width: 1320, height: 396, maxBars: 72 });
  const indSvg = buildIndicatorStackSvg(snapshot, { width: 1320, height: 212, maxBars: 72 });

  const seatPills = seats
    .map(
      (s) =>
        `<span style="display:inline-flex;align-items:center;gap:6px;background:#111B2E;border:1px solid #24324B;border-radius:999px;padding:4px 10px;font-size:12px;color:#E2E8F0;"><strong>${esc(s.family)}</strong> <span style="color:#94A3B8;">${esc(s.modelReported)}</span> <strong style="color:#34D399;font-family:ui-monospace,Consolas,monospace;">${s.confidence}%</strong></span>`,
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:24px;width:1352px;background:#050914;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
    <div>
      <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#38BDF8;font-weight:700;margin-bottom:4px;">
        Tape &amp; Chalk · 3-Model AI Day-Trading Technical Breakdown (${esc(report.interval.toUpperCase())} Closed Bars · ${esc(report.dataMode.toUpperCase())})
      </div>
      <div style="display:flex;align-items:center;gap:12px;">
        <span style="font-size:28px;font-weight:900;letter-spacing:-0.02em;">${esc(pick.symbol)}</span>
        <span style="font-size:16px;color:#94A3B8;font-weight:600;">${esc(pick.name)}</span>
        <span style="background:${dirBg};color:#FFFFFF;font-size:13px;font-weight:800;padding:4px 12px;border-radius:999px;letter-spacing:0.06em;">DAY TRADE ${esc(pick.direction)}</span>
        ${pick.setupStyle ? `<span style="background:#172554;color:#93C5FD;font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;">${esc(pick.setupStyle)}</span>` : ""}
      </div>
    </div>
    <div style="text-align:right;background:#0F172A;border:1px solid rgba(16,185,129,0.45);border-radius:12px;padding:10px 18px;">
      <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.1em;color:#94A3B8;font-weight:700;">Combined Confidence</div>
      <div style="font-size:30px;font-weight:900;color:#34D399;font-family:ui-monospace,Consolas,monospace;line-height:1.1;">${consensus.combinedConfidence}%</div>
    </div>
  </div>
  <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin-bottom:14px;">
    <div style="background:#0F172A;border:1px solid #1E293B;border-radius:8px;padding:8px 12px;"><div style="font-size:10px;color:#94A3B8;text-transform:uppercase;font-weight:700;">Entry Zone</div><div style="font-size:15px;font-weight:800;color:#38BDF8;font-family:ui-monospace,Consolas,monospace;margin-top:2px;">${esc(pick.entryZone)}</div></div>
    <div style="background:#0F172A;border:1px solid #1E293B;border-radius:8px;padding:8px 12px;"><div style="font-size:10px;color:#94A3B8;text-transform:uppercase;font-weight:700;">Hard Stop Loss</div><div style="font-size:15px;font-weight:800;color:#FB7185;font-family:ui-monospace,Consolas,monospace;margin-top:2px;">${esc(pick.invalidationLevel)}</div></div>
    <div style="background:#0F172A;border:1px solid #1E293B;border-radius:8px;padding:8px 12px;"><div style="font-size:10px;color:#94A3B8;text-transform:uppercase;font-weight:700;">Targets (TP1 / TP2)</div><div style="font-size:15px;font-weight:800;color:#34D399;font-family:ui-monospace,Consolas,monospace;margin-top:2px;">${esc(pick.targetZone)}</div></div>
    <div style="background:#0F172A;border:1px solid #1E293B;border-radius:8px;padding:8px 12px;"><div style="font-size:10px;color:#94A3B8;text-transform:uppercase;font-weight:700;">Intraday R:R</div><div style="font-size:15px;font-weight:800;color:#F8FAFC;font-family:ui-monospace,Consolas,monospace;margin-top:2px;">${esc(shortRR(pick.riskRewardEstimate))}</div></div>
    <div style="background:#0F172A;border:1px solid #1E293B;border-radius:8px;padding:8px 12px;"><div style="font-size:10px;color:#94A3B8;text-transform:uppercase;font-weight:700;">Hold / Time-Stop</div><div style="font-size:14px;font-weight:700;color:#FDE68A;margin-top:2px;">${esc(pick.timeHorizon)}</div></div>
  </div>
  <div style="margin-bottom:10px;">${heroSvg}</div>
  <div style="margin-bottom:12px;">${indSvg}</div>
  <div style="display:flex;justify-content:space-between;align-items:center;">
    <div style="display:flex;gap:8px;flex-wrap:wrap;">${seatPills}</div>
    <div style="font-size:11px;color:#64748B;font-family:ui-monospace,Consolas,monospace;">UTC ${esc(report.generatedAt)} · Full breakdown in attached PDF</div>
  </div>
</body>
</html>`;
}

/**
 * Seam 12: Builds the complete 5-section print-editorial Day-Trading Technical Analysis PDF HTML
 * embedding all 4 inline vector SVG charts, live technical table, 3-model debate breakdown,
 * all council modifications, and a beginner-friendly execution checklist.
 */
export function buildCouncilPdfHtml(params: {
  report: CouncilReport;
  snapshot: AnalysisSnapshot | null;
  scanSummary?: MarketScanSummary | null;
  siteUrl?: string;
}): string {
  const { report, snapshot, scanSummary } = params;
  const siteUrl = (params.siteUrl ?? getSiteUrl()).replace(/\/$/, "");
  const { consensus, seats } = report;
  const pick = consensus.recommendedPair;
  const tm = pick.technicalMetrics;
  const levels = parseTradeLevels(report);

  const dirColor = pick.direction === "LONG" ? "#059669" : pick.direction === "SHORT" ? "#DC2626" : "#D97706";
  const dirSoft = pick.direction === "LONG" ? "#ECFDF5" : pick.direction === "SHORT" ? "#FEF2F2" : "#FFFBEB";

  const heroChartSvg = snapshot
    ? buildHeroCandlestickSvg(snapshot, report, { width: 748, height: 312, maxBars: 64 })
    : `<div class="chart-empty">Closed-bar candlestick series unavailable in reprocessed mode.</div>`;

  const indicatorSvg = snapshot
    ? buildIndicatorStackSvg(snapshot, { width: 748, height: 210, maxBars: 64 })
    : `<div class="chart-empty">Indicator series unavailable in reprocessed mode.</div>`;

  const scannerSvg = buildScannerComparisonSvg(scanSummary, pick.symbol, { width: 748 });
  const councilSvg = buildCouncilConfidenceAndPayoffSvg(report, { width: 748, height: 186 });

  // Worked $10,000 example sizing calculation for beginner clarity
  const entryMid =
    levels.entryLow !== null && levels.entryHigh !== null
      ? (levels.entryLow + levels.entryHigh) / 2
      : pick.currentPrice;
  const stopVal = levels.stop ?? entryMid * (pick.direction === "SHORT" ? 1.01 : 0.99);
  const perUnitRisk = Math.max(Math.abs(entryMid - stopVal), entryMid * 0.0005);
  const riskPctMatch = pick.positionSizeGuidance.match(/(\d+(?:\.\d+)?)\s*%/);
  const riskPct = riskPctMatch ? Number(riskPctMatch[1]) / 100 : 0.005;
  const exampleAccount = 10_000;
  const dollarRisk = exampleAccount * riskPct;
  const rawUnits = dollarRisk / perUnitRisk;
  const maxNotionalUnits = (exampleAccount * 0.25) / Math.max(entryMid, 1e-6);
  const cappedUnits = Math.min(rawUnits, maxNotionalUnits);
  const notionalUsed = cappedUnits * entryMid;

  const techRows: Array<{ label: string; reading: string; meaning: string }> = [
    {
      label: "Intraday Trend Stack (EMA 9 / 21 / SMA 50)",
      reading:
        tm && tm.ema9 !== null && tm.ema21 !== null
          ? `EMA9 $${formatPrice(tm.ema9)} · EMA21 $${formatPrice(tm.ema21)} · SMA50 ${tm.sma50 !== null ? `$${formatPrice(tm.sma50)}` : "N/A"}`
          : "Aligned with closed-bar consensus trend",
      meaning:
        tm && tm.ema9 !== null && tm.ema21 !== null
          ? tm.ema9 > tm.ema21
            ? "Fast intraday buyers lead medium-term averages (bullish short-term momentum structure)."
            : "Fast intraday average sits below medium-term average (bearish short-term pressure)."
          : "Short-term moving averages confirm directional bias.",
    },
    {
      label: "Session VWAP & Distance",
      reading:
        tm && tm.vwap !== null
          ? `$${formatPrice(tm.vwap)} (${formatPct(tm.priceVsVwapPct)})`
          : "N/A",
      meaning:
        tm && tm.priceVsVwapPct !== null
          ? tm.priceVsVwapPct >= 0
            ? "Trading above institutional fair-value VWAP; dips toward VWAP often act as day-trade support."
            : "Trading below institutional fair-value VWAP; rallies into VWAP often act as resistance."
          : "Volume-weighted average price tracks institutional session cost basis.",
    },
    {
      label: "20-Bar Trend Quality (OLS R² & Slope)",
      reading: tm ? `R² ${formatNum(tm.rsqr20, 2)} · Slope ${formatPct(tm.beta20)}/bar` : "Verified in council dossier",
      meaning:
        tm && (tm.rsqr20 ?? 0) >= 0.55
          ? "High linearity (clean, orderly trend path instead of random choppy whipsaw)."
          : "Moderate linearity; requires disciplined limit entry rather than chasing spikes.",
    },
    {
      label: "Momentum (Wilder RSI 14 & MACD Hist)",
      reading: tm
        ? `RSI ${formatNum(tm.rsi14, 1)} · MACD Hist ${formatNum(tm.macdHistogram, 4)}`
        : "Verified in council dossier",
      meaning:
        tm && tm.rsi14 !== null
          ? tm.rsi14 >= 50 && tm.rsi14 <= 68
            ? "Healthy upward drive with room before overbought exhaustion (>70)."
            : tm.rsi14 <= 50 && tm.rsi14 >= 32
              ? "Controlled downward momentum without extreme oversold bounce tension (<30)."
              : "Stretched oscillator reading — strict limit entry & stop discipline required."
          : "Measures whether momentum backs the trend direction.",
    },
    {
      label: "Intraday Volatility (ATR 14 & 1D Expected Range)",
      reading: tm
        ? `ATR $${formatPrice(tm.atr14 ?? 0)} (${tm.atrPct !== null ? `${(tm.atrPct * 100).toFixed(2)}%` : "N/A"}/bar) · 1D ±${((pick.intradayExpectedMovePct ?? pick.expected14dMovePct) * 100).toFixed(2)}%`
        : `1D ±${((pick.intradayExpectedMovePct ?? pick.expected14dMovePct) * 100).toFixed(2)}%`,
      meaning:
        "Sizes stops outside normal bar noise and ensures TP1/TP2 targets are realistically reachable within today's session.",
    },
    {
      label: "Participation & Range (RVOL & Session H/L)",
      reading: tm
        ? `RVOL ${tm.rvol !== null ? `${tm.rvol.toFixed(2)}x` : "N/A"} · Session $${formatPrice(tm.sessionLow)} – $${formatPrice(tm.sessionHigh)}`
        : "Verified in council dossier",
      meaning:
        "Relative volume above 1.0x signals active institutional flow; session high/low mark key intraday breakout & defense walls.",
    },
  ];

  const seatCardsHtml = seats
    .map((s) => {
      const accent = s.seatId === "gemini" ? "#0284C7" : s.seatId === "claude" ? "#7C3AED" : "#D97706";
      const shifted =
        s.initialPick.symbol !== s.finalPick.symbol || s.initialPick.direction !== s.finalPick.direction;
      return `
      <div class="seat-card" style="border-left:4px solid ${accent};">
        <div class="seat-head">
          <div>
            <span class="seat-family">${esc(s.family)}</span>
            <span class="seat-model">${esc(s.modelReported)}</span>
            <span class="seat-role">· ${esc(s.role)}</span>
          </div>
          <div class="seat-score-pill" style="color:${accent};border-color:${accent};">
            ${s.confidence}% · ${esc(s.finalPick.symbol)} ${esc(s.finalPick.direction)}
          </div>
        </div>
        <div class="seat-meta">
          Initial R1: <strong>${esc(s.initialPick.symbol)} ${esc(s.initialPick.direction)} (${s.initialPick.confidence}%)</strong>
          → Final: <strong>${esc(s.finalPick.symbol)} ${esc(s.finalPick.direction)} (${s.confidence}%)</strong>
          ${shifted ? " · <em>Changed vote during cross-examination</em>" : ""}
          · Sign-off: <strong>${s.signedOff ? "ENDORSED" : "WITHHELD"}</strong>
        </div>
        <p class="seat-copy"><strong>Technical Analysis:</strong> ${esc(trunc(s.technicalAnalysis, 560))}</p>
        <p class="seat-copy"><strong>Risk / Macro / Other Analysis:</strong> ${esc(trunc(s.otherAnalysis, 420))}</p>
        ${
          s.keyObjections.length > 0
            ? `<p class="seat-obj"><strong>Key Risk Objections:</strong> ${esc(trunc(s.keyObjections.slice(0, 2).join(" • "), 340))}</p>`
            : ""
        }
      </div>`;
    })
    .join("");

  const roundTimelineHtml = report.rounds
    .map(
      (r) => `
      <div class="round-chip">
        <div class="round-title">${esc(r.title)}</div>
        <div class="round-pos">${r.positions
          .map(
            (p) =>
              `<span><strong>${esc(p.seatId.toUpperCase())}:</strong> ${esc(p.symbol)} ${esc(p.direction)} (${p.confidence}%)</span>`,
          )
          .join(" &nbsp;·&nbsp; ")}</div>
      </div>`,
    )
    .join("");

  // Sort final ADOPTED consensus rules first (highest round first), then earlier compromised proposals
  const dedupedMods = [...consensus.modificationsApplied].sort((a, b) => {
    if (a.status !== b.status) return a.status === "adopted" ? -1 : 1;
    return b.round - a.round;
  });
  const displayTp1 = levels.tp1 !== null ? `$${formatPrice(levels.tp1)}` : (pick.takeProfit1 ?? pick.targetZone);
  const displayTp2 = levels.tp2 !== null ? `$${formatPrice(levels.tp2)}` : (pick.takeProfit2 ?? pick.targetZone);
  const modRowsHtml =
    dedupedMods.length > 0
      ? dedupedMods
          .map(
            (m, i) => `
          <tr>
            <td class="mono center">${i + 1}</td>
            <td><span class="badge-cat">${esc(m.category)}</span></td>
            <td class="mono upper">${esc(m.proposedBy)} · R${m.round}</td>
            <td><span class="badge-status ${m.status === "adopted" ? "st-ok" : "st-warn"}">${esc(m.status.toUpperCase())}</span></td>
            <td>${esc(m.description)}</td>
          </tr>`,
          )
          .join("")
      : `<tr><td colspan="5" style="text-align:center;color:#64748B;">No additional modifications required beyond Round 1 thesis.</td></tr>`;

  const beginnerBoxText =
    pick.beginnerTakeaway ||
    `The council recorded ${consensus.agreeingCount} of ${consensus.participatingCount} votes for ${pick.symbol} (${pick.direction}) on ${report.interval} bars. This paper scenario depends on the trigger and expiry below. Model confidence is not a measured win rate.`;

  const triggerText =
    pick.executionTrigger ||
    `Limit execution strictly inside ${pick.entryZone} while intraday structure holds above invalidation ${pick.invalidationLevel}. Do not chase outside the entry zone.`;

  const timeStopText =
    pick.timeStopRule ||
    (pick.assetClass === "crypto"
      ? `Hard 6-hour intraday time-stop: close or trim if price fails to progress toward TP1 within ${pick.timeHorizon}.`
      : `Strict same-day equity rule: flatten all remaining shares 15 minutes before the 16:00 ET regular market close (zero overnight gap risk).`);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Tape &amp; Chalk Day-Trading Council Dossier — ${esc(pick.symbol)} ${esc(pick.direction)}</title>
<style>
  ${decisionStyle}
  ${report.runId.startsWith("test-") ? "body:before{position:fixed;top:0;left:0;width:100%;text-align:center;z-index:9999;background:#7c2d12;color:white;font:bold 12px Arial;padding:5px;content:'TEST ONLY   /   HISTORICAL REPLAY   /   DO NOT TRADE'}" : ""}
  @page { size: letter portrait; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #FFFFFF; color: #0F172A; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .page { width: 8.5in; min-height: 11in; padding: 0.42in 0.46in 0.44in 0.46in; position: relative; page-break-after: always; background: #FBFBF9; }
  .page:last-child { page-break-after: auto; }
  .masthead { display: flex; justify-content: space-between; align-items: center; border-bottom: 1.5px solid #0F172A; padding-bottom: 8px; margin-bottom: 12px; }
  .brand { font-size: 11px; font-weight: 900; letter-spacing: 0.14em; text-transform: uppercase; color: #0F172A; }
  .brand span { color: #0284C7; }
  .meta-right { font-size: 9px; color: #475569; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; text-align: right; }
  .hero-banner { display: flex; justify-content: space-between; align-items: center; background: #0F172A; color: #F8FAFC; border-radius: 10px; padding: 13px 16px; margin-bottom: 11px; }
  .hero-kicker { font-size: 8.5px; letter-spacing: 0.13em; text-transform: uppercase; color: #38BDF8; font-weight: 700; margin-bottom: 3px; }
  .hero-title { display: flex; align-items: center; gap: 10px; }
  .hero-sym { font-size: 23px; font-weight: 900; letter-spacing: -0.02em; }
  .hero-name { font-size: 12.5px; color: #CBD5E1; font-weight: 500; }
  .dir-pill { display: inline-block; background: ${dirColor}; color: #FFFFFF; font-size: 10.5px; font-weight: 800; padding: 3px 10px; border-radius: 999px; letter-spacing: 0.06em; }
  .style-pill { display: inline-block; background: rgba(56,189,248,0.16); color: #7DD3FC; font-size: 9.5px; font-weight: 700; padding: 3px 9px; border-radius: 999px; border: 1px solid rgba(56,189,248,0.35); }
  .conf-box { text-align: right; border-left: 1px solid #334155; padding-left: 16px; min-width: 148px; }
  .conf-label { font-size: 8.5px; text-transform: uppercase; letter-spacing: 0.1em; color: #94A3B8; font-weight: 700; }
  .conf-val { font-size: 28px; font-weight: 900; color: #34D399; font-family: ui-monospace, Consolas, monospace; line-height: 1.05; }
  .conf-sub { font-size: 8.5px; color: #CBD5E1; margin-top: 2px; }
  .ticket-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 11px; }
  .ticket-card { background: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 8px; padding: 8px 10px; }
  .t-label { font-size: 8px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: #64748B; margin-bottom: 3px; }
  .t-val { font-size: 12.5px; font-weight: 800; color: #0F172A; font-family: ui-monospace, Consolas, monospace; }
  .t-sub { font-size: 8.5px; color: #475569; margin-top: 2px; line-height: 1.3; }
  .val-green { color: #059669; }
  .val-red { color: #DC2626; }
  .val-blue { color: #0284C7; }
  .section-h { font-size: 10px; font-weight: 900; letter-spacing: 0.1em; text-transform: uppercase; color: #0F172A; border-bottom: 1px solid #CBD5E1; padding-bottom: 4px; margin: 11px 0 8px 0; display: flex; justify-content: space-between; align-items: center; }
  .section-h span { font-size: 8.5px; font-weight: 600; color: #64748B; text-transform: none; letter-spacing: 0; }
  .chart-frame { margin-bottom: 10px; border-radius: 10px; overflow: hidden; border: 1px solid #1E293B; }
  .chart-empty { background: #0B1120; color: #94A3B8; padding: 28px; text-align: center; font-size: 11px; }
  .callout-beginner { background: ${dirSoft}; border: 1px solid ${dirColor}; border-left: 4px solid ${dirColor}; border-radius: 8px; padding: 9px 12px; margin-bottom: 8px; }
  .callout-title { font-size: 9.2px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: ${dirColor}; margin-bottom: 3px; }
  .callout-body { font-size: 9.5px; color: #1E293B; line-height: 1.45; margin: 0; }
  .trigger-bar { background: #EFF6FF; border: 1px solid #93C5FD; border-radius: 7px; padding: 7px 11px; font-size: 9.2px; color: #1E3A8A; line-height: 1.4; }
  table.metrics { width: 100%; border-collapse: collapse; background: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 8px; overflow: hidden; font-size: 8.8px; margin-bottom: 10px; }
  table.metrics tr { break-inside: avoid; page-break-inside: avoid; }
  table.metrics th { background: #0F172A; color: #F8FAFC; text-align: left; padding: 5.5px 7px; font-size: 8px; letter-spacing: 0.07em; text-transform: uppercase; }
  table.metrics td { padding: 4.2px 7px; border-bottom: 1px solid #E2E8F0; vertical-align: top; line-height: 1.32; }
  table.metrics tr:last-child td { border-bottom: none; }
  table.metrics tr:nth-child(even) td { background: #F8FAFC; }
  .mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
  .center { text-align: center; }
  .upper { text-transform: uppercase; font-weight: 700; font-size: 8px; color: #475569; white-space: nowrap; }
  .seat-card { background: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 8px; padding: 9px 11px; margin-bottom: 8px; break-inside: avoid; }
  .seat-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; gap: 8px; }
  .seat-family { font-size: 11px; font-weight: 800; color: #0F172A; }
  .seat-model { font-size: 8.5px; font-family: ui-monospace, Consolas, monospace; background: #F1F5F9; padding: 2px 6px; border-radius: 4px; color: #334155; margin-left: 4px; }
  .seat-role { font-size: 8.5px; color: #64748B; margin-left: 4px; }
  .seat-score-pill { font-size: 9.5px; font-weight: 800; font-family: ui-monospace, Consolas, monospace; padding: 2px 8px; border: 1.2px solid; border-radius: 999px; white-space: nowrap; }
  .seat-meta { font-size: 8.4px; color: #475569; margin-bottom: 4px; }
  .seat-copy { font-size: 8.7px; color: #1E293B; line-height: 1.42; margin: 3px 0; }
  .seat-obj { font-size: 8.3px; color: #9A3412; background: #FFF7ED; padding: 4px 7px; border-radius: 5px; margin: 4px 0 0 0; line-height: 1.35; }
  .rounds-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 6px; margin-bottom: 10px; }
  .round-chip { background: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 7px; padding: 6px 9px; }
  .round-title { font-size: 8.3px; font-weight: 800; color: #0284C7; margin-bottom: 2px; }
  .round-pos { font-size: 8px; color: #334155; line-height: 1.35; }
  .badge-cat { display: inline-block; background: #E0F2FE; color: #0369A1; font-size: 7.5px; font-weight: 800; padding: 2px 5px; border-radius: 4px; text-transform: uppercase; white-space: nowrap; }
  .badge-status { display: inline-block; font-size: 7.3px; font-weight: 800; padding: 2px 5px; border-radius: 4px; white-space: nowrap; }
  .st-ok { background: #DCFCE7; color: #166534; }
  .st-warn { background: #FEF3C7; color: #92400E; }
  .dissent-box { background: #FEF2F2; border: 1px solid #FCA5A5; border-left: 4px solid #DC2626; border-radius: 8px; padding: 9px 12px; margin-bottom: 10px; break-inside: avoid; }
  .playbook-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 10px; break-inside: avoid; }
  .play-card { background: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 8px; padding: 8px 10px; }
  .play-step { font-size: 8.5px; font-weight: 800; color: #0284C7; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 3px; }
  .play-text { font-size: 8.5px; color: #334155; line-height: 1.42; margin: 0; }
  .footer { position: absolute; bottom: 0.24in; left: 0.46in; right: 0.46in; display: flex; justify-content: space-between; font-size: 7.8px; color: #64748B; border-top: 1px solid #E2E8F0; padding-top: 5px; }
  .footer-flow { margin-top: 14px; display: flex; justify-content: space-between; font-size: 7.8px; color: #64748B; border-top: 1px solid #E2E8F0; padding-top: 6px; }
</style>
</head>
<body>
${decisionPage(params.report, params.scanSummary)}

<!-- PAGE 1: EXECUTIVE DAY-TRADE TICKET & HERO CANDLESTICK CHART -->
<section class="page">
  <div class="masthead">
    <div class="brand">TAPE &amp; CHALK · <span>3-MODEL AI DAY-TRADING DOSSIER</span></div>
    <div class="meta-right">Run ${esc(report.runId)} · ${esc(report.interval.toUpperCase())} Closed Bars · ${esc(report.dataMode.toUpperCase())} · ${esc(report.generatedAt)}</div>
  </div>

  <div class="hero-banner">
    <div>
      <div class="hero-kicker">${consensus.reached ? `UNANIMOUS ${consensus.agreeingCount}/${consensus.participatingCount} COUNCIL AGREEMENT (ROUND ${consensus.roundsUsed})` : `SPLIT COUNCIL (${consensus.agreeingCount}/${consensus.participatingCount})`} · ${report.universeCount} PAIRS SCANNED</div>
      <div class="hero-title">
        <span class="hero-sym">${esc(pick.symbol)}</span>
        <span class="hero-name">${esc(pick.name)} (${esc(pick.assetClass.toUpperCase())})</span>
        <span class="dir-pill">DAY TRADE ${esc(pick.direction)}</span>
        ${pick.setupStyle ? `<span class="style-pill">${esc(pick.setupStyle)}</span>` : ""}
      </div>
    </div>
    <div class="conf-box">
      <div class="conf-label">Combined Confidence</div>
      <div class="conf-val">${consensus.combinedConfidence}%</div>
      <div class="conf-sub">Mean ${consensus.confidenceBreakdown.meanModelConfidence}% · Spread ${consensus.confidenceBreakdown.spread} pts</div>
    </div>
  </div>

  <div class="ticket-grid">
    <div class="ticket-card">
      <div class="t-label">Last Closed Bar Spot</div>
      <div class="t-val">$${esc(formatPrice(pick.currentPrice))}</div>
      <div class="t-sub">Regime: ${esc(tm?.regimeLabel ?? "Verified Closed Bar")} · Score ${tm?.opportunityScore ?? "N/A"}/100</div>
    </div>
    <div class="ticket-card">
      <div class="t-label">Approved Entry Zone</div>
      <div class="t-val val-blue">${esc(pick.entryZone)}</div>
      <div class="t-sub">Limit execution only — never chase outside band</div>
    </div>
    <div class="ticket-card">
      <div class="t-label">Hard Stop Loss (Invalidation)</div>
      <div class="t-val val-red">${esc(pick.invalidationLevel)}</div>
      <div class="t-sub">Exit 100% if invalidated · Zero averaging down</div>
    </div>
    <div class="ticket-card">
      <div class="t-label">Day-Trade Profit Targets</div>
      <div class="t-val val-green">${esc(pick.targetZone)}</div>
      <div class="t-sub">TP1 (first): ${esc(displayTp1)} · TP2 (runner): ${esc(displayTp2)}</div>
    </div>
    <div class="ticket-card">
      <div class="t-label">Risk : Reward &amp; 1D Range</div>
      <div class="t-val">${esc(shortRR(pick.riskRewardEstimate))}</div>
      <div class="t-sub">Blended from entry mid · 1D Range ±${((pick.intradayExpectedMovePct ?? pick.expected14dMovePct) * 100).toFixed(2)}%</div>
    </div>
    <div class="ticket-card">
      <div class="t-label">Hold Window &amp; Sizing</div>
      <div class="t-val">${esc(pick.timeHorizon)}</div>
      <div class="t-sub">${esc(trunc(pick.positionSizeGuidance, 88))}</div>
    </div>
  </div>

  <div class="section-h">
    Annotated Intraday Price Action &amp; Execution Overlay
    <span>Candlesticks · EMA 9 / EMA 21 / SMA 50 · Session VWAP · Entry / Stop / TP1 / TP2 · Volume</span>
  </div>
  <div class="chart-frame">${heroChartSvg}</div>

  <div class="callout-beginner">
    <div class="callout-title">Plain-English Day-Trade Summary — Why the Council Chose ${esc(pick.symbol)}</div>
    <p class="callout-body">${esc(beginnerBoxText)}</p>
  </div>

  <div class="trigger-bar">
    <strong>Exact Execution Trigger &amp; Time-Stop:</strong> ${esc(triggerText)} &nbsp;|&nbsp; <strong>Time-Stop:</strong> ${esc(timeStopText)}
  </div>

  <div class="footer">
    <span>Tape &amp; Chalk Quantitative Day-Trading Desk · ${esc(siteUrl)}/council</span>
    <span>Section 2 of 5 · Executive Ticket &amp; Hero Chart</span>
  </div>
</section>

<!-- PAGE 2: TECHNICAL INDICATORS & PAIR RANKING -->
<section class="page">
  <div class="masthead">
    <div class="brand">TAPE &amp; CHALK · <span>TECHNICAL INDICATOR &amp; SCANNER BREAKDOWN</span></div>
    <div class="meta-right">${esc(pick.symbol)} ${esc(pick.direction)} · ${esc(report.interval.toUpperCase())} Closed Bars</div>
  </div>

  <div class="section-h">
    Oscillator &amp; Momentum Confirmation Panel
    <span>Aligned over the exact same closed-bar window as the hero candlestick chart</span>
  </div>
  <div class="chart-frame">${indicatorSvg}</div>

  <div class="section-h">
    Quantitative Technical Breakdown (What Each Signal Means for Today's Trade)
    <span>Zero-repaint closed-bar indicators</span>
  </div>
  <table class="metrics">
    <thead>
      <tr>
        <th style="width:27%;">Indicator / Factor</th>
        <th style="width:28%;">Live Closed-Bar Reading</th>
        <th style="width:45%;">Day-Trading Interpretation</th>
      </tr>
    </thead>
    <tbody>
      ${techRows
        .map(
          (row) => `
        <tr>
          <td><strong>${esc(row.label)}</strong></td>
          <td class="mono">${esc(row.reading)}</td>
          <td>${esc(row.meaning)}</td>
        </tr>`,
        )
        .join("")}
    </tbody>
  </table>

  <div class="section-h">
    Why ${esc(pick.symbol)} Beat the Other ${Math.max(0, report.universeCount - 1)} Pairs (Top 10 Live Scanner Ranking)
    <span>Crypto + US Stocks + ETFs ranked by trend clarity, structure, momentum &amp; risk discipline</span>
  </div>
  <div class="chart-frame">${scannerSvg}</div>

  <div class="footer">
    <span>Data Provenance: ${esc(snapshot?.source.provider ?? report.dataMode.toUpperCase())} · Anti-repaint closed bars only</span>
    <span>Section 3 of 5 · Technical Breakdown &amp; Market Ranking</span>
  </div>
</section>

<!-- PAGE 3: 3-MODEL AI COUNCIL DEBATE & CONFIDENCE BREAKDOWN -->
<section class="page">
  <div class="masthead">
    <div class="brand">TAPE &amp; CHALK · <span>3-MODEL AI COUNCIL DEBATE &amp; CONFIDENCE</span></div>
    <div class="meta-right">Gemini Neon (XHigh) · Claude Opus 5.6 · GPT-6.3 Astra</div>
  </div>

  <div class="section-h">
    Confidence Calibration &amp; Risk-to-Reward Geometry
    <span>Individual model scores + calibrated combined confidence + visual payoff ladder</span>
  </div>
  <div class="chart-frame" style="border:none;">${councilSvg}</div>

  <div class="section-h">
    Round-by-Round Convergence Log
    <span>Blind Round 1 → Cross-Examination → Final Sign-Off</span>
  </div>
  <div class="rounds-row">${roundTimelineHtml}</div>

  <div class="section-h">
    Individual AI Model Technical &amp; Risk Theses
    <span>Independent family perspectives with zero hidden overrides</span>
  </div>
  ${seatCardsHtml}

  <div class="footer">
    <span>Calibration Formula: ${esc(trunc(consensus.confidenceBreakdown.formulaExplanation, 92))}</span>
    <span>Section 4 of 5 · 3-Model AI Council Debate</span>
  </div>
</section>

<!-- PAGE 4: ALL MODIFICATIONS, DISSENT & STEP-BY-STEP EXECUTION PLAYBOOK -->
<section class="page">
  <div class="masthead">
    <div class="brand">TAPE &amp; CHALK · <span>EXECUTION PLAYBOOK &amp; ALL COUNCIL MODIFICATIONS</span></div>
    <div class="meta-right">${dedupedMods.length} Modifications Logged · ${esc(pick.symbol)} ${esc(pick.direction)}</div>
  </div>

  <div class="dissent-box">
    <div class="callout-title" style="color:#B91C1C;">Primary Counter-Risk / Strongest Dissent (Do Not Ignore)</div>
    <p class="callout-body">${esc(consensus.strongestDissent)}</p>
  </div>

  <div class="section-h">
    Step-by-Step Day-Trading Execution Playbook (Worked $10,000 Reference Example)
    <span>Risk-first intraday execution workflow</span>
  </div>
  <div class="playbook-grid">
    <div class="play-card">
      <div class="play-step">1. Pre-Entry Validation Gate</div>
      <p class="play-text">${esc(triggerText)} Verify live bid-ask spread is tight, no sudden macro shock candle just hit, and price has NOT already breached ${esc(pick.invalidationLevel)}.</p>
    </div>
    <div class="play-card">
      <div class="play-step">2. Position Sizing Formula ($10,000 Example)</div>
      <p class="play-text">At <strong>${(riskPct * 100).toFixed(2)}% max risk</strong> ($${dollarRisk.toFixed(2)} max loss) with $${formatPrice(perUnitRisk)} entry-to-stop distance: <strong>~${cappedUnits >= 10 ? cappedUnits.toFixed(1) : cappedUnits.toFixed(3)} units</strong> (~$${notionalUsed.toFixed(0)} notional, capped ≤25% equity). Always adjust to your own account size.</p>
    </div>
    <div class="play-card">
      <div class="play-step">3. Profit Taking &amp; Breakeven Lock</div>
      <p class="play-text">Scale out <strong>40%–50% at TP1 (${esc(displayTp1)})</strong> to bank realized intraday R, then move the hard stop to entry breakeven and trail the remainder toward <strong>TP2 (${esc(displayTp2)})</strong>.</p>
    </div>
    <div class="play-card">
      <div class="play-step">4. Hard Invalidation &amp; Intraday Time-Stop</div>
      <p class="play-text">Honor <strong>${esc(pick.invalidationLevel)}</strong> immediately without widening or averaging down. ${esc(timeStopText)}</p>
    </div>
  </div>

  <div class="section-h">
    Complete Log of Council Modifications Agreed (${dedupedMods.length})
    <span>Every tightening rule, sizing cap, entry discipline &amp; exit condition from the debate</span>
  </div>
  <table class="metrics">
    <thead>
      <tr>
        <th style="width:5%;">#</th>
        <th style="width:15%;">Category</th>
        <th style="width:12%;">Proposer</th>
        <th style="width:11%;">Status</th>
        <th style="width:57%;">Modification &amp; Rule</th>
      </tr>
    </thead>
    <tbody>
      ${modRowsHtml}
    </tbody>
  </table>

  <div class="footer-flow">
    <span>${esc(consensus.disclaimer)}</span>
    <span>Final Section · Execution Playbook &amp; Full Modification Audit</span>
  </div>
</section>

</body>
</html>`;
}

export function resolveHeadlessBrowserBin(env: Record<string, string | undefined> = process.env): string | null {
  const fromEnv = env.COUNCIL_PDF_BROWSER?.trim();
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;

  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

export function runBrowserCommand(browserBin: string, args: string[], timeoutMs = 45_000): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    const child = spawn(browserBin, args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stderr = "";
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
      resolve({ ok: false, error: `Headless browser timed out after ${timeoutMs}ms` });
    }, timeoutMs);

    child.stderr.on("data", (d) => {
      stderr += d.toString("utf8");
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ ok: false, error: err.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ ok: true });
      else resolve({ ok: false, error: `Browser exited ${code}: ${stderr.slice(0, 240)}` });
    });
  });
}

/**
 * Renders the 5-section Day-Trading Technical Analysis PDF (`latest.pdf` + `history/<runId>.pdf`)
 * and inline Hero Chart PNG (`latest-chart.png`) via headless Chrome/Edge.
 */
export async function renderCouncilVisualArtifacts(params: {
  report: CouncilReport;
  snapshot: AnalysisSnapshot | null;
  scanSummary?: MarketScanSummary | null;
  outputDir: string;
  siteUrl?: string;
}): Promise<PdfRenderResult> {
  const { report, snapshot, scanSummary, outputDir, siteUrl } = params;
  fs.mkdirSync(outputDir, { recursive: true });
  const historyDir = path.join(outputDir, "history");
  fs.mkdirSync(historyDir, { recursive: true });

  const html = buildCouncilPdfHtml({ report, snapshot, scanSummary, siteUrl });
  const htmlPath = path.join(outputDir, "latest-dossier.html");
  const pdfPath = path.join(outputDir, "latest.pdf");
  fs.writeFileSync(htmlPath, html, "utf8");

  const browserBin = resolveHeadlessBrowserBin();
  if (!browserBin) {
    return {
      ok: false,
      htmlPath,
      error: "No headless Chrome/Edge binary found to render PDF. Set COUNCIL_PDF_BROWSER env var.",
    };
  }

  const fileUrl = pathToFileURL(htmlPath).href;
  const freshPdf = path.resolve(outputDir, "render-" + process.pid + ".pdf");
  fs.rmSync(freshPdf, { force: true });
  const pdfRes = await runBrowserCommand(browserBin, [
    "--headless=new",
    "--disable-gpu",
    "--disable-extensions",
    "--no-sandbox",
    "--no-pdf-header-footer",
    `--print-to-pdf=${freshPdf}`,
    fileUrl,
  ]);

  if (!pdfRes.ok || !fs.existsSync(freshPdf) || !fs.statSync(freshPdf).size) {
    return {
      ok: false,
      htmlPath,
      error: `PDF render failed: ${pdfRes.error ?? "output PDF missing"}`,
    };
  }

  fs.renameSync(freshPdf, pdfPath);
  const pdfBytes = fs.statSync(pdfPath).size;
  const safeRunId = report.runId.replace(/[^a-zA-Z0-9_-]/g, "_");
  try {
    fs.copyFileSync(pdfPath, path.join(historyDir, `${safeRunId}.pdf`));
  } catch {
    // non-fatal archive copy error
  }

  // Also render a crisp inline PNG Hero Chart Card for Slack preview if snapshot bars are available
  let chartPngPath: string | undefined;
  let chartPngBytes: number | undefined;
  if (snapshot) {
    const chartHtmlPath = path.join(outputDir, "latest-chart.html");
    const targetPngPath = path.join(outputDir, "latest-chart.png");
    fs.writeFileSync(chartHtmlPath, buildHeroChartCardHtml({ report, snapshot }), "utf8");
    const pngRes = await runBrowserCommand(browserBin, [
      "--headless=new",
      "--disable-gpu",
      "--disable-extensions",
      "--no-sandbox",
      "--window-size=1400,920",
      `--screenshot=${targetPngPath}`,
      pathToFileURL(chartHtmlPath).href,
    ]);
    if (pngRes.ok && fs.existsSync(targetPngPath)) {
      chartPngPath = targetPngPath;
      chartPngBytes = fs.statSync(targetPngPath).size;
    }
  }

  return {
    ok: true,
    pdfPath,
    pdfBytes,
    chartPngPath,
    chartPngBytes,
    htmlPath,
  };
}
