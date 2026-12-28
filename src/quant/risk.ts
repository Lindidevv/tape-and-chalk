import { ewmaVolatility, logReturns, mean, sampleStd, simpleReturns } from "./gs-indicators";
import type { Bar, RiskSummary } from "./types";

const REL_EPS = 1e-12;

export interface DrawdownResult {
  underwaterSeries: number[];
  maxDrawdown: number; // <= 0
  currentDrawdown: number; // <= 0
  requiredRecovery: number; // >= 0 (gain needed to recover from maxDrawdown)
}

export function computeDrawdownSeries(equityOrPrices: number[]): DrawdownResult {
  if (equityOrPrices.length === 0) {
    return { underwaterSeries: [], maxDrawdown: 0, currentDrawdown: 0, requiredRecovery: 0 };
  }
  const underwaterSeries: number[] = new Array(equityOrPrices.length);
  let peak = equityOrPrices[0];
  let maxDrawdown = 0;
  for (let i = 0; i < equityOrPrices.length; i++) {
    const v = equityOrPrices[i];
    if (v > peak) peak = v;
    const dd = peak > 0 ? v / peak - 1 : 0;
    underwaterSeries[i] = dd;
    if (dd < maxDrawdown) maxDrawdown = dd;
  }
  const currentDrawdown = underwaterSeries[underwaterSeries.length - 1];
  const requiredRecovery = maxDrawdown <= -0.999999 ? Infinity : 1 / (1 + maxDrawdown) - 1;
  return { underwaterSeries, maxDrawdown, currentDrawdown, requiredRecovery };
}

/**
 * Computes Beta and Pearson Correlation vs a benchmark by FIRST joining on shared
 * UTC date keys (day buckets) and THEN computing returns on aligned dates.
 * Prevents equity-weekend vs 24/7 crypto misalignment bugs.
 */
export function computeAlignedBetaCorrelation(
  assetBars: Bar[],
  benchmarkBars: Bar[],
): { beta: number | null; correlation: number | null; alignedObs: number } {
  const dayKey = (ts: number) => Math.floor(ts / 86_400_000);
  const benchMap = new Map<number, number>();
  for (const b of benchmarkBars) {
    benchMap.set(dayKey(b.timestamp), b.close);
  }

  const alignedAsset: number[] = [];
  const alignedBench: number[] = [];
  for (const a of assetBars) {
    const bc = benchMap.get(dayKey(a.timestamp));
    if (bc !== undefined) {
      alignedAsset.push(a.close);
      alignedBench.push(bc);
    }
  }

  if (alignedAsset.length < 4) {
    return { beta: null, correlation: null, alignedObs: alignedAsset.length };
  }

  const ra: number[] = [];
  const rb: number[] = [];
  for (let i = 1; i < alignedAsset.length; i++) {
    ra.push(alignedAsset[i] / alignedAsset[i - 1] - 1);
    rb.push(alignedBench[i] / alignedBench[i - 1] - 1);
  }

  const ma = mean(ra);
  const mb = mean(rb);
  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < ra.length; i++) {
    const da = ra[i] - ma;
    const db = rb[i] - mb;
    cov += da * db;
    varA += da * da;
    varB += db * db;
  }

  if (varB <= REL_EPS * Math.max(1, ra.length) * 1e-12) {
    return { beta: null, correlation: null, alignedObs: ra.length };
  }
  const beta = cov / varB;
  const correlation =
    varA <= REL_EPS * Math.max(1, ra.length) * 1e-12
      ? null
      : Math.max(-1, Math.min(1, cov / Math.sqrt(varA * varB)));

  return { beta, correlation, alignedObs: ra.length };
}

export interface RiskOptions {
  annualizationFactor: number;
  riskFreeRateAnnual: number;
  benchmarkBars?: Bar[];
  benchmarkSymbol: string;
}

export function computeRiskSummary(bars: Bar[], options: RiskOptions): RiskSummary {
  const closes = bars.map((b) => b.close);
  const dd = computeDrawdownSeries(closes);
  const n = bars.length;

  if (n < 3) {
    return {
      annualizedReturnCompound: null,
      annualizedReturnArithmetic: null,
      annualizedVolatility: null,
      ewmaVolatility: null,
      maxDrawdown: dd.maxDrawdown,
      requiredRecovery: dd.requiredRecovery,
      currentDrawdown: dd.currentDrawdown,
      sharpeRatio: null,
      sortinoRatio: null,
      betaVsBenchmark: null,
      correlationVsBenchmark: null,
      benchmarkSymbol: options.benchmarkSymbol,
      underwaterSeries: dd.underwaterSeries,
      sampleBars: n,
    };
  }

  const sr = simpleReturns(closes).slice(1) as number[];
  const lr = logReturns(closes).slice(1) as number[];
  const A = options.annualizationFactor;

  const totalGrowth = closes[n - 1] / closes[0];
  const annualizedReturnCompound = totalGrowth > 0 ? Math.pow(totalGrowth, A / sr.length) - 1 : null;
  const annualizedReturnArithmetic = mean(sr) * A;
  const volLog = sampleStd(lr) * Math.sqrt(A);

  const rfPeriodic = Math.pow(1 + options.riskFreeRateAnnual, 1 / A) - 1;
  const excess = sr.map((r) => r - rfPeriodic);
  const excessMean = mean(excess);
  const excessStd = sampleStd(excess);
  const sharpeRatio = excessStd > REL_EPS ? (excessMean / excessStd) * Math.sqrt(A) : null;

  // Sortino using downside deviation against rfPeriodic
  let downSq = 0;
  for (const e of excess) {
    if (e < 0) downSq += e * e;
  }
  const downDev = Math.sqrt(downSq / excess.length);
  const sortinoRatio = downDev > REL_EPS ? (excessMean / downDev) * Math.sqrt(A) : null;

  const ewmaSeries = ewmaVolatility(closes, A, 0.94, Math.min(20, Math.max(2, n - 2)));
  const ewmaVol = ewmaSeries[ewmaSeries.length - 1];

  const aligned =
    options.benchmarkBars && options.benchmarkBars.length >= 4
      ? computeAlignedBetaCorrelation(bars, options.benchmarkBars)
      : { beta: null, correlation: null };

  return {
    annualizedReturnCompound,
    annualizedReturnArithmetic,
    annualizedVolatility: volLog,
    ewmaVolatility: ewmaVol,
    maxDrawdown: dd.maxDrawdown,
    requiredRecovery: dd.requiredRecovery,
    currentDrawdown: dd.currentDrawdown,
    sharpeRatio,
    sortinoRatio,
    betaVsBenchmark: aligned.beta,
    correlationVsBenchmark: aligned.correlation,
    benchmarkSymbol: options.benchmarkSymbol,
    underwaterSeries: dd.underwaterSeries,
    sampleBars: n,
  };
}
