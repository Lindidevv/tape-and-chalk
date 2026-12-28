import { formatNum, formatPct, formatPrice } from "../quant/format";
import type { AnalysisSnapshot } from "../quant/types";
import type { SkillId, TutorOption, TutorQuestion } from "./types";

interface RawQuestionSpec {
  maskIndicators: boolean;
  prompt: string;
  harderExtension: string;
  chartContext: string;
  highlightRange: TutorQuestion["highlightRange"];
  correctOption: { label: string };
  distractors: Array<{ label: string; misconceptionProbe: string }>;
  requiredKeywords: string[];
  explanation: string;
  devilsAdvocatePrompt: string;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Deterministically shuffles options so the correct choice varies across a/b/c/d. */
function buildShuffledOptions(
  seedStr: string,
  correct: { label: string },
  distractors: Array<{ label: string; misconceptionProbe: string }>,
): { options: TutorOption[]; correctOptionId: string } {
  const pool = [
    { label: correct.label, isCorrect: true, misconceptionProbe: undefined as string | undefined },
    ...distractors.map((d) => ({ label: d.label, isCorrect: false, misconceptionProbe: d.misconceptionProbe })),
  ];
  let s = hashSeed(seedStr);
  const nextRand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  const letters = ["a", "b", "c", "d"];
  let correctOptionId = "a";
  const options: TutorOption[] = pool.map((item, idx) => {
    const id = letters[idx] ?? String(idx + 1);
    if (item.isCorrect) correctOptionId = id;
    return { id, label: item.label, misconceptionProbe: item.misconceptionProbe };
  });
  return { options, correctOptionId };
}

function selectSpec(
  snapshot: AnalysisSnapshot,
  skillId: SkillId,
  variantKey: number,
): RawQuestionSpec {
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
  const corr20 = snapshot.factors.corr20[last];
  const kmid2 = snapshot.factors.kbar.kmid2[last];
  const kup2 = snapshot.factors.kbar.kup2[last];
  const klow2 = snapshot.factors.kbar.klow2[last];
  const maxDd = snapshot.risk.maxDrawdown;
  const rec = snapshot.risk.requiredRecovery;
  const volAnn = snapshot.volatilityCone.sigmaAnnual;
  const h14 = snapshot.volatilityCone.horizons.find((h) => h.days === 14) ?? snapshot.volatilityCone.horizons[0];
  const ann = snapshot.conventions.annualizationFactor;
  const v = variantKey % 2;

  switch (skillId) {
    case "kbar-price-action":
      if (v === 0) {
        return {
          maskIndicators: true,
          prompt: `Look at ${sym}'s latest closed candle: KMID2 = ${formatNum(kmid2)}, upper wick KUP2 = ${formatNum(kup2)}, lower wick KLOW2 = ${formatNum(klow2)}. What does a high KUP2 paired with a small KMID2 indicate about session order flow?`,
          harderExtension: " Also weigh why a single bar cannot override multi-week regime linearity.",
          chartContext: `Last closed bar (${new Date(b.timestamp).toISOString().slice(0, 10)}): O=$${formatPrice(b.open)}, H=$${formatPrice(b.high)}, L=$${formatPrice(b.low)}, C=$${formatPrice(b.close)}.`,
          highlightRange: { startIndex: Math.max(0, last - 4), endIndex: last },
          correctOption: {
            label: "Buyers pushed price higher intraday, but sellers absorbed the rally and forced the close back down toward the body.",
          },
          distractors: [
            {
              label: "The candle confirms guaranteed multi-week bearish reversal regardless of surrounding trend.",
              misconceptionProbe: "Pause: does one session's wick override a multi-week regime, or does it only describe pressure inside that single bar?",
            },
            {
              label: "Higher KUP2 means higher closing conviction because the session high was far above the open.",
              misconceptionProbe: "Check KUP2 = (High - max(Open, Close)) / (High - Low). If the close finished near the high, would KUP2 be large or near zero?",
            },
            {
              label: "KUP2 measures volume expansion rather than price rejection.",
              misconceptionProbe: "Look at the Alpha158 K-bar inputs: does KUP2 use volume at all, or strictly O, H, L, C?",
            },
          ],
          requiredKeywords: ["reject", "absorb", "seller", "rally", "close"],
          explanation: "KUP2 = (High - max(Open, Close)) / (High - Low) isolates upper-wick rejection inside a single session, which must still be weighed against trend and volume.",
          devilsAdvocatePrompt: "Could an upper wick in a high-R² uptrend simply reflect brief profit-taking before continuation rather than a durable top?",
        };
      }
      return {
        maskIndicators: true,
        prompt: `Qlib Alpha158 normalizes K-bar features as KMID = (C - O)/O and KMID2 = (C - O)/(H - L). Why do quant desks normalize by Open or Range instead of raw dollar body size (C - O)?`,
        harderExtension: " Consider both stock splits and sub-cent crypto tokens.",
        chartContext: `${sym} last close = $${formatPrice(b.close)}, KLEN = ${formatPct(snapshot.factors.kbar.klen[last], false)}.`,
        highlightRange: { startIndex: Math.max(0, last - 7), endIndex: last },
        correctOption: {
          label: "Raw dollar moves are not comparable across price levels, assets, or splits; dimensionless ratios preserve scale invariance.",
        },
        distractors: [
          {
            label: "Dividing by range guarantees positive predictive Information Coefficient on the next bar.",
            misconceptionProbe: "Does changing measurement units create predictive edge by itself, or does it merely make comparisons valid across scales?",
          },
          {
            label: "Raw dollar differences cannot be computed accurately in 64-bit floating point.",
            misconceptionProbe: "Subtraction C - O is trivial in float64. Compare a $2 move on a $20 stock versus a $2 move on a $2,000 asset.",
          },
        ],
        requiredKeywords: ["scale", "compar", "ratio", "asset"],
        explanation: "Dimensionless ratios achieve scale invariance across price eras, stock splits, and sub-cent crypto tokens.",
        devilsAdvocatePrompt: "What happens to KMID2 = (C - O)/(H - L) on a completely flat doji bar where High equals Low?",
      };

    case "trend-regime":
      if (v === 0) {
        return {
          maskIndicators: true,
          prompt: `Suppose an asset posts 20-bar OLS R² = 0.92 alongside a negative slope (BETA20 = -0.65%/bar). (${sym} currently reads R² = ${formatNum(rsqr20)}, slope = ${formatPct(beta20)}/bar.) What does R² = 0.92 tell you?`,
          harderExtension: " Distinguish goodness-of-fit from both direction and forward continuation probability.",
          chartContext: `20-bar regression window on ${sym} (bars ${Math.max(0, last - 19)} to ${last}).`,
          highlightRange: { startIndex: Math.max(0, last - 19), endIndex: last, overlayFocus: "regression" },
          correctOption: {
            label: "It measures trend linearity (tight fit around the line); paired with a negative slope, it diagnoses a persistent downtrend, not a bullish setup.",
          },
          distractors: [
            {
              label: "An R² near 1.0 always indicates strong bullish momentum.",
              misconceptionProbe: "Recall R² = r². If price falls in a straight line (r = -0.96), what is (-0.96)²?",
            },
            {
              label: "An R² of 0.92 proves a 92% probability that the trend continues tomorrow.",
              misconceptionProbe: "Does goodness-of-fit over the past 20 bars measure future probability, or only how tightly past closes hugged a line?",
            },
          ],
          requiredKeywords: ["linear", "downtrend", "slope", "fit"],
          explanation: "R² = r² is sign-blind: it only measures how closely past bars hugged the fitted line. Always pair R² with the sign of BETA20.",
          devilsAdvocatePrompt: "If price sits above its fitted trend line (positive RESI20) while BETA20 is negative, has the 20-bar trend turned bullish?",
        };
      }
      return {
        maskIndicators: true,
        prompt: `${sym}'s 20-bar regression residual RESI20 is ${formatPct(resi20)} (R² = ${formatNum(rsqr20)}). Why do quants track RESI20 separately from BETA20 (slope)?`,
        harderExtension: " Explain how the two interact when evaluating late breakout entries.",
        chartContext: `Fitted 20-bar OLS line vs last close $${formatPrice(b.close)} on ${sym}.`,
        highlightRange: { startIndex: Math.max(0, last - 19), endIndex: last, overlayFocus: "regression" },
        correctOption: {
          label: "BETA20 gives the direction of the 20-bar path, while RESI20 isolates how stretched today's close is relative to that path.",
        },
        distractors: [
          {
            label: "RESI20 is simply Qlib's alias for annualized log-return volatility.",
            misconceptionProbe: "Residual is (Actual - Fitted) / Actual on the current bar. Is a single signed distance equal to standard deviation?",
          },
          {
            label: "Positive RESI20 automatically requires shorting the next open.",
            misconceptionProbe: "During an orderly breakout with rising R², can closes sit above the trailing regression line for multiple sessions?",
          },
        ],
        requiredKeywords: ["stretch", "fitted", "direction", "deviation"],
        explanation: "Separating Slope (BETA), Consistency (RSQR), and Displacement (RESI) keeps you from confusing trend direction with entry stretch.",
        devilsAdvocatePrompt: "Why does Qlib's upstream ROC formula Ref(close, 20)/close drop BELOW 1.0 when price rallies +25%?",
      };

    case "momentum-oscillators":
      if (v === 0) {
        return {
          maskIndicators: true,
          prompt: `Consider an asset where Wilder RSI(14) prints 74 while 20-bar OLS R² is 0.89 and slope is positive (${sym} currently reads RSI = ${formatNum(rsi14, 1)}). Why is shorting immediately solely because RSI > 70 a classic trap?`,
          harderExtension: " Explain using the SMMA gain/loss ratio inside Wilder RSI.",
          chartContext: `14-bar Wilder RSI context on ${sym}.`,
          highlightRange: { startIndex: Math.max(0, last - 13), endIndex: last, overlayFocus: "rsi" },
          correctOption: {
            label: "In a high-linearity uptrend, RSI reflects dominant recent gains over losses and can stay above 70 for weeks while price keeps climbing.",
          },
          distractors: [
            {
              label: "Wilder RSI cannot mathematically exceed 70 in trending markets.",
              misconceptionProbe: "Plug average gain = 4x average loss into 100 - 100/(1 + RS). What value do you get?",
            },
            {
              label: "RSI > 70 guarantees that trading volume is declining.",
              misconceptionProbe: "Does Wilder RSI take volume as an input anywhere in its formula?",
            },
          ],
          requiredKeywords: ["trend", "stay", "gain", "loss"],
          explanation: "RSI > 70 means average gains strongly exceed average losses over 14 bars, which is the signature of a strong trend rather than an automatic reversal.",
          devilsAdvocatePrompt: "Why did we override GS-Quant's upstream RSI to return 50 (flagged flat) instead of 100 when both gains and losses are zero?",
        };
      }
      const macdH = snapshot.indicators.macd.histogram[last];
      const macdStr = macdH !== null ? `${macdH >= 0 ? "+" : "-"}${formatPrice(Math.abs(macdH))}` : "N/A";
      return {
        maskIndicators: true,
        prompt: `On ${sym}, MACD(12,26,9) histogram is ${macdStr}. If price keeps making marginally higher closes while the positive MACD histogram shrinks toward zero, what is happening mathematically?`,
        harderExtension: " Contrast deceleration against confirmed trend reversal.",
        chartContext: `EMA(12) vs EMA(26) spread on ${sym}.`,
        highlightRange: { startIndex: Math.max(0, last - 25), endIndex: last, overlayFocus: "rsi" },
        correctOption: {
          label: "Upward acceleration (EMA12 minus EMA26 relative to its 9-bar signal EMA) is slowing, though price has not yet confirmed a reversal.",
        },
        distractors: [
          {
            label: "Price is already below EMA(26) and inside a confirmed bear market.",
            misconceptionProbe: "Can the spread between EMA(12) and EMA(26) narrow while EMA(12) is STILL above EMA(26)?",
          },
          {
            label: "A shrinking positive histogram guarantees the next bar closes lower.",
            misconceptionProbe: "Does easing off the accelerator mean a car is already driving backward?",
          },
        ],
        requiredKeywords: ["decelerat", "slow", "spread", "ema"],
        explanation: "A shrinking positive MACD histogram measures deceleration, not trend reversal. Structural invalidation levels remain necessary.",
        devilsAdvocatePrompt: "Why does strict warmup require at least 34 bars before emitting the first non-null MACD(12,26,9) histogram value?",
      };

    case "volatility-bands":
      if (v === 0) {
        return {
          maskIndicators: true,
          prompt: `Suppose Bollinger(20, 2) bandwidth drops into its 8th trailing percentile (${sym} is currently at the ${bbBwPct !== null ? bbBwPct.toFixed(0) : "N/A"}th percentile). What does extreme compression tell you about the DIRECTION of the next move?`,
          harderExtension: " Explain mathematically why standard deviation cannot sign a breakout.",
          chartContext: `Bollinger(20, 2) envelope on ${sym}.`,
          highlightRange: { startIndex: Math.max(0, last - 19), endIndex: last, overlayFocus: "bollinger" },
          correctOption: {
            label: "Nothing about direction: compression only signals unusually tight recent dispersion and elevated odds of volatility expansion either way.",
          },
          distractors: [
            {
              label: "A tight squeeze always resolves upward because sellers are exhausted.",
              misconceptionProbe: "Squaring deviations in standard deviation erases sign. Why would symmetric dispersion favor upside over downside?",
            },
            {
              label: "Low bandwidth means risk is permanently low, justifying much larger leverage.",
              misconceptionProbe: "If you scale up leverage right before a volatility regime shift, what happens when the first breakout bar moves against you?",
            },
          ],
          requiredKeywords: ["nothing", "either", "direction", "volatility"],
          explanation: "Standard deviation is symmetric and erases sign. Bollinger compression warns of potential volatility expansion without predicting direction.",
          devilsAdvocatePrompt: "Why is JPMorgan's ATM straddle approximation √(2/π)·σ·√T (~0.80·σ·√T) smaller than a 1-sigma move?",
        };
      }
      return {
        maskIndicators: true,
        prompt: `${sym} uses ${ann} periods/yr (${snapshot.instrument.assetClass}), giving annualized volatility σ = ${formatPct(volAnn, false)} and a 14-day expected absolute move of ±${formatPct(h14?.straddleExpectedMovePct ?? null, false)}. Why must we call this a Realized-Volatility Cone instead of an Implied Move?`,
        harderExtension: " Consider what option-implied volatility incorporates before scheduled catalysts.",
        chartContext: `14-day GBM quantile cone on ${sym} (spot $${formatPrice(b.close)}).`,
        highlightRange: { startIndex: Math.max(0, last - 14), endIndex: last, overlayFocus: "cone" },
        correctOption: {
          label: "Because σ was estimated backward from historical returns, not backed out forward from live option market prices.",
        },
        distractors: [
          {
            label: "Because realized volatility is always strictly larger than option-implied volatility.",
            misconceptionProbe: "Right before earnings or a central bank decision, is option-implied volatility usually higher or lower than quiet trailing volatility?",
          },
          {
            label: "Because GBM uses 252 trading days for crypto and 365 days for equities.",
            misconceptionProbe: "Which market trades 24/7 (365 days) versus Monday through Friday exchange sessions (~252 days)?",
          },
        ],
        requiredKeywords: ["historical", "option", "backward", "forward"],
        explanation: "Realized volatility measures past dispersion; implied volatility reflects forward market pricing of upcoming risk events.",
        devilsAdvocatePrompt: "Why do we default GBM drift μ = 0 instead of extrapolating the last 20 days' annualized return?",
      };

    case "volume-confirmation":
      if (v === 0) {
        return {
          maskIndicators: true,
          prompt: `On ${sym}, Qlib's 20-bar return-volume correlation CORD20 reads ${formatNum(cord20)}. If price pushes to a fresh 20-bar high while CORD20 turns strongly negative, what skepticism should that trigger?`,
          harderExtension: " Distinguish liquidity-backed breakouts from thin advances.",
          chartContext: `20-bar price-volume relationship on ${sym}.`,
          highlightRange: { startIndex: Math.max(0, last - 19), endIndex: last, overlayFocus: "volume" },
          correctOption: {
            label: "Up-bars are occurring on shrinking volume while down-bars attract heavier volume, weakening conviction behind the breakout.",
          },
          distractors: [
            {
              label: "Negative CORD20 means zero volume traded on the exchange.",
              misconceptionProbe: "Correlation tracks co-movement between return and log volume change, not whether volume equals zero.",
            },
            {
              label: "Volume confirmation never matters once price clears a 20-bar high.",
              misconceptionProbe: "Why do institutional trading desks separate broad-participation breakouts from thin liquidity sweeps?",
            },
          ],
          requiredKeywords: ["shrink", "convict", "participat", "volume"],
          explanation: "Negative CORD20 during an advance means gains occur on contracting volume while pullbacks draw heavier turnover, warranting tighter invalidation.",
          devilsAdvocatePrompt: "When could a valid uptrend still show flat or negative CORD20 (making low volume a false alarm)?",
        };
      }
      return {
        maskIndicators: true,
        prompt: `Qlib Alpha158 includes both CORR20 (${formatNum(corr20)} on ${sym}) and CORD20 (${formatNum(cord20)}). What is the key difference between correlating price LEVELS with log-volume (CORR) versus correlating RETURNS with log-volume CHANGES (CORD)?`,
        harderExtension: " Think about non-stationarity in trending price levels.",
        chartContext: `CORR20 vs CORD20 over 20 closed bars on ${sym}.`,
        highlightRange: { startIndex: Math.max(0, last - 19), endIndex: last, overlayFocus: "volume" },
        correctOption: {
          label: "CORD20 tests whether bar-to-bar price changes co-move with bar-to-bar volume surges, avoiding spurious correlation from drifting price levels.",
        },
        distractors: [
          {
            label: "CORR20 and CORD20 are algebraically identical on daily charts.",
            misconceptionProbe: "Does correlation of X and Y equal correlation of ΔX and ΔY? Check a smooth trend where volume spikes only on red days.",
          },
          {
            label: "CORD20 ignores negative returns and measures only upside volume.",
            misconceptionProbe: "Pearson correlation uses both positive and negative returns around the window mean.",
          },
        ],
        requiredKeywords: ["change", "return", "level", "spurious"],
        explanation: "Differenced changes (CORD) isolate whether directional impulses attract fresh volume surges rather than reflecting secular drift in levels.",
        devilsAdvocatePrompt: "Why does Qlib apply log(volume + 1) before correlating with price instead of raw share/coin volume?",
      };

    case "risk-drawdown":
      if (v === 0) {
        const pctDd = Math.abs(maxDd * 100);
        const pctRec = rec * 100;
        const useActual = pctDd >= 5;
        const sampleDd = useActual ? pctDd : 25;
        const sampleRec = useActual ? pctRec : 33.3;
        const leadIn = useActual
          ? `${sym}'s sample peak-to-trough drawdown is -${sampleDd.toFixed(1)}%.`
          : `Suppose an asset suffers a -25.0% peak-to-trough drawdown (${sym}'s own recent sample drawdown is a mild -${pctDd.toFixed(1)}%).`;
        return {
          maskIndicators: false,
          prompt: `${leadIn} Roughly what percentage GAIN from that trough is needed just to break even, and why is it larger than ${sampleDd.toFixed(1)}%?`,
          harderExtension: " Derive the exact formula 1/(1 + DD) - 1.",
          chartContext: `Underwater drawdown curve across ${n} closed bars on ${sym}.`,
          highlightRange: { startIndex: 0, endIndex: last, overlayFocus: "drawdown" },
          correctOption: {
            label: `About +${sampleRec.toFixed(1)}%: losses shrink the capital base (Recovery = 1/(1 + DD) - 1), making drawdowns convexly punishing.`,
          },
          distractors: [
            {
              label: `Exactly +${sampleDd.toFixed(1)}%: a loss and gain of the same percentage cancel out.`,
              misconceptionProbe: "Start with $100. Lose 50% -> you hold $50. Now gain 50% on $50 -> where do you end up?",
            },
            {
              label: `Less than +${sampleDd.toFixed(1)}% because of geometric compounding.`,
              misconceptionProbe: "Evaluate (1 + 0.5) * (1 - 0.5). Is the compounded result above or below 1.0?",
            },
          ],
          requiredKeywords: ["base", "larger", "compound", "recover"],
          explanation: `Compounding asymmetry means a -${sampleDd.toFixed(1)}% drawdown demands +${sampleRec.toFixed(1)}% just to recover the prior peak.`,
          devilsAdvocatePrompt: "If an asset returns +50% on bar 1 and -50% on bar 2, what do Qlib sum-mode and compounded product-mode report?",
        };
      }
      return {
        maskIndicators: false,
        prompt: `When measuring ${sym}'s beta against an equity benchmark like SPY (currently beta = ${formatNum(snapshot.risk.betaVsBenchmark)}), why must you join asset and benchmark prices on shared UTC dates BEFORE computing returns?`,
        harderExtension: " Consider crypto's Saturday/Sunday candles versus equity market holidays.",
        chartContext: `Benchmark alignment (${snapshot.instrument.symbol} vs ${snapshot.risk.benchmarkSymbol}).`,
        highlightRange: { startIndex: Math.max(0, last - 30), endIndex: last, overlayFocus: "drawdown" },
        correctOption: {
          label: "Joining first ensures each return pair spans the exact same calendar horizon instead of pairing a 1-day crypto move with a 3-day equity weekend move.",
        },
        distractors: [
          {
            label: "Forward-filling SPY's Friday close onto Saturday and Sunday improves beta accuracy.",
            misconceptionProbe: "If SPY is copied unchanged onto Saturday and Sunday, what are SPY's weekend returns (0%) and how does that distort covariance?",
          },
          {
            label: "Date alignment only changes Sharpe ratio, not beta or correlation.",
            misconceptionProbe: "Beta is Cov(r_asset, r_bench) / Var(r_bench). Does misaligning timestamps alter r_asset * r_bench?",
          },
        ],
        requiredKeywords: ["horizon", "weekend", "align", "covariance"],
        explanation: "Aligning shared timestamps before differencing prevents artificial zero-return weekends from biasing covariance and market beta downward.",
        devilsAdvocatePrompt: "Why must a live asset return null beta rather than silently falling back to a synthetic fixture benchmark?",
      };

    case "factor-backtesting":
      if (v === 0) {
        return {
          maskIndicators: false,
          prompt: `A backtest computes a breakout using today's close C_t, normalizes with full-sample mean/std (like upstream GS-Quant winsorize), and fills at today's open O_t. How many separate lookahead leaks exist in that pipeline?`,
          harderExtension: " Explain which leak prefix invariance catches and which requires ledger execution auditing.",
          chartContext: `Walk-forward causal verification rules on ${sym}.`,
          highlightRange: { startIndex: Math.max(0, last - 15), endIndex: last },
          correctOption: {
            label: "Two severe leaks: full-sample normalization leaks future statistics into past bars, and filling at O_t uses C_t before the bar has closed.",
          },
          distractors: [
            {
              label: "Zero leaks: daily OHLC bars automatically prevent lookahead bias.",
              misconceptionProbe: "At 9:30 AM open (O_t), do you already know the 4:00 PM close (C_t)?",
            },
            {
              label: "Only one leak: full-sample normalization is harmless because it just rescales numbers.",
              misconceptionProbe: "If a crash explodes volatility in December, rescaling February with full-sample std lets February 'know' future volatility.",
            },
          ],
          requiredKeywords: ["future", "open", "sample", "leak"],
          explanation: "Prefix invariance catches full-sample leakage; strict close[t] -> open[t+1] execution prevents trading on prices you could not yet observe.",
          devilsAdvocatePrompt: "Why can an in-progress live daily candle cause a chart signal to appear at noon and vanish by the close?",
        };
      }
      return {
        maskIndicators: false,
        prompt: `In single-asset research on ${sym}, we label our correlation diagnostic 'Time-Series IC (5-bar forward)' and report N_eff (non-overlapping 5-bar blocks) alongside it. Why can't you treat 100 overlapping 5-day forward returns as 100 independent samples?`,
        harderExtension: " Connect overlapping label autocorrelation to Qlib's cross-sectional IC.",
        chartContext: `Effective sample size and statistical skepticism on ${sym}.`,
        highlightRange: { startIndex: Math.max(0, last - 25), endIndex: last },
        correctOption: {
          label: "Adjacent 5-day forward returns share 4 of the same 5 days, creating strong serial correlation that inflates apparent statistical confidence.",
        },
        distractors: [
          {
            label: "Overlapping windows make Pearson correlation mathematically undefined.",
            misconceptionProbe: "The correlation formula still outputs a number; the danger is mistaking correlated observations for independent trials.",
          },
          {
            label: "Single-asset time-series IC is always more reliable than Qlib's 500-stock cross-sectional IC.",
            misconceptionProbe: "Compare 100 overlapping daily points on one coin versus 500 cross-sectional equities each day.",
          },
        ],
        requiredKeywords: ["overlap", "independ", "correlat", "sample"],
        explanation: "Overlapping k-bar forward returns share k-1 bars of noise, shrinking effective sample size roughly by 1/k. Always report N_eff before trusting an IC.",
        devilsAdvocatePrompt: "Why must walk-forward fold returns anchor to the previous fold's ending equity rather than resetting on the next bar's open?",
      };
  }
}

export function synthesizeQuestion(params: {
  snapshot: AnalysisSnapshot;
  skillId: SkillId;
  difficulty: 1 | 2 | 3 | 4 | 5;
  variantKey: number;
  isDiagnostic: boolean;
  isSpacedReview: boolean;
  isUnpromptedRecall: boolean;
}): TutorQuestion {
  const { snapshot, skillId, difficulty, variantKey, isDiagnostic, isSpacedReview, isUnpromptedRecall } = params;
  const spec = selectSpec(snapshot, skillId, variantKey);
  const qid = `q-${skillId}-${snapshot.id}-v${variantKey}-d${difficulty}`;
  const prompt = difficulty >= 4 ? `${spec.prompt}${spec.harderExtension}` : spec.prompt;
  const { options, correctOptionId } = buildShuffledOptions(
    `${qid}:${snapshot.id}:${variantKey}`,
    spec.correctOption,
    spec.distractors,
  );

  return {
    id: qid,
    snapshotId: snapshot.id,
    symbol: snapshot.instrument.symbol,
    skillId,
    variantKey,
    difficulty,
    isDiagnostic,
    isSpacedReview,
    isUnpromptedRecall,
    maskIndicators: spec.maskIndicators,
    prompt,
    chartContext: spec.chartContext,
    highlightRange: spec.highlightRange,
    options,
    correctOptionId,
    requiredKeywords: spec.requiredKeywords,
    explanation: spec.explanation,
    devilsAdvocatePrompt: spec.devilsAdvocatePrompt,
  };
}
