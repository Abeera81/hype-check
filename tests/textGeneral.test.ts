import { describe, expect, it } from "vitest";
import { createRetriever } from "@/lib/pipeline/pairEvidence";
import type { PaperSentence } from "@/lib/pipeline/resolvePaper";
import { hypeMatches } from "@/lib/text";
import {
  allHypeMatches,
  buildGeneralBm25Query,
  GENERAL_SYNONYM_GROUPS,
  generalHypeMatches,
  matchesAnyHypeLexicon,
} from "@/lib/textGeneral";

function sentencesOf(texts: Array<[string, PaperSentence["section"]]>): PaperSentence[] {
  return texts.map(([text, section], index) => ({ index, section, text, start: 0, end: text.length }));
}

describe("general hype lexicon", () => {
  it.each([
    "Scientists discover a new way to store carbon.",
    "A breakthrough in battery chemistry.",
    "The revolutionary method rewrites the textbook.",
    "This game-changer could change everything.",
    "The study confirms that the ice sheet is shrinking.",
    "Researchers finally explain the origin of the signal.",
    "New work solves the puzzle of dark matter.",
    "The findings overturn decades of thinking.",
    "This will end hunger in the region.",
    "Here is the answer to the energy crisis.",
    "Scientists found the cure for the problem.",
  ])("flags %s", (sentence) => {
    expect(generalHypeMatches(sentence).length).toBeGreaterThan(0);
    expect(matchesAnyHypeLexicon(sentence)).toBe(true);
  });

  it("matches whole words and inflections only", () => {
    expect(generalHypeMatches("The breakthrough rate was measured")).toHaveLength(1);
    expect(generalHypeMatches("A confirmation bias was observed")).toEqual([]);
    expect(generalHypeMatches("The solvent dissolved the sample")).toEqual([]);
    expect(generalHypeMatches("Overturned chairs were counted")).toHaveLength(1);
  });

  it("skips negated claims", () => {
    expect(generalHypeMatches("The data does not confirm the theory.")).toEqual([]);
    expect(generalHypeMatches("The model cannot solve the problem.")).toEqual([]);
    expect(generalHypeMatches("It doesn't prove anything.")).toEqual([]);
  });

  it("still skips uncertainty and question framing", () => {
    expect(generalHypeMatches("Is this the breakthrough scientists discover?")).toEqual([]);
    expect(generalHypeMatches("It is unclear whether the study confirms the effect.")).toEqual([]);
    expect(generalHypeMatches("Experts debate whether it will end poverty.")).toEqual([]);
    expect(generalHypeMatches("Critics argue it is a game changer.")).toEqual([]);
  });

  it("merges with the frozen health lexicon without duplicates", () => {
    expect(hypeMatches("Scientists discover a breakthrough")).toEqual([]);
    expect(allHypeMatches("Coffee slashes risk, a breakthrough, scientists discover more")).toEqual([
      "slashes",
      "breakthrough",
      "scientists discover",
    ]);
    expect(allHypeMatches("This proves coffee protects you")).toEqual(["protects", "proves"]);
    expect(matchesAnyHypeLexicon("Coffee drinkers were studied for a decade.")).toBe(false);
  });
});

describe("general synonym groups", () => {
  it("has between 15 and 20 groups", () => {
    expect(GENERAL_SYNONYM_GROUPS.length).toBeGreaterThanOrEqual(15);
    expect(GENERAL_SYNONYM_GROUPS.length).toBeLessThanOrEqual(20);
  });

  it("expands a general term with the group's other words at reduced weight", () => {
    const query = buildGeneralBm25Query("Global warming is accelerating");
    expect(query.get("warm")).toBe(1);
    expect(query.get("temperature")).toBe(0.5);
    expect(query.get("rise")).toBe(0.5);
    expect(query.get("climate")).toBe(0.5);
  });

  it("does not expand when expansion is off and keeps the health expansion", () => {
    expect(buildGeneralBm25Query("global warming", { expand: false }).has("temperature")).toBe(false);
    const health = buildGeneralBm25Query("coffee lowers mortality");
    expect(health.get("death")).toBe(0.5);
  });

  it("retrieves a paper sentence about temperature rise for a global warming claim", () => {
    const paper = sentencesOf([
      ["We surveyed fifty farms in three regions.", "methods"],
      ["Average temperature rise over the period was 1.2 degrees.", "results"],
      ["Farm sizes varied widely.", "results"],
      ["Funding came from a national grant.", "other"],
      ["Soil samples were dried and weighed.", "methods"],
      ["Crop yields were recorded each season.", "methods"],
      ["Rainfall data came from local stations.", "methods"],
      ["Irrigation was used on some plots.", "methods"],
      ["Participants gave informed consent.", "methods"],
      ["Data were analyzed with regression models.", "methods"],
    ]);
    const retrieve = createRetriever(paper, { limit: 2 });
    const picked = retrieve("Global warming is hitting farmers hard").map((sentence) => sentence.index);
    expect(picked).toContain(1);
  });

  it("does not retrieve the temperature sentence when the claim is unrelated", () => {
    const paper = sentencesOf([
      ["Average temperature rise over the period was 1.2 degrees.", "results"],
      ["Students improved their exam scores after the program.", "results"],
      ["We surveyed fifty farms.", "methods"],
      ["Samples were dried.", "methods"],
      ["Funding came from a grant.", "other"],
      ["Data were analyzed.", "methods"],
      ["Consent was obtained.", "methods"],
      ["Ethics approval was granted.", "methods"],
      ["Software was open source.", "other"],
      ["Code is available.", "other"],
    ]);
    const retrieve = createRetriever(paper, { limit: 1 });
    expect(retrieve("Pupils learned more").map((sentence) => sentence.index)).toEqual([1]);
  });
});
