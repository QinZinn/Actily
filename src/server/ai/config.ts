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
