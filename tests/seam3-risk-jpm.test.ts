import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { computeRiskSummary, computeDrawdownSeries, computeAlignedBetaCorrelation } from "../src/quant/risk.ts";
import {
  computeVolatilityCone,
  computeStraddleBreakevens,
  computeAltmanZDoublePrime,
} from "../src/quant/jpm-models.ts";
import type { Bar } from "../src/quant/types.ts";

const golden = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "oracle/golden.json"), "utf8"),
);

test("Seam 3: drawdown, recovery burden, annualization (252 vs 365), and aligned beta/correlation", () => {
  const dd = computeDrawdownSeries([100, 120, 90, 110]);
  assert.ok(Math.abs(dd.maxDrawdown - -0.25) < 1e-12);
  // -25% drawdown requires +33.333% recovery
  assert.ok(Math.abs(dd.requiredRecovery - 1 / 3) < 1e-12);

  // -20% drawdown requires +25% recovery
  const dd20 = computeDrawdownSeries([100, 80]);
  assert.ok(Math.abs(dd20.maxDrawdown - -0.2) < 1e-12);
  assert.ok(Math.abs(dd20.requiredRecovery - 0.25) < 1e-12);

  // Golden 90-bar max drawdown parity
  const goldenBars: Bar[] = golden.bars;
  const risk = computeRiskSummary(goldenBars, {
    annualizationFactor: 365,
    riskFreeRateAnnual: 0,
    benchmarkBars: goldenBars,
    benchmarkSymbol: "BTC-USD",
  });
  assert.ok(Math.abs(risk.maxDrawdown - golden.indicators.maxDrawdown) < 1e-12);
  assert.ok(Math.abs((risk.betaVsBenchmark as number) - 1.0) < 1e-10);
  assert.ok(Math.abs((risk.correlationVsBenchmark as number) - 1.0) < 1e-10);

  // Timestamp-aligned beta when asset returns are 2x benchmark (non-constant)
  const day = 86_400_000;
  const bench: Bar[] = [100, 102, 101, 105, 103, 108].map((c, i) => ({
    timestamp: i * day,
    open: c,
    high: c,
    low: c,
    close: c,
    volume: 100,
  }));
  // Construct asset with exact 2x simple return on shared timestamps + an extra unshared weekend bar
  const asset: Bar[] = [{ timestamp: 0, open: 100, high: 100, low: 100, close: 100, volume: 100 }];
  for (let i = 1; i < bench.length; i++) {
    const r = bench[i].close / bench[i - 1].close - 1;
    const prev = asset[asset.length - 1].close;
    const c = prev * (1 + 2 * r);
    asset.push({ timestamp: i * day, open: c, high: c, low: c, close: c, volume: 100 });
  }
  asset.push({ timestamp: 99 * day, open: 500, high: 500, low: 500, close: 500, volume: 100 });
  const aligned = computeAlignedBetaCorrelation(asset, bench);
  assert.ok(Math.abs((aligned.beta as number) - 2.0) < 1e-9);

  // Constant benchmark returns => undefined (null) beta
  const flatBench = bench.map((b) => ({ ...b, open: 100, high: 100, low: 100, close: 100 }));
  assert.equal(computeAlignedBetaCorrelation(asset, flatBench).beta, null);
});

test("Seam 3: JPMorgan straddle expected move, analytical GBM quantiles, seeded Monte Carlo, and Altman Z''", () => {
  // Straddle approximation vs exact BS zero-rate at sigma=0.2, T=1
  const cone1y = computeVolatilityCone({
    spot: 100,
    sigmaAnnual: 0.2,
    driftAnnual: 0,
    annualizationFactor: 365,
    horizonsDays: [365],
    seed: 42,
    paths: 300,
  });
  const h = cone1y.horizons[0];
  assert.ok(Math.abs(h.straddleExpectedMovePct - golden.handCases.straddle_approx_sigma02_T1) < 1e-12);
  assert.ok(Math.abs(h.exactBsStraddlePct - golden.handCases.straddle_exact_bs_zero_rate_sigma02_T1) < 1e-6);

  // Analytical GBM quantiles match Python stdlib golden oracle
  const cone30d = computeVolatilityCone({
    spot: 100,
    sigmaAnnual: 0.3,
    driftAnnual: 0,
    annualizationFactor: 365,
    horizonsDays: [30],
    seed: 7,
    paths: 400,
  });
  const g30 = golden.handCases.gbm_spot100_sigma03_T30d_365;
  for (const key of ["p05", "p25", "p50", "p75", "p95"] as const) {
    assert.ok(
      Math.abs(cone30d.horizons[0].quantiles[key] - g30[key]) < 1e-6,
      `GBM ${key} mismatch: ${cone30d.horizons[0].quantiles[key]} vs ${g30[key]}`,
    );
  }

  // Determinism: same seed produces identical Monte Carlo summary
  const cone30dRepeat = computeVolatilityCone({
    spot: 100,
    sigmaAnnual: 0.3,
    driftAnnual: 0,
    annualizationFactor: 365,
    horizonsDays: [30],
    seed: 7,
    paths: 400,
  });
  assert.deepEqual(cone30d.horizons[0].monteCarloSummary, cone30dRepeat.horizons[0].monteCarloSummary);

  // Zero vol & zero drift => terminal equals spot
  const zeroVol = computeVolatilityCone({
    spot: 250,
    sigmaAnnual: 0,
    driftAnnual: 0,
    annualizationFactor: 252,
    horizonsDays: [10],
    seed: 1,
    paths: 50,
  });
  assert.equal(zeroVol.horizons[0].quantiles.p05, 250);
  assert.equal(zeroVol.horizons[0].quantiles.p95, 250);

  // Straddle breakevens: Strike 100, call 4, put 3 => 93 and 107
  const be = computeStraddleBreakevens(100, 4, 3);
  assert.equal(be.lowerBreakeven, 93);
  assert.equal(be.upperBreakeven, 107);
  assert.ok(Math.abs(be.moveRequiredPct - 0.07) < 1e-12);

  // Altman Z''-Score (book-equity formulation)
  const alt = computeAltmanZDoublePrime({
    assetClass: "equity",
    asOfDate: "2026-12-28",
    inputs: {
      workingCapital: 10,
      retainedEarnings: 20,
      ebit: 10,
      bookEquity: 50,
      totalAssets: 100,
      totalLiabilities: 50,
      filedDate: "2026-11-01",
      periodEnd: "2026-09-30",
      sourceLabel: "Test 10-Q",
    },
  });
  assert.equal(alt.status, "available");
  if (alt.status === "available") {
    assert.ok(Math.abs(alt.score - golden.handCases.altman_01_02_01_10) < 1e-12);
    assert.equal(alt.zone, "safe");
  }

  // Point-in-time guard: filing dated AFTER asOfDate must NOT be visible
  const futureFiling = computeAltmanZDoublePrime({
    assetClass: "equity",
    asOfDate: "2026-10-15",
    inputs: {
      workingCapital: 10,
      retainedEarnings: 20,
      ebit: 10,
      bookEquity: 50,
      totalAssets: 100,
      totalLiabilities: 50,
      filedDate: "2026-11-01",
      periodEnd: "2026-09-30",
      sourceLabel: "Future 10-Q",
    },
  });
  assert.equal(futureFiling.status, "missing_inputs");

  // Crypto returns not_applicable
  const cryptoAlt = computeAltmanZDoublePrime({
    assetClass: "crypto",
    asOfDate: "2026-12-28",
    inputs: null,
  });
  assert.equal(cryptoAlt.status, "not_applicable");
});
