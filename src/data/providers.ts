import { normalizeBars } from "../quant/normalize";
import type { Bar, DataSourceInfo, Instrument, Interval, RawBar } from "../quant/types";
import { generateDeterministicFixtureBars, resolveInstrument } from "./fixtures";

interface CacheEntry {
  bars: Bar[];
  source: DataSourceInfo;
  warnings: string[];
  expiresAt: number;
}

const MEMORY_CACHE = new Map<string, CacheEntry>();
const TTL_MS = 120_000; // 2-minute cache

function toBinanceSymbol(symbol: string): string {
  const s = symbol.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (s.endsWith("USDT")) return s;
  if (s.endsWith("USD")) return `${s.slice(0, -3)}USDT`;
  return `${s}USDT`;
}

function toBinanceInterval(interval: Interval): string {
  if (interval === "4h") return "4h";
  if (interval === "1w") return "1w";
  return "1d";
}

async function fetchWithTimeout(url: string, timeoutMs = 6500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "TapeAndChalkQuantBot/1.0 (Educational Research)",
        Accept: "application/json",
      },
      cache: "no-store",
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchBinanceBars(symbol: string, interval: Interval): Promise<RawBar[]> {
  const pair = toBinanceSymbol(symbol);
  const binInterval = toBinanceInterval(interval);
  const url = `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(pair)}&interval=${binInterval}&limit=220`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) throw new Error(`Binance HTTP ${res.status}`);
  const rows = (await res.json()) as Array<Array<number | string>>;
  const nowMs = Date.now();
  return rows.map((r) => {
    const openTime = Number(r[0]);
    const closeTime = Number(r[6]);
    return {
      timestamp: openTime,
      open: Number(r[1]),
      high: Number(r[2]),
      low: Number(r[3]),
      close: Number(r[4]),
      volume: Number(r[5]),
      isComplete: Number.isFinite(closeTime) ? closeTime <= nowMs : undefined,
    };
  });
}

async function fetchYahooBars(symbol: string, interval: Interval): Promise<RawBar[]> {
  const yInterval = interval === "1w" ? "1wk" : "1d";
  const range = interval === "1w" ? "5y" : "1y";
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${yInterval}`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) throw new Error(`Yahoo HTTP ${res.status}`);
  const json = await res.json();
  const result = json?.chart?.result?.[0];
  if (!result || !Array.isArray(result.timestamp)) {
    throw new Error("Yahoo chart returned empty payload");
  }
  const timestamps: number[] = result.timestamp;
  const quote = result.indicators?.quote?.[0];
  if (!quote) throw new Error("Yahoo chart missing quote series");

  const raw: RawBar[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const o = quote.open?.[i];
    const h = quote.high?.[i];
    const l = quote.low?.[i];
    const c = quote.close?.[i];
    const v = quote.volume?.[i] ?? 0;
    if (o == null || h == null || l == null || c == null) continue;
    raw.push({
      timestamp: timestamps[i] * 1000,
      open: Number(o),
      high: Number(h),
      low: Number(l),
      close: Number(c),
      volume: Number(v),
    });
  }
  return raw;
}

export interface LoadMarketResult {
  instrument: Instrument;
  bars: Bar[];
  source: DataSourceInfo;
  warnings: string[];
}

export async function loadMarketBars(params: {
  symbol: string;
  interval?: Interval;
  forceFixture?: boolean;
}): Promise<LoadMarketResult> {
  const instrument = resolveInstrument(params.symbol);
  const interval: Interval = params.interval ?? "1d";
  const cacheKey = `${instrument.symbol}:${interval}`;
  const nowMs = Date.now();

  if (params.forceFixture) {
    const fixtureBars = generateDeterministicFixtureBars(instrument.symbol, 180);
    return {
      instrument,
      bars: fixtureBars,
      source: {
        provider: "Deterministic Multi-Regime Fixture",
        mode: "fixture",
        fetchedAt: new Date(nowMs).toISOString(),
        stale: false,
      },
      warnings: [],
    };
  }

  const cached = MEMORY_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > nowMs) {
    return {
      instrument,
      bars: cached.bars,
      source: { ...cached.source, mode: "cached" },
      warnings: cached.warnings,
    };
  }

  try {
    const raw =
      instrument.assetClass === "crypto"
        ? await fetchBinanceBars(instrument.symbol, interval)
        : await fetchYahooBars(instrument.symbol, interval);
    const normalized = normalizeBars(raw, { nowMs, interval, dropIncomplete: true });
    if (normalized.bars.length < 25) {
      throw new Error(`Insufficient closed bars (${normalized.bars.length})`);
    }
    const providerName =
      instrument.assetClass === "crypto" ? "Binance Public Vision API" : "Yahoo Finance Chart API";
    const source: DataSourceInfo = {
      provider: providerName,
      mode: "live",
      fetchedAt: new Date(nowMs).toISOString(),
      stale: false,
    };
    MEMORY_CACHE.set(cacheKey, {
      bars: normalized.bars,
      source,
      warnings: normalized.warnings,
      expiresAt: nowMs + TTL_MS,
    });
    return { instrument, bars: normalized.bars, source, warnings: normalized.warnings };
  } catch (err) {
    if (cached) {
      return {
        instrument,
        bars: cached.bars,
        source: {
          ...cached.source,
          mode: "cached",
          stale: true,
          note: `Upstream fallback: ${err instanceof Error ? err.message : String(err)}`,
        },
        warnings: [...cached.warnings, "Serving stale cache after upstream request error."],
      };
    }

    const fixtureBars = generateDeterministicFixtureBars(instrument.symbol, 180);
    return {
      instrument,
      bars: fixtureBars,
      source: {
        provider: "Deterministic Fixture (Live Unavailable)",
        mode: "fixture",
        fetchedAt: new Date(nowMs).toISOString(),
        stale: true,
        note: err instanceof Error ? err.message : String(err),
      },
      warnings: [
        `Live fetch failed (${err instanceof Error ? err.message : String(err)}). Explicitly switched to deterministic offline fixture data.`,
      ],
    };
  }
}
