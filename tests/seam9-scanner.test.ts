import test from "node:test";
import assert from "node:assert/strict";
import { WATCHLIST, generateDeterministicFixtureBars, resolveInstrument } from "../src/data/fixtures.ts";
import { isYahooBarComplete } from "../src/data/providers.ts";
import { analyzeMarket } from "../src/quant/engine.ts";
import { rankMarketUniverse, scoreCandidate } from "../src/quant/scanner.ts";
import type { AnalysisSnapshot, Bar } from "../src/quant/types.ts";

function makeSyntheticTrendSnapshot(params: {
  symbol: string;
  assetClass: "crypto" | "equity" | "etf";
  driftPerBar: number;
  noiseAmp: number;
  mode?: "live" | "cached" | "fixture";
}): AnalysisSnapshot {
  const base = Date.UTC(2026, 0, 1);
  const bars: Bar[] = [];
  let price = 100;
  for (let i = 0; i < 120; i++) {
    const wave = Math.sin(i * 1.7) * params.noiseAmp;
    const open = price;
    const close = Math.max(1, price * (1 + params.driftPerBar + wave));
    const high = Math.max(open, close) * (1 + Math.abs(params.noiseAmp) * 0.6 + 0.002);
    const low = Math.min(open, close) * (1 - Math.abs(params.noiseAmp) * 0.6 - 0.002);
    bars.push({
      timestamp: base + i * 86_400_000,
      open,
      high,
      low,
      close,
      volume: 1_000_000 + i * 5000,
    });
    price = close;
  }

  return analyzeMarket({
    instrument: {
      symbol: params.symbol,
      name: params.symbol,
      assetClass: params.assetClass,
      benchmarkSymbol: params.assetClass === "crypto" ? "BTC-USD" : "SPY",
      currency: "USD",
    },
    interval: "1d",
    bars,
    source: {
      provider: "Test Feed",
      mode: params.mode ?? "live",
      fetchedAt: "2026-12-29T12:00:00.000Z",
      stale: false,
    },
  });
}

test("Seam 9: WATCHLIST contains at least 20 pairs spanning crypto, equities, and ETFs, and supports 1h fixtures", () => {
  assert.ok(WATCHLIST.length >= 24, `expected >= 24 watchlist pairs, got ${WATCHLIST.length}`);
  const cryptoCount = WATCHLIST.filter((w) => w.assetClass === "crypto").length;
  const equityCount = WATCHLIST.filter((w) => w.assetClass === "equity").length;
  const etfCount = WATCHLIST.filter((w) => w.assetClass === "etf").length;
  assert.ok(cryptoCount >= 10, `expected >= 10 crypto pairs, got ${cryptoCount}`);
  assert.ok(equityCount >= 10, `expected >= 10 equity pairs, got ${equityCount}`);
  assert.ok(etfCount >= 3, `expected >= 3 ETF pairs, got ${etfCount}`);

  // Shorthand crypto resolution hits canonical watchlist entry
  const sui = resolveInstrument("SUI");
  assert.equal(sui.symbol, "SUI-USD");
  assert.equal(sui.name, "Sui");

  // 1h deterministic fixture bars have exact 1-hour spacing
  const hourly = generateDeterministicFixtureBars("BTC-USD", 60, "1h");
  assert.equal(hourly.length, 60);
  assert.equal(hourly[1].timestamp - hourly[0].timestamp, 3_600_000);
});

test("Seam 9: scoreCandidate ranks a clean trend higher than noisy chop and emits valid invalidation levels", () => {
  const cleanUp = makeSyntheticTrendSnapshot({
    symbol: "SOL-USD",
    assetClass: "crypto",
    driftPerBar: 0.007,
    noiseAmp: 0.002,
  });
  const noisyChop = makeSyntheticTrendSnapshot({
    symbol: "DOGE-USD",
    assetClass: "crypto",
    driftPerBar: 0.0,
    noiseAmp: 0.045,
  });

  const cleanScore = scoreCandidate(cleanUp);
  const chopScore = scoreCandidate(noisyChop);

  assert.ok(
    cleanScore.opportunityScore > chopScore.opportunityScore,
    `clean trend (${cleanScore.opportunityScore}) should outscore choppy asset (${chopScore.opportunityScore})`,
  );
  assert.equal(cleanScore.bias, "LONG");
  assert.ok(cleanScore.invalidationLevel < cleanScore.lastClose, "LONG invalidation must sit below current close");
  assert.ok(cleanScore.targetReference > cleanScore.lastClose, "LONG target reference must sit above current close");
  assert.ok(cleanScore.opportunityScore >= 0 && cleanScore.opportunityScore <= 100);
  assert.ok(["A", "B", "C", "Watch"].includes(cleanScore.grade));
});

test("Seam 9: rankMarketUniverse balances shortlist across crypto and equities and tallies provenance & breadth", () => {
  const snapshots: AnalysisSnapshot[] = [
    makeSyntheticTrendSnapshot({ symbol: "BTC-USD", assetClass: "crypto", driftPerBar: 0.006, noiseAmp: 0.002, mode: "live" }),
    makeSyntheticTrendSnapshot({ symbol: "ETH-USD", assetClass: "crypto", driftPerBar: 0.005, noiseAmp: 0.003, mode: "live" }),
    makeSyntheticTrendSnapshot({ symbol: "SOL-USD", assetClass: "crypto", driftPerBar: 0.008, noiseAmp: 0.002, mode: "cached" }),
    makeSyntheticTrendSnapshot({ symbol: "NVDA", assetClass: "equity", driftPerBar: 0.0065, noiseAmp: 0.002, mode: "live" }),
    makeSyntheticTrendSnapshot({ symbol: "TSLA", assetClass: "equity", driftPerBar: -0.006, noiseAmp: 0.002, mode: "live" }),
    makeSyntheticTrendSnapshot({ symbol: "SPY", assetClass: "etf", driftPerBar: 0.002, noiseAmp: 0.004, mode: "fixture" }),
  ];

  const summary = rankMarketUniverse(snapshots, {
    shortlistSize: 4,
    scannedAt: "2026-12-29T12:00:00.000Z",
  });

  assert.equal(summary.universeCount, 6);
  assert.equal(summary.items.length, 6);
  assert.equal(summary.shortlist.length, 4);
  assert.ok(summary.shortlist.some((s) => s.assetClass === "crypto"), "shortlist must include crypto");
  assert.ok(
    summary.shortlist.some((s) => s.assetClass === "equity" || s.assetClass === "etf"),
    "shortlist must include equities/ETFs",
  );
  assert.equal(summary.provenance.live, 4);
  assert.equal(summary.provenance.cached, 1);
  assert.equal(summary.provenance.fixture, 1);
  assert.equal(summary.breadth.bullish + summary.breadth.bearish + summary.breadth.neutral, 6);
  assert.equal(summary.nextRefreshAt, "2026-12-29T13:00:00.000Z");

  // Items sorted descending by opportunityScore
  for (let i = 1; i < summary.items.length; i++) {
    assert.ok(summary.items[i - 1].opportunityScore >= summary.items[i].opportunityScore);
  }
});

test("Seam 9: isYahooBarComplete marks 15:30-16:00 ET equity 1h closing bar complete immediately at regEndMs", () => {
  const regStartMs = Date.UTC(2026, 11, 29, 14, 30); // 09:30 ET
  const regEndMs = Date.UTC(2026, 11, 29, 21, 0);    // 16:00 ET
  const closingBarOpen = Date.UTC(2026, 11, 29, 20, 30); // 15:30 ET (30-min final bar)

  // At 15:55 ET, still open -> incomplete
  assert.equal(
    isYahooBarComplete({
      barTsMs: closingBarOpen,
      interval: "1h",
      nowMs: Date.UTC(2026, 11, 29, 20, 55),
      regStartMs,
      regEndMs,
    }),
    false,
  );
  // At 16:01 ET (only 31 mins after 15:30 open, but past regEndMs!), must be COMPLETE
  assert.equal(
    isYahooBarComplete({
      barTsMs: closingBarOpen,
      interval: "1h",
      nowMs: Date.UTC(2026, 11, 29, 21, 1),
      regStartMs,
      regEndMs,
    }),
    true,
  );
});
