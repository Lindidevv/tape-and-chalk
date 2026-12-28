import { NextRequest, NextResponse } from "next/server";
import { SAMPLE_ALTMAN_FILINGS } from "@/data/fixtures";
import { loadMarketBars } from "@/data/providers";
import { analyzeMarket } from "@/quant/engine";
import type { Interval } from "@/quant/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const symbol = searchParams.get("symbol") || "BTC-USD";
  const rawInterval = searchParams.get("interval") || "1d";
  const interval: Interval =
    rawInterval === "4h" || rawInterval === "1w" ? rawInterval : "1d";
  const forceFixture = searchParams.get("fixture") === "1";
  const manualIvRaw = searchParams.get("iv");
  const manualImpliedVol =
    manualIvRaw && Number.isFinite(Number(manualIvRaw)) && Number(manualIvRaw) > 0
      ? Number(manualIvRaw)
      : null;

  try {
    const market = await loadMarketBars({ symbol, interval, forceFixture });
    const benchmark =
      market.instrument.benchmarkSymbol !== market.instrument.symbol
        ? await loadMarketBars({
            symbol: market.instrument.benchmarkSymbol,
            interval: interval === "4h" ? "1d" : interval,
            forceFixture,
          })
        : market;

    const snapshot = analyzeMarket({
      instrument: market.instrument,
      interval,
      bars: market.bars,
      benchmarkBars: benchmark.bars,
      source: market.source,
      altmanInputs: SAMPLE_ALTMAN_FILINGS[market.instrument.symbol] ?? null,
      manualImpliedVol,
      warnings: market.warnings,
    });

    return NextResponse.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Analysis failed" },
      { status: 500 },
    );
  }
}
