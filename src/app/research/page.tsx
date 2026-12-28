import type { Metadata } from "next";
import { ResearchLab } from "@/components/ResearchLab";
import { loadMarketBars } from "@/data/providers";
import { runBacktest } from "@/quant/backtest";
import { getAnnualizationFactor } from "@/quant/engine";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Walk-Forward Research Lab",
  description:
    "Leak-free walk-forward technical strategy evaluation with next-open execution, fee/slippage friction, Qlib sum vs compounded accumulation, and time-series IC diagnostics.",
  alternates: { canonical: "/research" },
};

export default async function ResearchPage({
  searchParams,
}: {
  searchParams: Promise<{ symbol?: string; fixture?: string }>;
}) {
  const params = await searchParams;
  const symbol = params.symbol || "BTC-USD";
  const forceFixture = params.fixture === "1";

  const market = await loadMarketBars({ symbol, interval: "1d", forceFixture });
  const ann = getAnnualizationFactor(market.instrument.assetClass, "1d");
  const backtest = runBacktest(market.bars, {
    strategyId: "linearity-breakout",
    feeBps: 10,
    slippageBps: 5,
    annualizationFactor: ann,
  });

  return (
    <ResearchLab
      initialData={{
        instrument: market.instrument,
        source: market.source,
        bars: market.bars,
        backtest,
      }}
    />
  );
}
