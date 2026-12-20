import type { ObjectiveDomain, ObjectiveRubric } from "@/lib/types/domain";
import { verifyFractionResponse } from "./fraction-verifier";
import { verifyConceptualResponse } from "./conceptual-verifier";
import type { VerifierResult } from "./types";

export function runVerifier(params: {
  domain: ObjectiveDomain;
  rubric: ObjectiveRubric;
  verifierSpec: Record<string, unknown>;
  learnerText: string;
  hasUnverifiedSource?: boolean;
}): VerifierResult {
  if (
    params.domain === "math_fractions" &&
    typeof params.verifierSpec.left === "string" &&
    typeof params.verifierSpec.right === "string"
  ) {
    return verifyFractionResponse({
      left: params.verifierSpec.left,
      right: params.verifierSpec.right,
      learnerText: params.learnerText,
      hasUnverifiedSource: params.hasUnverifiedSource,
    });
  }

  return verifyConceptualResponse({
    rubric: params.rubric,
    verifierSpec: params.verifierSpec,
    learnerText: params.learnerText,
    hasUnverifiedSource: params.hasUnverifiedSource,
  });
}

export type { VerifierResult } from "./types";
