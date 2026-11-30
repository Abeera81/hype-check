import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseJats } from "@/lib/jats";
import { splitSentences } from "@/lib/text";

const fixture = (name: string) =>
  readFileSync(path.join(__dirname, "fixtures", "europepmc", name), "utf8");

const wrap = (body: string, abstract = "") =>
  `<?xml version="1.0"?><article><front><article-meta><title-group><article-title>Test <italic>paper</italic> title</article-title></title-group>${abstract}</article-meta></front><body>${body}</body><back><sec><title>Funding</title><p>Funded by nobody.</p></sec></back></article>`;

describe("parseJats on a real Europe PMC full text", () => {
  const parsed = parseJats(fixture("fulltext-PMC9673438.xml"));

  it("reads the title", () => {
    expect(parsed.title).toBe(
      "Consumption of coffee and tea with all-cause and cause-specific mortality: a prospective cohort study",
    );
  });

  it("finds the main sections with text", () => {
    for (const name of ["abstract", "introduction", "methods", "results", "discussion", "conclusion"] as const) {
      expect(parsed.sections[name], name).toBeTruthy();
    }
  });

  it("puts content in the right sections", () => {
    expect(parsed.sections.methods).toContain("UK Biobank");
    expect(parsed.sections.results).toMatch(/hazard ratio|HR/);
    expect(parsed.sections.abstract).toContain("498,158 participants");
    expect(parsed.sections.discussion).toContain("limitations");
  });

  it("excludes back matter, headings and reference markers", () => {
    const all = Object.values(parsed.sections).join("\n");
    expect(all).not.toContain("Competing interests");
    expect(all).not.toContain("Statistical analyses");
    expect(all).not.toMatch(/\[\d+\]/);
  });

  it("yields sentences that split cleanly", () => {
    const sentences = splitSentences(parsed.sections.results ?? "");
    expect(sentences.length).toBeGreaterThan(10);
    expect(sentences.every((s) => s.text.length > 0)).toBe(true);
  });
});

describe("parseJats section classification", () => {
  it("maps standard titles and keeps unknown sections under other", () => {
    const parsed = parseJats(
      wrap(
        `<sec><title>1. Introduction</title><p>Intro text.</p></sec>
         <sec><title>Materials and Methods</title><p>Method text.</p></sec>
         <sec><title>Results</title><p>Result text.</p></sec>
         <sec><title>Discussion</title><p>Discussion text.</p></sec>
         <sec><title>Conclusions</title><p>Conclusion text.</p></sec>
         <sec><title>Ethical Statement</title><p>Odd text.</p></sec>`,
      ),
    );
    expect(parsed.sections).toEqual({
      introduction: "Intro text.",
      methods: "Method text.",
      results: "Result text.",
      discussion: "Discussion text.",
      conclusion: "Conclusion text.",
      other: "Odd text.",
    });
  });

  it("detects a top-level limitations section by title", () => {
    const parsed = parseJats(
      wrap(
        `<sec><title>Discussion</title><p>We discuss.</p></sec>
         <sec><title>Strengths and limitations</title><p>Our sample was small.</p></sec>`,
      ),
    );
    expect(parsed.sections.limitations).toBe("Our sample was small.");
    expect(parsed.sections.discussion).toBe("We discuss.");
  });

  it("detects a limitation heading inside the discussion and keeps surrounding paragraphs", () => {
    const parsed = parseJats(
      wrap(
        `<sec><title>Discussion</title>
           <p>Main interpretation.</p>
           <sec><title>Limitations</title><p>Self-reported intake.</p><p>Residual confounding is possible.</p></sec>
           <p>Closing remark.</p>
         </sec>`,
      ),
    );
    expect(parsed.sections.limitations).toBe("Self-reported intake.\n\nResidual confounding is possible.");
    expect(parsed.sections.discussion).toBe("Main interpretation.\n\nClosing remark.");
  });

  it("lets nested subsections inherit the parent section", () => {
    const parsed = parseJats(
      wrap(
        `<sec><title>Methods</title><sec><title>Statistical analyses</title><p>We used Cox models.</p></sec></sec>`,
      ),
    );
    expect(parsed.sections.methods).toBe("We used Cox models.");
  });

  it("falls back to sec-type when the title is unhelpful", () => {
    const parsed = parseJats(wrap(`<sec sec-type="results"><title>Main findings here</title><p>Numbers.</p></sec>`));
    expect(parsed.sections.results).toBe("Numbers.");
  });

  it("reads structured abstracts, skipping headings and inline noise", () => {
    const parsed = parseJats(
      wrap(
        "",
        `<abstract><title>Abstract</title><sec><title>Background</title><p>Coffee<xref ref-type="bibr" rid="r1">1</xref> is popular.</p></sec><sec><title>Methods</title><p>We looked at <italic>many</italic> people.</p></sec></abstract><abstract abstract-type="graphical"><p>Ignore me.</p></abstract>`,
      ),
    );
    expect(parsed.sections.abstract).toBe("Coffee is popular.\n\nWe looked at many people.");
  });

  it("skips tables, figures and formulas", () => {
    const parsed = parseJats(
      wrap(
        `<sec><title>Results</title><p>See text<fig><caption><p>FIG CAPTION</p></caption></fig> here.</p><table-wrap><p>TABLE CELL</p></table-wrap></sec>`,
      ),
    );
    expect(parsed.sections.results).toBe("See text here.");
  });

  it("decodes numeric character references and named entities in text", () => {
    const parsed = parseJats(
      wrap(`<sec><title>Results</title><p>n&#xa0;=&#xa0;40, p &#x2264; 0.05 &amp; HR &#8201;0.5&nbsp;units.</p></sec>`),
    );
    expect(parsed.sections.results).toBe("n = 40, p ≤ 0.05 & HR 0.5 units.");
  });

  it("returns empty sections for a document with no body text", () => {
    expect(parseJats(wrap("")).sections).toEqual({});
  });
});

describe("parseJats abstract front matter", () => {
  it("drops keyword and supplementary-information subsections from the abstract", () => {
    const parsed = parseJats(
      wrap(
        "",
        `<abstract><title>Abstract</title><sec><title>Background</title><p>Coffee is popular.</p></sec><sec><title>Conclusions</title><p>Coffee was linked to lower risk.</p></sec><sec sec-type="kwd-group"><p>Keywords: coffee, tea</p></sec><sec><title>Supplementary Information</title><p>The online version contains supplementary material.</p></sec></abstract>`,
      ),
    );
    expect(parsed.sections.abstract).toBe("Coffee is popular.\n\nCoffee was linked to lower risk.");
  });

  it("keeps the real conclusion as the last abstract sentence of the coffee paper", () => {
    const abstract = parseJats(fixture("fulltext-PMC9673438.xml")).sections.abstract ?? "";
    const sentences = splitSentences(abstract);
    expect(sentences[sentences.length - 1].text).toMatch(/inversely associated with all-cause and cause-specific mortality/);
    expect(abstract).not.toMatch(/Keywords:|online version contains/);
  });
});
