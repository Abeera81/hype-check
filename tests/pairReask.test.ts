import { describe, expect, it } from "vitest";
import { pairEvidence } from "@/lib/pipeline/pairEvidence";
import type { PaperSentence } from "@/lib/pipeline/resolvePaper";
import { deps, scriptedClient } from "./helpers/geminiMock";

const texts: Array<[string, PaperSentence["section"]]> = [
  ["Coffee drinkers had lower all-cause mortality than non-drinkers.", "abstract"],
  ["Coffee intake was assessed with a questionnaire.", "methods"],
  ["Tea drinkers had fewer deaths from heart disease.", "results"],
  ["Coffee may reduce mortality through antioxidants.", "discussion"],
];

const sentences: PaperSentence[] = texts.map(([text, section], index) => ({
  index,
  section,
  text,
  start: 0,
  end: text.length,
}));

const paper = {
  sections: {
    abstract: texts[0][0],
    methods: texts[1][0],
    results: texts[2][0],
    discussion: texts[3][0],
  },
  sentences,
};

const claims = [
  { id: "c1", text: "Coffee slashes your risk of dying early" },
  { id: "c2", text: "Tea protects your heart" },
  { id: "c3", text: "Coffee may help with mortality" },
];

describe("pairEvidence re-ask for invalid indices", () => {
  it("re-asks once for only the claims with an invalid index and uses the new answer", async () => {
    const { client, requests, generate } = scriptedClient([
      {
        pairs: [
          { claim: 0, best: 99999 },
          { claim: 1, best: 2 },
          { claim: 2, best: 3 },
        ],
      },
      { pairs: [{ claim: 0, best: 0 }] },
    ]);
    const result = await pairEvidence(claims, paper, deps(client));

    expect(generate).toHaveBeenCalledTimes(2);
    expect(result.reasked).toBe(1);
    expect(result.droppedIndices).toBe(1);
    expect(result.pairs.map((pair) => pair.paperSentence?.index ?? null)).toEqual([0, 2, 3]);

    const second = requests[1].user;
    expect(second).toContain("[0] Coffee slashes your risk of dying early");
    expect(second).not.toContain("Tea protects your heart");
    expect(second).not.toContain("Coffee may help with mortality");
    expect(second.match(/## Candidates for claim/g)).toHaveLength(1);
    expect(second).toContain("## Candidates for claim 0");
  });

  it("gives the re-asked claim the same candidates as the first call", async () => {
    const { client, requests } = scriptedClient([
      { pairs: [{ claim: 0, best: 424242 }] },
      { pairs: [{ claim: 0, best: null }] },
    ]);
    await pairEvidence([claims[0]], paper, deps(client));
    const candidateLines = (user: string) =>
      user
        .split("\n")
        .filter((line) => /^\[\d+\] /.test(line) && !line.startsWith("[0] Coffee slashes"))
        .sort();
    expect(candidateLines(requests[1].user)).toEqual(candidateLines(requests[0].user));
  });

  it("falls back to null when the re-asked index is invalid again, with no third call", async () => {
    const { client, generate } = scriptedClient([
      { pairs: [{ claim: 0, best: 99999 }] },
      { pairs: [{ claim: 0, best: 88888 }] },
      { pairs: [{ claim: 0, best: 0 }] },
    ]);
    const result = await pairEvidence([claims[0]], paper, deps(client));
    expect(generate).toHaveBeenCalledTimes(2);
    expect(result.pairs[0].paperSentence).toBeNull();
    expect(result.pairs[0].quote).toBeNull();
    expect(result.droppedIndices).toBe(2);
    expect(result.reasked).toBe(1);
  });

  it("treats a real sentence that is not a candidate for that claim as invalid", async () => {
    const lonely = {
      sections: { results: "Tea drinkers had fewer deaths from heart disease.", other: "Unrelated acknowledgements." },
      sentences: [
        { index: 0, section: "results" as const, text: "Tea drinkers had fewer deaths from heart disease.", start: 0, end: 10 },
        { index: 1, section: "other" as const, text: "Unrelated acknowledgements.", start: 0, end: 10 },
      ],
    };
    const { client, generate } = scriptedClient([
      { pairs: [{ claim: 0, best: 1 }] },
      { pairs: [{ claim: 0, best: 0 }] },
    ]);
    const result = await pairEvidence([{ id: "c1", text: "Tea protects your heart" }], lonely, deps(client));
    expect(generate).toHaveBeenCalledTimes(2);
    expect(result.pairs[0].paperSentence?.index).toBe(0);
  });

  it("does not re-ask when every index is valid or null", async () => {
    const { client, generate } = scriptedClient([
      {
        pairs: [
          { claim: 0, best: 0 },
          { claim: 1, best: null },
          { claim: 2, best: 3 },
        ],
      },
    ]);
    const result = await pairEvidence(claims, paper, deps(client));
    expect(generate).toHaveBeenCalledTimes(1);
    expect(result.reasked).toBe(0);
    expect(result.droppedIndices).toBe(0);
  });

  it("does not re-ask for claims the model simply left out", async () => {
    const { client, generate } = scriptedClient([{ pairs: [{ claim: 0, best: 0 }] }]);
    const result = await pairEvidence(claims, paper, deps(client));
    expect(generate).toHaveBeenCalledTimes(1);
    expect(result.reasked).toBe(0);
    expect(result.pairs[1].paperSentence).toBeNull();
  });

  it("re-asks several invalid claims together in one call", async () => {
    const { client, generate, requests } = scriptedClient([
      {
        pairs: [
          { claim: 0, best: 77777 },
          { claim: 1, best: 77777 },
          { claim: 2, best: 3 },
        ],
      },
      {
        pairs: [
          { claim: 0, best: 0 },
          { claim: 1, best: 2 },
        ],
      },
    ]);
    const result = await pairEvidence(claims, paper, deps(client));
    expect(generate).toHaveBeenCalledTimes(2);
    expect(result.reasked).toBe(2);
    expect(result.pairs.map((pair) => pair.paperSentence?.index ?? null)).toEqual([0, 2, 3]);
    expect(requests[1].user.match(/## Candidates for claim/g)).toHaveLength(2);
  });

  it("keeps a valid first answer when the second reply also repeats it", async () => {
    const { client } = scriptedClient([
      {
        pairs: [
          { claim: 0, best: 99999 },
          { claim: 1, best: 2 },
        ],
      },
      {
        pairs: [
          { claim: 1, best: 0 },
          { claim: 0, best: 0 },
        ],
      },
    ]);
    const result = await pairEvidence(claims.slice(0, 2), paper, deps(client));
    expect(result.pairs[1].paperSentence?.index).toBe(2);
    expect(result.pairs[0].paperSentence?.index).toBe(0);
  });

  it("makes no call at all when no claim has candidates", async () => {
    const { client, generate } = scriptedClient([{ pairs: [] }]);
    const empty = {
      sections: { other: "Thanks." },
      sentences: [{ index: 0, section: "other" as const, text: "Thanks.", start: 0, end: 6 }],
    };
    const result = await pairEvidence([{ id: "x", text: "Astronauts grow taller" }], empty, deps(client));
    expect(generate).not.toHaveBeenCalled();
    expect(result.reasked).toBe(0);
  });
});
