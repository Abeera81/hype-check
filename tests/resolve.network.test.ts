import { describe, expect, it } from "vitest";
import { resolvePaper } from "@/lib/pipeline/resolvePaper";

describe.skipIf(process.env.RUN_NETWORK !== "1")("resolvePaper against live services", () => {
  it("resolves a real DOI end to end", async () => {
    const startedAt = performance.now();
    const paper = await resolvePaper(
      {
        paperId: "10.1186/s12916-022-02636-2",
        articleLinks: [],
        articleText: "",
      },
      { cache: null },
    );
    const elapsedMs = Math.round(performance.now() - startedAt);
    console.log(
      `resolvePaper took ${elapsedMs} ms, source=${paper.source}, fullTextStatus=${paper.fullTextStatus}, sections=${Object.keys(paper.sections).join(",")}`,
    );

    expect(paper.title.toLowerCase()).toContain("coffee and tea");
    expect(paper.doi).toBe("10.1186/s12916-022-02636-2");
    expect(paper.pmcid).toBe("PMC9673438");
    expect(paper.sections.abstract).toBeTruthy();
    expect(paper.sentences.length).toBeGreaterThan(5);

    if (paper.source === "europepmc") {
      expect(paper.openAccess).toBe(true);
      if (paper.fullTextStatus === "ok") {
        expect(paper.textSource).toBe("full_text");
        expect(paper.sections.methods).toBeTruthy();
        expect(paper.sections.results).toBeTruthy();
      } else {
        expect(paper.textSource).toBe("abstract");
      }
    } else {
      expect(paper.source).toBe("ncbi");
      expect(paper.textSource).toBe("abstract");
      expect(paper.fullTextStatus).toBe("unavailable");
    }
  }, 120000);
});
