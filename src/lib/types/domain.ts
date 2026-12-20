import { z } from "zod";

export const EvidenceDimensionSchema = z.enum([
  "recall",
  "explanation",
  "transfer",
  "retention",
]);
export type EvidenceDimension = z.infer<typeof EvidenceDimensionSchema>;

export const EvidenceStateSchema = z.enum([
  "not_attempted",
  "with_help",
  "independent",
  "needs_recheck",
]);
export type EvidenceState = z.infer<typeof EvidenceStateSchema>;

export const StudyModeSchema = z.enum(["explore", "teach", "practice"]);
export type StudyMode = z.infer<typeof StudyModeSchema>;

export const SessionStatusSchema = z.enum(["active", "paused", "completed", "exited"]);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const SessionTypeSchema = z.enum(["study", "delayed_check"]);
export type SessionType = z.infer<typeof SessionTypeSchema>;

export const SourceStatusSchema = z.enum([
  "queued",
  "processing",
  "needs_review",
  "ready",
  "failed",
]);
export type SourceStatus = z.infer<typeof SourceStatusSchema>;

export const ObjectiveDomainSchema = z.enum([
  "math_fractions",
  "conceptual",
  "general",
]);
export type ObjectiveDomain = z.infer<typeof ObjectiveDomainSchema>;

export const ItemTypeSchema = z.enum([
  "teach_seed",
  "practice",
  "transfer",
  "delayed_check",
]);
export type ItemType = z.infer<typeof ItemTypeSchema>;

export const ValidationStatusSchema = z.enum(["verified", "unverified", "rejected"]);
export type ValidationStatus = z.infer<typeof ValidationStatusSchema>;

export const JevActionSchema = z.enum([
  "honor_request",
  "defer",
  "clarify",
  "check_calculation",
  "address_misconception",
  "change_representation",
  "offer_transfer",
  "record_success",
  "summarize",
]);
export type JevAction = z.infer<typeof JevActionSchema>;

export const MisconceptionStatusSchema = z.enum([
  "none",
  "unconfirmed",
  "confirmed",
  "resolved",
]);
export type MisconceptionStatus = z.infer<typeof MisconceptionStatusSchema>;

export const EvidenceUpdateSchema = z.object({
  dimension: EvidenceDimensionSchema,
  newState: EvidenceStateSchema,
  deferred: z.boolean().optional(),
});
export type EvidenceUpdate = z.infer<typeof EvidenceUpdateSchema>;

export const JevDecisionOutputSchema = z.object({
  action: JevActionSchema,
  objectiveId: z.string().min(1),
  evidenceTurnIds: z.array(z.string()),
  reason: z.string().min(1),
  misconception: MisconceptionStatusSchema,
  misconceptionDetail: z.string().nullable().optional(),
  evidenceUpdates: z.array(EvidenceUpdateSchema),
  nextItemId: z.string().nullable(),
});
export type JevDecisionOutput = z.infer<typeof JevDecisionOutputSchema>;

export const FsrsRatingSchema = z.enum(["again", "hard", "good", "easy"]);
export type FsrsRating = z.infer<typeof FsrsRatingSchema>;

export interface ObjectiveRubric {
  version: string;
  coreClaim: string;
  requiredConcepts: string[];
  acceptedAlternatives: string[];
  commonMisconceptions: Array<{
    id: string;
    label: string;
    patternHints: string[];
    contrastingCase: string;
    visualAid?: {
      type: "fraction_bars";
      bars: Array<{ label: string; numerator: number; denominator: number }>;
    };
  }>;
  transferCriteria: string;
}

export interface CitationRef {
  passageId: string;
  sourceId: string;
  sourceTitle: string;
  pageNumber: number | null;
  sectionTitle: string | null;
  quote: string;
  originalLanguage: string;
}

export interface VisualAidPayload {
  type: "fraction_bars";
  title: string;
  caption: string;
  bars: Array<{
    label: string;
    numerator: number;
    denominator: number;
  }>;
}

export interface SessionSummaryPayload {
  originalClaim: string | null;
  revision: string | null;
  successfulAction: string | null;
  nextStep: string | null;
  unresolvedGaps: string[];
}
