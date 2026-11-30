import { describe, expect, it } from "vitest";
import { containsInteger, extractIntegers, normalize, splitSentences } from "@/lib/text";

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

describe("extractIntegers and containsInteger", () => {
  it.each([
    "498,201",
    "498 201",
    "498201",
    "498.201",
    "498 201",
    "498 201",
    "498 201",
  ])("reads %s as 498201", (written) => {
    expect(containsInteger(`The cohort had ${written} participants.`, 498201)).toBe(true);
  });

  it("finds a number inside parentheses and at sentence end", () => {
    expect(containsInteger("Participants (n = 13,757) were followed.", 13757)).toBe(true);
    expect(containsInteger("We enrolled 500.", 500)).toBe(true);
  });

  it("does not split a grouped number into its parts", () => {
    const numbers = extractIntegers("There were 13,757 people.");
    expect(numbers.has(13757)).toBe(true);
    expect(numbers.has(13)).toBe(false);
    expect(numbers.has(757)).toBe(false);
  });

  it("reads separate numbers that are not grouped", () => {
    const numbers = extractIntegers("Ages 37 and 73 in 2006-2010, n=40.");
    for (const value of [37, 73, 2006, 2010, 40]) expect(numbers.has(value)).toBe(true);
  });

  it("does not parse word forms or magnitudes", () => {
    expect(containsInteger("It included 1.2 million participants.", 1200000)).toBe(false);
    expect(containsInteger("It included 1.2 million participants.", 1)).toBe(false);
    expect(containsInteger("It included 5 million participants.", 5)).toBe(false);
    expect(containsInteger("It included 5 million participants.", 5000000)).toBe(false);
    expect(containsInteger("It included half a million participants.", 500000)).toBe(false);
  });

  it("does not treat decimals or percentages as integers", () => {
    expect(containsInteger("The ratio was 0.5.", 5)).toBe(false);
    expect(containsInteger("The ratio was 0.5.", 0)).toBe(false);
    expect(containsInteger("About 50% dropped out.", 50)).toBe(false);
  });

  it("returns an empty set when there are no digits", () => {
    expect(extractIntegers("no numbers here").size).toBe(0);
  });
});
