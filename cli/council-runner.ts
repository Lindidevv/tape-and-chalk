import { active, applyPlan, planFor, trend, validation, type Alignment } from "../src/quant/discipline";
import { readPerformance } from "../src/data/performance";
import { track } from "./track";
import { PAPER_PAIRS, rejection, validVotes } from "../src/quant/paper";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readLatestCouncilReport, saveCouncilArtifacts } from "../src/data/council-store";
import { loadMarketBars } from "../src/data/providers";
import { scanMarketUniverse } from "../src/data/scanner-loader";
import { parseInterval } from "../src/lib/interval";
import { getSiteUrl } from "../src/lib/site-url";
import { dispatchCouncilNotifications } from "../src/notify/dispatch";
import { renderCouncilVisualArtifacts } from "../src/notify/pdf-report";
import {
  buildCouncilReport,
  evaluateCouncilAgreement,
  parseModelVoteJson,
  synthesizeConsensusTradePlan,
  type CouncilDebateRound,
  type CouncilModelSeat,
  type CouncilModification,
  type CouncilSeatId,
  type ModificationCategory,
  type ParsedModelVote,
  type RoundSeatPosition,
  type TechnicalMetricsSnapshot,
} from "../src/quant/council";
import { analyzeMarket } from "../src/quant/engine";
import { formatPrice } from "../src/quant/format";
import { formatCouncilMarketDossier, scoreCandidate, type PairScanItem } from "../src/quant/scanner";
import type { Interval } from "../src/quant/types";

interface AskPyResult {
  ok: boolean;
  answer?: string;
  run_dir?: string;
  can_continue?: boolean;
  model?: string;
  warning?: string;
  error?: string;
}

interface SeatConfig {
  seatId: CouncilSeatId;
  family: string;
  role: string;
  focus: string;
  defaultModelLabel: string;
}

interface SeatRuntimeState {
  config: SeatConfig;
  runDir?: string;
  canContinue: boolean;
  modelReported: string;
  status: "participated" | "fallback" | "unavailable";
  initialVote?: ParsedModelVote;
  latestVote?: ParsedModelVote;
  error?: string;
}

const SEAT_CONFIGS: SeatConfig[] = [
  {
    seatId: "gemini",
    family: "Google Gemini",
    role: "Lead Day-Trading Quant & Regime Architect",
    focus:
      "Evaluate intraday trend smoothness (R²), EMA 9/21/50 + Session VWAP alignment, relative volume, and clean intraday structural invalidation.",
    defaultModelLabel: "gemini-4-neon-xhigh",
  },
  {
    seatId: "claude",
    family: "Anthropic Claude",
    role: "Intraday Risk, Structure & Skeptic Reviewer",
    focus:
      "Challenge extended candles, stretched RSI, noisy chop, oversized stops, and enforce strict intraday risk caps, hard invalidation, and same-day time-stops.",
    defaultModelLabel: "claude-opus-5-6",
  },
  {
    seatId: "codex",
    family: "OpenAI Codex",
    role: "Intraday Execution, Momentum & Payoff Strategist",
    focus:
      "Focus on crisp day-trade limit entry zones, realistic same-day TP1/TP2 targets inside 1-day expected range, R:R >= 1.8:1, and zero chasing.",
    defaultModelLabel: "gpt-6.3-astra",
  },
];

function loadLocalEnvFiles(rootDir: string) {
  for (const filename of [".env.local", ".env"]) {
    const filePath = path.join(rootDir, filename);
    if (!fs.existsSync(filePath)) continue;
    const content = fs.readFileSync(filePath, "utf8");
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  }
}

function resolveAskPyPath(): string {
  const fromEnv = process.env.COUNCIL_ASK_PY?.trim();
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  const home = os.homedir();
  const candidates = [
    path.join(home, ".gemini", "skills", "council-chase", "scripts", "ask.py"),
    path.join(home, ".claude", "skills", "council-chase", "scripts", "ask.py"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error(
    `Could not locate council-chase ask.py. Checked: ${candidates.join(", ")}. Set COUNCIL_ASK_PY env var.`,
  );
}

function runAskPy(args: string[], cwd: string): Promise<AskPyResult> {
  const askPy = resolveAskPyPath();
  const pythonBin = process.env.COUNCIL_PYTHON?.trim() || "python";

  return new Promise((resolve) => {
    const child = spawn(pythonBin, [askPy, ...args], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (err) => {
      resolve({ ok: false, error: `Failed to spawn python/ask.py: ${err.message}` });
    });
    child.on("close", () => {
      const lines = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      for (let i = lines.length - 1; i >= 0; i--) {
        try {
          const parsed = JSON.parse(lines[i]!) as AskPyResult;
          if (typeof parsed.ok === "boolean") {
            resolve(parsed);
            return;
          }
        } catch {
          // continue scanning for JSON output line
        }
      }
      resolve({
        ok: false,
        error: `ask.py did not return JSON. stdout=${stdout.slice(0, 240)} stderr=${stderr.slice(0, 240)}`,
      });
    });
  });
}

/**
 * Categorizes debate modifications with accurate precedence (sizing/notional checked before invalidation).
 */
export function inferModificationCategory(text: string): ModificationCategory {
  const lower = text.toLowerCase();
  if (/equity risk|notional|position size|sizing|exposure|0\.5%|half[- ]?size|allocation/.test(lower)) {
    return "position-sizing";
  }
  if (/entry|limit|stagger|pullback|chase|reversal|trigger|fill/.test(lower)) return "entry-level";
  if (/stop|invalidat|breakeven|floor|ceiling|exit/.test(lower)) return "invalidation";
  if (/switch|pair|instead|prefer|change pick|pivot/.test(lower)) return "pair-selection";
  if (/confidence|haircut|trim|reduce conviction/.test(lower)) return "conviction-haircut";
  if (/horizon|days|bars|week|timeframe|hourly|time stop|earnings/.test(lower)) return "timeframe";
  return "risk-cap";
}

function buildSeatSnapshots(seatState: Map<CouncilSeatId, SeatRuntimeState>): CouncilModelSeat[] {
  return SEAT_CONFIGS.map((cfg) => {
    const st = seatState.get(cfg.seatId)!;
    const v = st.latestVote!;
    const initV = st.initialVote!;
    const isUnavailable = st.status === "unavailable";
    return {
      seatId: cfg.seatId,
      family: cfg.family,
      modelReported: st.modelReported,
      role: cfg.role,
      status: st.status,
      initialPick: isUnavailable
        ? { symbol: "N/A", direction: "WAIT", confidence: 0 }
        : { symbol: initV.symbol, direction: initV.direction, confidence: initV.confidence },
      finalPick: isUnavailable
        ? { symbol: "N/A", direction: "WAIT", confidence: 0 }
        : { symbol: v.symbol, direction: v.direction, confidence: v.confidence },
      confidence: isUnavailable ? 0 : v.confidence,
      technicalAnalysis: v.technicalAnalysis,
      otherAnalysis: v.otherAnalysis,
      keyObjections: v.keyObjections,
      proposedModifications: v.proposedModifications,
      signedOff: isUnavailable ? false : v.signedOff,
    };
  });
}

function buildRound1Prompt(seat: SeatConfig, dossier: string): string {
  return [
    `You are sitting on the Tape & Chalk 3-Model AI **INTRADAY DAY-TRADING** Council as **${seat.family}** (${seat.role}).`,
    `Your analytical lens: ${seat.focus}`,
    ``,
    `STRICT DAY-TRADING MANDATE:`,
    `- We are strictly looking for a **SAME-DAY / INTRADAY DAY TRADE** (expected hold window **1–6 hours**, flat before equity close / hard intraday time-stop for crypto — NEVER multi-day swing targets!).`,
    `- Use a single TP1 (repeat its price for TP2). Keep the exit realistically reachable inside the asset's **1-Day Expected Range** and intraday ATR(14).`,
    `- Do NOT run web searches and do NOT read other files in the repository; every verified live closed-bar metric is already in the dossier below.`,
    `- Ground EVERY price, EMA, VWAP, SMA, RSI, MACD, ATR, and stop strictly in the provided dossier numbers.`,
    ``,
    `ROUND 1 (BLIND INDEPENDENT ANALYSIS):`,
    `You do NOT see the other two AI models' picks yet. Compare BTC-USD, ETH-USD, SOL-USD and LINK-USD. Explain the evidence for your choice and the strongest reason to skip it. WAIT is preferred over a weak trade (LONG, SHORT, or WAIT if no setup meets day-trade R:R discipline).`,
    ``,
    `=== VERIFIED INTRADAY MARKET DOSSIER ===`,
    dossier,
    `=== END DOSSIER ===`,
    ``,
    `Respond ONLY with a single JSON code block matching this exact schema (no commentary outside the code block):`,
    "```json",
    JSON.stringify(
      {
        symbol: "EXACT_SYMBOL_FROM_DOSSIER",
        direction: "LONG | SHORT | WAIT",
        confidence: 76,
        setupStyle: "Intraday VWAP Pullback Continuation | Momentum Flag Reclaim | Session Range Breakout | Mean-Reversion Fade | Stand Aside",
        executionTrigger: "Midpoint touch only. Cancel if stop or target hits first.",
        entryZone: "$priceA - $priceB",
        invalidationLevel: "$stopPrice (touch)",
        targetZone: "$tp1Price - $tp2Price",
        takeProfit1: "$tp1Price",
        takeProfit2: "$tp2Price",
        timeStopRule: "120 minute entry window, 360 minute hold limit.",
        beginnerTakeaway: "2-3 plain-English sentences explaining to a beginner WHY this day trade was chosen, what the chart indicators confirm, and what proves the trade wrong.",
        technicalAnalysis:
          "3-4 sentences synthesizing EMA 9/21/SMA 50, Session VWAP distance, 20-bar trend R², Wilder RSI(14), MACD histogram, Bollinger %B, RVOL, and intraday ATR structure.",
        otherAnalysis:
          "2-3 sentences covering 1-day expected range vs targets, session liquidity/equity hours vs 24/7 crypto, drawdown/volatility risk, and cross-asset breadth.",
        keyObjections: ["Concrete intraday risk or reason another shortlist candidate is weaker"],
        proposedModifications: ["Concrete intraday risk control, limit entry discipline, sizing cap, or time-stop rule you insist on"],
        signedOff: false,
      },
      null,
      2,
    ),
    "```",
  ].join("\n");
}

function buildDebateRoundPrompt(params: {
  roundNumber: number;
  maxRounds: number;
  seat: SeatConfig;
  allVotes: Array<{ seat: SeatConfig; vote: ParsedModelVote }>;
  dossier: string;
}): string {
  const peerBlocks = params.allVotes
    .map(({ seat, vote }) =>
      [
        `### ${seat.family} (${seat.role})`,
        `- Pick: ${vote.symbol} ${vote.direction} · Confidence: ${vote.confidence}% · Style: ${vote.setupStyle ?? "Day Trade"} · SignedOff: ${vote.signedOff}`,
        `- Levels: Entry ${vote.entryZone} | Stop ${vote.invalidationLevel} | TP1 ${vote.takeProfit1 ?? "N/A"} | TP2 ${vote.takeProfit2 ?? vote.targetZone}`,
        `- Trigger: ${vote.executionTrigger ?? "N/A"} | Time-Stop: ${vote.timeStopRule ?? "Same-day"}`,
        `- Technical: ${vote.technicalAnalysis}`,
        `- Other Analysis: ${vote.otherAnalysis}`,
        `- Objections: ${vote.keyObjections.join(" ; ") || "None"}`,
        `- Proposed Modifications: ${vote.proposedModifications.join(" ; ") || "None"}`,
      ].join("\n"),
    )
    .join("\n\n");

  const finalRoundNote =
    params.roundNumber >= params.maxRounds
      ? "This is the FINAL round. If you endorse the converged DAY-TRADE pair, direction, entry zone, tight intraday stop, realistic same-day TP1/TP2, and risk modifications, set `signedOff: true`. If a genuine unresolved disagreement remains, keep `signedOff: false` and state your exact dissent clearly."
      : "Critically examine the other two models' day-trade picks, objections, and modifications. Enforce strict intraday discipline (targets must fit 1-day range, hold 1-6h, clear limit entry + hard stop + time-stop). Independently verify the numbers. Agreement earns no credit. Keep dissent or WAIT when evidence is weak. Sign off only on a setup you independently support.";

  return [
    `ROUND ${params.roundNumber} OF ${params.maxRounds} — INTRADAY DAY-TRADING CROSS-EXAMINATION & MODIFICATIONS`,
    `You are **${params.seat.family}** (${params.seat.role}).`,
    `Do NOT run web searches and do NOT read other files; use only the verified dossier below.`,
    finalRoundNote,
    ``,
    `=== ALL 3 MODELS' PREVIOUS ROUND POSITIONS ===`,
    peerBlocks,
    `=== END PREVIOUS POSITIONS ===`,
    ``,
    `Verified intraday market dossier:`,
    params.dossier,
    ``,
    `Respond ONLY with a single JSON code block using the exact same schema:`,
    "```json",
    JSON.stringify(
      {
        symbol: "FINAL_SYMBOL",
        direction: "LONG | SHORT | WAIT",
        confidence: 74,
        setupStyle: "Intraday VWAP Pullback Continuation",
        executionTrigger: "Concise agreed limit entry trigger.",
        entryZone: "$priceA - $priceB",
        invalidationLevel: "$stopPrice (touch)",
        targetZone: "$tp1Price - $tp2Price",
        takeProfit1: "$tp1Price",
        takeProfit2: "$tp2Price",
        timeStopRule: "Agreed intraday time-stop rule.",
        beginnerTakeaway: "2-3 plain-English sentences explaining the final agreed day trade for a beginner.",
        technicalAnalysis: "Updated intraday technical synthesis incorporating peer debate.",
        otherAnalysis: "Updated intraday risk/volatility/liquidity synthesis incorporating peer objections.",
        keyObjections: ["Any remaining intraday risk or counter-argument worth flagging"],
        proposedModifications: ["Every concrete modification you adopted or insist on for consensus (keep concise, 3-5 crisp rules)"],
        signedOff: true,
      },
      null,
      2,
    ),
    "```",
  ].join("\n");
}

function buildUnavailableVote(item: PairScanItem, errorMsg: string): ParsedModelVote {
  return {
    symbol: "N/A",
    direction: "WAIT",
    confidence: 0,
    entryZone: "N/A",
    invalidationLevel: "N/A",
    targetZone: "N/A",
    technicalAnalysis: `Seat unavailable during this run (${errorMsg}). Reference top candidate: ${item.symbol}.`,
    otherAnalysis: "Excluded from active model mean and flagged with diversity penalty.",
    keyObjections: [errorMsg],
    proposedModifications: [],
    signedOff: false,
  };
}

function parseArg(args: string[], prefix: string): string | undefined {
  const hit = args.find((a) => a.startsWith(`${prefix}=`));
  return hit ? hit.slice(prefix.length + 1) : undefined;
}

async function runSeatRound(params: {
  seat: SeatConfig;
  briefPath: string;
  runDir?: string;
  roomId: string;
  cwd: string;
  timeoutSec: number;
  allowFallbackModel?: boolean;
  wasFallback?: boolean;
}): Promise<{
  ok: boolean;
  vote?: ParsedModelVote;
  modelReported: string;
  runDir?: string;
  canContinue: boolean;
  status: "participated" | "fallback" | "unavailable";
  error?: string;
}> {
  const geminiModel = process.env.COUNCIL_GEMINI_MODEL?.trim() || "gemini-4-neon-xhigh";
  let status: "participated" | "fallback" | "unavailable" = params.wasFallback
    ? "fallback"
    : "participated";

  const seatRoomId = `${params.roomId}-${params.seat.seatId}`;
  let cmdArgs: string[];
  if (params.runDir) {
    cmdArgs = ["--run-dir", params.runDir, "--brief", params.briefPath, "--timeout", String(params.timeoutSec)];
  } else if (params.wasFallback) {
    cmdArgs = [
      "claude",
      "--model",
      "sonnet",
      "--host",
      "gemini",
      "--room",
      seatRoomId,
      "--back-and-forth",
      "--brief",
      params.briefPath,
      "--cwd",
      params.cwd,
      "--timeout",
      String(params.timeoutSec),
    ];
  } else {
    const modelFlags = params.seat.seatId === "gemini" ? ["--model", geminiModel] : [];
    cmdArgs = [
      params.seat.seatId,
      ...modelFlags,
      "--host",
      "gemini",
      "--room",
      seatRoomId,
      "--back-and-forth",
      "--brief",
      params.briefPath,
      "--cwd",
      params.cwd,
      "--timeout",
      String(params.timeoutSec),
    ];
  }

  let res = await runAskPy(cmdArgs, params.cwd);

  // If Seat 3 (codex) fails due to quota/outage and fallback is allowed, run a clearly labeled 3rd seat on claude sonnet
  if (!res.ok && params.seat.seatId === "codex" && params.allowFallbackModel && !params.runDir && !params.wasFallback) {
    console.warn(`[council] codex unavailable (${res.error}); running clearly labeled fallback 3rd seat (claude sonnet)...`);
    res = await runAskPy(
      [
        "claude",
        "--model",
        "sonnet",
        "--host",
        "gemini",
        "--room",
        `${seatRoomId}-fb`,
        "--back-and-forth",
        "--brief",
        params.briefPath,
        "--cwd",
        params.cwd,
        "--timeout",
        String(params.timeoutSec),
      ],
      params.cwd,
    );
    status = "fallback";
  }

  if (!res.ok || !res.answer || !fs.existsSync(res.answer)) {
    return {
      ok: false,
      modelReported: params.seat.defaultModelLabel,
      canContinue: false,
      status: "unavailable",
      error: res.error ?? "Guest returned no answer file",
    };
  }

  const rawAnswer = fs.readFileSync(res.answer, "utf8");
  try {
    const vote = parseModelVoteJson(rawAnswer);
    const modelReported =
      status === "fallback"
        ? `${res.model || "claude-sonnet"} (labeled fallback for Codex)`
        : res.model || params.seat.defaultModelLabel;
    return {
      ok: true,
      vote,
      modelReported,
      runDir: res.run_dir,
      canContinue: Boolean(res.can_continue),
      status,
    };
  } catch (err) {
    return {
      ok: false,
      modelReported: res.model || params.seat.defaultModelLabel,
      runDir: res.run_dir,
      canContinue: Boolean(res.can_continue),
      status: "unavailable",
      error: `Failed to parse structured JSON from ${params.seat.seatId}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function buildTechnicalMetrics(item: PairScanItem): TechnicalMetricsSnapshot {
  return {
    ema9: item.ema9,
    ema21: item.ema21,
    sma20: item.sma20,
    sma50: item.sma50,
    vwap: item.vwap,
    priceVsVwapPct: item.priceVsVwapPct,
    rsi14: item.rsi14,
    macdHistogram: item.macdHistogram,
    atr14: item.atr14,
    atrPct: item.atrPct,
    rvol: item.rvol,
    rsqr20: item.rsqr20,
    beta20: item.beta20,
    bollingerPctB: item.bollingerPctB,
    bandwidthPercentile: item.bandwidthPercentile,
    sessionHigh: item.sessionHigh,
    sessionLow: item.sessionLow,
    recentFloor: item.recentFloor,
    recentCeiling: item.recentCeiling,
    annualizedVol: item.annualizedVol,
    sharpeRatio: item.sharpeRatio,
    maxDrawdown: item.maxDrawdown,
    regimeLabel: item.regimeLabel,
    opportunityScore: item.opportunityScore,
    grade: item.grade,
  };
}

/**
 * Re-synthesizes and re-renders artifacts (including 5-section visual PDF & hero chart PNG)
 * from the already-recorded real 3-model debate (`data/council/latest.json`).
 */
async function reprocessLatestReport(siteUrl: string) {
  const existing = readLatestCouncilReport();
  if (!existing) {
    throw new Error("No existing data/council/latest.json found to reprocess.");
  }

  const activeSeats = existing.seats.filter((s) => s.status !== "unavailable");
  const syntheticVotes: ParsedModelVote[] = activeSeats.map((s) => ({
    symbol: s.finalPick.symbol,
    direction: s.finalPick.direction,
    confidence: s.confidence,
    entryZone: existing.consensus.recommendedPair.entryZone,
    invalidationLevel: existing.consensus.recommendedPair.invalidationLevel,
    targetZone: existing.consensus.recommendedPair.targetZone,
    technicalAnalysis: s.technicalAnalysis,
    otherAnalysis: s.otherAnalysis,
    keyObjections: s.keyObjections,
    proposedModifications: s.proposedModifications,
    signedOff: s.signedOff,
  }));

  const allMods: CouncilModification[] = [];
  const seenNorm = new Set<string>();
  let modId = 1;
  const finalRoundNum = existing.rounds[existing.rounds.length - 1]?.roundNumber ?? 2;

  for (const s of activeSeats) {
    for (const modText of s.proposedModifications) {
      const norm = modText.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 90);
      if (seenNorm.has(norm)) continue;
      seenNorm.add(norm);
      allMods.push({
        id: `mod-${modId++}`,
        round: finalRoundNum,
        proposedBy: s.seatId,
        category: inferModificationCategory(modText),
        description: modText,
        status: s.signedOff ? "adopted" : "compromised",
        rationale: `${s.family} (${s.role}) consensus condition`,
      });
    }
  }

  const updatedRounds: CouncilDebateRound[] = existing.rounds.map((r, idx) =>
    idx === existing.rounds.length - 1 ? { ...r, modifications: allMods } : r,
  );

  // Fetch fresh closed bars for the winning pair so PDF charts render real price action
  const market = await loadMarketBars({
    symbol: existing.consensus.recommendedPair.symbol,
    interval: existing.interval,
    bypassCache: true,
  });
  const snap = analyzeMarket({
    instrument: market.instrument,
    interval: market.interval,
    bars: market.bars,
    source: market.source,
    warnings: market.warnings,
  });
  const scored = scoreCandidate(snap);

  const plan = synthesizeConsensusTradePlan({
    votes: syntheticVotes,
    direction: existing.consensus.recommendedPair.direction,
    fallbackCurrentPrice: existing.consensus.recommendedPair.currentPrice,
    fallbackInvalidation: scored.invalidationLevel,
    fallbackTarget: scored.targetReference,
    annualizedVol: scored.annualizedVol,
    formatPriceFn: formatPrice,
  });

  // Preserve the latest 24-pair scanner matrix if available so Page 2 Top-10 chart renders in reprocess mode too
  let cachedScanSummary = null;
  const cachedScanPath = path.join(process.cwd(), "data", "council", "tmp", "latest-scan.json");
  if (fs.existsSync(cachedScanPath)) {
    try {
      cachedScanSummary = JSON.parse(fs.readFileSync(cachedScanPath, "utf8"));
    } catch {
      cachedScanSummary = null;
    }
  }

  const emailTarget = process.env.COUNCIL_EMAIL_TO?.trim() || "";
  const rebuilt = buildCouncilReport({
    runId: existing.runId,
    generatedAt: existing.generatedAt,
    interval: existing.interval,
    universeCount: existing.universeCount,
    shortlistSymbols: existing.shortlistSymbols,
    dataMode: existing.dataMode,
    annualizedVol: scored.annualizedVol,
    seats: existing.seats,
    rounds: updatedRounds,
    recommendedPair: {
      ...existing.consensus.recommendedPair,
      entryZone: plan.entryZone,
      invalidationLevel: plan.invalidationLevel,
      targetZone: plan.targetZone,
      takeProfit1: plan.takeProfit1,
      takeProfit2: plan.takeProfit2,
      intradayExpectedMovePct:
        existing.consensus.recommendedPair.intradayExpectedMovePct ?? scored.intradayExpectedMovePct,
      riskRewardEstimate: plan.riskRewardEstimate,
      positionSizeGuidance: plan.positionSizeGuidance,
      technicalMetrics: existing.consensus.recommendedPair.technicalMetrics ?? buildTechnicalMetrics(scored),
    },
    technicalAnalysisSummary: existing.consensus.technicalAnalysisSummary,
    otherAnalysisSummary: existing.consensus.otherAnalysisSummary,
    strongestDissent: existing.consensus.strongestDissent,
    emailTarget,
  });

  const visual = await renderCouncilVisualArtifacts({
    report: rebuilt,
    snapshot: snap,
    scanSummary: cachedScanSummary,
    outputDir: path.join(process.cwd(), "data", "council"),
    siteUrl,
  });

  // Reprints are archival only. Never resend historical levels as a fresh alert.
  rebuilt.delivery = existing.delivery;

  const paths = saveCouncilArtifacts(rebuilt, siteUrl);
  console.log(
    `[council] Reprocessed ${rebuilt.runId}: ${rebuilt.consensus.recommendedPair.symbol} ${rebuilt.consensus.recommendedPair.direction} | PDF=${visual.ok ? `${visual.pdfBytes}B` : visual.error} | Slack=${rebuilt.delivery.slack.status} (pdfUploaded=${Boolean(rebuilt.delivery.slack.pdfUploaded)})`,
  );
  console.log(`Saved: ${paths.jsonPath}, ${paths.slackJsonPath}, ${paths.slackMdPath}${visual.pdfPath ? `, ${visual.pdfPath}` : ""}`);
}

async function main() {
  const cwd = process.cwd();
  loadLocalEnvFiles(cwd);

  const args = process.argv.slice(2);
  if (!args.includes("--reprocess") && !args.includes("--fixture")) {
    const { runSwing } = await import("./swing");
    await runSwing(args,runAskPy);
    return;
  }
  const interval: Interval = parseInterval(parseArg(args, "--interval"), "15m");
  const maxRounds = Math.max(1, Math.min(4, Number(parseArg(args, "--max-rounds") ?? 3) || 3));
  const timeoutSec = Math.max(60, Math.min(600, Number(parseArg(args, "--timeout") ?? 420) || 420));
  const forceFixture = args.includes("--fixture");
  const scanOnly = args.includes("--scan-only");
  const reprocessOnly = args.includes("--reprocess");
  const noNotify = true;
  const allowFallback = !args.includes("--strict-3-family");
  const siteUrl = getSiteUrl();

  if (reprocessOnly) {
    await reprocessLatestReport(siteUrl);
    return;
  }

  console.log(`[council] Scanning BTC, ETH, SOL and LINK on ${interval} closed bars (day-trading mode, fixture=${forceFixture})...`);
  const { summary, snapshots } = await scanMarketUniverse({
    interval,
    forceFixture,
    bypassCache: true,
    symbols: [...PAPER_PAIRS],
    shortlistSize: PAPER_PAIRS.length,
  });

  const aligned = new Map<string,Alignment>();
  await Promise.all(summary.items.map(async item => {
    const read = async (interval:"1h"|"4h") => {
      try {
        const market = await loadMarketBars({symbol:item.symbol,interval,forceFixture,bypassCache:true});
        return market.source.mode==="live" && !market.source.stale ?
          trend(market.bars,interval==="1h"?1:4,Date.now()) : "WAIT";
      } catch { return "WAIT" as const; }
    };
    const [h,f] = await Promise.all([read("1h"),read("4h")]);
    aligned.set(item.symbol,{"1h":h,"4h":f});
  }));
  const dossier = formatCouncilMarketDossier(summary)+"\nRequired EMA20 vs EMA50 confirmation (1h and 4h closed bars): "+
    JSON.stringify(Object.fromEntries(aligned))+
    "\nOnly endorse the fixed simulation: midpoint touch within 120 minutes, exit all on first stop or TP1 touch or after 360 minutes. No partials or discretionary triggers. Require at least 1.8 net reward/risk after 7 basis points per side.";
  const tmpDir = path.join(cwd, "data", "council", "tmp");
  fs.mkdirSync(tmpDir, { recursive: true });
  fs.writeFileSync(path.join(tmpDir, "latest-scan.json"), JSON.stringify(summary, null, 2) + "\n", "utf8");
  fs.writeFileSync(path.join(tmpDir, "latest-dossier.txt"), dossier + "\n", "utf8");

  console.log(
    `[council] Scanned ${summary.universeCount} pairs (live=${summary.provenance.live}, cached=${summary.provenance.cached}, fixture=${summary.provenance.fixture}). Top shortlist: ${summary.shortlist.map((s) => `${s.symbol}(${s.opportunityScore})`).join(", ")}`,
  );

  if (scanOnly) {
    console.log(`[council] --scan-only complete. Dossier saved to data/council/tmp/latest-dossier.txt`);
    return;
  }

  const runStamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const runId = `council-${runStamp}`;
  const roomId = `tc-${runStamp.slice(0, 16).toLowerCase()}`;

  const seatState = new Map<CouncilSeatId, SeatRuntimeState>();
  for (const cfg of SEAT_CONFIGS) {
    seatState.set(cfg.seatId, {
      config: cfg,
      canContinue: false,
      modelReported: cfg.defaultModelLabel,
      status: "unavailable",
    });
  }

  const rounds: CouncilDebateRound[] = [];
  let modCounter = 1;

  // ROUND 1: Blind parallel calls to all 3 models
  console.log(`[council] Starting Round 1 (Blind Independent Analysis) across Gemini, Claude, and Codex...`);
  const r1Results = await Promise.all(
    SEAT_CONFIGS.map(async (seat) => {
      const briefPath = path.join(tmpDir, `${runId}-r1-${seat.seatId}.md`);
      fs.writeFileSync(briefPath, buildRound1Prompt(seat, dossier), "utf8");
      const result = await runSeatRound({
        seat,
        briefPath,
        roomId,
        cwd,
        timeoutSec,
        allowFallbackModel: allowFallback,
      });
      return { seat, result };
    }),
  );

  const r1Positions: RoundSeatPosition[] = [];
  const r1Mods: CouncilModification[] = [];
  for (const { seat, result } of r1Results) {
    const st = seatState.get(seat.seatId)!;
    st.modelReported = result.modelReported;
    st.runDir = result.runDir;
    st.canContinue = result.canContinue;
    st.status = result.status;
    st.error = result.error;

    if (result.ok && result.vote) {
      st.initialVote = result.vote;
      st.latestVote = result.vote;
      r1Positions.push({
        seatId: seat.seatId,
        symbol: result.vote.symbol,
        direction: result.vote.direction,
        confidence: result.vote.confidence,
        note: result.vote.technicalAnalysis.slice(0, 140),
      });
      for (const modText of result.vote.proposedModifications) {
        r1Mods.push({
          id: `mod-${modCounter++}`,
          round: 1,
          proposedBy: seat.seatId,
          category: inferModificationCategory(modText),
          description: modText,
          status: "compromised",
          rationale: `Initial Round 1 proposal by ${seat.family}`,
        });
      }
      console.log(
        `  [R1] ${seat.family} (${result.modelReported}): ${result.vote.symbol} ${result.vote.direction} @ ${result.vote.confidence}%`,
      );
    } else {
      console.warn(`  [R1] ${seat.family} failed: ${result.error}`);
      const unavail = buildUnavailableVote(summary.shortlist[0]!, result.error ?? "no response");
      st.initialVote = unavail;
      st.latestVote = unavail;
      r1Positions.push({
        seatId: seat.seatId,
        symbol: "N/A",
        direction: "WAIT",
        confidence: 0,
        note: `Unavailable: ${result.error ?? "no response"}`,
      });
    }
  }

  rounds.push({
    roundNumber: 1,
    title: "Round 1 · Blind Independent Market Evaluation",
    summary: r1Positions
      .map((p) => `${p.seatId.toUpperCase()} picked ${p.symbol} ${p.direction} (${p.confidence}%)`)
      .join(" · "),
    positions: r1Positions,
    modifications: r1Mods,
  });

  // ROUNDS 2..maxRounds: Cross-examination, thesis modifications, and convergence
  for (let roundNum = 2; roundNum <= maxRounds; roundNum++) {
    const activeEntries = SEAT_CONFIGS.map((cfg) => seatState.get(cfg.seatId)!).filter(
      (st) => st.status !== "unavailable" && st.latestVote,
    );
    if (activeEntries.length < 2) break;

    if (roundNum > 2 && evaluateCouncilAgreement(buildSeatSnapshots(seatState)).reached) {
      console.log(`[council] Unanimous agreement already achieved after Round ${roundNum - 1}.`);
      break;
    }

    console.log(`[council] Starting Round ${roundNum}/${maxRounds} (Cross-Examination & Modifications)...`);
    const allVotesSnapshot = activeEntries.map((st) => ({ seat: st.config, vote: st.latestVote! }));

    const nextResults = await Promise.all(
      activeEntries.map(async (st) => {
        const briefPath = path.join(tmpDir, `${runId}-r${roundNum}-${st.config.seatId}.md`);
        fs.writeFileSync(
          briefPath,
          buildDebateRoundPrompt({
            roundNumber: roundNum,
            maxRounds,
            seat: st.config,
            allVotes: allVotesSnapshot,
            dossier,
          }),
          "utf8",
        );
        const result = await runSeatRound({
          seat: st.config,
          briefPath,
          runDir: st.canContinue ? st.runDir : undefined,
          roomId,
          cwd,
          timeoutSec,
          allowFallbackModel: false,
          wasFallback: st.status === "fallback",
        });
        return { st, result };
      }),
    );

    const roundPositions: RoundSeatPosition[] = [];
    const roundMods: CouncilModification[] = [];
    const seenRoundMod = new Set<string>();

    for (const { st, result } of nextResults) {
      if (result.ok && result.vote) {
        const prev = st.latestVote!;
        st.latestVote = result.vote;
        st.canContinue = result.canContinue;
        if (result.runDir) st.runDir = result.runDir;

        const shifted = prev.symbol !== result.vote.symbol || prev.direction !== result.vote.direction;
        const deltaConf = result.vote.confidence - prev.confidence;
        roundPositions.push({
          seatId: st.config.seatId,
          symbol: result.vote.symbol,
          direction: result.vote.direction,
          confidence: result.vote.confidence,
          note: shifted
            ? `Shifted from ${prev.symbol} ${prev.direction} (${prev.confidence}%) → ${result.vote.symbol} ${result.vote.direction} (${result.vote.confidence}%)`
            : `${result.vote.signedOff ? "Signed off" : "Held position"} (${deltaConf >= 0 ? "+" : ""}${deltaConf} conf)`,
        });

        // Preserve ALL proposed modifications (zero truncation!) with clean per-seat attribution
        for (const modText of result.vote.proposedModifications) {
          const norm = modText.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 90);
          if (seenRoundMod.has(norm)) continue;
          seenRoundMod.add(norm);
          roundMods.push({
            id: `mod-${modCounter++}`,
            round: roundNum,
            proposedBy: st.config.seatId,
            category: inferModificationCategory(modText),
            description: modText,
            status: result.vote.signedOff ? "adopted" : "compromised",
            rationale: `${st.config.family} (${st.config.role}) Round ${roundNum} consensus condition`,
          });
        }

        console.log(
          `  [R${roundNum}] ${st.config.family}: ${result.vote.symbol} ${result.vote.direction} @ ${result.vote.confidence}% (signedOff=${result.vote.signedOff})`,
        );
      } else {
        // Never reuse stale Round 1 sign-off on follow-up failure!
        console.warn(`  [R${roundNum}] ${st.config.family} follow-up failed: ${result.error}`);
        st.error = result.error;
        if (st.latestVote) {
          st.latestVote = { ...st.latestVote, signedOff: false };
        }
        roundPositions.push({
          seatId: st.config.seatId,
          symbol: st.latestVote?.symbol ?? "N/A",
          direction: st.latestVote?.direction ?? "WAIT",
          confidence: st.latestVote?.confidence ?? 0,
          note: `Round ${roundNum} follow-up failed (${result.error ?? "error"}) — sign-off withheld`,
        });
      }
    }

    rounds.push({
      roundNumber: roundNum,
      title:
        roundNum === maxRounds
          ? `Round ${roundNum} · Final Convergence & Sign-Off`
          : `Round ${roundNum} · Cross-Examination & Thesis Modifications`,
      summary: roundPositions
        .map((p) => `${p.seatId.toUpperCase()}: ${p.symbol} ${p.direction} ${p.confidence}% (${p.note})`)
        .join(" · "),
      positions: roundPositions,
      modifications: roundMods,
    });

    if (evaluateCouncilAgreement(buildSeatSnapshots(seatState)).reached) {
      console.log(`[council] Unanimous agreement reached in Round ${roundNum}!`);
      break;
    }
  }

  // Assemble final canonical CouncilReport
  const finalSeats = buildSeatSnapshots(seatState);
  const agreement = evaluateCouncilAgreement(finalSeats);
  const matchedItem = summary.items.find((i) => i.symbol === agreement.agreedSymbol);
  const winningItem = matchedItem ?? summary.shortlist[0]!;
  const agreeingSeats = finalSeats.filter((s) => agreement.agreeingSeats.includes(s.seatId));
  const agreeingVotes = agreeingSeats
    .map((s) => seatState.get(s.seatId)?.latestVote)
    .filter((v): v is ParsedModelVote => Boolean(v));

  const synthesizedPlan = synthesizeConsensusTradePlan({
    votes: agreeingVotes,
    direction: agreement.agreedDirection,
    fallbackCurrentPrice: winningItem.lastClose,
    fallbackInvalidation: winningItem.invalidationLevel,
    fallbackTarget: winningItem.targetReference,
    annualizedVol: winningItem.annualizedVol,
    formatPriceFn: formatPrice,
  });

  const technicalAnalysisSummary = agreeingSeats
    .map((s) => `${s.family}: ${s.technicalAnalysis}`)
    .join(" ");
  const otherAnalysisSummary = agreeingSeats
    .map((s) => `${s.family}: ${s.otherAnalysis}`)
    .join(" ");
  const strongestDissent =
    finalSeats.flatMap((s) => s.keyObjections).find(Boolean) ?? winningItem.keyCounterRisk;

  const generatedAt = new Date().toISOString();
  const emailTarget = process.env.COUNCIL_EMAIL_TO?.trim() || "";
  const isDayTrade = interval === "15m" || interval === "1h";

  const setupStyle = agreeingVotes.find((v) => v.setupStyle)?.setupStyle;
  const executionTrigger = agreeingVotes.find((v) => v.executionTrigger)?.executionTrigger;
  const timeStopRule = agreeingVotes.find((v) => v.timeStopRule)?.timeStopRule;
  const beginnerTakeaway = agreeingVotes.find((v) => v.beginnerTakeaway)?.beginnerTakeaway;

  const report = buildCouncilReport({
    runId,
    generatedAt,
    interval,
    universeCount: summary.universeCount,
    shortlistSymbols: summary.shortlist.map((s) => s.symbol),
    dataMode: winningItem.mode,
    annualizedVol: winningItem.annualizedVol,
    seats: finalSeats,
    rounds,
    recommendedPair: {
      symbol: winningItem.symbol,
      name: winningItem.name,
      assetClass: winningItem.assetClass,
      direction: agreement.agreedDirection,
      setupStyle: setupStyle ?? (isDayTrade ? "Intraday Momentum / VWAP Structure" : undefined),
      executionTrigger,
      currentPrice: winningItem.lastClose,
      entryZone: matchedItem ? synthesizedPlan.entryZone : `$${formatPrice(winningItem.lastClose)}`,
      invalidationLevel: matchedItem
        ? synthesizedPlan.invalidationLevel
        : `$${formatPrice(winningItem.invalidationLevel)} (closed bar)`,
      targetZone: matchedItem
        ? synthesizedPlan.targetZone
        : `$${formatPrice(winningItem.targetReference)}`,
      takeProfit1: matchedItem ? synthesizedPlan.takeProfit1 : `$${formatPrice(winningItem.targetReference)}`,
      takeProfit2: matchedItem ? synthesizedPlan.takeProfit2 : `$${formatPrice(winningItem.targetReference)}`,
      expected14dMovePct: winningItem.expected14dMovePct,
      intradayExpectedMovePct: winningItem.intradayExpectedMovePct,
      riskRewardEstimate: matchedItem
        ? synthesizedPlan.riskRewardEstimate
        : `${winningItem.riskRewardRatio.toFixed(2)} : 1`,
      positionSizeGuidance: synthesizedPlan.positionSizeGuidance,
      timeHorizon:
        interval === "15m"
          ? "1-6 hours (same-day intraday)"
          : interval === "1h"
            ? "2-8 hours (same-day intraday)"
            : "5-14 trading days",
      timeStopRule,
      beginnerTakeaway,
      technicalMetrics: buildTechnicalMetrics(winningItem),
    },
    technicalAnalysisSummary,
    otherAnalysisSummary,
    strongestDissent,
    emailTarget,
  });

  const proposed = report.consensus.recommendedPair;
  const alignment = aligned.get(proposed.symbol) ?? {"1h":"WAIT","4h":"WAIT"};
  const plan = planFor(proposed,alignment);
  // Refresh incomplete positions before publishing. Missing market data stays locked until expiry.
  const ledger = await readPerformance();
  const busy = active(ledger?.rows??[],proposed.symbol,Date.now());
  report.paperReview = {
    plan,
    blocked: rejection(report, matchedItem) ?? (validVotes(agreeingVotes) ? validation(plan,proposed.direction,busy) : "Invalid levels or no common entry"),
    barTime: matchedItem?.asOf,
  };

  if (plan) applyPlan(proposed,plan);

  // Render the 5-Section Visual PDF Dossier + Inline Hero Technical Chart PNG from live bars
  const winningSnapshot =
    snapshots.find((s) => s.instrument.symbol === winningItem.symbol) ?? snapshots[0] ?? null;
  console.log(`[council] Rendering 5-section visual Day-Trading PDF Dossier & annotated chart PNG...`);
  const visual = await renderCouncilVisualArtifacts({
    report,
    snapshot: winningSnapshot,
    scanSummary: summary,
    outputDir: path.join(cwd, "data", "council"),
    siteUrl,
  });
  if (visual.ok) {
    console.log(
      `[council] Visual dossier ready: PDF=${visual.pdfPath} (${visual.pdfBytes} bytes)${visual.chartPngPath ? ` · Chart=${visual.chartPngPath} (${visual.chartPngBytes} bytes)` : ""}`,
    );
  } else {
    console.warn(`[council] PDF render warning: ${visual.error}`);
  }

  const reason = report.paperReview.blocked ?? rejection(report, matchedItem) ??
    (active((await readPerformance())?.rows??[],proposed.symbol,Date.now()) ? "Another alert is pending or open for this pair" : null);
  report.paperReview.blocked = reason ?? (visual.ok && visual.pdfPath ? null : "PDF generation failed");
  if (reason) console.warn("[paper] Suppressed alert:", reason);
  if (!noNotify && !reason && visual.ok && visual.pdfPath) {
    report.delivery = await dispatchCouncilNotifications(report, {
      siteUrl,
      pdfPath: visual.pdfPath,
      chartImagePath: visual.chartPngPath,
    });
  } else {
    report.delivery = {
      slack: { status: "skipped", pdfPath: visual.pdfPath, chartPath: visual.chartPngPath },
      email: { target: emailTarget ? "configured" : "", status: "skipped" },
    };
  }

  const paths = saveCouncilArtifacts(report, siteUrl);
  if (!noNotify && !forceFixture) {
    await track().catch(() => {
      console.error("[tracker] Update failed. Run npm run track to retry.");
      process.exitCode = 1;
    });
  }
  if (report.delivery.slack.status === "sent" && !report.delivery.slack.pdfUploaded) {
    console.error("[paper] Slack did not confirm the PDF upload. Local archive:", visual.pdfPath);
    process.exitCode = 1;
  }
  console.log(`\n=== TAPE & CHALK 3-MODEL DAY-TRADING COUNCIL COMPLETE ===`);
  console.log(
    `Recommended Pair: ${report.consensus.recommendedPair.symbol} (${report.consensus.recommendedPair.name}) — ${report.consensus.recommendedPair.direction}`,
  );
  console.log(
    `Consensus: ${report.consensus.reached ? `AGREED (${report.consensus.agreeingCount}/${report.consensus.participatingCount} in ${report.consensus.roundsUsed} rounds)` : `SPLIT (${report.consensus.agreeingCount}/${report.consensus.participatingCount})`}`,
  );
  console.log(`Combined 3-Model Confidence: ${report.consensus.combinedConfidence}%`);
  for (const s of report.seats) {
    console.log(
      `  - ${s.family} (${s.modelReported}): ${s.confidence}% -> ${s.finalPick.symbol} ${s.finalPick.direction}`,
    );
  }
  console.log(
    `Entry ${report.consensus.recommendedPair.entryZone} | Stop ${report.consensus.recommendedPair.invalidationLevel} | Targets ${report.consensus.recommendedPair.targetZone} | R:R ${report.consensus.recommendedPair.riskRewardEstimate}`,
  );
  console.log(
    `Modifications captured: ${report.consensus.modificationsApplied.length}`,
  );
  console.log(
    `Slack Delivery: ${report.delivery.slack.status} (pdfUploaded=${Boolean(report.delivery.slack.pdfUploaded)}${report.delivery.slack.pdfFileId ? `, pdfFileId=${report.delivery.slack.pdfFileId}` : ""})${report.delivery.slack.error ? ` [${report.delivery.slack.error}]` : ""}`,
  );
  console.log(`Email Delivery: ${report.delivery.email.status}`);
  console.log(
    `Saved artifacts:\n  JSON:  ${paths.jsonPath}\n  Slack: ${paths.slackJsonPath}\n  MD:    ${paths.slackMdPath}\n  Email: ${paths.emailHtmlPath}${visual.pdfPath ? `\n  PDF:   ${visual.pdfPath}` : ""}${visual.chartPngPath ? `\n  Chart: ${visual.chartPngPath}` : ""}`,
  );
}

main().catch((err) => {
  console.error("[council] Fatal error:", err);
  process.exit(1);
});
