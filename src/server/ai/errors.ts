export class AiConfigurationError extends Error {
  readonly code = "AI_CONFIGURATION_ERROR";
  readonly status = 503;

  constructor(message: string) {
    super(message);
    this.name = "AiConfigurationError";
  }
}

export class AiProviderUnavailableError extends Error {
  readonly code = "AI_UNAVAILABLE";
  readonly status = 503;

  constructor(message: string) {
    super(message);
    this.name = "AiProviderUnavailableError";
  }
}
