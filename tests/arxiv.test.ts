import { describe, expect, it } from "vitest";
import { arxivDoi, extractIdentifiers, normalizeDoi, parseExplicitId } from "@/lib/pipeline/paperIdentifiers";
import { classifyPaperField } from "@/lib/ui/paperField";

const link = (href: string, text = "", context = "") => ({ href, text, context });

describe("arXiv identifiers", () => {
  it("maps ids to the DataCite arXiv DOI", () => {
    expect(arxivDoi("2401.12345")).toBe("10.48550/arxiv.2401.12345");
  });

  it("extracts abs and pdf links, with and without versions", () => {
    for (const href of [
      "https://arxiv.org/abs/2401.12345",
      "https://arxiv.org/abs/2401.12345v3",
      "https://arxiv.org/pdf/2401.12345",
      "https://arxiv.org/pdf/2401.12345v2.pdf",
      "http://www.arxiv.org/abs/2401.12345?context=cs",
    ]) {
      const found = extractIdentifiers({ articleLinks: [link(href, "the study", "published study")], articleText: "" });
      expect(found.map((entry) => `${entry.kind}:${entry.value}`)).toEqual(["doi:10.48550/arxiv.2401.12345"]);
    }
  });

  it("extracts prefixed ids from article text", () => {
    const found = extractIdentifiers({
      articleLinks: [],
      articleText: "The study, posted on arXiv:2401.12345, was not peer reviewed.",
    });
    expect(found.map((entry) => entry.value)).toEqual(["10.48550/arxiv.2401.12345"]);
    const spaced = extractIdentifiers({
      articleLinks: [],
      articleText: "The preprint appeared on arXiv as 2401.12345v2 last week.",
    });
    expect(spaced.map((entry) => entry.value)).toEqual(["10.48550/arxiv.2401.12345"]);
  });

  it("does not treat bare number pairs in article text as arXiv ids", () => {
    const found = extractIdentifiers({
      articleLinks: [],
      articleText: "Spending rose from 2024.1234 to 2025.5678 dollars per person.",
    });
    expect(found).toEqual([]);
  });

  it("ranks an arXiv link in context ahead of a loose DOI", () => {
    const found = extractIdentifiers({
      articleLinks: [link("https://doi.org/10.1000/other", "ref"), link("https://arxiv.org/abs/2401.12345", "the study", "the study found")],
      articleText: "",
    });
    expect(found[0].value).toBe("10.48550/arxiv.2401.12345");
  });

  it("parses explicit input in several forms", () => {
    for (const raw of ["2401.12345", "arXiv:2401.12345", "arxiv 2401.12345v2", "https://arxiv.org/abs/2401.12345", "10.48550/arXiv.2401.12345", "10.48550/arxiv.2401.12345v2"]) {
      expect(parseExplicitId(raw)).toEqual({ kind: "doi", value: "10.48550/arxiv.2401.12345" });
    }
    expect(parseExplicitId("36397104")).toEqual({ kind: "pmid", value: "36397104" });
    expect(parseExplicitId("hello")).toBeNull();
  });

  it("normalizes versioned arXiv DOIs but leaves other DOIs alone", () => {
    expect(normalizeDoi("10.48550/arXiv.2401.12345v3")).toBe("10.48550/arxiv.2401.12345");
    expect(normalizeDoi("10.1000/abc.v3")).toBe("10.1000/abc.v3");
  });

  it("lets the study field accept bare and prefixed arXiv ids as ids", () => {
    expect(classifyPaperField("2401.12345")).toEqual({ paperId: "2401.12345" });
    expect(classifyPaperField("arXiv:2401.12345v2")).toEqual({ paperId: "arXiv:2401.12345v2" });
  });
});
