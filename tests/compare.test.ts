import { describe, expect, it } from "vitest";
import { buildClaimResult, compareStrength } from "@/lib/pipeline/compare";
import { claimResultSchema, type Strength } from "@/lib/schemas";

const levels: Strength[] = [0, 1, 2, 3];

describe("compareStrength truth table", () => {
  const cases: Array<[Strength, Strength, string]> = [];
  for (const article of levels) {
    for (const paper of levels) {
      cases.push([article, paper, article > paper ? "exaggerates" : article < paper ? "downplays" : "matches"]);
    }
  }

  it.each(cases)("article %i vs paper %i is %s", (article, paper, expected) => {
    expect(compareStrength(article, paper)).toBe(expected);
  });

  it("covers all sixteen combinations with the expected counts", () => {
    const labels = cases.map(([, , label]) => label);
    expect(labels.filter((label) => label === "exaggerates")).toHaveLength(6);
    expect(labels.filter((label) => label === "downplays")).toHaveLength(6);
    expect(labels.filter((label) => label === "matches")).toHaveLength(4);
  });

  it("returns unpaired when either side is missing", () => {
    for (const level of levels) {
      expect(compareStrength(level, null)).toBe("unpaired");
      expect(compareStrength(null, level)).toBe("unpaired");
    }
    expect(compareStrength(null, null)).toBe("unpaired");
  });

  it("treats a rating of 0 as a real rating, not as missing", () => {
    expect(compareStrength(0, 0)).toBe("matches");
    expect(compareStrength(1, 0)).toBe("exaggerates");
    expect(compareStrength(0, 1)).toBe("downplays");
  });
});

describe("buildClaimResult", () => {
  const articleSentence = { text: "Drinking coffee protects you from an early death.", source: "article" as const };
  const paperSentence = {
    text: "Coffee consumption was associated with lower mortality.",
    source: "paper" as const,
    section: "results",
  };

  it("labels an exaggeration and highlights the words that drove each rating", () => {
    const result = buildClaimResult({
      id: "c1",
      articleSentence,
      paperSentence,
      articleStrength: 3,
      paperStrength: 1,
    });
    expect(result.label).toBe("exaggerates");
    expect(result.highlight.article).toEqual(["protects"]);
    expect(result.highlight.paper).toEqual(["associated with", "lower"]);
    expect(claimResultSchema.safeParse(result).success).toBe(true);
  });

  it("highlights only words that appear verbatim in the sentences", () => {
    const result = buildClaimResult({
      id: "c1",
      articleSentence,
      paperSentence,
      articleStrength: 3,
      paperStrength: 1,
    });
    for (const word of result.highlight.article) expect(articleSentence.text).toContain(word);
    for (const word of result.highlight.paper) expect(paperSentence.text).toContain(word);
  });

  it("labels a match and a downplay", () => {
    expect(
      buildClaimResult({ id: "c2", articleSentence, paperSentence, articleStrength: 2, paperStrength: 2 }).label,
    ).toBe("matches");
    expect(
      buildClaimResult({ id: "c3", articleSentence, paperSentence, articleStrength: 1, paperStrength: 3 }).label,
    ).toBe("downplays");
  });

  it("is unpaired with no paper sentence, even if a paper strength was supplied", () => {
    const result = buildClaimResult({
      id: "c4",
      articleSentence,
      paperSentence: null,
      articleStrength: 3,
      paperStrength: 2,
    });
    expect(result.label).toBe("unpaired");
    expect(result.paperStrength).toBeNull();
    expect(result.paperSentence).toBeNull();
    expect(result.highlight.paper).toEqual([]);
    expect(claimResultSchema.safeParse(result).success).toBe(true);
  });

  it("is unpaired when the paper sentence could not be rated", () => {
    const result = buildClaimResult({
      id: "c5",
      articleSentence,
      paperSentence,
      articleStrength: 3,
      paperStrength: null,
    });
    expect(result.label).toBe("unpaired");
    expect(result.paperSentence).toEqual(paperSentence);
  });
});
