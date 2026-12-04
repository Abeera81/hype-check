import { beforeEach, describe, expect, it } from "vitest";
import { fullAnalysisSchema } from "@/lib/analysisSchemas";
import { runAnalysis, STAGE_ERROR_MESSAGES } from "@/lib/pipeline/runAnalysis";
import { clearResolvedPaperCache } from "@/lib/pipeline/resolvePaper";
import {
  COFFEE_DOI,
  coffeeArticleBody,
  coffeeGemini,
  coffeeProfileResponse,
  stageOf,
} from "./helpers/analysisMocks";
import { TEST_ENV, apiError, noSleep, scriptedClient } from "./helpers/geminiMock";
import { coffeeFullText, coffeeSearch, europePmcMock } from "./helpers/paperMocks";

function setup(steps = coffeeGemini()) {
  const { client, requests } = scriptedClient([steps]);
  const fetchPage = europePmcMock({ search: () => coffeeSearch, fullText: coffeeFullText });
  const run = (input: Parameters<typeof runAnalysis>[0] = { articleText: coffeeArticleBody, paperId: COFFEE_DOI }) =>
    runAnalysis(input, {
      gemini: { client, env: TEST_ENV, sleep: noSleep },
      resolve: { fetchPage, cache: null },
    });
  return { run, requests };
}

beforeEach(() => clearResolvedPaperCache());

describe("runAnalysis on the coffee fixture", () => {
  it("returns a complete result that matches the schema", async () => {
    const { run, requests } = setup();
    const result = await run();
    expect(fullAnalysisSchema.safeParse(result).success).toBe(true);
    expect(result.stageErrors).toEqual([]);
    expect(result.paper.doi).toBe(COFFEE_DOI);
    expect(result.fullTextStatus).toBe("ok");
    expect(result.textSource).toBe("full_text");
    expect(result.source).toBe("europepmc");
    expect(result.study.design).toBe("observational");
    expect(result.study.sampleSize).toBe(coffeeProfileResponse.sampleSize.value);
    expect(result.meta.models).toEqual(["test-lite-model"]);
    expect(result.meta.requests).toBe(requests.length);
    expect(Object.keys(result.meta.timingsMs)).toEqual(
      expect.arrayContaining([
        "ingestArticle",
        "resolvePaper",
        "profileStudy",
        "extractClaims",
        "pairEvidence",
        "rateStrength",
        "detectDistortions",
        "calibrate",
      ]),
    );
  });

  it("runs profile and claim extraction before pairing and uses one request per LLM stage", async () => {
    const { run, requests } = setup();
    await run();
    const kinds = requests.map(stageOf);
    expect(kinds.filter((kind) => kind === "profile")).toHaveLength(1);
    expect(kinds.filter((kind) => kind === "claims")).toHaveLength(1);
    expect(kinds.filter((kind) => kind === "pair")).toHaveLength(1);
    expect(kinds.filter((kind) => kind === "rate")).toHaveLength(3);
    expect(kinds.filter((kind) => kind === "calibrate")).toHaveLength(1);
    expect(kinds.indexOf("pair")).toBeGreaterThan(Math.max(kinds.indexOf("profile"), kinds.indexOf("claims")));
  });

  it("labels exaggerations in code, keeps advice out of verdicts, and flags the right distortions", async () => {
    const { run } = setup();
    const result = await run();

    const factual = result.claims.filter((claim) => !claim.isAdvice);
    expect(factual.length).toBeGreaterThan(0);
    for (const claim of factual) {
      expect(["exaggerates", "matches", "downplays", "unpaired"]).toContain(claim.label);
      if (claim.articleStrength !== null && claim.paperStrength !== null) {
        const expected =
          claim.articleStrength > claim.paperStrength
            ? "exaggerates"
            : claim.articleStrength < claim.paperStrength
              ? "downplays"
              : "matches";
        expect(claim.label).toBe(expected);
      }
    }
    expect(factual.some((claim) => claim.label === "exaggerates")).toBe(true);

    const advice = result.claims.filter((claim) => claim.isAdvice);
    expect(advice.length).toBeGreaterThan(0);
    for (const claim of advice) {
      expect(claim.label).toBe("advice");
      expect(claim.articleStrength).toBeNull();
      expect(claim.paperSentence).toBeNull();
    }

    const types = result.flags.map((flag) => flag.type);
    expect(types).toContain("causal_from_observational");
    expect(types).not.toContain("animal_to_human");
    expect(types).not.toContain("sample_size_omitted");
    for (const flag of result.flags) expect(flag.evidence.length).toBeGreaterThan(0);

    const adviceNotInPaper = result.flags.filter((flag) => flag.type === "advice_not_in_paper");
    const withoutContext = advice.filter((claim) => claim.context === null);
    expect(adviceNotInPaper.map((flag) => flag.claimId).sort()).toEqual(withoutContext.map((claim) => claim.id).sort());
  });

  it("returns a calibrated headline no stronger than the paper", async () => {
    const { run } = setup();
    const result = await run();
    expect(result.calibratedHeadline).not.toBeNull();
    expect(result.calibratedHeadline?.fallbackUsed).toBe(false);
    expect(result.calibratedHeadline?.strength).toBeLessThanOrEqual(1);
  });
});

describe("runAnalysis partial results", () => {
  it("keeps going when claim extraction fails and records the stage error", async () => {
    const { run } = setup(
      coffeeGemini({
        claims: () => {
          throw apiError(400, "bad request");
        },
      }),
    );
    const result = await run();
    expect(result.stageErrors.map((error) => error.stage)).toContain("extractClaims");
    expect(result.claims).toEqual([]);
    expect(result.study.design).toBe("observational");
    expect(result.calibratedHeadline).not.toBeNull();
  });

  it("keeps claims as unpaired when pairing fails", async () => {
    const { run } = setup(
      coffeeGemini({
        pair: () => {
          throw apiError(400, "bad request");
        },
      }),
    );
    const result = await run();
    expect(result.stageErrors.map((error) => error.stage)).toContain("pairEvidence");
    const factual = result.claims.filter((claim) => !claim.isAdvice);
    expect(factual.length).toBeGreaterThan(0);
    for (const claim of factual) {
      expect(claim.label).toBe("unpaired");
      expect(claim.paperSentence).toBeNull();
    }
    expect(fullAnalysisSchema.safeParse(result).success).toBe(true);
  });

  it("falls back to a not-stated profile when profiling fails and skips study-based flags", async () => {
    const { run } = setup(
      coffeeGemini({
        profile: () => {
          throw apiError(400, "bad request");
        },
      }),
    );
    const result = await run();
    expect(result.stageErrors.map((error) => error.stage)).toContain("profileStudy");
    expect(result.study.design).toBe("not_stated");
    expect(result.flags.map((flag) => flag.type)).not.toContain("causal_from_observational");
    expect(result.claims.length).toBeGreaterThan(0);
  });

  it("uses a code-only headline when the rewrite call fails after the profile succeeded", async () => {
    const { run } = setup(
      coffeeGemini({
        calibrate: () => {
          throw apiError(400, "bad request");
        },
      }),
    );
    const result = await run();
    expect(result.stageErrors.map((error) => error.stage)).toContain("calibrate");
    expect(result.calibratedHeadline).toEqual({
      text: "Observational study in humans",
      strength: 0,
      fallbackUsed: true,
    });
  });

  it("fails the whole request when the quota is exhausted", async () => {
    const { run } = setup(
      coffeeGemini({
        claims: () => {
          throw apiError(429, "RESOURCE_EXHAUSTED");
        },
      }),
    );
    await expect(run()).rejects.toMatchObject({ code: "quota_exhausted" });
  });

  it("skips later stages and records time_budget when the budget is spent", async () => {
    const { client } = scriptedClient([coffeeGemini()]);
    let clock = 0;
    const result = await runAnalysis(
      { articleText: coffeeArticleBody, paperId: COFFEE_DOI },
      {
        gemini: { client, env: TEST_ENV, sleep: noSleep },
        resolve: { fetchPage: europePmcMock({ search: () => coffeeSearch, fullText: coffeeFullText }), cache: null },
        budgetMs: 1000,
        now: () => {
          clock += 600;
          return clock;
        },
      },
    );
    const budgetErrors = result.stageErrors.filter((error) => error.code === "time_budget");
    expect(budgetErrors.length).toBeGreaterThan(0);
    expect(result.study.design).toBe("observational");
  });

  it("throws typed errors before any AI call when ingestion or paper lookup fails", async () => {
    const { run, requests } = setup();
    await expect(run({ articleText: "   ", paperId: COFFEE_DOI })).rejects.toMatchObject({ code: "no_text" });
    await expect(run({ articleText: coffeeArticleBody })).rejects.toMatchObject({ code: "no_identifier" });
    expect(requests).toHaveLength(0);
  });

  it("uses candidateIndex to pick a study option from the article links", async () => {
    const { run } = setup();
    await expect(
      run({ articleText: coffeeArticleBody, candidateIndex: 3 }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("stage error messages", () => {
  it("replaces internal error text with a fixed message per code", async () => {
    const leaky = "SECRET internal detail https://internal.example/x?key=abc123";
    const { run } = setup(
      coffeeGemini({
        claims: () => {
          throw apiError(400, leaky);
        },
      }),
    );
    const result = await run();
    const entry = result.stageErrors.find((error) => error.stage === "extractClaims");
    expect(entry).toBeDefined();
    expect(Object.values(STAGE_ERROR_MESSAGES)).toContain(entry?.message);
    expect(JSON.stringify(result.stageErrors)).not.toContain("SECRET");
    expect(JSON.stringify(result.stageErrors)).not.toContain("abc123");
  });

  it("uses the fixed message of the matching code for invalid model output", async () => {
    const { run } = setup(coffeeGemini({ pair: () => "not json at all, includes SECRET text" }));
    const result = await run();
    const entry = result.stageErrors.find((error) => error.stage === "pairEvidence");
    expect(entry).toEqual({ stage: "pairEvidence", code: "invalid_output", message: STAGE_ERROR_MESSAGES.invalid_output });
    expect(JSON.stringify(result.stageErrors)).not.toContain("SECRET");
  });

  it("has a message for every code the pipeline can report", () => {
    for (const code of ["quota_exhausted", "config_missing", "ai_unavailable", "invalid_output", "time_budget", "stage_failed"]) {
      expect(STAGE_ERROR_MESSAGES[code].length).toBeGreaterThan(10);
    }
  });
});

describe("runAnalysis candidate titles", () => {
  it("titles the other candidate studies from the free lookup and never calls the AI for it", async () => {
    const { run, requests } = setup();
    const result = await run({
      articleText: `${coffeeArticleBody}

The study is at doi 10.1186/s12916-022-02636-2 and a second paper is 10.1073/pnas.1807377115.`,
      paperId: COFFEE_DOI,
    });
    const other = result.candidates.find((candidate) => candidate.value === "10.1073/pnas.1807377115");
    expect(other?.title).toBeTruthy();
    expect(result.chosenCandidate?.title).toBe(result.paper.title);
    expect(requests.filter((request) => stageOf(request) === "profile")).toHaveLength(1);
  });
});

