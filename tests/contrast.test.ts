import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio, readTokens } from "@/lib/ui/contrast";

const tokens = readTokens(readFileSync("app/globals.css", "utf8"));

const AA_TEXT = 4.5;
const AA_LARGE = 3;

const textPairs: Array<[string, string]> = [
  ["ink", "card"],
  ["ink", "card-alt"],
  ["ink", "page"],
  ["ink", "gold"],
  ["ink", "hl-red"],
  ["ink", "hl-gold"],
  ["muted", "card"],
  ["muted", "card-alt"],
  ["red-ink", "card"],
  ["red-ink", "card-alt"],
  ["green-ink", "card"],
  ["green-ink", "card-alt"],
  ["blue-ink", "card"],
  ["blue-ink", "card-alt"],
  ["card", "ink"],
];

const largePairs: Array<[string, string]> = [
  ["red", "card"],
  ["red", "card-alt"],
];

describe("palette contrast", () => {
  it("defines every token used in the pairs", () => {
    for (const name of new Set([...textPairs, ...largePairs].flat())) expect(tokens[name]).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it.each(textPairs)("%s on %s passes AA for body text", (foreground, background) => {
    expect(contrastRatio(tokens[foreground], tokens[background])).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it.each(largePairs)("%s on %s passes AA for large text", (foreground, background) => {
    expect(contrastRatio(tokens[foreground], tokens[background])).toBeGreaterThanOrEqual(AA_LARGE);
  });

  it("keeps muted ink off the page color and gold out of text", () => {
    expect(contrastRatio(tokens.muted, tokens.page)).toBeLessThan(AA_TEXT);
    expect(contrastRatio(tokens.gold, tokens.card)).toBeLessThan(AA_LARGE);
  });

  it("uses the requested base palette", () => {
    expect(tokens.page.toLowerCase()).toBe("#b9ab92");
    expect(tokens.card.toLowerCase()).toBe("#f2ebdd");
    expect(tokens["card-alt"].toLowerCase()).toBe("#e7dcc8");
    expect(tokens.ink.toLowerCase()).toBe("#24201b");
    expect(tokens.red.toLowerCase()).toBe("#c94732");
    expect(tokens.gold.toLowerCase()).toBe("#d7a83e");
  });
});
