import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { demoExampleSchema } from "@/lib/analysisSchemas";
import { listExampleSlugs, listExamples, loadExample } from "@/lib/demo";

const MAX_QUOTE_CHARS = 400;

describe("demo fixtures", () => {
  const slugs = listExampleSlugs();

  it("has the synthetic coffee example and at least one real example", () => {
    expect(slugs).toContain("coffee");
    expect(slugs.some((slug) => slug !== "coffee")).toBe(true);
  });

  it.each(slugs)("%s parses against the schema", (slug) => {
    expect(() => demoExampleSchema.parse(JSON.parse(readFileSync(`fixtures/demo/${slug}.json`, "utf8")))).not.toThrow();
  });

  it("keeps the coffee example labeled synthetic and every other example real", () => {
    expect(loadExample("coffee")?.synthetic).toBe(true);
    for (const slug of slugs.filter((entry) => entry !== "coffee")) {
      expect(loadExample(slug)?.synthetic).toBe(false);
    }
  });

  it("gives every real example a public article link, a title and a paper link", () => {
    for (const slug of slugs.filter((entry) => entry !== "coffee")) {
      const { result } = loadExample(slug)!;
      expect(result.article.url).toMatch(/^https?:\/\//);
      expect(result.article.title).toBeTruthy();
      expect(result.paper.doi ?? result.paper.pmid).toBeTruthy();
    }
  });

  it("stores only short quotes", () => {
    for (const slug of slugs) {
      const { result } = loadExample(slug)!;
      const quotes: string[] = [];
      for (const claim of result.claims) {
        quotes.push(claim.articleSentence.text);
        if (claim.paperSentence) quotes.push(claim.paperSentence.text);
        if (claim.context) quotes.push(claim.context.text);
      }
      for (const flag of result.flags) for (const quote of flag.evidence) quotes.push(quote.text);
      for (const quote of result.study.evidence) quotes.push(quote.text);
      quotes.push(...result.study.limitations);
      expect(quotes.filter((text) => text.length > MAX_QUOTE_CHARS)).toEqual([]);
      expect(result.claims.length).toBeLessThanOrEqual(10);
    }
  });

  it("lists examples in the configured order with real examples first", () => {
    const list = listExamples();
    expect(list[list.length - 1].slug).toBe("coffee");
    const orders = list.map((entry) => entry.order);
    expect(orders).toEqual([...orders].sort((a, b) => a - b));
    for (const entry of list) expect(entry.label.length).toBeGreaterThan(3);
  });

  it("uses the agreed tab order", () => {
    expect(listExamples().map((entry) => entry.slug)).toEqual([
      "social-media-depression",
      "hothouse-earth",
      "hothouse-earth-guardian",
      "coffee",
    ]);
  });

  it("states the dated reason the social media article text was pasted", () => {
    expect(loadExample("social-media-depression")?.note).toBe(
      "Article text was pasted because the site did not respond to our automated fetch on 4 Dec 2026.",
    );
  });

  it("keeps both Hothouse Earth articles on the same paper", () => {
    expect(loadExample("hothouse-earth")?.result.paper.doi).toBe("10.1073/pnas.1810141115");
    expect(loadExample("hothouse-earth-guardian")?.result.paper.doi).toBe("10.1073/pnas.1810141115");
    expect(loadExample("hothouse-earth-guardian")?.result.textSource).toBe("abstract");
  });

  it("records when the article text was pasted", () => {
    for (const slug of slugs) {
      const example = loadExample(slug)!;
      if (example.articleTextPasted) expect(example.note).toMatch(/pasted/);
      else expect(example.note).toBeNull();
    }
  });
});
