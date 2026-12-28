import type { Metadata } from "next";
import { SocraticStudio } from "@/components/SocraticStudio";
import { ILLUSTRATIVE_ALTMAN_SANDBOX } from "@/data/fixtures";
import { loadMarketBars } from "@/data/providers";
import { analyzeMarket } from "@/quant/engine";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Socratic Learning Studio",
  description:
    "Interactive Jane Street Socratic tutoring studio anchored to live stock and crypto technical telemetry with diagnostic placement and 0 to 5 skill mastery tracking.",
  alternates: { canonical: "/learn" },
};

export default async function LearnPage({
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

  return <SocraticStudio initialSnapshot={initialSnapshot} />;
}
