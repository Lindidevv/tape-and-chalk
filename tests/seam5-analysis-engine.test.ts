import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { analyzeMarket } from "../src/quant/engine.ts";
import type { Bar, Instrument } from "../src/quant/types.ts";

const golden = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "oracle/golden.json"), "utf8"),
);

const DAY = 86_400_000;

test("Seam 5: negative slope with high R^2 MUST classify as Persistent Downtrend, never bullish", () => {
  const downBars: Bar[] = Array.from({ length: 65 }, (_, i) => {
    const c = 200 - i * 1.8;
    return {
      timestamp: Date.UTC(2026, 0, 1) + i * DAY,
      open: c + 0.5,
      high: c + 1.2,
      low: c - 0.8,
      close: c,
      volume: 1_000_000 + i * 5000,
    };
  });

  const instrument: Instrument = {
    symbol: "TEST-USD",
    name: "Test Bear Asset",
    assetClass: "crypto",
    benchmarkSymbol: "BTC-USD",
    currency: "USD",
  };

  const snap = analyzeMarket({
    instrument,
    interval: "1d",
    bars: downBars,
    source: {
      provider: "Fixture",
      mode: "fixture",
      fetchedAt: "2026-12-28T12:00:00Z",
      stale: false,
    },
  });

  assert.equal(snap.regime.label, "Persistent Downtrend");
  assert.equal(snap.regime.direction, "bearish");
  assert.ok((snap.regime.trendConsistency as number) > 0.9);
  assert.ok((snap.regime.trendSlope as number) < 0);
  assert.equal(snap.creditHealth.status, "not_applicable");
  assert.equal(snap.conventions.annualizationFactor, 365);

  // Must produce structured claims in the 5-part institutional order with bar highlight ranges
  const categories = snap.claims.map((c) => c.category);
  assert.ok(categories.includes("observation"));
  assert.ok(categories.includes("meaning"));
  assert.ok(categories.includes("supporting"));
  assert.ok(categories.includes("counter"));
  assert.ok(categories.includes("invalidation"));
  for (const claim of snap.claims) {
    assert.ok(claim.highlightRange.startIndex >= 0);
    assert.ok(claim.highlightRange.endIndex < downBars.length);
    assert.ok(claim.formula.length > 0);
  }
});

test("Seam 5: equities use 252 annualization and attach Altman Z'' credit health when filing is valid", () => {
  const snap = analyzeMarket({
    instrument: {
      symbol: "AAPL",
      name: "Apple Inc.",
      assetClass: "equity",
      benchmarkSymbol: "SPY",
      currency: "USD",
      sector: "Technology",
    },
    interval: "1d",
    bars: golden.bars,
    source: {
      provider: "Fixture",
      mode: "fixture",
      fetchedAt: "2026-12-28T12:00:00Z",
      stale: false,
    },
    altmanInputs: {
      workingCapital: 20_000,
      retainedEarnings: 35_000,
      ebit: 120_000,
      bookEquity: 65_000,
      totalAssets: 365_000,
      totalLiabilities: 300_000,
      filedDate: "2026-02-01",
      periodEnd: "2025-12-31",
      sourceLabel: "SEC 10-K",
    },
  });

  assert.equal(snap.conventions.annualizationFactor, 252);
  assert.equal(snap.creditHealth.status, "available");
  assert.ok(snap.volatilityCone.horizons.length >= 3);
  assert.ok(snap.id.startsWith("snap-"));
});
