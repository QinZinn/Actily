import type { ObjectiveRubric } from "@/lib/types/domain";
import type { VerifierResult } from "./types";

export interface ConceptualVerifierInput {
  rubric: ObjectiveRubric;
  verifierSpec: Record<string, unknown>;
  learnerText: string;
  hasUnverifiedSource?: boolean;
}

export function verifyConceptualResponse(
  input: ConceptualVerifierInput,
): VerifierResult {
  if (input.hasUnverifiedSource) {
    return {
      domain: "conceptual",
      answerCorrect: null,
      reasoningStatus: "insufficient_evidence",
      validReasoningPreserved: false,
      shouldDefer: true,
      detectedConcepts: [],
      notes: "Underlying source passage needs review before independent conceptual grading.",
    };
  }

  const lower = input.learnerText.trim().toLowerCase();
  if (lower.length < 5) {
    return {
      domain: "conceptual",
      answerCorrect: null,
      reasoningStatus: "insufficient_evidence",
      validReasoningPreserved: false,
      shouldDefer: false,
      detectedConcepts: [],
      notes: "Response is too brief to assess reasoning.",
    };
  }

  const confounderKeywords = Array.isArray(input.verifierSpec.confounderKeywords)
    ? (input.verifierSpec.confounderKeywords as string[])
    : [];
  const causalClaimKeywords = Array.isArray(input.verifierSpec.causalClaimKeywords)
    ? (input.verifierSpec.causalClaimKeywords as string[])
    : [];
  const expectedAnswer =
    typeof input.verifierSpec.expectedAnswer === "string"
      ? input.verifierSpec.expectedAnswer.toLowerCase()
      : null;

  const detectedConcepts: string[] = [];

  const rejectsDirectCausation =
    /\b(no|not|doesn't|does not|don't|would not|wouldn't|won't|cannot|can't|false|wrong|unlikely)\b/.test(
      lower,
    ) ||
    /correlation (alone )?(does not|doesn't|cannot) (prove|mean|imply|establish) causation/.test(
      lower,
    );

  const affirmsDirectCausation =
    !rejectsDirectCausation &&
    (causalClaimKeywords.some((k) => {
      const needle = k.toLowerCase();
      const idx = lower.indexOf(needle);
      if (idx === -1) return false;
      const surrounding = lower.slice(Math.max(0, idx - 32), Math.min(lower.length, idx + needle.length + 32));
      return !/\b(no|not|would not|wouldn't|won't|doesn't|does not|don't|never|cannot|can't)\b/.test(
        surrounding,
      );
    }) ||
      (/^\s*yes\b/.test(lower) && !/yes.*confound|yes.*common cause/.test(lower)));

  const matchedConfounder = confounderKeywords.filter((kw) =>
    lower.includes(kw.toLowerCase()),
  );
  if (matchedConfounder.length > 0) {
    detectedConcepts.push("common_cause");
  }

  if (
    /confound|common cause|third (variable|factor)|lurking variable|shared (driver|factor|cause)/.test(
      lower,
    )
  ) {
    if (!detectedConcepts.includes("common_cause")) {
      detectedConcepts.push("common_cause");
    }
  }
  if (/reverse causal|other way around|drives the number|causes the other/.test(lower)) {
    detectedConcepts.push("reverse_causality");
  }
  if (/control(led)?|experiment|randomiz|hold.*constant|isolat/.test(lower)) {
    detectedConcepts.push("controlled_evidence");
  }
  if (/correlat|coincid|move together|rise together/.test(lower)) {
    detectedConcepts.push("distinguish_correlation");
  }

  // Fallback token overlap against rubric requiredConcepts for general uploaded topics
  if (confounderKeywords.length === 0 && input.rubric.requiredConcepts.length > 0) {
    let matchedRequired = 0;
    for (const concept of input.rubric.requiredConcepts) {
      const tokens = concept
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 4);
      const hits = tokens.filter((t) => lower.includes(t)).length;
      if (tokens.length > 0 && hits / tokens.length >= 0.4) {
        matchedRequired++;
        detectedConcepts.push(concept);
      }
    }
    if (matchedRequired >= Math.max(1, Math.ceil(input.rubric.requiredConcepts.length / 2))) {
      return {
        domain: "conceptual",
        answerCorrect: true,
        reasoningStatus: "complete",
        validReasoningPreserved: true,
        shouldDefer: false,
        detectedConcepts,
        notes: "Response covers core conceptual rubric criteria.",
      };
    }
  }

  if (affirmsDirectCausation) {
    return {
      domain: "conceptual",
      answerCorrect: false,
      reasoningStatus: "unsupported_claim",
      validReasoningPreserved: false,
      shouldDefer: false,
      detectedConcepts,
      notes: "Learner endorsed an unsupported direct causal link.",
    };
  }

  const hasSubstantiveMechanism =
    detectedConcepts.includes("common_cause") ||
    detectedConcepts.includes("reverse_causality") ||
    detectedConcepts.includes("controlled_evidence");

  if (expectedAnswer === "no") {
    if (hasSubstantiveMechanism) {
      return {
        domain: "conceptual",
        answerCorrect: true,
        reasoningStatus: "complete",
        validReasoningPreserved: true,
        shouldDefer: false,
        detectedConcepts,
        notes:
          "Learner identified a plausible confounding variable, reverse causality, or controlled-evidence criterion.",
      };
    }
    if (rejectsDirectCausation) {
      return {
        domain: "conceptual",
        answerCorrect: true,
        reasoningStatus: "incomplete_rule",
        validReasoningPreserved: true,
        shouldDefer: false,
        detectedConcepts,
        notes:
          "Learner correctly rejected direct causation, but has not yet proposed a specific common cause or mechanism.",
      };
    }
  }

  return {
    domain: "conceptual",
    answerCorrect: null,
    reasoningStatus: "insufficient_evidence",
    validReasoningPreserved: false,
    shouldDefer: false,
    detectedConcepts,
    notes: "Conceptual claim needs further elaboration or Jev rubric evaluation.",
  };
}
