import { OperateWorkbench } from "@/components/OperateWorkbench";
import { ILLUSTRATIVE_ALTMAN_SANDBOX } from "@/data/fixtures";
import { loadMarketBars } from "@/data/providers";
import { analyzeMarket } from "@/quant/engine";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ symbol?: string; fixture?: string }>;
}) {
  const params = await searchParams;
  const symbol = params.symbol || "BTC-USD";
  const forceFixture = params.fixture === "1";

  const market = await loadMarketBars({ symbol, interval: "1d", forceFixture });
  const bench =
    market.instrument.benchmarkSymbol !== market.instrument.symbol
      ? await loadMarketBars({
          symbol: market.instrument.benchmarkSymbol,
          interval: "1d",
          forceFixture,
        })
      : market;

  const initialSnapshot = analyzeMarket({
    instrument: market.instrument,
    interval: "1d",
    bars: market.bars,
    benchmarkBars: bench.bars,
    benchmarkSource: bench.source,
    source: market.source,
    altmanInputs: ILLUSTRATIVE_ALTMAN_SANDBOX[market.instrument.symbol] ?? null,
    warnings: market.warnings,
  });

  return <OperateWorkbench initialSnapshot={initialSnapshot} />;
}
