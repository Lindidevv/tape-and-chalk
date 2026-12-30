import { formatNum, formatPct, formatPrice } from "./format";
import { computeIndicators } from "./gs-indicators";
import { computeAltmanZDoublePrime, computeVolatilityCone } from "./jpm-models";
import { computeQlibFactors } from "./qlib-alpha";
import { computeRiskSummary } from "./risk";
import type {
  AltmanInputs,
  AnalysisSnapshot,
  Bar,
  CalculationConventions,
  DataSourceInfo,
  EvidenceClaim,
  Instrument,
  Interval,
  RegimeLabel,
} from "./types";

export const ENGINE_VERSION = "1.1.0-tape-and-chalk";

export interface AnalyzeMarketInput {
  instrument: Instrument;
  interval: Interval;
  bars: Bar[];
  benchmarkBars?: Bar[];
  benchmarkSource?: DataSourceInfo;
  source: DataSourceInfo;
  altmanInputs?: AltmanInputs | null;
  manualImpliedVol?: number | null;
  riskFreeRateAnnual?: number;
  warnings?: string[];
}

export function getAnnualizationFactor(assetClass: Instrument["assetClass"], interval: Interval): number {
  const daily = assetClass === "crypto" ? 365 : 252;
  if (interval === "1d") return daily;
  if (interval === "1w") return 52;
  if (interval === "15m") return assetClass === "crypto" ? 365 * 96 : Math.round(252 * 26);
  if (interval === "1h") return assetClass === "crypto" ? 365 * 24 : Math.round(252 * 6.5);
  return assetClass === "crypto" ? 365 * 6 : 252 * 2;
}

/** Days per year for converting calendar/trading-day horizons to years (independent of bar interval). */
export function getDaysPerYear(assetClass: Instrument["assetClass"]): number {
  return assetClass === "crypto" ? 365 : 252;
}

function stableSnapshotId(params: {
  symbol: string;
  interval: Interval;
  lastTs: number;
  lastClose: number;
  barCount: number;
  isFixture: boolean;
  sigma: number;
}): string {
  const cleanSym = params.symbol.toLowerCase().replace(/[^a-z0-9]/g, "");
  const sourceBucket = params.isFixture ? "fixture" : "market";
  const payload = `${cleanSym}|${params.interval}|${params.lastTs}|${params.lastClose.toFixed(8)}|${params.barCount}|${sourceBucket}|${params.sigma.toFixed(6)}`;
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `snap-${cleanSym}-${params.interval}-${sourceBucket}-${hash.toString(16)}`;
}

/**
 * Seam 5: Pure deterministic market analysis engine.
 * Produces an immutable `AnalysisSnapshot` shared across charts, CLI, reports, and Socratic tutor.
 */
export function analyzeMarket(input: AnalyzeMarketInput): AnalysisSnapshot {
  const { instrument, interval, source } = input;
  // Defensive shallow copy so caller/cache mutation cannot alter snapshot bars
  const bars: Bar[] = input.bars.map((b) => ({ ...b }));
  const n = bars.length;
  const last = n - 1;
  const annualizationFactor = getAnnualizationFactor(instrument.assetClass, interval);
  const daysPerYear = getDaysPerYear(instrument.assetClass);

  const conventions: CalculationConventions = {
    annualizationFactor,
    stdDdof: 1,
    rsiWindow: 14,
    bollingerWindow: 20,
    bollingerK: 2,
    macdFast: 12,
    macdSlow: 26,
    macdSignal: 9,
    atrWindow: 14,
    riskFreeRateAnnual: input.riskFreeRateAnnual ?? 0.04,
  };

  const indicators = computeIndicators(bars, annualizationFactor);
  const factors = computeQlibFactors(bars);

  // DATA-03 / R2-DATA-03 fix: Suppress beta/correlation whenever exactly one side is a synthetic fixture!
  const mixedLiveFixtureBench =
    Boolean(input.benchmarkSource) &&
    (source.mode === "fixture") !== (input.benchmarkSource?.mode === "fixture");
  const effectiveBenchmarkBars = mixedLiveFixtureBench ? undefined : input.benchmarkBars;

  const risk = computeRiskSummary(bars, {
    annualizationFactor,
    riskFreeRateAnnual: conventions.riskFreeRateAnnual,
    benchmarkBars: effectiveBenchmarkBars,
    benchmarkSymbol: instrument.benchmarkSymbol,
  });

  if (mixedLiveFixtureBench) {
    risk.benchmarkNote = `Beta and correlation omitted: cannot pair ${source.mode} ${instrument.symbol} data with ${input.benchmarkSource?.mode} ${instrument.benchmarkSymbol} benchmark data.`;
  }

  const lastBar = bars[last];
  const lastClose = lastBar?.close ?? 0;
  const asOfDate = lastBar
    ? new Date(lastBar.timestamp).toISOString().slice(0, 10)
    : new Date().toISOString().slice(0, 10);

  const beta20 = last >= 0 ? factors.ols20.beta[last] : null;
  const rsqr20 = last >= 0 ? factors.ols20.rsqr[last] : null;
  const resi20 = last >= 0 ? factors.ols20.resi[last] : null;
  const rsi14 = last >= 0 ? indicators.rsi14.values[last] : null;
  const rsiFlat = last >= 0 ? indicators.rsi14.flatFlags[last] : false;
  const bbPctB = last >= 0 ? indicators.bollinger20.percentB[last] : null;
  const bbBwPct = last >= 0 ? indicators.bollinger20.bandwidthPercentile[last] : null;
  const bbUpper = last >= 0 ? indicators.bollinger20.upper[last] : null;
  const bbLower = last >= 0 ? indicators.bollinger20.lower[last] : null;
  const sma20 = last >= 0 ? indicators.sma20[last] : null;
  const sma50 = last >= 0 ? indicators.sma50[last] : null;
  const macdHist = last >= 0 ? indicators.macd.histogram[last] : null;
  const atr14 = last >= 0 ? indicators.atr14[last] : null;
  const cord20 = last >= 0 ? factors.cord20[last] : null;
  const roc20 = last >= 0 ? factors.roc20[last] : null;
  const rsv20 = last >= 0 ? factors.rsv20[last] : null;

  // Volatility cone (DATA-01 fix: convert calendar/trading days using daysPerYear, NOT bar annualizationFactor!)
  const realized20 = last >= 0 ? indicators.realizedVol20[last] : null;
  const ewmaV = last >= 0 ? indicators.ewmaVol[last] : null;
  const hasManualIv =
    typeof input.manualImpliedVol === "number" &&
    Number.isFinite(input.manualImpliedVol) &&
    input.manualImpliedVol > 0;
  const volSource: "realized-20d" | "ewma" | "manual-iv" = hasManualIv
    ? "manual-iv"
    : realized20 !== null
      ? "realized-20d"
      : "ewma";
  const sigmaAnnual = hasManualIv
    ? (input.manualImpliedVol as number)
    : realized20 ?? ewmaV ?? risk.annualizedVolatility ?? 0.25;

  const coneCalc = computeVolatilityCone({
    spot: lastClose,
    sigmaAnnual,
    driftAnnual: 0,
    annualizationFactor: daysPerYear,
    horizonsDays: [5, 14, 30],
    seed: (lastBar?.timestamp ?? 20261228) % 1_000_000,
    paths: 300,
  });

  const creditHealth = computeAltmanZDoublePrime({
    assetClass: instrument.assetClass,
    sector: instrument.sector,
    asOfDate,
    inputs: input.altmanInputs ?? null,
  });

  // ENGINE-01 fix: Volatility Compression is strictly neutral; direction always agrees with regime label
  let regimeLabel: RegimeLabel = "Range-Bound / Choppy";
  let direction: "bullish" | "bearish" | "neutral" = "neutral";
  let regimeSummary =
    "Price lacks linear directional persistence; mean-reversion and breakout levels dominate.";

  if (n < 25 || beta20 === null) {
    regimeLabel = "Insufficient History";
    direction = "neutral";
    regimeSummary = `Only ${n} closed bars available; at least 25 closed bars are needed for reliable 20-bar regression and oscillator readings.`;
  } else if (bbBwPct !== null && bbBwPct <= 18 && (rsqr20 === null || rsqr20 < 0.55)) {
    regimeLabel = "Volatility Compression";
    direction = "neutral";
    regimeSummary = `Bollinger bandwidth sits at its ${bbBwPct.toFixed(0)}th trailing percentile. Compression flags energy buildup for range expansion, NOT direction.`;
  } else if (rsqr20 !== null && rsqr20 >= 0.5 && beta20 > 0) {
    regimeLabel = "Persistent Uptrend";
    direction = "bullish";
    regimeSummary = `20-bar OLS regression shows an orderly upward path (R² = ${rsqr20.toFixed(2)}, slope = ${formatPct(beta20)}/bar) rather than noisy spikes.`;
  } else if (rsqr20 !== null && rsqr20 >= 0.5 && beta20 < 0) {
    regimeLabel = "Persistent Downtrend";
    direction = "bearish";
    regimeSummary = `20-bar OLS regression shows a disciplined downward trajectory (R² = ${rsqr20.toFixed(2)}, slope = ${formatPct(beta20)}/bar). High R² measures consistency, never bullishness.`;
  } else if (resi20 !== null && Math.abs(resi20) >= 0.035) {
    regimeLabel = "Mean-Reversion Stretch";
    direction =
      resi20 > 0 && beta20 > 0 ? "bullish" : resi20 < 0 && beta20 < 0 ? "bearish" : "neutral";
    regimeSummary = `Price sits ${formatPct(resi20)} away from its 20-bar fitted trend line (slope ${formatPct(beta20)}/bar) with modest linearity (R² = ${formatNum(rsqr20)}).`;
  } else {
    regimeLabel = "Range-Bound / Choppy";
    direction = "neutral";
    regimeSummary = `Low 20-bar trend linearity (R² = ${formatNum(rsqr20)}) indicates two-sided rotation where trend-following breakouts frequently whipsaw.`;
  }

  const winStart20 = Math.max(0, last - 19);
  const winStart14 = Math.max(0, last - 13);
  const claims: EvidenceClaim[] = [];

  // 1. Observation
  claims.push({
    id: "claim-observation",
    category: "observation",
    title: "Market Observation",
    text: `${instrument.symbol} last closed at $${formatPrice(lastClose)} (${formatPct(roc20)} over 20 bars), classifying as ${regimeLabel} with 20-bar regression linearity R² = ${formatNum(rsqr20)} and slope ${formatPct(beta20)}/bar.`,
    metricLabel: "20-Bar RSQR / Slope",
    metricValue: `R² ${formatNum(rsqr20)} · ${formatPct(beta20)}/bar`,
    formula: "R² = 1 - Σ(C_i - Ĉ_i)² / Σ(C_i - C̄)²  |  BETA20 = slope / C_t",
    sourceRepo: "qlib",
    factorKeys: ["ols20.rsqr", "ols20.beta", "roc20"],
    highlightRange: {
      startIndex: winStart20,
      endIndex: Math.max(0, last),
      overlayFocus: "regression",
    },
  });

  // 2. Meaning
  const horizon14 = coneCalc.horizons.find((h) => h.days === 14) ?? coneCalc.horizons[0];
  claims.push({
    id: "claim-meaning",
    category: "meaning",
    title: "Analytical Meaning",
    text: `${regimeSummary} Annualized ${volSource === "manual-iv" ? "implied" : "realized"} volatility is ${formatPct(sigmaAnnual, false)} (${annualizationFactor}-period basis), implying a 14-day expected absolute move of ±${formatPct(horizon14?.straddleExpectedMovePct ?? null, false)} (±$${formatPrice(horizon14?.straddleExpectedMoveAbs ?? 0)}).`,
    metricLabel: "14D Expected Move",
    metricValue: `±${formatPct(horizon14?.straddleExpectedMovePct ?? null, false)} (σ=${formatPct(sigmaAnnual, false)})`,
    formula: `E[|ΔS|]/S ≈ √(2/π) · σ · √(14/${daysPerYear})`,
    sourceRepo: "jpmorgan",
    factorKeys: ["realizedVol20", "ewmaVol", "volatilityCone.14d"],
    highlightRange: {
      startIndex: Math.max(0, last - 10),
      endIndex: Math.max(0, last),
      overlayFocus: "cone",
    },
  });

  // 3 & 4. Sort momentum & flow metrics cleanly into Supporting vs Counter Evidence by agreement with direction!
  const supportNotes: string[] = [];
  const counterNotes: string[] = [];

  if (rsi14 !== null) {
    const rsiDesc = `Wilder RSI(14) reads ${rsi14.toFixed(1)}${rsiFlat ? " (flat series)" : ""}`;
    if (direction === "bullish") {
      if (rsi14 >= 50 && rsi14 < 72) supportNotes.push(`${rsiDesc}, confirming positive momentum without extreme stretch`);
      else if (rsi14 >= 72) counterNotes.push(`${rsiDesc}, flagging overextension risk if buying breakouts late`);
      else counterNotes.push(`${rsiDesc} sits below 50, showing momentum divergence against the trend slope`);
    } else if (direction === "bearish") {
      if (rsi14 <= 50 && rsi14 > 28) supportNotes.push(`${rsiDesc}, confirming downward momentum`);
      else if (rsi14 <= 28) counterNotes.push(`${rsiDesc}, flagging sharp relief-rally snapback risk`);
      else counterNotes.push(`${rsiDesc} sits above 50, weakening the bearish momentum case`);
    } else {
      supportNotes.push(`${rsiDesc} (${rsi14 >= 60 ? "upper half" : rsi14 <= 40 ? "lower half" : "neutral midpoint"})`);
    }
  }

  if (macdHist !== null) {
    const macdFmt = `${macdHist >= 0 ? "+" : "-"}${formatPrice(Math.abs(macdHist))}`;
    const macdDesc = `MACD(12,26,9) histogram is ${macdHist >= 0 ? "positive" : "negative"} (${macdFmt})`;
    if (direction === "bullish") {
      if (macdHist >= 0) supportNotes.push(macdDesc);
      else counterNotes.push(`${macdDesc}, conflicting with the upward regression slope`);
    } else if (direction === "bearish") {
      if (macdHist <= 0) supportNotes.push(macdDesc);
      else counterNotes.push(`${macdDesc}, signaling fading downside acceleration`);
    } else {
      supportNotes.push(macdDesc);
    }
  }

  if (sma20 !== null && sma50 !== null) {
    const maDesc = `SMA(20) at $${formatPrice(sma20)} sits ${sma20 >= sma50 ? "above" : "below"} SMA(50) at $${formatPrice(sma50)}`;
    if ((direction === "bullish" && sma20 >= sma50) || (direction === "bearish" && sma20 < sma50) || direction === "neutral") {
      supportNotes.push(maDesc);
    } else {
      counterNotes.push(`${maDesc}, disagreeing with the shorter 20-bar direction`);
    }
  }

  if (rsv20 !== null) {
    const rsvDesc = `price holds at ${(rsv20 * 100).toFixed(0)}% of its 20-bar high-low range (RSV20)`;
    if (direction === "bullish" && rsv20 < 0.4) {
      counterNotes.push(`${rsvDesc}, near the lower half of its 20-bar range despite positive slope`);
    } else if (direction === "bearish" && rsv20 > 0.6) {
      counterNotes.push(`${rsvDesc}, sitting high in its 20-bar range despite negative slope`);
    } else {
      supportNotes.push(rsvDesc);
    }
  }

  if (cord20 !== null && cord20 < 0.05) {
    counterNotes.push(
      `20-bar return-volume correlation (CORD20) is ${cord20.toFixed(2)}, indicating moves lack consistent volume expansion`,
    );
  }
  if (resi20 !== null && Math.abs(resi20) >= 0.025) {
    counterNotes.push(
      `price trades ${formatPct(resi20)} away from its 20-bar OLS line (Bollinger %B = ${formatNum(bbPctB)}), raising mean-reversion tension`,
    );
  }
  if (counterNotes.length === 0) {
    counterNotes.push(
      `sample peak-to-trough max drawdown reached ${formatPct(risk.maxDrawdown)} (requiring ${formatPct(risk.requiredRecovery)} to recover), underscoring persistent tail risk`,
    );
  }

  claims.push({
    id: "claim-supporting",
    category: "supporting",
    title: "Supporting Evidence",
    text:
      supportNotes.length > 0
        ? `${supportNotes.join("; ").replace(/^[a-z]/, (ch) => ch.toUpperCase())}.`
        : "Limited confirming momentum alignment across moving averages and oscillators.",
    metricLabel: "Wilder RSI(14) / MACD",
    metricValue: `RSI ${formatNum(rsi14, 1)} · Hist ${macdHist !== null ? `${macdHist >= 0 ? "+" : "-"}${formatPrice(Math.abs(macdHist))}` : "N/A"}`,
    formula: "RSI = 100 - 100 / (1 + SMMA(Gain,14) / SMMA(Loss,14))",
    sourceRepo: "gs-quant",
    factorKeys: ["rsi14", "macd.histogram", "sma20", "sma50", "rsv20"],
    highlightRange: {
      startIndex: winStart14,
      endIndex: Math.max(0, last),
      overlayFocus: "rsi",
    },
  });

  const counterFocus: "bollinger" | "volume" | "rsi" | "drawdown" =
    cord20 !== null && cord20 < 0.05
      ? "volume"
      : resi20 !== null && Math.abs(resi20) >= 0.025
        ? "bollinger"
        : "drawdown";

  claims.push({
    id: "claim-counter",
    category: "counter",
    title: "Counter-Evidence & Risks",
    text: `${counterNotes.join("; ").replace(/^[a-z]/, (ch) => ch.toUpperCase())}.`,
    metricLabel: counterFocus === "volume" ? "CORD20 Flow" : counterFocus === "bollinger" ? "RESI20 / %B" : "Max Drawdown",
    metricValue:
      counterFocus === "volume"
        ? `CORD20 ${formatNum(cord20)}`
        : counterFocus === "bollinger"
          ? `RESI20 ${formatPct(resi20)} · %B ${formatNum(bbPctB)}`
          : `Max DD ${formatPct(risk.maxDrawdown)}`,
    formula:
      counterFocus === "volume"
        ? "CORD20 = Corr(C_t/C_{t-1} - 1, ln(V_t / V_{t-1}), 20)"
        : counterFocus === "bollinger"
          ? "RESI20 = (C_t - Ĉ_t) / C_t  |  %B = (C_t - Lower) / (Upper - Lower)"
          : "DD_t = C_t / max_{j≤t}(C_j) - 1  |  Recovery = 1/(1+DD) - 1",
    sourceRepo: counterFocus === "drawdown" ? "gs-quant" : "qlib",
    factorKeys:
      counterFocus === "volume"
        ? ["cord20"]
        : counterFocus === "bollinger"
          ? ["ols20.resi", "bollinger20.percentB"]
          : ["risk.maxDrawdown"],
    highlightRange: {
      startIndex: winStart20,
      endIndex: Math.max(0, last),
      overlayFocus: counterFocus,
    },
  });

  // 5. Regime-specific Invalidation Trigger strictly on the unbroken side of price!
  const atrFloor = atr14 !== null ? lastClose - 1.5 * atr14 : lastClose * 0.95;
  const atrCeil = atr14 !== null ? lastClose + 1.5 * atr14 : lastClose * 1.05;
  let invPrice = bbUpper ?? atrCeil;
  let invText = "";

  if (regimeLabel === "Persistent Uptrend") {
    // Must lie strictly below lastClose so the trigger is unbroken when issued
    invPrice = sma20 !== null && sma20 < lastClose ? sma20 : atrFloor;
    invText = `A closed bar below $${formatPrice(invPrice)} (${sma20 !== null && sma20 < lastClose ? "SMA(20) floor" : "1.5x ATR(14) structural floor"}) or a drop in 20-bar R² below 0.35 would invalidate the Persistent Uptrend reading.`;
  } else if (regimeLabel === "Persistent Downtrend") {
    // Must lie strictly above lastClose so the trigger is unbroken when issued
    invPrice = sma20 !== null && sma20 > lastClose ? sma20 : atrCeil;
    invText = `A closed bar reclaiming $${formatPrice(invPrice)} (${sma20 !== null && sma20 > lastClose ? "SMA(20) ceiling" : "1.5x ATR(14) structural ceiling"}) with positive 20-bar OLS slope would invalidate the Persistent Downtrend thesis.`;
  } else if (regimeLabel === "Volatility Compression") {
    invPrice = bbUpper ?? atrCeil;
    invText = `A decisive closed-bar break outside the Bollinger(20,2) squeeze band ($${formatPrice(bbLower ?? atrFloor)} to $${formatPrice(bbUpper ?? atrCeil)}) with expanding volume would end the Volatility Compression state.`;
  } else if (regimeLabel === "Mean-Reversion Stretch") {
    invPrice = sma20 ?? lastClose;
    invText = `A reversion back through the 20-bar mean ($${formatPrice(invPrice)}) or a sustained 20-bar R² climb above 0.55 would resolve the Mean-Reversion Stretch into balance or trend.`;
  } else {
    invPrice = bbUpper ?? atrCeil;
    invText = `A closed-bar breakout outside the Bollinger(20,2) envelope ($${formatPrice(bbLower ?? atrFloor)} to $${formatPrice(bbUpper ?? atrCeil)}) backed by positive CORD20 would end the ${regimeLabel} regime.`;
  }

  claims.push({
    id: "claim-invalidation",
    category: "invalidation",
    title: "Invalidation Trigger",
    text: invText,
    metricLabel: "Structural Level",
    metricValue: `$${formatPrice(invPrice)} (ATR14 $${formatPrice(atr14 ?? 0)})`,
    formula: "ATR14 = SMMA(max(H-L, |H-C_{t-1}|, |L-C_{t-1}|), 14)",
    sourceRepo: "composite",
    factorKeys: ["atr14", "sma20", "bollinger20.upper", "bollinger20.lower"],
    highlightRange: {
      startIndex: Math.max(0, last - 9),
      endIndex: Math.max(0, last),
      priceLevel: invPrice,
      overlayFocus: "bollinger",
    },
  });

  const warnings = [...(input.warnings ?? [])];
  if (mixedLiveFixtureBench && risk.benchmarkNote) {
    warnings.push(risk.benchmarkNote);
  }
  if (source.mode === "fixture") {
    warnings.push("Displaying deterministic offline fixture bars (no live market connection used).");
  } else if (source.stale) {
    warnings.push("Serving cached market data because live upstream provider was temporarily unavailable.");
  }

  return {
    id: stableSnapshotId({
      symbol: instrument.symbol,
      interval,
      lastTs: lastBar?.timestamp ?? 0,
      lastClose,
      barCount: n,
      isFixture: source.mode === "fixture",
      sigma: sigmaAnnual,
    }),
    instrument,
    interval,
    asOf: lastBar ? new Date(lastBar.timestamp).toISOString() : new Date().toISOString(),
    lastClosedBarTimestamp: lastBar?.timestamp ?? 0,
    source,
    conventions,
    bars,
    indicators,
    factors,
    risk,
    volatilityCone: {
      volSource,
      sigmaAnnual: coneCalc.sigmaAnnual,
      driftAnnual: coneCalc.driftAnnual,
      horizons: coneCalc.horizons,
    },
    creditHealth,
    regime: {
      label: regimeLabel,
      direction,
      summary: regimeSummary,
      trendConsistency: rsqr20,
      trendSlope: beta20,
    },
    claims,
    warnings,
    engineVersion: ENGINE_VERSION,
  };
}
