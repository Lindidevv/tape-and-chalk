import { mean, sampleStd, sma } from "./gs-indicators";
import type { Bar, KbarFactors, OlsWindowSeries, QlibFactorSeries } from "./types";

const REL_EPS = 1e-12;

/**
 * Alpha158 K-bar candle geometry (microsoft/qlib `Alpha158DL`).
 * Fixes division-by-zero cleanly using relative tolerance so sub-cent coins remain accurate.
 */
export function computeKbarFactors(bars: Bar[]): KbarFactors {
  const n = bars.length;
  const kmid: number[] = new Array(n);
  const klen: number[] = new Array(n);
  const kmid2: Array<number | null> = new Array(n);
  const kup: number[] = new Array(n);
  const kup2: Array<number | null> = new Array(n);
  const klow: number[] = new Array(n);
  const klow2: Array<number | null> = new Array(n);
  const ksft: number[] = new Array(n);
  const ksft2: Array<number | null> = new Array(n);

  for (let i = 0; i < n; i++) {
    const { open: o, high: h, low: l, close: c } = bars[i];
    const range = h - l;
    const isZeroRange = range <= REL_EPS * Math.max(Math.abs(o), 1e-30);
    const upperBody = Math.max(o, c);
    const lowerBody = Math.min(o, c);

    kmid[i] = (c - o) / o;
    klen[i] = range / o;
    kmid2[i] = isZeroRange ? null : (c - o) / range;

    kup[i] = (h - upperBody) / o;
    kup2[i] = isZeroRange ? null : (h - upperBody) / range;

    klow[i] = (lowerBody - l) / o;
    klow2[i] = isZeroRange ? null : (lowerBody - l) / range;

    ksft[i] = (2 * c - h - l) / o;
    ksft2[i] = isZeroRange ? null : (2 * c - h - l) / range;
  }

  return { kmid, klen, kmid2, kup, kup2, klow, klow2, ksft, ksft2 };
}

/**
 * Rolling OLS regression across time indices [0..w-1] (Qlib BETA / RSQR / RESI).
 * Uses relative standard deviation guard instead of Qlib's absolute 2e-5 so sub-cent tokens work.
 */
export function olsRolling(closes: number[], w: number): OlsWindowSeries {
  const n = closes.length;
  const beta: Array<number | null> = new Array(n).fill(null);
  const rawSlope: Array<number | null> = new Array(n).fill(null);
  const intercept: Array<number | null> = new Array(n).fill(null);
  const rsqr: Array<number | null> = new Array(n).fill(null);
  const resi: Array<number | null> = new Array(n).fill(null);
  const fitted: Array<number | null> = new Array(n).fill(null);

  if (w < 2 || n < w) return { beta, rawSlope, intercept, rsqr, resi, fitted };

  const xMean = (w - 1) / 2;
  let sxx = 0;
  for (let j = 0; j < w; j++) {
    const dx = j - xMean;
    sxx += dx * dx;
  }

  for (let i = w - 1; i < n; i++) {
    const cLast = closes[i];
    let ySum = 0;
    let absSum = 0;
    for (let j = 0; j < w; j++) {
      const y = closes[i - w + 1 + j];
      ySum += y;
      absSum += Math.abs(y);
    }
    const yMean = ySum / w;
    const meanAbs = absSum / w;

    let syy = 0;
    let sxy = 0;
    for (let j = 0; j < w; j++) {
      const dy = closes[i - w + 1 + j] - yMean;
      syy += dy * dy;
      sxy += (j - xMean) * dy;
    }

    const yStdPop = Math.sqrt(syy / w);
    if (yStdPop <= REL_EPS * Math.max(meanAbs, 1e-30)) {
      beta[i] = 0;
      rawSlope[i] = 0;
      intercept[i] = yMean;
      rsqr[i] = null; // undefined on flat price
      resi[i] = 0;
      fitted[i] = yMean;
      continue;
    }

    const slope = sxy / sxx;
    const b0 = yMean - slope * xMean;
    const yHatLast = b0 + slope * (w - 1);
    const r = sxy / Math.sqrt(sxx * syy);
    const r2 = Math.min(1, Math.max(0, r * r));

    beta[i] = slope / cLast;
    rawSlope[i] = slope;
    intercept[i] = b0;
    rsqr[i] = r2;
    resi[i] = (cLast - yHatLast) / cLast;
    fitted[i] = yHatLast;
  }

  return { beta, rawSlope, intercept, rsqr, resi, fitted };
}

function conventionalRoc(closes: number[], d: number): Array<number | null> {
  const n = closes.length;
  const out: Array<number | null> = new Array(n).fill(null);
  for (let i = d; i < n; i++) {
    out[i] = closes[i] / closes[i - d] - 1;
  }
  return out;
}

function qlibRoc(closes: number[], d: number): Array<number | null> {
  const n = closes.length;
  const out: Array<number | null> = new Array(n).fill(null);
  for (let i = d; i < n; i++) {
    out[i] = closes[i - d] / closes[i];
  }
  return out;
}

function maDistance(closes: number[], w: number): Array<number | null> {
  const m = sma(closes, w);
  return closes.map((c, i) => (m[i] === null ? null : c / (m[i] as number) - 1));
}

function normalizedRollingStd(closes: number[], w: number): Array<number | null> {
  const n = closes.length;
  const out: Array<number | null> = new Array(n).fill(null);
  for (let i = w - 1; i < n; i++) {
    out[i] = sampleStd(closes.slice(i - w + 1, i + 1)) / closes[i];
  }
  return out;
}

function rsvRolling(bars: Bar[], w: number): Array<number | null> {
  const n = bars.length;
  const out: Array<number | null> = new Array(n).fill(null);
  for (let i = w - 1; i < n; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - w + 1; j <= i; j++) {
      if (bars[j].high > hi) hi = bars[j].high;
      if (bars[j].low < lo) lo = bars[j].low;
    }
    const span = hi - lo;
    out[i] = span <= REL_EPS * Math.max(Math.abs(bars[i].close), 1e-30) ? null : (bars[i].close - lo) / span;
  }
  return out;
}

function imaxIminRolling(bars: Bar[], w: number): { imax: Array<number | null>; imin: Array<number | null> } {
  const n = bars.length;
  const imax: Array<number | null> = new Array(n).fill(null);
  const imin: Array<number | null> = new Array(n).fill(null);
  for (let i = w - 1; i < n; i++) {
    let hi = -Infinity;
    let hiPos = 0;
    let lo = Infinity;
    let loPos = 0;
    for (let j = 0; j < w; j++) {
      const b = bars[i - w + 1 + j];
      if (b.high >= hi) {
        hi = b.high;
        hiPos = j;
      }
      if (b.low <= lo) {
        lo = b.low;
        loPos = j;
      }
    }
    // 1.0 means extreme happened on current bar; 0.0 means extreme happened w-1 bars ago (Aroon-style recency)
    imax[i] = hiPos / (w - 1);
    imin[i] = loPos / (w - 1);
  }
  return { imax, imin };
}

function pearsonWindow(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 2) return null;
  const xm = mean(xs);
  const ym = mean(ys);
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  let absX = 0;
  let absY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - xm;
    const dy = ys[i] - ym;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
    absX += Math.abs(xs[i]);
    absY += Math.abs(ys[i]);
  }
  const stdX = Math.sqrt(sxx / n);
  const stdY = Math.sqrt(syy / n);
  if (stdX <= REL_EPS * Math.max(absX / n, 1e-30) || stdY <= REL_EPS * Math.max(absY / n, 1e-30)) {
    return null;
  }
  return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
}

function rollingCorr(a: Array<number | null>, b: Array<number | null>, w: number): Array<number | null> {
  const n = a.length;
  const out: Array<number | null> = new Array(n).fill(null);
  for (let i = w - 1; i < n; i++) {
    const xs: number[] = [];
    const ys: number[] = [];
    let ok = true;
    for (let j = i - w + 1; j <= i; j++) {
      if (a[j] === null || b[j] === null) {
        ok = false;
        break;
      }
      xs.push(a[j] as number);
      ys.push(b[j] as number);
    }
    if (ok) out[i] = pearsonWindow(xs, ys);
  }
  return out;
}

/** Master Seam 2b runner computing curated Qlib Alpha158 interpretable quant factors. */
export function computeQlibFactors(bars: Bar[]): QlibFactorSeries {
  const closes = bars.map((b) => b.close);
  const logVols = bars.map((b) => Math.log(b.volume + 1));
  const priceChanges: Array<number | null> = bars.map((b, i) =>
    i === 0 ? null : b.close / bars[i - 1].close - 1,
  );
  const volChanges: Array<number | null> = bars.map((b, i) =>
    i === 0 ? null : Math.log((b.volume + 1) / (bars[i - 1].volume + 1)),
  );
  const { imax: imax20, imin: imin20 } = imaxIminRolling(bars, 20);

  return {
    kbar: computeKbarFactors(bars),
    roc5: conventionalRoc(closes, 5),
    roc20: conventionalRoc(closes, 20),
    roc60: conventionalRoc(closes, 60),
    qlibRoc20: qlibRoc(closes, 20),
    maDist20: maDistance(closes, 20),
    maDist60: maDistance(closes, 60),
    std20: normalizedRollingStd(closes, 20),
    std60: normalizedRollingStd(closes, 60),
    ols20: olsRolling(closes, 20),
    ols60: olsRolling(closes, 60),
    rsv14: rsvRolling(bars, 14),
    rsv20: rsvRolling(bars, 20),
    imax20,
    imin20,
    corr20: rollingCorr(closes, logVols, 20),
    cord20: rollingCorr(priceChanges, volChanges, 20),
  };
}
