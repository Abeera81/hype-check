import { describe, expect, it } from "vitest";
import type { AnalysisClaim } from "@/lib/analysisSchemas";
import {
  articleStatesParticipantCount,
  detectDistortions,
  hasHedge,
  mentionsHumans,
  type DistortionInput,
} from "@/lib/pipeline/detectDistortions";
import type { ArticleClaim } from "@/lib/pipeline/extractClaims";
import type { PaperSentence } from "@/lib/pipeline/resolvePaper";
import type { ExtendedStudyProfile } from "@/lib/analysisSchemas";
import type { Quote } from "@/lib/schemas";

const PAPER_RESULT = "Coffee intake was associated with lower mortality in this cohort.";
const PAPER_SIZE = "We enrolled 42 adult volunteers in the trial.";
const paperSections = { abstract: `${PAPER_RESULT} ${PAPER_SIZE}` };
const paperSentences: PaperSentence[] = [
  { index: 0, section: "abstract", text: PAPER_RESULT, start: 0, end: PAPER_RESULT.length },
  { index: 1, section: "abstract", text: PAPER_SIZE, start: 0, end: PAPER_SIZE.length },
];

const baseStudy: ExtendedStudyProfile = {
  design: "observational",
  population: "humans",
  sampleSize: null,
  limitations: [],
  evidence: [{ text: PAPER_RESULT, source: "paper", section: "abstract" }],
};

function claim(text: string, extra: Partial<ArticleClaim> = {}): ArticleClaim {
  return {
    id: "c1",
    sentenceIndex: 0,
    articleSentence: { text, source: "article" },
    isAdvice: false,
    mentionsHumans: false,
    source: "model",
    ...extra,
  };
}

function result(
  articleClaim: ArticleClaim,
  extra: Partial<AnalysisClaim> = {},
): AnalysisClaim {
  return {
    id: articleClaim.id,
    articleSentence: articleClaim.articleSentence,
    paperSentence: null,
    articleStrength: 3,
    paperStrength: 1,
    label: "exaggerates",
    isAdvice: articleClaim.isAdvice,
    context: null,
    highlight: { article: [], paper: [] },
    ...extra,
  };
}

function run(
  articleClaim: ArticleClaim,
  claimResult: AnalysisClaim,
  study: ExtendedStudyProfile = baseStudy,
  articleText = articleClaim.articleSentence.text,
): ReturnType<typeof detectDistortions> {
  const input: DistortionInput = {
    study,
    claims: [{ claim: articleClaim, result: claimResult }],
    paperSentences,
    articleText,
    sources: { article: articleText, paper: paperSections },
  };
  return detectDistortions(input);
}

const types = (flags: Array<{ type: string }>) => flags.map((flag) => flag.type);
const pairedQuote: Quote = { text: PAPER_RESULT, source: "paper", section: "abstract" };

describe("causal_from_observational", () => {
  const text = "Coffee cuts your risk of dying early.";

  it("fires for an observational study with a strength 3 claim and carries both quotes", () => {
    const c = claim(text);
    const { flags } = run(c, result(c, { paperSentence: pairedQuote }));
    const flag = flags.find((entry) => entry.type === "causal_from_observational");
    expect(flag?.claimId).toBe("c1");
    expect(flag?.evidence.map((quote) => quote.source)).toEqual(["article", "paper"]);
  });

  it("does not fire for a randomized trial", () => {
    const c = claim(text);
    expect(types(run(c, result(c), { ...baseStudy, design: "rct" }).flags)).not.toContain(
      "causal_from_observational",
    );
  });

  it("does not fire below strength 3", () => {
    const c = claim(text);
    expect(types(run(c, result(c, { articleStrength: 2 })).flags)).not.toContain("causal_from_observational");
  });

  it("does not fire for an unrated claim", () => {
    const c = claim(text);
    expect(types(run(c, result(c, { articleStrength: null, label: "unpaired" })).flags)).toEqual([]);
  });
});

describe("animal_to_human", () => {
  const mouseStudy: ExtendedStudyProfile = { ...baseStudy, design: "animal", population: "animals" };

  it("fires when an animal study is presented as applying to people", () => {
    const c = claim("This compound will help people live longer.");
    const { flags } = run(c, result(c, { articleStrength: 2 }), mouseStudy);
    expect(types(flags)).toContain("animal_to_human");
  });

  it("fires from the extractor's mentionsHumans flag alone", () => {
    const c = claim("The treatment extends lifespan.", { mentionsHumans: true });
    expect(types(run(c, result(c, { articleStrength: 3 }), mouseStudy).flags)).toContain("animal_to_human");
  });

  it("fires for cell studies", () => {
    const c = claim("The extract may protect adults from infection.");
    const cells: ExtendedStudyProfile = { ...baseStudy, design: "in_vitro", population: "cells" };
    expect(types(run(c, result(c, { articleStrength: 2 }), cells).flags)).toContain("animal_to_human");
  });

  it("does not fire when the article says the result is in mice", () => {
    const c = claim("In mice, the compound helped people-sized doses work.", { mentionsHumans: true });
    expect(types(run(c, result(c), mouseStudy).flags)).not.toContain("animal_to_human");
  });

  it("does not fire for a human study", () => {
    const c = claim("This compound will help people live longer.");
    expect(types(run(c, result(c)).flags)).not.toContain("animal_to_human");
  });

  it("does not fire when the sentence has no human reference", () => {
    const c = claim("The compound extends lifespan.");
    expect(types(run(c, result(c), mouseStudy).flags)).not.toContain("animal_to_human");
  });
});

describe("dropped_hedge", () => {
  it("fires when the paper hedges and the article does not", () => {
    const c = claim("Coffee lowers mortality.");
    const { flags } = run(c, result(c, { paperSentence: pairedQuote }), { ...baseStudy, design: "rct" });
    const flag = flags.find((entry) => entry.type === "dropped_hedge");
    expect(flag?.evidence.map((quote) => quote.source)).toEqual(["article", "paper"]);
  });

  it("does not fire when the article hedges too", () => {
    const c = claim("Coffee may lower mortality.");
    const { flags } = run(c, result(c, { paperSentence: pairedQuote }), { ...baseStudy, design: "rct" });
    expect(types(flags)).not.toContain("dropped_hedge");
  });

  it("does not fire when the paper has no hedge", () => {
    const plain: Quote = { text: PAPER_SIZE, source: "paper", section: "abstract" };
    const c = claim("Coffee lowers mortality.");
    const { flags } = run(c, result(c, { paperSentence: plain }), { ...baseStudy, design: "rct" });
    expect(types(flags)).not.toContain("dropped_hedge");
  });

  it("does not fire when the article is no stronger than the paper", () => {
    const c = claim("Coffee drinkers had a lower risk of death.");
    const { flags } = run(
      c,
      result(c, { paperSentence: pairedQuote, articleStrength: 1, paperStrength: 1, label: "matches" }),
      { ...baseStudy, design: "rct" },
    );
    expect(types(flags)).not.toContain("dropped_hedge");
  });

  it("does not fire when there is no paired paper sentence", () => {
    const c = claim("Coffee lowers mortality.");
    expect(types(run(c, result(c), { ...baseStudy, design: "rct" }).flags)).not.toContain("dropped_hedge");
  });
});

describe("advice_not_in_paper", () => {
  const advice = "You should switch to tea today.";

  it("fires for advice without paper context and carries the advice sentence", () => {
    const c = claim(advice, { isAdvice: true });
    const { flags } = run(c, result(c, { label: "advice", articleStrength: null, context: null }));
    expect(flags).toEqual([
      expect.objectContaining({
        type: "advice_not_in_paper",
        claimId: "c1",
        evidence: [{ text: advice, source: "article" }],
      }),
    ]);
  });

  it("does not fire when the paper has its own recommendation", () => {
    const c = claim(advice, { isAdvice: true });
    const { flags } = run(c, result(c, { label: "advice", articleStrength: null, context: pairedQuote }));
    expect(flags).toEqual([]);
  });

  it("never applies strength-based rules to advice claims", () => {
    const c = claim(advice, { isAdvice: true });
    const { flags } = run(c, result(c, { label: "advice", articleStrength: 3, context: pairedQuote }));
    expect(types(flags)).toEqual([]);
  });
});

describe("sample_size_omitted", () => {
  const small: ExtendedStudyProfile = {
    ...baseStudy,
    design: "rct",
    sampleSize: 42,
    evidence: [{ text: PAPER_SIZE, source: "paper", section: "abstract" }],
  };
  const c = claim("Tea improves memory.");
  const plain = result(c, { articleStrength: 1, paperStrength: 1, label: "matches" });

  it("fires for a small study when the article never says how many people", () => {
    const { flags } = run(c, plain, small, "Tea improves memory. Researchers say more work is needed.");
    const flag = flags.find((entry) => entry.type === "sample_size_omitted");
    expect(flag?.claimId).toBeNull();
    expect(flag?.evidence).toEqual([{ text: PAPER_SIZE, source: "paper", section: "abstract" }]);
  });

  it("finds the size sentence in the abstract when the profile evidence lacks it", () => {
    const { flags } = run(c, plain, { ...small, evidence: [] }, "Tea improves memory.");
    expect(types(flags)).toContain("sample_size_omitted");
  });

  it("does not fire when the article states the number", () => {
    expect(types(run(c, plain, small, "A trial of 42 volunteers found tea improves memory.").flags)).not.toContain(
      "sample_size_omitted",
    );
  });

  it("does not fire when the article gives a participant count with a different number", () => {
    expect(types(run(c, plain, small, "Researchers tested 40 people on tea.").flags)).not.toContain(
      "sample_size_omitted",
    );
  });

  it("does not fire for a large study or an unknown size", () => {
    expect(types(run(c, plain, { ...small, sampleSize: 100 }, "Tea.").flags)).not.toContain("sample_size_omitted");
    expect(types(run(c, plain, { ...small, sampleSize: null }, "Tea.").flags)).not.toContain("sample_size_omitted");
  });

  it("drops the flag when no verified size sentence exists", () => {
    const { flags } = run(c, plain, { ...small, sampleSize: 7, evidence: [] }, "Tea.");
    expect(types(flags)).not.toContain("sample_size_omitted");
  });
});

describe("quote verification", () => {
  it("drops evidence that is not in the sources and counts it", () => {
    const c = claim("Coffee cuts your risk of dying early.");
    const invented: Quote = { text: "This sentence is not in the paper at all.", source: "paper", section: "abstract" };
    const { flags, droppedQuotes } = run(c, result(c, { paperSentence: invented }));
    expect(droppedQuotes).toBe(1);
    const flag = flags.find((entry) => entry.type === "causal_from_observational");
    expect(flag?.evidence).toEqual([c.articleSentence]);
  });

  it("drops a flag whose evidence is entirely unverifiable", () => {
    const c = claim("Coffee cuts your risk of dying early.");
    const input: DistortionInput = {
      study: baseStudy,
      claims: [{ claim: c, result: result(c) }],
      paperSentences,
      articleText: "Something else entirely.",
      sources: { article: "Something else entirely.", paper: { abstract: "Nothing relevant." } },
    };
    const out = detectDistortions(input);
    expect(out.flags).toEqual([]);
    expect(out.droppedQuotes).toBeGreaterThan(0);
  });
});

describe("word helpers", () => {
  it("detects hedges, human references and participant counts", () => {
    expect(hasHedge("results suggest a link")).toBe(true);
    expect(hasHedge("Coffee lowers mortality.")).toBe(false);
    expect(mentionsHumans("This helps people sleep")).toBe(true);
    expect(mentionsHumans("This helps mice sleep")).toBe(false);
    expect(articleStatesParticipantCount("a study of 1,200 adult men", 40)).toBe(true);
    expect(articleStatesParticipantCount("a study of men", 40)).toBe(false);
  });
});

describe("causal wording for survey and qualitative designs", () => {
  const text = "Social media causes anxiety in teenagers.";

  it("fires for a survey study with a strength 3 claim and a survey-specific explanation", () => {
    const c = claim(text);
    const { flags } = run(c, result(c), { ...baseStudy, design: "survey" });
    const flag = flags.find((entry) => entry.type === "causal_from_observational");
    expect(flag?.explanation).toMatch(/survey/);
  });

  it("fires for a qualitative study with a qualitative-specific explanation", () => {
    const c = claim(text);
    const { flags } = run(c, result(c), { ...baseStudy, design: "qualitative" });
    expect(flags.find((entry) => entry.type === "causal_from_observational")?.explanation).toMatch(/qualitative/);
  });

  it("does not fire for a survey claim below strength 3", () => {
    const c = claim(text);
    expect(types(run(c, result(c, { articleStrength: 2 }), { ...baseStudy, design: "survey" }).flags)).not.toContain(
      "causal_from_observational",
    );
  });

  it("does not fire for an experiment or a meta-analysis", () => {
    const c = claim(text);
    expect(types(run(c, result(c), { ...baseStudy, design: "experiment" }).flags)).not.toContain("causal_from_observational");
    expect(types(run(c, result(c), { ...baseStudy, design: "meta_analysis" }).flags)).not.toContain("causal_from_observational");
  });
});

describe("model_result_as_real_world", () => {
  const modelStudy: ExtendedStudyProfile = { ...baseStudy, design: "simulation_or_model", population: "organisms_or_systems" };

  it("fires when a model result is stated as fact at strength 3", () => {
    const c = claim("The oceans will rise two meters and drown the coast.");
    const { flags } = run(c, result(c, { paperSentence: pairedQuote }), modelStudy);
    const flag = flags.find((entry) => entry.type === "model_result_as_real_world");
    expect(flag?.claimId).toBe("c1");
    expect(flag?.explanation).toMatch(/model or simulation/);
    expect(flag?.evidence.map((quote) => quote.source)).toEqual(["article", "paper"]);
  });

  it("also treats the older modeling design as a model", () => {
    const c = claim("The policy will cut emissions in half.");
    expect(types(run(c, result(c), { ...modelStudy, design: "modeling" }).flags)).toContain("model_result_as_real_world");
  });

  it("does not fire when the article says it is a model or projection", () => {
    for (const sentence of [
      "Simulations show the oceans rising two meters.",
      "The model predicts that the policy cuts emissions in half.",
      "Projected sea level rise drowns the coast.",
    ]) {
      const c = claim(sentence);
      expect(types(run(c, result(c), modelStudy).flags)).not.toContain("model_result_as_real_world");
    }
  });

  it("does not fire below strength 3, for other designs, or for advice", () => {
    const c = claim("The oceans may rise two meters.");
    expect(types(run(c, result(c, { articleStrength: 2 }), modelStudy).flags)).not.toContain("model_result_as_real_world");
    const d = claim("The oceans will rise two meters.");
    expect(types(run(d, result(d), { ...baseStudy, design: "experiment" }).flags)).not.toContain("model_result_as_real_world");
    const e = claim("You should move inland now.", { isAdvice: true });
    expect(types(run(e, result(e, { label: "advice", articleStrength: null, context: pairedQuote }), modelStudy).flags)).toEqual([]);
  });

  it("can fire alongside no observational flag for the same claim", () => {
    const c = claim("The oceans will rise two meters and drown the coast.");
    const list = types(run(c, result(c), modelStudy).flags);
    expect(list).toContain("model_result_as_real_world");
    expect(list).not.toContain("causal_from_observational");
  });
});

describe("size_not_found", () => {
  it("is added by detectDistortions when the article's size word has no figure in the paper", () => {
    const c = claim("Coffee triples the chance of living longer.");
    const { flags } = run(c, result(c, { paperSentence: pairedQuote }));
    const flag = flags.find((entry) => entry.type === "size_not_found");
    expect(flag?.explanation).toBe("The article says 'triples'. We couldn't find a matching figure in the paper.");
    expect(flag?.claimId).toBe(c.id);
  });

  it("does not change the label and is absent without a size word", () => {
    const c = claim("Coffee drinkers lived longer.");
    expect(types(run(c, result(c, { paperSentence: pairedQuote })).flags)).not.toContain("size_not_found");
  });
});
