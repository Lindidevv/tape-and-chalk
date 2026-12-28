import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { ILLUSTRATIVE_ALTMAN_SANDBOX } from "../src/data/fixtures";
import { loadMarketBars } from "../src/data/providers";
import { runBacktest } from "../src/quant/backtest";
import { analyzeMarket } from "../src/quant/engine";
import { formatNum, formatPct, formatPrice } from "../src/quant/format";
import { createInitialTutorState, renderAsciiSkillMap, transitionTutor } from "../src/tutor/engine";

async function main() {
  const args = process.argv.slice(2);
  const symbol = args.find((a) => !a.startsWith("-")) ?? "BTC-USD";
  const teachMode = args.includes("--teach");
  const fixtureMode = args.includes("--fixture");
  const jsonMode = args.includes("--json");

  const market = await loadMarketBars({ symbol, interval: "1d", forceFixture: fixtureMode });
  const bench =
    market.instrument.benchmarkSymbol !== market.instrument.symbol
      ? await loadMarketBars({
          symbol: market.instrument.benchmarkSymbol,
          interval: market.interval,
          forceFixture: fixtureMode,
        })
      : market;

  const snap = analyzeMarket({
    instrument: market.instrument,
    interval: market.interval,
    bars: market.bars,
    benchmarkBars: bench.bars,
    benchmarkSource: bench.source,
    source: market.source,
    altmanInputs: ILLUSTRATIVE_ALTMAN_SANDBOX[market.instrument.symbol] ?? null,
    warnings: market.warnings,
  });

  const bt = runBacktest(snap.bars, {
    strategyId: "linearity-breakout",
    feeBps: 10,
    slippageBps: 5,
    annualizationFactor: snap.conventions.annualizationFactor,
  });

  if (jsonMode) {
    console.log(JSON.stringify({ snapshot: snap, backtest: bt }, null, 2));
    return;
  }

  const last = snap.bars.length - 1;
  const bar = snap.bars[last];
  const h14 = snap.volatilityCone.horizons.find((h) => h.days === 14) ?? snap.volatilityCone.horizons[0];

  console.log("\n========================================================================");
  console.log(`  TAPE & CHALK · Quantitative Technical Analysis & Socratic Bot`);
  console.log("========================================================================");
  console.log(
    `  Asset:      ${snap.instrument.name} (${snap.instrument.symbol}) [${snap.instrument.assetClass.toUpperCase()}]`,
  );
  console.log(
    `  Provenance: ${snap.source.mode.toUpperCase()} · ${snap.source.provider} (${snap.bars.length} closed bars)`,
  );
  console.log(
    `  Last Close: $${formatPrice(bar.close)}  |  Regime: ${snap.regime.label} (${snap.regime.direction.toUpperCase()})`,
  );
  console.log(
    `  Conventions: Annualization=${snap.conventions.annualizationFactor} · Std ddof=${snap.conventions.stdDdof} · Risk-Free=${formatPct(snap.conventions.riskFreeRateAnnual, false)}`,
  );
  console.log("------------------------------------------------------------------------");
  console.log("  STRUCTURED MARKET READING (Claim -> Evidence)");
  console.log("------------------------------------------------------------------------");
  for (const c of snap.claims) {
    console.log(`  [${c.category.toUpperCase()}] ${c.title} (${c.metricValue})`);
    console.log(`    ${c.text}`);
    console.log(`    Formula: ${c.formula}\n`);
  }

  console.log("------------------------------------------------------------------------");
  console.log("  QLIB ALPHA158 & GS-QUANT TELEMETRY");
  console.log("------------------------------------------------------------------------");
  console.log(
    `  OLS(20): Slope=${formatPct(snap.factors.ols20.beta[last])}/bar  R²=${formatNum(snap.factors.ols20.rsqr[last])}  Residual=${formatPct(snap.factors.ols20.resi[last])}`,
  );
  const macdH = snap.indicators.macd.histogram[last];
  console.log(
    `  Momentum: Wilder RSI(14)=${formatNum(snap.indicators.rsi14.values[last], 1)}  MACD Hist=${macdH !== null ? `${macdH >= 0 ? "+" : "-"}${formatPrice(Math.abs(macdH))}` : "N/A"}  RSV(20)=${formatPct(snap.factors.rsv20[last], false)}`,
  );
  console.log(
    `  Vol/Flow: Realized Vol(20)=${formatPct(snap.indicators.realizedVol20[last], false)}  EWMA Vol=${formatPct(snap.indicators.ewmaVol[last], false)}  CORD20=${formatNum(snap.factors.cord20[last])}`,
  );
  console.log(
    `  Risk:     Max DD=${formatPct(snap.risk.maxDrawdown)} (Recovery=${formatPct(snap.risk.requiredRecovery)})  Sharpe=${formatNum(snap.risk.sharpeRatio)}  Beta(${snap.risk.benchmarkSymbol})=${formatNum(snap.risk.betaVsBenchmark)}`,
  );
  console.log(
    `  JPM Cone: 14D Expected Move=±${formatPct(h14.straddleExpectedMovePct, false)} | GBM P05=$${formatPrice(h14.quantiles.p05)}  P50=$${formatPrice(h14.quantiles.p50)}  P95=$${formatPrice(h14.quantiles.p95)}`,
  );
  if (snap.creditHealth.status === "available") {
    console.log(
      `  Altman Z'': ${snap.creditHealth.score.toFixed(2)} (${snap.creditHealth.zone.toUpperCase()}, ~${snap.creditHealth.indicativeRating}, ${snap.creditHealth.sourceLabel}, filed ${snap.creditHealth.filedDate})`,
    );
  } else {
    console.log(`  Altman Z'': ${snap.creditHealth.status.toUpperCase()} - ${snap.creditHealth.reason}`);
  }
  console.log("------------------------------------------------------------------------");
  console.log(
    `  WALK-FORWARD (${bt.strategyName}): Strategy=${formatPct(bt.totalReturnCompound)} vs B&H=${formatPct(bt.buyAndHoldReturn)} | Trades=${bt.tradeCount} | TS-IC=${formatNum(bt.timeSeriesIc, 3)} (N_eff=${bt.effectiveSampleSize})`,
  );
  console.log("========================================================================\n");

  if (!teachMode) {
    console.log("  Tip: Run with `--teach` to launch the Jane Street Socratic Tutor on this live chart.\n");
    return;
  }

  const rl = readline.createInterface({ input, output });
  let tutor = createInitialTutorState(4);
  tutor = transitionTutor(tutor, { type: "START_DIAGNOSTIC" }, snap);
  console.log(tutor.messages[tutor.messages.length - 2].text);

  while (tutor.activeQuestion) {
    const q = tutor.activeQuestion;

    // TUTOR-02 fix: branch properly on awaitingDevilsAdvocate!
    if (tutor.awaitingDevilsAdvocate) {
      console.log(`\n[DEVIL'S ADVOCATE] ${q.devilsAdvocatePrompt}`);
      const defense = (await rl.question("\nDefend your reasoning (or type 'quit'): ")).trim();
      if (defense.toLowerCase() === "quit" || defense.toLowerCase() === "exit") break;
      const prevLen = tutor.messages.length;
      tutor = transitionTutor(tutor, { type: "SUBMIT_DEFENSE", defense }, snap);
      for (const m of tutor.messages.slice(prevLen)) {
        if (m.role === "tutor") console.log("\n" + m.text);
      }
      continue;
    }

    console.log(`\n${q.prompt}`);
    console.log(`Context: ${q.chartContext}`);
    for (const opt of q.options) {
      console.log(`  [${opt.id}] ${opt.label}`);
    }
    const raw = (
      await rl.question("\nYour choice (a/b/c/d), command (show progress, harder, easier, just tell me, save state, resume from: <block>), or quit: ")
    ).trim();
    if (raw.toLowerCase() === "quit" || raw.toLowerCase() === "exit") break;

    if (/^resume\s+from:/i.test(raw)) {
      try {
        tutor = transitionTutor(tutor, { type: "RESUME_STATE", serialized: raw }, snap);
        console.log("\n" + tutor.messages[tutor.messages.length - 1].text);
      } catch {
        console.log("\nCould not parse saved state block. Check the TAPE_CHALK_STATE:: string and try again.");
      }
      continue;
    }

    if (["show progress", "harder", "easier", "just tell me", "save state"].includes(raw.toLowerCase())) {
      tutor = transitionTutor(tutor, { type: "COMMAND", command: raw.toLowerCase() as "show progress" }, snap);
      console.log("\n" + tutor.messages[tutor.messages.length - 1].text);
      continue;
    }

    const validIds = q.options.map((o) => o.id);
    if (!validIds.includes(raw.toLowerCase())) {
      console.log(`\nPlease enter one of [${validIds.join("/")}] or a tutor command.`);
      continue;
    }

    const prevLen = tutor.messages.length;
    tutor = transitionTutor(tutor, { type: "SUBMIT_ANSWER", optionId: raw.toLowerCase() }, snap);
    for (const m of tutor.messages.slice(prevLen)) {
      if (m.role === "tutor") console.log("\n" + m.text);
    }
  }

  console.log("\n" + renderAsciiSkillMap(tutor) + "\n");
  rl.close();
}

main().catch((err) => {
  console.error("Bot error:", err);
  process.exit(1);
});
