import { describe, expect, it } from "vitest";
import { findRecommendationSentences, resolveAdvice } from "@/lib/pipeline/advice";
import type { PaperSentence } from "@/lib/pipeline/resolvePaper";

function paperOf(entries: Array<[string, PaperSentence["section"]]>): PaperSentence[] {
  return entries.map(([text, section], index) => ({ index, section, text, start: 0, end: text.length }));
}

describe("findRecommendationSentences", () => {
  const sentences = paperOf([
    ["Clinicians should counsel patients to limit sugary drinks.", "discussion"],
    ["We recommend drinking water instead of soda.", "conclusion"],
    ["Participants should be at least 18 years old.", "methods"],
    ["Current guidelines recommend two servings of fish per week.", "introduction"],
    ["The results should be interpreted with caution.", "discussion"],
    ["Public health implications include earlier screening.", "discussion"],
    ["Coffee drinkers had lower mortality.", "results"],
    ["Several limitations should be acknowledged.", "limitations"],
  ]);

  it("keeps the paper's own recommendations", () => {
    const texts = findRecommendationSentences(sentences).map((sentence) => sentence.text);
    expect(texts).toEqual([
      "Clinicians should counsel patients to limit sugary drinks.",
      "We recommend drinking water instead of soda.",
      "Public health implications include earlier screening.",
    ]);
  });

  it("ignores methods, introduction, limitation and caution sentences", () => {
    const texts = findRecommendationSentences(sentences).map((sentence) => sentence.text);
    expect(texts).not.toContain("Participants should be at least 18 years old.");
    expect(texts).not.toContain("Current guidelines recommend two servings of fish per week.");
    expect(texts).not.toContain("The results should be interpreted with caution.");
    expect(texts).not.toContain("Several limitations should be acknowledged.");
  });

  it("returns nothing for a paper without recommendations", () => {
    expect(findRecommendationSentences(paperOf([["Coffee drinkers had lower mortality.", "results"]]))).toEqual([]);
  });
});

describe("resolveAdvice", () => {
  const recommendations = paperOf([
    ["Clinicians should counsel patients to limit sugary drinks.", "discussion"],
    ["We recommend drinking more water throughout the day.", "conclusion"],
  ]);

  it("reports not_in_paper when there are no recommendation sentences", () => {
    expect(resolveAdvice("Drink more tea today", [])).toEqual({ kind: "not_in_paper" });
  });

  it("returns the closest recommendation by BM25 as a paper quote", () => {
    const outcome = resolveAdvice("You should drink more water every day", recommendations);
    expect(outcome.kind).toBe("paper_context");
    if (outcome.kind === "paper_context") {
      expect(outcome.sentence.index).toBe(1);
      expect(outcome.quote).toEqual({
        text: "We recommend drinking more water throughout the day.",
        source: "paper",
        section: "conclusion",
      });
    }
  });

  it("still returns a recommendation when nothing overlaps", () => {
    const outcome = resolveAdvice("Buy a juicer", recommendations);
    expect(outcome.kind).toBe("paper_context");
  });
});
