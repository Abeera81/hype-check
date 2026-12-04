import { fullAnalysisSchema, streamEventSchema, type FullAnalysis } from "../lib/analysisSchemas";
import { checkSecurityHeaders, describeStream, normalizeBaseUrl, type ChunkArrival } from "../lib/smokeChecks";

const PHYSICS_WORLD_URL = "https://physicsworld.com/a/hothouse-earth-could-soon-be-unavoidable/";
const ANALYSIS_TIMEOUT_MS = 125000;
const PAGE_TIMEOUT_MS = 20000;

type Outcome = { name: string; ok: boolean; detail: string };

function usage(): never {
  console.error("Usage: tsx scripts/smoke-check.ts <deployment-url> [--skip-analysis] [--article <url>]");
  console.error("Optional: set VERCEL_AUTOMATION_BYPASS_SECRET to pass Deployment Protection (never printed).");
  process.exit(64);
}

function parseArgs(argv: string[]) {
  const positional = argv.filter((arg) => !arg.startsWith("--"));
  if (positional.length < 1) usage();
  const articleIndex = argv.indexOf("--article");
  const article = articleIndex >= 0 ? argv[articleIndex + 1] : PHYSICS_WORLD_URL;
  if (!article) usage();
  return { base: normalizeBaseUrl(positional[0]), skipAnalysis: argv.includes("--skip-analysis"), article };
}

function authHeaders(): Record<string, string> {
  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  return secret ? { "x-vercel-protection-bypass": secret } : {};
}

async function getPage(base: string, path: string) {
  const response = await fetch(`${base}${path}`, {
    headers: authHeaders(),
    redirect: "manual",
    signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
  });
  const text = await response.text();
  return { response, text };
}

async function checkPage(base: string, path: string, expectStatus: number, mustContain: string[]): Promise<Outcome> {
  try {
    const { response, text } = await getPage(base, path);
    const missing = mustContain.filter((needle) => !text.includes(needle));
    const ok = response.status === expectStatus && missing.length === 0;
    const protectedHint = response.status === 401 || response.status === 403 ? " (Deployment Protection may be blocking this request)" : "";
    return {
      name: `GET ${path}`,
      ok,
      detail: ok
        ? `${response.status}, ${text.length} bytes`
        : `status ${response.status}, expected ${expectStatus}; missing text: ${missing.join(" | ") || "none"}${protectedHint}`,
    };
  } catch (error) {
    return { name: `GET ${path}`, ok: false, detail: (error as Error).message };
  }
}

async function checkHeaders(base: string): Promise<Outcome[]> {
  try {
    const { response } = await getPage(base, "/");
    return checkSecurityHeaders(response.headers).map((entry) => ({
      name: `header ${entry.name}`,
      ok: entry.ok,
      detail: entry.ok ? "ok" : entry.detail,
    }));
  } catch (error) {
    return [{ name: "security headers", ok: false, detail: (error as Error).message }];
  }
}

async function streamedAnalysis(base: string, article: string): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  const started = Date.now();
  let response: Response;
  try {
    response = await fetch(`${base}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({ articleUrl: article, stream: true }),
      signal: AbortSignal.timeout(ANALYSIS_TIMEOUT_MS),
    });
  } catch (error) {
    return [{ name: "POST /api/analyze", ok: false, detail: (error as Error).message }];
  }

  const contentType = response.headers.get("content-type") ?? "";
  outcomes.push({
    name: "analyze response headers",
    ok: response.status === 200 && contentType.includes("application/x-ndjson"),
    detail: `status ${response.status}, content-type ${contentType || "missing"}, cache-control ${response.headers.get("cache-control") ?? "missing"}, content-encoding ${response.headers.get("content-encoding") ?? "none"}, first headers after ${Date.now() - started} ms`,
  });
  if (response.status !== 200 || !response.body) return outcomes;

  const arrivals: ChunkArrival[] = [];
  const stageLog: string[] = [];
  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  let buffer = "";
  let result: FullAnalysis | null = null;
  let errorEvent: string | null = null;
  const stageStartedAt = new Map<string, number>();

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const atMs = Date.now() - started;
      arrivals.push({ atMs, bytes: value.byteLength });
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
        if (line === "") continue;
        const event = streamEventSchema.safeParse(JSON.parse(line));
        if (!event.success) continue;
        if (event.data.type === "stage") {
          if (event.data.status === "start") stageStartedAt.set(event.data.stage, atMs);
          const since = stageStartedAt.get(event.data.stage);
          stageLog.push(
            `${event.data.stage} ${event.data.status}${event.data.ms !== undefined ? ` (server ${event.data.ms} ms)` : ""} arrived at ${atMs} ms${since !== undefined && event.data.status !== "start" ? `, ${atMs - since} ms after its start event` : ""}`,
          );
        } else if (event.data.type === "result") {
          const parsed = fullAnalysisSchema.safeParse(event.data.data);
          result = parsed.success ? parsed.data : null;
          if (!parsed.success) errorEvent = "the result did not match the schema";
        } else {
          errorEvent = `${event.data.code}: ${event.data.message}`;
        }
      }
    }
  } catch (error) {
    errorEvent = `stream broke: ${(error as Error).message}`;
  }

  const shape = describeStream(arrivals);
  outcomes.push({
    name: "stream arrives in chunks",
    ok: shape.arrivesInChunks,
    detail: `${shape.chunks} chunks, first at ${shape.firstChunkMs} ms, last at ${shape.lastChunkMs} ms, spread ${shape.spreadMs} ms`,
  });
  for (const line of stageLog) console.log(`  stage: ${line}`);

  if (!result) {
    outcomes.push({ name: "analysis result", ok: false, detail: errorEvent ?? "no result event arrived" });
    return outcomes;
  }

  const counts: Record<string, number> = {};
  for (const claim of result.claims) counts[claim.label] = (counts[claim.label] ?? 0) + 1;
  outcomes.push({
    name: "analysis result",
    ok: result.claims.length > 0 && result.stageErrors.length === 0,
    detail: `total ${Date.now() - started} ms, gemini requests ${result.meta.requests}, paper "${result.paper.title}", text ${result.textSource}, claims ${result.claims.length} ${JSON.stringify(counts)}, stage errors ${JSON.stringify(result.stageErrors)}, server timings ${JSON.stringify(result.meta.timingsMs)}`,
  });
  outcomes.push({
    name: "gemini request budget",
    ok: result.meta.requests <= 10,
    detail: `${result.meta.requests} of 10`,
  });
  return outcomes;
}

async function main() {
  const { base, skipAnalysis, article } = parseArgs(process.argv.slice(2));
  console.log(`Smoke check for ${base}${skipAnalysis ? " (analysis skipped)" : ""}`);
  const outcomes: Outcome[] = [];

  outcomes.push(await checkPage(base, "/", 200, ["See where the headline outruns the science."]));
  outcomes.push(
    await checkPage(base, "/examples/social-media-depression", 200, ["Social media use triples depression symptoms"]),
  );
  outcomes.push(await checkPage(base, "/examples/hothouse-earth", 200, ["Hothouse Earth could soon be unavoidable"]));
  outcomes.push(...(await checkHeaders(base)));
  outcomes.push(await checkPage(base, "/no-such-page", 404, ["That page is not in the archive."]));

  if (!skipAnalysis) outcomes.push(...(await streamedAnalysis(base, article)));

  console.log("");
  for (const outcome of outcomes) console.log(`${outcome.ok ? "PASS" : "FAIL"}  ${outcome.name}: ${outcome.detail}`);
  const failed = outcomes.filter((outcome) => !outcome.ok);
  console.log(`\n${outcomes.length - failed.length} passed, ${failed.length} failed`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(`smoke-check failed: ${(error as Error).message}`);
  process.exit(1);
});
