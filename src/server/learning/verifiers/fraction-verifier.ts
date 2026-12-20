import type { VerifierResult } from "./types";

export interface Rational {
  num: bigint;
  den: bigint;
}

function absBigInt(n: bigint): bigint {
  return n < 0n ? -n : n;
}

function gcd(a: bigint, b: bigint): bigint {
  let x = absBigInt(a);
  let y = absBigInt(b);
  while (y !== 0n) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x === 0n ? 1n : x;
}

export function parseFraction(input: string): Rational | null {
  const match = input.trim().match(/^(-?\d+)\s*\/\s*(-?\d+)$/);
  if (!match) return null;
  const rawNum = BigInt(match[1]);
  const rawDen = BigInt(match[2]);
  if (rawDen === 0n) return null;
  const sign = rawDen < 0n ? -1n : 1n;
  const num = rawNum * sign;
  const den = absBigInt(rawDen);
  const g = gcd(num, den);
  return { num: num / g, den: den / g };
}

export function compareRationals(a: Rational, b: Rational): -1 | 0 | 1 {
  const left = a.num * b.den;
  const right = b.num * a.den;
  if (left > right) return 1;
  if (left < right) return -1;
  return 0;
}

export function formatFraction(raw: string): string {
  return raw.replace(/\s+/g, "");
}

function fractionsEqualText(a: string, b: string): boolean {
  const pa = parseFraction(a);
  const pb = parseFraction(b);
  if (!pa || !pb) return false;
  return compareRationals(pa, pb) === 0;
}

export interface FractionVerifierInput {
  left: string;
  right: string;
  learnerText: string;
  hasUnverifiedSource?: boolean;
}

export function verifyFractionResponse(input: FractionVerifierInput): VerifierResult {
  if (input.hasUnverifiedSource) {
    return {
      domain: "math_fractions",
      answerCorrect: null,
      reasoningStatus: "insufficient_evidence",
      validReasoningPreserved: false,
      shouldDefer: true,
      detectedConcepts: [],
      notes: "Source requires confirmation before grading.",
    };
  }

  const leftVal = parseFraction(input.left);
  const rightVal = parseFraction(input.right);
  if (!leftVal || !rightVal) {
    return {
      domain: "math_fractions",
      answerCorrect: null,
      reasoningStatus: "insufficient_evidence",
      validReasoningPreserved: false,
      shouldDefer: true,
      detectedConcepts: [],
      notes: "Could not parse target fractions.",
    };
  }

  const cmp = compareRationals(leftVal, rightVal);
  const trueLarger = cmp >= 0 ? formatFraction(input.left) : formatFraction(input.right);
  const trueSmaller = cmp >= 0 ? formatFraction(input.right) : formatFraction(input.left);

  const text = input.learnerText.trim();
  const lower = text.toLowerCase();

  // Identify which fraction the learner claims is larger
  const chosenFraction = detectChosenLargerFraction(lower, input.left, input.right);
  const answerCorrect =
    chosenFraction !== null ? fractionsEqualText(chosenFraction, trueLarger) : null;

  // Detect stated conversion equations like "2/7 = 16/35"
  const eqMatches = [...text.matchAll(/(\d+\s*\/\s*\d+)\s*=\s*(\d+\s*\/\s*\d+)/g)];
  let hasValidMethodEquivalence = false;
  let hasArithmeticSlip = false;

  for (const m of eqMatches) {
    const lhs = parseFraction(m[1]);
    const rhs = parseFraction(m[2]);
    if (lhs && rhs) {
      if (compareRationals(lhs, rhs) === 0) {
        hasValidMethodEquivalence = true;
      } else {
        // Check if denominators match a common denominator conversion attempt
        const rawLhsDen = BigInt(m[1].split("/")[1].trim());
        const rawRhsDen = BigInt(m[2].split("/")[1].trim());
        if (rawRhsDen > rawLhsDen && rawRhsDen % rawLhsDen === 0n) {
          hasArithmeticSlip = true;
        }
      }
    }
  }

  // Check cross-multiplication arithmetic slips: e.g. "2*7 = 15"
  const multMatches = [...text.matchAll(/(\d+)\s*[*×x]\s*(\d+)\s*=\s*(\d+)/gi)];
  let hasCrossMultMethod = false;
  for (const m of multMatches) {
    hasCrossMultMethod = true;
    const prod = BigInt(m[1]) * BigInt(m[2]);
    const stated = BigInt(m[3]);
    if (prod !== stated) {
      hasArithmeticSlip = true;
    }
  }

  const mentionsCommonDenom =
    hasValidMethodEquivalence ||
    /common denominator|same denominator|twelfths|fifteenths|thirty-fifths|sixty-thirds|seventiet|twenty-fourths/.test(
      lower,
    );
  const mentionsBenchmark =
    /benchmark|half|1\/2|closer to 1|missing from 1|away from 1|less than half|greater than half|more than half/.test(
      lower,
    );
  const mentionsCrossMult = hasCrossMultMethod || /cross[\s-]?multipl/.test(lower);
  const mentionsSameNumerator =
    /same numerator|equal numerator|numerators are equal|same top|both have.*2|both take|same number of pieces|only when.*numerator/.test(
      lower,
    );
  const mentionsPieceSize =
    /larger piece|bigger piece|smaller piece|fifths are (larger|bigger)|thirds are (larger|bigger)|piece size|split into (fewer|more)/.test(
      lower,
    );
  const mentionsSmallerDenomRule =
    /smaller denominator|smaller bottom|(?<!\/)\b\d+\s+is smaller than\s+\d+(?!\/)|(?<!\/)\b\d+\s*<\s*\d+(?!\/)/.test(
      lower,
    );

  const detectedConcepts: string[] = [];
  if (mentionsCommonDenom) detectedConcepts.push("common_denominator");
  if (mentionsBenchmark) detectedConcepts.push("benchmark");
  if (mentionsCrossMult) detectedConcepts.push("cross_multiplication");
  if (mentionsSameNumerator) detectedConcepts.push("equal_numerators_condition");
  if (mentionsPieceSize) detectedConcepts.push("piece_size_reasoning");

  // Case 1: Arithmetic slip while using a valid general method
  if (hasArithmeticSlip && (mentionsCommonDenom || mentionsCrossMult)) {
    return {
      domain: "math_fractions",
      answerCorrect: answerCorrect ?? false,
      reasoningStatus: "arithmetic_slip",
      validReasoningPreserved: true,
      shouldDefer: false,
      methodDetected: mentionsCommonDenom ? "common_denominator" : "cross_multiplication",
      detectedConcepts,
      notes: "Valid method structure detected, but an intermediate arithmetic computation is off.",
    };
  }

  // Case 2: Learner picked the wrong fraction using the overgeneralized smaller-denominator rule
  const sameNumerators = leftVal.num === rightVal.num;
  if (answerCorrect === false && !sameNumerators && mentionsSmallerDenomRule) {
    return {
      domain: "math_fractions",
      answerCorrect: false,
      reasoningStatus: "invalid_rule_applied",
      validReasoningPreserved: false,
      shouldDefer: false,
      detectedConcepts,
      notes: `Learner applied the smaller-denominator heuristic to unequal numerators (${input.left} vs ${input.right}) and chose ${trueSmaller}.`,
    };
  }

  // Case 3: Correct answer with complete general method (common denominator, benchmark, cross-mult)
  if (answerCorrect === true && (mentionsCommonDenom || mentionsBenchmark || mentionsCrossMult)) {
    const method = mentionsCommonDenom
      ? "common_denominator"
      : mentionsBenchmark
        ? "benchmark"
        : "cross_multiplication";
    return {
      domain: "math_fractions",
      answerCorrect: true,
      reasoningStatus: "complete",
      validReasoningPreserved: true,
      shouldDefer: false,
      methodDetected: method,
      detectedConcepts,
      notes: `Exact fraction comparison matches (${trueLarger} > ${trueSmaller}) with valid ${method} explanation.`,
    };
  }

  // Case 4: Equal-numerator pair (also handles follow-up rule refinements that don't repeat the initial fraction pick)
  if (sameNumerators && answerCorrect !== false) {
    if (mentionsSameNumerator && mentionsPieceSize) {
      return {
        domain: "math_fractions",
        answerCorrect: true,
        reasoningStatus: "complete",
        validReasoningPreserved: true,
        shouldDefer: false,
        methodDetected: "same_numerator_piece_size",
        detectedConcepts,
        notes: "Learner explicitly stated both equal-numerator scope and piece-size rationale.",
      };
    }
    if (answerCorrect === true && (mentionsSmallerDenomRule || mentionsSameNumerator || mentionsPieceSize)) {
      return {
        domain: "math_fractions",
        answerCorrect: true,
        reasoningStatus: "incomplete_rule",
        validReasoningPreserved: true,
        shouldDefer: false,
        detectedConcepts,
        suggestedCounterexample: { left: "1/3", right: "3/5" },
        notes:
          "Final comparison is correct, but either the equal-numerator condition or piece-size rationale is not yet fully established.",
      };
    }
  }

  // Case 5: Correct answer without enough stated reasoning
  if (answerCorrect === true) {
    return {
      domain: "math_fractions",
      answerCorrect: true,
      reasoningStatus: "incomplete_rule",
      validReasoningPreserved: true,
      shouldDefer: false,
      detectedConcepts,
      suggestedCounterexample: sameNumerators ? { left: "1/3", right: "3/5" } : null,
      notes: "Final fraction choice is correct, but reasoning needs clarification.",
    };
  }

  if (answerCorrect === false) {
    return {
      domain: "math_fractions",
      answerCorrect: false,
      reasoningStatus: "wrong_answer",
      validReasoningPreserved: false,
      shouldDefer: false,
      detectedConcepts,
      notes: `Exact arithmetic shows ${trueLarger} is larger than ${trueSmaller}.`,
    };
  }

  return {
    domain: "math_fractions",
    answerCorrect: null,
    reasoningStatus: "insufficient_evidence",
    validReasoningPreserved: false,
    shouldDefer: false,
    detectedConcepts,
    notes: "Response did not clearly commit to a comparison yet.",
  };
}

function detectChosenLargerFraction(
  lower: string,
  leftRaw: string,
  rightRaw: string,
): string | null {
  const left = formatFraction(leftRaw);
  const right = formatFraction(rightRaw);

  const biggerLeft = new RegExp(
    `(${escapeRegex(left)}\\s+(?:is\\s+)?(?:larger|bigger|greater|more|longer|wins)|${escapeRegex(left)}\\s*>\\s*${escapeRegex(right)}|${escapeRegex(right)}\\s+(?:is\\s+)?(?:smaller|less)\\s+than\\s+${escapeRegex(left)}|${escapeRegex(right)}\\s*<\\s*${escapeRegex(left)}|\\b(?:pick|choose|answer is)\\s+${escapeRegex(left)})`,
  );
  const biggerRight = new RegExp(
    `(${escapeRegex(right)}\\s+(?:is\\s+)?(?:larger|bigger|greater|more|longer|wins)|${escapeRegex(right)}\\s*>\\s*${escapeRegex(left)}|${escapeRegex(left)}\\s+(?:is\\s+)?(?:smaller|less)\\s+than\\s+${escapeRegex(right)}|${escapeRegex(left)}\\s*<\\s*${escapeRegex(right)}|\\b(?:pick|choose|answer is)\\s+${escapeRegex(right)})`,
  );

  const lMatch = biggerLeft.test(lower);
  const rMatch = biggerRight.test(lower);
  if (lMatch && !rMatch) return left;
  if (rMatch && !lMatch) return right;

  // Check if response starts directly with one of the fractions (e.g., "2/5 because 5 is smaller than 7")
  const trimmed = lower.trim();
  if (trimmed.startsWith(left) && !new RegExp(`^${escapeRegex(left)}\\s+(?:is\\s+)?(?:smaller|less)`).test(trimmed)) {
    return left;
  }
  if (trimmed.startsWith(right) && !new RegExp(`^${escapeRegex(right)}\\s+(?:is\\s+)?(?:smaller|less)`).test(trimmed)) {
    return right;
  }

  const leftIdx = lower.indexOf(left);
  const rightIdx = lower.indexOf(right);
  if (leftIdx !== -1 && rightIdx === -1) return left;
  if (rightIdx !== -1 && leftIdx === -1) return right;
  return null;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
