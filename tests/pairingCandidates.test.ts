import { describe, expect, it } from "vitest";
import {
  ABSTRACT_ANCHORS,
  BACKGROUND_PENALTY,
  CANDIDATES_PER_CLAIM,
  CONCLUSION_ANCHORS,
  pairEvidence,
  retrieveCandidates,
} from "@/lib/pipeline/pairEvidence";
import type { PaperSentence } from "@/lib/pipeline/resolvePaper";
import { buildPairSystem, buildPairUser } from "@/lib/prompts/pairEvidence";
import { extractNumbers, isBackgroundSentence, sharesNumber } from "@/lib/text";
import { deps, scriptedClient } from "./helpers/geminiMock";

type Entry = [string, PaperSentence["section"]];

function paperOf(entries: Entry[]): PaperSentence[] {
  return entries.map(([text, section], index) => ({ index, section, text, start: 0, end: text.length }));
}

function filler(count: number, section: PaperSentence["section"], text = "Coffee mortality follow-up result"): Entry[] {
  return Array.from({ length: count }, (_, i): Entry => [`${text} ${i}.`, section]);
}

const indexes = (sentences: PaperSentence[]) => sentences.map((sentence) => sentence.index);

describe("number normalization", () => {
  it("treats percent forms, thousands separators and plain digits as the same number", () => {
    expect(extractNumbers("a 22 percent lower risk")).toEqual(new Set(["22"]));
    expect(extractNumbers("a 22% lower risk")).toEqual(new Set(["22"]));
    expect(extractNumbers("498,158 participants")).toEqual(new Set(["498158"]));
    expect(extractNumbers("498158 participants")).toEqual(new Set(["498158"]));
    expect(extractNumbers("498 158 participants")).toEqual(new Set(["498158"]));
    expect(extractNumbers("498.158 participants")).toEqual(new Set(["498158"]));
  });

  it("keeps decimals and years, and ignores single digits and word numbers", () => {
    expect(extractNumbers("HR 0.78 (95% CI 0.73-0.85) between 2006 and 2010")).toEqual(
      new Set(["0.78", "0.73", "0.85", "95", "2006", "2010"]),
    );
    expect(extractNumbers("one to two cups of 2-4 teas on 3 days")).toEqual(new Set());
    expect(extractNumbers("no numbers here")).toEqual(new Set());
  });

  it("detects a shared number across different formats", () => {
    expect(sharesNumber("had a 22 percent lower risk", "had a 22% lower risk of mortality")).toBe(true);
    expect(sharesNumber("followed 498,158 adults", "A total of 498158 participants")).toBe(true);
    expect(sharesNumber("a 22 percent lower risk", "a 23% lower risk")).toBe(false);
    expect(sharesNumber("two cups of tea", "3 cups of tea")).toBe(false);
  });
});

describe("background sentences", () => {
  it.each([
    "Previous studies suggested that moderate coffee and tea consumption are associated with lower risk.",
    "Earlier research found a link between tea and heart health.",
    "Coffee has been shown to lower blood pressure.",
    "Tea intake has been reported to protect the heart.",
    "It is well known that smoking harms the lungs.",
    "However, the association remains unclear.",
    "This study aimed to evaluate coffee and mortality.",
    "We aimed to test whether tea helps.",
    "Prior trials were small.",
  ])("flags %s", (sentence) => {
    expect(isBackgroundSentence(sentence)).toBe(true);
  });

  it.each([
    "Coffee drinkers had lower all-cause mortality than non-drinkers.",
    "In this prospective study, tea intake was inversely associated with mortality.",
    "Our results are consistent with the finding of an earlier cohort.",
    "The previous year was excluded from follow-up.",
  ])("does not flag %s", (sentence) => {
    expect(isBackgroundSentence(sentence)).toBe(false);
  });
});

describe("background demotion in retrieval", () => {
  const paper = paperOf([
    ["Previous studies suggested that coffee consumption lowers mortality.", "results"],
    ["Coffee consumption lowers mortality in this cohort.", "results"],
  ]);

  it("ranks the study's own result above a background sentence with the same words", () => {
    const result = retrieveCandidates("coffee consumption lowers mortality", paper);
    expect(indexes(result)).toEqual([1, 0]);
  });

  it("uses a penalty well below one", () => {
    expect(BACKGROUND_PENALTY).toBeLessThan(0.5);
    expect(indexes(retrieveCandidates("coffee consumption lowers mortality", paper, { limit: 1 }))).toEqual([1]);
  });

  it("does not use a background sentence as an anchor", () => {
    const local = paperOf([
      ["Coffee drinkers had lower mortality.", "abstract"],
      ["Previous studies suggested that coffee consumption is linked to longer life.", "abstract"],
    ]);
    expect(indexes(retrieveCandidates("astronomy", local))).toEqual([0]);
  });
});

describe("number-overlap candidates", () => {
  it("includes a results sentence that shares a number written in a different format", () => {
    const local = paperOf([
      ...filler(12, "results", "Researchers followed adults over time"),
      ["A total of 498158 participants were analysed.", "results"],
    ]);
    const claim = "Researchers followed 498,158 adults over time";
    const result = retrieveCandidates(claim, local);
    expect(result).toHaveLength(CANDIDATES_PER_CLAIM);
    expect(indexes(result)).toContain(12);
    expect(indexes(retrieveCandidates(claim, local, { limit: 20 }))).toContain(12);
  });

  it("matches 22 percent in the claim to 22% in the paper", () => {
    const local = paperOf([
      ...filler(10, "results", "Coffee drinkers had lower mortality"),
      ["Participants who drank both beverages had a 22% lower risk.", "results"],
    ]);
    const result = retrieveCandidates("Coffee drinkers had a 22 percent lower mortality", local);
    expect(indexes(result)).toContain(10);
  });

  it("only auto-includes abstract and results sentences", () => {
    const local = paperOf([
      ...filler(12, "results", "Researchers followed adults over time"),
      ["A total of 498158 participants were analysed.", "discussion"],
    ]);
    const claim = "Researchers followed 498,158 adults over time";
    expect(indexes(retrieveCandidates(claim, local))).not.toContain(12);
  });

  it("includes a matching abstract sentence", () => {
    const local = paperOf([
      ["Aim of the study.", "other"],
      ...filler(12, "results", "Researchers followed adults over time"),
      ["A total of 498158 participants were analysed.", "abstract"],
    ]);
    const claim = "Researchers followed 498,158 adults over time";
    expect(indexes(retrieveCandidates(claim, local))).toContain(13);
  });

  it("skips a number match that is a background sentence", () => {
    const local = paperOf([
      ...filler(12, "results", "Researchers followed adults over time"),
      ["Previous studies of 498158 participants were small.", "results"],
    ]);
    const claim = "Researchers followed 498,158 adults over time";
    expect(indexes(retrieveCandidates(claim, local))).not.toContain(12);
  });
});

describe("anchor candidates", () => {
  const entries: Entry[] = [
    ["Background sentence about the topic.", "abstract"],
    ["Methods sentence in the abstract.", "abstract"],
    ["Results sentence in the abstract.", "abstract"],
    ["Conclusion sentence in the abstract.", "abstract"],
    ...filler(20, "results", "Coffee mortality finding"),
    ["First concluding remark.", "conclusion"],
    ["Second concluding remark.", "conclusion"],
    ["Third concluding remark.", "conclusion"],
    ["Fourth concluding remark.", "conclusion"],
  ];
  const paper = paperOf(entries);

  it("always includes the last two abstract sentences and the first three conclusion sentences", () => {
    expect(ABSTRACT_ANCHORS).toBe(2);
    expect(CONCLUSION_ANCHORS).toBe(3);
    const result = indexes(retrieveCandidates("coffee mortality finding", paper));
    expect(result).toEqual(expect.arrayContaining([2, 3, 24, 25, 26]));
    expect(result).not.toContain(0);
    expect(result).not.toContain(1);
    expect(result).not.toContain(27);
  });

  it("includes them even when nothing in the claim matches", () => {
    const result = indexes(retrieveCandidates("astronomy telescopes", paper));
    expect(result).toEqual([2, 3, 24, 25, 26]);
  });

  it("still fills the rest with the best lexical matches up to eight in total", () => {
    const result = retrieveCandidates("coffee mortality finding", paper);
    expect(result).toHaveLength(CANDIDATES_PER_CLAIM);
    expect(result.filter((sentence) => sentence.section === "results")).toHaveLength(3);
  });

  it("does not repeat a sentence that is both an anchor and a lexical match", () => {
    const local = paperOf([
      ["Coffee lowers mortality.", "abstract"],
      ["Coffee lowers mortality overall.", "abstract"],
    ]);
    const result = indexes(retrieveCandidates("coffee lowers mortality", local));
    expect(result.sort()).toEqual([0, 1]);
  });

  it("works for a paper with only an abstract", () => {
    const local = paperOf([
      ["Aim of the study.", "abstract"],
      ["Coffee drinkers lived longer.", "abstract"],
      ["Tea drinkers lived longer too.", "abstract"],
    ]);
    expect(indexes(retrieveCandidates("coffee", local))).toEqual([1, 2]);
  });

  it("puts the anchors in the prompt in paper order and keeps the model's choice valid", async () => {
    const { client, requests } = scriptedClient([{ pairs: [{ claim: 0, best: 25 }] }]);
    const result = await pairEvidence(
      [{ id: "c1", text: "coffee mortality finding" }],
      {
        sections: {
          abstract: entries.slice(0, 4).map(([text]) => text).join(" "),
          results: entries.slice(4, 24).map(([text]) => text).join(" "),
          conclusion: entries.slice(24).map(([text]) => text).join(" "),
        },
        sentences: paper,
      },
      deps(client),
    );
    const ids = [...requests[0].user.matchAll(/^\[(\d+)\] /gm)].map((match) => Number(match[1])).slice(1);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(result.pairs[0].paperSentence?.index).toBe(25);
    expect(result.pairs[0].candidates.map((candidate) => candidate.index)).toEqual(
      expect.arrayContaining([2, 3, 24, 25, 26]),
    );
  });
});

describe("pairing prompt rules", () => {
  const system = buildPairSystem();

  it("asks for the sentence where this study reports the finding on the same outcome", () => {
    expect(system).toContain("THIS study");
    expect(system).toContain("even if the wording differs");
    expect(system).toContain("dying early");
    expect(system).toContain("all-cause mortality");
  });

  it("forbids sentences about previous studies, background or aims", () => {
    expect(system).toMatch(/Never pick a sentence about previous or earlier studies/);
    expect(system).toMatch(/what the study set out to do/);
  });

  it("allows null only when no candidate reports this study's result", () => {
    expect(system).toContain("Return null only if no candidate reports this study's result on that outcome");
    expect(system).toMatch(/Do not return null just because the wording is different/);
  });

  it("treats the data blocks as untrusted", () => {
    expect(system).toMatch(/untrusted/i);
  });

  it("lists candidates under each claim", () => {
    const user = buildPairUser([
      { claim: 0, text: "Tea protects you", candidates: [{ id: 4, text: "Tea lowered mortality." }] },
    ]);
    expect(user).toContain("## Candidates for claim 0");
    expect(user).toContain("[4] Tea lowered mortality.");
  });
});
