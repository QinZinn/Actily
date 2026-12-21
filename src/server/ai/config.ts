import { AiConfigurationError } from "./errors";

export type AiRole = "may" | "jev" | "tutor" | "ingest" | "ocr" | "embedding";

const ROLE_ENV_KEYS: Record<AiRole, string> = {
  may: "OPENROUTER_MODEL_MAY",
  jev: "OPENROUTER_MODEL_JEV",
  tutor: "OPENROUTER_MODEL_TUTOR",
  ingest: "OPENROUTER_MODEL_INGEST",
  ocr: "OPENROUTER_MODEL_OCR",
  embedding: "OPENROUTER_MODEL_EMBEDDING",
};

export type EnvMap = Record<string, string | undefined>;

export function resolveModelForRole(
  role: AiRole,
  env: EnvMap = process.env,
): string {
  const roleKey = ROLE_ENV_KEYS[role];
  const explicit = env[roleKey]?.trim();
  if (explicit) return explicit;

  if (role !== "ocr" && role !== "embedding") {
    const fallback = env.OPENROUTER_DEFAULT_MODEL?.trim();
    if (fallback) return fallback;
  }

  throw new AiConfigurationError(
    `OpenRouter model not configured for role "${role}". Set ${roleKey}${
      role !== "ocr" && role !== "embedding" ? " or OPENROUTER_DEFAULT_MODEL" : ""
    } in environment variables.`,
  );
}

export function resolveOptionalModelForRole(
  role: AiRole,
  env: EnvMap = process.env,
): string | null {
  try {
    return resolveModelForRole(role, env);
  } catch {
    return null;
  }
}

export function getOpenRouterBaseUrl(env: EnvMap = process.env): string {
  return (env.OPENROUTER_BASE_URL?.trim() || "https://openrouter.ai/api/v1").replace(
    /\/+$/,
    "",
  );
}

export type JevApiMode = "auto" | "decisions" | "chat";

export function resolveJevApiMode(env: EnvMap = process.env): JevApiMode {
  const raw = env.OPENROUTER_JEV_API_MODE?.trim().toLowerCase();
  if (raw === "decisions" || raw === "chat" || raw === "auto") {
    return raw;
  }
  return "auto";
}

export function hasDedicatedJevModel(env: EnvMap = process.env): boolean {
  const jev = env.OPENROUTER_MODEL_JEV?.trim();
  const def = env.OPENROUTER_DEFAULT_MODEL?.trim();
  return Boolean(jev && jev !== def);
}

export function resolveReasoningEffort(env: EnvMap = process.env): string | null {
  const raw = env.OPENROUTER_REASONING_EFFORT?.trim().toLowerCase();
  if (raw === "none" || raw === "off" || raw === "false") return null;
  if (raw === "minimal" || raw === "low" || raw === "medium" || raw === "high") {
    return raw;
  }
  return "low";
}

export function resolveDefaultMaxTokens(env: EnvMap = process.env): number {
  const parsed = Number(env.OPENROUTER_MAX_TOKENS);
  if (Number.isFinite(parsed) && parsed >= 256 && parsed <= 32_000) {
    return Math.floor(parsed);
  }
  return 2400;
}
