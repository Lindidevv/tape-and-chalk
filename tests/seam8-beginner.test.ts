import assert from "node:assert/strict";
import test from "node:test";
import { analyzeMarket } from "../src/quant/engine.ts";
import { buildBeginnerBrief } from "../src/quant/beginner.ts";
import type { Bar, DataSourceInfo, Instrument } from "../src/quant/types.ts";

const SOURCE: DataSourceInfo = {
  provider: "Unit Test Fixture",
  mode: "fixture",
  fetchedAt: "2026-06-01T00:00:00Z",
  stale: false,
};

const BTC_META: Instrument = {
  symbol: "BTC-USD",
  name: "Bitcoin",
  assetClass: "crypto",
  currency: "USD",
  benchmarkSymbol: "BTC-USD",
};

function makeLinearBars(count: number, start: number, step: number): Bar[] {
  const baseTs = Date.UTC(2025, 0, 1);
  return Array.from({ length: count }, (_, i) => {
    const close = Math.max(1e-7, start + i * step);
    const open = i === 0 ? close : Math.max(1e-7, close - step * 0.5);
    const high = Math.max(open, close) * 1.006;
    const low = Math.min(open, close) * 0.994;
    return {
      timestamp: baseTs + i * 86_400_000,
      open,
      high,
      low,
      close,
      volume: 1000 + i * 10,
      isComplete: true,
    };
  });
}

test("Seam 8: translates a clean uptrend into bullish plain-English verdict, 4 bounded meters, chart line guides, and 4 tour steps", () => {
  const bars = makeLinearBars(90, 100, 1.5);
  const snap = analyzeMarket({
    instrument: BTC_META,
    interval: "1d",
    bars,
    source: SOURCE,
  });

  const brief = buildBeginnerBrief(snap);

  assert.equal(brief.mood, "bullish");
  assert.match(brief.headline, /uptrend|rising|upward|climbing/i);
  assert.ok(brief.summary.length > 40, "Summary should explain current behavior in plain English");
  assert.doesNotMatch(
    brief.headline + " " + brief.summary,
    /\b(buy now|strong buy|guaranteed|sell now)\b/i,
    "Must never emit black-box financial advice",
  );

  // Exactly 4 intuitive visual signal meters, each bounded 0..100 with 3 plain-English explanations
  assert.equal(brief.meters.length, 4);
  for (const m of brief.meters) {
    assert.ok(m.score >= 0 && m.score <= 100, `Meter ${m.id} score must stay within 0..100`);
    assert.ok(m.whatItIs.length > 15, `Meter ${m.id} needs plain-English 'what it is'`);
    assert.ok(m.whatItSaysNow.length > 15, `Meter ${m.id} needs live reading 'what it says now'`);
    assert.ok(m.whyItMatters.length > 15, `Meter ${m.id} needs 'why it matters'`);
  }

  // Interactive chart-line explainers cover all 6 visible overlays + sub-panes (including SMA 20/50)
  const lineIds = brief.chartGuides.map((g) => g.id);
  for (const required of ["candles", "averages", "bollinger", "trend", "cone", "rsi"] as const) {
    assert.ok(lineIds.includes(required), `Missing chart line explainer for ${required}`);
  }
  const bbGuide = brief.chartGuides.find((g) => g.id === "bollinger");
  assert.ok(bbGuide, "Must include Bollinger guide");
  const pctMatch = bbGuide.liveReadout.match(/(\d+)th percentile/);
  if (pctMatch) {
    const pctVal = Number(pctMatch[1]);
    assert.ok(pctVal >= 0 && pctVal <= 100, `Bandwidth percentile must be 0..100, got ${pctVal}`);
  }
  // Realized-Vol cone default label when no manual IV provided
  const coneGuide = brief.chartGuides.find((g) => g.id === "cone");
  assert.ok(coneGuide?.plainName.includes("Realized-Vol"), "Default cone should explicitly state Realized-Vol");
  for (const g of brief.chartGuides) {
    assert.ok(g.plainName.length > 3);
    assert.ok(g.howToRead.length > 20);
    assert.ok(g.liveReadout.length > 5);
    assert.ok(g.whyItMatters.length > 20);
  }

  // 4-step Guided Chart Tour anchored to live bar indices
  assert.equal(brief.tourSteps.length, 4);
  for (const step of brief.tourSteps) {
    assert.ok(step.title.length > 5);
    assert.ok(step.body.length > 25);
    assert.ok(step.takeaway.length > 15);
    assert.ok(step.highlightRange[0] <= step.highlightRange[1]);
    assert.ok(step.highlightRange[1] < snap.bars.length);
  }
});

test("Seam 8: translates a steady downtrend into bearish plain-English verdict without contradicting quant regime", () => {
  const bars = makeLinearBars(90, 260, -1.6);
  const snap = analyzeMarket({
    instrument: BTC_META,
    interval: "1d",
    bars,
    source: SOURCE,
  });

  const brief = buildBeginnerBrief(snap);

  assert.equal(snap.regime.direction, "bearish");
  assert.equal(brief.mood, "bearish");
  assert.match(brief.headline, /downtrend|falling|downward|pressure/i);
  const momentumMeter = brief.meters.find((m) => m.id === "momentum");
  assert.ok(momentumMeter, "Must include momentum meter");
  assert.ok(momentumMeter.score < 50, "Falling series momentum meter should be below 50");
});

test("Seam 8: handles flat price series and sub-cent crypto tokens (1e-5) cleanly without NaN or $0.00 truncation", () => {
  const flatSubCentBars = makeLinearBars(80, 0.000045, 0);
  const snap = analyzeMarket({
    instrument: {
      symbol: "PEPE-USD",
      name: "Pepe",
      assetClass: "crypto",
      currency: "USD",
      benchmarkSymbol: "BTC-USD",
    },
    interval: "1d",
    bars: flatSubCentBars,
    source: SOURCE,
  });

  const brief = buildBeginnerBrief(snap);
  assert.equal(brief.mood, "neutral");
  const joined = JSON.stringify(brief);
  assert.doesNotMatch(joined, /\bNaN\b|\bundefined\b|\bInfinity\b/);
  assert.match(brief.summary + " " + brief.keyLevels.currentPriceLabel, /0\.000045/);
});
