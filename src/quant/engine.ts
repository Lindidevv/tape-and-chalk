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

export const ENGINE_VERSION = "1.0.0-tape-and-chalk";

export interface AnalyzeMarketInput {
  instrument: Instrument;
  interval: Interval;
  bars: Bar[];
  benchmarkBars?: Bar[];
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
  // 4h bars: 6 per day for 24/7 crypto, ~2 per trading day for equities
  return assetClass === "crypto" ? 365 * 6 : 252 * 2;
}

function fmtPct(v: number | null, signed = true): string {
  if (v === null || !Number.isFinite(v)) return "N/A";
  const p = v * 100;
  const sign = signed && p > 0 ? "+" : "";
  return `${sign}${p.toFixed(2)}%`;
}

function fmtNum(v: number | null, digits = 2): string {
  if (v === null || !Number.isFinite(v)) return "N/A";
  return v.toFixed(digits);
}

function fmtPrice(v: number): string {
  if (v >= 1000) return v.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  if (v >= 1) return v.toFixed(2);
  if (v >= 0.01) return v.toFixed(4);
  return v.toFixed(6);
}

function stableSnapshotId(symbol: string, interval: Interval, lastTs: number, barCount: number): string {
  const cleanSym = symbol.toLowerCase().replace(/[^a-z0-9]/g, "");
  return `snap-${cleanSym}-${interval}-${lastTs}-${barCount}`;
}

/**
 * Seam 5: Pure deterministic market analysis engine.
 * Produces an immutable `AnalysisSnapshot` shared across charts, CLI, reports, and Socratic tutor.
 * Never outputs black-box buy/sell calls; always structures findings as:
 * Observation -> Meaning -> Supporting Evidence -> Counter-Evidence -> Invalidation Trigger.
 */
export function analyzeMarket(input: AnalyzeMarketInput): AnalysisSnapshot {
  const { instrument, interval, bars, benchmarkBars, source } = input;
  const n = bars.length;
  const last = n - 1;
  const annualizationFactor = getAnnualizationFactor(instrument.assetClass, interval);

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
  const risk = computeRiskSummary(bars, {
    annualizationFactor,
    riskFreeRateAnnual: conventions.riskFreeRateAnnual,
    benchmarkBars,
    benchmarkSymbol: instrument.benchmarkSymbol,
  });

  const lastBar = bars[last];
  const lastClose = lastBar?.close ?? 0;
  const asOfDate = lastBar ? new Date(lastBar.timestamp).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);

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

  // Volatility cone (realized 20d or EWMA or manual IV)
  const realized20 = last >= 0 ? indicators.realizedVol20[last] : null;
  const ewmaV = last >= 0 ? indicators.ewmaVol[last] : null;
  const hasManualIv = typeof input.manualImpliedVol === "number" && Number.isFinite(input.manualImpliedVol) && input.manualImpliedVol > 0;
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
    annualizationFactor,
    horizonsDays: [5, 14, 30],
    seed: (lastBar?.timestamp ?? 20261228) % 1_000_000,
    paths: 300,
  });

  // Credit health (Altman Z'' book-equity model)
  const creditHealth = computeAltmanZDoublePrime({
    assetClass: instrument.assetClass,
    sector: instrument.sector,
    asOfDate,
    inputs: input.altmanInputs ?? null,
  });

  // Regime classification (explicitly guards against mistaking negative-slope high R^2 for bullish!)
  let regimeLabel: RegimeLabel = "Range-Bound / Choppy";
  let direction: "bullish" | "bearish" | "neutral" = "neutral";
  let regimeSummary = "Price lacks linear directional persistence; mean-reversion and breakout levels dominate.";

  if (n < 25 || beta20 === null) {
    regimeLabel = "Insufficient History";
    direction = "neutral";
    regimeSummary = `Only ${n} closed bars available; at least 25 closed bars are needed for reliable 20-bar regression and oscillator readings.`;
  } else if (bbBwPct !== null && bbBwPct <= 18 && (rsqr20 === null || rsqr20 < 0.55)) {
    regimeLabel = "Volatility Compression";
    direction = beta20 > 0 ? "bullish" : beta20 < 0 ? "bearish" : "neutral";
    regimeSummary = `Bollinger bandwidth sits at its ${bbBwPct.toFixed(0)}th trailing percentile. Compression flags energy buildup for range expansion, NOT direction.`;
  } else if (rsqr20 !== null && rsqr20 >= 0.5 && beta20 > 0) {
    regimeLabel = "Persistent Uptrend";
    direction = "bullish";
    regimeSummary = `20-bar OLS regression shows an orderly upward path (R² = ${rsqr20.toFixed(2)}, slope = ${fmtPct(beta20)}/bar) rather than noisy spikes.`;
  } else if (rsqr20 !== null && rsqr20 >= 0.5 && beta20 < 0) {
    regimeLabel = "Persistent Downtrend";
    direction = "bearish";
    regimeSummary = `20-bar OLS regression shows a disciplined downward trajectory (R² = ${rsqr20.toFixed(2)}, slope = ${fmtPct(beta20)}/bar). High R² measures consistency, never bullishness.`;
  } else if (resi20 !== null && Math.abs(resi20) >= 0.035) {
    regimeLabel = "Mean-Reversion Stretch";
    // Only mark directional if slope and stretch agree; a bounce inside a negative slope is neutral/stretched
    direction =
      resi20 > 0 && beta20 > 0
        ? "bullish"
        : resi20 < 0 && beta20 < 0
          ? "bearish"
          : "neutral";
    regimeSummary = `Price sits ${fmtPct(resi20)} away from its 20-bar fitted trend line (slope ${fmtPct(beta20)}/bar) with modest linearity (R² = ${fmtNum(rsqr20)}).`;
  } else {
    regimeLabel = "Range-Bound / Choppy";
    direction = "neutral";
    regimeSummary = `Low 20-bar trend linearity (R² = ${fmtNum(rsqr20)}) indicates two-sided rotation where trend-following breakouts frequently whipsaw.`;
  }

  const winStart20 = Math.max(0, last - 19);
  const winStart14 = Math.max(0, last - 13);

  // Structured 5-part institutional claims with exact chart highlight bindings
  const claims: EvidenceClaim[] = [];

  // 1. Observation
  claims.push({
    id: "claim-observation",
    category: "observation",
    title: "Market Observation",
    text: `${instrument.symbol} last closed at $${fmtPrice(lastClose)} (${fmtPct(roc20)} over 20 bars), classifying as ${regimeLabel} with 20-bar regression linearity R² = ${fmtNum(rsqr20)} and slope ${fmtPct(beta20)}/bar.`,
    metricLabel: "20-Bar RSQR / Slope",
    metricValue: `R² ${fmtNum(rsqr20)} · ${fmtPct(beta20)}/bar`,
    formula: "R² = 1 - Σ(C_i - Ĉ_i)² / Σ(C_i - C̄)²  |  BETA20 = slope / C_t",
    sourceRepo: "qlib",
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
    text: `${regimeSummary} Annualized ${volSource === "manual-iv" ? "implied" : "realized"} volatility is ${fmtPct(sigmaAnnual, false)} (${annualizationFactor}-period basis), implying a 14-day expected absolute move of ±${fmtPct(horizon14?.straddleExpectedMovePct ?? null, false)} (±$${fmtPrice(horizon14?.straddleExpectedMoveAbs ?? 0)}).`,
    metricLabel: "14D Expected Move",
    metricValue: `±${fmtPct(horizon14?.straddleExpectedMovePct ?? null, false)} (σ=${fmtPct(sigmaAnnual, false)})`,
    formula: `E[|ΔS|]/S ≈ √(2/π) · σ · √(T/${annualizationFactor})`,
    sourceRepo: "jpmorgan",
    highlightRange: {
      startIndex: Math.max(0, last - 10),
      endIndex: Math.max(0, last),
      overlayFocus: "cone",
    },
  });

  // 3. Supporting Evidence
  const supportParts: string[] = [];
  if (rsi14 !== null) {
    supportParts.push(
      `Wilder RSI(14) reads ${rsi14.toFixed(1)}${rsiFlat ? " (flat series)" : rsi14 >= 65 ? " (strong upward momentum)" : rsi14 <= 35 ? " (sustained selling pressure)" : " (balanced momentum)"}`,
    );
  }
  if (macdHist !== null) {
    supportParts.push(`MACD(12,26,9) histogram is ${macdHist >= 0 ? "positive" : "negative"} (${macdHist.toFixed(3)})`);
  }
  if (rsv20 !== null) {
    supportParts.push(`price sits at ${(rsv20 * 100).toFixed(0)}% of its 20-bar high-low range (RSV20)`);
  }
  claims.push({
    id: "claim-supporting",
    category: "supporting",
    title: "Supporting Evidence",
    text:
      supportParts.length > 0
        ? `${supportParts.join("; ")}. ${sma20 !== null && sma50 !== null ? `SMA(20) at $${fmtPrice(sma20)} sits ${sma20 >= sma50 ? "above" : "below"} SMA(50) at $${fmtPrice(sma50)}.` : ""}`
        : "Insufficient warmup history for full momentum oscillator confirmation.",
    metricLabel: "Wilder RSI(14) / MACD",
    metricValue: `RSI ${fmtNum(rsi14, 1)} · Hist ${fmtNum(macdHist, 3)}`,
    formula: "RSI = 100 - 100 / (1 + SMMA(Gain,14) / SMMA(Loss,14))",
    sourceRepo: "gs-quant",
    highlightRange: {
      startIndex: winStart14,
      endIndex: Math.max(0, last),
      overlayFocus: "rsi",
    },
  });

  // 4. Counter-Evidence
  let counterText = "";
  let counterMetric = "";
  let counterFormula = "";
  let counterFocus: "bollinger" | "volume" | "rsi" | "drawdown" = "volume";
  if (direction === "bullish" && rsi14 !== null && rsi14 >= 68 && resi20 !== null && resi20 > 0.015) {
    counterText = `Short-term extension risk: price trades ${fmtPct(resi20)} above its 20-bar OLS line while Wilder RSI(14) is elevated at ${rsi14.toFixed(1)} and Bollinger %B is ${fmtNum(bbPctB)}. Chasing highs carries asymmetric pullback risk.`;
    counterMetric = `RESI20 ${fmtPct(resi20)} · %B ${fmtNum(bbPctB)}`;
    counterFormula = "RESI20 = (C_t - Ĉ_t) / C_t  |  %B = (C_t - Lower) / (Upper - Lower)";
    counterFocus = "bollinger";
  } else if (direction === "bearish" && rsi14 !== null && rsi14 <= 32) {
    counterText = `Snapback squeeze risk: Wilder RSI(14) is compressed at ${rsi14.toFixed(1)} and price is ${fmtPct(resi20)} relative to its fitted trend. Bear-market relief rallies can be sharp even inside persistent downtrends.`;
    counterMetric = `RSI ${fmtNum(rsi14, 1)} · RESI20 ${fmtPct(resi20)}`;
    counterFormula = "RESI20 = (C_t - Ĉ_t) / C_t";
    counterFocus = "rsi";
  } else if (cord20 !== null && cord20 < 0.05) {
    counterText = `Participation warning: 20-bar return-volume correlation (CORD20) is ${cord20.toFixed(2)}, meaning price moves have not been consistently backed by expanding volume.`;
    counterMetric = `CORD20 ${cord20.toFixed(2)}`;
    counterFormula = "CORD20 = Corr(C_t/C_{t-1} - 1, ln(V_t / V_{t-1}), 20)";
    counterFocus = "volume";
  } else {
    counterText = `Historical drawdown reminder: peak-to-trough max drawdown in this sample reached ${fmtPct(risk.maxDrawdown)} (requiring ${fmtPct(risk.requiredRecovery)} to recover), underscoring that single-window indicators never eliminate tail risk.`;
    counterMetric = `Max DD ${fmtPct(risk.maxDrawdown)}`;
    counterFormula = "DD_t = C_t / max_{j≤t}(C_j) - 1  |  Recovery = 1/(1+DD) - 1";
    counterFocus = "drawdown";
  }

  claims.push({
    id: "claim-counter",
    category: "counter",
    title: "Counter-Evidence & Risks",
    text: counterText,
    metricLabel: "Key Tension",
    metricValue: counterMetric,
    formula: counterFormula,
    sourceRepo: counterFocus === "drawdown" ? "gs-quant" : "qlib",
    highlightRange: {
      startIndex: winStart20,
      endIndex: Math.max(0, last),
      overlayFocus: counterFocus,
    },
  });

  // 5. Invalidation Trigger
  const invPrice =
    direction === "bullish"
      ? sma20 ?? (atr14 !== null ? lastClose - 1.5 * atr14 : lastClose * 0.95)
      : direction === "bearish"
        ? sma20 ?? (atr14 !== null ? lastClose + 1.5 * atr14 : lastClose * 1.05)
        : bbUpper ?? lastClose * 1.04;
  const invText =
    direction === "bullish"
      ? `A daily close below $${fmtPrice(invPrice)} (20-bar mean / 1.5×ATR structural floor, ATR14 = $${fmtPrice(atr14 ?? 0)}) or a drop in 20-bar R² below 0.35 would invalidate the Persistent Uptrend reading.`
      : direction === "bearish"
        ? `A daily close reclaiming $${fmtPrice(invPrice)} (20-bar mean / 1.5×ATR ceiling, ATR14 = $${fmtPrice(atr14 ?? 0)}) with positive 20-bar OLS slope would invalidate the Persistent Downtrend thesis.`
        : `A decisive closed-bar breakout outside the Bollinger(20,2) envelope ($${fmtPrice(bbLower ?? lastClose * 0.95)} – $${fmtPrice(bbUpper ?? lastClose * 1.05)}) accompanied by positive CORD20 would end the range-bound regime.`;

  claims.push({
    id: "claim-invalidation",
    category: "invalidation",
    title: "Invalidation Trigger",
    text: invText,
    metricLabel: "Structural Level",
    metricValue: `$${fmtPrice(invPrice)} (ATR14 $${fmtPrice(atr14 ?? 0)})`,
    formula: "ATR14 = SMMA(max(H-L, |H-C_{t-1}|, |L-C_{t-1}|), 14)",
    sourceRepo: "composite",
    highlightRange: {
      startIndex: Math.max(0, last - 9),
      endIndex: Math.max(0, last),
      priceLevel: invPrice,
      overlayFocus: "bollinger",
    },
  });

  const warnings = [...(input.warnings ?? [])];
  if (source.mode === "fixture") {
    warnings.push("Displaying deterministic offline fixture bars (no live market connection used).");
  } else if (source.stale) {
    warnings.push("Serving cached market data because live upstream provider was temporarily unavailable.");
  }

  return {
    id: stableSnapshotId(instrument.symbol, interval, lastBar?.timestamp ?? 0, n),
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
