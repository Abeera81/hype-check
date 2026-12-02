import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fullAnalysisSchema } from "@/lib/analysisSchemas";
import { createGeminiClient, GeminiError, type GeminiClient } from "@/lib/gemini";
import { runAnalysis } from "@/lib/pipeline/runAnalysis";
import { clearResolvedPaperCache } from "@/lib/pipeline/resolvePaper";
import { COFFEE_DOI, coffeeArticleBody } from "../helpers/analysisMocks";
import { coffeeFullText, coffeeSearch, europePmcMock } from "../helpers/paperMocks";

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

describe.skipIf(process.env.RUN_LIVE !== "1")("Phase 4a live runAnalysis (real Gemini API)", () => {
  it("analyzes the coffee fixture end to end", async () => {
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
        { articleText: coffeeArticleBody, paperId: COFFEE_DOI },
        {
          gemini: { client },
          resolve: { fetchPage: europePmcMock({ search: () => coffeeSearch, fullText: coffeeFullText }), cache: null },
        },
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
