import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createGeminiClient, GeminiError, type GeminiClient } from "@/lib/gemini";
import { parseJats } from "@/lib/jats";
import { buildClaimResult } from "@/lib/pipeline/compare";
import { extractClaims } from "@/lib/pipeline/extractClaims";
import { ingestArticle } from "@/lib/pipeline/ingestArticle";
import { pairEvidence } from "@/lib/pipeline/pairEvidence";
import { rateStrength, type RateItem } from "@/lib/pipeline/rateStrength";
import { sentencesFromSections } from "@/lib/pipeline/resolvePaper";
import { verifyQuotes } from "@/lib/pipeline/verifyQuotes";
import { claimResultSchema, type Strength } from "@/lib/schemas";

const MAX_LIVE_REQUESTS = Number(process.env.LIVE_MAX_REQUESTS ?? 3);
const fixtures = path.join(__dirname, "..", "fixtures");

type RequestRecord = {
  n: number;
  stage: string;
  model: string;
  thinkingLevel: string;
  durationMs?: number;
  responseChars?: number;
  error?: { status: unknown; message: string };
};

function recording(inner: GeminiClient) {
  const state = { requests: 0, records: [] as RequestRecord[] };
  const client: GeminiClient = {
    async generate(request) {
      state.requests += 1;
      if (state.requests > MAX_LIVE_REQUESTS) {
        throw new GeminiError("ai_unavailable", "Live smoke request budget exceeded");
      }
      const stage = request.system.startsWith("You match claims")
        ? "pairEvidence"
        : request.system.startsWith("You rate how strongly")
          ? request.user.includes("<article_data>")
            ? "rateStrength (article claims)"
            : "rateStrength (paper sentences)"
          : "other";
      const record: RequestRecord = {
        n: state.requests,
        stage,
        model: request.model,
        thinkingLevel: request.thinkingLevel,
      };
      state.records.push(record);
      const startedAt = performance.now();
      try {
        const text = await inner.generate(request);
        record.durationMs = Math.round(performance.now() - startedAt);
        record.responseChars = text.length;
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
  return { client, state };
}

describe.skipIf(process.env.RUN_LIVE !== "1")("Phase 3 live smoke (real Gemini API)", () => {
  it("pairs and rates the coffee article claims against the coffee paper", async () => {
    expect({
      GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY),
      GEMINI_MODEL_LITE: Boolean(process.env.GEMINI_MODEL_LITE),
    }).toEqual({ GEMINI_API_KEY: true, GEMINI_MODEL_LITE: true });

    const { client, state } = recording(createGeminiClient());
    const report: Record<string, unknown> = {};
    const flush = (extra: Record<string, unknown> = {}) => {
      if (process.env.LIVE_OUTPUT_FILE) {
        writeFileSync(
          process.env.LIVE_OUTPUT_FILE,
          JSON.stringify({ requestsMade: state.requests, records: state.records, ...report, ...extra }, null, 2),
        );
      }
    };

    const xml = readFileSync(path.join(fixtures, "europepmc", "fulltext-PMC9673438.xml"), "utf8");
    const { sections } = parseJats(xml);
    const sentences = sentencesFromSections(sections);

    const articleRaw = readFileSync(path.join(fixtures, "articles", "coffee-news.txt"), "utf8");
    const [, title, ...bodyLines] = articleRaw.split("\n");
    const article = await ingestArticle({ text: bodyLines.join("\n") });
    const recordedClaims = readFileSync(path.join(fixtures, "gemini", "claims-coffee-response.json"), "utf8");
    const claimsResult = await extractClaims(
      { title, text: article.text, sentences: article.sentences },
      { client: { generate: async () => recordedClaims }, env: process.env },
    );

    try {
      const startedPair = performance.now();
      const pairing = await pairEvidence(
        claimsResult.claims.map((claim) => ({ id: claim.id, text: claim.articleSentence.text })),
        { sections, sentences },
        { client },
      );
      report.pairEvidence = {
        durationMs: Math.round(performance.now() - startedPair),
        model: pairing.model,
        droppedIndices: pairing.droppedIndices,
        droppedQuotes: pairing.droppedQuotes,
      };
      flush();

      const items: RateItem[] = claimsResult.claims.map((claim) => ({
        key: `claim:${claim.id}`,
        text: claim.articleSentence.text,
        role: "article",
      }));
      const paperKeys = new Set<number>();
      for (const pair of pairing.pairs) {
        if (pair.paperSentence && !paperKeys.has(pair.paperSentence.index)) {
          paperKeys.add(pair.paperSentence.index);
          items.push({ key: `paper:${pair.paperSentence.index}`, text: pair.paperSentence.text, role: "paper" });
        }
      }

      const startedRate = performance.now();
      const rated = await rateStrength(items, { client });
      report.rateStrength = {
        durationMs: Math.round(performance.now() - startedRate),
        model: rated.model,
        batches: rated.batches,
        unrated: rated.unrated,
      };

      const results = claimsResult.claims.flatMap((claim, position) => {
        const articleStrength = rated.ratings.get(`claim:${claim.id}`);
        if (articleStrength === null || articleStrength === undefined) return [];
        const pair = pairing.pairs[position];
        const paperStrength = pair.paperSentence
          ? (rated.ratings.get(`paper:${pair.paperSentence.index}`) ?? null)
          : null;
        return [
          buildClaimResult({
            id: claim.id,
            articleSentence: claim.articleSentence,
            paperSentence: pair.quote,
            articleStrength: articleStrength as Strength,
            paperStrength: paperStrength as Strength | null,
          }),
        ];
      });
      report.claims = results.map((result, position) => ({
        ...result,
        source: claimsResult.claims[position]?.source,
      }));
      flush();

      for (const result of results) expect(claimResultSchema.safeParse(result).success).toBe(true);
      const paperQuotes = results.flatMap((result) => (result.paperSentence ? [result.paperSentence] : []));
      expect(verifyQuotes(paperQuotes, { paper: sections }).droppedCount).toBe(0);
      expect(
        verifyQuotes(
          results.map((result) => result.articleSentence),
          { article: `${title}\n${article.text}` },
        ).droppedCount,
      ).toBe(0);
      expect(results.length).toBeGreaterThan(0);
    } catch (error) {
      flush({
        failed: true,
        errorCode: (error as { code?: unknown }).code,
        errorMessage: String((error as Error).message).slice(0, 300),
      });
      throw error;
    }

    expect(state.requests).toBeLessThanOrEqual(MAX_LIVE_REQUESTS);
  }, 240000);
});
