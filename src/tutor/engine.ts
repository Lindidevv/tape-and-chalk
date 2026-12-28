import type { AnalysisSnapshot } from "../quant/types";
import { synthesizeQuestion } from "./questions";
import type {
  MasteryLevel,
  SkillId,
  SkillProgress,
  TutorEvent,
  TutorState,
} from "./types";

export const SKILL_DEFINITIONS: Array<{
  id: SkillId;
  label: string;
  repoOrigin: SkillProgress["repoOrigin"];
}> = [
  { id: "kbar-price-action", label: "Candle Geometry (Alpha158)", repoOrigin: "Qlib" },
  { id: "trend-regime", label: "Trend Linearity (BETA/RSQR/RESI)", repoOrigin: "Qlib" },
  { id: "momentum-oscillators", label: "Wilder RSI & MACD Dynamics", repoOrigin: "GS-Quant" },
  { id: "volatility-bands", label: "Bollinger & Volatility Cones", repoOrigin: "JPMorgan" },
  { id: "volume-confirmation", label: "Price-Volume Flow (CORR/CORD)", repoOrigin: "Qlib" },
  { id: "risk-drawdown", label: "Drawdown, Recovery & Beta", repoOrigin: "GS-Quant" },
  { id: "factor-backtesting", label: "Lookahead & Backtest Rigor", repoOrigin: "Composite" },
];

const DIAGNOSTIC_ORDER: SkillId[] = [
  "kbar-price-action",
  "trend-regime",
  "volatility-bands",
  "factor-backtesting",
];

function clampDifficulty(n: number): 1 | 2 | 3 | 4 | 5 {
  return Math.max(1, Math.min(5, Math.round(n))) as 1 | 2 | 3 | 4 | 5;
}

function makeMessageId(turn: number, idx: number): string {
  return `msg-${turn}-${idx}`;
}

export function createInitialTutorState(targetMastery: 4 | 5 = 4): TutorState {
  const skills = {} as Record<SkillId, SkillProgress>;
  for (const def of SKILL_DEFINITIONS) {
    skills[def.id] = {
      id: def.id,
      label: def.label,
      repoOrigin: def.repoOrigin,
      level: 0,
      independentChecks: 0,
      unpromptedRecalls: 0,
      attempts: 0,
      lastTestedTurn: -1,
    };
  }

  return {
    version: "1.1",
    phase: "idle",
    turn: 0,
    targetMastery,
    difficultyBias: 0,
    focusSkillId: "trend-regime",
    pendingRecallSkillId: null,
    interveningTurnsUntilRecall: 0,
    diagnosticRemaining: [...DIAGNOSTIC_ORDER],
    diagnosticCorrectBySkill: {},
    skills,
    activeQuestion: null,
    attemptsOnCurrent: 0,
    awaitingDevilsAdvocate: false,
    questionCounter: 0,
    askedQuestionIds: [],
    messages: [
      {
        id: "msg-0-0",
        role: "tutor",
        kind: "feedback",
        text: "Welcome to the Socratic Chalk Bench (Jane Street pedagogy). I will test your reasoning on the live chart one question at a time. Start with a 4-question diagnostic placement to map your levels (0 to 5, automatic grading capped at 4/5), or pick any subskill directly.",
        timestamp: 0,
      },
    ],
  };
}

/** Exact Jane Street `SKILL.md` ASCII skill-map renderer (U+2588 / U+2591 bars). */
export function renderAsciiSkillMap(state: TutorState): string {
  const list = SKILL_DEFINITIONS.map((d) => state.skills[d.id]);
  const totalLevels = list.reduce((acc, s) => acc + s.level, 0);
  const maxLevels = list.length * 5;
  const pct = Math.round((totalLevels / maxLevels) * 100);
  const overallFilled = Math.round((pct / 100) * 10);
  const overallBar = "█".repeat(overallFilled) + "░".repeat(10 - overallFilled);

  const lines: string[] = [
    `Topic: Technical & Quantitative Analysis      overall: ${overallBar} ${pct}%`,
    "-------------------------------------------------------------------------",
  ];

  for (const s of list) {
    const filled = s.level * 2;
    const bar = "█".repeat(filled) + "░".repeat(10 - filled);
    const label = s.label.padEnd(34, " ");
    const tag =
      s.level >= state.targetMastery
        ? "★ independent"
        : s.id === state.focusSkillId
          ? "← current focus"
          : "";
    lines.push(`${label} [${bar}]  ${s.level}/5  ${tag}`.trimEnd());
  }
  return lines.join("\n");
}

function chooseInterveningSkill(state: TutorState, excludeId: SkillId): SkillId {
  const others = SKILL_DEFINITIONS.map((d) => state.skills[d.id])
    .filter((s) => s.id !== excludeId)
    .sort((a, b) => a.lastTestedTurn - b.lastTestedTurn);
  return others[0]?.id ?? excludeId;
}

/**
 * TUTOR-01 fix: Schedules genuine delayed unprompted-recall checks for ANY skill
 * (including level 0 and focusSkillId!) after an intervening question on a different skill,
 * so promotion never depends on a test-only caller flag.
 */
function chooseNextQuestionPlan(
  state: TutorState,
  preferred?: SkillId,
): { skillId: SkillId; isSpacedReview: boolean; isUnpromptedRecall: boolean; nextPending: SkillId | null; nextDelay: number } {
  // 1. If a delayed unprompted recall is now due (intervening question already completed!), deliver it!
  if (state.pendingRecallSkillId && state.interveningTurnsUntilRecall <= 0) {
    const recallSkill = state.pendingRecallSkillId;
    return {
      skillId: recallSkill,
      isSpacedReview: state.skills[recallSkill].level >= 1,
      isUnpromptedRecall: true,
      nextPending: null,
      nextDelay: 0,
    };
  }

  // 2. If a delayed recall is queued and needs 1 intervening skill first, pick another skill!
  if (state.pendingRecallSkillId && state.interveningTurnsUntilRecall > 0) {
    const intervening = chooseInterveningSkill(state, state.pendingRecallSkillId);
    return {
      skillId: intervening,
      isSpacedReview: false,
      isUnpromptedRecall: false,
      nextPending: state.pendingRecallSkillId,
      nextDelay: state.interveningTurnsUntilRecall - 1,
    };
  }

  // 3. Periodic spaced review of earlier learned skills
  if (state.questionCounter > 0 && state.questionCounter % 5 === 0) {
    const reviewCandidates = SKILL_DEFINITIONS.map((d) => state.skills[d.id])
      .filter((s) => s.id !== state.focusSkillId && s.level >= 1)
      .sort((a, b) => a.lastTestedTurn - b.lastTestedTurn);
    if (reviewCandidates.length > 0) {
      return {
        skillId: reviewCandidates[0].id,
        isSpacedReview: true,
        isUnpromptedRecall: true,
        nextPending: null,
        nextDelay: 0,
      };
    }
  }

  if (preferred) {
    return {
      skillId: preferred,
      isSpacedReview: false,
      isUnpromptedRecall: false,
      nextPending: null,
      nextDelay: 0,
    };
  }

  const current = state.skills[state.focusSkillId];
  if (current.level < state.targetMastery) {
    return {
      skillId: current.id,
      isSpacedReview: false,
      isUnpromptedRecall: false,
      nextPending: null,
      nextDelay: 0,
    };
  }

  const next = SKILL_DEFINITIONS.map((d) => state.skills[d.id])
    .filter((s) => s.level < state.targetMastery)
    .sort((a, b) => a.level - b.level)[0];
  return {
    skillId: next ? next.id : state.focusSkillId,
    isSpacedReview: false,
    isUnpromptedRecall: false,
    nextPending: null,
    nextDelay: 0,
  };
}

function spawnQuestion(
  state: TutorState,
  snapshot: AnalysisSnapshot,
  skillId: SkillId,
  opts: {
    isDiagnostic: boolean;
    isSpacedReview: boolean;
    isUnpromptedRecall: boolean;
    avoidVariantKey?: number;
  },
): TutorState {
  const prog = state.skills[skillId];
  const diff = clampDifficulty((opts.isDiagnostic ? 2 : prog.level + 1) + state.difficultyBias);
  const nextCounter = state.questionCounter + 1;
  // R2-TUTOR-01 fix: Always default avoided variant to lastVariantKey so consecutive questions on any skill
  // (including delayed unprompted recall after an intervening skill!) always rotate to a fresh variant!
  const avoidKey = opts.avoidVariantKey ?? prog.lastVariantKey;
  let variantKey = nextCounter % 2;
  if (avoidKey !== undefined && variantKey === avoidKey % 2) {
    variantKey = (avoidKey + 1) % 2;
  }

  const q = synthesizeQuestion({
    snapshot,
    skillId,
    difficulty: diff,
    variantKey,
    isDiagnostic: opts.isDiagnostic,
    isSpacedReview: opts.isSpacedReview,
    isUnpromptedRecall: opts.isUnpromptedRecall,
  });

  state.skills[skillId].lastVariantKey = variantKey;

  const prefix = opts.isDiagnostic
    ? `[Diagnostic ${DIAGNOSTIC_ORDER.length - state.diagnosticRemaining.length + 1}/${DIAGNOSTIC_ORDER.length}] `
    : opts.isUnpromptedRecall
      ? "[Unprompted Recall] "
      : opts.isSpacedReview
        ? "[Spaced Review] "
        : "";

  return {
    ...state,
    questionCounter: nextCounter,
    activeQuestion: q,
    attemptsOnCurrent: 0,
    awaitingDevilsAdvocate: false,
    askedQuestionIds: [...state.askedQuestionIds, q.id],
    messages: [
      ...state.messages,
      {
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "question",
        text: `${prefix}${q.prompt}`,
        timestamp: Date.now(),
      },
    ],
  };
}

function isMastered(state: TutorState): boolean {
  return SKILL_DEFINITIONS.every((d) => state.skills[d.id].level >= state.targetMastery);
}

function advanceDiagnosticOrStartTeaching(state: TutorState, snapshot: AnalysisSnapshot): TutorState {
  const nextRemaining = state.diagnosticRemaining.slice(1);
  state.diagnosticRemaining = nextRemaining;

  if (nextRemaining.length > 0) {
    return spawnQuestion(state, snapshot, nextRemaining[0], {
      isDiagnostic: true,
      isSpacedReview: false,
      isUnpromptedRecall: false,
    });
  }

  const rightCount = Object.values(state.diagnosticCorrectBySkill).filter(Boolean).length;
  for (const def of SKILL_DEFINITIONS) {
    if (!(def.id in state.diagnosticCorrectBySkill)) {
      state.skills[def.id].level = rightCount >= 3 ? 1 : 0;
    }
  }
  const weakest = SKILL_DEFINITIONS.map((d) => state.skills[d.id]).sort((a, b) => a.level - b.level)[0];
  state.phase = "teaching";
  state.focusSkillId = weakest.id;
  state.messages.push({
    id: makeMessageId(state.turn, state.messages.length),
    role: "tutor",
    kind: "map",
    text: `Diagnostic complete (${rightCount}/4). Here is your initial skill map, starting with ${weakest.label}:\n\n${renderAsciiSkillMap(state)}`,
    timestamp: Date.now(),
  });
  return spawnQuestion(state, snapshot, weakest.id, {
    isDiagnostic: false,
    isSpacedReview: false,
    isUnpromptedRecall: false,
  });
}

/**
 * Seam 6: Pure deterministic Jane Street Socratic Tutor reducer.
 */
export function transitionTutor(
  prevState: TutorState,
  event: TutorEvent,
  snapshot: AnalysisSnapshot,
): TutorState {
  const state: TutorState = {
    ...prevState,
    turn: prevState.turn + 1,
    skills: Object.fromEntries(
      Object.entries(prevState.skills).map(([k, v]) => [k, { ...v }]),
    ) as Record<SkillId, SkillProgress>,
    messages: [...prevState.messages],
  };

  if (event.type === "RESUME_STATE") {
    const restored = deserializeTutorState(event.serialized);
    // R2-TUTOR-02 fix: Respawn restored.activeQuestion.skillId while preserving diagnostic/review/recall flags!
    if (restored.activeQuestion && restored.activeQuestion.snapshotId !== snapshot.id) {
      const prevQ = restored.activeQuestion;
      restored.messages.push({
        id: makeMessageId(restored.turn + 1, restored.messages.length),
        role: "tutor",
        kind: "feedback",
        text: `Chart snapshot changed (${prevQ.symbol} to ${snapshot.instrument.symbol}). Preserved your skill levels and refreshed the active question against the current frozen snapshot.`,
        timestamp: Date.now(),
      });
      return spawnQuestion(restored, snapshot, prevQ.skillId, {
        isDiagnostic: prevQ.isDiagnostic || restored.phase === "diagnostic",
        isSpacedReview: prevQ.isSpacedReview,
        isUnpromptedRecall: prevQ.isUnpromptedRecall,
      });
    }
    return restored;
  }

  if (event.type === "SYNC_SNAPSHOT") {
    if (state.activeQuestion && state.activeQuestion.snapshotId !== snapshot.id) {
      return spawnQuestion(state, snapshot, state.activeQuestion.skillId, {
        isDiagnostic: state.phase === "diagnostic",
        isSpacedReview: state.activeQuestion.isSpacedReview,
        isUnpromptedRecall: state.activeQuestion.isUnpromptedRecall,
      });
    }
    return state;
  }

  if (event.type === "START_DIAGNOSTIC") {
    const remaining = [...DIAGNOSTIC_ORDER];
    const firstSkill = remaining[0];
    const nextState: TutorState = {
      ...state,
      phase: "diagnostic",
      diagnosticRemaining: remaining,
      diagnosticCorrectBySkill: {},
      focusSkillId: firstSkill,
      pendingRecallSkillId: null,
      interveningTurnsUntilRecall: 0,
      messages: [
        ...state.messages,
        {
          id: makeMessageId(state.turn, state.messages.length),
          role: "tutor",
          kind: "feedback",
          text: "Starting diagnostic placement: I will ask 4 probing questions on the live chart, one at a time, to place your starting levels. No lecturing until placement finishes.",
          timestamp: Date.now(),
        },
      ],
    };
    return spawnQuestion(nextState, snapshot, firstSkill, {
      isDiagnostic: true,
      isSpacedReview: false,
      isUnpromptedRecall: false,
    });
  }

  if (event.type === "START_TEACHING") {
    const focus = event.focusSkillId ?? state.focusSkillId;
    const nextState: TutorState = {
      ...state,
      phase: "teaching",
      focusSkillId: focus,
    };
    return spawnQuestion(nextState, snapshot, focus, {
      isDiagnostic: false,
      isSpacedReview: false,
      isUnpromptedRecall: false,
    });
  }

  if (event.type === "SELECT_FOCUS") {
    const nextState: TutorState = {
      ...state,
      phase: "teaching",
      focusSkillId: event.skillId,
      pendingRecallSkillId: null,
      interveningTurnsUntilRecall: 0,
    };
    return spawnQuestion(nextState, snapshot, event.skillId, {
      isDiagnostic: false,
      isSpacedReview: false,
      isUnpromptedRecall: false,
    });
  }

  if (event.type === "COMMAND") {
    const cmd = event.command;
    state.messages.push({
      id: makeMessageId(state.turn, state.messages.length),
      role: "learner",
      kind: "command",
      text: cmd,
      timestamp: Date.now(),
    });

    if (cmd === "show progress") {
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "map",
        text: renderAsciiSkillMap(state),
        timestamp: Date.now(),
      });
      return state;
    }

    if (cmd === "harder") {
      state.difficultyBias = Math.min(1, state.difficultyBias + 1) as -1 | 0 | 1;
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "feedback",
        text: "Difficulty raised. Subsequent probes include deeper analytical edge cases.",
        timestamp: Date.now(),
      });
      return state;
    }

    if (cmd === "easier") {
      state.difficultyBias = Math.max(-1, state.difficultyBias - 1) as -1 | 0 | 1;
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "feedback",
        text: "Difficulty lowered. We will tighten core intuition step by step.",
        timestamp: Date.now(),
      });
      return state;
    }

    if (cmd === "save state") {
      const payload = serializeTutorState(state);
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "feedback",
        text: `Saved session block (paste into "resume from" later):\n${payload}`,
        timestamp: Date.now(),
      });
      return state;
    }

    if (cmd === "just tell me") {
      const q = state.activeQuestion;
      if (!q) return state;
      state.awaitingDevilsAdvocate = false;
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "reveal",
        text: `Direct answer (assisted, zero mastery credit): ${q.explanation}`,
        timestamp: Date.now(),
      });
      // TUTOR-05 fix: during diagnostic, record assisted lowest placement (0) and advance diagnostic!
      if (state.phase === "diagnostic") {
        state.diagnosticCorrectBySkill[q.skillId] = false;
        state.skills[q.skillId].level = 0;
        return advanceDiagnosticOrStartTeaching(state, snapshot);
      }
      const plan = chooseNextQuestionPlan(state, q.skillId);
      state.pendingRecallSkillId = plan.nextPending;
      state.interveningTurnsUntilRecall = plan.nextDelay;
      return spawnQuestion(state, snapshot, plan.skillId, {
        isDiagnostic: false,
        isSpacedReview: plan.isSpacedReview,
        isUnpromptedRecall: plan.isUnpromptedRecall,
        avoidVariantKey: q.variantKey,
      });
    }

    return state;
  }

  if (event.type === "SUBMIT_DEFENSE") {
    // TUTOR-02 fix: reject SUBMIT_DEFENSE if no devil's advocate challenge is pending
    if (!state.awaitingDevilsAdvocate || !state.activeQuestion) return state;
    const q = state.activeQuestion;
    state.messages.push({
      id: makeMessageId(state.turn, state.messages.length),
      role: "learner",
      kind: "answer",
      text: event.defense,
      timestamp: Date.now(),
    });
    const defenseLower = event.defense.toLowerCase();
    const matchedKeyword = q.requiredKeywords.some((kw) => defenseLower.includes(kw));
    const substantial = event.defense.trim().length >= 25 && matchedKeyword;
    state.messages.push({
      id: makeMessageId(state.turn, state.messages.length),
      role: "tutor",
      kind: "feedback",
      text: substantial
        ? "Defense held under pressure with concrete mechanism. Moving to the next probe."
        : "Your defense stayed high-level; name the exact formula or mechanism next time. Moving to the next probe.",
      timestamp: Date.now(),
    });
    state.awaitingDevilsAdvocate = false;
    const plan = chooseNextQuestionPlan(state);
    state.pendingRecallSkillId = plan.nextPending;
    state.interveningTurnsUntilRecall = plan.nextDelay;
    return spawnQuestion(state, snapshot, plan.skillId, {
      isDiagnostic: false,
      isSpacedReview: plan.isSpacedReview,
      isUnpromptedRecall: plan.isUnpromptedRecall,
      avoidVariantKey: plan.skillId === q.skillId ? q.variantKey : undefined,
    });
  }

  if (event.type === "SUBMIT_ANSWER") {
    // TUTOR-02 fix: reject SUBMIT_ANSWER while awaiting devil's advocate defense!
    if (state.awaitingDevilsAdvocate) return state;
    const q = state.activeQuestion;
    if (!q) return state;

    // TUTOR-06 fix: guard against snapshot mismatch
    if (q.snapshotId !== snapshot.id) {
      return spawnQuestion(state, snapshot, q.skillId, {
        isDiagnostic: state.phase === "diagnostic",
        isSpacedReview: q.isSpacedReview,
        isUnpromptedRecall: q.isUnpromptedRecall,
      });
    }

    const picked = q.options.find((o) => o.id === event.optionId);
    // R2-TUTOR-03 fix: Ignore unrecognized option IDs ungraded rather than penalizing typos!
    if (!picked) {
      return prevState;
    }
    const answerText = `${picked.label}${event.reasoning ? ` | Reasoning: ${event.reasoning}` : ""}`;
    state.messages.push({
      id: makeMessageId(state.turn, state.messages.length),
      role: "learner",
      kind: "answer",
      text: answerText,
      timestamp: Date.now(),
    });

    const isCorrectOption = event.optionId === q.correctOptionId;
    const skill = state.skills[q.skillId];
    skill.attempts += 1;
    skill.lastTestedTurn = state.turn;

    if (state.phase === "diagnostic") {
      state.diagnosticCorrectBySkill[q.skillId] = isCorrectOption;
      skill.level = isCorrectOption ? 2 : 1;
      return advanceDiagnosticOrStartTeaching(state, snapshot);
    }

    if (!isCorrectOption) {
      // R2-TUTOR-04 fix: Demote failed recall/review at most ONCE per question (on first miss only!)
      if (state.attemptsOnCurrent === 0 && (q.isSpacedReview || q.isUnpromptedRecall) && skill.level > 0) {
        skill.level = (skill.level - 1) as MasteryLevel;
        skill.independentChecks = 0;
        skill.unpromptedRecalls = 0;
      }

      const nextAttempts = state.attemptsOnCurrent + 1;
      state.attemptsOnCurrent = nextAttempts;

      if (nextAttempts < 2) {
        const probe =
          picked?.misconceptionProbe ??
          "Not quite: examine the formula and find which assumption in your answer contradicts the chart evidence. Try again.";
        state.messages.push({
          id: makeMessageId(state.turn, state.messages.length),
          role: "tutor",
          kind: "probe",
          text: probe,
          timestamp: Date.now(),
        });
        return state;
      }

      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "reveal",
        text: `Two misses. Mechanism: ${q.explanation} Now re-test this subskill from a different angle.`,
        timestamp: Date.now(),
      });
      // TUTOR-04 fix: strictly avoid repeating the just-revealed variant!
      return spawnQuestion(state, snapshot, q.skillId, {
        isDiagnostic: false,
        isSpacedReview: false,
        isUnpromptedRecall: false,
        avoidVariantKey: q.variantKey,
      });
    }

    // Correct answer! Derive unprompted recall strictly from the question itself (TUTOR-01 fix!)
    const countsAsIndependent = state.attemptsOnCurrent === 0;
    const isRecall = q.isUnpromptedRecall || q.isSpacedReview;

    if (countsAsIndependent) {
      skill.independentChecks += 1;
      if (isRecall) skill.unpromptedRecalls += 1;
    }

    let promoted = false;
    if (skill.level < 4 && skill.independentChecks >= 2 && skill.unpromptedRecalls >= 1) {
      skill.level = (skill.level + 1) as MasteryLevel;
      skill.independentChecks = 0;
      skill.unpromptedRecalls = 0;
      promoted = true;
    }

    // TUTOR-01 fix: When a skill earns its 1st independent check (at ANY level 0..3) without recall yet,
    // queue a delayed unprompted recall after 1 intervening question (without overwriting an already-due recall!)
    if (
      !state.pendingRecallSkillId &&
      countsAsIndependent &&
      !promoted &&
      skill.level < 4 &&
      skill.unpromptedRecalls === 0
    ) {
      state.pendingRecallSkillId = skill.id;
      state.interveningTurnsUntilRecall = 1;
    }

    if (promoted) {
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "map",
        text: `Earned level up: ${skill.label} -> ${skill.level}/5.\n\n${renderAsciiSkillMap(state)}`,
        timestamp: Date.now(),
      });
    } else if (countsAsIndependent) {
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "feedback",
        text:
          skill.unpromptedRecalls === 0
            ? `Accurate (${skill.independentChecks}/2 independent checks). I will interleave another topic, then test unprompted recall to earn the next level.`
            : `Accurate (${skill.independentChecks}/2 independent checks at level ${skill.level}).`,
        timestamp: Date.now(),
      });
    } else {
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "feedback",
        text: "Right after the hint. Because it took a second attempt, it does not count as an unassisted check yet.",
        timestamp: Date.now(),
      });
    }

    if (isMastered(state)) {
      state.phase = "mastered";
      state.activeQuestion = null;
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "map",
        text: `Mastery target (${state.targetMastery}/5 across all 7 subskills) achieved!\n\n${renderAsciiSkillMap(state)}`,
        timestamp: Date.now(),
      });
      return state;
    }

    // Devil's advocate check every 3rd clean non-recall question
    if (countsAsIndependent && !promoted && !isRecall && state.questionCounter % 3 === 0) {
      state.awaitingDevilsAdvocate = true;
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "devils-advocate",
        text: `Devil's advocate check: ${q.devilsAdvocatePrompt}`,
        timestamp: Date.now(),
      });
      return state;
    }

    const plan = chooseNextQuestionPlan(state);
    state.pendingRecallSkillId = plan.nextPending;
    state.interveningTurnsUntilRecall = plan.nextDelay;
    return spawnQuestion(state, snapshot, plan.skillId, {
      isDiagnostic: false,
      isSpacedReview: plan.isSpacedReview,
      isUnpromptedRecall: plan.isUnpromptedRecall,
      avoidVariantKey: plan.skillId === q.skillId ? q.variantKey : undefined,
    });
  }

  return state;
}

function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function decodeBase64Utf8(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function serializeTutorState(state: TutorState): string {
  const compact = {
    v: state.version,
    phase: state.phase,
    turn: state.turn,
    targetMastery: state.targetMastery,
    difficultyBias: state.difficultyBias,
    focusSkillId: state.focusSkillId,
    pendingRecallSkillId: state.pendingRecallSkillId,
    interveningTurnsUntilRecall: state.interveningTurnsUntilRecall,
    diagnosticRemaining: state.diagnosticRemaining,
    diagnosticCorrectBySkill: state.diagnosticCorrectBySkill,
    skills: state.skills,
    activeQuestion: state.activeQuestion,
    attemptsOnCurrent: state.attemptsOnCurrent,
    awaitingDevilsAdvocate: state.awaitingDevilsAdvocate,
    questionCounter: state.questionCounter,
  };
  return `TAPE_CHALK_STATE::${encodeBase64Utf8(JSON.stringify(compact))}`;
}

export function deserializeTutorState(serialized: string): TutorState {
  const trimmed = serialized.trim().replace(/^resume\s+from:\s*/i, "");
  const raw = trimmed.startsWith("TAPE_CHALK_STATE::")
    ? decodeBase64Utf8(trimmed.slice("TAPE_CHALK_STATE::".length))
    : trimmed;
  const parsed = JSON.parse(raw);
  const base = createInitialTutorState(parsed.targetMastery === 5 ? 5 : 4);
  return {
    ...base,
    phase: parsed.phase ?? "teaching",
    turn: parsed.turn ?? 0,
    difficultyBias: parsed.difficultyBias ?? 0,
    focusSkillId: parsed.focusSkillId ?? "trend-regime",
    pendingRecallSkillId: parsed.pendingRecallSkillId ?? null,
    interveningTurnsUntilRecall: parsed.interveningTurnsUntilRecall ?? 0,
    diagnosticRemaining: parsed.diagnosticRemaining ?? [],
    diagnosticCorrectBySkill: parsed.diagnosticCorrectBySkill ?? {},
    skills: parsed.skills ?? base.skills,
    activeQuestion: parsed.activeQuestion ?? null,
    attemptsOnCurrent: parsed.attemptsOnCurrent ?? 0,
    awaitingDevilsAdvocate: parsed.awaitingDevilsAdvocate ?? false,
    questionCounter: parsed.questionCounter ?? 0,
    messages: [
      {
        id: "msg-resume-0",
        role: "tutor",
        kind: "map",
        text: `Session restored.\n\n${renderAsciiSkillMap({ ...base, skills: parsed.skills ?? base.skills, focusSkillId: parsed.focusSkillId ?? "trend-regime" })}`,
        timestamp: Date.now(),
      },
      ...(parsed.activeQuestion
        ? [
            {
              id: "msg-resume-1",
              role: "tutor" as const,
              kind: "question" as const,
              text: parsed.activeQuestion.prompt,
              timestamp: Date.now(),
            },
          ]
        : []),
    ],
  };
}
