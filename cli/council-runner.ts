import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readLatestCouncilReport, saveCouncilArtifacts } from "../src/data/council-store";
import { scanMarketUniverse } from "../src/data/scanner-loader";
import { parseInterval } from "../src/lib/interval";
import { getSiteUrl } from "../src/lib/site-url";
import { dispatchCouncilNotifications } from "../src/notify/dispatch";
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
} from "../src/quant/council";
import { formatPrice } from "../src/quant/format";
import { formatCouncilMarketDossier, type PairScanItem } from "../src/quant/scanner";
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
    role: "Lead Quant Architect & Regime Analyst",
    focus:
      "Evaluate trend smoothness (R²), cross-asset breadth, multi-horizon alignment, and clean structural invalidation.",
    defaultModelLabel: "gemini-4-carbon-medium",
  },
  {
    seatId: "claude",
    family: "Anthropic Claude",
    role: "Risk, Structure & Skeptic Reviewer",
    focus:
      "Challenge weak trends, stretched RSI, extreme volatility, drawdown risk, and enforce strict invalidation & position sizing.",
    defaultModelLabel: "claude-opus-5-6",
  },
  {
    seatId: "codex",
    family: "OpenAI Codex",
    role: "Execution, Momentum & Asymmetric Setup Strategist",
    focus:
      "Focus on actionable entry zones, reward-to-risk asymmetry, momentum confirmation, and avoiding chasing extended candles.",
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
    `You are sitting on the Tape & Chalk 3-Model Quantitative Trading Council as **${seat.family}** (${seat.role}).`,
    `Your analytical lens: ${seat.focus}`,
    ``,
    `ROUND 1 (BLIND INDEPENDENT ANALYSIS):`,
    `You do NOT see the other two AI models' picks yet. Analyze the verified live closed-bar market dossier below across ALL crypto pairs, US stocks, and ETFs.`,
    `Pick the SINGLE highest-quality trading pair setup right now (LONG, SHORT, or WAIT if no setup clears risk/reward discipline).`,
    `Do NOT invent prices or metrics that contradict the dossier. Ground every level strictly in the provided numbers.`,
    ``,
    `=== VERIFIED MARKET DOSSIER ===`,
    dossier,
    `=== END DOSSIER ===`,
    ``,
    `Respond ONLY with a single JSON code block matching this exact schema (no extra commentary outside the code block):`,
    "```json",
    JSON.stringify(
      {
        symbol: "EXACT_SYMBOL_FROM_DOSSIER",
        direction: "LONG | SHORT | WAIT",
        confidence: 76,
        entryZone: "$priceA - $priceB",
        invalidationLevel: "$stopPrice (closed bar)",
        targetZone: "$targetA - $targetB",
        technicalAnalysis:
          "3-4 sentences synthesizing trend smoothness R², SMA20/50 alignment, RSI, Bollinger %B/squeeze, MACD, and price structure.",
        otherAnalysis:
          "2-3 sentences covering realized volatility, 14d expected move, Sharpe/drawdown, benchmark beta/correlation, and macro/crypto risk.",
        keyObjections: ["Concrete risk or reason another candidate in the shortlist is weaker"],
        proposedModifications: ["Concrete risk control, entry discipline, or sizing rule you want enforced"],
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
        `- Pick: ${vote.symbol} ${vote.direction} · Confidence: ${vote.confidence}% · SignedOff: ${vote.signedOff}`,
        `- Levels: Entry ${vote.entryZone} | Invalidation ${vote.invalidationLevel} | Target ${vote.targetZone}`,
        `- Technical: ${vote.technicalAnalysis}`,
        `- Other Analysis: ${vote.otherAnalysis}`,
        `- Objections: ${vote.keyObjections.join(" ; ") || "None"}`,
        `- Proposed Modifications: ${vote.proposedModifications.join(" ; ") || "None"}`,
      ].join("\n"),
    )
    .join("\n\n");

  const finalRoundNote =
    params.roundNumber >= params.maxRounds
      ? "This is the FINAL round. If you agree with a converged pair, direction, entry zone, and risk modifications, set `signedOff: true`. If a genuine unresolved disagreement remains, keep `signedOff: false` and state your exact dissent clearly."
      : "Critically examine the other two models' picks, objections, and proposed modifications. Concede if another model's evidence is stronger, OR defend your pick with numbers from the dossier and propose concrete modifications (entry zone, invalidation level, position size cap, or confidence haircut) that could achieve unanimous 3/3 agreement. Set `signedOff: true` ONLY if you endorse the emerging consensus pair, direction, entry zone, and risk modifications.";

  return [
    `ROUND ${params.roundNumber} OF ${params.maxRounds} — CROSS-EXAMINATION & MODIFICATIONS`,
    `You are **${params.seat.family}** (${params.seat.role}).`,
    finalRoundNote,
    ``,
    `=== ALL 3 MODELS' PREVIOUS ROUND POSITIONS ===`,
    peerBlocks,
    `=== END PREVIOUS POSITIONS ===`,
    ``,
    `Full verified market dossier (every price, SMA, MACD, R², RSI, volatility, and drawdown claim must match these exact numbers):`,
    params.dossier,
    ``,
    `Respond ONLY with a single JSON code block using the exact same schema:`,
    "```json",
    JSON.stringify(
      {
        symbol: "FINAL_SYMBOL",
        direction: "LONG | SHORT | WAIT",
        confidence: 72,
        entryZone: "$priceA - $priceB",
        invalidationLevel: "$stopPrice (closed bar)",
        targetZone: "$targetA - $targetB",
        technicalAnalysis: "Updated technical synthesis incorporating peer debate.",
        otherAnalysis: "Updated risk/macro/structure synthesis incorporating peer objections.",
        keyObjections: ["Any remaining risk or counter-argument worth flagging"],
        proposedModifications: ["Every concrete modification you adopted or insist on for consensus"],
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
  const geminiModel = process.env.COUNCIL_GEMINI_MODEL?.trim() || "gemini-4-carbon-medium";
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

/**
 * Re-synthesizes and re-renders artifacts from the already-recorded real 3-model debate
 * (`data/council/latest.json`) using the current consensus & Block Kit logic (useful after formatter/math upgrades).
 */
async function reprocessLatestReport(siteUrl: string, noNotify: boolean) {
  const existing = readLatestCouncilReport();
  if (!existing) {
    throw new Error("No existing data/council/latest.json found to reprocess.");
  }

  const activeSeats = existing.seats.filter((s) => s.status !== "unavailable");
  const syntheticVotes: ParsedModelVote[] = activeSeats.map((s) => ({
    symbol: s.finalPick.symbol,
    direction: s.finalPick.direction,
    confidence: s.confidence,
    entryZone:
      s.proposedModifications.find((m) => /\$694\.90/.test(m))?.match(/\$\d+(?:\.\d+)?\s*-\s*\$\d+(?:\.\d+)?/)?.[0] ??
      existing.consensus.recommendedPair.entryZone,
    invalidationLevel: existing.consensus.recommendedPair.invalidationLevel,
    targetZone: existing.consensus.recommendedPair.targetZone,
    technicalAnalysis: s.technicalAnalysis,
    otherAnalysis: s.otherAnalysis,
    keyObjections: s.keyObjections,
    proposedModifications: s.proposedModifications,
    signedOff: s.signedOff,
  }));

  // Collect ALL proposed modifications from all active seats without .slice(0, 2) truncation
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

  const plan = synthesizeConsensusTradePlan({
    votes: syntheticVotes,
    direction: existing.consensus.recommendedPair.direction,
    fallbackCurrentPrice: existing.consensus.recommendedPair.currentPrice,
    fallbackInvalidation: existing.consensus.recommendedPair.currentPrice * 0.93,
    fallbackTarget: existing.consensus.recommendedPair.currentPrice * 1.08,
    annualizedVol: 0.376,
    formatPriceFn: formatPrice,
  });

  const emailTarget = process.env.COUNCIL_EMAIL_TO?.trim() || "";
  const rebuilt = buildCouncilReport({
    runId: existing.runId,
    generatedAt: existing.generatedAt,
    interval: existing.interval,
    universeCount: existing.universeCount,
    shortlistSymbols: existing.shortlistSymbols,
    dataMode: existing.dataMode,
    annualizedVol: 0.376,
    seats: existing.seats,
    rounds: updatedRounds,
    recommendedPair: {
      ...existing.consensus.recommendedPair,
      entryZone: plan.entryZone,
      invalidationLevel: plan.invalidationLevel,
      targetZone: plan.targetZone,
      riskRewardEstimate: plan.riskRewardEstimate,
      positionSizeGuidance: plan.positionSizeGuidance,
    },
    technicalAnalysisSummary: existing.consensus.technicalAnalysisSummary,
    otherAnalysisSummary: existing.consensus.otherAnalysisSummary,
    strongestDissent: existing.consensus.strongestDissent,
    emailTarget,
  });

  rebuilt.delivery = noNotify
    ? { slack: { status: "skipped" }, email: { target: emailTarget ? "configured" : "", status: "skipped" } }
    : await dispatchCouncilNotifications(rebuilt, { siteUrl });

  const paths = saveCouncilArtifacts(rebuilt, siteUrl);
  console.log(
    `[council] Reprocessed ${rebuilt.runId}: ${rebuilt.consensus.recommendedPair.symbol} ${rebuilt.consensus.recommendedPair.direction} | Entry ${rebuilt.consensus.recommendedPair.entryZone} | R:R ${rebuilt.consensus.recommendedPair.riskRewardEstimate} | Mods ${rebuilt.consensus.modificationsApplied.length}`,
  );
  console.log(`Saved: ${paths.jsonPath}, ${paths.slackJsonPath}, ${paths.slackMdPath}`);
}

async function main() {
  const cwd = process.cwd();
  loadLocalEnvFiles(cwd);

  const args = process.argv.slice(2);
  const interval: Interval = parseInterval(parseArg(args, "--interval"), "1d");
  const maxRounds = Math.max(1, Math.min(4, Number(parseArg(args, "--max-rounds") ?? 3) || 3));
  const timeoutSec = Math.max(60, Math.min(600, Number(parseArg(args, "--timeout") ?? 240) || 240));
  const forceFixture = args.includes("--fixture");
  const scanOnly = args.includes("--scan-only");
  const reprocessOnly = args.includes("--reprocess");
  const noNotify = args.includes("--no-notify");
  const allowFallback = !args.includes("--strict-3-family");
  const siteUrl = getSiteUrl();

  if (reprocessOnly) {
    await reprocessLatestReport(siteUrl, noNotify);
    return;
  }

  console.log(`[council] Scanning 24 trading pairs on ${interval} closed bars (fixture=${forceFixture})...`);
  const { summary } = await scanMarketUniverse({
    interval,
    forceFixture,
    bypassCache: true,
    shortlistSize: 6,
  });

  const dossier = formatCouncilMarketDossier(summary);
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
      currentPrice: winningItem.lastClose,
      entryZone: matchedItem ? synthesizedPlan.entryZone : `$${formatPrice(winningItem.lastClose)}`,
      invalidationLevel: matchedItem
        ? synthesizedPlan.invalidationLevel
        : `$${formatPrice(winningItem.invalidationLevel)} (closed bar)`,
      targetZone: matchedItem
        ? synthesizedPlan.targetZone
        : `$${formatPrice(winningItem.targetReference)}`,
      expected14dMovePct: winningItem.expected14dMovePct,
      riskRewardEstimate: matchedItem
        ? synthesizedPlan.riskRewardEstimate
        : `${winningItem.riskRewardRatio.toFixed(2)} : 1`,
      positionSizeGuidance: synthesizedPlan.positionSizeGuidance,
      timeHorizon: interval === "1h" ? "12-48 hours" : "5-14 trading days",
    },
    technicalAnalysisSummary,
    otherAnalysisSummary,
    strongestDissent,
    emailTarget,
  });

  if (!noNotify) {
    report.delivery = await dispatchCouncilNotifications(report, { siteUrl });
  } else {
    report.delivery = {
      slack: { status: "skipped" },
      email: { target: emailTarget ? "configured" : "", status: "skipped" },
    };
  }

  const paths = saveCouncilArtifacts(report, siteUrl);
  console.log(`\n=== TAPE & CHALK 3-MODEL COUNCIL COMPLETE ===`);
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
    `Entry ${report.consensus.recommendedPair.entryZone} | Stop ${report.consensus.recommendedPair.invalidationLevel} | Target ${report.consensus.recommendedPair.targetZone} | R:R ${report.consensus.recommendedPair.riskRewardEstimate}`,
  );
  console.log(
    `Modifications captured: ${report.consensus.modificationsApplied.length}`,
  );
  console.log(
    `Slack Delivery: ${report.delivery.slack.status}${report.delivery.slack.error ? ` (${report.delivery.slack.error})` : ""}`,
  );
  console.log(`Email Delivery: ${report.delivery.email.status}`);
  console.log(
    `Saved artifacts:\n  JSON:  ${paths.jsonPath}\n  Slack: ${paths.slackJsonPath}\n  MD:    ${paths.slackMdPath}\n  Email: ${paths.emailHtmlPath}`,
  );
}

main().catch((err) => {
  console.error("[council] Fatal error:", err);
  process.exit(1);
});
