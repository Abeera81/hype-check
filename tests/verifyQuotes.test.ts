import { describe, expect, it } from "vitest";
import { verifyQuotes } from "@/lib/pipeline/verifyQuotes";
import type { Quote } from "@/lib/schemas";

const article = "Coffee drinkers\nlived longer.   The “study” found a link — not proof.";
const paper = {
  methods: "We enrolled 500 adults. Intake was self-reported.",
  results: "Risk was lower (HR 0.78).",
};

const fromArticle = (text: string): Quote => ({ text, source: "article" });
const fromPaper = (text: string, section?: string): Quote => ({ text, source: "paper", section });

describe("verifyQuotes", () => {
  it("keeps quotes that appear verbatim", () => {
    const result = verifyQuotes([fromArticle("Coffee drinkers"), fromPaper("Risk was lower (HR 0.78).", "results")], {
      article,
      paper,
    });
    expect(result.kept).toHaveLength(2);
    expect(result.droppedCount).toBe(0);
  });

  it("drops a fabricated quote and counts it", () => {
    const fabricated = fromPaper("Coffee cures cancer in all adults.", "results");
    const result = verifyQuotes([fromPaper("We enrolled 500 adults.", "methods"), fabricated], {
      paper,
    });
    expect(result.kept.map((quote) => quote.text)).toEqual(["We enrolled 500 adults."]);
    expect(result.droppedCount).toBe(1);
  });

  it("ignores whitespace, quote-mark and dash differences", () => {
    const result = verifyQuotes(
      [fromArticle('Coffee drinkers lived longer. The "study" found a link - not proof.')],
      { article },
    );
    expect(result.droppedCount).toBe(0);
  });

  it("drops a quote that is only a partial word match of different text", () => {
    const result = verifyQuotes([fromArticle("Coffee drinkers lived shorter.")], { article });
    expect(result.droppedCount).toBe(1);
  });

  it("checks article quotes against the article and paper quotes against the paper", () => {
    const result = verifyQuotes(
      [fromArticle("We enrolled 500 adults."), fromPaper("Coffee drinkers lived longer.")],
      { article, paper },
    );
    expect(result.kept).toEqual([]);
    expect(result.droppedCount).toBe(2);
  });

  it("checks a paper quote against its stated section", () => {
    const wrongSection = fromPaper("Risk was lower (HR 0.78).", "methods");
    const noSection = fromPaper("Risk was lower (HR 0.78).");
    const result = verifyQuotes([wrongSection, noSection], { paper });
    expect(result.kept).toEqual([noSection]);
    expect(result.droppedCount).toBe(1);
  });

  it("accepts a paper given as one string", () => {
    const result = verifyQuotes([fromPaper("Intake was self-reported.")], {
      paper: "We enrolled 500 adults.\n\nIntake was self-reported.",
    });
    expect(result.droppedCount).toBe(0);
  });

  it("drops empty quotes and quotes when the source is missing", () => {
    const result = verifyQuotes([fromArticle("   "), fromArticle("Coffee drinkers"), fromPaper("x")], {});
    expect(result.kept).toEqual([]);
    expect(result.droppedCount).toBe(3);
  });

  it("handles an empty list", () => {
    expect(verifyQuotes([], { article })).toEqual({ kept: [], droppedCount: 0 });
  });
});
