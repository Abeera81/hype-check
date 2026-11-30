import { describe, expect, it } from "vitest";
import type { ArticleLink } from "@/lib/pipeline/ingestArticle";
import {
  extractIdentifiers,
  normalizeDoi,
  parseExplicitId,
} from "@/lib/pipeline/paperIdentifiers";

const link = (href: string, text = "", context = ""): ArticleLink => ({ href, text, context });

describe("normalizeDoi", () => {
  it("lowercases and strips resolver prefixes and trailing punctuation", () => {
    expect(normalizeDoi("https://doi.org/10.1186/S12916-022-02636-2.")).toBe(
      "10.1186/s12916-022-02636-2",
    );
    expect(normalizeDoi("doi: 10.1000/ABC123,")).toBe("10.1000/abc123");
  });

  it("keeps balanced parentheses and drops unbalanced ones", () => {
    expect(normalizeDoi("10.1016/S0140-6736(20)30183-5")).toBe("10.1016/s0140-6736(20)30183-5");
    expect(normalizeDoi("(10.1016/j.cell.2020.01.001)")).toBe("10.1016/j.cell.2020.01.001");
  });

  it("returns null when there is no DOI", () => {
    expect(normalizeDoi("hello")).toBeNull();
  });
});

describe("parseExplicitId", () => {
  it("recognizes DOIs, PMCIDs and PMIDs in several forms", () => {
    expect(parseExplicitId("10.1186/s12916-022-02636-2")).toEqual({
      kind: "doi",
      value: "10.1186/s12916-022-02636-2",
    });
    expect(parseExplicitId("https://doi.org/10.1186/s12916-022-02636-2")?.kind).toBe("doi");
    expect(parseExplicitId("PMC9673438")).toEqual({ kind: "pmcid", value: "PMC9673438" });
    expect(parseExplicitId("pmc9673438")).toEqual({ kind: "pmcid", value: "PMC9673438" });
    expect(parseExplicitId("36397104")).toEqual({ kind: "pmid", value: "36397104" });
    expect(parseExplicitId("PMID: 36397104")).toEqual({ kind: "pmid", value: "36397104" });
    expect(parseExplicitId("https://pubmed.ncbi.nlm.nih.gov/36397104/")).toEqual({
      kind: "pmid",
      value: "36397104",
    });
    expect(parseExplicitId("https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9673438/")).toEqual({
      kind: "pmcid",
      value: "PMC9673438",
    });
  });

  it("returns null for junk", () => {
    expect(parseExplicitId("")).toBeNull();
    expect(parseExplicitId("coffee study")).toBeNull();
  });
});

describe("extractIdentifiers", () => {
  it("finds DOIs, PubMed and PMC links in hrefs", () => {
    const candidates = extractIdentifiers({
      articleLinks: [
        link("https://doi.org/10.1186/s12916-022-02636-2"),
        link("https://pubmed.ncbi.nlm.nih.gov/36397104/"),
        link("https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9673438/"),
        link("https://doi.org/10.1186%2Fs12937-023-00906-0"),
      ],
      articleText: "",
    });
    const pairs = candidates.map((c) => `${c.kind}:${c.value}`);
    expect(pairs).toContain("doi:10.1186/s12916-022-02636-2");
    expect(pairs).toContain("pmid:36397104");
    expect(pairs).toContain("pmcid:PMC9673438");
    expect(pairs).toContain("doi:10.1186/s12937-023-00906-0");
  });

  it("finds bare DOIs and PMIDs in article text", () => {
    const candidates = extractIdentifiers({
      articleLinks: [],
      articleText:
        "The study (doi: 10.1186/s12916-022-02636-2) was large. Another source is PMID: 36397104.",
    });
    expect(candidates.map((c) => `${c.kind}:${c.value}`)).toEqual([
      "doi:10.1186/s12916-022-02636-2",
      "pmid:36397104",
    ]);
    expect(candidates.every((c) => c.source === "text")).toBe(true);
  });

  it("ranks an explicit user id first, ahead of everything else", () => {
    const candidates = extractIdentifiers({
      paperId: "10.1111/jgs.17407",
      articleLinks: [link("https://doi.org/10.1186/s12916-022-02636-2", "the study", "The study was published.")],
      articleText: "",
    });
    expect(candidates[0]).toMatchObject({ value: "10.1111/jgs.17407", source: "user", tier: 0 });
    expect(candidates[1].tier).toBe(1);
  });

  it("ranks an article that links three different DOIs by evidence quality", () => {
    const candidates = extractIdentifiers({
      articleLinks: [
        link("https://example.org/related?doi=10.9999/unrelated.one", "related reading", "Related reading from last year."),
        link("https://doi.org/10.1111/second.paper", "this paper", "Another group released this paper in March."),
        link("https://www.nature.com/10.1038/third.article", "Nature", "See Nature for background."),
        link("https://doi.org/10.1186/key.study", "the study", "Researchers published the study on Tuesday."),
      ],
      articleText: "",
    });
    const values = candidates.map((c) => c.value);
    expect(values).toEqual([
      "10.1111/second.paper",
      "10.1186/key.study",
      "10.1038/third.article",
      "10.9999/unrelated.one",
    ]);
    expect(candidates.map((c) => c.tier)).toEqual([1, 1, 2, 3]);
  });

  it("puts journal-domain links ahead of other links when no context words match", () => {
    const candidates = extractIdentifiers({
      articleLinks: [
        link("https://blog.example.com/post/10.5555/blog.thing", "a blog", "Somebody blogged."),
        link("https://doi.org/10.7777/journal.thing", "a link", "Some link."),
      ],
      articleText: "",
    });
    expect(candidates.map((c) => c.value)).toEqual(["10.7777/journal.thing", "10.5555/blog.thing"]);
  });

  it("keeps the better rank when the same id appears twice", () => {
    const candidates = extractIdentifiers({
      articleLinks: [link("https://doi.org/10.1186/dup", "link", "Plain link.")],
      articleText: "Researchers published the study at 10.1186/dup today.",
    });
    expect(candidates).toHaveLength(1);
    expect(candidates[0].tier).toBe(1);
  });

  it("keeps first-appearance order inside a tier", () => {
    const candidates = extractIdentifiers({
      articleLinks: [
        link("https://doi.org/10.1000/a", "x", "y"),
        link("https://doi.org/10.1000/b", "x", "y"),
        link("https://doi.org/10.1000/c", "x", "y"),
      ],
      articleText: "",
    });
    expect(candidates.map((c) => c.value)).toEqual(["10.1000/a", "10.1000/b", "10.1000/c"]);
  });

  it("returns nothing when there are no identifiers", () => {
    expect(
      extractIdentifiers({ articleLinks: [link("https://example.com/a")], articleText: "No ids here." }),
    ).toEqual([]);
  });
});
