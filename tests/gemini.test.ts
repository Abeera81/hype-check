import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const { generateContent } = vi.hoisted(() => ({ generateContent: vi.fn() }));

vi.mock("@google/genai", () => {
  class ApiError extends Error {
    status: number;
    constructor(options: { message: string; status: number }) {
      super(options.message);
      this.status = options.status;
    }
  }
  class GoogleGenAI {
    models = { generateContent };
    constructor(public options: { apiKey: string }) {}
  }
  return { ApiError, GoogleGenAI };
});

import {
  BACKOFF_MS,
  createGeminiClient,
  createLimiter,
  GeminiError,
  generateJson,
  resolveModelId,
  toJsonSchema,
} from "@/lib/gemini";
import { deps, httpError, scriptedClient, TEST_ENV } from "./helpers/geminiMock";

const schema = z.object({ label: z.enum(["a", "b"]), count: z.number().int().min(0).max(10) });
const valid = { label: "a", count: 3 };

const base = { system: "system text", user: "user text", schema };

async function errorOf(promise: Promise<unknown>): Promise<GeminiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof GeminiError) return error;
    throw error;
  }
  throw new Error("expected a GeminiError");
}

beforeEach(() => {
  generateContent.mockReset();
});

describe("generateJson", () => {
  it("returns validated data and the model id for the requested tier", async () => {
    const { client, requests } = scriptedClient([valid]);
    const lite = await generateJson({ ...base, model: "lite", deps: deps(client) });
    const main = await generateJson({ ...base, model: "main", deps: deps(client) });
    expect(lite.data).toEqual(valid);
    expect(lite.modelId).toBe("test-lite-model");
    expect(main.modelId).toBe("test-main-model");
    expect(requests[0]).toMatchObject({ model: "test-lite-model", system: "system text", user: "user text" });
    expect(requests[1].model).toBe("test-main-model");
  });

  it("sends a JSON schema derived from the zod schema", async () => {
    const { client, requests } = scriptedClient([valid]);
    await generateJson({ ...base, model: "lite", deps: deps(client) });
    const sent = requests[0].jsonSchema as Record<string, unknown>;
    expect(sent.$schema).toBeUndefined();
    expect(sent.type).toBe("object");
    expect(Object.keys(sent.properties as object)).toEqual(["label", "count"]);
  });

  it("retries once with the validation error when the response is not JSON", async () => {
    const { client, generate, requests } = scriptedClient(["not json at all", valid]);
    const result = await generateJson({ ...base, model: "lite", deps: deps(client) });
    expect(result.data).toEqual(valid);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(requests[0].user).toBe("user text");
    expect(requests[1].user).toContain("user text");
    expect(requests[1].user).toContain("rejected");
    expect(requests[1].user).toContain("not valid JSON");
  });

  it("retries once with the schema issue when the shape is wrong", async () => {
    const { client, generate, requests } = scriptedClient([{ label: "z", count: 3 }, valid]);
    const result = await generateJson({ ...base, model: "lite", deps: deps(client) });
    expect(result.data).toEqual(valid);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(requests[1].user).toContain("label");
  });

  it("throws invalid_output after two invalid responses", async () => {
    const { client, generate } = scriptedClient(["{", { label: "a", count: 99 }]);
    const error = await errorOf(generateJson({ ...base, model: "lite", deps: deps(client) }));
    expect(error.code).toBe("invalid_output");
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("does not leak prompt text into error messages", async () => {
    const { client } = scriptedClient(["{", "{"]);
    const error = await errorOf(
      generateJson({ ...base, user: "SECRET-ARTICLE-TEXT", model: "lite", deps: deps(client) }),
    );
    expect(error.message).not.toContain("SECRET-ARTICLE-TEXT");
  });
});

describe("generateJson retries and errors", () => {
  it("retries 429 with 1 s, 2 s and 4 s backoff, then throws quota_exhausted", async () => {
    const { client, generate } = scriptedClient([httpError(429)]);
    const sleeps: number[] = [];
    const error = await errorOf(
      generateJson({
        ...base,
        model: "main",
        deps: { ...deps(client, async (ms) => void sleeps.push(ms)), fallback: false },
      }),
    );
    expect(error.code).toBe("quota_exhausted");
    expect(sleeps).toEqual([1000, 2000, 4000]);
    expect(sleeps).toEqual(BACKOFF_MS);
    expect(generate).toHaveBeenCalledTimes(4);
  });

  it("recovers when a retry succeeds", async () => {
    const { client, generate } = scriptedClient([httpError(429), httpError(503), valid]);
    const sleeps: number[] = [];
    const result = await generateJson({
      ...base,
      model: "lite",
      deps: deps(client, async (ms) => void sleeps.push(ms)),
    });
    expect(result.data).toEqual(valid);
    expect(sleeps).toEqual([1000, 1000]);
    expect(generate).toHaveBeenCalledTimes(3);
  });

  it("throws ai_unavailable after repeated 5xx responses", async () => {
    const { client, generate } = scriptedClient([httpError(503)]);
    const error = await errorOf(generateJson({ ...base, model: "lite", deps: deps(client) }));
    expect(error.code).toBe("ai_unavailable");
    expect(generate).toHaveBeenCalledTimes(4);
  });

  it("treats errors without a status as retryable network failures", async () => {
    const { client, generate } = scriptedClient([new Error("socket hang up")]);
    const error = await errorOf(generateJson({ ...base, model: "lite", deps: deps(client) }));
    expect(error.code).toBe("ai_unavailable");
    expect(generate).toHaveBeenCalledTimes(4);
  });

  it("does not retry other 4xx errors", async () => {
    const { client, generate } = scriptedClient([httpError(400)]);
    const error = await errorOf(generateJson({ ...base, model: "lite", deps: deps(client) }));
    expect(error.code).toBe("ai_unavailable");
    expect(error.message).toContain("400");
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("throws config_missing when a model id is not set", async () => {
    const { client, generate } = scriptedClient([valid]);
    const error = await errorOf(
      generateJson({
        ...base,
        model: "lite",
        deps: { client, env: { ...TEST_ENV, GEMINI_MODEL_LITE: "" } },
      }),
    );
    expect(error.code).toBe("config_missing");
    expect(error.message).toContain("GEMINI_MODEL_LITE");
    expect(generate).not.toHaveBeenCalled();
  });

  it("never hard-codes model names", () => {
    expect(resolveModelId("main", { GEMINI_MODEL_MAIN: "custom-x" })).toBe("custom-x");
    expect(() => resolveModelId("main", {})).toThrow(GeminiError);
  });
});

describe("concurrency", () => {
  it("never runs more than two requests at once", async () => {
    let active = 0;
    let peak = 0;
    const client = {
      generate: async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 15));
        active -= 1;
        return JSON.stringify(valid);
      },
    };
    await Promise.all(
      Array.from({ length: 7 }, () =>
        generateJson({ ...base, model: "lite", deps: { client, env: TEST_ENV } }),
      ),
    );
    expect(peak).toBe(2);
  });

  it("createLimiter releases slots when a task fails", async () => {
    const limit = createLimiter(1);
    await expect(limit(async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    await expect(limit(async () => "ok")).resolves.toBe("ok");
  });
});

describe("real client wiring", () => {
  it("requires GEMINI_API_KEY", () => {
    expect(() => createGeminiClient({})).toThrow(GeminiError);
  });

  it("calls the SDK with JSON mode, a JSON schema and a thinking level, without temperature", async () => {
    generateContent.mockResolvedValue({ text: '{"ok":true}' });
    const client = createGeminiClient(TEST_ENV);
    const jsonSchema = toJsonSchema(schema);
    const controller = new AbortController();
    const text = await client.generate({
      model: "test-lite-model",
      system: "sys",
      user: "usr",
      jsonSchema,
      thinkingLevel: "low",
      signal: controller.signal,
    });
    expect(text).toBe('{"ok":true}');
    expect(generateContent).toHaveBeenCalledWith({
      model: "test-lite-model",
      contents: "usr",
      config: {
        systemInstruction: "sys",
        thinkingConfig: { thinkingLevel: "LOW" },
        responseMimeType: "application/json",
        responseJsonSchema: jsonSchema,
        abortSignal: controller.signal,
      },
    });
    const config = generateContent.mock.calls[0][0].config as Record<string, unknown>;
    expect(config).not.toHaveProperty("temperature");
  });

  it.each([
    ["minimal", "MINIMAL"],
    ["low", "LOW"],
    ["medium", "MEDIUM"],
    ["high", "HIGH"],
  ])("maps the %s thinking level to the SDK value", async (level, expected) => {
    generateContent.mockResolvedValue({ text: "{}" });
    const client = createGeminiClient(TEST_ENV);
    await client.generate({
      model: "m",
      system: "s",
      user: "u",
      jsonSchema: {},
      thinkingLevel: level as "minimal" | "low" | "medium" | "high",
    });
    const config = generateContent.mock.calls[0][0].config as { thinkingConfig: { thinkingLevel: string } };
    expect(config.thinkingConfig.thinkingLevel).toBe(expected);
  });

  it("returns an empty string when the SDK has no text", async () => {
    generateContent.mockResolvedValue({ text: undefined });
    const client = createGeminiClient(TEST_ENV);
    expect(await client.generate({ model: "m", system: "s", user: "u", jsonSchema: {}, thinkingLevel: "low" })).toBe("");
  });
});

describe("seed wiring", () => {
  it("passes the seed from the request to the SDK config", async () => {
    generateContent.mockResolvedValue({ text: "{}" });
    const client = createGeminiClient(TEST_ENV);
    await client.generate({ model: "m", system: "s", user: "u", jsonSchema: {}, thinkingLevel: "low", seed: 42 });
    const config = generateContent.mock.calls[0][0].config as { seed?: number };
    expect(config.seed).toBe(42);
  });

  it("omits the seed when the request has none", async () => {
    generateContent.mockResolvedValue({ text: "{}" });
    const client = createGeminiClient(TEST_ENV);
    await client.generate({ model: "m", system: "s", user: "u", jsonSchema: {}, thinkingLevel: "low" });
    const config = generateContent.mock.calls[0][0].config as { seed?: number };
    expect(config.seed).toBeUndefined();
  });
});
