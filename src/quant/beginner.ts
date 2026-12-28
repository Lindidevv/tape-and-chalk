import { formatPct, formatPrice } from "./format";
import type { AnalysisSnapshot } from "./types";

export type BeginnerMood = "bullish" | "bearish" | "neutral";
export type MeterTone = "positive" | "negative" | "caution" | "neutral";

export interface BeginnerMeter {
  id: "trend" | "momentum" | "volatility" | "position";
  label: string;
  score: number; // 0..100 visual scale
  zoneLabel: string;
  tone: MeterTone;
  rawMetric: string;
  whatItIs: string;
  whatItSaysNow: string;
  whyItMatters: string;
}

export type ChartGuideId = "candles" | "averages" | "bollinger" | "trend" | "cone" | "rsi";

export interface ChartLineGuide {
  id: ChartGuideId;
  plainName: string;
  quantAlias: string;
  liveReadout: string;
  howToRead: string;
  whyItMatters: string;
  highlightRange: [number, number];
}

export interface GuidedTourStep {
  stepNumber: number;
  title: string;
  guideId: ChartGuideId;
  body: string;
  takeaway: string;
  highlightRange: [number, number];
  recommendedSubPane: "rsi" | "macd" | "volume" | "drawdown";
}

export interface BeginnerBrief {
  mood: BeginnerMood;
  headline: string;
  summary: string;
  whatToWatchNext: string;
  keyLevels: {
    currentPriceLabel: string;
    recentFloorLabel: string;
    recentCeilingLabel: string;
    expected14dMoveLabel: string;
    expected14dMovePctLabel: string;
    expected14dMoveDollarsLabel: string;
  };
  meters: BeginnerMeter[];
  chartGuides: ChartLineGuide[];
  tourSteps: GuidedTourStep[];
}

function clampScore(v: number): number {
  if (!Number.isFinite(v)) return 50;
  return Math.max(0, Math.min(100, Math.round(v)));
}

function safeRange(endIdx: number, lookback: number): [number, number] {
  const safeEnd = Math.max(0, endIdx);
  const start = Math.max(0, safeEnd - Math.max(1, lookback) + 1);
  return [start, safeEnd];
}

/**
 * Seam 8: Translates an institutional AnalysisSnapshot into a deterministic,
 * plain-English beginner brief, 4 visual gauges, clickable chart-line guides
 * covering every plotted layer, and a 4-step Guided Chart Tour.
 */
export function buildBeginnerBrief(snapshot: AnalysisSnapshot): BeginnerBrief {
  const lastIdx = Math.max(0, snapshot.bars.length - 1);
  const lastBar = snapshot.bars[lastIdx];
  const lastClose = lastBar?.close ?? 0;
  const priceStr = `$${formatPrice(lastClose)}`;

  const winStart = Math.max(0, lastIdx - 19);
  let recentLow = Infinity;
  let recentHigh = -Infinity;
  for (let i = winStart; i <= lastIdx; i++) {
    const b = snapshot.bars[i];
    if (!b) continue;
    if (b.low < recentLow) recentLow = b.low;
    if (b.high > recentHigh) recentHigh = b.high;
  }
  if (!Number.isFinite(recentLow)) recentLow = lastClose;
  if (!Number.isFinite(recentHigh)) recentHigh = lastClose;

  const rsi = snapshot.indicators.rsi14.values[lastIdx];
  const sma20 = snapshot.indicators.sma20[lastIdx];
  const sma50 = snapshot.indicators.sma50[lastIdx];
  const rsqr = snapshot.factors.ols20.rsqr[lastIdx];
  const beta = snapshot.factors.ols20.beta[lastIdx];
  const roc20 = snapshot.factors.roc20[lastIdx];
  const bbUpper = snapshot.indicators.bollinger20.upper[lastIdx];
  const bbLower = snapshot.indicators.bollinger20.lower[lastIdx];
  const bbMid = snapshot.indicators.bollinger20.middle[lastIdx];
  const bbPctB = snapshot.indicators.bollinger20.percentB[lastIdx];
  const bbWidthPct = snapshot.indicators.bollinger20.bandwidthPercentile[lastIdx]; // already 0..100
  const rsv20 = snapshot.factors.rsv20[lastIdx];

  const isManualIv = snapshot.volatilityCone.volSource === "manual-iv";
  const volAnnual = snapshot.volatilityCone.sigmaAnnual;
  const horizon14 =
    snapshot.volatilityCone.horizons.find((h) => h.days === 14) ??
    snapshot.volatilityCone.horizons[0];
  const expMovePct = horizon14?.straddleExpectedMovePct ?? 0;
  const expMoveDollars = horizon14?.straddleExpectedMoveAbs ?? 0;

  const mood: BeginnerMood = snapshot.regime.direction;
  const sym = snapshot.instrument.symbol;
  const name = snapshot.instrument.name;

  const rocStr = roc20 !== null && Number.isFinite(roc20) ? formatPct(roc20) : "0.00%";
  const rsqrPct = rsqr !== null && Number.isFinite(rsqr) ? `${Math.round(rsqr * 100)}%` : "N/A";
  const expPctStr = Number.isFinite(expMovePct) ? `±${(expMovePct * 100).toFixed(1)}%` : "N/A";
  const expDollarsStr = `(±$${formatPrice(expMoveDollars)})`;
  const coneLabel = isManualIv ? "14-Day Implied-Vol Cone" : "14-Day Realized-Vol Cone";

  let headline: string;
  let summary: string;
  if (mood === "bullish") {
    headline = `${name} is in a steady upward trend`;
    summary = `${sym} last closed at ${priceStr} (${rocStr} over the last 20 candles). Buyers have stepped in consistently (trend smoothness ${rsqrPct}), and normal 14-day swings sit around ${expPctStr}.`;
  } else if (mood === "bearish") {
    headline = `${name} is under steady downward pressure`;
    summary = `${sym} last closed at ${priceStr} (${rocStr} over the last 20 candles). Sellers have controlled the recent direction (trend smoothness ${rsqrPct}), with normal 14-day swings around ${expPctStr}.`;
  } else if (snapshot.regime.label === "Volatility Compression") {
    headline = `${name} is coiled in a tight quiet range`;
    summary = `${sym} last closed at ${priceStr} (${rocStr} over the last 20 candles). Daily price swings have shrunk unusually tight, which often precedes a sharper breakout once buyers or sellers win control.`;
  } else {
    headline = `${name} is moving sideways without a clear trend`;
    summary = `${sym} last closed at ${priceStr} (${rocStr} over the last 20 candles). Price is rotating back and forth between recent floor ($${formatPrice(recentLow)}) and ceiling ($${formatPrice(recentHigh)}) rather than trending in one straight direction.`;
  }

  const whatToWatchNext =
    mood === "bullish"
      ? `Watch whether closed candles keep holding above the 20-candle floor ($${formatPrice(recentLow)}); a decisive close below it would break the current uptrend.`
      : mood === "bearish"
        ? `Watch whether buyers can reclaim a closed candle above the 20-candle ceiling ($${formatPrice(recentHigh)}) with stronger volume before assuming the drop has ended.`
        : `Watch for a closed candle cleanly above $${formatPrice(recentHigh)} (upward breakout) or below $${formatPrice(recentLow)} (downward breakdown) backed by rising volume.`;

  // 1. Trend Clarity Meter
  const rawRsqr = rsqr !== null && Number.isFinite(rsqr) ? rsqr : 0;
  const trendSlopeSign = beta !== null && Number.isFinite(beta) ? Math.sign(beta) : 0;
  const trendScore = clampScore(rawRsqr * 100);
  const trendZone =
    rawRsqr >= 0.65
      ? trendSlopeSign >= 0
        ? "Clean Uptrend"
        : "Clean Downtrend"
      : rawRsqr >= 0.35
        ? "Developing Move"
        : "Choppy / Sideways";
  const trendTone: MeterTone =
    rawRsqr >= 0.65 ? (trendSlopeSign >= 0 ? "positive" : "negative") : "caution";

  const trendWhatNow =
    rawRsqr >= 0.65
      ? `Trend smoothness is high (${trendScore}/100) pointing ${trendSlopeSign >= 0 ? "upward" : "downward"}. Recent candles are lining up neatly.`
      : rawRsqr >= 0.35
        ? `Trend smoothness is moderate (${trendScore}/100) tilted ${trendSlopeSign >= 0 ? "upward" : "downward"}: a directional move is forming, though pullbacks remain noisy.`
        : `Trend smoothness is low (${trendScore}/100), meaning price is chopping sideways rather than marching cleanly in one direction.`;

  const trendMeter: BeginnerMeter = {
    id: "trend",
    label: "Trend Clarity",
    score: trendScore,
    zoneLabel: trendZone,
    tone: trendTone,
    rawMetric: `R² ${rawRsqr.toFixed(2)}`,
    whatItIs:
      "Measures how cleanly price is travelling in one straight direction over the last 20 candles instead of zig-zagging.",
    whatItSaysNow: trendWhatNow,
    whyItMatters:
      "Trend-following ideas work best when Trend Clarity is high (>65). When it is low, breakout signals often reverse and trap beginners.",
  };

  // 2. Momentum Balance Meter
  const rsiVal = rsi !== null && Number.isFinite(rsi) ? rsi : 50;
  const momentumScore = clampScore(rsiVal);
  const momentumZone =
    rsiVal >= 70
      ? "Stretched High"
      : rsiVal >= 58
        ? "Buyer Control"
        : rsiVal <= 30
          ? "Stretched Low"
          : rsiVal <= 42
            ? "Seller Pressure"
            : "Balanced Middle";
  const momentumTone: MeterTone =
    rsiVal >= 70 || rsiVal <= 30
      ? "caution"
      : rsiVal >= 55
        ? "positive"
        : rsiVal <= 45
          ? "negative"
          : "neutral";

  const momentumMeter: BeginnerMeter = {
    id: "momentum",
    label: "Buying vs. Selling Speed",
    score: momentumScore,
    zoneLabel: momentumZone,
    tone: momentumTone,
    rawMetric: `RSI ${rsiVal.toFixed(1)}`,
    whatItIs:
      "Tracks the balance of recent up-days versus down-days on a 0 to 100 speedometer (known as RSI).",
    whatItSaysNow:
      rsiVal >= 70
        ? `Reading ${rsiVal.toFixed(1)}/100: buyers have pushed price up fast and it is stretched high.`
        : rsiVal <= 30
          ? `Reading ${rsiVal.toFixed(1)}/100: sellers have pushed price down hard and it is stretched low.`
          : `Reading ${rsiVal.toFixed(1)}/100: ${momentumZone.toLowerCase()}, without extreme panic or euphoria.`,
    whyItMatters:
      "Helps you avoid chasing a rally right after it overheated (>70) or assuming a falling knife has already stopped (<30).",
  };

  // 3. Volatility / Risk Heat Meter (strictly synced with volatilityCone.sigmaAnnual)
  const volNum = Number.isFinite(volAnnual) ? volAnnual : 0;
  const volScore = clampScore(volNum * 100);
  const volZone =
    volNum >= 0.75
      ? "High Swings"
      : volNum >= 0.4
        ? "Active Swings"
        : volNum >= 0.18
          ? "Moderate Calm"
          : "Very Quiet";
  const volTone: MeterTone =
    volNum >= 0.75 ? "negative" : volNum >= 0.4 ? "caution" : "positive";

  const volatilityMeter: BeginnerMeter = {
    id: "volatility",
    label: "Price Swing Risk",
    score: volScore,
    zoneLabel: volZone,
    tone: volTone,
    rawMetric: `${(volNum * 100).toFixed(0)}% yr vol`,
    whatItIs:
      "Shows how wildly this asset normally jumps up and down. Higher numbers mean bigger dollar swings in both directions.",
    whatItSaysNow: `Using ${isManualIv ? "your manual implied" : "recent realized"} volatility (${(volNum * 100).toFixed(1)}% annualized), a typical 14-day move is ${expPctStr} ${expDollarsStr}.`,
    whyItMatters:
      "Position sizing matters more than entry timing: an asset with 65% annual swings moves roughly 3x faster than a calm 20% index.",
  };

  // 4. Range Position Meter
  const rsvVal = rsv20 !== null && Number.isFinite(rsv20) ? rsv20 * 100 : 50;
  const posScore = clampScore(rsvVal);
  const posZone =
    posScore >= 80
      ? "Near 20-Bar High"
      : posScore <= 20
        ? "Near 20-Bar Low"
        : "Mid-Range";
  const posTone: MeterTone =
    posScore >= 80 ? "positive" : posScore <= 20 ? "negative" : "neutral";

  const positionMeter: BeginnerMeter = {
    id: "position",
    label: "Where Price Sits",
    score: posScore,
    zoneLabel: posZone,
    tone: posTone,
    rawMetric: `${posScore}% of range`,
    whatItIs:
      "Shows whether today's price is sitting near the floor (0%) or the ceiling (100%) of the last 20 candles.",
    whatItSaysNow: `Price (${priceStr}) sits at ${posScore}% between its recent floor ($${formatPrice(recentLow)}) and ceiling ($${formatPrice(recentHigh)}).`,
    whyItMatters:
      "Gives instant context so you know whether you are looking at a price near recent highs, near recent support, or right in the middle.",
  };

  const meters: BeginnerMeter[] = [trendMeter, momentumMeter, volatilityMeter, positionMeter];

  // Interactive Chart-Line Guides covering ALL 6 plotted chart layers
  const bbReadout =
    bbUpper !== null && bbLower !== null && bbMid !== null
      ? `Floor $${formatPrice(bbLower)} · Mid $${formatPrice(bbMid)} · Ceiling $${formatPrice(bbUpper)}`
      : `Current ${priceStr}`;
  const pctBStr = bbPctB !== null && Number.isFinite(bbPctB) ? `${Math.round(bbPctB * 100)}%` : "50%";
  const widthPctStr =
    bbWidthPct !== null && Number.isFinite(bbWidthPct)
      ? `${Math.max(0, Math.min(100, Math.round(bbWidthPct)))}th percentile width`
      : "normal width";

  const avgReadout =
    sma20 !== null && sma50 !== null
      ? `20-bar avg $${formatPrice(sma20)} (${sma20 >= sma50 ? "above" : "below"} 50-bar avg $${formatPrice(sma50)})`
      : sma20 !== null
        ? `20-bar avg $${formatPrice(sma20)}`
        : `Warming up averages`;

  const chartGuides: ChartLineGuide[] = [
    {
      id: "candles",
      plainName: "Price Candles",
      quantAlias: "Closed OHLCV Bars",
      liveReadout: `Last closed candle: ${priceStr}`,
      howToRead:
        "Each green candle means price finished higher than it opened; each rose-red candle means it finished lower. The thin wicks show the highest and lowest price reached before closing.",
      whyItMatters:
        "We exclude the unfinished live candle so shapes never flicker or repaint mid-day, keeping every signal honest.",
      highlightRange: safeRange(lastIdx, 12),
    },
    {
      id: "averages",
      plainName: "Moving Averages (20 & 50)",
      quantAlias: "SMA 20 & SMA 50",
      liveReadout: avgReadout,
      howToRead:
        "The smooth green curve averages the last 20 closes; the soft grey curve averages the last 50 closes. When the faster 20-bar line stays above the slower 50-bar line, the medium-term backdrop leans upward.",
      whyItMatters:
        "Moving averages filter out single-day panic spikes and act as dynamic balance lines that beginners can scan in one glance.",
      highlightRange: safeRange(lastIdx, 30),
    },
    {
      id: "trend",
      plainName: "Trend Best-Fit Line",
      quantAlias: "20-Bar OLS Regression",
      liveReadout: `Smoothness ${trendScore}/100 (${trendZone})`,
      howToRead:
        "The dashed cyan straight line cuts through the last 20 closes to show the true underlying slope without single-day noise.",
      whyItMatters:
        "When candles hug this line tightly, the trend is orderly. When candles scatter far from it, price is noisy and harder to time.",
      highlightRange: safeRange(lastIdx, 20),
    },
    {
      id: "bollinger",
      plainName: "Normal Price Envelope",
      quantAlias: "Bollinger Bands (20, 2σ)",
      liveReadout: `${bbReadout} (${widthPctStr})`,
      howToRead:
        "The shaded ribbon wraps around the 20-candle average. Wide ribbons mean choppy big swings; pinched narrow ribbons mean quiet energy building up.",
      whyItMatters: `Price currently sits at ${pctBStr} of this envelope. Touching the outer edge does not mean instant reversal, it warns you price is stretched.`,
      highlightRange: safeRange(lastIdx, 24),
    },
    {
      id: "cone",
      plainName: coneLabel,
      quantAlias: isManualIv ? "Zero-Drift Manual IV Cone" : "Zero-Drift Realized-Vol Cone",
      liveReadout: `Typical 14d move: ${expPctStr} ${expDollarsStr}`,
      howToRead: isManualIv
        ? "The shaded fan extending to the right uses your entered implied volatility to show where price could reasonably land over 14 days assuming zero directional bias."
        : "The shaded fan extending to the right uses recent realized volatility (not a directional prediction) to show where price could reasonably land over the next 14 days.",
      whyItMatters:
        "Teaches realistic expectations: instead of guessing one exact future price, pros plan around probability ranges.",
      highlightRange: safeRange(lastIdx, 8),
    },
    {
      id: "rsi",
      plainName: "Momentum Speedometer",
      quantAlias: "Wilder RSI (14)",
      liveReadout: `RSI ${rsiVal.toFixed(1)} · ${momentumZone}`,
      howToRead:
        "The bottom amber line moves between 0 and 100. Readings above 70 mean rapid buying stretch; readings below 30 mean heavy selling stretch; 50 is neutral.",
      whyItMatters:
        "Combines with trend direction so you can tell the difference between healthy strength and an overextended spike.",
      highlightRange: safeRange(lastIdx, 14),
    },
  ];

  // Four-Step Guided Chart Tour
  const tourSteps: GuidedTourStep[] = [
    {
      stepNumber: 1,
      title: "Start with the Candles (Price Action)",
      guideId: "candles",
      body: `Look at the last 12 green and rose bars on ${sym}. ${sym} closed at ${priceStr}, sitting between its 20-candle floor ($${formatPrice(recentLow)}) and ceiling ($${formatPrice(recentHigh)}).`,
      takeaway: "Always look at where price sits inside its recent range before checking any indicator.",
      highlightRange: safeRange(lastIdx, 12),
      recommendedSubPane: "volume",
    },
    {
      stepNumber: 2,
      title: "Check Direction & Smoothness (Trend Line)",
      guideId: "trend",
      body: `The dashed cyan line shows the 20-candle path of best fit. Right now Trend Clarity is ${trendScore}/100 (${trendZone}), so ${rawRsqr >= 0.55 ? "price is following a clear slope" : rawRsqr >= 0.35 ? "a directional move is starting to build" : "price is mostly rotating sideways"}.`,
      takeaway: "High clarity (>65) favors trend following; low clarity (<35) warns you not to chase breakouts.",
      highlightRange: safeRange(lastIdx, 20),
      recommendedSubPane: "macd",
    },
    {
      stepNumber: 3,
      title: "Read the Speedometer (RSI Momentum)",
      guideId: "rsi",
      body: `Look at the lower pane: Momentum sits at ${rsiVal.toFixed(1)} out of 100 (${momentumZone}). ${rsiVal >= 70 ? "Buying has been unusually stretched." : rsiVal <= 30 ? "Selling has been unusually heavy." : "Neither side is at an extreme right now."}`,
      takeaway: "Use RSI to spot stretched emotions, never as a standalone buy or sell trigger.",
      highlightRange: safeRange(lastIdx, 14),
      recommendedSubPane: "rsi",
    },
    {
      stepNumber: 4,
      title: `Measure Risk Before Anything Else (${coneLabel})`,
      guideId: "cone",
      body: `The shaded fan to the right shows how wide a typical 14-day move is: roughly ${expPctStr} ${expDollarsStr} based on ${(volNum * 100).toFixed(0)}% annual ${isManualIv ? "implied" : "realized"} volatility.`,
      takeaway: "Good traders decide how much swing they can tolerate before they ever care about upside.",
      highlightRange: safeRange(lastIdx, 10),
      recommendedSubPane: "drawdown",
    },
  ];

  return {
    mood,
    headline,
    summary,
    whatToWatchNext,
    keyLevels: {
      currentPriceLabel: priceStr,
      recentFloorLabel: `$${formatPrice(recentLow)}`,
      recentCeilingLabel: `$${formatPrice(recentHigh)}`,
      expected14dMoveLabel: `${expPctStr} ${expDollarsStr}`,
      expected14dMovePctLabel: expPctStr,
      expected14dMoveDollarsLabel: expDollarsStr,
    },
    meters,
    chartGuides,
    tourSteps,
  };
}
