import type { AltmanInputs, Bar, Instrument, Interval } from "../quant/types";

export const WATCHLIST: Instrument[] = [
  { symbol: "BTC-USD", name: "Bitcoin", assetClass: "crypto", benchmarkSymbol: "BTC-USD", currency: "USD" },
  { symbol: "ETH-USD", name: "Ethereum", assetClass: "crypto", benchmarkSymbol: "BTC-USD", currency: "USD" },
  { symbol: "SOL-USD", name: "Solana", assetClass: "crypto", benchmarkSymbol: "BTC-USD", currency: "USD" },
  { symbol: "NVDA", name: "NVIDIA Corp.", assetClass: "equity", benchmarkSymbol: "SPY", currency: "USD", sector: "Semiconductors" },
  { symbol: "AAPL", name: "Apple Inc.", assetClass: "equity", benchmarkSymbol: "SPY", currency: "USD", sector: "Consumer Technology" },
  { symbol: "MSFT", name: "Microsoft Corp.", assetClass: "equity", benchmarkSymbol: "SPY", currency: "USD", sector: "Enterprise Software" },
  { symbol: "TSLA", name: "Tesla Inc.", assetClass: "equity", benchmarkSymbol: "SPY", currency: "USD", sector: "Automotive & Energy" },
  { symbol: "SPY", name: "SPDR S&P 500 ETF", assetClass: "etf", benchmarkSymbol: "SPY", currency: "USD" },
];

const KNOWN_ETFS = new Set(["SPY", "QQQ", "IWM", "DIA", "VTI", "VOO", "GLD", "SLV", "TLT", "XLK", "XLF", "ARKK"]);
const KNOWN_FINANCIALS = new Set(["JPM", "BAC", "GS", "MS", "C", "WFC", "BLK", "SCHW", "AIG", "MET", "PRU", "USB"]);

/**
 * Illustrative corporate balance-sheet presets (USD millions, book-equity basis)
 * derived from historical Form 10-K/10-Q public filings for educational Altman Z'' sandbox use.
 * Clearly labeled as illustrative historical baselines, never misrepresented as real-time SEC filings.
 */
export const ILLUSTRATIVE_ALTMAN_SANDBOX: Record<string, AltmanInputs> = {
  NVDA: {
    workingCapital: 49_800,
    retainedEarnings: 58_400,
    ebit: 78_200,
    bookEquity: 79_300,
    totalAssets: 111_600,
    totalLiabilities: 32_300,
    filedDate: "2025-02-26",
    periodEnd: "2025-01-26",
    sourceLabel: "Illustrative Historical 10-K Baseline (Educational Sandbox)",
  },
  AAPL: {
    workingCapital: -23_405,
    retainedEarnings: -19_154,
    ebit: 123_216,
    bookEquity: 56_950,
    totalAssets: 364_980,
    totalLiabilities: 308_030,
    filedDate: "2024-11-01",
    periodEnd: "2024-09-28",
    sourceLabel: "FY2024 Form 10-K Baseline (Educational Sandbox)",
  },
  MSFT: {
    workingCapital: 34_400,
    retainedEarnings: 173_100,
    ebit: 109_433,
    bookEquity: 268_477,
    totalAssets: 512_163,
    totalLiabilities: 243_686,
    filedDate: "2024-07-30",
    periodEnd: "2024-06-30",
    sourceLabel: "FY2024 Form 10-K Baseline (Educational Sandbox)",
  },
  TSLA: {
    workingCapital: 25_600,
    retainedEarnings: 33_800,
    ebit: 8_891,
    bookEquity: 70_000,
    totalAssets: 119_800,
    totalLiabilities: 49_800,
    filedDate: "2025-01-30",
    periodEnd: "2024-12-31",
    sourceLabel: "FY2024 Form 10-K Baseline (Educational Sandbox)",
  },
};

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function boxMuller(rand: () => number): number {
  const u1 = Math.max(1e-12, rand());
  const u2 = rand();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Generates deterministic multi-regime OHLCV fixture bars with interval-accurate spacing
 * (`1d` = 24h, `1w` = 7d, `4h` = 4h) and scaled bar volatility.
 */
export function generateDeterministicFixtureBars(
  symbol: string,
  count = 180,
  interval: Interval = "1d",
): Bar[] {
  const seedMap: Record<string, { start: number; vol: number; seed: number; tailBias: number }> = {
    "BTC-USD": { start: 42_500, vol: 0.024, seed: 101, tailBias: 0.0038 },
    "ETH-USD": { start: 2_680, vol: 0.029, seed: 202, tailBias: -0.0012 },
    "SOL-USD": { start: 138, vol: 0.038, seed: 303, tailBias: 0.0045 },
    NVDA: { start: 118, vol: 0.026, seed: 404, tailBias: 0.0042 },
    AAPL: { start: 214, vol: 0.013, seed: 505, tailBias: 0.0011 },
    MSFT: { start: 418, vol: 0.014, seed: 606, tailBias: 0.0016 },
    TSLA: { start: 242, vol: 0.034, seed: 707, tailBias: -0.0035 },
    SPY: { start: 562, vol: 0.009, seed: 808, tailBias: 0.0012 },
  };
  let hash = 777;
  for (let i = 0; i < symbol.length; i++) hash = (hash * 31 + symbol.charCodeAt(i)) >>> 0;
  const cfg = seedMap[symbol.toUpperCase()] ?? { start: 100, vol: 0.02, seed: hash, tailBias: 0.0018 };

  const stepMs =
    interval === "1w" ? 7 * 86_400_000 : interval === "4h" ? 4 * 3_600_000 : 86_400_000;
  const volScale = interval === "1w" ? Math.sqrt(5) : interval === "4h" ? 1 / Math.sqrt(6) : 1;
  const barVol = cfg.vol * volScale;

  const rand = seededRng(cfg.seed + (interval === "1w" ? 17 : interval === "4h" ? 31 : 0));
  const bars: Bar[] = [];
  const endDay = Date.UTC(2026, 11, 27);
  let price = cfg.start;

  for (let i = 0; i < count; i++) {
    const progress = i / count;
    let drift = 0.0012;
    let volMult = 1.0;
    if (progress < 0.35) {
      drift = 0.0022;
      volMult = 0.9;
    } else if (progress < 0.58) {
      drift = -0.0031;
      volMult = 1.35;
    } else if (progress < 0.78) {
      drift = 0.0003;
      volMult = 0.55;
    } else {
      drift = cfg.tailBias;
      volMult = 1.05;
    }

    const r = drift * volScale + barVol * volMult * boxMuller(rand);
    const open = price * Math.exp(barVol * 0.15 * boxMuller(rand));
    const close = Math.max(0.000001, price * Math.exp(r));
    const hiExt = Math.abs(barVol * 0.45 * boxMuller(rand));
    const loExt = Math.abs(barVol * 0.45 * boxMuller(rand));
    const high = Math.max(open, close) * (1 + hiExt);
    const low = Math.max(0.0000005, Math.min(open, close) * (1 - Math.min(0.4, loExt)));
    const volume = Math.round(1_500_000 * (1 + 0.8 * Math.abs(r) / barVol + 0.4 * rand()));

    bars.push({
      timestamp: endDay - (count - 1 - i) * stepMs,
      open,
      high,
      low,
      close,
      volume,
    });
    price = close;
  }

  return bars;
}

export function resolveInstrument(rawSymbol: string): Instrument {
  const sym = rawSymbol.trim().toUpperCase();
  const found = WATCHLIST.find((w) => w.symbol === sym);
  if (found) return found;

  if (KNOWN_ETFS.has(sym)) {
    return {
      symbol: sym,
      name: `${sym} ETF`,
      assetClass: "etf",
      benchmarkSymbol: "SPY",
      currency: "USD",
    };
  }

  if (KNOWN_FINANCIALS.has(sym)) {
    return {
      symbol: sym,
      name: sym,
      assetClass: "equity",
      benchmarkSymbol: "SPY",
      currency: "USD",
      sector: "Financials / Banking",
    };
  }

  const isCrypto =
    sym.endsWith("-USD") ||
    sym.endsWith("USDT") ||
    /^(BTC|ETH|SOL|BNB|XRP|ADA|DOGE|AVAX|PEPE|SHIB|LINK|DOT)$/i.test(sym);
  const normalizedSym = isCrypto
    ? sym.endsWith("USDT")
      ? `${sym.slice(0, -4)}-USD`
      : sym.endsWith("-USD")
        ? sym
        : `${sym}-USD`
    : sym;

  return {
    symbol: normalizedSym,
    name: normalizedSym,
    assetClass: isCrypto ? "crypto" : "equity",
    benchmarkSymbol: isCrypto ? "BTC-USD" : "SPY",
    currency: "USD",
  };
}
