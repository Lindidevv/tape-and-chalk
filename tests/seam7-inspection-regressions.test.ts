import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { generateDeterministicFixtureBars, resolveInstrument } from "../src/data/fixtures.ts";
import { runBacktest } from "../src/quant/backtest.ts";
import { analyzeMarket } from "../src/quant/engine.ts";
import { formatPrice } from "../src/quant/format.ts";
import { computeAltmanZDoublePrime } from "../src/quant/jpm-models.ts";
import type { Bar } from "../src/quant/types.ts";

const golden = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "oracle/golden.json"), "utf8"),
);

test("DATA-01: 14-day volatility cone uses identical T = 14/365 at both 1d and 1w intervals", () => {
  const bars1d = generateDeterministicFixtureBars("BTC-USD", 120, "1d");
  const bars1w = generateDeterministicFixtureBars("BTC-USD", 120, "1w");
  const inst = resolveInstrument("BTC-USD");

  const snap1d = analyzeMarket({
    instrument: inst,
    interval: "1d",
    bars: bars1d,
    manualImpliedVol: 0.5,
    source: { provider: "Fixture", mode: "fixture", fetchedAt: "2026-12-28T00:00:00Z", stale: false },
  });
  const snap1w = analyzeMarket({
    instrument: inst,
    interval: "1w",
    bars: bars1w,
    manualImpliedVol: 0.5,
    source: { provider: "Fixture", mode: "fixture", fetchedAt: "2026-12-28T00:00:00Z", stale: false },
  });

  const h1d = snap1d.volatilityCone.horizons.find((h) => h.days === 14)!;
  const h1w = snap1w.volatilityCone.horizons.find((h) => h.days === 14)!;
  assert.ok(Math.abs(h1d.years - 14 / 365) < 1e-12);
  assert.ok(Math.abs(h1w.years - 14 / 365) < 1e-12);
  assert.ok(Math.abs(h1d.straddleExpectedMovePct - h1w.straddleExpectedMovePct) < 1e-12);

  // Also verify 1w fixture bars are spaced 7 days apart
  assert.equal(bars1w[1].timestamp - bars1w[0].timestamp, 7 * 86_400_000);
});

test("DATA-03: live asset paired with fixture benchmark refuses mixed beta/correlation and logs warning", () => {
  const inst = resolveInstrument("NVDA");
  const bars: Bar[] = golden.bars;
  const snap = analyzeMarket({
    instrument: inst,
    interval: "1d",
    bars,
    benchmarkBars: bars,
    source: { provider: "Yahoo Finance", mode: "live", fetchedAt: "2026-12-28T00:00:00Z", stale: false },
    benchmarkSource: { provider: "Fixture", mode: "fixture", fetchedAt: "2026-12-28T00:00:00Z", stale: true },
  });

  assert.equal(snap.risk.betaVsBenchmark, null);
  assert.equal(snap.risk.correlationVsBenchmark, null);
  assert.ok(snap.warnings.some((w) => /omitted|fixture/i.test(w)));
});

test("BT-01: walk-forward fold returns compound exactly to totalReturnCompound", () => {
  const bars: Bar[] = golden.bars;
  const bt = runBacktest(bars, {
    strategyId: "macd-trend-filter",
    feeBps: 10,
    slippageBps: 5,
    annualizationFactor: 365,
    foldsCount: 3,
  });

  const compoundedFolds = bt.folds.reduce((acc, f) => acc * (1 + f.strategyReturnCompound), 1) - 1;
  assert.ok(
    Math.abs(compoundedFolds - bt.totalReturnCompound) < 1e-10,
    `Folds compounded ${compoundedFolds} != total ${bt.totalReturnCompound}`,
  );
});

test("SPEC-01 & FMT-01: ETFs/banks return not_applicable for Altman and sub-cent tokens keep precision", () => {
  const qqq = resolveInstrument("QQQ");
  const jpm = resolveInstrument("JPM");
  assert.equal(qqq.assetClass, "etf");
  assert.equal(
    computeAltmanZDoublePrime({ assetClass: qqq.assetClass, sector: qqq.sector, asOfDate: "2026-12-28", inputs: null }).status,
    "not_applicable",
  );
  assert.equal(
    computeAltmanZDoublePrime({ assetClass: jpm.assetClass, sector: jpm.sector, asOfDate: "2026-12-28", inputs: null }).status,
    "not_applicable",
  );
  assert.equal(formatPrice(0.00001234), "0.00001234");
});
