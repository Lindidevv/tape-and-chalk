import type { TradeDirection } from "./scanner";
import type { AssetClass, DataMode, Interval } from "./types";

export type CouncilSeatId = "gemini" | "claude" | "codex";
export type SeatStatus = "participated" | "fallback" | "unavailable";
export type ModificationCategory =
  | "pair-selection"
  | "entry-level"
  | "invalidation"
  | "position-sizing"
  | "timeframe"
  | "risk-cap"
  | "conviction-haircut";

export interface ModelPick {
  symbol: string;
  direction: TradeDirection;
  confidence: number; // 0..100
}

export interface ParsedModelVote {
  symbol: string;
  direction: TradeDirection;
  confidence: number;
  setupStyle?: string;
  executionTrigger?: string;
  entryZone: string;
  invalidationLevel: string;
  targetZone: string;
  takeProfit1?: string;
  takeProfit2?: string;
  timeStopRule?: string;
  beginnerTakeaway?: string;
  technicalAnalysis: string;
  otherAnalysis: string;
  keyObjections: string[];
  proposedModifications: string[];
  signedOff: boolean;
}

export interface CouncilModelSeat {
  seatId: CouncilSeatId;
  family: string;
  modelReported: string;
  role: string;
  status: SeatStatus;
  initialPick: ModelPick;
  finalPick: ModelPick;
  confidence: number; // 0..100 individual overall model confidence
  technicalAnalysis: string;
  otherAnalysis: string;
  keyObjections: string[];
  proposedModifications: string[];
  signedOff: boolean;
}

export interface CouncilModification {
  id: string;
  round: number;
  proposedBy: CouncilSeatId;
  category: ModificationCategory;
  description: string;
  status: "adopted" | "compromised" | "rejected";
  rationale: string;
}

export interface RoundSeatPosition {
  seatId: CouncilSeatId;
  symbol: string;
  direction: TradeDirection;
  confidence: number;
  note: string;
}

export interface CouncilDebateRound {
  roundNumber: number;
  title: string;
  summary: string;
  positions: RoundSeatPosition[];
  modifications: CouncilModification[];
}

export interface TechnicalMetricsSnapshot {
  ema9: number | null;
  ema21: number | null;
  sma20: number | null;
  sma50: number | null;
  vwap: number | null;
  priceVsVwapPct: number | null;
  rsi14: number | null;
  macdHistogram: number | null;
  atr14: number | null;
  atrPct: number | null;
  rvol: number | null;
  rsqr20: number | null;
  beta20: number | null;
  bollingerPctB: number | null;
  bandwidthPercentile: number | null;
  sessionHigh: number;
  sessionLow: number;
  recentFloor: number;
  recentCeiling: number;
  annualizedVol: number;
  sharpeRatio: number | null;
  maxDrawdown: number;
  regimeLabel: string;
  opportunityScore: number;
  grade: string;
}

export interface RecommendedPairPlan {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  direction: TradeDirection;
  setupStyle?: string;
  executionTrigger?: string;
  currentPrice: number;
  entryZone: string;
  invalidationLevel: string;
  targetZone: string;
  takeProfit1?: string;
  takeProfit2?: string;
  expected14dMovePct: number;
  intradayExpectedMovePct?: number;
  riskRewardEstimate: string;
  positionSizeGuidance: string;
  timeHorizon: string;
  timeStopRule?: string;
  beginnerTakeaway?: string;
  technicalMetrics?: TechnicalMetricsSnapshot;
}

export interface ConfidenceBreakdown {
  meanModelConfidence: number;
  minModelConfidence: number;
  maxModelConfidence: number;
  spread: number;
  spreadPenalty: number;
  agreementAdjustment: number;
  provenancePenalty: number;
  diversityPenalty: number;
  volatilityDisciplinePenalty: number;
  formulaExplanation: string;
}

export interface DeliveryChannelStatus {
  status: "sent" | "unconfigured" | "failed" | "skipped";
  deliveredAt?: string;
  channel?: string;
  target?: string;
  messageId?: string;
  previewPath?: string;
  pdfUploaded?: boolean;
  pdfFileId?: string;
  pdfPath?: string;
  chartFileId?: string;
  chartPath?: string;
  error?: string;
}

export interface CouncilReport {
  paperReview?: { plan?: import("./discipline").Plan; blocked: string | null; barTime?: string };
  runId: string;
  generatedAt: string;
  nextScheduledRunAt: string;
  interval: Interval;
  universeCount: number;
  shortlistSymbols: string[];
  dataMode: DataMode;
  seats: CouncilModelSeat[];
  rounds: CouncilDebateRound[];
  consensus: {
    reached: boolean;
    roundsUsed: number;
    agreeingCount: number;
    participatingCount: number;
    recommendedPair: RecommendedPairPlan;
    combinedConfidence: number; // 0..95 calibrated 3-model combined score
    confidenceBreakdown: ConfidenceBreakdown;
    technicalAnalysisSummary: string;
    otherAnalysisSummary: string;
    modificationsApplied: CouncilModification[];
    strongestDissent: string;
    disclaimer: string;
  };
  delivery: {
    slack: DeliveryChannelStatus;
    email: DeliveryChannelStatus & { target: string };
  };
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function normalizeDirection(raw: unknown): TradeDirection {
  const s = String(raw ?? "").trim().toUpperCase();
  if (s === "LONG" || s === "BUY" || s === "BULLISH") return "LONG";
  if (s === "SHORT" || s === "SELL" || s === "BEARISH") return "SHORT";
  return "WAIT";
}

function normalizeStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x) => String(x ?? "").trim())
    .filter((x) => x.length > 0)
    .slice(0, 8);
}

/**
 * Seam 10: Extracts and validates a structured model vote JSON block from raw CLI output.
 */
export function parseModelVoteJson(rawOutput: string): ParsedModelVote {
  const text = rawOutput.trim();
  const fencedMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  let jsonCandidate = fencedMatch?.[1]?.trim() ?? "";

  if (!jsonCandidate) {
    const firstBrace = text.indexOf("{");
    const lastBrace = text.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      jsonCandidate = text.slice(firstBrace, lastBrace + 1);
    }
  }

  if (!jsonCandidate) {
    throw new Error("Model output did not contain a structured JSON vote block.");
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(jsonCandidate) as Record<string, unknown>;
  } catch (err) {
    throw new Error(
      `Invalid structured JSON vote block: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const symbol = String(parsed.symbol ?? "").trim().toUpperCase();
  const confidenceRaw = Number(parsed.confidence);
  const technicalAnalysis = String(parsed.technicalAnalysis ?? "").trim();
  const otherAnalysis = String(parsed.otherAnalysis ?? "").trim();

  if (!symbol || !Number.isFinite(confidenceRaw) || !technicalAnalysis) {
    throw new Error("Structured JSON vote is missing required fields (symbol, confidence, technicalAnalysis).");
  }

  const optString = (raw: unknown): string | undefined => {
    const s = String(raw ?? "").trim();
    return s.length > 0 ? s : undefined;
  };

  return {
    symbol,
    direction: normalizeDirection(parsed.direction),
    confidence: Math.round(clamp(confidenceRaw, 0, 100)),
    setupStyle: optString(parsed.setupStyle),
    executionTrigger: optString(parsed.executionTrigger),
    entryZone: String(parsed.entryZone ?? "Near last closed bar").trim(),
    invalidationLevel: String(parsed.invalidationLevel ?? "Below 20-bar structure").trim(),
    targetZone: String(parsed.targetZone ?? "Intraday expected volatility range").trim(),
    takeProfit1: optString(parsed.takeProfit1),
    takeProfit2: optString(parsed.takeProfit2),
    timeStopRule: optString(parsed.timeStopRule),
    beginnerTakeaway: optString(parsed.beginnerTakeaway),
    technicalAnalysis,
    otherAnalysis: otherAnalysis || "Risk/volatility profile consistent with closed-bar quant dossier.",
    keyObjections: normalizeStringArray(parsed.keyObjections),
    proposedModifications: normalizeStringArray(parsed.proposedModifications),
    signedOff: parsed.signedOff === true,
  };
}

/**
 * Seam 10: Pure calibrated combined-confidence aggregator for the 3-Model Council.
 * Transparently combines individual model confidence scores with dispersion,
 * consensus convergence, provider diversity, data provenance, and volatility discipline.
 */
export function computeCombinedConfidence(params: {
  seats: Array<{ seatId: CouncilSeatId; confidence: number; status: SeatStatus }>;
  consensusReached: boolean;
  dataMode: DataMode;
  annualizedVol: number;
}): { combinedConfidence: number; breakdown: ConfidenceBreakdown } {
  const active = params.seats.filter((s) => s.status !== "unavailable");
  if (active.length === 0) {
    return {
      combinedConfidence: 0,
      breakdown: {
        meanModelConfidence: 0,
        minModelConfidence: 0,
        maxModelConfidence: 0,
        spread: 0,
        spreadPenalty: 0,
        agreementAdjustment: 0,
        provenancePenalty: 0,
        diversityPenalty: 30,
        volatilityDisciplinePenalty: 0,
        formulaExplanation: "No active AI council seats completed this round.",
      },
    };
  }

  const scores = active.map((s) => clamp(s.confidence, 0, 100));
  const sum = scores.reduce((acc, v) => acc + v, 0);
  const meanModelConfidence = Math.round(sum / scores.length);
  const minModelConfidence = Math.min(...scores);
  const maxModelConfidence = Math.max(...scores);
  const spread = maxModelConfidence - minModelConfidence;

  // Tight dispersion (<= 6 pts) on consensus earns +2 calibration; wider spread penalizes 0.25x excess
  const spreadPenalty = spread > 6 ? Math.round((spread - 6) * 0.25) : 0;
  const agreementAdjustment = params.consensusReached ? (spread <= 6 ? 2 : 0) : -12;

  const provenancePenalty =
    params.dataMode === "fixture" ? 15 : params.dataMode === "cached" ? 3 : 0;

  const participatedFull = params.seats.filter((s) => s.status === "participated").length;
  const fallbackCount = params.seats.filter((s) => s.status === "fallback").length;
  const unavailableCount = params.seats.filter((s) => s.status === "unavailable").length;
  const diversityPenalty = fallbackCount * 8 + unavailableCount * 15;

  const volatilityDisciplinePenalty =
    Number.isFinite(params.annualizedVol) && params.annualizedVol > 0.85 ? 4 : 0;

  let rawCombined =
    meanModelConfidence +
    agreementAdjustment -
    spreadPenalty -
    provenancePenalty -
    diversityPenalty -
    volatilityDisciplinePenalty;

  if (!params.consensusReached) {
    rawCombined = Math.min(rawCombined, minModelConfidence, 55);
  }

  const combinedConfidence = Math.round(clamp(rawCombined, 0, 95));

  const parts: string[] = [`mean(${scores.join(", ")}) = ${meanModelConfidence}`];
  if (agreementAdjustment !== 0) {
    parts.push(`${agreementAdjustment > 0 ? "+" : ""}${agreementAdjustment} agreement`);
  }
  if (spreadPenalty > 0) parts.push(`-${spreadPenalty} dispersion (spread ${spread})`);
  if (provenancePenalty > 0) parts.push(`-${provenancePenalty} ${params.dataMode} data`);
  if (diversityPenalty > 0) {
    parts.push(`-${diversityPenalty} diversity (${participatedFull}/3 native families)`);
  }
  if (volatilityDisciplinePenalty > 0) {
    parts.push(`-${volatilityDisciplinePenalty} extreme-vol cap`);
  }
  if (!params.consensusReached) {
    parts.push(`capped <= 55 (no unanimous agreement)`);
  }
  parts.push(`=> ${combinedConfidence}% (ceiling 95%)`);

  return {
    combinedConfidence,
    breakdown: {
      meanModelConfidence,
      minModelConfidence,
      maxModelConfidence,
      spread,
      spreadPenalty,
      agreementAdjustment,
      provenancePenalty,
      diversityPenalty,
      volatilityDisciplinePenalty,
      formulaExplanation: parts.join(" · "),
    },
  };
}

/**
 * Seam 10: Evaluates whether participating council seats reached unanimous agreement.
 */
export function evaluateCouncilAgreement(seats: CouncilModelSeat[]): {
  reached: boolean;
  agreedSymbol: string;
  agreedDirection: TradeDirection;
  agreeingSeats: CouncilSeatId[];
  dissentingSeats: CouncilSeatId[];
} {
  const active = seats.filter((s) => s.status !== "unavailable");
  if (active.length === 0) {
    return {
      reached: false,
      agreedSymbol: "NONE",
      agreedDirection: "WAIT",
      agreeingSeats: [],
      dissentingSeats: [],
    };
  }

  const tally = new Map<string, { symbol: string; direction: TradeDirection; seats: CouncilSeatId[]; confSum: number }>();
  for (const seat of active) {
    const key = `${seat.finalPick.symbol}|${seat.finalPick.direction}`;
    const existing = tally.get(key);
    if (existing) {
      existing.seats.push(seat.seatId);
      existing.confSum += seat.confidence;
    } else {
      tally.set(key, {
        symbol: seat.finalPick.symbol,
        direction: seat.finalPick.direction,
        seats: [seat.seatId],
        confSum: seat.confidence,
      });
    }
  }

  const ranked = Array.from(tally.values()).sort((a, b) => {
    if (b.seats.length !== a.seats.length) return b.seats.length - a.seats.length;
    return b.confSum - a.confSum;
  });

  const winner = ranked[0]!;
  const allSignedOff = active.every((s) => s.signedOff);
  const reached = winner.seats.length === active.length && active.length === 3 && new Set(active.map(s => s.seatId)).size === 3 && active.every(s => s.status === "participated") && allSignedOff;
  const agreeingSet = new Set(winner.seats);
  const dissentingSeats = active.filter((s) => !agreeingSet.has(s.seatId)).map((s) => s.seatId);

  return {
    reached,
    agreedSymbol: winner.symbol,
    agreedDirection: winner.direction,
    agreeingSeats: winner.seats,
    dissentingSeats,
  };
}

/**
 * Extracts numeric dollar values (e.g. "$694.90 - $700.39" -> [694.9, 700.39]) from model level strings.
 */
export function extractNumericLevels(text: string): number[] {
  // Currency amounts take precedence over timeframes, indicator lengths and R multiples.
  const amounts = text.match(/\$\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/g);
  const matches = amounts ?? text.match(/(?<![\w.])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?![\w.%])/g);
  if (!matches) return [];
  return matches
    .map((m) => Number(m.replace(/[$,\s]/g, "")))
    .filter((v) => Number.isFinite(v) && v > 0);
}

/**
 * Seam 10: Synthesizes consensus entry zone, invalidation, target zone, exact midpoint R:R,
 * and risk-sizing guidance across all agreeing models so the final trade plan never contradicts
 * the models' own debate modifications.
 */
export function synthesizeConsensusTradePlan(params: {
  votes: ParsedModelVote[];
  direction: TradeDirection;
  fallbackCurrentPrice: number;
  fallbackInvalidation: number;
  fallbackTarget: number;
  annualizedVol: number;
  formatPriceFn: (v: number) => string;
}): {
  entryZone: string;
  invalidationLevel: string;
  targetZone: string;
  takeProfit1: string;
  takeProfit2: string;
  riskRewardEstimate: string;
  positionSizeGuidance: string;
} {
  const { votes, direction, fallbackCurrentPrice, fallbackInvalidation, fallbackTarget, formatPriceFn } =
    params;

  // 1. Entry zone: take consensus overlap across models (highest floor, lowest ceiling if valid, else median bounds)
  const entryLows: number[] = [];
  const entryHighs: number[] = [];
  for (const v of votes) {
    const nums = extractNumericLevels(v.entryZone).sort((a, b) => a - b);
    if (nums.length >= 2) {
      entryLows.push(nums[0]!);
      entryHighs.push(nums[nums.length - 1]!);
    } else if (nums.length === 1) {
      entryLows.push(nums[0]!);
      entryHighs.push(nums[0]!);
    }
  }

  let entryLow = fallbackCurrentPrice;
  let entryHigh = fallbackCurrentPrice;
  let entryZone = votes[0]?.entryZone ?? `$${formatPriceFn(fallbackCurrentPrice)}`;
  if (entryLows.length > 0 && entryHighs.length > 0) {
    const overlapLow = Math.max(...entryLows);
    const overlapHigh = Math.min(...entryHighs);
    if (overlapLow <= overlapHigh) {
      entryLow = overlapLow;
      entryHigh = overlapHigh;
    } else {
      entryLows.sort((a, b) => a - b);
      entryHighs.sort((a, b) => a - b);
      entryLow = entryLows[Math.floor(entryLows.length / 2)]!;
      entryHigh = entryHighs[Math.floor(entryHighs.length / 2)]!;
      if (entryLow > entryHigh) [entryLow, entryHigh] = [entryHigh, entryLow];
    }
    entryZone =
      Math.abs(entryHigh - entryLow) > 1e-6
        ? `$${formatPriceFn(entryLow)} - $${formatPriceFn(entryHigh)}`
        : `$${formatPriceFn(entryLow)}`;
  }

  // 2. Invalidation level: median across agreeing models
  const stops = votes
    .map((v) => extractNumericLevels(v.invalidationLevel)[0])
    .filter((n): n is number => typeof n === "number" && Number.isFinite(n))
    .sort((a, b) => a - b);
  const stopPrice = stops.length > 0 ? stops[Math.floor(stops.length / 2)]! : fallbackInvalidation;
  const invalidationLevel = `$${formatPriceFn(stopPrice)} (closed bar)`;

  // 3. Target zone: median lower & upper targets across agreeing models
  const tLows: number[] = [];
  const tHighs: number[] = [];
  for (const v of votes) {
    const nums = extractNumericLevels(v.targetZone).sort((a, b) => a - b);
    if (nums.length >= 2) {
      tLows.push(nums[0]!);
      tHighs.push(nums[nums.length - 1]!);
    } else if (nums.length === 1) {
      tLows.push(nums[0]!);
      tHighs.push(nums[0]!);
    }
  }
  let targetLow = fallbackTarget;
  let targetHigh = fallbackTarget;
  let targetZone = votes[0]?.targetZone ?? `$${formatPriceFn(fallbackTarget)}`;
  if (tLows.length > 0 && tHighs.length > 0) {
    tLows.sort((a, b) => a - b);
    tHighs.sort((a, b) => a - b);
    targetLow = tLows[Math.floor(tLows.length / 2)]!;
    targetHigh = tHighs[Math.floor(tHighs.length / 2)]!;
    targetZone =
      Math.abs(targetHigh - targetLow) > 1e-6
        ? `$${formatPriceFn(targetLow)} - $${formatPriceFn(targetHigh)}`
        : `$${formatPriceFn(targetLow)}`;
  }

  // 4. Exact R:R computed from the agreed entry midpoint (never stale spot close!)
  const entryMid = (entryLow + entryHigh) / 2;
  const targetMid = (targetLow + targetHigh) / 2;
  const riskDist =
    direction === "SHORT" ? Math.max(0, stopPrice - entryMid) : Math.max(0, entryMid - stopPrice);
  const rewardDist =
    direction === "SHORT" ? Math.max(0, entryMid - targetMid) : Math.max(0, targetMid - entryMid);
  const riskRewardEstimate =
    direction === "WAIT"
      ? "Flat / Wait for trigger"
      : riskDist > 1e-9 && rewardDist > 0
        ? `${(rewardDist / riskDist).toFixed(2)} : 1 (blended from entry midpoint)`
        : "Pending trigger recalculation";

  // 5. Consensus sizing guidance: honor explicit risk-cap & notional modifications agreed by models
  const allModText = votes.flatMap((v) => v.proposedModifications).join(" ");
  const riskPctMatch = allModText.match(/(\d+(?:\.\d+)?)\s*%\s*(?:max(?:imum)?\s+)?(?:portfolio\s+|account\s+)?(?:equity\s+)?risk/i);
  const notionalMatch = allModText.match(/(?:<=|≤|under|max(?:imum)?\s+notional(?:\s+at)?|notional(?:\s+cap)?(?:\s+at)?|exposure\s+(?:at|cap))\s*(?:<=|≤)?\s*(\d+(?:\.\d+)?)\s*%/i);
  let positionSizeGuidance: string;
  if (riskPctMatch) {
    const riskPct = riskPctMatch[1];
    const notionalPart = notionalMatch ? ` and <= ${notionalMatch[1]}% gross equity notional cap` : "";
    positionSizeGuidance = `Council-agreed ${riskPct}% maximum equity risk to closed-bar invalidation${notionalPart}.`;
  } else if (params.annualizedVol >= 0.6) {
    positionSizeGuidance =
      "Reduced risk budget (0.50% max equity risk to closed-bar invalidation) due to elevated asset volatility.";
  } else {
    positionSizeGuidance =
      "Conservative risk budget (0.50%-0.75% max equity risk to closed-bar invalidation).";
  }

  return {
    entryZone,
    invalidationLevel,
    targetZone,
    takeProfit1:
      direction === "WAIT"
        ? "Wait for trigger"
        : direction === "SHORT"
          ? `$${formatPriceFn(targetHigh)}`
          : `$${formatPriceFn(targetLow)}`,
    takeProfit2:
      direction === "WAIT"
        ? "Wait for trigger"
        : direction === "SHORT"
          ? `$${formatPriceFn(targetLow)}`
          : `$${formatPriceFn(targetHigh)}`,
    riskRewardEstimate,
    positionSizeGuidance,
  };
}

export function buildCouncilReport(params: {
  runId: string;
  generatedAt: string;
  interval: Interval;
  universeCount: number;
  shortlistSymbols: string[];
  dataMode: DataMode;
  annualizedVol: number;
  seats: CouncilModelSeat[];
  rounds: CouncilDebateRound[];
  recommendedPair: RecommendedPairPlan;
  technicalAnalysisSummary: string;
  otherAnalysisSummary: string;
  strongestDissent: string;
  emailTarget?: string;
  delivery?: CouncilReport["delivery"];
}): CouncilReport {
  const agreement = evaluateCouncilAgreement(params.seats);
  const activeSeats = params.seats.filter((s) => s.status !== "unavailable");
  const { combinedConfidence, breakdown } = computeCombinedConfidence({
    seats: params.seats.map((s) => ({
      seatId: s.seatId,
      confidence: s.confidence,
      status: s.status,
    })),
    consensusReached: agreement.reached,
    dataMode: params.dataMode,
    annualizedVol: params.annualizedVol,
  });

  const modificationsApplied = params.rounds
    .flatMap((r) => r.modifications)
    .filter((m) => m.status === "adopted" || m.status === "compromised");

  const nextScheduledRunAt = new Date(
    new Date(params.generatedAt).getTime() + 3_600_000,
  ).toISOString();

  return {
    runId: params.runId,
    generatedAt: params.generatedAt,
    nextScheduledRunAt,
    interval: params.interval,
    universeCount: params.universeCount,
    shortlistSymbols: params.shortlistSymbols,
    dataMode: params.dataMode,
    seats: params.seats,
    rounds: params.rounds,
    consensus: {
      reached: agreement.reached,
      roundsUsed: params.rounds.length,
      agreeingCount: agreement.agreeingSeats.length,
      participatingCount: activeSeats.length,
      recommendedPair: params.recommendedPair,
      combinedConfidence,
      confidenceBreakdown: breakdown,
      technicalAnalysisSummary: params.technicalAnalysisSummary,
      otherAnalysisSummary: params.otherAnalysisSummary,
      modificationsApplied,
      strongestDissent: params.strongestDissent,
      disclaimer:
        "Educational & quantitative research synthesis generated from closed-bar market data. Not personalized financial advice; always manage position size and verify live liquidity before placing any trade.",
    },
    delivery: params.delivery ?? {
      slack: { status: "unconfigured" },
      email: { target: params.emailTarget ?? "", status: "unconfigured" },
    },
  };
}
