"use client";

import { CheckCircle2, Eye, EyeOff, GraduationCap, Play, RotateCcw, Save } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChartCanvas } from "@/components/ChartCanvas";
import { TopNav } from "@/components/TopNav";
import type { AnalysisSnapshot, Interval } from "@/quant/types";
import {
  createInitialTutorState,
  deserializeTutorState,
  renderAsciiSkillMap,
  serializeTutorState,
  SKILL_DEFINITIONS,
  transitionTutor,
} from "@/tutor/engine";
import type { SkillId, TutorCommand, TutorState } from "@/tutor/types";

const STORAGE_KEY = "tape_and_chalk_socratic_state_v1";

interface SocraticStudioProps {
  initialSnapshot: AnalysisSnapshot;
}

export function SocraticStudio({ initialSnapshot }: SocraticStudioProps) {
  const [snapshot, setSnapshot] = useState<AnalysisSnapshot>(initialSnapshot);
  const [frozenSnapshot, setFrozenSnapshot] = useState<AnalysisSnapshot>(initialSnapshot);
  const [symbol, setSymbol] = useState(initialSnapshot.instrument.symbol);
  const [interval, setInterval] = useState<Interval>(initialSnapshot.interval);

  const [tutor, setTutor] = useState<TutorState>(() => createInitialTutorState(4));
  const [selectedOpt, setSelectedOpt] = useState<string>("");
  const [reasoning, setReasoning] = useState<string>("");
  const [defenseText, setDefenseText] = useState<string>("");
  const [resumeInput, setResumeInput] = useState<string>("");
  const [showResumeBox, setShowResumeBox] = useState(false);

  // Chart learning affordances: Mask indicators + Replay last 10 bars
  const [maskValues, setMaskValues] = useState(true);
  const [replayMode, setReplayMode] = useState(false);
  const [showAsciiMap, setShowAsciiMap] = useState(true);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        // TUTOR-06 fix: reconcile restored state with current frozenSnapshot so no cross-symbol mismatch occurs
        const synced = transitionTutor(
          createInitialTutorState(4),
          { type: "RESUME_STATE", serialized: saved },
          initialSnapshot,
        );
        setTutor(synced);
      }
    } catch {
      // Ignore corrupt storage
    }
  }, [initialSnapshot]);

  const persistTutor = useCallback((next: TutorState) => {
    setTutor(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, serializeTutorState(next));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  async function handleSymbolChange(nextSym: string, nextIv: Interval = interval) {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const res = await fetch(
        `/api/analyze?symbol=${encodeURIComponent(nextSym)}&interval=${encodeURIComponent(nextIv)}`,
        { signal: ctrl.signal },
      );
      if (!res.ok) return;
      const data = (await res.json()) as AnalysisSnapshot;
      if (ctrl.signal.aborted) return;
      setSnapshot(data);
      setSymbol(data.instrument.symbol);
      setInterval(data.interval);
      setFrozenSnapshot(data);
      // R2-TUTOR-05 fix: read latest tutor state inside functional updater so answers submitted during fetch are never overwritten!
      setTutor((latest) => {
        if (!latest.activeQuestion) return latest;
        const synced = transitionTutor(latest, { type: "SYNC_SNAPSHOT" }, data);
        try {
          window.localStorage.setItem(STORAGE_KEY, serializeTutorState(synced));
        } catch {
          // ignore storage quota errors
        }
        return synced;
      });
    } catch {
      // Ignore abort or transient fetch error
    }
  }

  function startDiagnostic() {
    setFrozenSnapshot(snapshot);
    setSelectedOpt("");
    setReasoning("");
    persistTutor(transitionTutor(createInitialTutorState(4), { type: "START_DIAGNOSTIC" }, snapshot));
  }

  function focusSkill(skillId: SkillId) {
    setFrozenSnapshot(snapshot);
    setSelectedOpt("");
    setReasoning("");
    persistTutor(transitionTutor(tutor, { type: "SELECT_FOCUS", skillId }, snapshot));
  }

  function submitAnswer(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedOpt || !tutor.activeQuestion) return;
    const next = transitionTutor(
      tutor,
      { type: "SUBMIT_ANSWER", optionId: selectedOpt, reasoning: reasoning.trim() || undefined },
      frozenSnapshot,
    );
    persistTutor(next);
    setSelectedOpt("");
    setReasoning("");
  }

  function submitDefense(e: React.FormEvent) {
    e.preventDefault();
    if (!defenseText.trim()) return;
    const next = transitionTutor(tutor, { type: "SUBMIT_DEFENSE", defense: defenseText.trim() }, frozenSnapshot);
    persistTutor(next);
    setDefenseText("");
  }

  function runCommand(command: TutorCommand) {
    const next = transitionTutor(tutor, { type: "COMMAND", command }, frozenSnapshot);
    persistTutor(next);
    if (command === "show progress") setShowAsciiMap(true);
  }

  function handleResume(e: React.FormEvent) {
    e.preventDefault();
    if (!resumeInput.trim()) return;
    try {
      const restored = transitionTutor(
        tutor,
        { type: "RESUME_STATE", serialized: resumeInput },
        frozenSnapshot,
      );
      persistTutor(restored);
      setResumeInput("");
      setShowResumeBox(false);
    } catch {
      // Invalid payload ignored
    }
  }

  const activeQ = tutor.activeQuestion;
  const asciiMap = renderAsciiSkillMap(tutor);
  const recentMessages = tutor.messages.slice(-5);

  return (
    <div className="min-h-screen flex flex-col">
      <TopNav
        symbol={symbol}
        interval={interval}
        source={frozenSnapshot.source}
        onSelectSymbol={(s) => handleSymbolChange(s, interval)}
        onSelectInterval={(iv) => handleSymbolChange(symbol, iv)}
      />

      <main id="main-content" className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">
        <section
          data-reveal="up"
          data-intro=""
          className="mb-5 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--line)] pb-5"
        >
          <div>
            <h1 className="font-display text-3xl font-medium tracking-[-0.03em] text-[var(--ink)] sm:text-4xl">
              Socratic Learning Studio
            </h1>
            <p className="mt-1 max-w-[68ch] text-sm text-[var(--muted)]">
              Jane Street maieutic loop bound to a frozen {frozenSnapshot.instrument.symbol} snapshot. Answer one question at a time; levels (0 to 5) are earned through two independent demonstrations including unprompted recall.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setMaskValues((m) => !m)}
              data-active={maskValues && Boolean(activeQ) ? "true" : "false"}
              className="btn-instrument text-xs"
            >
              {maskValues ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>
                {!activeQ
                  ? maskValues
                    ? "Auto-Mask On Drill"
                    : "Show Values On Drill"
                  : maskValues
                    ? "Indicators Masked"
                    : "Indicators Visible"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setReplayMode((r) => !r)}
              data-active={replayMode ? "true" : "false"}
              className="btn-instrument text-xs"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{replayMode ? "Reveal Future 10 Bars" : "Replay Mode (Hide Last 10)"}</span>
            </button>

            <button
              type="button"
              onClick={startDiagnostic}
              data-magnetic="0.18"
              className="btn-primary text-xs"
            >
              <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{tutor.phase === "idle" ? "Start 4-Question Diagnostic" : "Restart Diagnostic"}</span>
            </button>
          </div>
        </section>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left 7 Cols: Frozen Chart + Skill Map */}
          <div className="flex flex-col gap-5 lg:col-span-7">
            <ChartCanvas
              snapshot={frozenSnapshot}
              highlightRange={activeQ?.highlightRange ?? null}
              maskIndicators={maskValues && Boolean(activeQ)}
              replayHideCount={replayMode ? 10 : 0}
              showBollinger
              showRegression
              showCone={!replayMode}
            />

            {/* Jane Street ASCII Skill Map + Subskill Focus Grid */}
            <section aria-label="Quant skill mastery map" className="rounded-[3px] border border-[var(--line)] bg-[var(--surface)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-medium text-[var(--ink)]">
                  Skill Map (Levels 0 to 5)
                </h2>
                <button
                  type="button"
                  onClick={() => setShowAsciiMap((v) => !v)}
                  className="btn-instrument px-2.5 py-1 text-xs"
                >
                  {showAsciiMap ? "Hide ASCII View" : "Show ASCII View"}
                </button>
              </div>

              {/* Mobile responsive mastery bars (< md): zero right-edge clipping at 390px */}
              <div className="mt-3 space-y-2 md:hidden">
                {SKILL_DEFINITIONS.map((def) => {
                  const prog = tutor.skills[def.id];
                  return (
                    <div key={def.id} className="rounded-[2px] border border-[var(--line)] bg-[var(--well)] p-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[var(--ink)]">{def.label}</span>
                        <span className="font-mono-num text-[11px] text-[var(--accent)]">{prog.level}/5</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface)]">
                        <div
                          className="h-full bg-[var(--accent)]"
                          style={{ width: `${(prog.level / 5) * 100}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {showAsciiMap && (
                <pre className="mt-3 hidden overflow-x-auto rounded-[2px] border border-[var(--line)] bg-[var(--well)] p-3 font-mono-num text-[11.5px] leading-[1.6] text-[var(--ink)] md:block">
                  {asciiMap}
                </pre>
              )}

              <div className="mt-3 flex flex-wrap gap-1.5">
                {SKILL_DEFINITIONS.map((def) => {
                  const prog = tutor.skills[def.id];
                  const isFocus = tutor.focusSkillId === def.id;
                  return (
                    <button
                      key={def.id}
                      type="button"
                      onClick={() => focusSkill(def.id)}
                      data-active={isFocus ? "true" : "false"}
                      className="btn-instrument px-2.5 py-1.5 text-xs"
                    >
                      <span>{def.label}</span>
                      <span className="font-mono-num text-[11px] text-[var(--accent)]">
                        {prog.level}/5
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Right 5 Cols: Socratic Chalk Dialogue */}
          <aside aria-label="Socratic tutor dialogue" className="flex flex-col gap-4 lg:col-span-5">
            {/* Dialogue History */}
            <div className="flex flex-col gap-2.5 rounded-[3px] border border-[var(--line)] bg-[var(--surface)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-2.5">
                <span className="font-mono-num text-xs uppercase tracking-[0.06em] text-[var(--accent)]">
                  Phase: {tutor.phase}
                </span>
                <span className="font-mono-num text-[11px] text-[var(--muted)]" title={frozenSnapshot.id}>
                  Snapshot: {frozenSnapshot.instrument.symbol} · {frozenSnapshot.id.split("-").pop()}
                </span>
              </div>

              <div className="max-h-[260px] space-y-2.5 overflow-y-auto pr-1">
                {recentMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-[3px] border p-3 text-sm ${
                      msg.role === "learner"
                        ? "border-[var(--line)] bg-[var(--well)] text-[var(--muted)]"
                        : msg.kind === "probe" || msg.kind === "devils-advocate"
                          ? "border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[var(--ink)]"
                          : "border-[var(--line)] bg-[var(--surface-raised)] text-[var(--ink)]"
                    }`}
                  >
                    <div className="mb-1 font-mono-num text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
                      {msg.role === "learner" ? "Your Response" : `Tutor · ${msg.kind}`}
                    </div>
                    {msg.kind === "map" ? (
                      <pre className="overflow-x-auto whitespace-pre-wrap font-mono-num text-[11px] leading-relaxed">
                        {msg.text}
                      </pre>
                    ) : (
                      <p className="leading-relaxed">{msg.text}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Active Prompt Interaction */}
            {tutor.phase === "idle" && (
              <div className="rounded-[3px] border border-[var(--line)] bg-[var(--surface)] p-5">
                <h2 className="font-display text-xl font-medium text-[var(--ink)]">
                  Ready for Diagnostic Placement?
                </h2>
                <p className="mt-2 text-sm text-[var(--muted)]">
                  Before teaching, I will ask 4 calibration questions drawn from {frozenSnapshot.instrument.symbol}&apos;s live candles, regression fit, volatility cone, and backtest discipline.
                </p>
                <div className="mt-4 flex flex-wrap gap-2.5">
                  <button
              type="button"
              onClick={startDiagnostic}
              data-magnetic="0.18"
              className="btn-primary text-xs"
            >
                    Begin 4-Question Diagnostic
                  </button>
                  <button
                    type="button"
                    onClick={() => focusSkill("trend-regime")}
                    className="btn-instrument text-xs"
                  >
                    Jump into Trend &amp; R² Drill
                  </button>
                </div>
              </div>
            )}

            {tutor.awaitingDevilsAdvocate && activeQ && (
              <form
                onSubmit={submitDefense}
                className="rounded-[3px] border border-[var(--accent)] bg-[var(--surface)] p-4"
              >
                <div className="font-mono-num text-[11px] uppercase tracking-[0.06em] text-[var(--accent)]">
                  Devil&apos;s Advocate Defense
                </div>
                <p className="mt-1.5 text-sm font-medium text-[var(--ink)]">
                  {activeQ.devilsAdvocatePrompt}
                </p>
                <label htmlFor="defense-input" className="sr-only">
                  Explain your defense
                </label>
                <textarea
                  id="defense-input"
                  rows={3}
                  value={defenseText}
                  onChange={(e) => setDefenseText(e.target.value)}
                  placeholder="Defend your reasoning in 1 to 2 crisp sentences..."
                  className="mt-3 w-full rounded-[2px] border border-[var(--line)] bg-[var(--well)] p-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
                />
                <button type="submit" className="btn-primary mt-3 w-full text-xs">
                  Submit Defense
                </button>
              </form>
            )}

            {!tutor.awaitingDevilsAdvocate && activeQ && (
              <form
                onSubmit={submitAnswer}
                className="rounded-[3px] border border-[var(--line)] bg-[var(--surface)] p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-num text-[11px] uppercase tracking-[0.06em] text-[var(--accent)]">
                    {activeQ.isDiagnostic ? "Diagnostic Probe" : activeQ.isSpacedReview ? "Spaced Review" : "Active Question"}
                  </span>
                  <span className="font-mono-num text-[11px] text-[var(--muted)]">
                    Difficulty {activeQ.difficulty}/5
                  </span>
                </div>

                <p className="mt-2 text-sm font-medium leading-relaxed text-[var(--ink)]">
                  {activeQ.prompt}
                </p>
                <p className="mt-1 font-mono-num text-[11px] text-[var(--muted)]">
                  {activeQ.chartContext}
                </p>

                <fieldset className="mt-3.5 space-y-2">
                  <legend className="sr-only">Select your answer</legend>
                  {activeQ.options.map((opt) => {
                    const checked = selectedOpt === opt.id;
                    return (
                      <label
                        key={opt.id}
                        className={`flex cursor-pointer items-start gap-2.5 rounded-[3px] border p-3 text-sm transition-colors ${
                          checked
                            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)]"
                            : "border-[var(--line)] bg-[var(--well)] text-[var(--ink)]/90 hover:border-[var(--line-strong)]"
                        }`}
                      >
                        <input
                          type="radio"
                          name="tutor-option"
                          value={opt.id}
                          checked={checked}
                          onChange={() => setSelectedOpt(opt.id)}
                          className="mt-1 accent-[var(--accent)]"
                        />
                        <span className="leading-snug">{opt.label}</span>
                      </label>
                    );
                  })}
                </fieldset>

                <label htmlFor="reasoning-box" className="mt-3 block text-xs text-[var(--muted)]">
                  Optional written reasoning (forces active recall)
                </label>
                <input
                  id="reasoning-box"
                  type="text"
                  value={reasoning}
                  onChange={(e) => setReasoning(e.target.value)}
                  placeholder="Why does the chart evidence support this?"
                  className="mt-1 w-full rounded-[2px] border border-[var(--line)] bg-[var(--well)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
                />

                <button
                  type="submit"
                  disabled={!selectedOpt}
                  className="btn-primary mt-3.5 w-full text-xs disabled:opacity-45"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>Submit Reasoning</span>
                </button>
              </form>
            )}

            {/* Jane Street Session Commands */}
            <div className="rounded-[3px] border border-[var(--line)] bg-[var(--surface)] p-3.5">
              <div className="mb-2 font-mono-num text-[11px] uppercase tracking-[0.06em] text-[var(--muted)]">
                Tutor Commands
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(["show progress", "harder", "easier", "just tell me", "save state"] as TutorCommand[]).map(
                  (cmd) => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => runCommand(cmd)}
                      className="btn-instrument px-2.5 py-1 font-mono-num text-[11px]"
                    >
                      {cmd}
                    </button>
                  ),
                )}
                <button
                  type="button"
                  onClick={() => setShowResumeBox((v) => !v)}
                  className="btn-instrument px-2.5 py-1 font-mono-num text-[11px]"
                >
                  <Save className="h-3 w-3" aria-hidden="true" />
                  <span>resume from</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    window.localStorage.removeItem(STORAGE_KEY);
                    setTutor(createInitialTutorState(4));
                  }}
                  className="btn-instrument px-2.5 py-1 font-mono-num text-[11px]"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>reset</span>
                </button>
              </div>

              {showResumeBox && (
                <form onSubmit={handleResume} className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={resumeInput}
                    onChange={(e) => setResumeInput(e.target.value)}
                    placeholder="Paste TAPE_CHALK_STATE::... block"
                    className="flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--well)] px-2.5 py-1.5 font-mono-num text-xs text-[var(--ink)]"
                  />
                  <button type="submit" className="btn-primary px-3 text-xs">
                    Restore
                  </button>
                </form>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
