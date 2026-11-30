import { describe, expect, it } from "vitest";
import { normalize, splitSentences } from "@/lib/text";

const texts = (input: string) => splitSentences(input).map((sentence) => sentence.text);

describe("normalize", () => {
  it("collapses whitespace and trims", () => {
    expect(normalize("  a \n\t b   c  ")).toBe("a b c");
  });

  it("unifies curly quotes, apostrophes and dashes", () => {
    expect(normalize("“It’s 2–3 — fine”")).toBe('"It\'s 2-3 - fine"');
  });

  it("removes zero-width characters and converts non-breaking spaces", () => {
    expect(normalize("a​b c")).toBe("ab c");
  });

  it("is idempotent", () => {
    const once = normalize("‘x’  –  y");
    expect(normalize(once)).toBe(once);
  });
});

describe("splitSentences", () => {
  it("splits plain sentences and reports offsets into the original text", () => {
    const input = "Coffee was studied. Results were mixed! Was it causal?";
    const sentences = splitSentences(input);
    expect(sentences.map((s) => s.text)).toEqual([
      "Coffee was studied.",
      "Results were mixed!",
      "Was it causal?",
    ]);
    expect(sentences.map((s) => s.index)).toEqual([0, 1, 2]);
    for (const sentence of sentences) {
      expect(input.slice(sentence.start, sentence.end)).toBe(sentence.text);
    }
  });

  it("does not split on common abbreviations", () => {
    expect(texts("Smith et al. reported a link. Dr. Jones disagreed.")).toEqual([
      "Smith et al. reported a link.",
      "Dr. Jones disagreed.",
    ]);
    expect(texts("Some foods, i.e. nuts, help. See Fig. 2 for details.")).toEqual([
      "Some foods, i.e. nuts, help.",
      "See Fig. 2 for details.",
    ]);
    expect(texts("Group A vs. Group B differed. Approx. 40 people dropped out.")).toEqual([
      "Group A vs. Group B differed.",
      "Approx. 40 people dropped out.",
    ]);
  });

  it("does not split on decimals or p-values", () => {
    expect(texts("The mean was 3.5 units. The result had p < 0.05. It held up.")).toEqual([
      "The mean was 3.5 units.",
      "The result had p < 0.05.",
      "It held up.",
    ]);
    expect(texts("The effect was significant (p = 0.03). More work is needed.")).toEqual([
      "The effect was significant (p = 0.03).",
      "More work is needed.",
    ]);
  });

  it("splits after a one-letter word that is not a name initial", () => {
    expect(texts("Take vitamin D. The study found nothing.")).toEqual([
      "Take vitamin D.",
      "The study found nothing.",
    ]);
  });

  it("keeps initials inside names", () => {
    expect(texts("Led by John F. Kennedy University staff. Done.")).toEqual([
      "Led by John F. Kennedy University staff.",
      "Done.",
    ]);
  });

  it("handles closing quotes after the period", () => {
    expect(texts('He said "it works." Then he left.')).toEqual([
      'He said "it works."',
      "Then he left.",
    ]);
  });

  it("makes a headline without a final period its own sentence", () => {
    const input =
      "Coffee may cut heart risk, study finds\nResearchers followed 500,000 adults for ten years. They found a link.";
    expect(texts(input)).toEqual([
      "Coffee may cut heart risk, study finds",
      "Researchers followed 500,000 adults for ten years.",
      "They found a link.",
    ]);
  });

  it("treats paragraph breaks as boundaries", () => {
    expect(texts("First paragraph without period\n\nSecond paragraph here.")).toEqual([
      "First paragraph without period",
      "Second paragraph here.",
    ]);
  });

  it("splits a bullet list into one sentence per item and strips markers", () => {
    const input = "Key points:\n- Eat more fiber\n- Limit sugar intake\n• Sleep well\n1. Walk daily";
    const sentences = splitSentences(input);
    expect(sentences.map((s) => s.text)).toEqual([
      "Key points:",
      "Eat more fiber",
      "Limit sugar intake",
      "Sleep well",
      "Walk daily",
    ]);
    for (const sentence of sentences) {
      expect(input.slice(sentence.start, sentence.end)).toBe(sentence.text);
    }
  });

  it("handles Windows line endings", () => {
    expect(texts("Headline here\r\nBody sentence one. Body two.")).toEqual([
      "Headline here",
      "Body sentence one.",
      "Body two.",
    ]);
  });

  it("stays fast on a very long single line", () => {
    const input = "Filler sentence about health. ".repeat(10000);
    const startedAt = performance.now();
    const sentences = splitSentences(input);
    expect(sentences).toHaveLength(10000);
    expect(performance.now() - startedAt).toBeLessThan(1000);
  });

  it("returns nothing for empty input", () => {
    expect(splitSentences("  \n\n ")).toEqual([]);
  });
});
