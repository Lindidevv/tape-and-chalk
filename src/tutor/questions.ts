import type { AnalysisSnapshot } from "../quant/types";
import type { SkillId, TutorQuestion } from "./types";

function fmtPct(v: number | null, digits = 1): string {
  if (v === null || !Number.isFinite(v)) return "N/A";
  const p = v * 100;
  return `${p > 0 ? "+" : ""}${p.toFixed(digits)}%`;
}

function fmtNum(v: number | null, digits = 2): string {
  if (v === null || !Number.isFinite(v)) return "N/A";
  return v.toFixed(digits);
}

/**
 * Dynamically synthesizes a single Socratic question anchored to the frozen `AnalysisSnapshot`.
 * Every variant pulls live telemetry from the snapshot so the learner practices reasoning on real market evidence.
 */
export function synthesizeQuestion(params: {
  snapshot: AnalysisSnapshot;
  skillId: SkillId;
  difficulty: 1 | 2 | 3 | 4 | 5;
  variantIndex: number;
  isDiagnostic: boolean;
  isSpacedReview: boolean;
}): TutorQuestion {
  const { snapshot, skillId, difficulty, variantIndex, isDiagnostic, isSpacedReview } = params;
  const n = snapshot.bars.length;
  const last = Math.max(0, n - 1);
  const sym = snapshot.instrument.symbol;
  const b = snapshot.bars[last];
  const rsqr20 = snapshot.factors.ols20.rsqr[last];
  const beta20 = snapshot.factors.ols20.beta[last];
  const resi20 = snapshot.factors.ols20.resi[last];
  const rsi14 = snapshot.indicators.rsi14.values[last];
  const bbBwPct = snapshot.indicators.bollinger20.bandwidthPercentile[last];
  const cord20 = snapshot.factors.cord20[last];
  const kmid2 = snapshot.factors.kbar.kmid2[last];
  const kup2 = snapshot.factors.kbar.kup2[last];
  const klow2 = snapshot.factors.kbar.klow2[last];
  const maxDd = snapshot.risk.maxDrawdown;
  const rec = snapshot.risk.requiredRecovery;
  const volAnn = snapshot.volatilityCone.sigmaAnnual;
  const h14 = snapshot.volatilityCone.horizons.find((h) => h.days === 14) ?? snapshot.volatilityCone.horizons[0];
  const ann = snapshot.conventions.annualizationFactor;

  const qid = `q-${skillId}-${snapshot.id}-v${variantIndex}`;
  const v = variantIndex % 2;

  switch (skillId) {
    case "kbar-price-action": {
      if (v === 0) {
        const dominantUpper = (kup2 ?? 0) > (klow2 ?? 0);
        return {
          id: qid,
          snapshotId: snapshot.id,
          symbol: sym,
          skillId,
          difficulty,
          isDiagnostic,
          isSpacedReview,
          maskIndicators: true,
          prompt: `Look at ${sym}'s latest closed candle: body-to-range KMID2 = ${fmtNum(kmid2)}, upper wick ratio KUP2 = ${fmtNum(kup2)}, lower wick ratio KLOW2 = ${fmtNum(klow2)}. What does a high KUP2 with a small KMID2 tell you about intraday order flow?`,
          chartContext: `Last closed bar (${new Date(b.timestamp).toISOString().slice(0, 10)}): O=${b.open.toFixed(2)}, H=${b.high.toFixed(2)}, L=${b.low.toFixed(2)}, C=${b.close.toFixed(2)}.`,
          highlightRange: { startIndex: Math.max(0, last - 4), endIndex: last },
          options: [
            {
              id: "a",
              label: "Buyers pushed price higher intraday, but sellers absorbed the rally and forced the close back down toward the body.",
            },
            {
              id: "b",
              label: "The candle confirms guaranteed multi-week bearish reversal regardless of surrounding trend.",
              misconceptionProbe: "Pause — does a single bar's wick override a multi-week regime, or does it only describe pressure inside one session?",
            },
            {
              id: "c",
              label: "Higher KUP2 means higher closing conviction because the session high was far above the open.",
              misconceptionProbe: "Look at the formula KUP2 = (High - max(Open, Close)) / (High - Low). If the close stayed near the high, would KUP2 be large or near zero?",
            },
            {
              id: "d",
              label: "KUP2 measures volume expansion rather than price rejection.",
              misconceptionProbe: "Check the inputs to Alpha158 K-bar features: does KUP2 use volume at all, or only O, H, L, C?",
            },
          ],
          correctOptionId: "a",
          requiredKeywords: ["reject", "absorb", "seller", "rally", "close"],
          explanation: `KUP2 = (High − max(Open, Close)) / (High − Low) isolates upper-wick rejection. On ${sym}'s latest bar, ${dominantUpper ? "upper wick exceeds lower wick" : "lower wick dominates"}, showing intra-bar supply/demand pushback — a single-bar clue that must still be weighed against trend and volume.`,
          devilsAdvocatePrompt: `Are you sure? Could an upper wick in a strong uptrend (like R² > 0.75) simply reflect brief profit-taking before continuation rather than a top?`,
        };
      }
      return {
        id: qid,
        snapshotId: snapshot.id,
        symbol: sym,
        skillId,
        difficulty,
        isDiagnostic,
        isSpacedReview,
        maskIndicators: true,
        prompt: `Qlib's Alpha158 normalizes K-bar features like KMID = (C − O)/O and KMID2 = (C − O)/(H − L). Why do quant desks normalize by Open or Range instead of using raw dollar body size (C − O)?`,
        chartContext: `${sym} last close = $${b.close.toFixed(2)}, KLEN = ${fmtPct(snapshot.factors.kbar.klen[last], 2)}.`,
        highlightRange: { startIndex: Math.max(0, last - 7), endIndex: last },
        options: [
          {
            id: "a",
            label: "Raw dollar moves aren't comparable across price levels, assets, or splits; dimensionless ratios make BTC at $50k and a $0.002 token scale-invariant.",
          },
          {
            id: "b",
            label: "Dividing by range guarantees the candle predicts next-day returns with positive IC.",
            misconceptionProbe: "Does changing the units of a measurement create predictive edge by itself, or does it merely make comparisons valid across scales?",
          },
          {
            id: "c",
            label: "Raw dollar differences cannot be computed in floating-point arithmetic.",
            misconceptionProbe: "Subtraction C − O is trivial in float64. Think about comparing a $2 move on a $20 stock vs a $2 move on a $2,000 asset.",
          },
        ],
        correctOptionId: "a",
        requiredKeywords: ["scale", "compar", "ratio", "asset", "percent"],
        explanation: "Dimensionless ratios like KMID and KMID2 achieve scale invariance across different asset prices, time eras, and stock splits — and avoid Qlib's absolute-epsilon bugs on sub-cent crypto.",
        devilsAdvocatePrompt: "What breaks in KMID2 = (C − O)/(H − L) on a completely flat doji bar where High equals Low?",
      };
    }

    case "trend-regime": {
      if (v === 0) {
        const slopeSign = (beta20 ?? 0) >= 0 ? "positive" : "negative";
        return {
          id: qid,
          snapshotId: snapshot.id,
          symbol: sym,
          skillId,
          difficulty,
          isDiagnostic,
          isSpacedReview,
          maskIndicators: true,
          prompt: `Suppose a stock shows a 20-bar OLS R² of 0.92 alongside a negative slope (BETA20 = −0.65%/bar). (For reference, ${sym} currently has R² = ${fmtNum(rsqr20)} and ${slopeSign} slope ${fmtPct(beta20, 2)}/bar.) What does R² = 0.92 tell you?`,
          chartContext: `20-bar regression window on ${sym} (bars ${Math.max(0, last - 19)}..${last}).`,
          highlightRange: { startIndex: Math.max(0, last - 19), endIndex: last, overlayFocus: "regression" },
          options: [
            {
              id: "a",
              label: "It measures trend linearity (tight fit around the line) — paired with a negative slope, it diagnoses a persistent downtrend, NOT a bullish setup.",
            },
            {
              id: "b",
              label: "An R² near 1.0 always indicates strong bullish momentum.",
              misconceptionProbe: "Think about the formula R² = r². If correlation r = −0.96 (straight line going DOWN), what is (−0.96)²?",
            },
            {
              id: "c",
              label: "An R² of 0.92 proves the trend has a 92% probability of continuing tomorrow.",
              misconceptionProbe: "Does goodness-of-fit on the PAST 20 bars measure future probability, or only how cleanly past closes hugged a line?",
            },
          ],
          correctOptionId: "a",
          requiredKeywords: ["linear", "downtrend", "slope", "fit", "direction"],
          explanation: "R² = r² is sign-blind: it only measures how tightly prices hugged the fitted line over the past window. You MUST pair R² with the sign of BETA (slope) — high R² + negative slope = disciplined downtrend.",
          devilsAdvocatePrompt: "And if price sits ABOVE its fitted trend line (positive RESI20) while BETA20 is negative, does that mean the trend turned upward?",
        };
      }
      return {
        id: qid,
        snapshotId: snapshot.id,
        symbol: sym,
        skillId,
        difficulty,
        isDiagnostic,
        isSpacedReview,
        maskIndicators: true,
        prompt: `${sym}'s 20-bar regression residual RESI20 is ${fmtPct(resi20, 2)} (R² = ${fmtNum(rsqr20)}). Why do quants track RESI20 separately from BETA20 (slope)?`,
        chartContext: `Fitted OLS line vs last close on ${sym}.`,
        highlightRange: { startIndex: Math.max(0, last - 19), endIndex: last, overlayFocus: "regression" },
        options: [
          {
            id: "a",
            label: "BETA20 gives the direction of the 20-bar path, while RESI20 isolates how stretched today's close is above or below that path (entry timing / reversion tension).",
          },
          {
            id: "b",
            label: "RESI20 is just Qlib's name for annualized volatility.",
            misconceptionProbe: "Residual means (Actual − Fitted) / Actual. Does a single bar's signed distance from a line equal standard deviation?",
          },
          {
            id: "c",
            label: "Positive RESI20 always means you must short immediately.",
            misconceptionProbe: "In a strong breakout with rising R², can price stay above its trailing regression line for several bars?",
          },
        ],
        correctOptionId: "a",
        requiredKeywords: ["stretch", "fitted", "direction", "deviation", "timing"],
        explanation: "Separating Slope (BETA), Consistency (RSQR), and Displacement (RESI) stops you from confusing a strong trend with an overextended entry.",
        devilsAdvocatePrompt: "What happens to Qlib's original ROC formula Ref(close, 20)/close when price rises +25%? Why did we flag that trap?",
      };
    }

    case "momentum-oscillators": {
      if (v === 0) {
        return {
          id: qid,
          snapshotId: snapshot.id,
          symbol: sym,
          skillId,
          difficulty,
          isDiagnostic,
          isSpacedReview,
          maskIndicators: true,
          prompt: `Consider an asset where Wilder RSI(14) prints 74 while 20-bar OLS R² is 0.89 and slope is positive. (${sym} currently reads RSI = ${fmtNum(rsi14, 1)}.) Why is shorting immediately solely because "RSI > 70 = overbought" a classic trap?`,
          chartContext: `14-bar Wilder RSI context on ${sym}.`,
          highlightRange: { startIndex: Math.max(0, last - 13), endIndex: last, overlayFocus: "rsi" },
          options: [
            {
              id: "a",
              label: "In a high-linearity uptrend, RSI measures the ratio of recent average gains to losses and can stay above 70 for weeks while price keeps climbing.",
            },
            {
              id: "b",
              label: "Wilder RSI cannot mathematically exceed 70 in trending markets.",
              misconceptionProbe: "Look at RSI = 100 − 100/(1 + RS). If average gains are 4× average losses, what is RSI?",
            },
            {
              id: "c",
              label: "RSI > 70 guarantees volume is falling.",
              misconceptionProbe: "Does the Wilder RSI formula take volume as an input anywhere?",
            },
          ],
          correctOptionId: "a",
          requiredKeywords: ["trend", "stay", "gain", "loss", "persist"],
          explanation: "RSI > 70 means gains have strongly outweighed losses over the last 14 periods — which is the mathematical signature of a strong trend, NOT an automatic reversal signal.",
          devilsAdvocatePrompt: "What happens in GS-Quant's upstream RSI code if a market is completely flat (zero gains AND zero losses)? Why did we change it to 50?",
        };
      }
      return {
        id: qid,
        snapshotId: snapshot.id,
        symbol: sym,
        skillId,
        difficulty,
        isDiagnostic,
        isSpacedReview,
        maskIndicators: true,
        prompt: `On ${sym}, MACD(12,26,9) histogram is ${fmtNum(snapshot.indicators.macd.histogram[last], 3)}. If price keeps making slightly higher closes while the MACD histogram shrinks toward zero, what is actually happening mathematically?`,
        chartContext: `EMA(12) vs EMA(26) spread on ${sym}.`,
        highlightRange: { startIndex: Math.max(0, last - 25), endIndex: last, overlayFocus: "rsi" },
        options: [
          {
            id: "a",
            label: "The rate of upward acceleration (EMA12 − EMA26 relative to its 9-bar EMA) is decelerating, though price has not yet confirmed a trend reversal.",
          },
          {
            id: "b",
            label: "Price is already below EMA(26) and in a confirmed bear market.",
            misconceptionProbe: "Can the gap between EMA(12) and EMA(26) narrow while EMA(12) is STILL above EMA(26)?",
          },
          {
            id: "c",
            label: "The shrinking histogram guarantees the next bar will close lower.",
            misconceptionProbe: "Does slowing speed mean a car is already driving in reverse?",
          },
        ],
        correctOptionId: "a",
        requiredKeywords: ["decelerat", "slow", "spread", "ema", "confirm"],
        explanation: "A shrinking positive MACD histogram measures deceleration (second derivative of price), not reversal. Waiting for structural confirmation (like losing SMA20/EMA26) avoids premature fades.",
        devilsAdvocatePrompt: "Why does MACD require at least 34 bars before its first non-null histogram value under strict warmup rules?",
      };
    }

    case "volatility-bands": {
      if (v === 0) {
        return {
          id: qid,
          snapshotId: snapshot.id,
          symbol: sym,
          skillId,
          difficulty,
          isDiagnostic,
          isSpacedReview,
          maskIndicators: true,
          prompt: `Suppose Bollinger(20, 2) bandwidth drops into its 8th trailing percentile (${sym} is currently at the ${bbBwPct !== null ? bbBwPct.toFixed(0) : "N/A"}th percentile). What does extreme volatility compression tell you about the DIRECTION of the next move?`,
          chartContext: `Bollinger(20, 2) envelope on ${sym}.`,
          highlightRange: { startIndex: Math.max(0, last - 19), endIndex: last, overlayFocus: "bollinger" },
          options: [
            {
              id: "a",
              label: "Nothing about direction — compression only indicates unusually low recent dispersion and elevated odds of volatility expansion in either direction.",
            },
            {
              id: "b",
              label: "A tight squeeze always resolves upward because sellers are exhausted.",
              misconceptionProbe: "Think about volatility clustering: when volatility expands out of a squeeze, why can't a symmetric standard deviation distinguish upside from downside?",
            },
            {
              id: "c",
              label: "Low bandwidth means risk is permanently low so position size should be quadrupled.",
              misconceptionProbe: "If you quadruple leverage right before a volatility expansion, what happens on the first breakout candle against you?",
            },
          ],
          correctOptionId: "a",
          requiredKeywords: ["nothing", "either", "direction", "volatility", "expansion"],
          explanation: "Standard deviation is symmetric: squaring deviations erases sign. Bollinger compression warns that volatility regime expansion is plausible, while offering zero directional bias on its own.",
          devilsAdvocatePrompt: "Now connect JPMorgan's straddle notebook: why is the ATM straddle approximation √(2/π)·σ·√T ≈ 0.80·σ·√T SMALLER than a 1σ move?",
        };
      }
      return {
        id: qid,
        snapshotId: snapshot.id,
        symbol: sym,
        skillId,
        difficulty,
        isDiagnostic,
        isSpacedReview,
        maskIndicators: true,
        prompt: `${sym} uses an annualization factor of ${ann} (${snapshot.instrument.assetClass}), giving annualized volatility σ = ${fmtPct(volAnn, 1)} and a 14-day realized-vol expected move of ±${fmtPct(h14?.straddleExpectedMovePct ?? null, 1)}. Why must we call this a "Realized-Volatility Cone" rather than an "Implied Move"?`,
        chartContext: `14-day GBM quantile cone & JPM straddle expectation on ${sym}.`,
        highlightRange: { startIndex: Math.max(0, last - 14), endIndex: last, overlayFocus: "cone" },
        options: [
          {
            id: "a",
            label: "Because σ was estimated backward from historical log returns, not backed out forward from live option market prices (which price upcoming events like earnings).",
          },
          {
            id: "b",
            label: "Because realized volatility is always strictly larger than implied volatility.",
            misconceptionProbe: "Before an earnings announcement or FOMC meeting, is option-implied volatility usually higher or lower than quiet trailing realized volatility?",
          },
          {
            id: "c",
            label: "Because GBM uses 252 days for crypto and 365 days for equities.",
            misconceptionProbe: "Check which market trades 24/7 (365 days) versus Monday–Friday exchange sessions (~252 days).",
          },
        ],
        correctOptionId: "a",
        requiredKeywords: ["historical", "option", "backward", "forward", "realized"],
        explanation: "Realized volatility looks backward at past returns; implied volatility prices forward expectations (including scheduled catalysts). Never mislabel a historical-vol cone as an options-implied forecast.",
        devilsAdvocatePrompt: "Why did we set default GBM drift μ = 0 in the scenario cone instead of plugging in the last 20 days' annualized return?",
      };
    }

    case "volume-confirmation": {
      return {
        id: qid,
        snapshotId: snapshot.id,
        symbol: sym,
        skillId,
        difficulty,
        isDiagnostic,
        isSpacedReview,
        maskIndicators: true,
        prompt: `On ${sym}, Qlib's 20-bar return-volume correlation CORD20 is ${fmtNum(cord20)}. If price breaks to a fresh 20-bar high while CORD20 turns strongly negative, what skepticism should that trigger?`,
        chartContext: `20-bar price-volume relationship on ${sym}.`,
        highlightRange: { startIndex: Math.max(0, last - 19), endIndex: last, overlayFocus: "volume" },
        options: [
          {
            id: "a",
            label: "Up-bars are occurring on shrinking volume while down-bars draw heavier volume — weakening the conviction case for the breakout.",
          },
          {
            id: "b",
            label: "Negative CORD20 means zero trades occurred on the exchange.",
            misconceptionProbe: "Correlation measures co-movement direction between return and Δlog(volume), not whether volume is zero.",
          },
          {
            id: "c",
            label: "Volume never matters once price crosses a 20-bar high.",
            misconceptionProbe: "Why do institutional desks distinguish high-participation breakouts from thin liquidity sweeps?",
          },
        ],
        correctOptionId: "a",
        requiredKeywords: ["shrink", "convict", "participat", "weak", "volume"],
        explanation: "CORD20 correlates daily returns with log volume changes. Negative CORD20 during a rally signals that rallies lack expanding participation — a reason to demand tighter invalidation levels.",
        devilsAdvocatePrompt: "When could a genuine uptrend still have low or flat volume (making negative CORD20 a false alarm)?",
      };
    }

    case "risk-drawdown": {
      const pctDd = Math.abs(maxDd * 100);
      const pctRec = rec * 100;
      const sampleDd = pctDd >= 5 ? pctDd : 25;
      const sampleRec = pctDd >= 5 ? pctRec : 33.3;
      return {
        id: qid,
        snapshotId: snapshot.id,
        symbol: sym,
        skillId,
        difficulty,
        isDiagnostic,
        isSpacedReview,
        maskIndicators: false,
        prompt: `${sym}'s sample peak-to-trough drawdown is −${sampleDd.toFixed(1)}%. Roughly what percentage GAIN from that trough is required just to get back to breakeven — and why is it larger than ${sampleDd.toFixed(1)}%?`,
        chartContext: `Underwater drawdown curve across ${n} closed bars on ${sym}.`,
        highlightRange: { startIndex: 0, endIndex: last, overlayFocus: "drawdown" },
        options: [
          {
            id: "a",
            label: `About +${sampleRec.toFixed(1)}% — because losses shrink the capital base (Recovery = 1/(1 + DD) − 1), making drawdowns convexly punishing.`,
          },
          {
            id: "b",
            label: `Exactly +${sampleDd.toFixed(1)}% — a loss and a gain of the same percentage cancel out.`,
            misconceptionProbe: "Test it with $100: lose 50% -> you have $50. Now gain 50% on $50 -> how much do you have?",
          },
          {
            id: "c",
            label: `Less than +${sampleDd.toFixed(1)}% due to geometric compounding.`,
            misconceptionProbe: "Plug +50% then −50% into (1 + 0.5) × (1 − 0.5). Is the result above or below 1.0?",
          },
        ],
        correctOptionId: "a",
        requiredKeywords: ["base", "larger", "compound", "asymm", "recover"],
        explanation: `Compounding asymmetry means a −${sampleDd.toFixed(1)}% drawdown requires +${sampleRec.toFixed(1)}% to break even (and a −50% drawdown requires +100%). That is why risk management precedes alpha hunting.`,
        devilsAdvocatePrompt: "Now check GS-Quant's beta calculation: why must we align crypto and equity timestamps BEFORE computing returns when measuring BTC's beta to SPY?",
      };
    }

    case "factor-backtesting": {
      return {
        id: qid,
        snapshotId: snapshot.id,
        symbol: sym,
        skillId,
        difficulty,
        isDiagnostic,
        isSpacedReview,
        maskIndicators: false,
        prompt: `A backtest computes a breakout signal using today's close C_t, normalizes with full-sample mean/std (like upstream GS-Quant winsorize), and fills at today's open O_t. How many separate lookahead leaks are in that pipeline?`,
        chartContext: `Walk-forward causal verification rules on ${sym}.`,
        highlightRange: { startIndex: Math.max(0, last - 15), endIndex: last },
        options: [
          {
            id: "a",
            label: "Two severe leaks: (1) full-sample normalization leaks future distribution statistics into past bars, and (2) filling at O_t uses close C_t before it exists (must fill at O_{t+1}).",
          },
          {
            id: "b",
            label: "Zero — using daily OHLC bars automatically prevents lookahead bias.",
            misconceptionProbe: "At 9:30 AM open (O_t), do you already know the 4:00 PM close (C_t)? And does full-sample mean use December's prices in January?",
          },
          {
            id: "c",
            label: "Only one leak — full-sample normalization is harmless because it only rescales numbers.",
            misconceptionProbe: "If a huge crash happens in month 10, rescaling month 2 using the full-sample std lets month 2 'know' volatility will explode later. Does prefix invariance pass?",
          },
        ],
        correctOptionId: "a",
        requiredKeywords: ["future", "open", "next", "sample", "leak"],
        explanation: "Prefix invariance (`compute(bars[0..t])[t] === compute(all)[t]`) catches full-sample leakage, while strict `close[t] -> open[t+1]` execution prevents trading on prices you couldn't observe yet.",
        devilsAdvocatePrompt: "Why is a single-asset time-series IC over 40 overlapping 20-day windows much weaker statistically than Qlib's cross-sectional IC across 500 stocks?",
      };
    }
  }
}
