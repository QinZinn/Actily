import {
  JevDecisionOutputSchema,
  type EvidenceState,
  type EvidenceUpdate,
  type JevDecisionOutput,
  type VisualAidPayload,
} from "@/lib/types/domain";
import type { VerifierResult } from "./verifiers/types";

export interface JevValidationContext {
  objectiveId: string;
  validLearnerTurnIds: Set<string>;
  allowedNextItemIds: Set<string>;
  assistanceRevealed: boolean;
  priorMisconceptionUnconfirmed: boolean;
  verifierResult: VerifierResult;
  priorEvidence: {
    recallState: EvidenceState;
    explanationState: EvidenceState;
    transferState: EvidenceState;
    retentionState: EvidenceState;
  };
  substantiveTurnCount: number;
  unproductiveStreak: number;
}

export interface ValidatedJevDecision extends JevDecisionOutput {
  attachVisualAid: VisualAidPayload | null;
  markFlawedExample: boolean;
  resolvesFlawedExample: boolean;
  shouldSummarize: boolean;
}

export function validateAndNormalizeJevDecision(
  rawInput: unknown,
  ctx: JevValidationContext,
): ValidatedJevDecision {
  const parsed = JevDecisionOutputSchema.parse(rawInput);

  // 1. Always enforce objectiveId ownership and learner-only evidenceTurnIds
  const validTurnIds = parsed.evidenceTurnIds.filter((id) =>
    ctx.validLearnerTurnIds.has(id),
  );
  if (validTurnIds.length === 0 && ctx.validLearnerTurnIds.size > 0) {
    const allIds = [...ctx.validLearnerTurnIds];
    validTurnIds.push(allIds[allIds.length - 1]);
  }

  // 2. Enforce allowed nextItemId (never exposed, never unverified, never delayed-reserved)
  const safeNextItemId =
    parsed.nextItemId && ctx.allowedNextItemIds.has(parsed.nextItemId)
      ? parsed.nextItemId
      : null;

  let action = parsed.action;
  let misconception = parsed.misconception;
  let reason = parsed.reason;

  // 3. Defer if verifier flagged unreliable/missing source
  if (ctx.verifierResult.shouldDefer) {
    action = "defer";
    misconception = "none";
    reason =
      reason ||
      "Source material needs confirmation before assessing this response independently.";
  }

  // 4. An ambiguous or incomplete explanation alone NEVER creates a confirmed misconception
  const learnerConfirmedInvalidRule =
    ctx.verifierResult.reasoningStatus === "invalid_rule_applied" ||
    ctx.verifierResult.reasoningStatus === "unsupported_claim" ||
    (ctx.priorMisconceptionUnconfirmed && ctx.verifierResult.answerCorrect === false);

  if (misconception === "confirmed" && !learnerConfirmedInvalidRule) {
    misconception = "unconfirmed";
    if (action === "address_misconception") {
      action = "clarify";
    }
  }

  // 5. Preserve valid reasoning when verifier detects an arithmetic slip
  if (ctx.verifierResult.reasoningStatus === "arithmetic_slip" && action !== "honor_request") {
    action = "check_calculation";
    if (misconception === "confirmed") {
      misconception = "none";
    }
  }

  // 6. After 2 unproductive prompts on the same issue, change representation or offer a break
  let attachVisualAid: VisualAidPayload | null = null;
  if (
    ctx.unproductiveStreak >= 2 &&
    action !== "honor_request" &&
    action !== "offer_transfer" &&
    action !== "record_success"
  ) {
    action = "change_representation";
  }

  // Attach equal-length fraction bars when fraction misconception is confirmed or representation changes
  if (
    ctx.verifierResult.domain === "math_fractions" &&
    (misconception === "confirmed" || action === "change_representation")
  ) {
    attachVisualAid = {
      type: "fraction_bars",
      title: "Equal-length comparison bars",
      caption:
        "Both bars represent the exact same whole. Compare how much of the whole 1/3 covers versus 3/5.",
      bars: [
        { label: "1/3", numerator: 1, denominator: 3 },
        { label: "3/5", numerator: 3, denominator: 5 },
      ],
    };
  }

  // 7. Normalize evidence updates: cap at with_help if assisted; contradiction -> needs_recheck
  const normalizedUpdates: EvidenceUpdate[] = [];
  if (action !== "defer" && action !== "honor_request") {
    for (const upd of parsed.evidenceUpdates) {
      let nextState = upd.newState;
      if (ctx.assistanceRevealed && nextState === "independent") {
        nextState = "with_help";
      }
      if (
        (misconception === "confirmed" ||
          ctx.verifierResult.reasoningStatus === "invalid_rule_applied" ||
          ctx.verifierResult.reasoningStatus === "unsupported_claim") &&
        nextState === "independent"
      ) {
        nextState = "needs_recheck";
      }
      normalizedUpdates.push({
        dimension: upd.dimension,
        newState: nextState,
        deferred: upd.deferred ?? false,
      });
    }

    // Reopen previously independent explanation if learner contradicts it with a confirmed misconception
    if (
      misconception === "confirmed" &&
      ctx.priorEvidence.explanationState === "independent" &&
      !normalizedUpdates.some((u) => u.dimension === "explanation")
    ) {
      normalizedUpdates.push({
        dimension: "explanation",
        newState: "needs_recheck",
      });
    }
  }

  const markFlawedExample =
    action === "clarify" &&
    (misconception === "unconfirmed" || Boolean(ctx.verifierResult.suggestedCounterexample));

  const resolvesFlawedExample =
    action === "offer_transfer" ||
    action === "record_success" ||
    misconception === "resolved";

  const shouldSummarize = ctx.substantiveTurnCount >= 6;

  return {
    action,
    objectiveId: ctx.objectiveId,
    evidenceTurnIds: validTurnIds,
    reason,
    misconception,
    misconceptionDetail: parsed.misconceptionDetail ?? null,
    evidenceUpdates: normalizedUpdates,
    nextItemId: safeNextItemId,
    attachVisualAid,
    markFlawedExample,
    resolvesFlawedExample,
    shouldSummarize,
  };
}
