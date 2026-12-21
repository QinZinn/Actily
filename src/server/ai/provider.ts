import {
  getOpenRouterBaseUrl,
  hasDedicatedJevModel,
  resolveDefaultMaxTokens,
  resolveJevApiMode,
  resolveModelForRole,
  resolveOptionalModelForRole,
  resolveReasoningEffort,
  type AiRole,
  type EnvMap,
  type JevApiMode,
} from "./config";
import { AiProviderUnavailableError } from "./errors";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content:
    | string
    | Array<
        | { type: "text"; text: string }
        | {
            type: "file";
            file: {
              filename: string;
              file_data: string;
            };
          }
      >;
}

export interface ChatCompletionRequest {
  role: AiRole;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
}

export interface ChatCompletionResult {
  content: string;
  modelId: string;
}

export interface DecisionQuestion {
  type: "choice" | "noul" | "score" | "extract_text";
  instructions: string;
  criteria?: {
    options?: Record<string, string>;
    [key: string]: unknown;
  };
}

export interface DecisionRequest {
  role: AiRole;
  state: string | Record<string, unknown>;
  questions: Record<string, DecisionQuestion>;
}

export interface DecisionAnswerEntry {
  type?: string;
  value?: unknown;
  choice?: string;
  noul?: number;
  score?: number;
  probabilities?: Record<string, number>;
  confidence?: number;
}

export interface DecisionResponse {
  answers: Record<string, DecisionAnswerEntry>;
  modelId: string;
  raw: Record<string, unknown>;
}

export class DecisionEndpointUnsupportedError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "DecisionEndpointUnsupportedError";
    this.status = status;
  }
}

export interface AiProvider {
  completeChat(req: ChatCompletionRequest): Promise<ChatCompletionResult>;
  completeJson<T>(
    req: ChatCompletionRequest,
  ): Promise<{ data: T; modelId: string; rawText: string }>;
  completeDecision?(req: DecisionRequest): Promise<DecisionResponse>;
  getJevApiPreference?(): { mode: JevApiMode; dedicatedJevModel: boolean };
  createEmbedding(text: string): Promise<number[] | null>;
  extractOcrFromPdfPage(pdfBase64: string, pageNumber: number): Promise<string | null>;
}

interface OpenRouterProviderOptions {
  env?: EnvMap;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class OpenRouterAiProvider implements AiProvider {
  private readonly env: EnvMap;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: OpenRouterProviderOptions = {}) {
    this.env = options.env ?? process.env;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 45_000;
  }

  getJevApiPreference(): { mode: JevApiMode; dedicatedJevModel: boolean } {
    return {
      mode: resolveJevApiMode(this.env),
      dedicatedJevModel: hasDedicatedJevModel(this.env),
    };
  }

  private getApiKey(): string {
    const apiKey = this.env.OPENROUTER_API_KEY?.trim();
    if (!apiKey) {
      throw new AiProviderUnavailableError(
        "OpenRouter API key is not configured. Set OPENROUTER_API_KEY on the server.",
      );
    }
    return apiKey;
  }

  private buildHeaders(apiKey: string): Record<string, string> {
    return {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": this.env.OPENROUTER_SITE_URL?.trim() || "http://localhost:3000",
      "X-Title": this.env.OPENROUTER_APP_NAME?.trim() || "Actily",
    };
  }

  private async postChatOnce(params: {
    apiKey: string;
    baseUrl: string;
    model: string;
    req: ChatCompletionRequest;
    includeReasoning: boolean;
    signal: AbortSignal;
  }): Promise<Response> {
    const effort = params.includeReasoning ? resolveReasoningEffort(this.env) : null;
    const maxTokens = params.req.maxTokens ?? resolveDefaultMaxTokens(this.env);
    return this.fetchImpl(`${params.baseUrl}/chat/completions`, {
      method: "POST",
      headers: this.buildHeaders(params.apiKey),
      signal: params.signal,
      body: JSON.stringify({
        model: params.model,
        messages: params.req.messages,
        temperature: params.req.temperature ?? (params.req.role === "jev" ? 0.1 : 0.4),
        max_tokens: maxTokens,
        ...(effort ? { reasoning: { effort } } : {}),
        ...(params.req.jsonMode ? { response_format: { type: "json_object" } } : {}),
      }),
    });
  }

  async completeChat(req: ChatCompletionRequest): Promise<ChatCompletionResult> {
    const apiKey = this.getApiKey();
    const model = resolveModelForRole(req.role, this.env);
    const baseUrl = getOpenRouterBaseUrl(this.env);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      let response = await this.postChatOnce({
        apiKey,
        baseUrl,
        model,
        req,
        includeReasoning: true,
        signal: controller.signal,
      });

      // Some non-reasoning OpenRouter providers reject the `reasoning` parameter with HTTP 400
      if (response.status === 400 && resolveReasoningEffort(this.env)) {
        const errBody = await response.text().catch(() => "");
        if (/reasoning|unknown|unsupported|additional|invalid/i.test(errBody)) {
          response = await this.postChatOnce({
            apiKey,
            baseUrl,
            model,
            req,
            includeReasoning: false,
            signal: controller.signal,
          });
        } else {
          throw new AiProviderUnavailableError(
            `OpenRouter returned HTTP 400 for role "${req.role}". ${errBody.slice(0, 200)}`.trim(),
          );
        }
      }

      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new AiProviderUnavailableError(
          `OpenRouter returned HTTP ${response.status} for role "${req.role}". ${detail.slice(0, 200)}`.trim(),
        );
      }

      const payload = (await response.json()) as {
        model?: string;
        choices?: Array<{
          message?: {
            content?: string | Array<{ type?: string; text?: string }> | null;
          };
        }>;
      };
      const rawContent = payload.choices?.[0]?.message?.content;
      const content = normalizeMessageContent(rawContent);
      if (!content) {
        throw new AiProviderUnavailableError(
          `OpenRouter returned an empty response for role "${req.role}".`,
        );
      }
      return {
        content,
        modelId: payload.model || model,
      };
    } catch (err) {
      if (err instanceof AiProviderUnavailableError) throw err;
      throw new AiProviderUnavailableError(
        err instanceof Error ? err.message : "Failed to reach OpenRouter.",
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async completeJson<T>(
    req: ChatCompletionRequest,
  ): Promise<{ data: T; modelId: string; rawText: string }> {
    const res = await this.completeChat({ ...req, jsonMode: true });
    const cleaned = extractJsonBlock(res.content);
    try {
      const data = JSON.parse(cleaned) as T;
      return { data, modelId: res.modelId, rawText: res.content };
    } catch {
      throw new AiProviderUnavailableError(
        `Model "${res.modelId}" returned invalid JSON for role "${req.role}".`,
      );
    }
  }

  async completeDecision(req: DecisionRequest): Promise<DecisionResponse> {
    const apiKey = this.getApiKey();
    const model = resolveModelForRole(req.role, this.env);
    const baseUrl = getOpenRouterBaseUrl(this.env);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(`${baseUrl}/decisions`, {
        method: "POST",
        headers: this.buildHeaders(apiKey),
        signal: controller.signal,
        body: JSON.stringify({
          model,
          state: req.state,
          questions: req.questions,
        }),
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        if (response.status === 400 || response.status === 404 || response.status === 422) {
          throw new DecisionEndpointUnsupportedError(
            response.status,
            `OpenRouter Decisions API returned HTTP ${response.status} for "${model}": ${detail.slice(0, 200)}`,
          );
        }
        throw new AiProviderUnavailableError(
          `OpenRouter Decisions API returned HTTP ${response.status} for role "${req.role}". ${detail.slice(0, 200)}`.trim(),
        );
      }

      const payload = (await response.json()) as {
        model?: string;
        answers?: Record<string, DecisionAnswerEntry>;
        results?: Record<string, DecisionAnswerEntry>;
      };
      const answers = payload.answers ?? payload.results;
      if (!answers || typeof answers !== "object") {
        throw new AiProviderUnavailableError(
          `OpenRouter Decisions API returned an empty answers object for role "${req.role}".`,
        );
      }
      return {
        answers,
        modelId: payload.model || model,
        raw: payload as unknown as Record<string, unknown>,
      };
    } catch (err) {
      if (
        err instanceof AiProviderUnavailableError ||
        err instanceof DecisionEndpointUnsupportedError
      ) {
        throw err;
      }
      throw new AiProviderUnavailableError(
        err instanceof Error ? err.message : "Failed to reach OpenRouter Decisions API.",
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async createEmbedding(text: string): Promise<number[] | null> {
    const model = resolveOptionalModelForRole("embedding", this.env);
    const apiKey = this.env.OPENROUTER_API_KEY?.trim();
    if (!model || !apiKey) return null;

    const baseUrl = getOpenRouterBaseUrl(this.env);
    try {
      const response = await this.fetchImpl(`${baseUrl}/embeddings`, {
        method: "POST",
        headers: this.buildHeaders(apiKey),
        body: JSON.stringify({
          model,
          input: text.slice(0, 8000),
        }),
      });
      if (!response.ok) return null;
      const payload = (await response.json()) as {
        data?: Array<{ embedding?: number[] }>;
      };
      return payload.data?.[0]?.embedding ?? null;
    } catch {
      return null;
    }
  }

  async extractOcrFromPdfPage(
    pdfBase64: string,
    pageNumber: number,
  ): Promise<string | null> {
    const model = resolveOptionalModelForRole("ocr", this.env);
    const apiKey = this.env.OPENROUTER_API_KEY?.trim();
    if (!model || !apiKey) return null;

    try {
      const result = await this.completeChat({
        role: "ocr",
        temperature: 0,
        maxTokens: 2000,
        messages: [
          {
            role: "system",
            content:
              "Transcribe all readable text and formulas from this PDF page faithfully. Mark unclear formulas with [UNCERTAIN_FORMULA]. Return plain text only.",
          },
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `Extract text from page ${pageNumber}.`,
              },
              {
                type: "file",
                file: {
                  filename: `page-${pageNumber}.pdf`,
                  file_data: `data:application/pdf;base64,${pdfBase64}`,
                },
              },
            ],
          },
        ],
      });
      return result.content;
    } catch {
      return null;
    }
  }
}

function normalizeMessageContent(
  content: string | Array<{ type?: string; text?: string }> | null | undefined,
): string {
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part?.text === "string" ? part.text : ""))
      .join("\n")
      .trim();
  }
  return "";
}

function extractJsonBlock(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return text.slice(firstBrace, lastBrace + 1);
  }
  return text.trim();
}
