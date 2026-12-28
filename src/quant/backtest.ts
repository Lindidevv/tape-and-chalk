import { computeIndicators, mean, sampleStd } from "./gs-indicators";
import { computeQlibFactors } from "./qlib-alpha";
import { computeDrawdownSeries } from "./risk";
import type { Bar } from "./types";

export type StrategyId =
  | "linearity-breakout"
  | "bollinger-squeeze"
  | "residual-reversion"
  | "macd-trend-filter"
  | "custom";

export interface BacktestOptions {
  strategyId: StrategyId;
  customSignals?: number[]; // 1 = long, 0 = flat
  feeBps: number; // per one-way transaction
  slippageBps: number; // per one-way transaction
  annualizationFactor: number;
  foldsCount?: number;
}

export interface TradeRecord {
  entryBarIndex: number;
  exitBarIndex: number;
  entryTimestamp: number;
  exitTimestamp: number;
  entryPrice: number;
  exitPrice: number;
  grossReturn: number;
  netReturn: number;
  barsHeld: number;
}

export interface WalkForwardFold {
  foldIndex: number;
  startIndex: number;
  endIndex: number;
  startTimestamp: number;
  endTimestamp: number;
  strategyReturnCompound: number;
  buyAndHoldReturn: number;
  maxDrawdown: number;
  tradeCount: number;
  exposurePct: number;
}

export interface BacktestResult {
  strategyId: StrategyId;
  strategyName: string;
  ruleDescription: string;
  signals: number[]; // desired position decided at close[t], executed at open[t+1]
  equityCurveCompound: number[]; // starts at 1.0
  equityCurveArithmetic: number[]; // Qlib sum-mode cumulative curve starting at 1.0
  buyAndHoldCurve: number[]; // starts at 1.0
  underwaterCurve: number[];
  totalReturnCompound: number;
  totalReturnArithmetic: number;
  buyAndHoldReturn: number;
  maxDrawdown: number;
  sharpeRatio: number | null;
  exposurePct: number;
  turnoverTotal: number;
  tradeCount: number;
  winRate: number | null;
  trades: TradeRecord[];
  folds: WalkForwardFold[];
  icLabel: string;
  timeSeriesIc: number | null;
  timeSeriesRankIc: number | null;
  effectiveSampleSize: number;
  evidenceNote: string;
}

export const STRATEGY_CATALOG: Record<
  Exclude<StrategyId, "custom">,
  { name: string; description: string }
> = {
  "linearity-breakout": {
    name: "High-Linearity Range Breakout",
    description:
      "Long when close exceeds prior 20-bar highest high (excluding current bar), 20-bar OLS slope > 0, and R² > 0.40; exit when close falls below SMA(20).",
  },
  "bollinger-squeeze": {
    name: "Bollinger Compression Expansion",
    description:
      "Long when close breaks above upper Bollinger(20, 2) after bandwidth was below its trailing 35th percentile within the last 5 bars; exit below middle band.",
  },
  "residual-reversion": {
    name: "Uptrend Residual Pullback",
    description:
      "Long when 60-bar OLS slope > 0 (primary uptrend) while 20-bar residual drops below −2% and Wilder RSI(14) < 42; exit when RSI > 62 or residual turns positive.",
  },
  "macd-trend-filter": {
    name: "MACD Momentum + SMA(50) Filter",
    description:
      "Long when close > SMA(50) and MACD histogram > 0; flat when MACD histogram turns negative or close < SMA(50).",
  },
};

function generateStrategySignals(bars: Bar[], strategyId: Exclude<StrategyId, "custom">): number[] {
  const n = bars.length;
  const ind = computeIndicators(bars, 252);
  const q = computeQlibFactors(bars);
  const sig: number[] = new Array(n).fill(0);

  let inPos = 0;

  for (let t = 0; t < n; t++) {
    const c = bars[t].close;
    if (strategyId === "linearity-breakout") {
      if (t >= 20) {
        // Prior 20 completed bars strictly EXCLUDING current bar t
        let priorHigh = -Infinity;
        for (let j = t - 20; j < t; j++) {
          if (bars[j].high > priorHigh) priorHigh = bars[j].high;
        }
        const slope = q.ols20.beta[t];
        const r2 = q.ols20.rsqr[t];
        const ma20 = ind.sma20[t];
        if (!inPos && c > priorHigh && slope !== null && slope > 0 && r2 !== null && r2 > 0.4) {
          inPos = 1;
        } else if (inPos && ma20 !== null && c < ma20) {
          inPos = 0;
        }
      }
    } else if (strategyId === "bollinger-squeeze") {
      const upper = ind.bollinger20.upper[t];
      const mid = ind.bollinger20.middle[t];
      if (upper !== null && mid !== null) {
        let recentSqueeze = false;
        for (let j = Math.max(0, t - 5); j <= t; j++) {
          const pct = ind.bollinger20.bandwidthPercentile[j];
          if (pct !== null && pct <= 35) {
            recentSqueeze = true;
            break;
          }
        }
        if (!inPos && recentSqueeze && c > upper) {
          inPos = 1;
        } else if (inPos && c < mid) {
          inPos = 0;
        }
      }
    } else if (strategyId === "residual-reversion") {
      const slope60 = q.ols60.beta[t];
      const resi20 = q.ols20.resi[t];
      const rsi = ind.rsi14.values[t];
      if (slope60 !== null && resi20 !== null && rsi !== null) {
        if (!inPos && slope60 > 0 && resi20 < -0.02 && rsi < 42) {
          inPos = 1;
        } else if (inPos && (rsi > 62 || resi20 > 0.01 || slope60 < 0)) {
          inPos = 0;
        }
      }
    } else if (strategyId === "macd-trend-filter") {
      const sma50 = ind.sma50[t];
      const hist = ind.macd.histogram[t];
      if (sma50 !== null && hist !== null) {
        inPos = c > sma50 && hist > 0 ? 1 : 0;
      }
    }
    sig[t] = inPos;
  }

  return sig;
}

function rankArray(values: number[]): number[] {
  const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) j++;
    const avgRank = 0.5 * (i + j) + 1;
    for (let k = i; k <= j; k++) ranks[indexed[k].i] = avgRank;
    i = j + 1;
  }
  return ranks;
}

function pearson(xs: number[], ys: number[]): number | null {
  if (xs.length < 5) return null;
  const xm = mean(xs);
  const ym = mean(ys);
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < xs.length; i++) {
    const dx = xs[i] - xm;
    const dy = ys[i] - ym;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  if (sxx <= 1e-18 || syy <= 1e-18) return null;
  return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
}

/**
 * Seam 4: Leak-free walk-forward backtester.
 * Execution contract:
 * - Signal decided at close[t]
 * - Position changes execute at open[t+1]
 * - Bar-to-bar return while holding position pos[t] is open[t+2]/open[t+1] - 1 (exact next-open fill!)
 * - Both compounded (`product`) and Qlib arithmetic (`sum`) accumulation are returned
 */
export function runBacktest(bars: Bar[], options: BacktestOptions): BacktestResult {
  const n = bars.length;
  const costRate = (options.feeBps + options.slippageBps) / 10_000;
  const signals =
    options.strategyId === "custom"
      ? (options.customSignals ?? new Array(n).fill(0)).slice(0, n)
      : generateStrategySignals(bars, options.strategyId);

  const meta =
    options.strategyId === "custom"
      ? { name: "Custom Signal Schedule", description: "User-supplied causal position series." }
      : STRATEGY_CATALOG[options.strategyId];

  const equityCurveCompound: number[] = new Array(n).fill(1);
  const equityCurveArithmetic: number[] = new Array(n).fill(1);
  const buyAndHoldCurve: number[] = new Array(n).fill(1);
  const dailyNetReturns: number[] = [];

  let eqComp = 1;
  let eqArith = 1;
  let activePos = 0; // position active from open[t] -> open[t+1]
  let exposedBars = 0;
  let turnoverTotal = 0;

  const trades: TradeRecord[] = [];
  let openTrade: { entryBar: number; entryPrice: number; entryCostFactor: number } | null = null;

  for (let t = 0; t < n; t++) {
    buyAndHoldCurve[t] = bars[t].close / bars[0].close;

    if (t === 0) {
      equityCurveCompound[0] = 1;
      equityCurveArithmetic[0] = 1;
      continue;
    }

    // Desired position decided at close[t-1] takes effect at open[t]
    const targetPos = signals[t - 1] ?? 0;

    // 1. Realize PnL from open[t-1] -> open[t] on the position that was held during that interval
    let intervalReturn = 0;
    if (activePos === 1) {
      intervalReturn = bars[t].open / bars[t - 1].open - 1;
      exposedBars++;
    }

    // 2. Apply transition cost at open[t] if position changes
    const deltaPos = Math.abs(targetPos - activePos);
    const txCost = deltaPos * costRate;
    turnoverTotal += deltaPos;

    if (activePos === 0 && targetPos === 1) {
      openTrade = {
        entryBar: t,
        entryPrice: bars[t].open,
        entryCostFactor: 1 - costRate,
      };
    } else if (activePos === 1 && targetPos === 0 && openTrade) {
      const grossRet = bars[t].open / openTrade.entryPrice - 1;
      const netRet = (bars[t].open * (1 - costRate)) / (openTrade.entryPrice / openTrade.entryCostFactor) - 1;
      trades.push({
        entryBarIndex: openTrade.entryBar,
        exitBarIndex: t,
        entryTimestamp: bars[openTrade.entryBar].timestamp,
        exitTimestamp: bars[t].timestamp,
        entryPrice: openTrade.entryPrice,
        exitPrice: bars[t].open,
        grossReturn: grossRet,
        netReturn: netRet,
        barsHeld: t - openTrade.entryBar,
      });
      openTrade = null;
    }

    // Net return for bar t
    const netBarReturn = (1 + intervalReturn) * (1 - txCost) - 1;
    dailyNetReturns.push(netBarReturn);
    eqComp *= 1 + netBarReturn;
    eqArith += intervalReturn - txCost;

    equityCurveCompound[t] = eqComp;
    equityCurveArithmetic[t] = eqArith;
    activePos = targetPos;
  }

  // If still open at final bar, mark-to-close for reporting without mutating prior bars
  if (activePos === 1 && openTrade && n > 1) {
    const lastIdx = n - 1;
    const closeRet = bars[lastIdx].close / bars[lastIdx].open - 1;
    eqComp *= 1 + closeRet;
    eqArith += closeRet;
    equityCurveCompound[lastIdx] = eqComp;
    equityCurveArithmetic[lastIdx] = eqArith;
  }

  const dd = computeDrawdownSeries(equityCurveCompound);
  const retStd = dailyNetReturns.length >= 2 ? sampleStd(dailyNetReturns) : 0;
  const sharpeRatio =
    retStd > 1e-12 ? (mean(dailyNetReturns) / retStd) * Math.sqrt(options.annualizationFactor) : null;

  const wins = trades.filter((tr) => tr.netReturn > 0).length;
  const winRate = trades.length > 0 ? wins / trades.length : null;

  // Walk-forward fold breakdown (non-overlapping contiguous out-of-sample windows)
  const foldsCount = Math.max(2, Math.min(options.foldsCount ?? 3, Math.floor(n / 15)));
  const folds: WalkForwardFold[] = [];
  if (n >= 30) {
    const foldSize = Math.floor(n / foldsCount);
    for (let f = 0; f < foldsCount; f++) {
      const s = f * foldSize;
      const e = f === foldsCount - 1 ? n - 1 : (f + 1) * foldSize - 1;
      const sliceEq = equityCurveCompound.slice(s, e + 1);
      const foldDd = computeDrawdownSeries(sliceEq).maxDrawdown;
      const stratRet = sliceEq[sliceEq.length - 1] / sliceEq[0] - 1;
      const bhRet = buyAndHoldCurve[e] / buyAndHoldCurve[s] - 1;
      const foldTrades = trades.filter((tr) => tr.entryBarIndex >= s && tr.entryBarIndex <= e).length;
      const foldExp = signals.slice(s, e + 1).filter((v) => v === 1).length / (e - s + 1);
      folds.push({
        foldIndex: f + 1,
        startIndex: s,
        endIndex: e,
        startTimestamp: bars[s].timestamp,
        endTimestamp: bars[e].timestamp,
        strategyReturnCompound: stratRet,
        buyAndHoldReturn: bhRet,
        maxDrawdown: foldDd,
        tradeCount: foldTrades,
        exposurePct: foldExp * 100,
      });
    }
  }

  // Time-Series IC & Rank IC (explicitly single-asset 5-bar forward return correlation with causal trend score)
  const q = computeQlibFactors(bars);
  const horizon = 5;
  const factorVals: number[] = [];
  const fwdVals: number[] = [];
  for (let t = 20; t + horizon < n; t++) {
    const beta = q.ols20.beta[t];
    const r2 = q.ols20.rsqr[t];
    if (beta !== null && r2 !== null) {
      factorVals.push(beta * r2);
      fwdVals.push(bars[t + horizon].close / bars[t].close - 1);
    }
  }
  const timeSeriesIc = pearson(factorVals, fwdVals);
  const timeSeriesRankIc =
    factorVals.length >= 5 ? pearson(rankArray(factorVals), rankArray(fwdVals)) : null;
  // Effective independent observations accounting for 5-bar overlap
  const effectiveSampleSize = Math.floor(factorVals.length / horizon);

  const evidenceNote =
    effectiveSampleSize < 20
      ? `Insufficient independent evidence (N_eff = ${effectiveSampleSize} non-overlapping 5-bar blocks; ${trades.length} closed trades). Treat as exploratory diagnostic, not proof of tradable edge.`
      : `Evaluated across ${effectiveSampleSize} non-overlapping 5-bar blocks (${trades.length} closed trades) with ${options.feeBps + options.slippageBps} bps round-trip-scaled execution friction.`;

  return {
    strategyId: options.strategyId,
    strategyName: meta.name,
    ruleDescription: meta.description,
    signals,
    equityCurveCompound,
    equityCurveArithmetic,
    buyAndHoldCurve,
    underwaterCurve: dd.underwaterSeries,
    totalReturnCompound: eqComp - 1,
    totalReturnArithmetic: eqArith - 1,
    buyAndHoldReturn: buyAndHoldCurve[n - 1] - 1,
    maxDrawdown: dd.maxDrawdown,
    sharpeRatio,
    exposurePct: n > 1 ? (exposedBars / (n - 1)) * 100 : 0,
    turnoverTotal,
    tradeCount: trades.length,
    winRate,
    trades,
    folds,
    icLabel: "Time-Series IC (5-bar forward, single-asset)",
    timeSeriesIc,
    timeSeriesRankIc,
    effectiveSampleSize,
    evidenceNote,
  };
}
