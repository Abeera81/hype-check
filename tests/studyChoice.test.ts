import { describe, expect, it } from "vitest";
import type { PaperCandidate } from "@/lib/analysisSchemas";
import { candidateKey, lookupCandidateTitles, MAX_TITLE_CANDIDATES } from "@/lib/pipeline/candidateTitles";
import type { SafeFetchResult } from "@/lib/safeFetch";
import { alternativeCandidates, candidateLabel, candidateRequestId, parseStudyInput } from "@/lib/ui/studyChoice";

const STEFFEN = "10.1073/pnas.1810141115";
const RAIN = "10.1073/pnas.1807377115";

function ok(body: unknown): SafeFetchResult {
  return { url: "https://x", status: 200, contentType: "application/json", body: JSON.stringify(body) };
}

describe("lookupCandidateTitles", () => {
  it("looks up the Guardian article's two DOIs without any AI call", async () => {
    const urls: string[] = [];
    const fetchPage = async (url: string) => {
      urls.push(url);
      if (url.includes(encodeURIComponent(`DOI:"${STEFFEN}"`).replace(/%20/g, "+")) || url.includes(STEFFEN)) {
        return ok({ resultList: { result: [{ title: "Trajectories of the Earth System in the Anthropocene." }] } });
      }
      return ok({ resultList: { result: [{ title: "Increased rainfall weakens the forest soil methane sink." }] } });
    };
    const titles = await lookupCandidateTitles(
      [
        { kind: "doi", value: STEFFEN },
        { kind: "doi", value: RAIN },
      ],
      { fetchPage: fetchPage as never },
    );
    expect(titles.get(candidateKey({ kind: "doi", value: STEFFEN }))).toBe("Trajectories of the Earth System in the Anthropocene");
    expect(titles.get(candidateKey({ kind: "doi", value: RAIN }))).toContain("methane");
    expect(urls.every((url) => url.startsWith("https://www.ebi.ac.uk/europepmc/"))).toBe(true);
  });

  it("falls back to OpenAlex for a DOI Europe PMC does not know and tolerates failures", async () => {
    const fetchPage = async (url: string) => {
      if (url.includes("europepmc")) return ok({ resultList: { result: [] } });
      if (url.includes("openalex")) return ok({ title: "From OpenAlex", id: "W1" });
      throw new Error("unexpected");
    };
    const titles = await lookupCandidateTitles([{ kind: "doi", value: RAIN }], { fetchPage: fetchPage as never });
    expect(titles.get(candidateKey({ kind: "doi", value: RAIN }))).toBe("From OpenAlex");

    const failing = await lookupCandidateTitles([{ kind: "pmid", value: "1" }], {
      fetchPage: (async () => {
        throw new Error("down");
      }) as never,
    });
    expect(failing.size).toBe(0);
  });

  it("looks up at most five candidates", async () => {
    let calls = 0;
    const fetchPage = async () => {
      calls += 1;
      return ok({ resultList: { result: [{ title: "T" }] } });
    };
    const many = Array.from({ length: 9 }, (_, index) => ({ kind: "pmid" as const, value: String(index + 1) }));
    await lookupCandidateTitles(many, { fetchPage: fetchPage as never });
    expect(calls).toBe(MAX_TITLE_CANDIDATES);
  });
});

describe("study choice helpers", () => {
  const candidates: PaperCandidate[] = [
    { kind: "doi", value: STEFFEN, source: "link", title: "Trajectories of the Earth System in the Anthropocene" },
    { kind: "doi", value: RAIN, source: "link", title: "Increased rainfall weakens the forest soil methane sink" },
    { kind: "pmid", value: "30082409", source: "text", title: null },
  ];

  it("excludes the chosen study and caps the list at five", () => {
    expect(alternativeCandidates(candidates, candidates[0]).map((candidate) => candidate.value)).toEqual([RAIN, "30082409"]);
    const many: PaperCandidate[] = Array.from({ length: 8 }, (_, index) => ({ kind: "pmid", value: String(index + 1), source: "text", title: null }));
    expect(alternativeCandidates(many, null)).toHaveLength(5);
  });

  it("labels candidates with the title and the identifier, or the identifier alone", () => {
    expect(candidateLabel(candidates[1])).toBe(`Increased rainfall weakens the forest soil methane sink (DOI: ${RAIN})`);
    expect(candidateLabel(candidates[2])).toBe("PMID: 30082409");
  });

  it("builds the identifier sent with the re-run", () => {
    expect(candidateRequestId(candidates[1])).toBe(RAIN);
    expect(candidateRequestId(candidates[2])).toBe("PMID:30082409");
  });

  it("accepts a DOI or a link and rejects anything else", () => {
    expect(parseStudyInput(` ${RAIN} `)).toEqual({ paperId: RAIN });
    expect(parseStudyInput("https://doi.org/10.1073/pnas.1807377115")).toEqual({ paperId: "https://doi.org/10.1073/pnas.1807377115" });
    expect(parseStudyInput("PMC6123456")).toEqual({ paperId: "PMC6123456" });
    expect(parseStudyInput("This is a pasted abstract with many words in it.")).toEqual({ error: "Enter a DOI or a link to the study." });
    expect(parseStudyInput("")).toEqual({ error: "Enter a DOI or a link to the study." });
  });
});
