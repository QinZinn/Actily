export const INITIAL_MIGRATION_SQL = `
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,
  password_hash text,
  is_guest boolean NOT NULL DEFAULT true,
  display_name text,
  interface_language text NOT NULL DEFAULT 'en',
  study_language text NOT NULL DEFAULT 'en',
  grade text,
  country text,
  school_affiliation text,
  reminder_opt_in boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid REFERENCES users(id) ON DELETE CASCADE,
  slug text,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  is_starter boolean NOT NULL DEFAULT false,
  is_ai_overview_only boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id uuid NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  owner_id uuid REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL DEFAULT 0,
  storage_key text,
  status text NOT NULL DEFAULT 'queued',
  error_message text,
  page_count integer NOT NULL DEFAULT 1,
  current_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS source_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  version_number integer NOT NULL DEFAULT 1,
  extraction_summary_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS passages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  source_version_id uuid NOT NULL REFERENCES source_versions(id) ON DELETE CASCADE,
  owner_id uuid REFERENCES users(id) ON DELETE CASCADE,
  page_number integer,
  section_title text,
  sequence_index integer NOT NULL DEFAULT 0,
  content text NOT NULL,
  original_language text NOT NULL DEFAULT 'en',
  needs_review boolean NOT NULL DEFAULT false,
  review_reason text,
  embedding vector(1536),
  search_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS objectives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id uuid NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  source_id uuid REFERENCES sources(id) ON DELETE SET NULL,
  owner_id uuid REFERENCES users(id) ON DELETE CASCADE,
  slug text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  domain text NOT NULL DEFAULT 'general',
  key_ideas_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  common_errors_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  rubric_json jsonb NOT NULL,
  rubric_version text NOT NULL DEFAULT 'v1',
  prerequisite_ids_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS practice_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  objective_id uuid NOT NULL REFERENCES objectives(id) ON DELETE CASCADE,
  source_id uuid REFERENCES sources(id) ON DELETE SET NULL,
  passage_ids_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  prompt text NOT NULL,
  item_type text NOT NULL DEFAULT 'practice',
  expected_reasoning text NOT NULL,
  accepted_alternatives_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  verifier_spec_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  hint_text text,
  validation_status text NOT NULL DEFAULT 'unverified',
  is_reserved_for_delayed boolean NOT NULL DEFAULT false,
  is_generated_example boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS study_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  objective_id uuid NOT NULL REFERENCES objectives(id) ON DELETE CASCADE,
  session_type text NOT NULL DEFAULT 'study',
  delayed_task_id uuid,
  active_mode text NOT NULL DEFAULT 'teach',
  status text NOT NULL DEFAULT 'active',
  active_practice_item_id uuid REFERENCES practice_items(id) ON DELETE SET NULL,
  draft_text text NOT NULL DEFAULT '',
  substantive_turn_count integer NOT NULL DEFAULT 0,
  unproductive_streak integer NOT NULL DEFAULT 0,
  unresolved_flawed_example_json jsonb,
  summary_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE TABLE IF NOT EXISTS session_turns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES study_sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL,
  mode text NOT NULL,
  content text NOT NULL,
  citations_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  practice_item_id uuid REFERENCES practice_items(id) ON DELETE SET NULL,
  assistance_revealed boolean NOT NULL DEFAULT false,
  is_flawed_example boolean NOT NULL DEFAULT false,
  is_generated_example boolean NOT NULL DEFAULT false,
  visual_aid_json jsonb,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS session_turns_session_idempotency_idx
  ON session_turns (session_id, idempotency_key);

CREATE TABLE IF NOT EXISTS jev_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES study_sessions(id) ON DELETE CASCADE,
  objective_id uuid NOT NULL REFERENCES objectives(id) ON DELETE CASCADE,
  learner_turn_id uuid NOT NULL REFERENCES session_turns(id) ON DELETE CASCADE,
  action text NOT NULL,
  evidence_turn_ids_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  reason text NOT NULL,
  misconception text NOT NULL DEFAULT 'none',
  evidence_updates_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  next_item_id uuid REFERENCES practice_items(id) ON DELETE SET NULL,
  verifier_result_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  model_id text NOT NULL,
  prompt_version text NOT NULL DEFAULT 'jev-v1',
  raw_output_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS objective_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  objective_id uuid NOT NULL REFERENCES objectives(id) ON DELETE CASCADE,
  recall_state text NOT NULL DEFAULT 'not_attempted',
  explanation_state text NOT NULL DEFAULT 'not_attempted',
  transfer_state text NOT NULL DEFAULT 'not_attempted',
  retention_state text NOT NULL DEFAULT 'not_attempted',
  has_deferred_attempt boolean NOT NULL DEFAULT false,
  confirmed_misconception text,
  misconception_retested boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS objective_evidence_user_obj_idx
  ON objective_evidence (user_id, objective_id);

CREATE TABLE IF NOT EXISTS evidence_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  objective_id uuid NOT NULL REFERENCES objectives(id) ON DELETE CASCADE,
  dimension text NOT NULL,
  previous_state text NOT NULL,
  new_state text NOT NULL,
  source_turn_id uuid REFERENCES session_turns(id) ON DELETE SET NULL,
  decision_id uuid REFERENCES jev_decisions(id) ON DELETE SET NULL,
  rubric_version text NOT NULL DEFAULT 'v1',
  assisted boolean NOT NULL DEFAULT false,
  deferred boolean NOT NULL DEFAULT false,
  disputed boolean NOT NULL DEFAULT false,
  dispute_note text,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS item_exposures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  practice_item_id uuid NOT NULL REFERENCES practice_items(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES study_sessions(id) ON DELETE CASCADE,
  exposed_at timestamptz NOT NULL DEFAULT now(),
  solution_revealed boolean NOT NULL DEFAULT false,
  assisted boolean NOT NULL DEFAULT false,
  outcome text,
  idempotency_key text
);

CREATE UNIQUE INDEX IF NOT EXISTS item_exposures_user_item_session_idx
  ON item_exposures (user_id, practice_item_id, session_id);

CREATE TABLE IF NOT EXISTS flashcards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  objective_id uuid NOT NULL REFERENCES objectives(id) ON DELETE CASCADE,
  source_passage_id uuid REFERENCES passages(id) ON DELETE SET NULL,
  front text NOT NULL,
  back text NOT NULL,
  origin text NOT NULL DEFAULT 'manual',
  status text NOT NULL DEFAULT 'accepted',
  fsrs_state_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  due_at timestamptz NOT NULL DEFAULT now(),
  snoozed_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS card_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id uuid NOT NULL REFERENCES flashcards(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating text NOT NULL,
  scheduled_days integer NOT NULL DEFAULT 0,
  elapsed_days integer NOT NULL DEFAULT 0,
  previous_state_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  new_state_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  idempotency_key text
);

CREATE UNIQUE INDEX IF NOT EXISTS card_reviews_user_card_idempotency_idx
  ON card_reviews (user_id, card_id, idempotency_key);

CREATE TABLE IF NOT EXISTS delayed_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  objective_id uuid NOT NULL REFERENCES objectives(id) ON DELETE CASCADE,
  practice_item_id uuid NOT NULL REFERENCES practice_items(id) ON DELETE CASCADE,
  trigger_evidence_event_id uuid REFERENCES evidence_events(id) ON DELETE SET NULL,
  scheduled_for timestamptz NOT NULL,
  snoozed_until timestamptz,
  completed_at timestamptz,
  status text NOT NULL DEFAULT 'scheduled',
  intervening_practice_count integer NOT NULL DEFAULT 0,
  actual_delay_seconds integer,
  outcome text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS background_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued',
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  last_error text,
  locked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS collections_starter_slug_idx
  ON collections (slug) WHERE is_starter = true;
CREATE UNIQUE INDEX IF NOT EXISTS objectives_collection_slug_idx
  ON objectives (collection_id, slug);
CREATE INDEX IF NOT EXISTS passages_owner_source_idx ON passages (owner_id, source_id);
CREATE INDEX IF NOT EXISTS objectives_collection_idx ON objectives (collection_id);
CREATE INDEX IF NOT EXISTS practice_items_objective_idx ON practice_items (objective_id);
CREATE INDEX IF NOT EXISTS study_sessions_user_idx ON study_sessions (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS flashcards_user_due_idx ON flashcards (user_id, due_at);
CREATE INDEX IF NOT EXISTS delayed_tasks_user_due_idx ON delayed_tasks (user_id, scheduled_for);
CREATE INDEX IF NOT EXISTS background_jobs_status_idx ON background_jobs (status, created_at);
`;
