import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  sma,
  ema,
  wilderRsi,
  bollingerBands,
  macd,
  atr,
  realizedVolatility,
  rollingZScore,
  computeIndicators,
} from "../src/quant/gs-indicators.ts";
import { computeQlibFactors, olsRolling } from "../src/quant/qlib-alpha.ts";
import type { Bar } from "../src/quant/types.ts";

const golden = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "oracle/golden.json"), "utf8"),
);

function assertSeriesClose(
  actual: Array<number | null>,
  expected: Array<number | null>,
  label: string,
  tol = 1e-9,
) {
  assert.equal(actual.length, expected.length, `${label}: length mismatch`);
  for (let i = 0; i < actual.length; i++) {
    const a = actual[i];
    const e = expected[i];
    if (e === null) {
      assert.equal(a, null, `${label}[${i}]: expected null, got ${a}`);
    } else {
      assert.notEqual(a, null, `${label}[${i}]: expected ${e}, got null`);
      const scale = Math.max(1, Math.abs(e));
      assert.ok(
        Math.abs((a as number) - e) <= tol * scale,
        `${label}[${i}]: actual=${a}, expected=${e}, diff=${Math.abs((a as number) - e)}`,
      );
    }
  }
}

test("Seam 2: hand-verified ground truths (SMA, RSI(3), flat RSI, OLS [1,2,4], K-bar)", () => {
  assert.deepEqual(sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);

  // Hand-computed RSI(3) on [10, 11, 10, 12, 9] => [null, null, null, 75, 35.294117647...]
  const rsi3 = wilderRsi([10, 11, 10, 12, 9], 3);
  assertSeriesClose(rsi3.values, golden.handCases.rsi3_10_11_10_12_9, "hand RSI(3)", 1e-12);

  // Strictly increasing => 100; strictly decreasing => 0; flat => 50 with flatFlag=true
  const up = wilderRsi([1, 2, 3, 4, 5], 3);
  assert.equal(up.values[3], 100);
  assert.equal(up.values[4], 100);

  const down = wilderRsi([5, 4, 3, 2, 1], 3);
  assert.equal(down.values[3], 0);
  assert.equal(down.values[4], 0);

  const flat = wilderRsi([100, 100, 100, 100, 100], 3);
  assert.equal(flat.values[3], 50);
  assert.equal(flat.flatFlags[3], true);

  // Hand-computed OLS(3) on [1, 2, 4] => slope=1.5, beta=1.5/4=0.375, rsqr=27/28, resi=(1/6)/4=1/24
  const ols3 = olsRolling([1, 2, 4], 3);
  assertSeriesClose(ols3.beta, golden.handCases.ols3_1_2_4.beta, "hand OLS beta", 1e-12);
  assertSeriesClose(ols3.rsqr, golden.handCases.ols3_1_2_4.rsqr, "hand OLS rsqr", 1e-12);
  assertSeriesClose(ols3.resi, golden.handCases.ols3_1_2_4.resi, "hand OLS resi", 1e-12);

  // Constant window => slope 0, rsqr null, zscore null
  const constOls = olsRolling([50, 50, 50, 50], 3);
  assert.equal(constOls.beta[2], 0);
  assert.equal(constOls.rsqr[2], null);
  assert.equal(rollingZScore([50, 50, 50, 50], 3)[2], null);

  // Hand-computed K-bar OHLC (100, 112, 95, 105): KUP=(112-105)/100=0.07, KSFT=(210-112-95)/100=0.03
  const singleBar: Bar[] = [{ timestamp: 1, open: 100, high: 112, low: 95, close: 105, volume: 1000 }];
  const q = computeQlibFactors(singleBar);
  assert.ok(Math.abs(q.kbar.kup[0] - 0.07) < 1e-12);
  assert.ok(Math.abs(q.kbar.ksft[0] - 0.03) < 1e-12);
});

test("Seam 2: matches independent Python stdlib golden oracle across 90 irregular bars", () => {
  const bars: Bar[] = golden.bars;
  const closes = bars.map((b) => b.close);

  assertSeriesClose(sma(closes, 20), golden.indicators.sma20, "SMA20");
  assertSeriesClose(ema(closes, 12), golden.indicators.ema12, "EMA12");
  assertSeriesClose(ema(closes, 26), golden.indicators.ema26, "EMA26");
  assertSeriesClose(wilderRsi(closes, 14).values, golden.indicators.rsi14, "RSI14");

  const bb = bollingerBands(closes, 20, 2.0);
  assertSeriesClose(bb.middle, golden.indicators.bollinger20.middle, "BB middle");
  assertSeriesClose(bb.upper, golden.indicators.bollinger20.upper, "BB upper");
  assertSeriesClose(bb.lower, golden.indicators.bollinger20.lower, "BB lower");
  assertSeriesClose(bb.bandwidth, golden.indicators.bollinger20.bandwidth, "BB bandwidth");
  assertSeriesClose(bb.percentB, golden.indicators.bollinger20.percentB, "BB percentB");

  const m = macd(closes, 12, 26, 9);
  assertSeriesClose(m.line, golden.indicators.macd.line, "MACD line");
  assertSeriesClose(m.signal, golden.indicators.macd.signal, "MACD signal");
  assertSeriesClose(m.histogram, golden.indicators.macd.histogram, "MACD hist");

  assertSeriesClose(atr(bars, 14), golden.indicators.atr14, "ATR14");
  assertSeriesClose(
    realizedVolatility(closes, 20, 252),
    golden.indicators.vol20_equity_252,
    "Vol20 equity 252",
  );
  assertSeriesClose(
    realizedVolatility(closes, 20, 365),
    golden.indicators.vol20_crypto_365,
    "Vol20 crypto 365",
  );

  const q = computeQlibFactors(bars);
  assertSeriesClose(q.ols20.beta, golden.indicators.ols20.beta, "OLS20 beta");
  assertSeriesClose(q.ols20.rsqr, golden.indicators.ols20.rsqr, "OLS20 rsqr");
  assertSeriesClose(q.ols20.resi, golden.indicators.ols20.resi, "OLS20 resi");
});

test("Seam 2: strict prefix invariance (ZERO lookahead) and 1e-6 sub-cent scale invariance", () => {
  const bars: Bar[] = golden.bars;
  const fullInd = computeIndicators(bars, 365);
  const fullQlib = computeQlibFactors(bars);

  // Prefix invariance: truncating at cutoff t must produce byte-identical outputs at t
  for (const cutoff of [35, 55, 75]) {
    const prefix = bars.slice(0, cutoff + 1);
    const pInd = computeIndicators(prefix, 365);
    const pQlib = computeQlibFactors(prefix);

    assert.equal(pInd.sma20[cutoff], fullInd.sma20[cutoff], `SMA20 lookahead at ${cutoff}`);
    assert.equal(pInd.rsi14.values[cutoff], fullInd.rsi14.values[cutoff], `RSI14 lookahead at ${cutoff}`);
    assert.equal(pInd.bollinger20.upper[cutoff], fullInd.bollinger20.upper[cutoff], `BB lookahead at ${cutoff}`);
    assert.equal(pInd.macd.histogram[cutoff], fullInd.macd.histogram[cutoff], `MACD lookahead at ${cutoff}`);
    assert.equal(pInd.zscore20[cutoff], fullInd.zscore20[cutoff], `ZScore lookahead at ${cutoff}`);
    assert.equal(pInd.robustZscore20[cutoff], fullInd.robustZscore20[cutoff], `RobustZ lookahead at ${cutoff}`);
    assert.equal(pInd.winsorizedReturns20[cutoff], fullInd.winsorizedReturns20[cutoff], `Winsor lookahead at ${cutoff}`);
    assert.equal(pQlib.ols20.rsqr[cutoff], fullQlib.ols20.rsqr[cutoff], `RSQR20 lookahead at ${cutoff}`);
    assert.equal(pQlib.ols20.resi[cutoff], fullQlib.ols20.resi[cutoff], `RESI20 lookahead at ${cutoff}`);
    assert.equal(pQlib.corr20[cutoff], fullQlib.corr20[cutoff], `CORR20 lookahead at ${cutoff}`);
  }

  // Scale invariance (1e-6 sub-cent crypto tokens must NOT get blanked out by Qlib 2e-5 bug)
  const scaled: Bar[] = bars.map((b) => ({
    ...b,
    open: b.open * 1e-6,
    high: b.high * 1e-6,
    low: b.low * 1e-6,
    close: b.close * 1e-6,
  }));
  const scaledQlib = computeQlibFactors(scaled);
  const last = bars.length - 1;
  assert.notEqual(scaledQlib.ols20.rsqr[last], null, "Sub-cent RSQR must not be blanked");
  assert.ok(Math.abs((scaledQlib.ols20.rsqr[last] as number) - (fullQlib.ols20.rsqr[last] as number)) < 1e-10);
  assert.ok(Math.abs((scaledQlib.ols20.beta[last] as number) - (fullQlib.ols20.beta[last] as number)) < 1e-10);
  assert.ok(Math.abs((scaledQlib.ols20.resi[last] as number) - (fullQlib.ols20.resi[last] as number)) < 1e-10);

  // Qlib ROC vs conventional ROC orientation test
  const rocBars: Bar[] = Array.from({ length: 22 }, (_, i) => ({
    timestamp: i * 86_400_000,
    open: i === 21 ? 125 : 100,
    high: i === 21 ? 125 : 100,
    low: i === 21 ? 125 : 100,
    close: i === 21 ? 125 : 100,
    volume: 1000,
  }));
  const rocF = computeQlibFactors(rocBars);
  assert.ok(Math.abs((rocF.roc20[21] as number) - 0.25) < 1e-12, "Conventional ROC must be +25%");
  assert.ok(Math.abs((rocF.qlibRoc20[21] as number) - 0.8) < 1e-12, "Qlib ROC must be 0.8");
});
