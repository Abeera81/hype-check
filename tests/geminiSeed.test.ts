import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  GENERATION_SEED,
  generateJson,
  isSeedUnsupported,
  MODEL_SETTINGS,
  resetSeedSupport,
} from "@/lib/gemini";
import { apiError, httpError, scriptedClient } from "./helpers/geminiMock";

const schema = z.object({ label: z.enum(["a", "b"]) });
const valid = { label: "a" };
const base = { system: "system text", user: "user text", schema };
const ENV = {
  GEMINI_API_KEY: "test-key-not-real",
  GEMINI_MODEL_MAIN: "model-main",
  GEMINI_MODEL_LITE: "model-lite",
  GEMINI_MODEL_FALLBACK: "model-fallback",
};
const seedRejection = () =>
  apiError(400, '{"error":{"code":400,"message":"Seed is not supported for this model","status":"INVALID_ARGUMENT"}}');

beforeEach(() => {
  resetSeedSupport();
});

describe("generation seed", () => {
  it("is one fixed constant shared through MODEL_SETTINGS", () => {
    expect(Number.isInteger(GENERATION_SEED)).toBe(true);
    expect(MODEL_SETTINGS.main.seed).toBe(GENERATION_SEED);
    expect(MODEL_SETTINGS.lite.seed).toBe(GENERATION_SEED);
  });

  it("is sent on every request, for every model in the chain", async () => {
    const { client, requests } = scriptedClient([httpError(503), httpError(503), valid]);
    await generateJson({
      ...base,
      model: "main",
      deps: { client, env: ENV, sleep: async () => undefined },
    });
    expect(requests.map((request) => request.model)).toEqual(["model-main", "model-main", "model-fallback"]);
    expect(requests.every((request) => request.seed === GENERATION_SEED)).toBe(true);
  });

  it("is sent for pinned models and on the validation retry", async () => {
    const { client, requests } = scriptedClient(["not json", valid]);
    await generateJson({ ...base, model: "lite", deps: { client, env: ENV, model: "model-lite" } });
    expect(requests).toHaveLength(2);
    expect(requests.every((request) => request.seed === GENERATION_SEED)).toBe(true);
  });
});

describe("a model that rejects the seed", () => {
  it("is retried once without a seed, immediately, and answers", async () => {
    const sleeps: number[] = [];
    const { client, requests } = scriptedClient([seedRejection(), valid]);
    const answer = await generateJson({
      ...base,
      model: "lite",
      deps: { client, env: ENV, sleep: async (ms) => void sleeps.push(ms) },
    });
    expect(answer.data).toEqual(valid);
    expect(answer.modelId).toBe("model-lite");
    expect(requests).toHaveLength(2);
    expect(requests[0].seed).toBe(GENERATION_SEED);
    expect(requests[1].seed).toBeUndefined();
    expect(requests[1].model).toBe("model-lite");
    expect(sleeps).toEqual([]);
    expect(isSeedUnsupported("model-lite")).toBe(true);
  });

  it("is remembered, so later calls skip the seed without another rejection", async () => {
    const first = scriptedClient([seedRejection(), valid]);
    await generateJson({ ...base, model: "lite", deps: { client: first.client, env: ENV } });
    const second = scriptedClient([valid]);
    await generateJson({ ...base, model: "lite", deps: { client: second.client, env: ENV } });
    expect(second.requests).toHaveLength(1);
    expect(second.requests[0].seed).toBeUndefined();
  });

  it("does not affect other models, which keep the seed", async () => {
    const first = scriptedClient([seedRejection(), valid]);
    await generateJson({ ...base, model: "lite", deps: { client: first.client, env: ENV } });
    const other = scriptedClient([valid]);
    await generateJson({
      ...base,
      model: "lite",
      deps: { client: other.client, env: ENV, model: "model-fallback" },
    });
    expect(other.requests[0].seed).toBe(GENERATION_SEED);
    expect(isSeedUnsupported("model-fallback")).toBe(false);
  });

  it("stays on the same model instead of moving down the chain", async () => {
    const { client, requests } = scriptedClient([seedRejection(), valid]);
    await generateJson({ ...base, model: "main", deps: { client, env: ENV } });
    expect(requests.map((request) => request.model)).toEqual(["model-main", "model-main"]);
  });

  it("does not loop: a second rejection without the seed is a real error", async () => {
    const { client, requests } = scriptedClient([seedRejection(), apiError(400, "Invalid argument")]);
    await expect(
      generateJson({ ...base, model: "lite", deps: { client, env: ENV } }),
    ).rejects.toMatchObject({ code: "ai_unavailable" });
    expect(requests).toHaveLength(2);
  });

  it("ignores 400 errors that are not about the seed", async () => {
    const { client, requests } = scriptedClient([apiError(400, "Response schema is invalid")]);
    await expect(
      generateJson({ ...base, model: "lite", deps: { client, env: ENV } }),
    ).rejects.toMatchObject({ code: "ai_unavailable" });
    expect(requests).toHaveLength(1);
    expect(isSeedUnsupported("model-lite")).toBe(false);
  });

  it("only treats a 400 as a seed rejection", async () => {
    const { client, requests } = scriptedClient([apiError(403, "seed permission denied")]);
    await expect(
      generateJson({ ...base, model: "lite", deps: { client, env: ENV } }),
    ).rejects.toMatchObject({ code: "ai_unavailable" });
    expect(requests).toHaveLength(1);
  });

  it("does not match words that merely contain seed", async () => {
    const { client, requests } = scriptedClient([apiError(400, "Value is not a seeded option")]);
    await expect(
      generateJson({ ...base, model: "lite", deps: { client, env: ENV } }),
    ).rejects.toMatchObject({ code: "ai_unavailable" });
    expect(requests).toHaveLength(1);
  });
});
