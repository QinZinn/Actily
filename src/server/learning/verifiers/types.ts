export type VerifierReasoningStatus =
  | "complete"
  | "incomplete_rule"
  | "arithmetic_slip"
  | "invalid_rule_applied"
  | "unsupported_claim"
  | "wrong_answer"
  | "insufficient_evidence";

export interface VerifierResult {
  domain: "math_fractions" | "conceptual" | "general";
  answerCorrect: boolean | null;
  reasoningStatus: VerifierReasoningStatus;
  validReasoningPreserved: boolean;
  shouldDefer: boolean;
  methodDetected?: string;
  detectedConcepts: string[];
  suggestedCounterexample?: { left: string; right: string } | null;
  notes: string;
}
