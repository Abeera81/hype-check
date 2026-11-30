import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createGeminiClient, GeminiError, type GeminiClient } from "@/lib/gemini";
import { parseJats } from "@/lib/jats";
import { extractClaims } from "@/lib/pipeline/extractClaims";
import { ingestArticle } from "@/lib/pipeline/ingestArticle";
import { profileStudy } from "@/lib/pipeline/profileStudy";
import { sentencesFromSections } from "@/lib/pipeline/resolvePaper";
import { verifyQuotes } from "@/lib/pipeline/verifyQuotes";

const MAX_LIVE_REQUESTS = Number(process.env.LIVE_MAX_REQUESTS ?? 2);
const fixtures = path.join(__dirname, "..", "fixtures");

type RequestRecord = {
  n: number;
  model: string;
  thinkingLevel: string;
  isRetryAfterRejection: boolean;
  rejectionNote?: string;
  durationMs?: number;
  responseChars?: number;
  responseText?: string;
  error?: { status: unknown; message: string };
};

function guarded(client: GeminiClient) {
  const state = { requests: 0, records: [] as RequestRecord[] };
  const wrapped: GeminiClient = {
    async generate(request) {
      state.requests += 1;
      if (state.requests > MAX_LIVE_REQUESTS) {
        throw new GeminiError("ai_unavailable", "Live smoke request budget exceeded");
      }
      const marker = "Your previous response was rejected";
      const markerAt = request.user.indexOf(marker);
      const record: RequestRecord = {
        n: state.requests,
        model: request.model,
        thinkingLevel: request.thinkingLevel,
        isRetryAfterRejection: markerAt >= 0,
        rejectionNote: markerAt >= 0 ? request.user.slice(markerAt, markerAt + 800) : undefined,
      };
      state.records.push(record);
      const startedAt = performance.now();
      try {
        const text = await client.generate(request);
        record.durationMs = Math.round(performance.now() - startedAt);
        record.responseChars = text.length;
        record.responseText = text.slice(0, 6000);
        return text;
      } catch (error) {
        record.durationMs = Math.round(performance.now() - startedAt);
        record.error = {
          status: (error as { status?: unknown }).status,
          message: String((error as Error).message).slice(0, 300),
        };
        throw error;
      }
    },
  };
  return { wrapped, state };
}

function saveReport(report: unknown) {
  if (process.env.LIVE_OUTPUT_FILE) {
    writeFileSync(process.env.LIVE_OUTPUT_FILE, JSON.stringify(report, null, 2));
  }
}

describe.skipIf(process.env.RUN_LIVE !== "1")("Phase 2 live smoke (real Gemini API)", () => {
  it("profiles the coffee paper and extracts claims from the synthetic article", async () => {
    const configured = {
      GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY),
      GEMINI_MODEL_MAIN: Boolean(process.env.GEMINI_MODEL_MAIN),
      GEMINI_MODEL_LITE: Boolean(process.env.GEMINI_MODEL_LITE),
    };
    expect(configured).toEqual({
      GEMINI_API_KEY: true,
      GEMINI_MODEL_MAIN: true,
      GEMINI_MODEL_LITE: true,
    });

    const { wrapped, state } = guarded(createGeminiClient());
    const deps = { client: wrapped };

    const xml = readFileSync(path.join(fixtures, "europepmc", "fulltext-PMC9673438.xml"), "utf8");
    const { sections } = parseJats(xml);
    const sentences = sentencesFromSections(sections);

    const articleRaw = readFileSync(path.join(fixtures, "articles", "coffee-news.txt"), "utf8");
    const [, title, ...bodyLines] = articleRaw.split("\n");
    const article = await ingestArticle({ text: bodyLines.join("\n") });

    const stages = (process.env.LIVE_STAGES ?? "profile,claims").split(",").map((stage) => stage.trim());
    const report: Record<string, unknown> = {};
    const flush = (extra: Record<string, unknown> = {}) =>
      saveReport({ requestsMade: state.requests, records: state.records, ...report, ...extra });

    try {
      if (stages.includes("profile")) {
        const startedAt = performance.now();
        const profile = await profileStudy({ sections, sentences }, deps);
        report.profileStudy = {
          model: profile.model,
          durationMs: Math.round(performance.now() - startedAt),
          droppedQuotes: profile.droppedQuotes,
          profile: profile.profile,
        };
        flush();
        const check = verifyQuotes(profile.profile.evidence, { paper: sections });
        expect(check.droppedCount).toBe(0);
      }

      if (stages.includes("claims")) {
        const startedAt = performance.now();
        const pinned = process.env.LIVE_CLAIMS_MODEL;
        const claimsDeps =
          pinned === "lite" || pinned === "fallback"
            ? {
                client: wrapped,
                fallback: false,
                env: {
                  ...process.env,
                  GEMINI_MODEL_MAIN:
                    pinned === "lite" ? process.env.GEMINI_MODEL_LITE : process.env.GEMINI_MODEL_FALLBACK,
                },
              }
            : deps;
        const claims = await extractClaims(
          { title, text: article.text, sentences: article.sentences },
          claimsDeps,
        );
        report.extractClaims = {
          model: claims.model,
          durationMs: Math.round(performance.now() - startedAt),
          droppedQuotes: claims.droppedQuotes,
          droppedIndices: claims.droppedIndices,
          articleTitle: title,
          captured: {
            headline: claims.claims.some((claim) => claim.articleSentence.text === title),
            adviceDoctors: claims.claims.some((claim) => /Doctors should tell patients/.test(claim.articleSentence.text) && claim.isAdvice),
            adviceSwitch: claims.claims.some((claim) => /switch your breakfast/.test(claim.articleSentence.text) && claim.isAdvice),
            opening: claims.claims.some((claim) => /protects you from an early death/.test(claim.articleSentence.text)),
          },
          claims: claims.claims,
        };
        flush();
        const check = verifyQuotes(
          claims.claims.map((claim) => claim.articleSentence),
          { article: `${title}\n${article.text}` },
        );
        expect(check.droppedCount).toBe(0);
        expect(claims.claims.length).toBeGreaterThan(0);
      }
    } catch (error) {
      flush({
        failed: true,
        errorCode: (error as { code?: unknown }).code,
        errorMessage: String((error as Error).message).slice(0, 300),
      });
      throw error;
    }

    expect(state.requests).toBeLessThanOrEqual(MAX_LIVE_REQUESTS);
  }, 180000);
});
