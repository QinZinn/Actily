import {
  getOpenRouterBaseUrl,
  resolveModelForRole,
  resolveOptionalModelForRole,
  type AiRole,
  type EnvMap,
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

export interface AiProvider {
  completeChat(req: ChatCompletionRequest): Promise<ChatCompletionResult>;
  completeJson<T>(req: ChatCompletionRequest): Promise<{ data: T; modelId: string; rawText: string }>;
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

  async completeChat(req: ChatCompletionRequest): Promise<ChatCompletionResult> {
    const apiKey = this.getApiKey();
    const model = resolveModelForRole(req.role, this.env);
    const baseUrl = getOpenRouterBaseUrl(this.env);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: this.buildHeaders(apiKey),
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages: req.messages,
          temperature: req.temperature ?? (req.role === "jev" ? 0.1 : 0.4),
          max_tokens: req.maxTokens ?? 1200,
          ...(req.jsonMode ? { response_format: { type: "json_object" } } : {}),
        }),
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new AiProviderUnavailableError(
          `OpenRouter returned HTTP ${response.status} for role "${req.role}". ${detail.slice(0, 200)}`.trim(),
        );
      }

      const payload = (await response.json()) as {
        model?: string;
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = payload.choices?.[0]?.message?.content?.trim();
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
