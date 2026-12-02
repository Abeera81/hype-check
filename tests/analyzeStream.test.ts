import { beforeEach, describe, expect, it, vi } from "vitest";
import { streamEventSchema, type FullAnalysis, type StreamEvent } from "@/lib/analysisSchemas";
import { handleAnalyze } from "@/lib/analyzeHandler";
import { IngestError } from "@/lib/pipeline/ingestArticle";
import { ResolvePaperError, clearResolvedPaperCache } from "@/lib/pipeline/resolvePaper";
import { runAnalysis, type ProgressEvent } from "@/lib/pipeline/runAnalysis";
import { createRateLimiter } from "@/lib/rateLimit";
import { COFFEE_DOI, coffeeArticleBody, coffeeGemini } from "./helpers/analysisMocks";
import { TEST_ENV, apiError, noSleep, scriptedClient } from "./helpers/geminiMock";
import { coffeeFullText, coffeeSearch, europePmcMock } from "./helpers/paperMocks";

beforeEach(() => clearResolvedPaperCache());

function post(body: unknown): Request {
  return new Request("http://localhost/api/analyze", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function readEvents(response: Response): Promise<{ lines: string[]; events: StreamEvent[] }> {
  const text = await response.text();
  const lines = text.split("\n").filter((line) => line !== "");
  return { lines, events: lines.map((line) => streamEventSchema.parse(JSON.parse(line))) };
}

const ok = { paper: { title: "t" } } as unknown as FullAnalysis;

describe("streaming mode format", () => {
  it("responds with NDJSON: one JSON object per line, stage events then one result", async () => {
    const run = vi.fn(async (input: unknown, onProgress?: (event: ProgressEvent) => void) => {
      void input;
      onProgress?.({ stage: "ingestArticle", status: "start" });
      onProgress?.({ stage: "ingestArticle", status: "done", ms: 12 });
      return ok;
    });
    const response = await handleAnalyze(post({ articleText: "x", stream: true }), {
      run,
      limiter: createRateLimiter({ limit: 100 }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/x-ndjson");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const { lines, events } = await readEvents(response);
    expect(lines.every((line) => !line.includes("\n"))).toBe(true);
    expect(events).toEqual([
      { type: "stage", stage: "ingestArticle", status: "start" },
      { type: "stage", stage: "ingestArticle", status: "done", ms: 12 },
      { type: "result", data: ok },
    ]);
  });

  it("does not pass the stream flag on to the pipeline", async () => {
    const run = vi.fn(async (...args: unknown[]) => {
      void args;
      return ok;
    });
    const response = await handleAnalyze(post({ articleUrl: "https://a.test/x", stream: true }), {
      run,
      limiter: createRateLimiter({ limit: 100 }),
    });
    await response.text();
    expect(run.mock.calls[0][0]).toEqual({ articleUrl: "https://a.test/x" });
  });

  it("ends with a single mapped error event when the pipeline throws", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const run = vi.fn(async (_input: unknown, onProgress?: (event: ProgressEvent) => void) => {
      onProgress?.({ stage: "ingestArticle", status: "start" });
      onProgress?.({ stage: "ingestArticle", status: "error", ms: 3 });
      throw new IngestError("fetch_blocked", "SECRET ARTICLE DETAIL");
    });
    const response = await handleAnalyze(post({ articleUrl: "https://a.test/x", stream: true }), {
      run,
      limiter: createRateLimiter({ limit: 100 }),
    });
    const { events } = await readEvents(response);
    expect(events.map((event) => event.type)).toEqual(["stage", "stage", "error"]);
    const last = events[events.length - 1];
    expect(last).toMatchObject({ type: "error", code: "fetch_blocked" });
    expect(JSON.stringify(events)).not.toContain("SECRET");
    spy.mockRestore();
  });

  it("includes study candidates in the error event", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const candidates = [{ kind: "doi" as const, value: "10.1/x", source: "link" as const, tier: 1 as const, evidence: "" }];
    const run = vi.fn(async () => {
      throw new ResolvePaperError("not_found", "nope", candidates);
    });
    const response = await handleAnalyze(post({ articleText: "x", stream: true }), {
      run,
      limiter: createRateLimiter({ limit: 100 }),
    });
    const { events } = await readEvents(response);
    expect(events[0]).toMatchObject({
      type: "error",
      code: "not_found",
      candidates: [{ kind: "doi", value: "10.1/x", source: "link" }],
    });
    spy.mockRestore();
  });

  it("keeps validation and rate limit failures as plain JSON responses", async () => {
    const invalid = await handleAnalyze(post({ stream: true }), { limiter: createRateLimiter({ limit: 100 }) });
    expect(invalid.status).toBe(400);
    expect(invalid.headers.get("content-type")).toContain("application/json");
    const limiter = createRateLimiter({ limit: 0 });
    const limited = await handleAnalyze(post({ articleText: "x", stream: true }), { limiter });
    expect(limited.status).toBe(429);
    expect(limited.headers.get("content-type")).toContain("application/json");
  });

  it("leaves the non-streaming mode as a single JSON body", async () => {
    const response = await handleAnalyze(post({ articleText: "x" }), {
      run: async () => ok,
      limiter: createRateLimiter({ limit: 100 }),
    });
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual(ok);
  });
});

describe("runAnalysis progress events", () => {
  function setup(steps = coffeeGemini()) {
    const { client } = scriptedClient([steps]);
    const events: ProgressEvent[] = [];
    const run = () =>
      runAnalysis(
        { articleText: coffeeArticleBody, paperId: COFFEE_DOI },
        {
          gemini: { client, env: TEST_ENV, sleep: noSleep },
          resolve: { fetchPage: europePmcMock({ search: () => coffeeSearch, fullText: coffeeFullText }), cache: null },
          onProgress: (event) => events.push(event),
        },
      );
    return { run, events };
  }

  it("emits a start and a done event with milliseconds for every stage, in pipeline order", async () => {
    const { run, events } = setup();
    await run();
    const stages = [
      "ingestArticle",
      "resolvePaper",
      "profileStudy",
      "extractClaims",
      "pairEvidence",
      "rateStrength",
      "detectDistortions",
      "calibrate",
    ];
    for (const stage of stages) {
      const own = events.filter((event) => event.stage === stage);
      expect(own.map((event) => event.status)).toEqual(["start", "done"]);
      expect(own[1].ms).toBeGreaterThanOrEqual(0);
    }
    const firstStart = (stage: string) => events.findIndex((event) => event.stage === stage && event.status === "start");
    expect(firstStart("resolvePaper")).toBeGreaterThan(firstStart("ingestArticle"));
    expect(firstStart("pairEvidence")).toBeGreaterThan(firstStart("profileStudy"));
    expect(firstStart("calibrate")).toBeGreaterThan(firstStart("detectDistortions"));
  });

  it("reports a failing stage as an error event and keeps going", async () => {
    const { run, events } = setup(
      coffeeGemini({
        claims: () => {
          throw apiError(400, "bad request");
        },
      }),
    );
    await run();
    expect(events.filter((event) => event.stage === "extractClaims").map((event) => event.status)).toEqual([
      "start",
      "error",
    ]);
    expect(events.some((event) => event.stage === "calibrate" && event.status === "done")).toBe(true);
  });

  it("does not break the pipeline when the callback throws", async () => {
    const { client } = scriptedClient([coffeeGemini()]);
    const result = await runAnalysis(
      { articleText: coffeeArticleBody, paperId: COFFEE_DOI },
      {
        gemini: { client, env: TEST_ENV, sleep: noSleep },
        resolve: { fetchPage: europePmcMock({ search: () => coffeeSearch, fullText: coffeeFullText }), cache: null },
        onProgress: () => {
          throw new Error("listener failed");
        },
      },
    );
    expect(result.stageErrors).toEqual([]);
  });
});
