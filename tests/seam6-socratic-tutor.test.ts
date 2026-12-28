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
  SKILL_DEFINITIONS,
} from "../src/tutor/engine.ts";

const golden = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "oracle/golden.json"), "utf8"),
);

function makeSnapshot(symbol = "BTC-USD") {
  return analyzeMarket({
    instrument: {
      symbol,
      name: symbol,
      assetClass: symbol.includes("-") ? "crypto" : "equity",
      benchmarkSymbol: symbol.includes("-") ? "BTC-USD" : "SPY",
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

test("Seam 6: diagnostic runs 4 questions, handles 'just tell me' safely, and promotes level-0 skill using ONLY real UI/CLI events", () => {
  const snap = makeSnapshot("BTC-USD");
  let state = createInitialTutorState();
  state = transitionTutor(state, { type: "START_DIAGNOSTIC" }, snap);
  assert.equal(state.phase, "diagnostic");

  // Use 'just tell me' on Q1 of diagnostic -> must record level 0 and advance to Q2 (TUTOR-05)
  const firstDiagSkill = state.activeQuestion!.skillId;
  state = transitionTutor(state, { type: "COMMAND", command: "just tell me" }, snap);
  assert.equal(state.skills[firstDiagSkill].level, 0);
  assert.equal(state.diagnosticRemaining.length, 3);

  // Answer remaining 3 diagnostic questions
  while (state.phase === "diagnostic") {
    const q = state.activeQuestion!;
    state = transitionTutor(state, { type: "SUBMIT_ANSWER", optionId: q.correctOptionId }, snap);
  }
  assert.equal(state.phase, "teaching");
  assert.equal(state.focusSkillId, firstDiagSkill);
  assert.equal(state.skills[firstDiagSkill].level, 0);

  // TUTOR-01: Earn promotion from 0 -> 1 using ONLY real events (no test-only recall flag!)
  // Step A: Correct answer on focus skill -> 1/2 independent checks, queues delayed recall after 1 intervening skill
  const qA = state.activeQuestion!;
  assert.equal(qA.skillId, firstDiagSkill);
  state = transitionTutor(state, { type: "SUBMIT_ANSWER", optionId: qA.correctOptionId }, snap);
  assert.equal(state.skills[firstDiagSkill].level, 0, "One answer must not promote yet");
  if (state.awaitingDevilsAdvocate) {
    state = transitionTutor(
      state,
      { type: "SUBMIT_DEFENSE", defense: "Because scale invariance and ratio rejection hold across regimes." },
      snap,
    );
  }

  // Step B: Intervening question on a DIFFERENT skill
  const qB = state.activeQuestion!;
  assert.notEqual(qB.skillId, firstDiagSkill, "Must interleave another skill before unprompted recall");
  state = transitionTutor(state, { type: "SUBMIT_ANSWER", optionId: qB.correctOptionId }, snap);
  if (state.awaitingDevilsAdvocate) {
    state = transitionTutor(
      state,
      { type: "SUBMIT_DEFENSE", defense: "Because the underlying mechanism holds under pressure." },
      snap,
    );
  }

  // Step C: Delayed unprompted recall on focus skill -> promotes 0 -> 1!
  const qC = state.activeQuestion!;
  assert.equal(qC.skillId, firstDiagSkill);
  assert.equal(qC.isUnpromptedRecall, true);
  state = transitionTutor(state, { type: "SUBMIT_ANSWER", optionId: qC.correctOptionId }, snap);
  assert.equal(state.skills[firstDiagSkill].level, 1, "Level-0 focus skill must promote cleanly after delayed recall");

  const ascii = renderAsciiSkillMap(state);
  assert.ok(ascii.includes("Topic: Technical & Quantitative Analysis"));
});

test("Seam 6: shuffled options vary position, 2-miss reveal rotates variant, devil's advocate blocks SUBMIT_ANSWER, and resume guards snapshot mismatch", () => {
  const btcSnap = makeSnapshot("BTC-USD");
  const nvdaSnap = makeSnapshot("NVDA");

  // TUTOR-03: Across all 7 skills x 2 variants, correctOptionId must NOT be stuck on 'a'
  let state = createInitialTutorState();
  const seenCorrectIds = new Set<string>();
  for (const def of SKILL_DEFINITIONS) {
    state = transitionTutor(state, { type: "SELECT_FOCUS", skillId: def.id }, btcSnap);
    const q1 = state.activeQuestion!;
    seenCorrectIds.add(q1.correctOptionId);

    // TUTOR-04: Two wrong answers -> reveal -> immediate re-test MUST use a different variantKey!
    const wrong = q1.options.find((o) => o.id !== q1.correctOptionId)!.id;
    state = transitionTutor(state, { type: "SUBMIT_ANSWER", optionId: wrong }, btcSnap);
    assert.equal(state.activeQuestion!.id, q1.id);
    state = transitionTutor(state, { type: "SUBMIT_ANSWER", optionId: wrong }, btcSnap);
    const q2 = state.activeQuestion!;
    assert.notEqual(q2.variantKey, q1.variantKey, `${def.id} repeated same variant after reveal`);
    seenCorrectIds.add(q2.correctOptionId);
  }
  assert.ok(seenCorrectIds.size >= 3, `Expected varied shuffled option positions, got ${[...seenCorrectIds].join(",")}`);

  // TUTOR-02: While awaitingDevilsAdvocate, SUBMIT_ANSWER must be ignored until SUBMIT_DEFENSE
  const blockedState = { ...state, awaitingDevilsAdvocate: true };
  const afterBlockedAnswer = transitionTutor(
    blockedState,
    { type: "SUBMIT_ANSWER", optionId: blockedState.activeQuestion!.correctOptionId },
    btcSnap,
  );
  assert.equal(afterBlockedAnswer.awaitingDevilsAdvocate, true);

  // TUTOR-06: Save on BTC-USD, resume on NVDA -> pending question refreshes to NVDA's snapshotId!
  const saved = serializeTutorState(state);
  const rawRestored = deserializeTutorState(saved);
  assert.equal(rawRestored.activeQuestion!.snapshotId, btcSnap.id);

  const syncedOnNvda = transitionTutor(
    createInitialTutorState(),
    { type: "RESUME_STATE", serialized: saved },
    nvdaSnap,
  );
  assert.equal(syncedOnNvda.activeQuestion!.snapshotId, nvdaSnap.id);
  assert.equal(syncedOnNvda.activeQuestion!.symbol, "NVDA");
});
