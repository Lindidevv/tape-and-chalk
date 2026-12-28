export type SkillId =
  | "kbar-price-action"
  | "trend-regime"
  | "momentum-oscillators"
  | "volatility-bands"
  | "volume-confirmation"
  | "risk-drawdown"
  | "factor-backtesting";

export type MasteryLevel = 0 | 1 | 2 | 3 | 4 | 5;

export interface SkillProgress {
  id: SkillId;
  label: string;
  repoOrigin: "Qlib" | "GS-Quant" | "JPMorgan" | "Composite";
  level: MasteryLevel;
  independentChecks: number; // total unassisted correct answers at current level
  unpromptedRecalls: number; // unassisted recall / spaced review demonstrations at current level
  attempts: number;
  lastTestedTurn: number;
}

export interface TutorOption {
  id: string;
  label: string;
  misconceptionProbe?: string; // narrowing Socratic follow-up if learner picks this wrong option
}

export interface TutorQuestion {
  id: string;
  snapshotId: string;
  symbol: string;
  skillId: SkillId;
  difficulty: 1 | 2 | 3 | 4 | 5;
  isSpacedReview: boolean;
  isDiagnostic: boolean;
  maskIndicators: boolean;
  prompt: string;
  chartContext: string;
  highlightRange: {
    startIndex: number;
    endIndex: number;
    overlayFocus?: "regression" | "bollinger" | "rsi" | "volume" | "drawdown" | "cone";
  };
  options: TutorOption[];
  correctOptionId: string;
  requiredKeywords: string[];
  explanation: string;
  devilsAdvocatePrompt: string;
}

export interface TutorMessage {
  id: string;
  role: "tutor" | "learner" | "system";
  kind: "question" | "probe" | "devils-advocate" | "reveal" | "map" | "feedback" | "answer" | "command";
  text: string;
  timestamp: number;
}

export type TutorPhase = "idle" | "diagnostic" | "teaching" | "mastered";

export interface TutorState {
  version: "1.0";
  phase: TutorPhase;
  turn: number;
  targetMastery: 4 | 5;
  difficultyBias: -1 | 0 | 1;
  focusSkillId: SkillId;
  diagnosticRemaining: SkillId[];
  diagnosticCorrectBySkill: Partial<Record<SkillId, boolean>>;
  skills: Record<SkillId, SkillProgress>;
  activeQuestion: TutorQuestion | null;
  attemptsOnCurrent: number;
  awaitingDevilsAdvocate: boolean;
  questionCounter: number;
  askedQuestionIds: string[];
  messages: TutorMessage[];
}

export type TutorCommand =
  | "show progress"
  | "harder"
  | "easier"
  | "just tell me"
  | "save state";

export type TutorEvent =
  | { type: "START_DIAGNOSTIC" }
  | { type: "START_TEACHING"; focusSkillId?: SkillId }
  | {
      type: "SUBMIT_ANSWER";
      optionId: string;
      reasoning?: string;
      isUnpromptedRecall?: boolean;
    }
  | { type: "SUBMIT_DEFENSE"; defense: string }
  | { type: "SELECT_FOCUS"; skillId: SkillId }
  | { type: "COMMAND"; command: TutorCommand }
  | { type: "RESUME_STATE"; serialized: string };
