import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCouncilReport,
  computeCombinedConfidence,
  evaluateCouncilAgreement,
  parseModelVoteJson,
  synthesizeConsensusTradePlan,
  type CouncilModelSeat,
  type CouncilDebateRound,
  type CouncilModification,
} from "../src/quant/council.ts";
import { formatPrice } from "../src/quant/format.ts";

test("Seam 10: computeCombinedConfidence rewards tight 3-family agreement and penalizes dispersion, fixture data, and non-consensus", () => {
  // Worked example 1: Tight live 3-family consensus
  // mean = (78 + 80 + 76) / 3 = 78; spread = 4 <= 6 -> +2 tight-agreement bonus; total = 80
  const tight = computeCombinedConfidence({
    seats: [
      { seatId: "gemini", confidence: 78, status: "participated" },
      { seatId: "claude", confidence: 80, status: "participated" },
      { seatId: "codex", confidence: 76, status: "participated" },
    ],
    consensusReached: true,
    dataMode: "live",
    annualizedVol: 0.35,
  });
  assert.equal(tight.combinedConfidence, 80);
  assert.equal(tight.breakdown.meanModelConfidence, 78);
  assert.equal(tight.breakdown.minModelConfidence, 76);
  assert.equal(tight.breakdown.agreementAdjustment, 2);
  assert.equal(tight.breakdown.spreadPenalty, 0);
  assert.equal(tight.breakdown.provenancePenalty, 0);
  assert.equal(tight.breakdown.diversityPenalty, 0);

  // Worked example 2: Wide dispersion [90, 62, 76] -> mean 76, spread 28 -> penalty round((28-6)*0.25)=6 -> 70
  const dispersed = computeCombinedConfidence({
    seats: [
      { seatId: "gemini", confidence: 90, status: "participated" },
      { seatId: "claude", confidence: 62, status: "participated" },
      { seatId: "codex", confidence: 76, status: "participated" },
    ],
    consensusReached: true,
    dataMode: "live",
    annualizedVol: 0.35,
  });
  assert.ok(
    dispersed.combinedConfidence < tight.combinedConfidence,
    `wide dispersion (${dispersed.combinedConfidence}) should score lower than tight consensus (${tight.combinedConfidence})`,
  );
  assert.ok(dispersed.breakdown.spreadPenalty > 0);

  // Worked example 3: Non-consensus caps score <= min(minModelConfidence, 55)
  const split = computeCombinedConfidence({
    seats: [
      { seatId: "gemini", confidence: 84, status: "participated" },
      { seatId: "claude", confidence: 72, status: "participated" },
      { seatId: "codex", confidence: 79, status: "participated" },
    ],
    consensusReached: false,
    dataMode: "live",
    annualizedVol: 0.3,
  });
  assert.ok(split.combinedConfidence <= 55, `non-consensus must cap <= 55, got ${split.combinedConfidence}`);

  // Worked example 4: Fixture data + high volatility + ceiling <= 95
  const fixtureHighVol = computeCombinedConfidence({
    seats: [
      { seatId: "gemini", confidence: 99, status: "participated" },
      { seatId: "claude", confidence: 99, status: "participated" },
      { seatId: "codex", confidence: 99, status: "participated" },
    ],
    consensusReached: true,
    dataMode: "fixture",
    annualizedVol: 1.05,
  });
  assert.ok(fixtureHighVol.breakdown.provenancePenalty >= 15);
  assert.ok(fixtureHighVol.breakdown.volatilityDisciplinePenalty >= 4);
  assert.ok(fixtureHighVol.combinedConfidence <= 95);
});

test("Seam 10: parseModelVoteJson extracts fenced JSON cleanly and validates required structure", () => {
  const raw = [
    "Here is my quantitative review of the shortlist:",
    "```json",
    JSON.stringify({
      symbol: "nvda",
      direction: "long",
      confidence: 82.4,
      entryZone: "$136.50 - $139.00",
      invalidationLevel: "$129.80",
      targetZone: "$152.00 - $158.00",
      technicalAnalysis: "Clean R² 0.78 uptrend above SMA20 and SMA50 with healthy RSI 61.",
      otherAnalysis: "Positive Sharpe 1.65, moderate drawdown, semiconductor breadth supportive.",
      keyObjections: ["BTC-USD RSI is stretched near 74"],
      proposedModifications: ["Tighten invalidation to $129.80 below 20-bar floor"],
      signedOff: true,
    }),
    "```",
    "End of analysis.",
  ].join("\n");

  const parsed = parseModelVoteJson(raw);
  assert.equal(parsed.symbol, "NVDA");
  assert.equal(parsed.direction, "LONG");
  assert.equal(parsed.confidence, 82);
  assert.equal(parsed.signedOff, true);
  assert.equal(parsed.proposedModifications.length, 1);

  assert.throws(() => parseModelVoteJson("No JSON here at all"), /structured JSON/i);
});

test("Seam 10: evaluateCouncilAgreement detects unanimous 3/3 agreement vs split votes and builds complete CouncilReport", () => {
  const seatA: CouncilModelSeat = {
    seatId: "gemini",
    family: "Google Gemini",
    modelReported: "Gemini Neon (XHigh)",
    role: "Lead Quant Architect & Host",
    status: "participated",
    initialPick: { symbol: "BTC-USD", direction: "LONG", confidence: 76 },
    finalPick: { symbol: "NVDA", direction: "LONG", confidence: 81 },
    confidence: 81,
    technicalAnalysis: "Clean uptrend with R² 0.78 and healthy RSI 60.",
    otherAnalysis: "Superior Sharpe and calmer realized volatility than BTC-USD.",
    keyObjections: ["BTC-USD has wider 14d tail risk"],
    proposedModifications: ["Switch top pick from BTC-USD to NVDA and cap size to 0.75x"],
    signedOff: true,
  };
  const seatB: CouncilModelSeat = {
    seatId: "claude",
    family: "Anthropic Claude",
    modelReported: "claude-opus-5-6",
    role: "Risk & Structure Skeptic",
    status: "participated",
    initialPick: { symbol: "NVDA", direction: "LONG", confidence: 79 },
    finalPick: { symbol: "NVDA", direction: "LONG", confidence: 79 },
    confidence: 79,
    technicalAnalysis: "Price holding above SMA20 with orderly pullback volume.",
    otherAnalysis: "Lower max drawdown vs crypto peers; watch earnings calendar risk.",
    keyObjections: ["Require hard close-below invalidation at $129.80"],
    proposedModifications: ["Tighten invalidation to $129.80"],
    signedOff: true,
  };
  const seatC: CouncilModelSeat = {
    seatId: "codex",
    family: "OpenAI Codex",
    modelReported: "gpt-6.3-astra",
    role: "Momentum & Execution Strategist",
    status: "participated",
    initialPick: { symbol: "NVDA", direction: "LONG", confidence: 82 },
    finalPick: { symbol: "NVDA", direction: "LONG", confidence: 80 },
    confidence: 80,
    technicalAnalysis: "MACD positive expansion + Bollinger upper-half walk.",
    otherAnalysis: "Strong relative strength vs SPY benchmark.",
    keyObjections: ["Avoid chasing gaps above $140"],
    proposedModifications: ["Define staggered entry zone $136.50-$139.00"],
    signedOff: true,
  };

  const agreement = evaluateCouncilAgreement([seatA, seatB, seatC]);
  assert.equal(agreement.reached, true);
  assert.equal(agreement.agreedSymbol, "NVDA");
  assert.equal(agreement.agreedDirection, "LONG");
  assert.equal(agreement.agreeingSeats.length, 3);

  const mods: CouncilModification[] = [
    {
      id: "mod-1",
      round: 2,
      proposedBy: "claude",
      category: "invalidation",
      description: "Tighten invalidation below 20-bar floor at $129.80.",
      status: "adopted",
      rationale: "Improves risk/reward above 2.0x while respecting structure.",
    },
    {
      id: "mod-2",
      round: 2,
      proposedBy: "codex",
      category: "entry-level",
      description: "Use staggered limit entry zone $136.50-$139.00 instead of market chase.",
      status: "adopted",
      rationale: "Prevents chasing intraday volatility.",
    },
  ];

  const rounds: CouncilDebateRound[] = [
    {
      roundNumber: 1,
      title: "Blind Independent Analysis",
      summary: "Claude and Codex independently chose NVDA LONG; Gemini initially favored BTC-USD LONG.",
      positions: [
        { seatId: "gemini", symbol: "BTC-USD", direction: "LONG", confidence: 76, note: "Strong trend slope" },
        { seatId: "claude", symbol: "NVDA", direction: "LONG", confidence: 79, note: "Cleaner risk/reward" },
        { seatId: "codex", symbol: "NVDA", direction: "LONG", confidence: 82, note: "Momentum confirmation" },
      ],
      modifications: [],
    },
    {
      roundNumber: 2,
      title: "Cross-Examination, Modifications & Consensus",
      summary: "Gemini conceded BTC-USD volatility risk and joined NVDA LONG after adopting tighter stop and entry zone.",
      positions: [
        { seatId: "gemini", symbol: "NVDA", direction: "LONG", confidence: 81, note: "Switched to NVDA" },
        { seatId: "claude", symbol: "NVDA", direction: "LONG", confidence: 79, note: "Signed off" },
        { seatId: "codex", symbol: "NVDA", direction: "LONG", confidence: 80, note: "Signed off" },
      ],
      modifications: mods,
    },
  ];

  const report = buildCouncilReport({
    runId: "council-test-001",
    generatedAt: "2026-12-29T12:00:00.000Z",
    interval: "1d",
    universeCount: 24,
    shortlistSymbols: ["NVDA", "BTC-USD", "SOL-USD", "META"],
    dataMode: "live",
    annualizedVol: 0.36,
    seats: [seatA, seatB, seatC],
    rounds,
    recommendedPair: {
      symbol: "NVDA",
      name: "NVIDIA Corp.",
      assetClass: "equity",
      direction: "LONG",
      currentPrice: 138.2,
      entryZone: "$136.50 - $139.00",
      invalidationLevel: "$129.80",
      targetZone: "$152.00 - $158.00",
      expected14dMovePct: 0.085,
      riskRewardEstimate: "2.1 : 1",
      positionSizeGuidance: "Standard risk budget (0.75x-1.0x) capped at <=1% account risk to invalidation.",
      timeHorizon: "5-14 trading days",
    },
    technicalAnalysisSummary: "Orderly uptrend across SMA20/SMA50 with R² 0.78 and healthy RSI 60.",
    otherAnalysisSummary: "Strong Sharpe vs peers, manageable drawdown, positive relative strength vs SPY.",
    strongestDissent: "Watch upcoming earnings volatility and semiconductor macro beta.",
  });

  assert.equal(report.consensus.reached, true);
  assert.equal(report.consensus.combinedConfidence, 82); // mean 80 + 2 tight spread bonus
  assert.equal(report.consensus.modificationsApplied.length, 2);
  assert.equal(report.seats.length, 3);
  assert.equal(report.delivery.email.target, "");
});

test("Seam 10: synthesizeConsensusTradePlan computes consensus entry overlap, exact midpoint R:R, and agreed 0.50% sizing cap", () => {
  const plan = synthesizeConsensusTradePlan({
    votes: [
      {
        symbol: "META",
        direction: "LONG",
        confidence: 72,
        entryZone: "$694.90 - $706.00",
        invalidationLevel: "$670.03 (closed bar)",
        targetZone: "$744.64 - $782.79",
        technicalAnalysis: "Uptrend",
        otherAnalysis: "Vol 37.6%",
        keyObjections: [],
        proposedModifications: ["Adopt 0.50% maximum portfolio equity risk cap and notional <= 9.5%."],
        signedOff: true,
      },
      {
        symbol: "META",
        direction: "LONG",
        confidence: 66,
        entryZone: "$694.90 - $700.39",
        invalidationLevel: "$670.03 (closed bar)",
        targetZone: "$744.64 - $782.79",
        technicalAnalysis: "Uptrend",
        otherAnalysis: "Vol 37.6%",
        keyObjections: [],
        proposedModifications: ["Cap risk at 0.50% equity risk."],
        signedOff: true,
      },
      {
        symbol: "META",
        direction: "LONG",
        confidence: 68,
        entryZone: "$694.90 - $700.39",
        invalidationLevel: "$670.03 (closed bar)",
        targetZone: "$744.64 - $782.79",
        technicalAnalysis: "Uptrend",
        otherAnalysis: "Vol 37.6%",
        keyObjections: [],
        proposedModifications: ["Cap exposure at <= 10% notional."],
        signedOff: true,
      },
    ],
    direction: "LONG",
    fallbackCurrentPrice: 722.07,
    fallbackInvalidation: 670.03,
    fallbackTarget: 778.45,
    annualizedVol: 0.376,
    formatPriceFn: formatPrice,
  });

  // Consensus overlap of [$694.90-$706.00] and [$694.90-$700.39] is $694.90 - $700.39
  assert.equal(plan.entryZone, "$694.90 - $700.39");
  assert.equal(plan.invalidationLevel, "$670.03 (closed bar)");
  // Entry midpoint = 697.645, stop = 670.03 (risk 27.615), target mid = 763.715 (reward 66.07) -> R:R = 2.39 : 1
  assert.ok(plan.riskRewardEstimate.startsWith("2.39 : 1"), `unexpected R:R: ${plan.riskRewardEstimate}`);
  assert.ok(plan.positionSizeGuidance.includes("0.50%"), `sizing must reflect agreed 0.50% cap: ${plan.positionSizeGuidance}`);
  assert.equal(plan.takeProfit1, "$744.64");
  assert.equal(plan.takeProfit2, "$782.79");

  // SHORT direction must order TP1 as the CLOSER (higher) price and TP2 as the DEEPER (lower) price
  const shortPlan = synthesizeConsensusTradePlan({
    votes: [
      {
        symbol: "SUI-USD",
        direction: "SHORT",
        confidence: 73,
        entryZone: "$0.5385 - $0.5396",
        invalidationLevel: "$0.5436 (closed bar)",
        targetZone: "$0.5270 - $0.5316",
        technicalAnalysis: "Downtrend",
        otherAnalysis: "Intraday short",
        keyObjections: [],
        proposedModifications: ["Cap risk at 0.50% equity risk."],
        signedOff: true,
      },
    ],
    direction: "SHORT",
    fallbackCurrentPrice: 0.5356,
    fallbackInvalidation: 0.5436,
    fallbackTarget: 0.527,
    annualizedVol: 0.8,
    formatPriceFn: formatPrice,
  });
  assert.equal(shortPlan.takeProfit1, "$0.5316", "SHORT TP1 must be the closer higher price");
  assert.equal(shortPlan.takeProfit2, "$0.5270", "SHORT TP2 must be the deeper lower price");
});
