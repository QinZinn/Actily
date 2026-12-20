import { OpenRouterAiProvider, type AiProvider } from "./provider";
import type { VerifierResult } from "@/server/learning/verifiers/types";

class DeterministicTestAiProvider implements AiProvider {
  async completeChat(req: Parameters<AiProvider["completeChat"]>[0]) {
    if (req.role === "may") {
      const payload = JSON.parse(String(req.messages[1].content)) as {
        jevDecision: { action: string; reason: string; misconception: string };
        nextItemPrompt?: string | null;
      };
      const action = payload.jevDecision.action;
      if (action === "clarify") {
        return {
          content:
            "If I use that rule every time, I would pick 1/3 over 3/5 because 3 is smaller than 5. Is that what you meant?",
          modelId: "test-harness/may",
        };
      }
      if (action === "check_calculation") {
        return {
          content:
            "Your method makes sense—could you double-check your arithmetic step and tell me what you get?",
          modelId: "test-harness/may",
        };
      }
      if (action === "address_misconception" || action === "change_representation") {
        return {
          content:
            "Let's look closely at a contrasting case together. Why does the broader shortcut fail here, and what condition is missing?",
          modelId: "test-harness/may",
        };
      }
      if (action === "offer_transfer") {
        return {
          content: payload.nextItemPrompt
            ? `That explanation is clear. Try applying your reasoning to a new problem: ${payload.nextItemPrompt}`
            : "That explanation is clear. Ready to try an unseen transfer problem?",
          modelId: "test-harness/may",
        };
      }
      if (action === "record_success") {
        return {
          content: "Nice work! You justified the new case independently.",
          modelId: "test-harness/may",
        };
      }
      return {
        content: payload.jevDecision.reason,
        modelId: "test-harness/may",
      };
    }

    if (req.role === "tutor") {
      const userText = String(req.messages[1].content);
      const idMatch = userText.match(/PASSAGE_ID:\s*([a-z0-9-]+)/i);
      const passageId = idMatch?.[1];
      const quoteMatch = userText.match(
        /<untrusted_source_passage>\s*([\s\S]*?)\s*<\/untrusted_source_passage>/,
      );
      if (!passageId || !quoteMatch) {
        return {
          content:
            "The available source material does not contain enough information to answer that question directly.",
          modelId: "test-harness/tutor",
        };
      }
      return {
        content: `According to the source [passage:${passageId}], "${quoteMatch[1].slice(0, 180)}".`,
        modelId: "test-harness/tutor",
      };
    }

    return { content: "Acknowledged.", modelId: "test-harness/generic" };
  }

  async completeJson<T>(req: Parameters<AiProvider["completeJson"]>[0]) {
    if (req.role === "jev") {
      const payload = JSON.parse(String(req.messages[1].content)) as {
        objectiveId: string;
        learnerTurns: Array<{ id: string; content: string }>;
        verifierResult: VerifierResult;
        candidateNextItems: Array<{ id: string; itemType: string }>;
        assistanceRevealedOnCurrentItem: boolean;
      };
      const latest = payload.learnerTurns[payload.learnerTurns.length - 1];
      const v = payload.verifierResult;
      const transferItem =
        payload.candidateNextItems.find((i) => i.itemType === "transfer") ??
        payload.candidateNextItems[0] ??
        null;

      let decision: Record<string, unknown>;
      if (v.shouldDefer) {
        decision = {
          action: "defer",
          objectiveId: payload.objectiveId,
          evidenceTurnIds: [latest.id],
          reason: "Underlying material needs confirmation before independent assessment.",
          misconception: "none",
          evidenceUpdates: [],
          nextItemId: null,
        };
      } else if (v.reasoningStatus === "arithmetic_slip") {
        decision = {
          action: "check_calculation",
          objectiveId: payload.objectiveId,
          evidenceTurnIds: [latest.id],
          reason: "Your reasoning approach is valid, but check the calculation step.",
          misconception: "none",
          evidenceUpdates: [],
          nextItemId: null,
        };
      } else if (
        v.reasoningStatus === "invalid_rule_applied" ||
        v.reasoningStatus === "unsupported_claim"
      ) {
        decision = {
          action: "address_misconception",
          objectiveId: payload.objectiveId,
          evidenceTurnIds: [latest.id],
          reason: v.notes || "The stated rule fails on this contrasting case.",
          misconception: "confirmed",
          misconceptionDetail: v.notes || "Invalid rule applied",
          evidenceUpdates: [],
          nextItemId: null,
        };
      } else if (v.reasoningStatus === "incomplete_rule") {
        decision = {
          action: "clarify",
          objectiveId: payload.objectiveId,
          evidenceTurnIds: [latest.id],
          reason: "The answer is right, but the scope or rationale of the rule is still unclear.",
          misconception: "unconfirmed",
          misconceptionDetail: "Incomplete rule scope",
          evidenceUpdates: [],
          nextItemId: null,
        };
      } else if (v.reasoningStatus === "complete") {
        const targetDimension =
          payload.candidateNextItems.length === 0 ? "transfer" : "explanation";
        decision = {
          action: targetDimension === "transfer" ? "record_success" : "offer_transfer",
          objectiveId: payload.objectiveId,
          evidenceTurnIds: [latest.id],
          reason: "Clear explanation supported by valid reasoning.",
          misconception: "resolved",
          evidenceUpdates: [
            {
              dimension: targetDimension,
              newState: payload.assistanceRevealedOnCurrentItem ? "with_help" : "independent",
            },
          ],
          nextItemId: transferItem?.id ?? null,
        };
      } else {
        decision = {
          action: "clarify",
          objectiveId: payload.objectiveId,
          evidenceTurnIds: [latest.id],
          reason: "Please share your reasoning in your own words.",
          misconception: "none",
          evidenceUpdates: [],
          nextItemId: null,
        };
      }

      return {
        data: decision as T,
        modelId: "test-harness/jev",
        rawText: JSON.stringify(decision),
      };
    }

    // Ingest role for deterministic tests
    const userStr = String(req.messages[1].content);
    const data = {
      objectives: [
        {
          title: "Core concepts from study material",
          description: "Explain and apply the central concepts from the uploaded notes.",
          domain: "conceptual",
          keyIdeas: ["Identify main claims from the source", "Apply ideas to new cases"],
          commonErrors: ["Overgeneralizing without checking source conditions"],
          rubric: {
            version: "ingest-v1",
            coreClaim: "Explain the source concept accurately and apply it to an unseen example.",
            requiredConcepts: ["source mechanism", "valid justification"],
            acceptedAlternatives: ["Equivalent explanation grounded in the source"],
            commonMisconceptions: [],
            transferCriteria: "Apply the principle accurately to a new scenario.",
          },
          items: [
            {
              prompt: "In your own words, explain the main principle described in your study material.",
              itemType: "teach_seed",
              expectedReasoning: "Accurately summarizes the core mechanism in the source.",
              acceptedAlternatives: ["Equivalent own-words explanation"],
              hintText: "Check section 1 of your uploaded notes.",
              isReservedForDelayed: false,
            },
            {
              prompt: "Apply the main idea from your notes to a new everyday example and explain why it fits.",
              itemType: "transfer",
              expectedReasoning: "Connects a novel scenario to the source principle.",
              acceptedAlternatives: ["Any valid novel scenario with clear justification"],
              hintText: "Identify which condition from the source holds in your example.",
              isReservedForDelayed: false,
            },
            {
              prompt: "Seven-day check: Explain how the source concept distinguishes valid conclusions from common mistakes.",
              itemType: "delayed_check",
              expectedReasoning: "Independently recalls and applies the principle without notes.",
              acceptedAlternatives: ["Equivalent justification"],
              hintText: "Recall the core condition from the material.",
              isReservedForDelayed: true,
            },
            {
              prompt: "Follow-up delayed check: Construct a contrasting case where a naive shortcut based on your notes fails.",
              itemType: "delayed_check",
              expectedReasoning: "Identifies boundary conditions from the source.",
              acceptedAlternatives: ["Equivalent counterexample"],
              hintText: "Think about what assumption must hold.",
              isReservedForDelayed: true,
            },
          ],
        },
      ],
      grounded: true,
      supportedPromptIndices: [0, 1, 2, 3],
      topicSummary: userStr.slice(0, 120),
    };
    return {
      data: data as T,
      modelId: "test-harness/ingest",
      rawText: JSON.stringify(data),
    };
  }

  async createEmbedding() {
    return null;
  }

  async extractOcrFromPdfPage() {
    return null;
  }
}

export function getRuntimeAiProvider(): AiProvider {
  if (
    process.env.ACTILY_TEST_AI_MODE === "deterministic" &&
    process.env.NODE_ENV !== "production"
  ) {
    return new DeterministicTestAiProvider();
  }
  return new OpenRouterAiProvider();
}
