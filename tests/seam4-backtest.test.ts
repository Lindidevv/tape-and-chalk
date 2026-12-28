import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { runBacktest } from "../src/quant/backtest.ts";
import type { Bar } from "../src/quant/types.ts";

const golden = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "oracle/golden.json"), "utf8"),
);

const DAY = 86_400_000;

test("Seam 4: hand-audited 6-bar ledger enforces strict t -> t+1 next-open execution and fee monotonicity", () => {
  // Signal is 1 on bar 1 (close 100) and bar 2 (close 120), 0 thereafter.
  // Must enter at bar 2 open (100), hold through bar 3 open (110) -> exit at bar 4 open (132).
  // Wait: let's define signal[t] = desired position for interval [open_{t+1} .. open_{t+2}]:
  // Bar 0: O=100, C=100, sig=0
  // Bar 1: O=100, C=100, sig=1 (enter at Bar 2 open = 100)
  // Bar 2: O=100, C=115, sig=1 (stay long from Bar 2 open 100 -> Bar 3 open 120: +20%)
  // Bar 3: O=120, C=110, sig=0 (exit at Bar 4 open = 108 -> Bar 3 open 120 to Bar 4 open 108: -10%)
  // Bar 4: O=108, C=105, sig=0
  // Bar 5: O=105, C=105, sig=0
  // Gross compounded return: 1.2 * 0.9 - 1 = +8.0%, sum return: +20% - 10% = +10.0%
  const bars: Bar[] = [
    { timestamp: 0 * DAY, open: 100, high: 101, low: 99, close: 100, volume: 100 },
    { timestamp: 1 * DAY, open: 100, high: 101, low: 99, close: 100, volume: 100 },
    { timestamp: 2 * DAY, open: 100, high: 120, low: 99, close: 115, volume: 100 },
    { timestamp: 3 * DAY, open: 120, high: 121, low: 108, close: 110, volume: 100 },
    { timestamp: 4 * DAY, open: 108, high: 109, low: 104, close: 105, volume: 100 },
    { timestamp: 5 * DAY, open: 105, high: 106, low: 104, close: 105, volume: 100 },
  ];

  const customSignals = [0, 1, 1, 0, 0, 0];
  const zeroCost = runBacktest(bars, {
    strategyId: "custom",
    customSignals,
    feeBps: 0,
    slippageBps: 0,
    annualizationFactor: 252,
  });

  assert.ok(Math.abs(zeroCost.totalReturnCompound - 0.08) < 1e-12, `Expected 0.08, got ${zeroCost.totalReturnCompound}`);
  assert.ok(Math.abs(zeroCost.totalReturnArithmetic - 0.1) < 1e-12, `Expected 0.10, got ${zeroCost.totalReturnArithmetic}`);
  assert.equal(zeroCost.tradeCount, 1);

  // Higher costs must NEVER improve total return
  const withCosts = runBacktest(bars, {
    strategyId: "custom",
    customSignals,
    feeBps: 10,
    slippageBps: 5,
    annualizationFactor: 252,
  });
  assert.ok(withCosts.totalReturnCompound < zeroCost.totalReturnCompound);

  // Anti-lookahead: mutating bar 2 close from 115 to 999 cannot change bar 1's decision or bar 2 open fill
  const mutated = bars.map((b, i) => (i === 2 ? { ...b, close: 999, high: 999 } : b));
  const mRes = runBacktest(mutated, {
    strategyId: "custom",
    customSignals,
    feeBps: 0,
    slippageBps: 0,
    annualizationFactor: 252,
  });
  assert.equal(mRes.trades[0].entryPrice, zeroCost.trades[0].entryPrice);
});

test("Seam 4: preregistered strategy breakout excludes current bar & reports walk-forward folds and time-series IC", () => {
  const bars: Bar[] = golden.bars;
  const res = runBacktest(bars, {
    strategyId: "linearity-breakout",
    feeBps: 10,
    slippageBps: 5,
    annualizationFactor: 365,
  });

  assert.equal(res.equityCurveCompound.length, bars.length);
  assert.equal(res.buyAndHoldCurve.length, bars.length);
  assert.equal(res.equityCurveCompound[0], 1);
  assert.ok(res.folds.length >= 2);
  assert.ok(res.icLabel.toLowerCase().includes("time-series"));
  assert.ok(Number.isFinite(res.effectiveSampleSize));

  // Prefix invariance on strategy signal generation: mutating final 10 bars cannot alter decisions before cutoff
  const cutoff = 60;
  const mutated = bars.map((b, i) =>
    i > cutoff ? { ...b, open: b.open * 3, high: b.high * 3, low: b.low * 3, close: b.close * 3 } : b,
  );
  const resMut = runBacktest(mutated, {
    strategyId: "linearity-breakout",
    feeBps: 10,
    slippageBps: 5,
    annualizationFactor: 365,
  });
  for (let i = 0; i <= cutoff; i++) {
    assert.equal(res.signals[i], resMut.signals[i], `Strategy signal leaked future data at bar ${i}`);
  }
});
