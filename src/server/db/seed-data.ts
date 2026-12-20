import type { ItemType, ObjectiveDomain, ObjectiveRubric } from "@/lib/types/domain";

export interface StarterUnitSeed {
  collectionSlug: string;
  collectionTitle: string;
  collectionDescription: string;
  sourceTitle: string;
  sourceFileName: string;
  passages: Array<{
    pageNumber: number;
    sectionTitle: string;
    content: string;
  }>;
  objective: {
    slug: string;
    title: string;
    description: string;
    domain: ObjectiveDomain;
    keyIdeas: string[];
    commonErrors: string[];
    rubricVersion: string;
    rubric: ObjectiveRubric;
  };
  items: Array<{
    prompt: string;
    itemType: ItemType;
    expectedReasoning: string;
    acceptedAlternatives: string[];
    verifierSpec: Record<string, unknown>;
    hintText: string;
    isReservedForDelayed: boolean;
  }>;
}

export const STARTER_UNITS: StarterUnitSeed[] = [
  {
    collectionSlug: "starter-comparing-fractions",
    collectionTitle: "Comparing fractions",
    collectionDescription:
      "Reason about fraction size using piece size, equal numerators, common denominators, and benchmarks instead of fragile shortcuts.",
    sourceTitle: "Comparing Fractions — Core Guide",
    sourceFileName: "comparing-fractions-guide.txt",
    passages: [
      {
        pageNumber: 1,
        sectionTitle: "1. What numerator and denominator mean",
        content:
          "A positive fraction a/b represents a equal parts of a whole split into b equal pieces. The denominator b controls the size of each piece: splitting the same whole into more pieces makes each individual piece smaller. Therefore 1/5 is larger than 1/7.",
      },
      {
        pageNumber: 1,
        sectionTitle: "2. When positive numerators are equal",
        content:
          "When two positive fractions have the same numerator, comparing their denominators works because you are taking the exact same number of pieces, and the smaller denominator means larger pieces. For example, 2/5 > 2/7 because both take 2 pieces, and fifths are larger than sevenths. This shortcut fails when the numerators differ: for 1/3 vs 3/5, thirds are larger than fifths, yet three fifths covers more of the whole than one third.",
      },
      {
        pageNumber: 2,
        sectionTitle: "3. General strategies: common denominators, cross-multiplication, and benchmarks",
        content:
          "When numerators and denominators both differ, rewrite both fractions with a common denominator (e.g., 1/3 = 5/15 and 3/5 = 9/15, so 3/5 > 1/3), compare to a benchmark like 1/2 (1/3 < 1/2 < 3/5), or cross-multiply positive fractions (1×5 = 5 < 3×3 = 9).",
      },
    ],
    objective: {
      slug: "compare-fractions",
      title: "Comparing fractions",
      description:
        "Determine which of two positive fractions is larger and explain why the comparison holds across equal-numerator and general cases.",
      domain: "math_fractions",
      keyIdeas: [
        "A smaller positive denominator means each piece of the same whole is larger.",
        "Comparing denominators alone only works when the positive numerators are equal.",
        "When numerators differ, both piece size and piece count matter (common denominators, benchmarks, or cross-multiplication).",
      ],
      commonErrors: [
        "Treating a smaller denominator as always larger regardless of numerator (e.g., claiming 1/3 > 3/5).",
        "Treating a larger denominator as meaning a larger fraction (whole-number bias).",
        "Valid common-denominator method with an arithmetic slip during multiplication.",
      ],
      rubricVersion: "fractions-v1",
      rubric: {
        version: "fractions-v1",
        coreClaim:
          "Fraction size depends on both how many pieces are taken (numerator) and how large each piece is (denominator).",
        requiredConcepts: [
          "smaller denominator means larger pieces of the same whole",
          "equal numerator condition when comparing denominators directly",
          "account for both numerator and denominator when numerators differ",
        ],
        acceptedAlternatives: [
          "Convert both fractions to a common denominator and compare numerators",
          "Compare both fractions against a benchmark such as 1/2 or 1",
          "Cross-multiply positive fractions and compare products",
          "Convert accurately to decimals and justify size",
        ],
        commonMisconceptions: [
          {
            id: "smaller-denominator-always-larger",
            label: "Smaller denominator always means a larger fraction",
            patternHints: ["smaller denominator", "smaller bottom", "5 is smaller than 7"],
            contrastingCase: "1/3 vs 3/5",
            visualAid: {
              type: "fraction_bars",
              bars: [
                { label: "1/3", numerator: 1, denominator: 3 },
                { label: "3/5", numerator: 3, denominator: 5 },
              ],
            },
          },
        ],
        transferCriteria:
          "Independently compare a new pair of fractions with different numerators and denominators and state a valid justification.",
      },
    },
    items: [
      {
        prompt: "Which is larger, 2/5 or 2/7? Teach me how you decide.",
        itemType: "teach_seed",
        expectedReasoning:
          "2/5 is larger because both fractions take 2 pieces of the same whole, and fifths are larger pieces than sevenths (or 14/35 > 10/35).",
        acceptedAlternatives: [
          "Common denominator: 2/5 = 14/35 and 2/7 = 10/35, so 2/5 is larger.",
          "Same positive numerator (2): smaller denominator means larger pieces, so 2/5 > 2/7.",
        ],
        verifierSpec: {
          left: "2/5",
          right: "2/7",
          larger: "2/5",
          contrastingPair: { left: "1/3", right: "3/5", larger: "3/5" },
        },
        hintText:
          "Think about cutting two identical bars: one into 5 equal pieces and one into 7 equal pieces. You take 2 pieces from each.",
        isReservedForDelayed: false,
      },
      {
        prompt: "Which is larger, 1/3 or 3/5? Explain why your rule works here.",
        itemType: "practice",
        expectedReasoning:
          "3/5 is larger. Even though thirds are larger than fifths, 1/3 is less than 1/2 while 3/5 is greater than 1/2 (or 5/15 < 9/15).",
        acceptedAlternatives: [
          "Common denominator 15: 1/3 = 5/15 and 3/5 = 9/15, so 3/5 > 1/3.",
          "Benchmark 1/2: 1/3 < 1/2 and 3/5 > 1/2, so 3/5 > 1/3.",
        ],
        verifierSpec: { left: "1/3", right: "3/5", larger: "3/5", testsMisconception: true },
        hintText: "Try comparing both 1/3 and 3/5 to 1/2, or rewrite both with denominator 15.",
        isReservedForDelayed: false,
      },
      {
        prompt:
          "Two bakers use identical pans of dough. Baker A uses 3/4 of a pan and Baker B uses 5/6 of a pan. Who used more dough, and how do you know?",
        itemType: "transfer",
        expectedReasoning:
          "5/6 is larger. Rewriting with denominator 12 gives 9/12 vs 10/12, or comparing how much is missing from 1 whole shows 1/6 missing is less than 1/4 missing.",
        acceptedAlternatives: [
          "Common denominator 12: 3/4 = 9/12 and 5/6 = 10/12, so 5/6 > 3/4.",
          "Distance to 1 whole: 3/4 is 1/4 away from 1, 5/6 is 1/6 away from 1; since 1/6 < 1/4, 5/6 is closer to 1 and larger.",
        ],
        verifierSpec: { left: "3/4", right: "5/6", larger: "5/6" },
        hintText:
          "Notice both fractions are one piece short of a full pan, or convert both to twelfths.",
        isReservedForDelayed: false,
      },
      {
        prompt:
          "A runner completes 5/8 of a trail in the morning and 7/12 of an identical trail in the afternoon. Which distance is longer? Justify your answer.",
        itemType: "transfer",
        expectedReasoning:
          "5/8 is larger because 5/8 = 15/24 and 7/12 = 14/24 (15/24 > 14/24).",
        acceptedAlternatives: [
          "Common denominator 24: 5/8 = 15/24 and 7/12 = 14/24.",
          "Cross-multiplication: 5×12 = 60 > 7×8 = 56.",
        ],
        verifierSpec: { left: "5/8", right: "7/12", larger: "5/8" },
        hintText: "Find a common denominator for 8 and 12 (such as 24).",
        isReservedForDelayed: false,
      },
      {
        prompt:
          "Seven-day check: You pour 4/9 of a bottle into glass A and 3/7 of an identical bottle into glass B. Which glass holds more liquid, and why?",
        itemType: "delayed_check",
        expectedReasoning:
          "4/9 is larger because 4/9 = 28/63 and 3/7 = 27/63 (or cross-multiplying gives 28 > 27).",
        acceptedAlternatives: [
          "Common denominator 63: 4/9 = 28/63 and 3/7 = 27/63, so 4/9 > 3/7.",
          "Cross-multiplication: 4×7 = 28 > 3×9 = 27, so 4/9 is larger.",
        ],
        verifierSpec: { left: "4/9", right: "3/7", larger: "4/9" },
        hintText: "Use a common denominator (63) or cross-multiplication to compare 4/9 and 3/7.",
        isReservedForDelayed: true,
      },
      {
        prompt:
          "Follow-up check: Two identical batteries have 7/10 and 5/7 of their charge remaining. Which battery has more charge, and why?",
        itemType: "delayed_check",
        expectedReasoning:
          "5/7 is larger because 7/10 = 49/70 and 5/7 = 50/70 (50/70 > 49/70).",
        acceptedAlternatives: [
          "Common denominator 70: 7/10 = 49/70 and 5/7 = 50/70, so 5/7 > 7/10.",
          "Cross-multiplication: 7×7 = 49 < 5×10 = 50, so 5/7 is larger.",
        ],
        verifierSpec: { left: "7/10", right: "5/7", larger: "5/7" },
        hintText: "Rewrite both with denominator 70 or compare 7×7 against 5×10.",
        isReservedForDelayed: true,
      },
    ],
  },
  {
    collectionSlug: "starter-correlation-vs-causation",
    collectionTitle: "Correlation vs. causation",
    collectionDescription:
      "Distinguish variables that move together from true cause-and-effect relationships by checking confounders, reverse causality, and evidence design.",
    sourceTitle: "Correlation vs. Causation — Field Notes",
    sourceFileName: "correlation-vs-causation-notes.txt",
    passages: [
      {
        pageNumber: 1,
        sectionTitle: "1. What correlation shows—and what it does not",
        content:
          "Correlation means two variables tend to change together in observed data. Correlation alone cannot prove that one variable causes the other. Two variables can rise and fall together because of a third common cause (a confounding variable), reverse causality, or pure coincidence.",
      },
      {
        pageNumber: 1,
        sectionTitle: "2. Common causes (confounders)",
        content:
          "A classic example is ice cream sales and sunburns: both increase sharply in hot, sunny weather. Sunny summer weather is a common cause (confounder) that drives both outdoor sun exposure and demand for cold treats. Banning ice cream would not reduce sunburns.",
      },
      {
        pageNumber: 2,
        sectionTitle: "3. Testing causal claims in new contexts",
        content:
          "To evaluate whether A causes B, ask: (1) Could a third factor cause both A and B? (2) Could B actually be causing A (reverse causality)? (3) What controlled comparison or experiment would isolate A while holding confounders steady?",
      },
    ],
    objective: {
      slug: "correlation-vs-causation",
      title: "Correlation vs. causation",
      description:
        "Explain why two correlated variables do not establish causation, identify plausible confounding variables or reverse causality, and apply that reasoning to unfamiliar scenarios.",
      domain: "conceptual",
      keyIdeas: [
        "Correlation shows co-movement, not proof that one variable causes the other.",
        "A confounding variable (common cause) can drive both variables at once.",
        "Reverse causality occurs when the supposed effect actually triggers the supposed cause.",
        "Establishing causation requires isolating the variable via controlled comparisons or randomized experiments.",
      ],
      commonErrors: [
        "Assuming strong correlation automatically implies direct causation.",
        "Inventing an unsupported direct mechanism instead of checking for a common cause.",
        "Confusing 'not proven causal' with 'proving no causal link is possible'.",
      ],
      rubricVersion: "causation-v1",
      rubric: {
        version: "causation-v1",
        coreClaim:
          "Observed correlation does not establish causation because a third confounding variable, reverse causality, or coincidence can explain the relationship.",
        requiredConcepts: [
          "correlation does not prove causation",
          "common cause or confounding variable",
          "controlled evidence or isolating variables to test causation",
        ],
        acceptedAlternatives: [
          "Identify a plausible third variable (lurking variable, confounder, shared driver) causing both outcomes",
          "Explain reverse causality where the outcome drives the predictor",
          "Propose a controlled comparison or randomized trial holding the confounder constant",
        ],
        commonMisconceptions: [
          {
            id: "direct-causal-leap",
            label: "Treating observed correlation as direct cause-and-effect",
            patternHints: ["causes more sunburns", "proves it causes", "because they rise together"],
            contrastingCase:
              "Cities with more firefighters at a scene also record higher fire damage—do firefighters cause the damage?",
          },
        ],
        transferCriteria:
          "In a new setting, reject a naive causal conclusion and identify a concrete confounder or reverse-causality explanation.",
      },
    },
    items: [
      {
        prompt:
          "Ice cream sales and sunburns both rise during the same months. Does selling more ice cream cause more sunburns? Teach me how you decide.",
        itemType: "teach_seed",
        expectedReasoning:
          "No. Selling ice cream and getting sunburned are correlated because a third common cause—hot, sunny weather—drives both.",
        acceptedAlternatives: [
          "Summer heat / sunny weather is a confounding variable that increases both ice cream purchases and UV exposure.",
          "Correlation alone does not prove causation; holding weather constant would remove the link.",
        ],
        verifierSpec: {
          scenario: "ice-cream-sunburns",
          expectedAnswer: "no",
          confounderKeywords: [
            "sun",
            "sunny",
            "weather",
            "summer",
            "heat",
            "hot",
            "warm",
            "temperature",
            "season",
            "outdoor",
            "confound",
            "common cause",
            "third variable",
            "lurking",
          ],
          causalClaimKeywords: [
            "ice cream causes sunburn",
            "eating ice cream causes",
            "weakens skin",
            "yes it causes",
          ],
        },
        hintText:
          "Ask yourself what changes in the environment during the months when both ice cream sales and sunburns spike.",
        isReservedForDelayed: false,
      },
      {
        prompt:
          "Data from a city shows that fires with more firefighters on site tend to have higher property damage. Someone concludes that sending fewer firefighters will reduce damage. What is wrong with that reasoning?",
        itemType: "practice",
        expectedReasoning:
          "Fire size/severity is a confounding variable (and reverse causality): larger fires cause both more property damage and more firefighters to be dispatched.",
        acceptedAlternatives: [
          "Bigger fires require more firefighters and also cause more damage.",
          "Reverse causality: the severity of the fire drives the number of firefighters sent, not the other way around.",
        ],
        verifierSpec: {
          scenario: "firefighters-damage",
          expectedAnswer: "no",
          confounderKeywords: [
            "size",
            "bigger",
            "larger",
            "severity",
            "severe",
            "worse",
            "confound",
            "common cause",
            "reverse",
            "third variable",
          ],
          causalClaimKeywords: ["firefighters cause damage", "fewer firefighters will reduce"],
        },
        hintText:
          "Think about why a fire department dispatches ten trucks to one fire and only one truck to another.",
        isReservedForDelayed: false,
      },
      {
        prompt:
          "Across elementary students aged 5 to 11, students with larger shoe sizes consistently score higher on reading comprehension tests. Does having bigger feet improve reading ability? Explain what is happening.",
        itemType: "transfer",
        expectedReasoning:
          "No. Age (and years of schooling/development) is a confounding variable: older children have both larger feet and more reading practice.",
        acceptedAlternatives: [
          "Age / grade level is a common cause driving both physical growth and reading skill.",
          "Comparing students of the exact same age would eliminate the correlation.",
        ],
        verifierSpec: {
          scenario: "shoe-size-reading",
          expectedAnswer: "no",
          confounderKeywords: [
            "age",
            "older",
            "growing",
            "growth",
            "grade",
            "schooling",
            "matur",
            "confound",
            "common cause",
            "third variable",
          ],
          causalClaimKeywords: ["bigger feet improve reading", "shoe size causes better reading"],
        },
        hintText:
          "Look at the age range mentioned in the prompt (5 to 11) and ask what grows alongside shoe size.",
        isReservedForDelayed: false,
      },
      {
        prompt:
          "A store notices that days with high umbrella sales also have more traffic accidents. Would stopping umbrella sales make roads safer? Explain why or why not.",
        itemType: "transfer",
        expectedReasoning:
          "No. Rainy weather is a common cause that leads people to buy umbrellas and also makes roads slippery with lower visibility.",
        acceptedAlternatives: [
          "Rain / bad weather is a confounding variable causing both umbrella purchases and accidents.",
        ],
        verifierSpec: {
          scenario: "umbrellas-accidents",
          expectedAnswer: "no",
          confounderKeywords: [
            "rain",
            "storm",
            "weather",
            "wet",
            "slippery",
            "confound",
            "common cause",
            "third variable",
          ],
          causalClaimKeywords: ["umbrellas cause accidents", "stopping umbrella sales"],
        },
        hintText: "What external condition makes people both buy umbrellas and have more accidents?",
        isReservedForDelayed: false,
      },
      {
        prompt:
          "Seven-day check: A hospital survey finds that patients who sleep with their shoes on frequently wake up with headaches. Does wearing shoes to bed cause headaches? Explain your reasoning.",
        itemType: "delayed_check",
        expectedReasoning:
          "No. A common cause—such as heavy alcohol consumption or extreme exhaustion—makes someone both pass out with shoes on and wake up with a headache.",
        acceptedAlternatives: [
          "Heavy drinking / hangover / extreme fatigue is a confounding variable behind both behaviors.",
          "Correlation does not prove causation; a third factor explains both sleeping in shoes and waking with a headache.",
        ],
        verifierSpec: {
          scenario: "shoes-headaches",
          expectedAnswer: "no",
          confounderKeywords: [
            "alcohol",
            "drink",
            "drunk",
            "hangover",
            "exhaust",
            "tired",
            "fatigue",
            "confound",
            "common cause",
            "third variable",
          ],
          causalClaimKeywords: ["shoes cause headaches", "wearing shoes causes"],
        },
        hintText:
          "Think of a situation that would cause someone both to fall asleep fully dressed and to wake up with a headache.",
        isReservedForDelayed: true,
      },
      {
        prompt:
          "Follow-up check: Towns with more coffee shops per square kilometer also have higher average rents. Does opening a coffee shop directly cause town-wide rents to rise? Explain what other explanation fits.",
        itemType: "delayed_check",
        expectedReasoning:
          "Not necessarily. High neighborhood demand, wealth, or population density is a common cause (or reverse causality: coffee shops choose affluent, high-demand areas that already have rising rents).",
        acceptedAlternatives: [
          "Neighborhood prosperity / density / desirability is a confounding factor driving both rents and coffee shops.",
          "Reverse causality: coffee shops open where wealthy customers and high rents already exist.",
        ],
        verifierSpec: {
          scenario: "coffee-shops-rent",
          expectedAnswer: "no",
          confounderKeywords: [
            "wealth",
            "income",
            "demand",
            "density",
            "popular",
            "affluent",
            "gentrif",
            "neighborhood",
            "confound",
            "common cause",
            "reverse",
            "third variable",
          ],
          causalClaimKeywords: ["coffee shops directly cause rent"],
        },
        hintText:
          "Consider both shared neighborhood characteristics and why businesses choose where to open.",
        isReservedForDelayed: true,
      },
    ],
  },
];
