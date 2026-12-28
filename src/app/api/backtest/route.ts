import { NextRequest, NextResponse } from "next/server";
import { loadMarketBars } from "@/data/providers";
import { runBacktest, type StrategyId } from "@/quant/backtest";
import { getAnnualizationFactor } from "@/quant/engine";
import type { Interval } from "@/quant/types";

export const dynamic = "force-dynamic";

const ALLOWED_STRATEGIES = new Set<StrategyId>([
  "linearity-breakout",
  "bollinger-squeeze",
  "residual-reversion",
  "macd-trend-filter",
]);

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const symbol = searchParams.get("symbol") || "BTC-USD";
  const rawStrategy = (searchParams.get("strategy") || "linearity-breakout") as StrategyId;
  const strategyId: StrategyId = ALLOWED_STRATEGIES.has(rawStrategy)
    ? rawStrategy
    : "linearity-breakout";
  const feeBps = Math.max(0, Math.min(200, Number(searchParams.get("feeBps") ?? 10) || 0));
  const slippageBps = Math.max(
    0,
    Math.min(200, Number(searchParams.get("slippageBps") ?? 5) || 0),
  );
  const rawInterval = searchParams.get("interval") || "1d";
  const interval: Interval = rawInterval === "1w" ? "1w" : "1d";
  const forceFixture = searchParams.get("fixture") === "1";

  try {
    const market = await loadMarketBars({ symbol, interval, forceFixture });
    const annualizationFactor = getAnnualizationFactor(market.instrument.assetClass, interval);
    const result = runBacktest(market.bars, {
      strategyId,
      feeBps,
      slippageBps,
      annualizationFactor,
    });
    return NextResponse.json(
      {
        instrument: market.instrument,
        source: market.source,
        bars: market.bars,
        backtest: result,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Backtest failed" },
      { status: 500 },
    );
  }
}
