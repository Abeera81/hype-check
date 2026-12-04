import { describe, expect, it } from "vitest";
import {
  buildBm25Index,
  buildBm25Query,
  expandedGroupTokens,
  highlightWords,
  isUncertainFraming,
  matchesHypeLexicon,
  scoreBm25,
  stem,
  SYNONYM_GROUPS,
  wordTokens,
} from "@/lib/text";
import { retrieveCandidates } from "@/lib/pipeline/pairEvidence";
import type { PaperSentence } from "@/lib/pipeline/resolvePaper";

function sentencesOf(entries: Array<[string, PaperSentence["section"]]>): PaperSentence[] {
  return entries.map(([text, section], index) => ({ index, section, text, start: 0, end: text.length }));
}

describe("tokenizing and stemming", () => {
  it("lowercases, drops possessives and keeps numbers", () => {
    expect(wordTokens("Alzheimer's risk was 3.5% in 2019")).toEqual(["alzheimer", "risk", "was", "3", "5", "in", "2019"]);
  });

  it("stems plurals and common endings lightly", () => {
    expect(stem("studies")).toBe("study");
    expect(stem("drinking")).toBe("drink");
    expect(stem("followed")).toBe("follow");
    expect(stem("tumors")).toBe("tumor");
    expect(stem("diabetes")).toBe("diabete");
    expect(stem("dying")).toBe("dying");
    expect(stem("status")).toBe("status");
  });
});

describe("health synonym map", () => {
  it("has between 20 and 35 groups", () => {
    expect(SYNONYM_GROUPS.length).toBeGreaterThanOrEqual(20);
    expect(SYNONYM_GROUPS.length).toBeLessThanOrEqual(35);
  });

  it("expands a single-word trigger to its whole group", () => {
    const expanded = expandedGroupTokens(wordTokens("Coffee lowers the risk of dying"));
    expect(expanded).toEqual(expect.arrayContaining(["mortality", "death", "died", "likelihood", "odds", "reduced"]));
  });

  it("expands multi-word phrases only when the whole phrase appears", () => {
    expect(expandedGroupTokens(wordTokens("older adults walked daily"))).toEqual(
      expect.arrayContaining(["elderly", "seniors"]),
    );
    expect(expandedGroupTokens(wordTokens("older bicycles were sold"))).not.toContain("elderly");
    expect(expandedGroupTokens(wordTokens("Alzheimer's disease"))).toEqual(
      expect.arrayContaining(["dementia", "cognitive", "decline"]),
    );
  });

  it("expands from inflected forms listed in the group", () => {
    expect(expandedGroupTokens(wordTokens("people who ate nuts"))).toEqual(
      expect.arrayContaining(["consumption", "intake", "drinking"]),
    );
  });

  it("gives expansion terms half the weight of the original terms", () => {
    const query = buildBm25Query("dying early");
    expect(query.get(stem("dying"))).toBe(1);
    expect(query.get(stem("mortality"))).toBe(0.5);
    expect(query.get(stem("premature"))).toBe(0.5);
  });

  it("does not expand when switched off", () => {
    const query = buildBm25Query("dying early", { expand: false });
    expect([...query.keys()].sort()).toEqual(["dying", "early"]);
  });

  it("never overrides a term that is already in the query", () => {
    const query = buildBm25Query("mortality and death");
    expect(query.get("mortality")).toBe(1);
    expect(query.get("death")).toBe(1);
  });
});

describe("BM25 scoring", () => {
  const texts = [
    "Coffee consumption was associated with lower coffee related mortality.",
    "Participants completed a food frequency questionnaire at baseline.",
    "The median follow-up was 12 years.",
  ];
  const index = buildBm25Index(texts);

  it("scores sentences that share rare terms higher", () => {
    const scores = scoreBm25(index, buildBm25Query("coffee mortality", { expand: false }));
    expect(scores[0]).toBeGreaterThan(0);
    expect(scores[1]).toBe(0);
    expect(scores[2]).toBe(0);
  });

  it("weights rarer terms more than common ones", () => {
    const local = buildBm25Index(["tea tea tea tea", "tea coffee", "tea cocoa", "tea water"]);
    const rare = scoreBm25(local, buildBm25Query("coffee", { expand: false }))[1];
    const common = scoreBm25(local, buildBm25Query("tea", { expand: false }))[1];
    expect(rare).toBeGreaterThan(common);
  });

  it("gives a higher score to repeated matches, with saturation", () => {
    const local = buildBm25Index(["coffee", "coffee coffee coffee coffee", "water"]);
    const scores = scoreBm25(local, buildBm25Query("coffee", { expand: false }));
    expect(scores[1]).toBeGreaterThan(scores[0]);
    expect(scores[1]).toBeLessThan(scores[0] * 4);
  });

  it("handles an empty index and an empty query", () => {
    expect(scoreBm25(buildBm25Index([]), buildBm25Query("coffee"))).toEqual([]);
    expect(scoreBm25(index, new Map())).toEqual([0, 0, 0]);
  });
});

describe("candidate retrieval for pairing", () => {
  const paper = sentencesOf([
    ["All-cause mortality was lower among participants who consumed moderate amounts of coffee.", "results"],
    ["Participants completed a food frequency questionnaire at baseline.", "methods"],
    ["The authors thank the staff for their help.", "other"],
    ["Median follow-up was 12 years.", "methods"],
  ]);

  it("retrieves a mortality sentence for a claim about dying early", () => {
    const claim = "Coffee could help you avoid dying early.";
    const expanded = retrieveCandidates(claim, paper);
    expect(expanded[0].text).toContain("mortality");

    const plainClaim = "Dying early became less likely.";
    const withExpansion = retrieveCandidates(plainClaim, paper, { expand: true });
    const withoutExpansion = retrieveCandidates(plainClaim, paper, { expand: false });
    expect(withExpansion.map((sentence) => sentence.index)).toContain(0);
    expect(withoutExpansion.map((sentence) => sentence.index)).not.toContain(0);
  });

  it("retrieves a heart sentence for cardiovascular wording and tumour for cancer wording", () => {
    const local = sentencesOf([
      ["Cardiac events were fewer in the treated group.", "results"],
      ["Tumour growth slowed in treated mice.", "results"],
      ["Samples were stored at minus eighty degrees.", "methods"],
    ]);
    expect(retrieveCandidates("The drug protects your heart.", local)[0].index).toBe(0);
    expect(retrieveCandidates("The drug fights cancer.", local)[0].index).toBe(1);
  });

  it("prefers results over methods and discussion over methods for the same match", () => {
    const local = sentencesOf([
      ["Coffee intake was measured with a questionnaire.", "methods"],
      ["Coffee intake was measured with a questionnaire.", "discussion"],
      ["Coffee intake was measured with a questionnaire.", "abstract"],
    ]);
    expect(retrieveCandidates("coffee intake questionnaire", local).map((s) => s.section)).toEqual([
      "abstract",
      "discussion",
      "methods",
    ]);
  });

  it("returns at most eight candidates and only positive matches", () => {
    const local = sentencesOf(
      Array.from({ length: 12 }, (_, i): [string, PaperSentence["section"]] => [`Coffee finding ${i}.`, "results"]),
    );
    expect(retrieveCandidates("coffee finding", local)).toHaveLength(8);
    expect(retrieveCandidates("unrelated astronomy", local)).toEqual([]);
  });

  it("breaks ties by paper order", () => {
    const local = sentencesOf([
      ["Coffee lowers risk.", "results"],
      ["Coffee lowers risk.", "results"],
    ]);
    expect(retrieveCandidates("coffee lowers risk", local).map((s) => s.index)).toEqual([0, 1]);
  });
});

describe("highlight words", () => {
  it("finds causal verbs, hedges, correlational terms and absolutes in order", () => {
    expect(highlightWords("Coffee protects your heart and may cut the risk of dying.")).toEqual([
      "protects",
      "may",
      "cut",
    ]);
    expect(highlightWords("Higher intake was associated with lower risk.")).toEqual([
      "associated with",
      "lower",
    ]);
    expect(highlightWords("The results suggest that zinc could shorten colds.")).toEqual(["suggest", "could"]);
    expect(highlightWords("This study proves it works.")).toEqual(["proves"]);
  });

  it("finds multi-word phrases as one unit", () => {
    expect(highlightWords("Use of the pathway is saving lives.")).toEqual(["saving lives"]);
    expect(highlightWords("Smoking leads to cancer.")).toEqual(["leads to"]);
    expect(highlightWords("It wards off colds.")).toEqual(["wards off"]);
  });

  it("returns verbatim substrings with original casing, without duplicates", () => {
    const sentence = "May the Protects PROTECTS be with may";
    const words = highlightWords(sentence);
    for (const word of words) expect(sentence).toContain(word);
    expect(words).toEqual(["May", "Protects"]);
  });

  it("returns nothing for neutral sentences", () => {
    expect(highlightWords("Participants completed a questionnaire.")).toEqual([]);
    expect(highlightWords("")).toEqual([]);
  });

  it("highlights the benchmark-style example sentences", () => {
    expect(highlightWords("Using the new walk-in clinic scheme could be efficacious.")).toEqual(["could", "efficacious"]);
  });
});

describe("hype lexicon framing guard", () => {
  it("skips the live false positive about a debate", () => {
    const sentence = "Scientists have argued for decades about whether either one is good for the body.";
    expect(isUncertainFraming(sentence)).toBe(true);
    expect(matchesHypeLexicon(sentence)).toBe(false);
  });

  it.each([
    "Is coffee good for your heart?",
    "Experts debate whether tea protects the heart.",
    "It remains unclear if coffee is good for you.",
    "Whether green tea prevents cancer is uncertain.",
    "Researchers have argued that tea cures colds.",
    "The effect may or may not boost memory.",
    "The benefit is disputed: tea protects some people.",
    "Nobody can say if broccoli prevents cancer.",
    "She wondered if the plan would slash costs.",
    "We asked if coffee cuts the risk of stroke.",
  ])("skips %s", (sentence) => {
    expect(matchesHypeLexicon(sentence)).toBe(false);
  });

  it.each([
    "If you want to live longer, switch your breakfast to a cup of coffee and a pot of tea today.",
    "If you drink tea every day, it protects your heart.",
    "The findings mean that coffee and tea are good for everyone's heart, the news site reported.",
    "Tea protects you from an early death.",
  ])("still matches %s", (sentence) => {
    expect(matchesHypeLexicon(sentence)).toBe(true);
  });
});
