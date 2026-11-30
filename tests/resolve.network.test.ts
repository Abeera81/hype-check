import { describe, expect, it } from "vitest";
import { resolvePaper } from "@/lib/pipeline/resolvePaper";

describe.skipIf(process.env.RUN_NETWORK !== "1")("resolvePaper against Europe PMC", () => {
  it("resolves a real DOI end to end", async () => {
    const paper = await resolvePaper(
      {
        paperId: "10.1186/s12916-022-02636-2",
        articleLinks: [],
        articleText: "",
      },
      { timeoutMs: 55000 },
    );
    expect(paper.title).toContain("coffee and tea");
    expect(paper.pmcid).toBe("PMC9673438");
    expect(paper.openAccess).toBe(true);
    expect(paper.textSource).toBe("full_text");
    expect(paper.sections.methods).toBeTruthy();
    expect(paper.sections.results).toBeTruthy();
    expect(paper.sentences.length).toBeGreaterThan(50);
  }, 120000);
});
