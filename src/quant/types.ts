export type AssetClass = "equity" | "crypto" | "etf";
export type Interval = "15m" | "1h" | "4h" | "1d" | "1w";
export type DataMode = "live" | "cached" | "fixture";

export interface RawBar {
  timestamp: number; // UTC ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isComplete?: boolean;
}

export interface Bar {
  timestamp: number; // UTC ms (bar open time)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface NormalizeResult {
  bars: Bar[];
  droppedIncomplete: number;
  deduplicated: number;
  rejectedInvalid: number;
  warnings: string[];
}

export interface Instrument {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  benchmarkSymbol: string;
  currency: string;
  sector?: string;
}

export interface CalculationConventions {
  annualizationFactor: number; // 252 for daily equities/ETFs, 365 for daily crypto
  stdDdof: 1;
  rsiWindow: number;
  bollingerWindow: number;
  bollingerK: number;
  macdFast: number;
  macdSlow: number;
  macdSignal: number;
  atrWindow: number;
  riskFreeRateAnnual: number;
}

export interface BollingerSeries {
  middle: Array<number | null>;
  upper: Array<number | null>;
  lower: Array<number | null>;
  bandwidth: Array<number | null>;
  percentB: Array<number | null>;
  bandwidthPercentile: Array<number | null>;
}

export interface MacdSeries {
  line: Array<number | null>;
  signal: Array<number | null>;
  histogram: Array<number | null>;
}

export interface RsiSeries {
  values: Array<number | null>;
  flatFlags: boolean[];
}

export interface IndicatorSeries {
  sma20: Array<number | null>;
  sma50: Array<number | null>;
  sma200: Array<number | null>;
  ema12: Array<number | null>;
  ema26: Array<number | null>;
  rsi14: RsiSeries;
  bollinger20: BollingerSeries;
  macd: MacdSeries;
  atr14: Array<number | null>;
  returnsSimple: Array<number | null>;
  returnsLog: Array<number | null>;
  realizedVol20: Array<number | null>;
  realizedVol60: Array<number | null>;
  ewmaVol: Array<number | null>;
  zscore20: Array<number | null>;
  robustZscore20: Array<number | null>;
  winsorizedReturns20: Array<number | null>;
}

export interface KbarFactors {
  kmid: number[];
  klen: number[];
  kmid2: Array<number | null>;
  kup: number[];
  kup2: Array<number | null>;
  klow: number[];
  klow2: Array<number | null>;
  ksft: number[];
  ksft2: Array<number | null>;
}

export interface OlsWindowSeries {
  beta: Array<number | null>; // normalized slope = slope / close
  rawSlope: Array<number | null>;
  intercept: Array<number | null>;
  rsqr: Array<number | null>; // R^2 in [0, 1], null on constant window
  resi: Array<number | null>; // normalized last residual = (close - fitted) / close
  fitted: Array<number | null>; // fitted close value at t
}

export interface QlibFactorSeries {
  kbar: KbarFactors;
  roc5: Array<number | null>; // conventional signed return: C_t/C_{t-5} - 1
  roc20: Array<number | null>;
  roc60: Array<number | null>;
  qlibRoc20: Array<number | null>; // exact Qlib orientation: C_{t-20}/C_t
  maDist20: Array<number | null>; // conventional: C_t/MA20 - 1
  maDist60: Array<number | null>;
  std20: Array<number | null>; // rolling std / close
  std60: Array<number | null>;
  ols20: OlsWindowSeries;
  ols60: OlsWindowSeries;
  rsv14: Array<number | null>; // stochastic position (C - L14)/(H14 - L14)
  rsv20: Array<number | null>;
  imax20: Array<number | null>; // normalized bars since 20-bar high (0..1)
  imin20: Array<number | null>; // normalized bars since 20-bar low (0..1)
  corr20: Array<number | null>; // price-volume Pearson correlation
  cord20: Array<number | null>; // return-volume-change Pearson correlation
}

export interface RiskSummary {
  annualizedReturnCompound: number | null;
  annualizedReturnArithmetic: number | null;
  annualizedVolatility: number | null;
  ewmaVolatility: number | null;
  maxDrawdown: number; // negative decimal e.g. -0.25
  requiredRecovery: number; // positive decimal e.g. 0.3333
  currentDrawdown: number;
  sharpeRatio: number | null;
  sortinoRatio: number | null;
  betaVsBenchmark: number | null;
  correlationVsBenchmark: number | null;
  benchmarkSymbol: string;
  benchmarkNote?: string;
  underwaterSeries: number[]; // <= 0 per bar
  sampleBars: number;
}

export interface VolatilityConeHorizon {
  days: number;
  years: number;
  straddleExpectedMovePct: number; // sqrt(2/pi) * sigma * sqrt(T)
  straddleExpectedMoveAbs: number;
  exactBsStraddlePct: number;
  quantiles: {
    p05: number;
    p25: number;
    p50: number;
    p75: number;
    p95: number;
  };
  monteCarloSummary: {
    seed: number;
    paths: number;
    mean: number;
    p05: number;
    p50: number;
    p95: number;
    samplePaths: number[][]; // 12 representative paths for visual overlay
  };
}

export interface StraddleBreakevenResult {
  strike: number;
  callPremium: number;
  putPremium: number;
  totalPremium: number;
  lowerBreakeven: number;
  upperBreakeven: number;
  moveRequiredPct: number;
}

export interface AltmanInputs {
  workingCapital: number;
  retainedEarnings: number;
  ebit: number;
  bookEquity: number;
  totalAssets: number;
  totalLiabilities: number;
  filedDate: string; // YYYY-MM-DD
  periodEnd: string;
  sourceLabel: string;
}

export type CreditHealthResult =
  | {
      status: "available";
      formulaVersion: "altman-z-double-prime-book-equity-1995";
      score: number;
      zone: "safe" | "grey" | "distress";
      indicativeRating: string;
      ratios: { x1: number; x2: number; x3: number; x4: number };
      filedDate: string;
      periodEnd: string;
      sourceLabel: string;
      asOfDate: string;
    }
  | {
      status: "not_applicable";
      reason: string;
      educationalNote: string;
    }
  | {
      status: "missing_inputs";
      missingFields: string[];
      reason: string;
    };

export type RegimeLabel =
  | "Persistent Uptrend"
  | "Persistent Downtrend"
  | "Volatility Compression"
  | "Mean-Reversion Stretch"
  | "Range-Bound / Choppy"
  | "Insufficient History";

export interface EvidenceClaim {
  id: string;
  category: "observation" | "meaning" | "supporting" | "counter" | "invalidation";
  title: string;
  text: string;
  metricLabel: string;
  metricValue: string;
  formula: string;
  sourceRepo: "qlib" | "gs-quant" | "jpmorgan" | "composite";
  factorKeys: string[];
  highlightRange: {
    startIndex: number;
    endIndex: number;
    priceLevel?: number;
    overlayFocus?: "regression" | "bollinger" | "rsi" | "volume" | "drawdown" | "cone";
  };
}

export interface DataSourceInfo {
  provider: string;
  mode: DataMode;
  fetchedAt: string;
  stale: boolean;
  note?: string;
}

export interface AnalysisSnapshot {
  id: string;
  instrument: Instrument;
  interval: Interval;
  asOf: string;
  lastClosedBarTimestamp: number;
  source: DataSourceInfo;
  conventions: CalculationConventions;
  bars: Bar[];
  indicators: IndicatorSeries;
  factors: QlibFactorSeries;
  risk: RiskSummary;
  volatilityCone: {
    volSource: "realized-20d" | "ewma" | "manual-iv";
    sigmaAnnual: number;
    driftAnnual: number;
    horizons: VolatilityConeHorizon[];
  };
  creditHealth: CreditHealthResult;
  regime: {
    label: RegimeLabel;
    direction: "bullish" | "bearish" | "neutral";
    summary: string;
    trendConsistency: number | null; // RSQR20
    trendSlope: number | null; // BETA20
  };
  claims: EvidenceClaim[];
  warnings: string[];
  engineVersion: string;
}
