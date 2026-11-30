import { describe, expect, it } from "vitest";
import { parseEsearchIds, parsePubmedArticle } from "@/lib/pubmed";
import { ncbiEfetch, ncbiEsearch } from "./helpers/paperMocks";

describe("parseEsearchIds", () => {
  it("reads PMIDs from a real esearch response", () => {
    expect(parseEsearchIds(ncbiEsearch)).toEqual(["34624929"]);
  });

  it("returns an empty list when nothing matched", () => {
    expect(
      parseEsearchIds("<eSearchResult><Count>0</Count><IdList></IdList></eSearchResult>"),
    ).toEqual([]);
    expect(parseEsearchIds("<nothing/>")).toEqual([]);
  });
});

describe("parsePubmedArticle", () => {
  const record = parsePubmedArticle(ncbiEfetch);

  it("reads the title, ids and structured abstract from a real efetch response", () => {
    expect(record).not.toBeNull();
    expect(record?.title).toBe(
      "Association of coffee, green tea, and caffeine with the risk of dementia in older Japanese people.",
    );
    expect(record?.doi).toBe("10.1111/jgs.17407");
    expect(record?.pmid).toBe("34624929");
    expect(record?.pmcid).toBeNull();
  });

  it("puts labels on their own lines and decodes character references", () => {
    const lines = record?.abstract.split("\n") ?? [];
    expect(lines.slice(0, 2)).toEqual([
      "Objectives",
      "Coffee, green tea, and caffeine are potential preventive factors for dementia, but the underlying evidence is insufficient. This study aimed to examine associations between the consumption of coffee, green tea, and caffeine and dementia risk in middle-aged and older people.",
    ]);
    expect(lines.filter((line) => /^[A-Z][a-z]+$/.test(line))).toEqual([
      "Objectives",
      "Methods",
      "Results",
      "Conclusions",
    ]);
    expect(record?.abstract).toContain("(n = 13,757) aged 40-74 years");
    expect(record?.abstract).toContain("(≥326 ml/day)");
    expect(record?.abstract).not.toMatch(/&#x?[0-9a-f]+;/i);
  });

  it("handles unlabeled abstracts and inline markup", () => {
    const parsed = parsePubmedArticle(
      `<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>1</PMID><Article><ArticleTitle>A <i>small</i> study</ArticleTitle><Abstract><AbstractText>Plain <b>text</b> here.</AbstractText></Abstract></Article></MedlineCitation><PubmedData><ArticleIdList><ArticleId IdType="pmc">PMC123</ArticleId></ArticleIdList></PubmedData></PubmedArticle></PubmedArticleSet>`,
    );
    expect(parsed).toEqual({
      title: "A small study",
      abstract: "Plain text here.",
      doi: null,
      pmid: "1",
      pmcid: "PMC123",
    });
  });

  it("returns null when there is no article and an empty abstract when none exists", () => {
    expect(parsePubmedArticle("<PubmedArticleSet></PubmedArticleSet>")).toBeNull();
    const noAbstract = parsePubmedArticle(
      "<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>2</PMID><Article><ArticleTitle>T</ArticleTitle></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>",
    );
    expect(noAbstract?.abstract).toBe("");
  });
});
