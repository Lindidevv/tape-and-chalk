import { OperateWorkbench } from "@/components/OperateWorkbench";
import { readLatestCouncilReport } from "@/data/council-store";
import { ILLUSTRATIVE_ALTMAN_SANDBOX } from "@/data/fixtures";
import { loadMarketBars } from "@/data/providers";
import { parseInterval } from "@/lib/interval";
import { analyzeMarket } from "@/quant/engine";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ symbol?: string; interval?: string; fixture?: string }>;
}) {
  const params = await searchParams;
  const symbol = params.symbol || "BTC-USD";
  const interval = parseInterval(params.interval, "1d");
  const forceFixture = params.fixture === "1";

  const market = await loadMarketBars({ symbol, interval, forceFixture });
  const bench =
    market.instrument.benchmarkSymbol !== market.instrument.symbol
      ? await loadMarketBars({
          symbol: market.instrument.benchmarkSymbol,
          interval: market.interval,
          forceFixture,
        })
      : market;

  const initialSnapshot = analyzeMarket({
    instrument: market.instrument,
    interval: market.interval,
    bars: market.bars,
    benchmarkBars: bench.bars,
    benchmarkSource: bench.source,
    source: market.source,
    altmanInputs: ILLUSTRATIVE_ALTMAN_SANDBOX[market.instrument.symbol] ?? null,
    warnings: market.warnings,
  });

  const rawCouncil = readLatestCouncilReport();
  const latestCouncil = rawCouncil
    ? {
        ...rawCouncil,
        delivery: {
          ...rawCouncil.delivery,
          email: {
            ...rawCouncil.delivery.email,
            target: rawCouncil.delivery.email.target ? "configured" : "",
          },
        },
      }
    : null;

  return <OperateWorkbench initialSnapshot={initialSnapshot} initialCouncil={latestCouncil} />;
}
