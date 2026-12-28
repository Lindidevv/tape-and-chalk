import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { analyzeMarket } from "../src/quant/engine.ts";
import {
  createInitialTutorState,
  transitionTutor,
  renderAsciiSkillMap,
  serializeTutorState,
  deserializeTutorState,
} from "../src/tutor/engine.ts";

const golden = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "oracle/golden.json"), "utf8"),
);

function makeSnapshot() {
  return analyzeMarket({
    instrument: {
      symbol: "BTC-USD",
      name: "Bitcoin",
      assetClass: "crypto",
      benchmarkSymbol: "BTC-USD",
      currency: "USD",
    },
    interval: "1d",
    bars: golden.bars,
    source: {
      provider: "Fixture",
      mode: "fixture",
      fetchedAt: "2026-12-28T12:00:00Z",
      stale: false,
    },
  });
}

test("Seam 6: diagnostic placement runs 4 questions before teaching and produces ASCII skill map", () => {
  const snap = makeSnapshot();
  let state = createInitialTutorState();
  state = transitionTutor(state, { type: "START_DIAGNOSTIC" }, snap);

  assert.equal(state.phase, "diagnostic");
  assert.ok(state.activeQuestion !== null);
  assert.equal(state.activeQuestion?.snapshotId, snap.id);

  // Answer all 4 diagnostic questions (one at a time, no teaching during diagnostic)
  let answered = 0;
  while (state.phase === "diagnostic" && answered < 6) {
    const q = state.activeQuestion!;
    state = transitionTutor(
      state,
      { type: "SUBMIT_ANSWER", optionId: q.correctOptionId, reasoning: q.requiredKeywords.join(" ") },
      snap,
    );
    answered++;
  }

  assert.equal(answered, 4);
  assert.equal(state.phase, "teaching");
  const ascii = renderAsciiSkillMap(state);
  assert.ok(ascii.includes("Topic: Technical & Quantitative Analysis"));
  assert.ok(ascii.includes("█") || ascii.includes("░"));
});

test("Seam 6: enforces Jane Street rules — 2 independent checks + unprompted recall, no promotion on just-tell-me, reveal after 2-3 fails, exact save/resume", () => {
  const snap = makeSnapshot();
  let state = createInitialTutorState();
  state = transitionTutor(state, { type: "START_TEACHING", focusSkillId: "trend-regime" }, snap);

  assert.equal(state.phase, "teaching");
  const firstQ = state.activeQuestion!;
  const initialLevel = state.skills["trend-regime"].level;

  // 1. "just tell me" reveals explanation, marks assisted, MUST NOT increment level or independent demonstrations
  state = transitionTutor(state, { type: "COMMAND", command: "just tell me" }, snap);
  assert.equal(state.skills["trend-regime"].level, initialLevel);
  assert.equal(state.skills["trend-regime"].independentChecks, 0);
  assert.ok(state.messages.some((m) => m.role === "tutor" && m.kind === "reveal"));

  // 2. Wrong answer 1 -> narrowing probe (does NOT reveal correct answer yet!)
  const q2 = state.activeQuestion!;
  const wrongOption = q2.options.find((o) => o.id !== q2.correctOptionId)!.id;
  state = transitionTutor(state, { type: "SUBMIT_ANSWER", optionId: wrongOption, reasoning: "guessing" }, snap);
  assert.equal(state.activeQuestion?.id, q2.id, "Must stay on same question for narrowing probe");
  assert.equal(state.attemptsOnCurrent, 1);

  // 3. Wrong answer 2 -> reveals explanation and immediately rotates to a fresh re-test question
  state = transitionTutor(state, { type: "SUBMIT_ANSWER", optionId: wrongOption, reasoning: "still unsure" }, snap);
  assert.notEqual(state.activeQuestion?.id, q2.id, "Must re-test from a new angle after reveal");
  assert.equal(state.skills["trend-regime"].level, initialLevel);

  // 4. First correct independent answer (prompted/standard) -> does NOT yet level up (needs 2+ including unprompted recall!)
  const q3 = state.activeQuestion!;
  state = transitionTutor(
    state,
    { type: "SUBMIT_ANSWER", optionId: q3.correctOptionId, reasoning: q3.requiredKeywords.join(" ") },
    snap,
  );
  assert.equal(state.skills["trend-regime"].level, initialLevel, "One correct check must not promote");

  // 5. Second correct independent check WITH unprompted recall -> promotes level!
  const q4 = state.activeQuestion!;
  state = transitionTutor(
    state,
    {
      type: "SUBMIT_ANSWER",
      optionId: q4.correctOptionId,
      reasoning: q4.requiredKeywords.join(" "),
      isUnpromptedRecall: true,
    },
    snap,
  );
  assert.equal(state.skills["trend-regime"].level, initialLevel + 1, "Two independent checks incl. unprompted recall promotes level");

  // 6. Save state -> Deserialize -> exact round-trip including pending question & frozen snapshotId
  const saved = serializeTutorState(state);
  const restored = deserializeTutorState(saved);
  assert.deepEqual(restored.skills, state.skills);
  assert.equal(restored.activeQuestion?.id, state.activeQuestion?.id);
  assert.equal(restored.activeQuestion?.snapshotId, firstQ.snapshotId);
});
