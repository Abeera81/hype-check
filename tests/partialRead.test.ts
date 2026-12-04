import { describe, expect, it } from "vitest";
import { detectPartialRead, partialReadMessage, VERY_SHORT_CHARS } from "@/lib/pipeline/partialRead";
import { ingestArticle } from "@/lib/pipeline/ingestArticle";
import type { SafeFetchResult } from "@/lib/safeFetch";

const longText = "Researchers followed adults for ten years and recorded their habits in detail. ".repeat(20);

describe("detectPartialRead", () => {
  it("returns no signals for a normal full article", () => {
    expect(detectPartialRead({ html: "<article><p>x</p></article>", text: longText })).toEqual([]);
  });

  it("detects schema.org paywall markup", () => {
    expect(detectPartialRead({ html: '<script type="application/ld+json">{"isAccessibleForFree": false}</script>', text: longText })).toEqual(["paywall_markup"]);
    expect(detectPartialRead({ html: '{"isAccessibleForFree":"False"}', text: longText })).toEqual(["paywall_markup"]);
    expect(detectPartialRead({ html: '{"isAccessibleForFree": true}', text: longText })).toEqual([]);
  });

  it("detects a paywall element by class or id but not a mention in a script", () => {
    expect(detectPartialRead({ html: '<div class="article-body paywall gate">', text: longText })).toEqual(["paywall_markup"]);
    expect(detectPartialRead({ html: '<div id="regwall">', text: longText })).toEqual(["paywall_markup"]);
    expect(detectPartialRead({ html: "<script>var paywall = false;</script>", text: longText })).toEqual([]);
    expect(detectPartialRead({ html: '<div class="paywalled-notes">', text: longText })).toEqual([]);
  });

  it("detects paywall phrases in the extracted text", () => {
    for (const phrase of [
      "Subscribe to continue reading",
      "Please log in to continue reading this story",
      "This article is for subscribers only",
      "Create a free account to continue",
      "You've reached your limit of free articles",
      "Unlock this article",
    ]) {
      expect(detectPartialRead({ html: "", text: `${longText} ${phrase}.` })).toContain("paywall_text");
    }
  });

  it("detects a consent wall only when the text is short", () => {
    const consent = "We value your privacy. We use cookies to improve your experience. Accept all cookies or manage preferences.";
    expect(detectPartialRead({ html: "", text: `${consent} ${"A sentence about nothing in particular. ".repeat(20)}` })).toContain("consent_wall");
    expect(detectPartialRead({ html: "", text: `${longText.repeat(3)} ${consent}` })).not.toContain("consent_wall");
  });

  it("flags a very short extraction", () => {
    expect(detectPartialRead({ html: "", text: "x".repeat(VERY_SHORT_CHARS - 1) })).toContain("very_short");
    expect(detectPartialRead({ html: "", text: "x".repeat(VERY_SHORT_CHARS) })).not.toContain("very_short");
  });

  it("formats the warning with the number of characters read", () => {
    expect(partialReadMessage(1234)).toBe("We may have read only part of this article (1,234 characters read).");
  });
});

describe("ingestArticle partial read signals", () => {
  const page = (body: string): SafeFetchResult => ({ url: "https://news.example.com/a", status: 200, contentType: "text/html", body });
  const paragraph = "Researchers at a large university followed more than five hundred thousand adults for ten years and recorded their daily habits.";

  it("still returns the article and adds a signal when a paywall is present", async () => {
    const html = `<html><head><title>T</title><script type="application/ld+json">{"isAccessibleForFree": false}</script></head><body><article><h1>T</h1><p>${paragraph}</p><p>${paragraph}</p><p>${paragraph}</p><p>Subscribe to continue reading.</p></article></body></html>`;
    const result = await ingestArticle({ url: "https://news.example.com/a" }, { fetchPage: async () => page(html) });
    expect(result.text.length).toBeGreaterThan(200);
    expect(result.partialSignals).toEqual(expect.arrayContaining(["paywall_markup", "paywall_text"]));
  });

  it("has no signals for pasted text and for a normal page", async () => {
    expect((await ingestArticle({ text: "Pasted text." })).partialSignals).toEqual([]);
    const body = Array.from({ length: 8 }, () => `<p>${paragraph}</p>`).join("");
    const result = await ingestArticle({ url: "https://news.example.com/a" }, { fetchPage: async () => page(`<html><body><article><h1>T</h1>${body}</article></body></html>`) });
    expect(result.partialSignals).toEqual([]);
  });
});
