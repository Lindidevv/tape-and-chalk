import type { Bar, Interval } from "./types";

export interface IntradaySeries {
  ema9: Array<number | null>;
  ema21: Array<number | null>;
  vwap: Array<number | null>;
  rvol20: Array<number | null>;
  sessionStartIndex: number;
  sessionHigh: number;
  sessionLow: number;
  sessionVwap: number | null;
}

/**
 * Standard exponential moving average seeded with the first `period`-bar SMA.
 */
export function computeEmaSeries(values: number[], period: number): Array<number | null> {
  const n = values.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (n < period || period <= 0) return out;

  let seedSum = 0;
  for (let i = 0; i < period; i++) {
    seedSum += values[i]!;
  }
  let ema = seedSum / period;
  out[period - 1] = ema;

  const k = 2 / (period + 1);
  for (let i = period; i < n; i++) {
    ema = values[i]! * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

/**
 * Computes session-anchored VWAP series across closed bars.
 * - For intraday intervals (`15m`, `1h`, `4h`), resets VWAP at each UTC calendar day boundary
 *   (or equity session gap > 6 hours).
 * - For daily/weekly intervals, computes a rolling 20-bar volume-weighted average price anchor.
 */
export function computeSessionVwapSeries(bars: Bar[], interval: Interval): {
  vwap: Array<number | null>;
  sessionStartIndex: number;
  sessionHigh: number;
  sessionLow: number;
} {
  const n = bars.length;
  const vwap: Array<number | null> = new Array(n).fill(null);
  if (n === 0) {
    return { vwap, sessionStartIndex: 0, sessionHigh: 0, sessionLow: 0 };
  }

  const isIntraday = interval === "15m" || interval === "1h" || interval === "4h";
  if (!isIntraday) {
    for (let i = 0; i < n; i++) {
      const start = Math.max(0, i - 19);
      let pv = 0;
      let vSum = 0;
      for (let j = start; j <= i; j++) {
        const b = bars[j]!;
        const tp = (b.high + b.low + b.close) / 3;
        const vol = Math.max(b.volume, 0);
        pv += tp * vol;
        vSum += vol;
      }
      vwap[i] = vSum > 0 ? pv / vSum : (bars[i]!.high + bars[i]!.low + bars[i]!.close) / 3;
    }
    const winStart = Math.max(0, n - 20);
    let hi = -Infinity;
    let lo = Infinity;
    for (let i = winStart; i < n; i++) {
      if (bars[i]!.high > hi) hi = bars[i]!.high;
      if (bars[i]!.low < lo) lo = bars[i]!.low;
    }
    return { vwap, sessionStartIndex: winStart, sessionHigh: hi, sessionLow: lo };
  }

  let cumPV = 0;
  let cumV = 0;
  let prevDay = "";
  let prevTs = bars[0]!.timestamp;
  let sessionStartIndex = 0;

  for (let i = 0; i < n; i++) {
    const b = bars[i]!;
    const dayKey = new Date(b.timestamp).toISOString().slice(0, 10);
    const gapHours = (b.timestamp - prevTs) / 3_600_000;
    const isNewSession = i === 0 || dayKey !== prevDay || gapHours > 6;
    if (isNewSession) {
      cumPV = 0;
      cumV = 0;
      sessionStartIndex = i;
    }
    const tp = (b.high + b.low + b.close) / 3;
    const vol = Math.max(b.volume, 0);
    cumPV += tp * vol;
    cumV += vol;
    vwap[i] = cumV > 0 ? cumPV / cumV : tp;
    prevDay = dayKey;
    prevTs = b.timestamp;
  }

  // If the brand-new UTC day only has 1-3 bars so far, widen the session H/L context to the last 24h window
  const rangeStart = n - sessionStartIndex < 4 ? Math.max(0, n - 20) : sessionStartIndex;
  let sessionHigh = -Infinity;
  let sessionLow = Infinity;
  for (let i = rangeStart; i < n; i++) {
    if (bars[i]!.high > sessionHigh) sessionHigh = bars[i]!.high;
    if (bars[i]!.low < sessionLow) sessionLow = bars[i]!.low;
  }
  if (!Number.isFinite(sessionHigh)) sessionHigh = bars[n - 1]!.high;
  if (!Number.isFinite(sessionLow)) sessionLow = bars[n - 1]!.low;

  return { vwap, sessionStartIndex, sessionHigh, sessionLow };
}

/**
 * Relative Volume (RVOL) = current bar volume / trailing 20-bar mean volume (excluding current bar).
 */
export function computeRelativeVolumeSeries(bars: Bar[], lookback = 20): Array<number | null> {
  const n = bars.length;
  const out: Array<number | null> = new Array(n).fill(null);
  for (let i = 1; i < n; i++) {
    const start = Math.max(0, i - lookback);
    let sum = 0;
    let count = 0;
    for (let j = start; j < i; j++) {
      sum += Math.max(0, bars[j]!.volume);
      count++;
    }
    const avg = count > 0 ? sum / count : 0;
    if (avg > 0 && bars[i]!.volume > 0) {
      out[i] = Number((bars[i]!.volume / avg).toFixed(2));
    }
  }
  return out;
}

export function computeIntradaySeries(bars: Bar[], interval: Interval): IntradaySeries {
  const closes = bars.map((b) => b.close);
  const ema9 = computeEmaSeries(closes, 9);
  const ema21 = computeEmaSeries(closes, 21);
  const { vwap, sessionStartIndex, sessionHigh, sessionLow } = computeSessionVwapSeries(bars, interval);
  const rvol20 = computeRelativeVolumeSeries(bars, 20);
  const sessionVwap = bars.length > 0 ? vwap[bars.length - 1] ?? null : null;

  return {
    ema9,
    ema21,
    vwap,
    rvol20,
    sessionStartIndex,
    sessionHigh,
    sessionLow,
    sessionVwap,
  };
}
