import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fullAnalysisSchema } from "@/lib/analysisSchemas";
import { createGeminiClient, GeminiError, type GeminiClient } from "@/lib/gemini";
import { runAnalysis } from "@/lib/pipeline/runAnalysis";
import { clearResolvedPaperCache } from "@/lib/pipeline/resolvePaper";
import { readFileSync } from "node:fs";

const PAPER_DOI = "10.1126/science.aac4716";
const articleLines = readFileSync("tests/fixtures/articles/psychology-news.txt", "utf8").split(String.fromCharCode(10));
const articleBody = articleLines.slice(2).join(String.fromCharCode(10));

const MAX_LIVE_REQUESTS = Number(process.env.LIVE_MAX_REQUESTS ?? 10);

type RequestRecord = {
  n: number;
  stage: string;
  model: string;
  durationMs?: number;
  error?: { status: unknown; message: string };
};

function stageOfSystem(system: string): string {
  if (system.startsWith("You classify")) return "profileStudy";
  if (system.startsWith("You select")) return "extractClaims";
  if (system.startsWith("You match")) return "pairEvidence";
  if (system.startsWith("You rate")) return "rateStrength";
  if (system.startsWith("You rewrite")) return "calibrate";
  return "other";
}

function recording(inner: GeminiClient) {
  const state = { requests: 0, records: [] as RequestRecord[] };
  const client: GeminiClient = {
    async generate(request) {
      state.requests += 1;
      if (state.requests > MAX_LIVE_REQUESTS) {
        throw new GeminiError("ai_unavailable", "Live request budget exceeded");
      }
      const record: RequestRecord = {
        n: state.requests,
        stage: stageOfSystem(request.system),
        model: request.model,
      };
      state.records.push(record);
      const startedAt = performance.now();
      try {
        return await inner.generate(request);
      } catch (error) {
        record.error = {
          status: (error as { status?: unknown }).status,
          message: String((error as Error).message).slice(0, 200),
        };
        throw error;
      } finally {
        record.durationMs = Math.round(performance.now() - startedAt);
      }
    },
  };
  return { client, state };
}

describe.skipIf(process.env.RUN_LIVE !== "1")("Phase 4c live runAnalysis on a non-health paper (real Gemini API)", () => {
  it("analyzes a synthetic psychology article against a real paper through OpenAlex", async () => {
    expect({
      GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY),
      GEMINI_MODEL_LITE: Boolean(process.env.GEMINI_MODEL_LITE),
    }).toEqual({ GEMINI_API_KEY: true, GEMINI_MODEL_LITE: true });

    clearResolvedPaperCache();
    const { client, state } = recording(createGeminiClient());
    const wallStart = performance.now();
    let outcome: unknown;
    let failure: unknown;
    try {
      outcome = await runAnalysis(
        { articleText: articleBody, paperId: PAPER_DOI },
        { gemini: { client }, resolve: { cache: null } },
      );
    } catch (error) {
      failure = error;
    }
    const wallMs = Math.round(performance.now() - wallStart);

    if (process.env.LIVE_OUTPUT_FILE) {
      writeFileSync(
        process.env.LIVE_OUTPUT_FILE,
        JSON.stringify(
          {
            wallMs,
            requestsMade: state.requests,
            records: state.records,
            failure: failure ? { name: (failure as Error).name, code: (failure as { code?: string }).code } : null,
            result: outcome ?? null,
          },
          null,
          2,
        ),
      );
    }

    expect(failure).toBeUndefined();
    expect(fullAnalysisSchema.safeParse(outcome).success).toBe(true);
    expect(state.requests).toBeLessThanOrEqual(MAX_LIVE_REQUESTS);
  }, 180000);
});
