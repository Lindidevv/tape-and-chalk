import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { generateDeterministicFixtureBars, resolveInstrument } from "../src/data/fixtures.ts";
import { isYahooBarComplete } from "../src/data/providers.ts";
import { runBacktest } from "../src/quant/backtest.ts";
import { analyzeMarket } from "../src/quant/engine.ts";
import { formatPrice } from "../src/quant/format.ts";
import { computeAltmanZDoublePrime } from "../src/quant/jpm-models.ts";
import {
  createInitialTutorState,
  serializeTutorState,
  transitionTutor,
} from "../src/tutor/engine.ts";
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
  assert.equal(bars1w[1].timestamp - bars1w[0].timestamp, 7 * 86_400_000);
});

test("DATA-03 & R2-DATA-03: mixed live/fixture benchmark refused in BOTH directions", () => {
  const inst = resolveInstrument("NVDA");
  const bars: Bar[] = golden.bars;
  const liveSrc = { provider: "Yahoo Finance", mode: "live" as const, fetchedAt: "2026-12-28T00:00:00Z", stale: false };
  const fixSrc = { provider: "Fixture", mode: "fixture" as const, fetchedAt: "2026-12-28T00:00:00Z", stale: true };

  // Live asset + fixture benchmark
  const snap1 = analyzeMarket({
    instrument: inst,
    interval: "1d",
    bars,
    benchmarkBars: bars,
    source: liveSrc,
    benchmarkSource: fixSrc,
  });
  assert.equal(snap1.risk.betaVsBenchmark, null);
  assert.equal(snap1.risk.correlationVsBenchmark, null);

  // Reverse: fixture asset + live benchmark
  const snap2 = analyzeMarket({
    instrument: inst,
    interval: "1d",
    bars,
    benchmarkBars: bars,
    source: fixSrc,
    benchmarkSource: liveSrc,
  });
  assert.equal(snap2.risk.betaVsBenchmark, null);
  assert.equal(snap2.risk.correlationVsBenchmark, null);
  assert.ok(snap2.warnings.some((w) => /omitted|cannot pair/i.test(w)));
});

test("R2-DATA-01 & R2-DATA-02: Yahoo completeness handles pre-market, in-session, post-close, and open 1w bars", () => {
  const tueOpen = Date.UTC(2026, 11, 22, 14, 30); // Tue 09:30 ET
  const wedOpen = Date.UTC(2026, 11, 23, 14, 30); // Wed 09:30 ET
  const wedClose = Date.UTC(2026, 11, 23, 21, 0); // Wed 16:00 ET
  const wedPreMarket = Date.UTC(2026, 11, 23, 13, 0); // Wed 08:00 ET (before Wed open)
  const wedMidday = Date.UTC(2026, 11, 23, 17, 0); // Wed 12:00 ET
  const wedEvening = Date.UTC(2026, 11, 23, 22, 0); // Wed 17:00 ET

  // Pre-market Wednesday 08:00 ET: Tuesday's bar MUST be complete!
  assert.equal(
    isYahooBarComplete({ barTsMs: tueOpen, interval: "1d", nowMs: wedPreMarket, regStartMs: wedOpen, regEndMs: wedClose }),
    true,
  );
  // Midday Wednesday: Wednesday's bar is still in-progress -> false
  assert.equal(
    isYahooBarComplete({ barTsMs: wedOpen, interval: "1d", nowMs: wedMidday, regStartMs: wedOpen, regEndMs: wedClose }),
    false,
  );
  // Post-close Wednesday 17:00 ET: Wednesday's bar is now closed -> true
  assert.equal(
    isYahooBarComplete({ barTsMs: wedOpen, interval: "1d", nowMs: wedEvening, regStartMs: wedOpen, regEndMs: wedClose }),
    true,
  );
  // Weekly bar started 3 days ago -> still open -> false
  assert.equal(
    isYahooBarComplete({ barTsMs: wedOpen - 3 * 86_400_000, interval: "1w", nowMs: wedEvening, regStartMs: wedOpen, regEndMs: wedClose }),
    false,
  );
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
  assert.ok(Math.abs(compoundedFolds - bt.totalReturnCompound) < 1e-10);
});

test("R2-TUTOR-01..04: delayed recall rotates variant, mid-diagnostic resume preserves Q3 skill, invalid id ungraded, recall demotes only once", () => {
  const btcLive = analyzeMarket({
    instrument: resolveInstrument("BTC-USD"),
    interval: "1d",
    bars: golden.bars,
    source: { provider: "Binance", mode: "live", fetchedAt: "2026-12-28T00:00:00Z", stale: false },
  });
  const btcCached = analyzeMarket({
    instrument: resolveInstrument("BTC-USD"),
    interval: "1d",
    bars: golden.bars,
    source: { provider: "Binance", mode: "cached", fetchedAt: "2026-12-28T00:01:00Z", stale: false },
  });
  const nvdaSnap = analyzeMarket({
    instrument: resolveInstrument("NVDA"),
    interval: "1d",
    bars: golden.bars,
    source: { provider: "Yahoo", mode: "live", fetchedAt: "2026-12-28T00:00:00Z", stale: false },
  });

  // R2-TUTOR-02: identical live vs cached bars keep the EXACT same snapshotId!
  assert.equal(btcLive.id, btcCached.id);

  // R2-TUTOR-01: delayed unprompted recall MUST rotate variantKey (never repeat qA verbatim!)
  let st = transitionTutor(createInitialTutorState(), { type: "START_TEACHING", focusSkillId: "trend-regime" }, btcLive);
  const qA = st.activeQuestion!;
  st = transitionTutor(st, { type: "SUBMIT_ANSWER", optionId: qA.correctOptionId }, btcLive);
  const qB = st.activeQuestion!;
  assert.notEqual(qB.skillId, "trend-regime");
  st = transitionTutor(st, { type: "SUBMIT_ANSWER", optionId: qB.correctOptionId }, btcLive);
  const qC = st.activeQuestion!;
  assert.equal(qC.skillId, "trend-regime");
  assert.equal(qC.isUnpromptedRecall, true);
  assert.notEqual(qC.variantKey, qA.variantKey, "Delayed unprompted recall must rotate to a different variant");

  // R2-TUTOR-03: unknown optionId must be ignored ungraded
  const beforeInvalid = st;
  const afterInvalid = transitionTutor(st, { type: "SUBMIT_ANSWER", optionId: "typo-xyz" }, btcLive);
  assert.equal(afterInvalid.turn, beforeInvalid.turn);
  assert.equal(afterInvalid.attemptsOnCurrent, 0);

  // R2-TUTOR-04: two misses on one recall question reduce level by at most 1 (never 2!)
  const lvl2State = {
    ...st,
    skills: {
      ...st.skills,
      "trend-regime": { ...st.skills["trend-regime"], level: 2 as const },
    },
  };
  const wrongId = qC.options.find((o) => o.id !== qC.correctOptionId)!.id;
  const miss1 = transitionTutor(lvl2State, { type: "SUBMIT_ANSWER", optionId: wrongId }, btcLive);
  assert.equal(miss1.skills["trend-regime"].level, 1);
  const miss2 = transitionTutor(miss1, { type: "SUBMIT_ANSWER", optionId: wrongId }, btcLive);
  assert.equal(miss2.skills["trend-regime"].level, 1, "Second miss on same recall question must not double-demote");

  // R2-TUTOR-02: resume mid-diagnostic (at Q3 = volatility-bands) on NVDA preserves Q3 skill!
  let diag = transitionTutor(createInitialTutorState(), { type: "START_DIAGNOSTIC" }, btcLive);
  diag = transitionTutor(diag, { type: "SUBMIT_ANSWER", optionId: diag.activeQuestion!.correctOptionId }, btcLive);
  diag = transitionTutor(diag, { type: "SUBMIT_ANSWER", optionId: diag.activeQuestion!.correctOptionId }, btcLive);
  assert.equal(diag.activeQuestion!.skillId, "volatility-bands");
  const savedDiag = serializeTutorState(diag);
  const resumedOnNvda = transitionTutor(createInitialTutorState(), { type: "RESUME_STATE", serialized: savedDiag }, nvdaSnap);
  assert.equal(resumedOnNvda.phase, "diagnostic");
  assert.equal(resumedOnNvda.activeQuestion!.skillId, "volatility-bands");
  assert.equal(resumedOnNvda.activeQuestion!.snapshotId, nvdaSnap.id);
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
