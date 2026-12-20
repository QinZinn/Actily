import {
  boolean,
  customType,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type {
  CitationRef,
  EvidenceState,
  EvidenceUpdate,
  ItemType,
  JevAction,
  MisconceptionStatus,
  ObjectiveDomain,
  ObjectiveRubric,
  SessionStatus,
  SessionSummaryPayload,
  SessionType,
  SourceStatus,
  StudyMode,
  ValidationStatus,
  VisualAidPayload,
} from "@/lib/types/domain";

const vector = customType<{ data: number[] | null; driverData: string | null }>({
  dataType() {
    return "vector(1536)";
  },
  toDriver(value) {
    if (!value) return null;
    return `[${value.join(",")}]`;
  },
  fromDriver(value) {
    if (!value) return null;
    const trimmed = String(value).replace(/^\[|\]$/g, "");
    if (!trimmed) return [];
    return trimmed.split(",").map(Number);
  },
});

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  isGuest: boolean("is_guest").notNull().default(true),
  displayName: text("display_name"),
  interfaceLanguage: text("interface_language").notNull().default("en"),
  studyLanguage: text("study_language").notNull().default("en"),
  grade: text("grade"),
  country: text("country"),
  schoolAffiliation: text("school_affiliation"),
  reminderOptIn: boolean("reminder_opt_in").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const collections = pgTable("collections", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "cascade" }),
  slug: text("slug"),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  isStarter: boolean("is_starter").notNull().default(false),
  isAiOverviewOnly: boolean("is_ai_overview_only").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sources = pgTable("sources", {
  id: uuid("id").defaultRandom().primaryKey(),
  collectionId: uuid("collection_id")
    .notNull()
    .references(() => collections.id, { onDelete: "cascade" }),
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  fileName: text("file_name").notNull(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: integer("size_bytes").notNull().default(0),
  storageKey: text("storage_key"),
  status: text("status").$type<SourceStatus>().notNull().default("queued"),
  errorMessage: text("error_message"),
  pageCount: integer("page_count").notNull().default(1),
  currentVersion: integer("current_version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sourceVersions = pgTable("source_versions", {
  id: uuid("id").defaultRandom().primaryKey(),
  sourceId: uuid("source_id")
    .notNull()
    .references(() => sources.id, { onDelete: "cascade" }),
  versionNumber: integer("version_number").notNull().default(1),
  extractionSummaryJson: jsonb("extraction_summary_json").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const passages = pgTable("passages", {
  id: uuid("id").defaultRandom().primaryKey(),
  sourceId: uuid("source_id")
    .notNull()
    .references(() => sources.id, { onDelete: "cascade" }),
  sourceVersionId: uuid("source_version_id")
    .notNull()
    .references(() => sourceVersions.id, { onDelete: "cascade" }),
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "cascade" }),
  pageNumber: integer("page_number"),
  sectionTitle: text("section_title"),
  sequenceIndex: integer("sequence_index").notNull().default(0),
  content: text("content").notNull(),
  originalLanguage: text("original_language").notNull().default("en"),
  needsReview: boolean("needs_review").notNull().default(false),
  reviewReason: text("review_reason"),
  embedding: vector("embedding"),
  searchText: text("search_text").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const objectives = pgTable("objectives", {
  id: uuid("id").defaultRandom().primaryKey(),
  collectionId: uuid("collection_id")
    .notNull()
    .references(() => collections.id, { onDelete: "cascade" }),
  sourceId: uuid("source_id").references(() => sources.id, { onDelete: "set null" }),
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "cascade" }),
  slug: text("slug").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  domain: text("domain").$type<ObjectiveDomain>().notNull().default("general"),
  keyIdeasJson: jsonb("key_ideas_json").$type<string[]>().notNull().default([]),
  commonErrorsJson: jsonb("common_errors_json").$type<string[]>().notNull().default([]),
  rubricJson: jsonb("rubric_json").$type<ObjectiveRubric>().notNull(),
  rubricVersion: text("rubric_version").notNull().default("v1"),
  prerequisiteIdsJson: jsonb("prerequisite_ids_json").$type<string[]>().notNull().default([]),
  status: text("status").$type<"active" | "needs_review" | "archived">().notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const practiceItems = pgTable("practice_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  objectiveId: uuid("objective_id")
    .notNull()
    .references(() => objectives.id, { onDelete: "cascade" }),
  sourceId: uuid("source_id").references(() => sources.id, { onDelete: "set null" }),
  passageIdsJson: jsonb("passage_ids_json").$type<string[]>().notNull().default([]),
  prompt: text("prompt").notNull(),
  itemType: text("item_type").$type<ItemType>().notNull().default("practice"),
  expectedReasoning: text("expected_reasoning").notNull(),
  acceptedAlternativesJson: jsonb("accepted_alternatives_json").$type<string[]>().notNull().default([]),
  verifierSpecJson: jsonb("verifier_spec_json").$type<Record<string, unknown>>().notNull().default({}),
  hintText: text("hint_text"),
  validationStatus: text("validation_status").$type<ValidationStatus>().notNull().default("unverified"),
  isReservedForDelayed: boolean("is_reserved_for_delayed").notNull().default(false),
  isGeneratedExample: boolean("is_generated_example").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const studySessions = pgTable("study_sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  objectiveId: uuid("objective_id")
    .notNull()
    .references(() => objectives.id, { onDelete: "cascade" }),
  sessionType: text("session_type").$type<SessionType>().notNull().default("study"),
  delayedTaskId: uuid("delayed_task_id"),
  activeMode: text("active_mode").$type<StudyMode>().notNull().default("teach"),
  status: text("status").$type<SessionStatus>().notNull().default("active"),
  activePracticeItemId: uuid("active_practice_item_id").references(() => practiceItems.id, {
    onDelete: "set null",
  }),
  draftText: text("draft_text").notNull().default(""),
  substantiveTurnCount: integer("substantive_turn_count").notNull().default(0),
  unproductiveStreak: integer("unproductive_streak").notNull().default(0),
  unresolvedFlawedExampleJson: jsonb("unresolved_flawed_example_json").$type<{
    turnId: string;
    flawSummary: string;
    flaggedAt: string;
  } | null>(),
  summaryJson: jsonb("summary_json").$type<SessionSummaryPayload | null>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

export const sessionTurns = pgTable(
  "session_turns",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => studySessions.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").$type<"learner" | "may" | "tutor" | "system">().notNull(),
    mode: text("mode").$type<StudyMode>().notNull(),
    content: text("content").notNull(),
    citationsJson: jsonb("citations_json").$type<CitationRef[]>().notNull().default([]),
    practiceItemId: uuid("practice_item_id").references(() => practiceItems.id, {
      onDelete: "set null",
    }),
    assistanceRevealed: boolean("assistance_revealed").notNull().default(false),
    isFlawedExample: boolean("is_flawed_example").notNull().default(false),
    isGeneratedExample: boolean("is_generated_example").notNull().default(false),
    visualAidJson: jsonb("visual_aid_json").$type<VisualAidPayload | null>(),
    idempotencyKey: text("idempotency_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("session_turns_session_idempotency_idx").on(
      table.sessionId,
      table.idempotencyKey,
    ),
  ],
);

export const jevDecisions = pgTable("jev_decisions", {
  id: uuid("id").defaultRandom().primaryKey(),
  sessionId: uuid("session_id")
    .notNull()
    .references(() => studySessions.id, { onDelete: "cascade" }),
  objectiveId: uuid("objective_id")
    .notNull()
    .references(() => objectives.id, { onDelete: "cascade" }),
  learnerTurnId: uuid("learner_turn_id")
    .notNull()
    .references(() => sessionTurns.id, { onDelete: "cascade" }),
  action: text("action").$type<JevAction>().notNull(),
  evidenceTurnIdsJson: jsonb("evidence_turn_ids_json").$type<string[]>().notNull().default([]),
  reason: text("reason").notNull(),
  misconception: text("misconception").$type<MisconceptionStatus>().notNull().default("none"),
  evidenceUpdatesJson: jsonb("evidence_updates_json").$type<EvidenceUpdate[]>().notNull().default([]),
  nextItemId: uuid("next_item_id").references(() => practiceItems.id, { onDelete: "set null" }),
  verifierResultJson: jsonb("verifier_result_json").$type<Record<string, unknown>>().notNull().default({}),
  modelId: text("model_id").notNull(),
  promptVersion: text("prompt_version").notNull().default("jev-v1"),
  rawOutputJson: jsonb("raw_output_json").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const objectiveEvidence = pgTable(
  "objective_evidence",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    objectiveId: uuid("objective_id")
      .notNull()
      .references(() => objectives.id, { onDelete: "cascade" }),
    recallState: text("recall_state").$type<EvidenceState>().notNull().default("not_attempted"),
    explanationState: text("explanation_state")
      .$type<EvidenceState>()
      .notNull()
      .default("not_attempted"),
    transferState: text("transfer_state").$type<EvidenceState>().notNull().default("not_attempted"),
    retentionState: text("retention_state")
      .$type<EvidenceState>()
      .notNull()
      .default("not_attempted"),
    hasDeferredAttempt: boolean("has_deferred_attempt").notNull().default(false),
    confirmedMisconception: text("confirmed_misconception"),
    misconceptionRetested: boolean("misconception_retested").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("objective_evidence_user_obj_idx").on(table.userId, table.objectiveId),
  ],
);

export const evidenceEvents = pgTable("evidence_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  objectiveId: uuid("objective_id")
    .notNull()
    .references(() => objectives.id, { onDelete: "cascade" }),
  dimension: text("dimension").$type<"recall" | "explanation" | "transfer" | "retention">().notNull(),
  previousState: text("previous_state").$type<EvidenceState>().notNull(),
  newState: text("new_state").$type<EvidenceState>().notNull(),
  sourceTurnId: uuid("source_turn_id").references(() => sessionTurns.id, { onDelete: "set null" }),
  decisionId: uuid("decision_id").references(() => jevDecisions.id, { onDelete: "set null" }),
  rubricVersion: text("rubric_version").notNull().default("v1"),
  assisted: boolean("assisted").notNull().default(false),
  deferred: boolean("deferred").notNull().default(false),
  disputed: boolean("disputed").notNull().default(false),
  disputeNote: text("dispute_note"),
  reason: text("reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const itemExposures = pgTable(
  "item_exposures",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    practiceItemId: uuid("practice_item_id")
      .notNull()
      .references(() => practiceItems.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => studySessions.id, { onDelete: "cascade" }),
    exposedAt: timestamp("exposed_at", { withTimezone: true }).notNull().defaultNow(),
    solutionRevealed: boolean("solution_revealed").notNull().default(false),
    assisted: boolean("assisted").notNull().default(false),
    outcome: text("outcome"),
    idempotencyKey: text("idempotency_key"),
  },
  (table) => [
    uniqueIndex("item_exposures_user_item_session_idx").on(
      table.userId,
      table.practiceItemId,
      table.sessionId,
    ),
  ],
);

export const flashcards = pgTable("flashcards", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  objectiveId: uuid("objective_id")
    .notNull()
    .references(() => objectives.id, { onDelete: "cascade" }),
  sourcePassageId: uuid("source_passage_id").references(() => passages.id, { onDelete: "set null" }),
  front: text("front").notNull(),
  back: text("back").notNull(),
  origin: text("origin").$type<"passage" | "misconception" | "mistake" | "manual">().notNull().default("manual"),
  status: text("status").$type<"suggested" | "accepted" | "dismissed">().notNull().default("accepted"),
  fsrsStateJson: jsonb("fsrs_state_json").$type<Record<string, unknown>>().notNull().default({}),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull().defaultNow(),
  snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const cardReviews = pgTable(
  "card_reviews",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    cardId: uuid("card_id")
      .notNull()
      .references(() => flashcards.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    rating: text("rating").$type<"again" | "hard" | "good" | "easy">().notNull(),
    scheduledDays: integer("scheduled_days").notNull().default(0),
    elapsedDays: integer("elapsed_days").notNull().default(0),
    previousStateJson: jsonb("previous_state_json").$type<Record<string, unknown>>().notNull().default({}),
    newStateJson: jsonb("new_state_json").$type<Record<string, unknown>>().notNull().default({}),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull().defaultNow(),
    idempotencyKey: text("idempotency_key"),
  },
  (table) => [
    uniqueIndex("card_reviews_user_card_idempotency_idx").on(
      table.userId,
      table.cardId,
      table.idempotencyKey,
    ),
  ],
);

export const delayedTasks = pgTable("delayed_tasks", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  objectiveId: uuid("objective_id")
    .notNull()
    .references(() => objectives.id, { onDelete: "cascade" }),
  practiceItemId: uuid("practice_item_id")
    .notNull()
    .references(() => practiceItems.id, { onDelete: "cascade" }),
  triggerEvidenceEventId: uuid("trigger_evidence_event_id").references(() => evidenceEvents.id, {
    onDelete: "set null",
  }),
  scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
  snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  status: text("status")
    .$type<"scheduled" | "due" | "completed" | "snoozed" | "deferred">()
    .notNull()
    .default("scheduled"),
  interveningPracticeCount: integer("intervening_practice_count").notNull().default(0),
  actualDelaySeconds: integer("actual_delay_seconds"),
  outcome: text("outcome"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const backgroundJobs = pgTable("background_jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  type: text("type").$type<"ingest_source" | "generate_items">().notNull(),
  payloadJson: jsonb("payload_json").$type<Record<string, unknown>>().notNull().default({}),
  status: text("status").$type<"queued" | "processing" | "completed" | "failed">().notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0),
  maxAttempts: integer("max_attempts").notNull().default(3),
  lastError: text("last_error"),
  lockedAt: timestamp("locked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
