import { describe, expect, it } from "vitest";
import type { AnalysisClaim } from "@/lib/analysisSchemas";
import { factorFoundInPaper, findSizeMentions, sizeFlagFor } from "@/lib/pipeline/magnitude";

function claim(text: string, paper: string | null = null, extra: Partial<AnalysisClaim> = {}): AnalysisClaim {
  return {
    id: "c1",
    articleSentence: { text, source: "article" },
    paperSentence: paper ? { text: paper, source: "paper", section: "abstract" } : null,
    articleStrength: 3,
    paperStrength: 1,
    label: "exaggerates",
    isAdvice: false,
    context: null,
    highlight: { article: [], paper: [] },
    ...extra,
  };
}

describe("findSizeMentions", () => {
  it("finds the size words", () => {
    const cases: Array<[string, number]> = [
      ["Social media use triples depression symptoms", 3],
      ["Coffee doubles the risk", 2],
      ["The risk was tripled", 3],
      ["It quadruples the odds", 4],
      ["Drug halves the risk", 0.5],
      ["The treatment cuts mortality in half", 0.5],
      ["People were twice as likely to quit", 2],
      ["They were 3 times more likely to relapse", 3],
      ["A five times higher risk", 5],
      ["a 2-fold increase", 2],
      ["a three-fold rise", 3],
    ];
    for (const [text, factor] of cases) expect(findSizeMentions(text).map((mention) => mention.factor)).toContain(factor);
  });

  it("returns the size word verbatim", () => {
    expect(findSizeMentions("Social media use triples depression")[0].word).toBe("triples");
    expect(findSizeMentions("They were 3 times more likely")[0].word).toBe("3 times");
  });

  it("ignores text without a size word and frequency phrases", () => {
    expect(findSizeMentions("Coffee was linked to lower mortality.")).toEqual([]);
    expect(findSizeMentions("They exercised 3 times a week and half of them slept well.")).toEqual([]);
    expect(findSizeMentions("A double-blind trial of triple therapy")).toEqual([]);
  });
});

describe("factorFoundInPaper", () => {
  it("finds fold, ratio, percentage and lexical matches", () => {
    expect(factorFoundInPaper(2, "There was a 2-fold increase in risk.")).toBe(true);
    expect(factorFoundInPaper(2, "Smokers had greater odds (OR 2.1; 95% CI 1.7-2.6).")).toBe(true);
    expect(factorFoundInPaper(2, "The hazard ratio was 1.95 for heavy users.")).toBe(true);
    expect(factorFoundInPaper(2, "Risk was 100% higher in the exposed group.")).toBe(true);
    expect(factorFoundInPaper(2, "Exposure doubled the incidence.")).toBe(true);
    expect(factorFoundInPaper(0.5, "Risk was 50% lower among users.")).toBe(true);
    expect(factorFoundInPaper(0.5, "Mortality decreased by 52%.")).toBe(true);
    expect(factorFoundInPaper(3, "an increase of 200%")).toBe(true);
  });

  it("does not match unrelated numbers", () => {
    expect(factorFoundInPaper(3, "Use was associated with a 7% to 9% rise in symptoms (β, 0.07).")).toBe(false);
    expect(factorFoundInPaper(3, "The sample had 11 876 children; 50% of them were girls.")).toBe(false);
    expect(factorFoundInPaper(2, "Risk was 30% higher.")).toBe(false);
  });
});

describe("sizeFlagFor", () => {
  it("flags triples when the paper has no matching figure", () => {
    const flag = sizeFlagFor(
      claim(
        "Social media use triples depression symptoms for pre-teens: Study",
        "In this cohort study of 11 876 children, higher social media use was associated with greater depressive symptoms.",
      ),
      "A 7% rise in depressive symptoms was observed. Estimates were small (β, 0.07).",
    );
    expect(flag?.type).toBe("size_not_found");
    expect(flag?.explanation).toBe("The article says 'triples'. We couldn't find a matching figure in the paper.");
    expect(flag?.evidence).toHaveLength(1);
    expect(flag?.evidence[0].source).toBe("article");
  });

  it("includes the paired paper sentence when it has relevant figures", () => {
    const flag = sizeFlagFor(
      claim("Coffee triples the risk", "Risk was 12% higher (HR 1.12; 95% CI 1.05-1.2)."),
      "Risk was 12% higher (HR 1.12; 95% CI 1.05-1.2).",
    );
    expect(flag?.evidence.map((quote) => quote.source)).toEqual(["article", "paper"]);
  });

  it("does not flag doubles when the paper says 2-fold", () => {
    expect(sizeFlagFor(claim("Coffee doubles the risk"), "We found a 2-fold higher risk.")).toBeNull();
  });

  it("does not flag twice as likely when the paper has OR 2.1", () => {
    expect(sizeFlagFor(claim("Users were twice as likely to quit"), "Quitting was more likely (OR 2.1; 95% CI 1.4-3.1).")).toBeNull();
  });

  it("does not flag halves when the paper has 50% lower", () => {
    expect(sizeFlagFor(claim("The drug halves the risk of relapse"), "Relapse was 50% lower in the treated group.")).toBeNull();
  });

  it("does nothing without a size word and never for advice", () => {
    expect(sizeFlagFor(claim("Coffee drinkers lived longer."), "Nothing relevant.")).toBeNull();
    expect(sizeFlagFor(claim("Parents should halve screen time", null, { isAdvice: true, label: "advice" }), "Nothing.")).toBeNull();
  });

  it("never changes the label", () => {
    const input = claim("Coffee triples the risk");
    const before = input.label;
    sizeFlagFor(input, "no figures");
    expect(input.label).toBe(before);
  });
});
