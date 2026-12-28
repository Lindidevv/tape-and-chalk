import type { AltmanInputs, Bar, Instrument } from "../quant/types";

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

/** Reference SEC-filing-derived Altman Z'' balance-sheet baselines (USD millions, book-equity basis). */
export const SAMPLE_ALTMAN_FILINGS: Record<string, AltmanInputs> = {
  NVDA: {
    workingCapital: 49_800,
    retainedEarnings: 58_400,
    ebit: 78_200,
    bookEquity: 79_300,
    totalAssets: 111_600,
    totalLiabilities: 32_300,
    filedDate: "2026-11-20",
    periodEnd: "2026-10-27",
    sourceLabel: "SEC Form 10-Q (Reference Baseline)",
  },
  AAPL: {
    workingCapital: -18_500,
    retainedEarnings: 4_200,
    ebit: 123_200,
    bookEquity: 56_950,
    totalAssets: 364_980,
    totalLiabilities: 308_030,
    filedDate: "2026-11-01",
    periodEnd: "2026-09-28",
    sourceLabel: "SEC Form 10-K (Reference Baseline)",
  },
  MSFT: {
    workingCapital: 34_400,
    retainedEarnings: 173_100,
    ebit: 109_400,
    bookEquity: 268_500,
    totalAssets: 512_160,
    totalLiabilities: 243_660,
    filedDate: "2026-10-30",
    periodEnd: "2026-09-30",
    sourceLabel: "SEC Form 10-Q (Reference Baseline)",
  },
  TSLA: {
    workingCapital: 25_600,
    retainedEarnings: 33_800,
    ebit: 8_900,
    bookEquity: 70_000,
    totalAssets: 119_800,
    totalLiabilities: 49_800,
    filedDate: "2026-10-24",
    periodEnd: "2026-09-30",
    sourceLabel: "SEC Form 10-Q (Reference Baseline)",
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
 * Generates deterministic multi-regime OHLCV fixture bars for offline/fallback operation.
 * Always explicitly tagged `mode: "fixture"` in the UI and CLI.
 */
export function generateDeterministicFixtureBars(symbol: string, count = 180): Bar[] {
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

  const rand = seededRng(cfg.seed);
  const bars: Bar[] = [];
  const endDay = Date.UTC(2026, 11, 27); // 2026-12-27 closed bar
  const dayMs = 86_400_000;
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
      volMult = 0.55; // compression zone
    } else {
      drift = cfg.tailBias;
      volMult = 1.05;
    }

    const r = drift + cfg.vol * volMult * boxMuller(rand);
    const open = price * Math.exp(cfg.vol * 0.15 * boxMuller(rand));
    const close = Math.max(0.0001, price * Math.exp(r));
    const hiExt = Math.abs(cfg.vol * 0.45 * boxMuller(rand));
    const loExt = Math.abs(cfg.vol * 0.45 * boxMuller(rand));
    const high = Math.max(open, close) * (1 + hiExt);
    const low = Math.max(0.00005, Math.min(open, close) * (1 - Math.min(0.4, loExt)));
    const volume = Math.round(1_500_000 * (1 + 0.8 * Math.abs(r) / cfg.vol + 0.4 * rand()));

    bars.push({
      timestamp: endDay - (count - 1 - i) * dayMs,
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

  const isCrypto = sym.endsWith("-USD") || sym.endsWith("USDT") || /^(BTC|ETH|SOL|BNB|XRP|ADA|DOGE|AVAX)$/i.test(sym);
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
