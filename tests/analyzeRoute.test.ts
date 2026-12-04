import { describe, expect, it, vi } from "vitest";
import type { FullAnalysis } from "@/lib/analysisSchemas";
import { mapAnalysisError } from "@/lib/analyzeErrors";
import { handleAnalyze } from "@/lib/analyzeHandler";
import { GeminiError } from "@/lib/gemini";
import { IngestError } from "@/lib/pipeline/ingestArticle";
import { ResolvePaperError } from "@/lib/pipeline/resolvePaper";
import { clientKey, createConcurrencyGate, createRateLimiter } from "@/lib/rateLimit";
import { MAX_REQUEST_BODY_BYTES } from "@/lib/analysisSchemas";
import * as route from "@/app/api/analyze/route";

const ok = { paper: { title: "t" } } as unknown as FullAnalysis;

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/analyze", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function call(body: unknown, run = vi.fn(async () => ok), headers: Record<string, string> = {}) {
  const response = await handleAnalyze(post(body, headers), {
    run,
    limiter: createRateLimiter({ limit: 100 }),
  });
  return { response, json: await response.json(), run };
}

describe("route configuration", () => {
  it("runs on nodejs with a 120 second limit", () => {
    expect(route.runtime).toBe("nodejs");
    expect(route.maxDuration).toBe(120);
  });
});

describe("input validation", () => {
  it("accepts an article URL", async () => {
    const { response, run } = await call({ articleUrl: "https://example.com/story" });
    expect(response.status).toBe(200);
    expect(run).toHaveBeenCalledWith({ articleUrl: "https://example.com/story" });
  });

  it("accepts http and https links, including ports and query strings", async () => {
    for (const articleUrl of ["http://example.com/a", "https://example.com:8443/a?b=1#c"]) {
      const { response } = await call({ articleUrl });
      expect(response.status).toBe(200);
    }
  });

  it("accepts article text with a paper id and candidate index", async () => {
    const { response, run } = await call({ articleText: "Some text", paperId: "10.1/x", candidateIndex: 1 });
    expect(response.status).toBe(200);
    expect(run).toHaveBeenCalledWith({ articleText: "Some text", paperId: "10.1/x", candidateIndex: 1 });
  });

  it.each([
    ["no article", {}],
    ["both url and text", { articleUrl: "https://a.test", articleText: "x" }],
    ["blank text", { articleText: "   " }],
    ["unknown field", { articleText: "x", extra: 1 }],
    ["negative candidate index", { articleText: "x", candidateIndex: -1 }],
    ["fractional candidate index", { articleText: "x", candidateIndex: 1.5 }],
    ["article text over 60000 chars", { articleText: "a".repeat(60001) }],
    ["paper text over 200000 chars", { articleText: "x", paperText: "a".repeat(200001) }],
    ["non-string url", { articleUrl: 5 }],
    ["javascript url", { articleUrl: "javascript:alert(1)" }],
    ["data url", { articleUrl: "data:text/html,<b>x</b>" }],
    ["file url", { articleUrl: "file:///etc/passwd" }],
    ["ftp url", { articleUrl: "ftp://example.com/a" }],
    ["scheme-less text", { articleUrl: "example.com/story" }],
    ["url with spaces", { articleUrl: "not a url" }],
  ])("rejects %s with 400 and does not run the pipeline", async (_name, body) => {
    const { response, json, run } = await call(body);
    expect(response.status).toBe(400);
    expect(json.error.code).toBe("invalid_request");
    expect(run).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON", async () => {
    const { response, json } = await call("{not json");
    expect(response.status).toBe(400);
    expect(json.error.code).toBe("invalid_request");
  });

  it("accepts the maximum article length", async () => {
    const { response } = await call({ articleText: "a".repeat(60000), paperText: "b".repeat(200000) });
    expect(response.status).toBe(200);
  });

  it("rejects a body over the size limit by header and by content", async () => {
    const byHeader = await call({ articleText: "x" }, undefined, {
      "content-length": String(MAX_REQUEST_BODY_BYTES + 1),
    });
    expect(byHeader.response.status).toBe(413);
    const byContent = await call({ articleText: "a".repeat(MAX_REQUEST_BODY_BYTES) });
    expect(byContent.response.status).toBe(413);
    expect(byContent.json.error.code).toBe("body_too_large");
  });
});

describe("rate limit", () => {
  it("allows ten requests a minute per client and then returns 429 with Retry-After", async () => {
    let clock = 0;
    const limiter = createRateLimiter({ now: () => clock });
    const run = vi.fn(async () => ok);
    const send = (ip: string) =>
      handleAnalyze(post({ articleText: "x" }, { "x-forwarded-for": ip }), { run, limiter });

    for (let i = 0; i < 10; i += 1) expect((await send("1.1.1.1")).status).toBe(200);
    const blocked = await send("1.1.1.1");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBe("60");
    expect((await blocked.json()).error.code).toBe("rate_limited");
    expect(run).toHaveBeenCalledTimes(10);

    expect((await send("2.2.2.2")).status).toBe(200);

    clock = 61000;
    expect((await send("1.1.1.1")).status).toBe(200);
  });

  it("uses the first forwarded address as the client key", () => {
    expect(clientKey(new Headers({ "x-forwarded-for": "9.9.9.9, 10.0.0.1" }))).toBe("9.9.9.9");
    expect(clientKey(new Headers({ "x-real-ip": "8.8.8.8" }))).toBe("8.8.8.8");
    expect(clientKey(new Headers())).toBe("unknown");
  });

  it("slides the window instead of resetting it", () => {
    let clock = 0;
    const limiter = createRateLimiter({ limit: 2, windowMs: 1000, now: () => clock });
    expect(limiter.check("a").allowed).toBe(true);
    clock = 500;
    expect(limiter.check("a").allowed).toBe(true);
    clock = 900;
    expect(limiter.check("a")).toEqual({ allowed: false, retryAfterSeconds: 1 });
    clock = 1001;
    expect(limiter.check("a").allowed).toBe(true);
  });
});

describe("error mapping", () => {
  it("asks the user to paste text when the page cannot be fetched", () => {
    const mapped = mapAnalysisError(new IngestError("fetch_blocked", "blocked"));
    expect(mapped.status).toBe(422);
    expect(mapped.body.error.code).toBe("fetch_blocked");
    expect(mapped.body.error.message).toMatch(/copy it and paste it/i);
    expect(mapped.body.error.message).toMatch(/study field/i);
    expect(mapped.body.error.message).toMatch(/refused the request or took too long/i);
  });

  it("points to demo examples when the quota is exhausted", () => {
    const mapped = mapAnalysisError(new GeminiError("quota_exhausted", "RESOURCE_EXHAUSTED secret detail"));
    expect(mapped.status).toBe(429);
    expect(mapped.body.error.code).toBe("quota_exhausted");
    expect(mapped.body.error.message).toMatch(/demo examples/i);
    expect(JSON.stringify(mapped.body)).not.toContain("secret detail");
  });

  it("maps paper lookup errors and returns study options", () => {
    const candidates = [{ kind: "doi" as const, value: "10.1/x", source: "link" as const, tier: 1 as const, evidence: "" }];
    const notFound = mapAnalysisError(new ResolvePaperError("not_found", "nope", candidates));
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.candidates).toEqual([{ kind: "doi", value: "10.1/x", source: "link" }]);
    expect(mapAnalysisError(new ResolvePaperError("no_identifier", "x")).status).toBe(422);
    expect(mapAnalysisError(new ResolvePaperError("no_text", "x")).status).toBe(422);
    expect(mapAnalysisError(new ResolvePaperError("lookup_failed", "x")).status).toBe(502);
  });

  it("maps other AI and unknown errors without leaking details", () => {
    expect(mapAnalysisError(new GeminiError("ai_unavailable", "x")).status).toBe(503);
    expect(mapAnalysisError(new GeminiError("invalid_output", "x")).status).toBe(502);
    expect(mapAnalysisError(new GeminiError("config_missing", "GEMINI_API_KEY is not set")).body.error.message).not.toContain(
      "GEMINI_API_KEY",
    );
    const unknown = mapAnalysisError(new Error("database password abc123"));
    expect(unknown.status).toBe(500);
    expect(JSON.stringify(unknown.body)).not.toContain("abc123");
    expect(mapAnalysisError(new IngestError("no_text", "x")).status).toBe(400);
  });

  it("returns mapped errors from the handler and never logs article text", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const secretText = "SECRET ARTICLE TEXT 12345";
    const run = vi.fn(async () => {
      throw new IngestError("fetch_blocked", secretText);
    });
    const { response, json } = await call({ articleText: secretText }, run);
    expect(response.status).toBe(422);
    expect(json.error.code).toBe("fetch_blocked");
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).not.toContain("SECRET");
    spy.mockRestore();
  });
});

describe("concurrency cap", () => {
  it("rejects with 503 busy when the cap is reached and frees the slot afterwards", async () => {
    const gate = createConcurrencyGate(2);
    const limiter = createRateLimiter({ limit: 100 });
    const finishers: Array<() => void> = [];
    const slow = vi.fn(
      () =>
        new Promise<FullAnalysis>((resolve) => {
          finishers.push(() => resolve(ok));
        }),
    );
    const first = handleAnalyze(post({ articleText: "x" }), { run: slow, limiter, gate });
    const second = handleAnalyze(post({ articleText: "x" }), { run: slow, limiter, gate });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(gate.active()).toBe(2);

    const blocked = await handleAnalyze(post({ articleText: "x" }), { run: slow, limiter, gate });
    expect(blocked.status).toBe(503);
    expect(blocked.headers.get("Retry-After")).toBe("5");
    expect((await blocked.json()).error.code).toBe("busy");
    expect(slow).toHaveBeenCalledTimes(2);

    for (const finish of finishers) finish();
    await Promise.all([first, second]);
    expect(gate.active()).toBe(0);
    const after = await handleAnalyze(post({ articleText: "x" }), { run: async () => ok, limiter, gate });
    expect(after.status).toBe(200);
  });

  it("frees the slot when the analysis throws", async () => {
    const gate = createConcurrencyGate(1);
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const limiter = createRateLimiter({ limit: 100 });
    const failing = await handleAnalyze(post({ articleText: "x" }), {
      run: async () => {
        throw new Error("boom");
      },
      limiter,
      gate,
    });
    expect(failing.status).toBe(500);
    expect(gate.active()).toBe(0);
    spy.mockRestore();
  });

  it("holds the slot for the whole stream and frees it when the stream ends", async () => {
    const gate = createConcurrencyGate(1);
    const limiter = createRateLimiter({ limit: 100 });
    let finish: () => void = () => undefined;
    const run = () =>
      new Promise<FullAnalysis>((resolve) => {
        finish = () => resolve(ok);
      });
    const response = await handleAnalyze(post({ articleText: "x", stream: true }), { run, limiter, gate });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(gate.active()).toBe(1);
    const second = await handleAnalyze(post({ articleText: "x" }), { run: async () => ok, limiter, gate });
    expect(second.status).toBe(503);
    finish();
    await response.text();
    expect(gate.active()).toBe(0);
  });

  it("releases only once and never goes negative", () => {
    const gate = createConcurrencyGate(1);
    const release = gate.tryAcquire();
    expect(release).not.toBeNull();
    release?.();
    release?.();
    expect(gate.active()).toBe(0);
    expect(gate.tryAcquire()).not.toBeNull();
  });
});
