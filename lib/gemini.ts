import { ApiError, GoogleGenAI } from "@google/genai";
import { z } from "zod";

export type ModelTier = "main" | "lite";

export type GeminiErrorCode =
  | "config_missing"
  | "quota_exhausted"
  | "ai_unavailable"
  | "invalid_output";

export class GeminiError extends Error {
  readonly code: GeminiErrorCode;

  constructor(code: GeminiErrorCode, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "GeminiError";
    this.code = code;
  }
}

export type GeminiRequest = {
  model: string;
  system: string;
  user: string;
  jsonSchema: unknown;
};

export type GeminiClient = {
  generate(request: GeminiRequest): Promise<string>;
};

export type Limiter = <T>(task: () => Promise<T>) => Promise<T>;

export type GenerateDeps = {
  client?: GeminiClient;
  env?: Record<string, string | undefined>;
  sleep?: (ms: number) => Promise<void>;
  limiter?: Limiter;
};

export type GenerateJsonOptions<Schema extends z.ZodType> = {
  model: ModelTier;
  system: string;
  user: string;
  schema: Schema;
  deps?: GenerateDeps;
};

export type GenerateJsonResult<Schema extends z.ZodType> = {
  data: z.infer<Schema>;
  modelId: string;
};

export const BACKOFF_MS = [1000, 2000, 4000];
export const MAX_CONCURRENCY = 2;
const MAX_ISSUE_CHARS = 600;

export function createLimiter(maxConcurrent: number): Limiter {
  let active = 0;
  const waiting: Array<() => void> = [];
  const release = () => {
    active -= 1;
    waiting.shift()?.();
  };
  return async (task) => {
    if (active >= maxConcurrent) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
    active += 1;
    try {
      return await task();
    } finally {
      release();
    }
  };
}

const sharedLimiter = createLimiter(MAX_CONCURRENCY);
let sharedClient: GeminiClient | null = null;

export function createGeminiClient(env: Record<string, string | undefined> = process.env): GeminiClient {
  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) throw new GeminiError("config_missing", "GEMINI_API_KEY is not set");
  const ai = new GoogleGenAI({ apiKey });
  return {
    async generate(request) {
      const response = await ai.models.generateContent({
        model: request.model,
        contents: request.user,
        config: {
          systemInstruction: request.system,
          temperature: 0,
          responseMimeType: "application/json",
          responseJsonSchema: request.jsonSchema,
        },
      });
      return response.text ?? "";
    },
  };
}

export function resolveModelId(
  tier: ModelTier,
  env: Record<string, string | undefined> = process.env,
): string {
  const variable = tier === "main" ? "GEMINI_MODEL_MAIN" : "GEMINI_MODEL_LITE";
  const value = env[variable]?.trim();
  if (!value) throw new GeminiError("config_missing", `${variable} is not set`);
  return value;
}

export function toJsonSchema(schema: z.ZodType): unknown {
  const jsonSchema = { ...(z.toJSONSchema(schema) as Record<string, unknown>) };
  delete jsonSchema.$schema;
  return jsonSchema;
}

function statusOf(error: unknown): number | undefined {
  if (error instanceof ApiError) return error.status;
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}

function isRetryableStatus(status: number | undefined): boolean {
  return status === undefined || status === 408 || status === 429 || status >= 500;
}

async function generateWithRetry(
  client: GeminiClient,
  request: GeminiRequest,
  sleep: (ms: number) => Promise<void>,
  limiter: Limiter,
): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await limiter(() => client.generate(request));
    } catch (error) {
      if (error instanceof GeminiError) throw error;
      const status = statusOf(error);
      if (!isRetryableStatus(status)) {
        throw new GeminiError("ai_unavailable", `Gemini rejected the request (status ${status})`, error);
      }
      if (attempt >= BACKOFF_MS.length) {
        if (status === 429) {
          throw new GeminiError("quota_exhausted", "Gemini quota is exhausted", error);
        }
        throw new GeminiError("ai_unavailable", "Gemini is unavailable", error);
      }
      await sleep(BACKOFF_MS[attempt]);
    }
  }
}

function describeFailure(error: z.ZodError | SyntaxError): string {
  const text = error instanceof z.ZodError ? z.prettifyError(error) : "The response was not valid JSON.";
  return text.slice(0, MAX_ISSUE_CHARS);
}

export async function generateJson<Schema extends z.ZodType>(
  options: GenerateJsonOptions<Schema>,
): Promise<GenerateJsonResult<Schema>> {
  const deps = options.deps ?? {};
  const env = deps.env ?? process.env;
  const modelId = resolveModelId(options.model, env);
  const client = deps.client ?? (sharedClient ??= createGeminiClient(env));
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const limiter = deps.limiter ?? sharedLimiter;
  const jsonSchema = toJsonSchema(options.schema);

  let user = options.user;
  let lastFailure = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await generateWithRetry(
      client,
      { model: modelId, system: options.system, user, jsonSchema },
      sleep,
      limiter,
    );

    let failure: z.ZodError | SyntaxError;
    try {
      const parsed = options.schema.safeParse(JSON.parse(text));
      if (parsed.success) return { data: parsed.data, modelId };
      failure = parsed.error;
    } catch (error) {
      failure = error instanceof SyntaxError ? error : new SyntaxError("invalid");
    }
    lastFailure = describeFailure(failure);
    user = `${options.user}\n\nYour previous response was rejected because it did not match the required JSON schema:\n${lastFailure}\nReturn only valid JSON that matches the schema.`;
  }
  throw new GeminiError("invalid_output", `The model returned invalid output twice: ${lastFailure}`);
}
