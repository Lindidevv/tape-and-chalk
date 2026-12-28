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
    version: "1.0",
    phase: "idle",
    turn: 0,
    targetMastery,
    difficultyBias: 0,
    focusSkillId: "trend-regime",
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
        text: "Welcome to the Socratic Chalk Bench (Jane Street pedagogy). I will test your reasoning on the live chart one question at a time — start with a 4-question diagnostic placement so I can map your levels (0–5), or jump straight into a subskill.",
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

function chooseNextSkill(state: TutorState, preferred?: SkillId): { skillId: SkillId; isSpacedReview: boolean } {
  // Spaced review interleaving: every 4th teaching question, re-test an earlier skill with level >= 1
  if (state.questionCounter > 0 && state.questionCounter % 4 === 0) {
    const reviewCandidates = SKILL_DEFINITIONS.map((d) => state.skills[d.id])
      .filter((s) => s.id !== state.focusSkillId && s.level >= 1)
      .sort((a, b) => a.lastTestedTurn - b.lastTestedTurn);
    if (reviewCandidates.length > 0) {
      return { skillId: reviewCandidates[0].id, isSpacedReview: true };
    }
  }
  if (preferred) return { skillId: preferred, isSpacedReview: false };

  // Focus lowest unmastered skill
  const current = state.skills[state.focusSkillId];
  if (current.level < state.targetMastery) {
    return { skillId: current.id, isSpacedReview: false };
  }
  const next = SKILL_DEFINITIONS.map((d) => state.skills[d.id])
    .filter((s) => s.level < state.targetMastery)
    .sort((a, b) => a.level - b.level)[0];
  return { skillId: next ? next.id : state.focusSkillId, isSpacedReview: false };
}

function spawnQuestion(
  state: TutorState,
  snapshot: AnalysisSnapshot,
  skillId: SkillId,
  isDiagnostic: boolean,
  isSpacedReview: boolean,
): TutorState {
  const prog = state.skills[skillId];
  const diff = clampDifficulty((isDiagnostic ? 2 : prog.level + 1) + state.difficultyBias);
  const nextCounter = state.questionCounter + 1;
  const q = synthesizeQuestion({
    snapshot,
    skillId,
    difficulty: diff,
    variantIndex: nextCounter,
    isDiagnostic,
    isSpacedReview,
  });

  const prefix = isDiagnostic
    ? `[Diagnostic ${DIAGNOSTIC_ORDER.length - state.diagnosticRemaining.length + 1}/${DIAGNOSTIC_ORDER.length}] `
    : isSpacedReview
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

/**
 * Seam 6: Pure deterministic Jane Street Socratic Tutor reducer.
 * - Freezes question rubric to the snapshot at creation
 * - Runs 4-question diagnostic placement before teaching
 * - Enforces ONE question at a time
 * - Never lectures on first mistake (narrowing probe); reveals after 2 failed attempts + immediate re-test
 * - Promotes mastery ONLY after 2+ independent checks including >= 1 unprompted recall (capped at 4/5 auto; 5/5 with defense)
 * - Supports all commands: show progress, harder, easier, just tell me, save state, resume from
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
    return deserializeTutorState(event.serialized);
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
      messages: [
        ...state.messages,
        {
          id: makeMessageId(state.turn, state.messages.length),
          role: "tutor",
          kind: "feedback",
          text: "Starting diagnostic placement: I will ask 4 short probing questions on the live chart, one at a time, to place your starting levels. No lecturing until placement finishes.",
          timestamp: Date.now(),
        },
      ],
    };
    return spawnQuestion(nextState, snapshot, firstSkill, true, false);
  }

  if (event.type === "START_TEACHING") {
    const focus = event.focusSkillId ?? state.focusSkillId;
    const nextState: TutorState = {
      ...state,
      phase: "teaching",
      focusSkillId: focus,
    };
    return spawnQuestion(nextState, snapshot, focus, false, false);
  }

  if (event.type === "SELECT_FOCUS") {
    const nextState: TutorState = {
      ...state,
      phase: "teaching",
      focusSkillId: event.skillId,
    };
    return spawnQuestion(nextState, snapshot, event.skillId, false, false);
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
        text: "Difficulty raised. Next probes will push edge cases and adversarial framing.",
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
        text: "Difficulty lowered. We will tighten the intuition step by step.",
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
      // Override Socratic mode for this question ONLY; record as assisted (zero mastery gain!)
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "reveal",
        text: `Direct answer (assisted — does not count toward level-up): ${q.explanation}`,
        timestamp: Date.now(),
      });
      const next = chooseNextSkill(state, q.skillId);
      return spawnQuestion(state, snapshot, next.skillId, false, next.isSpacedReview);
    }

    return state;
  }

  if (event.type === "SUBMIT_DEFENSE") {
    const q = state.activeQuestion;
    if (!q) return state;
    state.messages.push({
      id: makeMessageId(state.turn, state.messages.length),
      role: "learner",
      kind: "answer",
      text: event.defense,
      timestamp: Date.now(),
    });
    const skill = state.skills[q.skillId];
    const substantial = event.defense.trim().length >= 20;
    if (substantial && skill.level === 4 && state.targetMastery === 5) {
      skill.level = 5;
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "feedback",
        text: `Defense held under pressure. ${skill.label} promoted to 5/5 (can teach / handle edge cases).`,
        timestamp: Date.now(),
      });
    } else {
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "feedback",
        text: substantial
          ? "Solid defense under pressure. Moving to the next probe."
          : "That was brief — try to name the exact mechanism next time. Moving to the next probe.",
        timestamp: Date.now(),
      });
    }
    state.awaitingDevilsAdvocate = false;
    const next = chooseNextSkill(state);
    return spawnQuestion(state, snapshot, next.skillId, false, next.isSpacedReview);
  }

  if (event.type === "SUBMIT_ANSWER") {
    const q = state.activeQuestion;
    if (!q) return state;

    const picked = q.options.find((o) => o.id === event.optionId);
    const answerText = picked
      ? `${picked.label}${event.reasoning ? ` — Reasoning: ${event.reasoning}` : ""}`
      : event.reasoning ?? "(no selection)";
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

    // Diagnostic placement mode: record without teaching until all 4 done
    if (state.phase === "diagnostic") {
      state.diagnosticCorrectBySkill[q.skillId] = isCorrectOption;
      // Place starting level conservatively (2 if right on diagnostic, 1 if wrong — never gift 4/5 from 1 question)
      skill.level = isCorrectOption ? 2 : 1;
      const nextRemaining = state.diagnosticRemaining.slice(1);
      state.diagnosticRemaining = nextRemaining;

      if (nextRemaining.length > 0) {
        return spawnQuestion(state, snapshot, nextRemaining[0], true, false);
      }

      // Diagnostic finished: seed untested skills at level 1 if avg >= 50%, else 0
      const rightCount = Object.values(state.diagnosticCorrectBySkill).filter(Boolean).length;
      for (const def of SKILL_DEFINITIONS) {
        if (!(def.id in state.diagnosticCorrectBySkill)) {
          state.skills[def.id].level = rightCount >= 3 ? 1 : 0;
        }
      }
      const weakest = SKILL_DEFINITIONS.map((d) => state.skills[d.id]).sort(
        (a, b) => a.level - b.level,
      )[0];
      state.phase = "teaching";
      state.focusSkillId = weakest.id;
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "map",
        text: `Diagnostic complete (${rightCount}/4). Here is your initial skill map — starting with ${weakest.label}:\n\n${renderAsciiSkillMap(state)}`,
        timestamp: Date.now(),
      });
      return spawnQuestion(state, snapshot, weakest.id, false, false);
    }

    // Teaching mode — strict Jane Street evaluation rules
    if (!isCorrectOption) {
      // Failed spaced review lowers level by 1 (minimum 0)
      if (q.isSpacedReview && skill.level > 0) {
        skill.level = (skill.level - 1) as MasteryLevel;
        skill.independentChecks = 0;
        skill.unpromptedRecalls = 0;
      }

      const nextAttempts = state.attemptsOnCurrent + 1;
      state.attemptsOnCurrent = nextAttempts;

      // First wrong attempt: DO NOT give the answer; ask a narrowing Socratic probe!
      if (nextAttempts < 2) {
        const probe =
          picked?.misconceptionProbe ??
          "Not quite — look closely at the formula and ask what assumption in your answer contradicts the evidence on the chart. Try again.";
        state.messages.push({
          id: makeMessageId(state.turn, state.messages.length),
          role: "tutor",
          kind: "probe",
          text: probe,
          timestamp: Date.now(),
        });
        return state;
      }

      // After 2 failed attempts: explain concisely and IMMEDIATELY re-test the same skill from a new angle
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "reveal",
        text: `Two misses — here is the mechanism: ${q.explanation} Now let's re-test this concept from another angle.`,
        timestamp: Date.now(),
      });
      return spawnQuestion(state, snapshot, q.skillId, false, false);
    }

    // Correct answer! Check independent demonstration + unprompted recall gate
    const countsAsIndependent = state.attemptsOnCurrent === 0;
    const isRecall = Boolean(event.isUnpromptedRecall || q.isSpacedReview);

    if (countsAsIndependent) {
      skill.independentChecks += 1;
      if (isRecall) skill.unpromptedRecalls += 1;
    }

    let promoted = false;
    // Strict Jane Street rule: 2+ independent checks including >= 1 unprompted recall; auto-cap at 4/5
    if (skill.level < 4 && skill.independentChecks >= 2 && skill.unpromptedRecalls >= 1) {
      skill.level = (skill.level + 1) as MasteryLevel;
      skill.independentChecks = 0;
      skill.unpromptedRecalls = 0;
      promoted = true;
    }

    if (promoted) {
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "map",
        text: `Earned level up: ${skill.label} → ${skill.level}/5.\n\n${renderAsciiSkillMap(state)}`,
        timestamp: Date.now(),
      });
    } else if (countsAsIndependent) {
      const needRecall = skill.unpromptedRecalls === 0;
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "feedback",
        text: needRecall
          ? `Accurate reasoning (${skill.independentChecks}/2 independent checks; needs an unprompted recall/spaced review check to level up).`
          : `Accurate reasoning (${skill.independentChecks}/2 independent checks at level ${skill.level}).`,
        timestamp: Date.now(),
      });
    } else {
      state.messages.push({
        id: makeMessageId(state.turn, state.messages.length),
        role: "tutor",
        kind: "feedback",
        text: "Right after the hint — since it took a second attempt, it does not count as an unassisted check yet. Let's reinforce it.",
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

    // Occasionally trigger devil's advocate probe (every 3rd clean hit)
    if (countsAsIndependent && !promoted && state.questionCounter % 3 === 0) {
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

    const next = chooseNextSkill(state);
    return spawnQuestion(state, snapshot, next.skillId, false, next.isSpacedReview);
  }

  return state;
}

export function serializeTutorState(state: TutorState): string {
  const compact = {
    v: state.version,
    phase: state.phase,
    turn: state.turn,
    targetMastery: state.targetMastery,
    difficultyBias: state.difficultyBias,
    focusSkillId: state.focusSkillId,
    diagnosticRemaining: state.diagnosticRemaining,
    diagnosticCorrectBySkill: state.diagnosticCorrectBySkill,
    skills: state.skills,
    activeQuestion: state.activeQuestion,
    attemptsOnCurrent: state.attemptsOnCurrent,
    awaitingDevilsAdvocate: state.awaitingDevilsAdvocate,
    questionCounter: state.questionCounter,
  };
  return `TAPE_CHALK_STATE::${Buffer.from(JSON.stringify(compact), "utf8").toString("base64")}`;
}

export function deserializeTutorState(serialized: string): TutorState {
  const trimmed = serialized.trim().replace(/^resume\s+from:\s*/i, "");
  const raw = trimmed.startsWith("TAPE_CHALK_STATE::")
    ? Buffer.from(trimmed.slice("TAPE_CHALK_STATE::".length), "base64").toString("utf8")
    : trimmed;
  const parsed = JSON.parse(raw);
  const base = createInitialTutorState(parsed.targetMastery === 5 ? 5 : 4);
  return {
    ...base,
    phase: parsed.phase ?? "teaching",
    turn: parsed.turn ?? 0,
    difficultyBias: parsed.difficultyBias ?? 0,
    focusSkillId: parsed.focusSkillId ?? "trend-regime",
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
