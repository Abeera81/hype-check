import { ApiError, GoogleGenAI, type ThinkingLevel } from "@google/genai";
import { z } from "zod";

export type ModelTier = "main" | "lite";

export type ThinkingEffort = "minimal" | "low" | "medium" | "high";

export const GENERATION_SEED = 42;

export const MODEL_SETTINGS: Record<
  ModelTier,
  { thinkingLevel: ThinkingEffort; requestTimeoutMs: number; seed: number }
> = {
  main: { thinkingLevel: "low", requestTimeoutMs: 45000, seed: GENERATION_SEED },
  lite: { thinkingLevel: "minimal", requestTimeoutMs: 30000, seed: GENERATION_SEED },
};

const seedlessModels = new Set<string>();

export function isSeedUnsupported(modelId: string): boolean {
  return seedlessModels.has(modelId);
}

export function resetSeedSupport(): void {
  seedlessModels.clear();
}

export type StageName =
  | "profileStudy"
  | "extractClaims"
  | "pairEvidence"
  | "rateStrength"
  | "zeroShotLabel";

export const STAGE_TIERS: Record<StageName, ModelTier> = {
  profileStudy: "lite",
  extractClaims: "lite",
  pairEvidence: "lite",
  rateStrength: "lite",
  zeroShotLabel: "lite",
};

export const STAGE_DEADLINE_MS = 75000;

export type GeminiErrorCode =
  | "config_missing"
  | "quota_exhausted"
  | "ai_unavailable"
  | "invalid_output";

export class GeminiError extends Error {
  readonly code: GeminiErrorCode;
  readonly stage?: string;

  constructor(code: GeminiErrorCode, message: string, cause?: unknown, stage?: string) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "GeminiError";
    this.code = code;
    this.stage = stage;
  }
}

class RequestTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Gemini request exceeded ${timeoutMs} ms`);
    this.name = "RequestTimeoutError";
  }
}

class StageDeadlineError extends Error {
  constructor() {
    super("Stage deadline reached");
    this.name = "StageDeadlineError";
  }
}

export type GeminiRequest = {
  model: string;
  system: string;
  user: string;
  jsonSchema: unknown;
  thinkingLevel: ThinkingEffort;
  seed?: number;
  signal?: AbortSignal;
};

export type GeminiClient = {
  generate(request: GeminiRequest): Promise<string>;
};

export type Limiter = <T>(task: () => Promise<T>) => Promise<T>;

export type Env = Record<string, string | undefined>;

export type GenerateDeps = {
  client?: GeminiClient;
  env?: Env;
  sleep?: (ms: number) => Promise<void>;
  limiter?: Limiter;
  fallback?: boolean;
  model?: string;
  requestTimeoutMs?: number;
  stageDeadlineMs?: number;
  thinkingLevel?: ThinkingEffort;
};

export type GenerateJsonOptions<Schema extends z.ZodType> = {
  model: ModelTier;
  stage?: string;
  system: string;
  user: string;
  schema: Schema;
  thinkingLevel?: ThinkingEffort;
  deps?: GenerateDeps;
};

export type GenerateJsonResult<Schema extends z.ZodType> = {
  data: z.infer<Schema>;
  modelId: string;
  fallbackUsed: boolean;
};

export const BACKOFF_MS = [1000, 2000, 4000];
export const MAX_CONCURRENCY = 2;
const SERVER_RETRIES_BEFORE_NEXT_MODEL = 1;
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

export function createGeminiClient(env: Env = process.env): GeminiClient {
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
          thinkingConfig: { thinkingLevel: request.thinkingLevel.toUpperCase() as ThinkingLevel },
          responseMimeType: "application/json",
          responseJsonSchema: request.jsonSchema,
          seed: request.seed,
          abortSignal: request.signal,
        },
      });
      return response.text ?? "";
    },
  };
}

function envValue(env: Env, name: string): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}

export function resolveModelId(tier: ModelTier, env: Env = process.env): string {
  const variable = tier === "main" ? "GEMINI_MODEL_MAIN" : "GEMINI_MODEL_LITE";
  const value = envValue(env, variable);
  if (!value) throw new GeminiError("config_missing", `${variable} is not set`);
  return value;
}

export function resolveModelChain(
  tier: ModelTier,
  env: Env = process.env,
  fallback = true,
): string[] {
  const primary = resolveModelId(tier, env);
  if (!fallback) return [primary];
  const later =
    tier === "main"
      ? [envValue(env, "GEMINI_MODEL_FALLBACK"), envValue(env, "GEMINI_MODEL_LITE")]
      : [envValue(env, "GEMINI_MODEL_FALLBACK")];
  const chain = [primary];
  for (const id of later) {
    if (id && !chain.includes(id)) chain.push(id);
  }
  return chain;
}

export function modelTierOf(modelId: string, env: Env = process.env): ModelTier {
  return modelId === envValue(env, "GEMINI_MODEL_LITE") ? "lite" : "main";
}

export function toJsonSchema(schema: z.ZodType): unknown {
  const jsonSchema = { ...(z.toJSONSchema(schema) as Record<string, unknown>) };
  delete jsonSchema.$schema;
  return jsonSchema;
}

type FailureKind = "quota" | "server" | "missing_model" | "fatal";

function statusOf(error: unknown): number | undefined {
  if (error instanceof ApiError) return error.status;
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}

function classify(error: unknown): { kind: FailureKind; status?: number } {
  if (error instanceof RequestTimeoutError) return { kind: "server" };
  const status = statusOf(error);
  if (status === undefined) return { kind: "server" };
  if (status === 429) return { kind: "quota", status };
  if (status === 408 || status >= 500) return { kind: "server", status };
  if (status === 404) return { kind: "missing_model", status };
  return { kind: "fatal", status };
}

type Runtime = {
  client: GeminiClient;
  sleep: (ms: number) => Promise<void>;
  limiter: Limiter;
  deadlineAt: number;
};

async function timedCall(
  runtime: Runtime,
  request: GeminiRequest,
  requestTimeoutMs: number,
): Promise<string> {
  return runtime.limiter(async () => {
    const remaining = runtime.deadlineAt - Date.now();
    if (remaining <= 0) throw new StageDeadlineError();
    const limitedByDeadline = remaining <= requestTimeoutMs;
    const timeoutMs = limitedByDeadline ? remaining : requestTimeoutMs;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(limitedByDeadline ? new StageDeadlineError() : new RequestTimeoutError(timeoutMs));
      }, timeoutMs);
    });
    const call = runtime.client.generate({ ...request, signal: controller.signal });
    call.catch(() => undefined);
    try {
      return await Promise.race([call, deadline]);
    } finally {
      clearTimeout(timer);
    }
  });
}

type ModelOutcome = { ok: true; text: string } | { ok: false; kind: FailureKind; error: unknown };

async function attemptModel(
  runtime: Runtime,
  request: GeminiRequest,
  isLast: boolean,
  requestTimeoutMs: number,
): Promise<ModelOutcome> {
  const maxServerRetries = isLast ? BACKOFF_MS.length : SERVER_RETRIES_BEFORE_NEXT_MODEL;
  let serverRetries = 0;
  let quotaRetries = 0;
  const backoff = async (delayMs: number) => {
    if (Date.now() + delayMs >= runtime.deadlineAt) throw new StageDeadlineError();
    await runtime.sleep(delayMs);
  };
  let current = request;
  for (;;) {
    try {
      const text = await timedCall(runtime, current, requestTimeoutMs);
      return { ok: true, text };
    } catch (error) {
      if (error instanceof GeminiError || error instanceof StageDeadlineError) throw error;
      const { kind, status } = classify(error);
      if (kind === "fatal") {
        if (status === 400 && current.seed !== undefined && /\bseed\b/i.test(String((error as Error).message))) {
          seedlessModels.add(current.model);
          current = { ...current, seed: undefined };
          continue;
        }
        throw new GeminiError("ai_unavailable", `Gemini rejected the request (status ${status})`, error);
      }
      if (kind === "missing_model") return { ok: false, kind, error };
      if (kind === "quota") {
        if (quotaRetries >= BACKOFF_MS.length) return { ok: false, kind, error };
        await backoff(BACKOFF_MS[quotaRetries]);
        quotaRetries += 1;
      } else {
        if (serverRetries >= maxServerRetries) return { ok: false, kind, error };
        await backoff(BACKOFF_MS[serverRetries]);
        serverRetries += 1;
      }
    }
  }
}

type ChainOverrides = {
  env: Env;
  thinkingLevel?: ThinkingEffort;
  requestTimeoutMs?: number;
};

async function generateAcrossChain(
  runtime: Runtime,
  chain: string[],
  startIndex: number,
  request: Omit<GeminiRequest, "model" | "thinkingLevel">,
  overrides: ChainOverrides,
): Promise<{ text: string; modelIndex: number }> {
  const failures: Array<{ kind: FailureKind; error: unknown }> = [];
  for (let index = startIndex; index < chain.length; index++) {
    const settings = MODEL_SETTINGS[modelTierOf(chain[index], overrides.env)];
    const outcome = await attemptModel(
      runtime,
      {
        ...request,
        model: chain[index],
        thinkingLevel: overrides.thinkingLevel ?? settings.thinkingLevel,
        seed: isSeedUnsupported(chain[index]) ? undefined : settings.seed,
      },
      index === chain.length - 1,
      overrides.requestTimeoutMs ?? settings.requestTimeoutMs,
    );
    if (outcome.ok) return { text: outcome.text, modelIndex: index };
    failures.push(outcome);
  }
  const lastFailure = failures[failures.length - 1];
  if (failures.every((failure) => failure.kind === "quota")) {
    throw new GeminiError("quota_exhausted", "Gemini quota is exhausted", lastFailure.error);
  }
  throw new GeminiError("ai_unavailable", "Gemini is unavailable", lastFailure.error);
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
  const chain = deps.model ? [deps.model] : resolveModelChain(options.model, env, deps.fallback ?? true);
  const stage = options.stage ?? options.model;
  const stageDeadlineMs = deps.stageDeadlineMs ?? STAGE_DEADLINE_MS;
  const runtime: Runtime = {
    client: deps.client ?? (sharedClient ??= createGeminiClient(env)),
    sleep: deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))),
    limiter: deps.limiter ?? sharedLimiter,
    deadlineAt: Date.now() + stageDeadlineMs,
  };
  const jsonSchema = toJsonSchema(options.schema);
  const overrides: ChainOverrides = {
    env,
    thinkingLevel: options.thinkingLevel ?? deps.thinkingLevel,
    requestTimeoutMs: deps.requestTimeoutMs,
  };

  let user = options.user;
  let startIndex = 0;
  let lastFailure = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    let generated: { text: string; modelIndex: number };
    try {
      generated = await generateAcrossChain(
        runtime,
        chain,
        startIndex,
        { system: options.system, user, jsonSchema },
        overrides,
      );
    } catch (error) {
      if (error instanceof StageDeadlineError) {
        throw new GeminiError(
          "ai_unavailable",
          `The ${stage} stage exceeded its ${Math.round(stageDeadlineMs / 1000)} s deadline`,
          error,
          stage,
        );
      }
      if (error instanceof GeminiError && error.stage === undefined) {
        throw new GeminiError(error.code, error.message, error.cause, stage);
      }
      throw error;
    }
    const { text, modelIndex } = generated;
    startIndex = modelIndex;

    let failure: z.ZodError | SyntaxError;
    try {
      const parsed = options.schema.safeParse(JSON.parse(text));
      if (parsed.success) {
        return { data: parsed.data, modelId: chain[modelIndex], fallbackUsed: modelIndex > 0 };
      }
      failure = parsed.error;
    } catch (error) {
      failure = error instanceof SyntaxError ? error : new SyntaxError("invalid");
    }
    lastFailure = describeFailure(failure);
    user = `${options.user}\n\nYour previous response was rejected because it did not match the required JSON schema:\n${lastFailure}\nReturn only valid JSON that matches the schema.`;
  }
  throw new GeminiError(
    "invalid_output",
    `The model returned invalid output twice: ${lastFailure}`,
    undefined,
    stage,
  );
}
