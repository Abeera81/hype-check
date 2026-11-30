import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  GeminiError,
  generateJson,
  MODEL_SETTINGS,
  STAGE_DEADLINE_MS,
  type GeminiClient,
  type GeminiRequest,
} from "@/lib/gemini";
import { httpError, scriptedClient } from "./helpers/geminiMock";

const schema = z.object({ label: z.enum(["a", "b"]) });
const valid = { label: "a" };
const base = { system: "system text", user: "user text", schema };
const ENV = {
  GEMINI_API_KEY: "test-key-not-real",
  GEMINI_MODEL_MAIN: "model-main",
  GEMINI_MODEL_LITE: "model-lite",
  GEMINI_MODEL_FALLBACK: "model-fallback",
};

afterEach(() => {
  vi.useRealTimers();
});

function hangingClient() {
  const requests: GeminiRequest[] = [];
  const client: GeminiClient = {
    generate(request) {
      requests.push(request);
      return new Promise<string>((_, reject) => {
        request.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    },
  };
  return { client, requests };
}

describe("model settings", () => {
  it("keeps the thinking levels, timeouts and deadline in one config object", () => {
    expect(MODEL_SETTINGS).toEqual({
      main: { thinkingLevel: "low", requestTimeoutMs: 45000 },
      lite: { thinkingLevel: "minimal", requestTimeoutMs: 30000 },
    });
    expect(STAGE_DEADLINE_MS).toBe(75000);
  });

  it("sends the tier's thinking level with every request", async () => {
    const main = scriptedClient([valid]);
    await generateJson({ ...base, model: "main", deps: { client: main.client, env: ENV } });
    expect(main.requests[0].thinkingLevel).toBe("low");

    const lite = scriptedClient([valid]);
    await generateJson({ ...base, model: "lite", deps: { client: lite.client, env: ENV } });
    expect(lite.requests[0].thinkingLevel).toBe("minimal");
  });

  it("keeps the main tier's level on fallback models", async () => {
    const { client, requests } = scriptedClient([httpError(503), httpError(503), valid]);
    await generateJson({
      ...base,
      model: "main",
      deps: { client, env: ENV, sleep: async () => undefined },
    });
    expect(requests.map((request) => request.model)).toEqual(["model-main", "model-main", "model-fallback"]);
    expect(new Set(requests.map((request) => request.thinkingLevel))).toEqual(new Set(["low"]));
  });

  it("lets a stage override the level, with the per-call option winning over deps", async () => {
    const viaDeps = scriptedClient([valid]);
    await generateJson({
      ...base,
      model: "lite",
      deps: { client: viaDeps.client, env: ENV, thinkingLevel: "medium" },
    });
    expect(viaDeps.requests[0].thinkingLevel).toBe("medium");

    const viaOption = scriptedClient([valid]);
    await generateJson({
      ...base,
      model: "main",
      thinkingLevel: "high",
      deps: { client: viaOption.client, env: ENV, thinkingLevel: "medium" },
    });
    expect(viaOption.requests[0].thinkingLevel).toBe("high");
  });
});

describe("per-tier request timeout", () => {
  async function abortedAfter(tier: "main" | "lite", beforeMs: number) {
    vi.useFakeTimers();
    const { client, requests } = hangingClient();
    const settled = generateJson({
      ...base,
      model: tier,
      deps: { client, env: ENV, fallback: false, sleep: async () => undefined },
    }).then(
      () => null,
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(beforeMs);
    const before = requests[0].signal?.aborted;
    await vi.advanceTimersByTimeAsync(1);
    const after = requests[0].signal?.aborted;
    await vi.advanceTimersByTimeAsync(300000);
    await settled;
    return { before, after };
  }

  it("aborts a main-tier request at 45 s", async () => {
    expect(await abortedAfter("main", 44999)).toEqual({ before: false, after: true });
  });

  it("aborts a lite-tier request at 30 s", async () => {
    expect(await abortedAfter("lite", 29999)).toEqual({ before: false, after: true });
  });
});

describe("stage deadline", () => {
  it("throws ai_unavailable with the stage name when the deadline is hit mid-request", async () => {
    const { client, requests } = hangingClient();
    const startedAt = performance.now();
    const error = await generateJson({
      ...base,
      model: "main",
      stage: "extractClaims",
      deps: { client, env: ENV, requestTimeoutMs: 10000, stageDeadlineMs: 60 },
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(GeminiError);
    const failure = error as GeminiError;
    expect(failure.code).toBe("ai_unavailable");
    expect(failure.stage).toBe("extractClaims");
    expect(failure.message).toContain("extractClaims");
    expect(performance.now() - startedAt).toBeLessThan(1000);
    expect(requests).toHaveLength(1);
    expect(requests[0].signal?.aborted).toBe(true);
  });

  it("does not wait out a backoff that would pass the deadline", async () => {
    const { client, requests } = scriptedClient([httpError(503)]);
    const startedAt = performance.now();
    const error = await generateJson({
      ...base,
      model: "main",
      stage: "profileStudy",
      deps: { client, env: ENV, stageDeadlineMs: 200 },
    }).catch((caught: unknown) => caught);

    expect((error as GeminiError).code).toBe("ai_unavailable");
    expect((error as GeminiError).stage).toBe("profileStudy");
    expect(performance.now() - startedAt).toBeLessThan(900);
    expect(requests).toHaveLength(1);
  });

  it("stops the whole fallback chain once the deadline passes", async () => {
    const requests: GeminiRequest[] = [];
    const client: GeminiClient = {
      async generate(request) {
        requests.push(request);
        await new Promise((resolve) => setTimeout(resolve, 40));
        throw httpError(503);
      },
    };
    const error = await generateJson({
      ...base,
      model: "main",
      stage: "extractClaims",
      deps: { client, env: ENV, sleep: async () => undefined, stageDeadlineMs: 100 },
    }).catch((caught: unknown) => caught);

    expect((error as GeminiError).stage).toBe("extractClaims");
    expect((error as GeminiError).message).toContain("deadline");
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.length).toBeLessThan(8);
  });

  it("uses the tier name when no stage is given", async () => {
    const { client } = hangingClient();
    const error = await generateJson({
      ...base,
      model: "lite",
      deps: { client, env: ENV, stageDeadlineMs: 30 },
    }).catch((caught: unknown) => caught);
    expect((error as GeminiError).stage).toBe("lite");
  });

  it("tags other failures with the stage as well", async () => {
    const exhausted = scriptedClient([httpError(503)]);
    const unavailable = await generateJson({
      ...base,
      model: "lite",
      stage: "profileStudy",
      deps: { client: exhausted.client, env: ENV, sleep: async () => undefined },
    }).catch((caught: unknown) => caught);
    expect((unavailable as GeminiError).code).toBe("ai_unavailable");
    expect((unavailable as GeminiError).stage).toBe("profileStudy");

    const invalid = scriptedClient(["{", "{"]);
    const rejected = await generateJson({
      ...base,
      model: "lite",
      stage: "extractClaims",
      deps: { client: invalid.client, env: ENV },
    }).catch((caught: unknown) => caught);
    expect((rejected as GeminiError).code).toBe("invalid_output");
    expect((rejected as GeminiError).stage).toBe("extractClaims");
  });

  it("does not interfere with a request that finishes in time", async () => {
    const { client } = scriptedClient([valid]);
    const answer = await generateJson({
      ...base,
      model: "main",
      deps: { client, env: ENV, stageDeadlineMs: 5000 },
    });
    expect(answer.data).toEqual(valid);
  });
});
