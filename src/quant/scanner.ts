import { buildBeginnerBrief } from "./beginner";
import { getDaysPerYear } from "./engine";
import { formatNum, formatPct, formatPrice } from "./format";
import { computeIntradaySeries } from "./intraday";
import type { AnalysisSnapshot, AssetClass, DataMode, Interval, RegimeLabel } from "./types";

export type TradeDirection = "LONG" | "SHORT" | "WAIT";
export type SetupGrade = "A" | "B" | "C" | "Watch";

export interface PairScanItem {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  sector?: string;
  interval: Interval;
  provider: string;
  mode: DataMode;
  asOf: string;
  lastClose: number;
  oneBarReturn: number;
  roc20: number | null;
  roc60: number | null;
  rsi14: number | null;
  sma20: number | null;
  sma50: number | null;
  ema9: number | null;
  ema21: number | null;
  vwap: number | null;
  priceVsVwapPct: number | null;
  rvol: number | null;
  atrPct: number | null;
  intradayExpectedMovePct: number;
  sessionHigh: number;
  sessionLow: number;
  macdHistogram: number | null;
  rsqr20: number | null;
  beta20: number | null;
  bollingerPctB: number | null;
  bandwidthPercentile: number | null;
  atr14: number | null;
  annualizedVol: number;
  expected14dMovePct: number;
  sharpeRatio: number | null;
  maxDrawdown: number;
  currentDrawdown: number;
  betaVsBenchmark: number | null;
  correlationVsBenchmark: number | null;
  regimeLabel: RegimeLabel;
  regimeDirection: "bullish" | "bearish" | "neutral";
  bias: TradeDirection;
  opportunityScore: number; // 0..100 transparent setup quality score
  grade: SetupGrade;
  recentFloor: number;
  recentCeiling: number;
  invalidationLevel: number;
  targetReference: number;
  riskRewardRatio: number;
  plainSummary: string;
  whatToWatchNext: string;
  keyCounterRisk: string;
}

export interface MarketScanSummary {
  scannedAt: string;
  nextRefreshAt: string;
  interval: Interval;
  universeCount: number;
  provenance: {
    live: number;
    cached: number;
    fixture: number;
  };
  breadth: {
    bullish: number;
    bearish: number;
    neutral: number;
  };
  items: PairScanItem[];
  shortlist: PairScanItem[];
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function gradeFromScore(score: number, bias: TradeDirection): SetupGrade {
  if (bias === "WAIT") return score >= 62 ? "C" : "Watch";
  if (score >= 76) return "A";
  if (score >= 62) return "B";
  if (score >= 48) return "C";
  return "Watch";
}

/**
 * Seam 9: Pure deterministic setup scorer for a single AnalysisSnapshot.
 * Scores clarity, trend-momentum alignment, volatility discipline, and risk/reward
 * strictly on closed-bar institutional indicators.
 */
export function scoreCandidate(snapshot: AnalysisSnapshot): PairScanItem {
  const n = snapshot.bars.length;
  const lastIdx = Math.max(0, n - 1);
  const lastBar = snapshot.bars[lastIdx];
  const prevBar = snapshot.bars[Math.max(0, lastIdx - 1)];
  const lastClose = lastBar?.close ?? 0;
  const prevClose = prevBar?.close ?? lastClose;
  const oneBarReturn = prevClose > 0 ? lastClose / prevClose - 1 : 0;

  const winStart = Math.max(0, lastIdx - 19);
  let recentFloor = Infinity;
  let recentCeiling = -Infinity;
  for (let i = winStart; i <= lastIdx; i++) {
    const b = snapshot.bars[i];
    if (!b) continue;
    if (b.low < recentFloor) recentFloor = b.low;
    if (b.high > recentCeiling) recentCeiling = b.high;
  }
  if (!Number.isFinite(recentFloor)) recentFloor = lastClose * 0.95;
  if (!Number.isFinite(recentCeiling)) recentCeiling = lastClose * 1.05;

  const rsi14 = snapshot.indicators.rsi14.values[lastIdx] ?? null;
  const sma20 = snapshot.indicators.sma20[lastIdx] ?? null;
  const sma50 = snapshot.indicators.sma50[lastIdx] ?? null;
  const macdHist = snapshot.indicators.macd.histogram[lastIdx] ?? null;
  const atr14 = snapshot.indicators.atr14[lastIdx] ?? null;
  const rsqr20 = snapshot.factors.ols20.rsqr[lastIdx] ?? null;
  const beta20 = snapshot.factors.ols20.beta[lastIdx] ?? null;
  const roc20 = snapshot.factors.roc20[lastIdx] ?? null;
  const roc60 = snapshot.factors.roc60[lastIdx] ?? null;
  const bollingerPctB = snapshot.indicators.bollinger20.percentB[lastIdx] ?? null;
  const bandwidthPercentile = snapshot.indicators.bollinger20.bandwidthPercentile[lastIdx] ?? null;

  const intraday = computeIntradaySeries(snapshot.bars, snapshot.interval);
  const ema9 = intraday.ema9[lastIdx] ?? null;
  const ema21 = intraday.ema21[lastIdx] ?? null;
  const vwap = intraday.sessionVwap;
  const priceVsVwapPct = vwap !== null && vwap > 0 ? (lastClose - vwap) / vwap : null;
  const rvol = intraday.rvol20[lastIdx] ?? null;
  const atrPct = atr14 !== null && lastClose > 0 ? atr14 / lastClose : null;
  const daysPerYear = getDaysPerYear(snapshot.instrument.assetClass);

  const horizon14 =
    snapshot.volatilityCone.horizons.find((h) => h.days === 14) ??
    snapshot.volatilityCone.horizons[0];
  const expected14dMovePct = horizon14?.straddleExpectedMovePct ?? 0.08;
  const annualizedVol = snapshot.volatilityCone.sigmaAnnual;
  const intradayExpectedMovePct = Math.sqrt(2 / Math.PI) * annualizedVol * Math.sqrt(1 / daysPerYear);

  const rsqrVal = rsqr20 !== null && Number.isFinite(rsqr20) ? clamp(rsqr20, 0, 1) : 0;
  const betaVal = beta20 !== null && Number.isFinite(beta20) ? beta20 : 0;
  const rsiVal = rsi14 !== null && Number.isFinite(rsi14) ? rsi14 : 50;

  // Determine objective directional bias
  let bias: TradeDirection = "WAIT";
  if (snapshot.regime.direction === "bullish" || (rsqrVal >= 0.4 && betaVal > 0 && (roc20 ?? 0) > 0)) {
    bias = "LONG";
  } else if (
    snapshot.regime.direction === "bearish" ||
    (rsqrVal >= 0.4 && betaVal < 0 && (roc20 ?? 0) < 0)
  ) {
    bias = "SHORT";
  }

  // Component 1: Trend Clarity (0..34 pts)
  const clarityPts = rsqrVal * 34;

  // Component 2: Multi-Horizon Structure Alignment (0..22 pts)
  let structurePts = 6;
  if (bias === "LONG") {
    if (sma20 !== null && lastClose > sma20) structurePts += 6;
    if (sma20 !== null && sma50 !== null && sma20 > sma50) structurePts += 5;
    if (macdHist !== null && macdHist > 0) structurePts += 5;
  } else if (bias === "SHORT") {
    if (sma20 !== null && lastClose < sma20) structurePts += 6;
    if (sma20 !== null && sma50 !== null && sma20 < sma50) structurePts += 5;
    if (macdHist !== null && macdHist < 0) structurePts += 5;
  } else if (bandwidthPercentile !== null && bandwidthPercentile <= 20) {
    // Coiled breakout setup gets partial readiness credit
    structurePts += 8;
  }

  // Component 3: Momentum Health (0..20 pts) — rewards healthy drive without extreme chase
  let momentumPts = 8;
  if (bias === "LONG") {
    if (rsiVal >= 52 && rsiVal <= 68) momentumPts = 20;
    else if (rsiVal > 68 && rsiVal <= 76) momentumPts = 13;
    else if (rsiVal > 76) momentumPts = 7; // overheated stretch
    else if (rsiVal >= 44) momentumPts = 14;
    else momentumPts = 6;
  } else if (bias === "SHORT") {
    if (rsiVal <= 48 && rsiVal >= 32) momentumPts = 20;
    else if (rsiVal < 32 && rsiVal >= 24) momentumPts = 13;
    else if (rsiVal < 24) momentumPts = 7; // oversold bounce risk
    else if (rsiVal <= 56) momentumPts = 14;
    else momentumPts = 6;
  } else {
    momentumPts = Math.abs(rsiVal - 50) <= 10 ? 11 : 7;
  }

  // Component 4: Risk-Adjusted Discipline (0..16 pts)
  // For SHORT bias, evaluate downside excess return cleanly without flipping the risk-free sign in Sharpe.
  let riskPts = 8;
  if (bias === "SHORT") {
    const annRet = snapshot.risk.annualizedReturnCompound;
    const annVol = snapshot.risk.annualizedVolatility;
    if (annRet !== null && annVol !== null && annVol > 1e-9) {
      const shortEfficiency = -annRet / annVol;
      riskPts = clamp(8 + shortEfficiency * 4, 2, 16);
    }
  } else {
    const sharpe = snapshot.risk.sharpeRatio;
    if (sharpe !== null && Number.isFinite(sharpe)) {
      riskPts = clamp(8 + sharpe * 4, 2, 16);
    }
  }
  if (annualizedVol > 0.95) riskPts = Math.max(2, riskPts - 4);

  // Component 5: Regime / Compression Bonus (0..8 pts)
  let regimePts = 0;
  if (snapshot.regime.label === "Persistent Uptrend" || snapshot.regime.label === "Persistent Downtrend") {
    regimePts = 8;
  } else if (snapshot.regime.label === "Volatility Compression") {
    regimePts = 6;
  } else if (snapshot.regime.label === "Mean-Reversion Stretch") {
    regimePts = 4;
  }

  const opportunityScore = Math.round(
    clamp(clarityPts + structurePts + momentumPts + riskPts + regimePts, 0, 100),
  );
  const grade = gradeFromScore(opportunityScore, bias);

  // Compute ATR-informed invalidation & target references:
  // Intraday (`15m`/`1h`) uses same-session day-trading geometry; daily/weekly uses multi-day swing geometry.
  const isIntraday = snapshot.interval === "15m" || snapshot.interval === "1h";
  const safeAtr =
    atr14 !== null && Number.isFinite(atr14) && atr14 > 0
      ? atr14
      : Math.max(lastClose * (isIntraday ? 0.004 : 0.025), 1e-6);
  const minStopBuffer = isIntraday ? safeAtr * 1.0 : safeAtr * 1.35;
  const maxStopBuffer = isIntraday ? safeAtr * 1.85 : safeAtr * 2.4;
  const targetStep = isIntraday
    ? Math.min(
        Math.max(safeAtr * 2.5, lastClose * Math.min(0.045, Math.max(0.006, intradayExpectedMovePct * 0.85))),
        Math.max(safeAtr * 4.0, lastClose * intradayExpectedMovePct * 1.5),
      )
    : Math.max(safeAtr * 2.8, lastClose * Math.min(0.25, Math.max(0.035, expected14dMovePct)));

  let invalidationLevel: number;
  let targetReference: number;
  if (bias === "SHORT") {
    const structCeiling = Math.max(recentCeiling, lastClose + minStopBuffer);
    invalidationLevel = Math.min(structCeiling, lastClose + maxStopBuffer);
    targetReference = Math.max(lastClose * 0.5, lastClose - targetStep);
  } else if (bias === "LONG") {
    const structFloor = Math.min(recentFloor, lastClose - minStopBuffer);
    invalidationLevel = Math.max(0.000001, Math.max(structFloor, lastClose - maxStopBuffer));
    if (invalidationLevel >= lastClose) invalidationLevel = Math.max(0.000001, lastClose - minStopBuffer);
    targetReference = lastClose + targetStep;
  } else {
    // WAIT: reference recent 20-bar range floor & ceiling without fabricating a directional stop/target
    invalidationLevel = recentFloor;
    targetReference = recentCeiling;
  }

  const riskDist = Math.abs(lastClose - invalidationLevel);
  const rewardDist = Math.abs(targetReference - lastClose);
  const riskRewardRatio = riskDist > 0 ? Number((rewardDist / riskDist).toFixed(2)) : 1;

  const brief = buildBeginnerBrief(snapshot);
  const counterClaim = snapshot.claims.find((c) => c.category === "counter");
  const keyCounterRisk =
    counterClaim?.text ??
    (rsiVal >= 70
      ? `RSI (${rsiVal.toFixed(1)}) is stretched high, raising near-term pullback risk.`
      : rsiVal <= 30
        ? `RSI (${rsiVal.toFixed(1)}) is stretched low, raising sharp short-covering bounce risk.`
        : `Annualized volatility sits at ${(annualizedVol * 100).toFixed(0)}% (±${(expected14dMovePct * 100).toFixed(1)}% normal 14d swing).`);

  return {
    symbol: snapshot.instrument.symbol,
    name: snapshot.instrument.name,
    assetClass: snapshot.instrument.assetClass,
    sector: snapshot.instrument.sector,
    interval: snapshot.interval,
    provider: snapshot.source.provider,
    mode: snapshot.source.mode,
    asOf: snapshot.asOf,
    lastClose,
    oneBarReturn,
    roc20,
    roc60,
    rsi14,
    sma20,
    sma50,
    ema9,
    ema21,
    vwap,
    priceVsVwapPct,
    rvol,
    atrPct,
    intradayExpectedMovePct,
    sessionHigh: intraday.sessionHigh,
    sessionLow: intraday.sessionLow,
    macdHistogram: macdHist,
    rsqr20,
    beta20,
    bollingerPctB,
    bandwidthPercentile,
    atr14,
    annualizedVol,
    expected14dMovePct,
    sharpeRatio: snapshot.risk.sharpeRatio,
    maxDrawdown: snapshot.risk.maxDrawdown,
    currentDrawdown: snapshot.risk.currentDrawdown,
    betaVsBenchmark: snapshot.risk.betaVsBenchmark,
    correlationVsBenchmark: snapshot.risk.correlationVsBenchmark,
    regimeLabel: snapshot.regime.label,
    regimeDirection: snapshot.regime.direction,
    bias,
    opportunityScore,
    grade,
    recentFloor,
    recentCeiling,
    invalidationLevel,
    targetReference,
    riskRewardRatio,
    plainSummary: brief.summary,
    whatToWatchNext: brief.whatToWatchNext,
    keyCounterRisk,
  };
}

/**
 * Seam 9: Ranks an entire multi-asset universe and builds a cross-asset shortlist
 * ensuring both Crypto and Stocks/ETFs are represented for the 3-Model Council debate.
 */
export function rankMarketUniverse(
  snapshots: AnalysisSnapshot[],
  options?: { shortlistSize?: number; scannedAt?: string },
): MarketScanSummary {
  const scannedAt = options?.scannedAt ?? new Date().toISOString();
  const nextRefreshAt = new Date(new Date(scannedAt).getTime() + 3_600_000).toISOString();
  const interval = snapshots[0]?.interval ?? "1d";

  const items = snapshots
    .map((snap) => scoreCandidate(snap))
    .sort((a, b) => {
      if (b.opportunityScore !== a.opportunityScore) return b.opportunityScore - a.opportunityScore;
      return a.symbol.localeCompare(b.symbol);
    });

  const provenance = { live: 0, cached: 0, fixture: 0 };
  const breadth = { bullish: 0, bearish: 0, neutral: 0 };
  for (const item of items) {
    provenance[item.mode]++;
    breadth[item.regimeDirection]++;
  }

  const targetShortlist = Math.max(1, Math.min(options?.shortlistSize ?? 6, items.length));
  const cryptos = items.filter((i) => i.assetClass === "crypto");
  const traditional = items.filter((i) => i.assetClass !== "crypto");

  const shortlist: PairScanItem[] = [];
  const chosen = new Set<string>();

  const pushUnique = (item: PairScanItem | undefined) => {
    if (!item || chosen.has(item.symbol) || shortlist.length >= targetShortlist) return;
    chosen.add(item.symbol);
    shortlist.push(item);
  };

  // Guarantee cross-asset representation (at least half crypto and half stocks/ETFs when available)
  const minPerBucket = Math.max(1, Math.floor(targetShortlist / 2));
  for (let i = 0; i < minPerBucket; i++) {
    pushUnique(cryptos[i]);
    pushUnique(traditional[i]);
  }
  for (const item of items) {
    pushUnique(item);
    if (shortlist.length >= targetShortlist) break;
  }

  shortlist.sort((a, b) => b.opportunityScore - a.opportunityScore);

  return {
    scannedAt,
    nextRefreshAt,
    interval,
    universeCount: items.length,
    provenance,
    breadth,
    items,
    shortlist,
  };
}

function formatOrdinal(n: number): string {
  const v = Math.round(n);
  const mod100 = v % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${v}th`;
  if (v % 10 === 1) return `${v}st`;
  if (v % 10 === 2) return `${v}nd`;
  if (v % 10 === 3) return `${v}rd`;
  return `${v}th`;
}

/**
 * Formats a compact, verified quantitative market dossier for the 3-model Council debate.
 */
export function formatCouncilMarketDossier(summary: MarketScanSummary): string {
  const isDayTrade = summary.interval === "15m" || summary.interval === "1h";
  const lines: string[] = [
    `LIVE QUANTITATIVE ${isDayTrade ? "DAY-TRADING INTRADAY" : "MARKET"} SCAN — ${summary.scannedAt}`,
    `Universe scanned: ${summary.universeCount} pairs on ${summary.interval} closed bars (Live: ${summary.provenance.live}, Cached: ${summary.provenance.cached}, Fixture: ${summary.provenance.fixture})`,
    `Market Breadth: ${summary.breadth.bullish} bullish · ${summary.breadth.bearish} bearish · ${summary.breadth.neutral} neutral/sideways`,
    ...(isDayTrade
      ? [
          `TRADING MANDATE: SAME-DAY / INTRADAY DAY TRADING ONLY (target hold 1-6 hours; realistic intraday TP1/TP2 inside 1-day expected range; strict intraday stop & time-stop).`,
        ]
      : []),
    ``,
    `SHORTLISTED TOP CANDIDATES (Crypto + Stocks/ETFs):`,
  ];

  for (const item of summary.shortlist) {
    lines.push(
      [
        `- ${item.symbol} (${item.name} · ${item.assetClass.toUpperCase()} · ${item.mode.toUpperCase()})`,
        `  Score: ${item.opportunityScore}/100 (Grade ${item.grade}) | Quant Bias: ${item.bias} | Regime: ${item.regimeLabel}`,
        `  Last Close: $${formatPrice(item.lastClose)} (1-bar ${formatPct(item.oneBarReturn)}, 20-bar ${formatPct(item.roc20)}, 60-bar ${formatPct(item.roc60)})`,
        `  Intraday Stack: EMA(9) ${item.ema9 !== null ? `$${formatPrice(item.ema9)}` : "N/A"} | EMA(21) ${item.ema21 !== null ? `$${formatPrice(item.ema21)}` : "N/A"} | Session VWAP ${item.vwap !== null ? `$${formatPrice(item.vwap)} (${formatPct(item.priceVsVwapPct)})` : "N/A"} | RVOL(20): ${item.rvol !== null ? `${item.rvol.toFixed(2)}x` : "N/A"}`,
        `  Moving Avgs & MACD: SMA(20) ${item.sma20 !== null ? `$${formatPrice(item.sma20)}` : "N/A"} | SMA(50) ${item.sma50 !== null ? `$${formatPrice(item.sma50)}` : "N/A"} | MACD Hist ${formatNum(item.macdHistogram, 4)} | ATR(14) ${item.atr14 !== null ? `$${formatPrice(item.atr14)} (${item.atrPct !== null ? `${(item.atrPct * 100).toFixed(2)}%` : "N/A"})` : "N/A"}`,
        `  Trend R²(20): ${formatNum(item.rsqr20, 2)} | Slope β(20): ${formatNum(item.beta20, 4)} | RSI(14): ${formatNum(item.rsi14, 1)} | BB %B: ${formatPct(item.bollingerPctB)} | BB Width Pct: ${item.bandwidthPercentile !== null ? formatOrdinal(item.bandwidthPercentile) : "N/A"}`,
        `  Vol & Range: 1-Day Expected Range ±${(item.intradayExpectedMovePct * 100).toFixed(2)}% | Annual Vol ${(item.annualizedVol * 100).toFixed(1)}% | Session H/L $${formatPrice(item.sessionHigh)} / $${formatPrice(item.sessionLow)} | Sharpe ${formatNum(item.sharpeRatio, 2)} | MaxDD ${formatPct(item.maxDrawdown)}`,
        `  Levels: 20-bar Floor $${formatPrice(item.recentFloor)} · Ceiling $${formatPrice(item.recentCeiling)} · Invalidation $${formatPrice(item.invalidationLevel)} · Target Ref $${formatPrice(item.targetReference)} (R:R ~${item.riskRewardRatio.toFixed(2)})`,
        `  Counter-Risk: ${item.keyCounterRisk}`,
      ].join("\n"),
    );
  }

  lines.push(``, `FULL UNIVERSE SNAPSHOT (remaining pairs for context):`);
  const shortlistSet = new Set(summary.shortlist.map((s) => s.symbol));
  for (const item of summary.items) {
    if (shortlistSet.has(item.symbol)) continue;
    lines.push(
      `  • ${item.symbol} (${item.assetClass}): $${formatPrice(item.lastClose)} | ${item.bias} | Score ${item.opportunityScore} | ${item.regimeLabel} | R²=${formatNum(item.rsqr20, 2)} | RSI=${formatNum(item.rsi14, 1)} | VWAP=${item.priceVsVwapPct !== null ? formatPct(item.priceVsVwapPct) : "N/A"} | 1dRng=±${(item.intradayExpectedMovePct * 100).toFixed(1)}%`,
    );
  }

  return lines.join("\n");
}
