import type {
  AltmanInputs,
  AssetClass,
  CreditHealthResult,
  StraddleBreakevenResult,
  VolatilityConeHorizon,
} from "./types";

/** Error function approximation (Abramowitz & Stegun 7.1.26, max error < 1.5e-7). */
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return sign * y;
}

export function normCdf(x: number): number {
  return 0.5 * (1 + erf(x / Math.SQRT2));
}

/** Acklam rational approximation for inverse standard normal CDF (< 1.15e-9 error). */
export function normPpf(p: number): number {
  if (p <= 0 || p >= 1) throw new RangeError("p must be in (0, 1)");
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.38357751867269e2, -3.066479806614716e1, 2.506628277459239e0,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838e0,
    -2.549732539343734e0, 4.374664141464968e0, 2.938163982698783e0,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996e0,
    3.754408661907416e0,
  ];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;

  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -(
    (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  );
}

/** Mulberry32 deterministic PRNG so Monte Carlo scenarios are 100% reproducible. */
function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nextStandardNormal(rand: () => number): number {
  let u1 = rand();
  let u2 = rand();
  if (u1 < 1e-12) u1 = 1e-12;
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function sortedQuantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = p * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const frac = idx - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

export interface VolatilityConeOptions {
  spot: number;
  sigmaAnnual: number;
  driftAnnual?: number; // default 0 (neutral baseline, never disguised momentum forecast)
  annualizationFactor: number;
  horizonsDays: number[];
  seed?: number;
  paths?: number;
}

/**
 * JPMorgan Scenario Lab (`2_straddle.ipynb` + analytical lognormal GBM quantiles):
 * - Separates analytical lognormal cone from seeded Monte Carlo educational paths
 * - Separates ATM straddle expected absolute move (`sqrt(2/pi) * sigma * sqrt(T)`) from 1-sigma range
 */
export function computeVolatilityCone(options: VolatilityConeOptions): {
  sigmaAnnual: number;
  driftAnnual: number;
  horizons: VolatilityConeHorizon[];
} {
  const {
    spot,
    sigmaAnnual,
    driftAnnual = 0,
    annualizationFactor,
    horizonsDays,
    seed = 20261228,
    paths = 300,
  } = options;

  const sigma = Math.max(0, sigmaAnnual);
  const horizons: VolatilityConeHorizon[] = horizonsDays.map((days, hIdx) => {
    const years = days > 0 ? days / annualizationFactor : 0;
    const sqrtT = Math.sqrt(years);

    const straddleExpectedMovePct = Math.sqrt(2 / Math.PI) * sigma * sqrtT;
    const straddleExpectedMoveAbs = spot * straddleExpectedMovePct;
    const exactBsStraddlePct = 2 * (2 * normCdf(0.5 * sigma * sqrtT) - 1);

    const quantileAt = (p: number) =>
      years === 0 || sigma === 0
        ? spot * Math.exp(driftAnnual * years)
        : spot * Math.exp((driftAnnual - 0.5 * sigma * sigma) * years + sigma * sqrtT * normPpf(p));

    const quantiles = {
      p05: quantileAt(0.05),
      p25: quantileAt(0.25),
      p50: quantileAt(0.5),
      p75: quantileAt(0.75),
      p95: quantileAt(0.95),
    };

    // Seeded Monte Carlo GBM simulation
    const steps = Math.max(1, Math.min(days, 30));
    const dt = years / steps;
    const sqrtDt = Math.sqrt(dt);
    const driftStep = (driftAnnual - 0.5 * sigma * sigma) * dt;
    const rand = mulberry32(seed + hIdx * 7919);

    const terminals: number[] = new Array(paths);
    const samplePaths: number[][] = [];
    const keepSamples = Math.min(12, paths);

    for (let p = 0; p < paths; p++) {
      let price = spot;
      const trace = p < keepSamples ? [spot] : null;
      for (let s = 0; s < steps; s++) {
        const z = nextStandardNormal(rand);
        price = price * Math.exp(driftStep + sigma * sqrtDt * z);
        if (trace) trace.push(price);
      }
      terminals[p] = price;
      if (trace) samplePaths.push(trace);
    }

    const sorted = [...terminals].sort((a, b) => a - b);
    const meanVal = terminals.reduce((acc, v) => acc + v, 0) / terminals.length;

    return {
      days,
      years,
      straddleExpectedMovePct,
      straddleExpectedMoveAbs,
      exactBsStraddlePct,
      quantiles,
      monteCarloSummary: {
        seed: seed + hIdx * 7919,
        paths,
        mean: meanVal,
        p05: sortedQuantile(sorted, 0.05),
        p50: sortedQuantile(sorted, 0.5),
        p95: sortedQuantile(sorted, 0.95),
        samplePaths,
      },
    };
  });

  return { sigmaAnnual: sigma, driftAnnual, horizons };
}

/** Exact expiration breakevens for a long ATM/straddle given call and put premiums. */
export function computeStraddleBreakevens(
  strike: number,
  callPremium: number,
  putPremium: number,
): StraddleBreakevenResult {
  const totalPremium = callPremium + putPremium;
  return {
    strike,
    callPremium,
    putPremium,
    totalPremium,
    lowerBreakeven: strike - totalPremium,
    upperBreakeven: strike + totalPremium,
    moveRequiredPct: strike > 0 ? totalPremium / strike : 0,
  };
}

function mapAltmanRating(zDoublePrime: number): string {
  // Approximate Altman (1995) Z'' -> S&P bond rating mapping (with 3.25 constant equivalent shift)
  const zWithConst = zDoublePrime + 3.25;
  if (zWithConst >= 8.15) return "AAA";
  if (zWithConst >= 7.6) return "AA+";
  if (zWithConst >= 7.3) return "AA";
  if (zWithConst >= 7.0) return "AA-";
  if (zWithConst >= 6.85) return "A+";
  if (zWithConst >= 6.65) return "A";
  if (zWithConst >= 6.4) return "A-";
  if (zWithConst >= 6.25) return "BBB+";
  if (zWithConst >= 5.85) return "BBB";
  if (zWithConst >= 5.65) return "BBB-";
  if (zWithConst >= 5.25) return "BB+";
  if (zWithConst >= 4.95) return "BB";
  if (zWithConst >= 4.75) return "BB-";
  if (zWithConst >= 4.5) return "B+";
  if (zWithConst >= 4.15) return "B";
  if (zWithConst >= 3.75) return "B-";
  if (zWithConst >= 3.2) return "CCC+";
  if (zWithConst >= 2.5) return "CCC";
  return "D / Distressed";
}

/**
 * Altman Z''-Score (1995 non-manufacturer book-equity formulation):
 * Z'' = 6.56*x1 + 3.26*x2 + 6.72*x3 + 1.05*x4
 * Cutoffs: > 2.6 Safe, 1.1 - 2.6 Grey, < 1.1 Distress.
 * Enforces point-in-time `filedDate <= asOfDate` so future filings never leak into historical analysis.
 */
export function computeAltmanZDoublePrime(params: {
  assetClass: AssetClass;
  sector?: string;
  asOfDate: string; // YYYY-MM-DD
  inputs: AltmanInputs | null;
}): CreditHealthResult {
  if (params.assetClass === "crypto") {
    return {
      status: "not_applicable",
      reason: "Cryptocurrencies have no corporate balance sheet or debt covenant structure.",
      educationalNote:
        "Altman Z'' evaluates corporate solvency from Working Capital, Retained Earnings, EBIT, and Book Equity vs Liabilities. For crypto assets, assess liquidity depth, realized volatility, and drawdown risk instead.",
    };
  }
  if (params.assetClass === "etf") {
    return {
      status: "not_applicable",
      reason: "ETFs are diversified fund baskets rather than single corporate issuers.",
      educationalNote:
        "Altman Z'' applies to individual non-financial corporate balance sheets, not index ETFs.",
    };
  }
  if (params.sector && /bank|insur|financial/i.test(params.sector)) {
    return {
      status: "not_applicable",
      reason: "Altman Z'' is not calibrated for banks, insurers, or financial institutions.",
      educationalNote:
        "Financial firms carry deposits and regulatory capital structures that distort standard Working Capital and Liability ratios.",
    };
  }

  const inp = params.inputs;
  if (!inp) {
    return {
      status: "missing_inputs",
      missingFields: [
        "workingCapital",
        "retainedEarnings",
        "ebit",
        "bookEquity",
        "totalAssets",
        "totalLiabilities",
      ],
      reason: "No verified balance-sheet filing available for this equity.",
    };
  }

  // Point-in-time lookahead guard: filing must already be published as of `asOfDate`
  if (inp.filedDate > params.asOfDate) {
    return {
      status: "missing_inputs",
      missingFields: ["filedDate <= asOfDate"],
      reason: `Filing dated ${inp.filedDate} was not yet public as of ${params.asOfDate} (point-in-time guard).`,
    };
  }

  const missing: string[] = [];
  if (!Number.isFinite(inp.workingCapital)) missing.push("workingCapital");
  if (!Number.isFinite(inp.retainedEarnings)) missing.push("retainedEarnings");
  if (!Number.isFinite(inp.ebit)) missing.push("ebit");
  if (!Number.isFinite(inp.bookEquity)) missing.push("bookEquity");
  if (!Number.isFinite(inp.totalAssets) || inp.totalAssets <= 0) missing.push("totalAssets");
  if (!Number.isFinite(inp.totalLiabilities) || inp.totalLiabilities <= 0) {
    missing.push("totalLiabilities");
  }

  if (missing.length > 0) {
    return {
      status: "missing_inputs",
      missingFields: missing,
      reason: `Incomplete balance-sheet inputs: ${missing.join(", ")}.`,
    };
  }

  const x1 = inp.workingCapital / inp.totalAssets;
  const x2 = inp.retainedEarnings / inp.totalAssets;
  const x3 = inp.ebit / inp.totalAssets;
  const x4 = inp.bookEquity / inp.totalLiabilities;
  const score = 6.56 * x1 + 3.26 * x2 + 6.72 * x3 + 1.05 * x4;
  const zone: "safe" | "grey" | "distress" =
    score > 2.6 ? "safe" : score >= 1.1 ? "grey" : "distress";

  return {
    status: "available",
    formulaVersion: "altman-z-double-prime-book-equity-1995",
    score,
    zone,
    indicativeRating: mapAltmanRating(score),
    ratios: { x1, x2, x3, x4 },
    filedDate: inp.filedDate,
    periodEnd: inp.periodEnd,
    sourceLabel: inp.sourceLabel,
    asOfDate: params.asOfDate,
  };
}
