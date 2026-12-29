import { ILLUSTRATIVE_ALTMAN_SANDBOX, WATCHLIST, resolveInstrument } from "./fixtures";
import { loadMarketBars, type LoadMarketResult } from "./providers";
import { analyzeMarket } from "../quant/engine";
import { rankMarketUniverse, type MarketScanSummary } from "../quant/scanner";
import type { AnalysisSnapshot, AssetClass, Interval } from "../quant/types";

export interface ScanUniverseOptions {
  interval?: Interval;
  category?: "all" | AssetClass;
  symbols?: string[];
  forceFixture?: boolean;
  bypassCache?: boolean;
  concurrency?: number;
  shortlistSize?: number;
}

/**
 * Shared multi-pair market scanner loader used by `/api/scanner`, `/council`, and `cli/council-runner.ts`.
 * Normalizes every symbol via `resolveInstrument` first, pre-fetches shared benchmarks once,
 * and scans remaining pairs in bounded concurrent batches.
 */
export async function scanMarketUniverse(
  options?: ScanUniverseOptions,
): Promise<{ summary: MarketScanSummary; snapshots: AnalysisSnapshot[] }> {
  const interval: Interval = options?.interval ?? "1d";
  const category = options?.category ?? "all";
  const forceFixture = options?.forceFixture ?? false;
  const bypassCache = options?.bypassCache ?? false;
  const concurrency = Math.max(1, Math.min(8, options?.concurrency ?? 6));

  const rawList = options?.symbols?.length
    ? options.symbols.slice(0, 32)
    : WATCHLIST.filter((w) => category === "all" || w.assetClass === category).map((w) => w.symbol);

  // Deduplicate & resolve every symbol canonically (e.g. "SOL" -> "SOL-USD" with BTC-USD benchmark)
  const resolvedInstruments = Array.from(
    new Map(rawList.map((raw) => {
      const inst = resolveInstrument(raw);
      return [inst.symbol, inst] as const;
    })).values(),
  );

  // Pre-fetch canonical benchmarks once so all pairs share them cleanly
  const benchmarkMap = new Map<string, LoadMarketResult>();
  const neededBenchmarks = new Set<string>(resolvedInstruments.map((inst) => inst.benchmarkSymbol));

  await Promise.all(
    Array.from(neededBenchmarks).map(async (benchSym) => {
      const res = await loadMarketBars({
        symbol: benchSym,
        interval,
        forceFixture,
        bypassCache,
      });
      benchmarkMap.set(benchSym, res);
    }),
  );

  const marketResults: LoadMarketResult[] = [];
  for (let i = 0; i < resolvedInstruments.length; i += concurrency) {
    const chunk = resolvedInstruments.slice(i, i + concurrency);
    const loaded = await Promise.all(
      chunk.map((inst) => {
        const preloaded = benchmarkMap.get(inst.symbol);
        if (preloaded) return Promise.resolve(preloaded);
        return loadMarketBars({ symbol: inst.symbol, interval, forceFixture, bypassCache });
      }),
    );
    marketResults.push(...loaded);
  }

  const snapshots: AnalysisSnapshot[] = marketResults.map((market) => {
    const bench =
      market.instrument.benchmarkSymbol !== market.instrument.symbol
        ? benchmarkMap.get(market.instrument.benchmarkSymbol) ?? market
        : market;

    return analyzeMarket({
      instrument: market.instrument,
      interval: market.interval,
      bars: market.bars,
      benchmarkBars: bench.bars,
      benchmarkSource: bench.source,
      source: market.source,
      altmanInputs: ILLUSTRATIVE_ALTMAN_SANDBOX[market.instrument.symbol] ?? null,
      warnings: market.warnings,
    });
  });

  const summary = rankMarketUniverse(snapshots, {
    shortlistSize: options?.shortlistSize ?? 6,
    scannedAt: new Date().toISOString(),
  });

  return { summary, snapshots };
}
