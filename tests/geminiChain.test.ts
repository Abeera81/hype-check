import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  createLimiter,
  GeminiError,
  generateJson,
  resolveModelChain,
  type GeminiClient,
  type GeminiRequest,
} from "@/lib/gemini";
import { httpError, scriptedClient, type ScriptStep } from "./helpers/geminiMock";

const schema = z.object({ label: z.enum(["a", "b"]) });
const valid = { label: "a" };
const base = { system: "system text", user: "user text", schema };

const FULL_ENV = {
  GEMINI_API_KEY: "test-key-not-real",
  GEMINI_MODEL_MAIN: "model-main",
  GEMINI_MODEL_LITE: "model-lite",
  GEMINI_MODEL_FALLBACK: "model-fallback",
};

function run(
  tier: "main" | "lite",
  steps: ScriptStep[],
  options: { env?: Record<string, string | undefined>; fallback?: boolean; requestTimeoutMs?: number } = {},
) {
  const scripted = scriptedClient(steps);
  const sleeps: number[] = [];
  const result = generateJson({
    ...base,
    model: tier,
    deps: {
      client: scripted.client,
      env: options.env ?? FULL_ENV,
      sleep: async (ms) => void sleeps.push(ms),
      fallback: options.fallback,
      requestTimeoutMs: options.requestTimeoutMs,
    },
  });
  return { ...scripted, sleeps, result };
}

async function errorOf(promise: Promise<unknown>): Promise<GeminiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof GeminiError) return error;
    throw error;
  }
  throw new Error("expected a GeminiError");
}

const modelsUsed = (requests: GeminiRequest[]) => requests.map((request) => request.model);

describe("resolveModelChain", () => {
  it("builds main, fallback, lite for the main tier", () => {
    expect(resolveModelChain("main", FULL_ENV)).toEqual(["model-main", "model-fallback", "model-lite"]);
  });

  it("builds lite, fallback for the lite tier", () => {
    expect(resolveModelChain("lite", FULL_ENV)).toEqual(["model-lite", "model-fallback"]);
  });

  it("treats a missing fallback as a shorter chain", () => {
    const env = { ...FULL_ENV, GEMINI_MODEL_FALLBACK: undefined };
    expect(resolveModelChain("main", env)).toEqual(["model-main", "model-lite"]);
    expect(resolveModelChain("lite", env)).toEqual(["model-lite"]);
    expect(resolveModelChain("lite", { ...FULL_ENV, GEMINI_MODEL_FALLBACK: "  " })).toEqual(["model-lite"]);
  });

  it("drops duplicate model ids", () => {
    const env = { ...FULL_ENV, GEMINI_MODEL_FALLBACK: "model-lite" };
    expect(resolveModelChain("main", env)).toEqual(["model-main", "model-lite"]);
  });

  it("pins a single model when fallback is false", () => {
    expect(resolveModelChain("main", FULL_ENV, false)).toEqual(["model-main"]);
    expect(resolveModelChain("lite", FULL_ENV, false)).toEqual(["model-lite"]);
  });

  it("requires only the primary model", () => {
    expect(() => resolveModelChain("main", { GEMINI_MODEL_LITE: "x" })).toThrow(GeminiError);
    expect(resolveModelChain("main", { GEMINI_MODEL_MAIN: "only" })).toEqual(["only"]);
  });
});

describe("model fallback chain", () => {
  it("moves to the fallback after one failed retry on 503 and reports the answering model", async () => {
    const { result, requests, sleeps } = run("main", [httpError(503), httpError(503), valid]);
    const answer = await result;
    expect(modelsUsed(requests)).toEqual(["model-main", "model-main", "model-fallback"]);
    expect(sleeps).toEqual([1000]);
    expect(answer.modelId).toBe("model-fallback");
    expect(answer.fallbackUsed).toBe(true);
    expect(answer.data).toEqual(valid);
  });

  it("does not switch models when the primary answers", async () => {
    const { result, requests } = run("main", [valid]);
    const answer = await result;
    expect(modelsUsed(requests)).toEqual(["model-main"]);
    expect(answer.modelId).toBe("model-main");
    expect(answer.fallbackUsed).toBe(false);
  });

  it("recovers on the retry without switching", async () => {
    const { result, requests } = run("main", [httpError(503), valid]);
    const answer = await result;
    expect(modelsUsed(requests)).toEqual(["model-main", "model-main"]);
    expect(answer.modelId).toBe("model-main");
  });

  it("uses the full 1 s, 2 s, 4 s backoff on 429 before moving to the next model", async () => {
    const { result, requests, sleeps } = run("main", [
      httpError(429),
      httpError(429),
      httpError(429),
      httpError(429),
      valid,
    ]);
    const answer = await result;
    expect(sleeps).toEqual([1000, 2000, 4000]);
    expect(modelsUsed(requests)).toEqual([
      "model-main",
      "model-main",
      "model-main",
      "model-main",
      "model-fallback",
    ]);
    expect(answer.modelId).toBe("model-fallback");
  });

  it("falls through main, fallback and lite, then reports ai_unavailable", async () => {
    const { result, requests, sleeps } = run("main", [httpError(503)]);
    const error = await errorOf(result);
    expect(error.code).toBe("ai_unavailable");
    expect(modelsUsed(requests)).toEqual([
      "model-main",
      "model-main",
      "model-fallback",
      "model-fallback",
      "model-lite",
      "model-lite",
      "model-lite",
      "model-lite",
    ]);
    expect(sleeps).toEqual([1000, 1000, 1000, 2000, 4000]);
  });

  it("reports quota_exhausted only when every model ran out of quota", async () => {
    const allQuota = run("lite", [httpError(429)]);
    expect((await errorOf(allQuota.result)).code).toBe("quota_exhausted");
    expect(modelsUsed(allQuota.requests)).toEqual([
      "model-lite",
      "model-lite",
      "model-lite",
      "model-lite",
      "model-fallback",
      "model-fallback",
      "model-fallback",
      "model-fallback",
    ]);

    const mixed = run("lite", [
      httpError(429),
      httpError(429),
      httpError(429),
      httpError(429),
      httpError(503),
    ]);
    expect((await errorOf(mixed.result)).code).toBe("ai_unavailable");
  });

  it("never switches models when fallback is false", async () => {
    const { result, requests } = run("main", [httpError(503)], { fallback: false });
    const error = await errorOf(result);
    expect(error.code).toBe("ai_unavailable");
    expect(new Set(modelsUsed(requests))).toEqual(new Set(["model-main"]));
    expect(requests).toHaveLength(4);
  });

  it("still pins the model on repeated 429 when fallback is false", async () => {
    const { result, requests } = run("main", [httpError(429)], { fallback: false });
    expect((await errorOf(result)).code).toBe("quota_exhausted");
    expect(new Set(modelsUsed(requests))).toEqual(new Set(["model-main"]));
  });

  it("uses a shorter chain when the fallback variable is missing", async () => {
    const env = { ...FULL_ENV, GEMINI_MODEL_FALLBACK: undefined };
    const { result, requests } = run("main", [httpError(503), httpError(503), valid], { env });
    const answer = await result;
    expect(modelsUsed(requests)).toEqual(["model-main", "model-main", "model-lite"]);
    expect(answer.modelId).toBe("model-lite");
  });

  it("moves on when a model is not found", async () => {
    const { result, requests } = run("main", [httpError(404), valid]);
    const answer = await result;
    expect(modelsUsed(requests)).toEqual(["model-main", "model-fallback"]);
    expect(answer.modelId).toBe("model-fallback");
  });

  it("does not move on for request-wide errors such as 400 or 403", async () => {
    for (const status of [400, 401, 403]) {
      const { result, requests } = run("main", [httpError(status)]);
      expect((await errorOf(result)).code).toBe("ai_unavailable");
      expect(requests).toHaveLength(1);
    }
  });

  it("keeps the validation retry on the model that answered", async () => {
    const { result, requests } = run("main", [httpError(503), httpError(503), "not json", valid]);
    const answer = await result;
    expect(modelsUsed(requests)).toEqual(["model-main", "model-main", "model-fallback", "model-fallback"]);
    expect(requests[3].user).toContain("rejected");
    expect(answer.modelId).toBe("model-fallback");
  });
});

describe("per-request timeout", () => {
  function hangingThen(...rest: Array<"hang" | object>) {
    const requests: GeminiRequest[] = [];
    let position = 0;
    const client: GeminiClient = {
      generate(request) {
        requests.push(request);
        const step = rest[Math.min(position, rest.length - 1)];
        position += 1;
        if (step === "hang") {
          return new Promise<string>((_, reject) => {
            request.signal?.addEventListener("abort", () => reject(new Error("aborted")));
          });
        }
        return Promise.resolve(JSON.stringify(step));
      },
    };
    return { client, requests };
  }

  it("treats a timeout like a 5xx: retries once, then succeeds", async () => {
    const { client, requests } = hangingThen("hang", valid);
    const sleeps: number[] = [];
    const answer = await generateJson({
      ...base,
      model: "main",
      deps: { client, env: FULL_ENV, sleep: async (ms) => void sleeps.push(ms), requestTimeoutMs: 20 },
    });
    expect(requests).toHaveLength(2);
    expect(modelsUsed(requests)).toEqual(["model-main", "model-main"]);
    expect(requests[0].signal?.aborted).toBe(true);
    expect(sleeps).toEqual([1000]);
    expect(answer.data).toEqual(valid);
  });

  it("moves to the next model after two timeouts", async () => {
    const { client, requests } = hangingThen("hang", "hang", valid);
    const answer = await generateJson({
      ...base,
      model: "main",
      deps: { client, env: FULL_ENV, sleep: async () => undefined, requestTimeoutMs: 20 },
    });
    expect(modelsUsed(requests)).toEqual(["model-main", "model-main", "model-fallback"]);
    expect(answer.modelId).toBe("model-fallback");
  });

  it("reports ai_unavailable when every request times out", async () => {
    const { client, requests } = hangingThen("hang");
    const error = await errorOf(
      generateJson({
        ...base,
        model: "lite",
        deps: {
          client,
          env: { ...FULL_ENV, GEMINI_MODEL_FALLBACK: undefined },
          sleep: async () => undefined,
          requestTimeoutMs: 10,
        },
      }),
    );
    expect(error.code).toBe("ai_unavailable");
    expect(requests).toHaveLength(4);
  });

  it("frees the concurrency slot when a request times out", async () => {
    const limiter = createLimiter(1);
    const { client } = hangingThen("hang", valid);
    const answer = await generateJson({
      ...base,
      model: "lite",
      deps: { client, env: FULL_ENV, sleep: async () => undefined, limiter, requestTimeoutMs: 20 },
    });
    expect(answer.data).toEqual(valid);
  });

  it("does not time out a request that answers in time", async () => {
    const { client, requests } = scriptedClient([valid]);
    const answer = await generateJson({
      ...base,
      model: "lite",
      deps: { client, env: FULL_ENV, requestTimeoutMs: 5000 },
    });
    expect(answer.modelId).toBe("model-lite");
    expect(requests[0].signal?.aborted).toBe(false);
  });
});
