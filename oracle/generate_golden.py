"""
Independent Pure-Python Standard Library Numerical Verification Oracle for TAPE & CHALK.

Uses ONLY Python 3 stdlib (math, statistics, random, json) so it runs reliably on any
Python 3.10+ environment with zero native C-extension fragility while serving as a
100% independent numerical oracle against our TypeScript quant engine.
"""

from __future__ import annotations

import json
import math
import random
import statistics
from pathlib import Path


def norm_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def norm_ppf(p: float) -> float:
    """High-precision inverse standard normal CDF via bisection on math.erf (< 1e-14 error)."""
    if not (0.0 < p < 1.0):
        raise ValueError("p must be in (0, 1)")
    lo, hi = -10.0, 10.0
    for _ in range(100):
        mid = 0.5 * (lo + hi)
        if norm_cdf(mid) < p:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def generate_irregular_ohlcv(n: int = 90, seed: int = 20261228, scale: float = 1.0) -> list[dict]:
    rng = random.Random(seed)
    drifts = [0.0045] * 30 + [-0.0060] * 20 + [0.0005] * 20 + [0.0035] * (n - 70)
    vols = [0.014] * 30 + [0.028] * 20 + [0.007] * 20 + [0.018] * (n - 70)

    bars: list[dict] = []
    base_ts = 1767225600000  # 2026-01-01T00:00:00Z
    prev_c = 100.0 * scale
    for i in range(n):
        lr = drifts[i] + vols[i] * rng.gauss(0.0, 1.0)
        c = prev_c * math.exp(lr)
        gap = rng.gauss(0.0, 0.003)
        o = prev_c * math.exp(gap)
        hi_ext = abs(rng.gauss(0.0, 0.008))
        lo_ext = abs(rng.gauss(0.0, 0.008))
        h = max(o, c) * (1.0 + hi_ext)
        l = min(o, c) * max(0.01, 1.0 - lo_ext)
        vol = 1_000_000.0 * (1.0 + 0.6 * abs(lr) / 0.015 + 0.3 * rng.random())
        bars.append({
            "timestamp": base_ts + i * 86_400_000,
            "open": o,
            "high": h,
            "low": l,
            "close": c,
            "volume": vol,
        })
        prev_c = c
    return bars


def sma(values: list[float], w: int) -> list[float | None]:
    out: list[float | None] = [None] * len(values)
    for i in range(w - 1, len(values)):
        out[i] = statistics.fmean(values[i - w + 1 : i + 1])
    return out


def ema(values: list[float], span: int) -> list[float | None]:
    out: list[float | None] = [None] * len(values)
    if len(values) < span:
        return out
    alpha = 2.0 / (span + 1.0)
    prev = statistics.fmean(values[:span])
    out[span - 1] = prev
    for i in range(span, len(values)):
        prev = alpha * values[i] + (1.0 - alpha) * prev
        out[i] = prev
    return out


def wilder_smma(values: list[float], w: int) -> list[float | None]:
    out: list[float | None] = [None] * len(values)
    if len(values) < w:
        return out
    prev = statistics.fmean(values[:w])
    out[w - 1] = prev
    for i in range(w, len(values)):
        prev = ((w - 1) * prev + values[i]) / w
        out[i] = prev
    return out


def wilder_rsi(closes: list[float], w: int = 14) -> list[float | None]:
    n = len(closes)
    out: list[float | None] = [None] * n
    if n <= w:
        return out
    diffs = [closes[i] - closes[i - 1] for i in range(1, n)]
    gains = [d if d > 0.0 else 0.0 for d in diffs]
    losses = [-d if d < 0.0 else 0.0 for d in diffs]
    avg_g = wilder_smma(gains, w)
    avg_l = wilder_smma(losses, w)
    for i in range(w - 1, len(diffs)):
        g = avg_g[i]
        l = avg_l[i]
        assert g is not None and l is not None
        if g == 0.0 and l == 0.0:
            out[i + 1] = 50.0
        elif l == 0.0:
            out[i + 1] = 100.0
        elif g == 0.0:
            out[i + 1] = 0.0
        else:
            rs = g / l
            out[i + 1] = 100.0 - 100.0 / (1.0 + rs)
    return out


def bollinger(closes: list[float], w: int = 20, k: float = 2.0) -> dict[str, list[float | None]]:
    mid = sma(closes, w)
    upper: list[float | None] = [None] * len(closes)
    lower: list[float | None] = [None] * len(closes)
    pct_b: list[float | None] = [None] * len(closes)
    bw: list[float | None] = [None] * len(closes)
    for i in range(w - 1, len(closes)):
        window = closes[i - w + 1 : i + 1]
        m = statistics.fmean(window)
        s = statistics.stdev(window)  # ddof=1 matching GS-Quant
        u = m + k * s
        lo = m - k * s
        upper[i] = u
        lower[i] = lo
        bw[i] = (u - lo) / m if m != 0.0 else None
        pct_b[i] = (closes[i] - lo) / (u - lo) if (u - lo) > 1e-12 * abs(m) else None
    return {"middle": mid, "upper": upper, "lower": lower, "bandwidth": bw, "percentB": pct_b}


def macd(closes: list[float], fast: int = 12, slow: int = 26, signal: int = 9) -> dict[str, list[float | None]]:
    ef = ema(closes, fast)
    es = ema(closes, slow)
    n = len(closes)
    line: list[float | None] = [None] * n
    valid_vals: list[float] = []
    valid_idx: list[int] = []
    for i in range(n):
        if ef[i] is not None and es[i] is not None:
            v = ef[i] - es[i]
            line[i] = v
            valid_vals.append(v)
            valid_idx.append(i)
    sig_line: list[float | None] = [None] * n
    hist: list[float | None] = [None] * n
    if len(valid_vals) >= signal:
        sig_ema = ema(valid_vals, signal)
        for k, idx in enumerate(valid_idx):
            if sig_ema[k] is not None and line[idx] is not None:
                sig_line[idx] = sig_ema[k]
                hist[idx] = line[idx] - sig_ema[k]
    return {"line": line, "signal": sig_line, "histogram": hist}


def atr(bars: list[dict], w: int = 14) -> list[float | None]:
    n = len(bars)
    if n < w + 1:
        return [None] * n
    trs = []
    for i in range(1, n):
        h = bars[i]["high"]
        l = bars[i]["low"]
        pc = bars[i - 1]["close"]
        trs.append(max(h - l, abs(h - pc), abs(l - pc)))
    sm = wilder_smma(trs, w)
    return [None] + sm


def ols_window(closes: list[float], w: int) -> dict[str, list[float | None]]:
    n = len(closes)
    beta_norm: list[float | None] = [None] * n
    rsqr: list[float | None] = [None] * n
    resi_norm: list[float | None] = [None] * n
    xs = [float(j) for j in range(w)]
    x_mean = statistics.fmean(xs)
    sxx = sum((x - x_mean) ** 2 for x in xs)
    for i in range(w - 1, n):
        y = closes[i - w + 1 : i + 1]
        c_last = y[-1]
        y_mean = statistics.fmean(y)
        mean_abs = statistics.fmean(abs(v) for v in y)
        syy = sum((v - y_mean) ** 2 for v in y)
        y_std = math.sqrt(syy / w)
        if y_std <= 1e-12 * max(mean_abs, 1e-30):
            beta_norm[i] = 0.0
            rsqr[i] = None
            resi_norm[i] = 0.0
            continue
        sxy = sum((xs[j] - x_mean) * (y[j] - y_mean) for j in range(w))
        slope = sxy / sxx
        intercept = y_mean - slope * x_mean
        y_hat_last = intercept + slope * (w - 1)
        r = sxy / math.sqrt(sxx * syy)
        beta_norm[i] = slope / c_last
        rsqr[i] = min(1.0, max(0.0, r * r))
        resi_norm[i] = (c_last - y_hat_last) / c_last
    return {"beta": beta_norm, "rsqr": rsqr, "resi": resi_norm}


def realized_vol(closes: list[float], w: int, annualization: int) -> list[float | None]:
    n = len(closes)
    out: list[float | None] = [None] * n
    log_r = [math.log(closes[i] / closes[i - 1]) for i in range(1, n)]
    for i in range(w, n):
        window = log_r[i - w : i]
        out[i] = statistics.stdev(window) * math.sqrt(annualization)
    return out


def max_drawdown(closes: list[float]) -> float:
    peak = closes[0]
    mdd = 0.0
    for c in closes:
        if c > peak:
            peak = c
        dd = c / peak - 1.0
        if dd < mdd:
            mdd = dd
    return mdd


def gbm_quantiles(spot: float, sigma: float, horizon_years: float, drift: float = 0.0) -> dict[str, float]:
    ps = {"p05": 0.05, "p25": 0.25, "p50": 0.50, "p75": 0.75, "p95": 0.95}
    return {
        name: spot * math.exp((drift - 0.5 * sigma * sigma) * horizon_years + sigma * math.sqrt(horizon_years) * norm_ppf(p))
        for name, p in ps.items()
    }


def main() -> None:
    bars = generate_irregular_ohlcv(90, seed=20261228, scale=1.0)
    closes = [b["close"] for b in bars]

    hand_rsi_closes = [10.0, 11.0, 10.0, 12.0, 9.0]
    hand_ols_closes = [1.0, 2.0, 4.0]

    golden = {
        "meta": {
            "generator": "oracle/generate_golden.py",
            "runtime": "python-stdlib",
            "bars_count": len(bars),
        },
        "bars": bars,
        "indicators": {
            "sma20": sma(closes, 20),
            "ema12": ema(closes, 12),
            "ema26": ema(closes, 26),
            "rsi14": wilder_rsi(closes, 14),
            "bollinger20": bollinger(closes, 20, 2.0),
            "macd": macd(closes, 12, 26, 9),
            "atr14": atr(bars, 14),
            "vol20_equity_252": realized_vol(closes, 20, 252),
            "vol20_crypto_365": realized_vol(closes, 20, 365),
            "ols20": ols_window(closes, 20),
            "maxDrawdown": max_drawdown(closes),
        },
        "handCases": {
            "rsi3_10_11_10_12_9": wilder_rsi(hand_rsi_closes, 3),
            "ols3_1_2_4": ols_window(hand_ols_closes, 3),
            "straddle_approx_sigma02_T1": math.sqrt(2.0 / math.pi) * 0.2 * math.sqrt(1.0),
            "straddle_exact_bs_zero_rate_sigma02_T1": 2.0 * (2.0 * norm_cdf(0.2 * 0.5) - 1.0),
            "gbm_spot100_sigma03_T30d_365": gbm_quantiles(100.0, 0.30, 30.0 / 365.0, 0.0),
            "altman_01_02_01_10": 6.56 * 0.1 + 3.26 * 0.2 + 6.72 * 0.1 + 1.05 * 1.0,
        },
    }

    out_path = Path(__file__).resolve().parent / "golden.json"
    out_path.write_text(json.dumps(golden, indent=2), encoding="utf-8")
    print(f"Wrote {out_path} ({out_path.stat().st_size} bytes)")
    print("Check hand RSI(3):", golden["handCases"]["rsi3_10_11_10_12_9"])
    print("Check hand OLS(3):", golden["handCases"]["ols3_1_2_4"])
    print("Check straddle approx:", golden["handCases"]["straddle_approx_sigma02_T1"])
    print("Check Altman:", golden["handCases"]["altman_01_02_01_10"])


if __name__ == "__main__":
    main()
