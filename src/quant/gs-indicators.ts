import type {
  Bar,
  BollingerSeries,
  IndicatorSeries,
  MacdSeries,
  RsiSeries,
} from "./types";

const REL_EPS = 1e-12;

export function mean(values: number[]): number {
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return sum / values.length;
}

export function sampleStd(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  const m = mean(values);
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const d = values[i] - m;
    sq += d * d;
  }
  return Math.sqrt(sq / (n - 1));
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? 0.5 * (sorted[mid - 1] + sorted[mid]) : sorted[mid];
}

/** Simple Moving Average (strict full-window warmup; never min_periods=1). */
export function sma(values: number[], w: number): Array<number | null> {
  const n = values.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (w < 1 || n < w) return out;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += values[i];
    if (i >= w) sum -= values[i - w];
    if (i >= w - 1) out[i] = sum / w;
  }
  return out;
}

/** SMA-seeded Exponential Moving Average with alpha = 2 / (span + 1). */
export function ema(values: number[], span: number): Array<number | null> {
  const n = values.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (span < 1 || n < span) return out;
  const alpha = 2 / (span + 1);
  let seedSum = 0;
  for (let i = 0; i < span; i++) seedSum += values[i];
  let prev = seedSum / span;
  out[span - 1] = prev;
  for (let i = span; i < n; i++) {
    prev = alpha * values[i] + (1 - alpha) * prev;
    out[i] = prev;
  }
  return out;
}

/** Wilder Smoothed Moving Average (matching GS-Quant `smoothed_moving_average`). */
export function wilderSmma(values: number[], w: number): Array<number | null> {
  const n = values.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (w < 1 || n < w) return out;
  let seedSum = 0;
  for (let i = 0; i < w; i++) seedSum += values[i];
  let prev = seedSum / w;
  out[w - 1] = prev;
  for (let i = w; i < n; i++) {
    prev = ((w - 1) * prev + values[i]) / w;
    out[i] = prev;
  }
  return out;
}

/**
 * Wilder RSI (GS-Quant `relative_strength_index` with flat-market deviation documented):
 * - avgLoss === 0 && avgGain > 0 => 100
 * - avgGain === 0 && avgLoss > 0 => 0
 * - avgGain === 0 && avgLoss === 0 => 50 (flatFlags[i] = true)
 */
export function wilderRsi(closes: number[], w = 14): RsiSeries {
  const n = closes.length;
  const values: Array<number | null> = new Array(n).fill(null);
  const flatFlags: boolean[] = new Array(n).fill(false);
  if (w < 1 || n <= w) return { values, flatFlags };

  const gains: number[] = new Array(n - 1);
  const losses: number[] = new Array(n - 1);
  for (let i = 1; i < n; i++) {
    const d = closes[i] - closes[i - 1];
    gains[i - 1] = d > 0 ? d : 0;
    losses[i - 1] = d < 0 ? -d : 0;
  }

  const avgG = wilderSmma(gains, w);
  const avgL = wilderSmma(losses, w);

  for (let i = w - 1; i < n - 1; i++) {
    const g = avgG[i];
    const l = avgL[i];
    if (g === null || l === null) continue;
    const scale = Math.max(Math.abs(closes[i + 1]), 1e-30);
    if (g <= REL_EPS * scale && l <= REL_EPS * scale) {
      values[i + 1] = 50;
      flatFlags[i + 1] = true;
    } else if (l === 0) {
      values[i + 1] = 100;
    } else if (g === 0) {
      values[i + 1] = 0;
    } else {
      const rs = g / l;
      values[i + 1] = 100 - 100 / (1 + rs);
    }
  }

  return { values, flatFlags };
}

/** Bollinger Bands (GS-Quant ddof=1 contract) + Bandwidth + %B + trailing Bandwidth Percentile. */
export function bollingerBands(
  closes: number[],
  w = 20,
  k = 2,
  percentileWindow = 60,
): BollingerSeries {
  const n = closes.length;
  const middle = sma(closes, w);
  const upper: Array<number | null> = new Array(n).fill(null);
  const lower: Array<number | null> = new Array(n).fill(null);
  const bandwidth: Array<number | null> = new Array(n).fill(null);
  const percentB: Array<number | null> = new Array(n).fill(null);
  const bandwidthPercentile: Array<number | null> = new Array(n).fill(null);

  for (let i = w - 1; i < n; i++) {
    const slice = closes.slice(i - w + 1, i + 1);
    const m = middle[i] as number;
    const s = sampleStd(slice);
    const u = m + k * s;
    const lo = m - k * s;
    upper[i] = u;
    lower[i] = lo;
    const spread = u - lo;
    bandwidth[i] = m !== 0 ? spread / m : null;
    percentB[i] = spread > REL_EPS * Math.abs(m) ? (closes[i] - lo) / spread : null;
  }

  // Strictly causal trailing bandwidth percentile
  for (let i = w - 1; i < n; i++) {
    const cur = bandwidth[i];
    if (cur === null) continue;
    const start = Math.max(w - 1, i - percentileWindow + 1);
    const hist: number[] = [];
    for (let j = start; j <= i; j++) {
      const v = bandwidth[j];
      if (v !== null) hist.push(v);
    }
    if (hist.length >= 10) {
      let belowOrEqual = 0;
      for (const h of hist) if (h <= cur) belowOrEqual++;
      bandwidthPercentile[i] = (belowOrEqual / hist.length) * 100;
    }
  }

  return { middle, upper, lower, bandwidth, percentB, bandwidthPercentile };
}

/** MACD (12, 26, 9) using SMA-seeded EMAs. */
export function macd(closes: number[], fast = 12, slow = 26, signal = 9): MacdSeries {
  const n = closes.length;
  const ef = ema(closes, fast);
  const es = ema(closes, slow);
  const line: Array<number | null> = new Array(n).fill(null);
  const sig: Array<number | null> = new Array(n).fill(null);
  const hist: Array<number | null> = new Array(n).fill(null);

  const validVals: number[] = [];
  const validIdx: number[] = [];
  for (let i = 0; i < n; i++) {
    if (ef[i] !== null && es[i] !== null) {
      const v = (ef[i] as number) - (es[i] as number);
      line[i] = v;
      validVals.push(v);
      validIdx.push(i);
    }
  }

  if (validVals.length >= signal) {
    const sigEma = ema(validVals, signal);
    for (let k = 0; k < validIdx.length; k++) {
      const idx = validIdx[k];
      if (sigEma[k] !== null && line[idx] !== null) {
        sig[idx] = sigEma[k];
        hist[idx] = (line[idx] as number) - (sigEma[k] as number);
      }
    }
  }

  return { line, signal: sig, histogram: hist };
}

/** Wilder Average True Range (ATR). */
export function atr(bars: Bar[], w = 14): Array<number | null> {
  const n = bars.length;
  if (n < w + 1) return new Array(n).fill(null);
  const trs: number[] = new Array(n - 1);
  for (let i = 1; i < n; i++) {
    const h = bars[i].high;
    const l = bars[i].low;
    const pc = bars[i - 1].close;
    trs[i - 1] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
  }
  return [null, ...wilderSmma(trs, w)];
}

export function simpleReturns(closes: number[]): Array<number | null> {
  const out: Array<number | null> = new Array(closes.length).fill(null);
  for (let i = 1; i < closes.length; i++) {
    out[i] = closes[i] / closes[i - 1] - 1;
  }
  return out;
}

export function logReturns(closes: number[]): Array<number | null> {
  const out: Array<number | null> = new Array(closes.length).fill(null);
  for (let i = 1; i < closes.length; i++) {
    out[i] = Math.log(closes[i] / closes[i - 1]);
  }
  return out;
}

/** Annualized realized volatility of log returns (ddof=1), explicit annualization factor required. */
export function realizedVolatility(
  closes: number[],
  w: number,
  annualizationFactor: number,
): Array<number | null> {
  const n = closes.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (w < 2 || n <= w) return out;
  const lr = logReturns(closes);
  const scale = Math.sqrt(annualizationFactor);
  for (let i = w; i < n; i++) {
    const win: number[] = [];
    for (let j = i - w + 1; j <= i; j++) {
      win.push(lr[j] as number);
    }
    out[i] = sampleStd(win) * scale;
  }
  return out;
}

/** Causal RiskMetrics / GS-Quant style EWMA Volatility (beta decay, e.g. 0.94). */
export function ewmaVolatility(
  closes: number[],
  annualizationFactor: number,
  beta = 0.94,
  warmup = 20,
): Array<number | null> {
  const n = closes.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (n <= warmup) return out;
  const lr = logReturns(closes);
  const seedSlice: number[] = [];
  for (let i = 1; i <= warmup; i++) seedSlice.push(lr[i] as number);
  let variance = sampleStd(seedSlice) ** 2;
  const scale = Math.sqrt(annualizationFactor);
  out[warmup] = Math.sqrt(variance) * scale;
  for (let i = warmup + 1; i < n; i++) {
    const r = lr[i] as number;
    variance = beta * variance + (1 - beta) * r * r;
    out[i] = Math.sqrt(variance) * scale;
  }
  return out;
}

/** Strictly causal trailing Z-Score (null on constant window via relative epsilon). */
export function rollingZScore(values: number[], w = 20): Array<number | null> {
  const n = values.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (w < 2 || n < w) return out;
  for (let i = w - 1; i < n; i++) {
    const slice = values.slice(i - w + 1, i + 1);
    const m = mean(slice);
    const s = sampleStd(slice);
    const scale = Math.max(Math.abs(m), 1e-30);
    out[i] = s <= REL_EPS * scale ? null : (values[i] - m) / s;
  }
  return out;
}

/** Strictly causal trailing Robust Z-Score using 1.4826 * MAD (Qlib RobustZScoreNorm, leak-free). */
export function rollingRobustZScore(values: number[], w = 20): Array<number | null> {
  const n = values.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (w < 2 || n < w) return out;
  for (let i = w - 1; i < n; i++) {
    const slice = values.slice(i - w + 1, i + 1);
    const med = median(slice);
    const absDevs = slice.map((v) => Math.abs(v - med));
    const mad = median(absDevs) * 1.4826;
    const scale = Math.max(Math.abs(med), 1e-30);
    out[i] = mad <= REL_EPS * scale ? null : (values[i] - med) / mad;
  }
  return out;
}

/** Strictly causal rolling Winsorize (fixes GS-Quant full-sample lookahead). */
export function rollingWinsorize(
  values: Array<number | null>,
  w = 20,
  limitSigma = 2.5,
): Array<number | null> {
  const n = values.length;
  const out: Array<number | null> = new Array(n).fill(null);
  for (let i = w - 1; i < n; i++) {
    const cur = values[i];
    if (cur === null) continue;
    const slice: number[] = [];
    for (let j = i - w + 1; j <= i; j++) {
      const v = values[j];
      if (v !== null) slice.push(v);
    }
    if (slice.length < w) continue;
    const m = mean(slice);
    const s = sampleStd(slice);
    if (s <= REL_EPS * Math.max(Math.abs(m), 1e-30)) {
      out[i] = cur;
    } else {
      const hi = m + limitSigma * s;
      const lo = m - limitSigma * s;
      out[i] = Math.min(hi, Math.max(lo, cur));
    }
  }
  return out;
}

/** Master Seam 2a runner computing all GS-Quant technical & statistical series causally. */
export function computeIndicators(bars: Bar[], annualizationFactor: number): IndicatorSeries {
  const closes = bars.map((b) => b.close);
  const returnsSimple = simpleReturns(closes);
  const returnsLog = logReturns(closes);
  return {
    sma20: sma(closes, 20),
    sma50: sma(closes, 50),
    sma200: sma(closes, 200),
    ema12: ema(closes, 12),
    ema26: ema(closes, 26),
    rsi14: wilderRsi(closes, 14),
    bollinger20: bollingerBands(closes, 20, 2),
    macd: macd(closes, 12, 26, 9),
    atr14: atr(bars, 14),
    returnsSimple,
    returnsLog,
    realizedVol20: realizedVolatility(closes, 20, annualizationFactor),
    realizedVol60: realizedVolatility(closes, 60, annualizationFactor),
    ewmaVol: ewmaVolatility(closes, annualizationFactor, 0.94, 20),
    zscore20: rollingZScore(closes, 20),
    robustZscore20: rollingRobustZScore(closes, 20),
    winsorizedReturns20: rollingWinsorize(returnsSimple, 20, 2.5),
  };
}
