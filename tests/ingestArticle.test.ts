import { describe, expect, it, vi } from "vitest";
import { ingestArticle, IngestError, MAX_ARTICLE_CHARS } from "@/lib/pipeline/ingestArticle";
import { SafeFetchError, type SafeFetchResult } from "@/lib/safeFetch";

const paragraph =
  "Researchers at a large university followed more than five hundred thousand adults for ten years and recorded their daily habits in detail.";

const articleHtml = `<!doctype html>
<html><head><title>Coffee may help hearts | Daily News</title></head>
<body>
<nav><a href="/home">Home</a></nav>
<article>
  <h1>Coffee may help hearts</h1>
  <p>${paragraph} The findings were <a href="https://doi.org/10.1186/s12916-022-02636-2">published in BMC Medicine</a>.</p>
  <p>${paragraph} A second look at the data is <a href="/related/other-story">here</a> and an
  <a href="https://example.org/press?id=3">outside page</a>.</p>
  <ul><li>First takeaway about coffee intake.</li><li>Second takeaway about sleep quality.</li></ul>
  <p>${paragraph} The mailto link <a href="mailto:a@b.c">email</a> must be ignored.</p>
</article>
<footer>Footer links <a href="https://news.example.com/about">About</a></footer>
</body></html>`;

function pageResult(body: string, url = "https://news.example.com/coffee"): SafeFetchResult {
  return { url, status: 200, contentType: "text/html", body };
}

describe("ingestArticle with pasted text", () => {
  it("uses the text directly and splits sentences", async () => {
    const result = await ingestArticle({ text: "Big headline\nFirst sentence. Second sentence." });
    expect(result.title).toBeNull();
    expect(result.url).toBeNull();
    expect(result.truncated).toBe(false);
    expect(result.links).toEqual([]);
    expect(result.sentences.map((s) => s.text)).toEqual([
      "Big headline",
      "First sentence.",
      "Second sentence.",
    ]);
  });

  it("rejects empty text with a typed error", async () => {
    await expect(ingestArticle({ text: "   \n " })).rejects.toMatchObject({
      name: "IngestError",
      code: "no_text",
    });
  });

  it("truncates text over the limit instead of failing", async () => {
    const sentence = "This is a filler sentence about nutrition. ";
    const long = sentence.repeat(Math.ceil((MAX_ARTICLE_CHARS + 5000) / sentence.length));
    const result = await ingestArticle({ text: long });
    expect(result.truncated).toBe(true);
    expect(result.text.length).toBeLessThanOrEqual(MAX_ARTICLE_CHARS);
    expect(result.text.length).toBeGreaterThan(MAX_ARTICLE_CHARS - 200);
    expect(result.sentences.length).toBeGreaterThan(1000);
  });

  it("does not flag text exactly at the limit", async () => {
    const result = await ingestArticle({ text: "a".repeat(MAX_ARTICLE_CHARS) });
    expect(result.truncated).toBe(false);
    expect(result.text).toHaveLength(MAX_ARTICLE_CHARS);
  });
});

describe("ingestArticle with a URL", () => {
  it("extracts title, clean text, sentences and outbound links", async () => {
    const fetchPage = vi.fn().mockResolvedValue(pageResult(articleHtml));
    const result = await ingestArticle({ url: "https://news.example.com/coffee" }, { fetchPage });

    expect(fetchPage).toHaveBeenCalledWith("https://news.example.com/coffee", { accept: ["html"] });
    expect(result.url).toBe("https://news.example.com/coffee");
    expect(result.title).toContain("Coffee may help hearts");
    expect(result.truncated).toBe(false);
    expect(result.text).toContain("First takeaway about coffee intake.");
    expect(result.text).not.toContain("Footer links");
    expect(result.sentences.some((s) => s.text === "First takeaway about coffee intake.")).toBe(true);

    const hrefs = result.links.map((link) => link.href);
    expect(hrefs).toContain("https://doi.org/10.1186/s12916-022-02636-2");
    expect(hrefs).toContain("https://example.org/press?id=3");
    expect(hrefs.some((href) => href.startsWith("mailto:"))).toBe(false);
    expect(hrefs.some((href) => href.includes("news.example.com"))).toBe(false);
  });

  it("records link text and the surrounding sentence", async () => {
    const fetchPage = vi.fn().mockResolvedValue(pageResult(articleHtml));
    const result = await ingestArticle({ url: "https://news.example.com/coffee" }, { fetchPage });
    const doiLink = result.links.find((link) => link.href.includes("doi.org"));
    expect(doiLink?.text).toBe("published in BMC Medicine");
    expect(doiLink?.context).toContain("The findings were published in BMC Medicine.");
    expect(doiLink?.context).not.toContain("Researchers at a large university");
  });

  it("maps a blocked or failed fetch to fetch_blocked", async () => {
    const fetchPage = vi.fn().mockRejectedValue(new SafeFetchError("http_error", "403", { status: 403 }));
    const error = await ingestArticle({ url: "https://news.example.com/x" }, { fetchPage }).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(IngestError);
    expect((error as IngestError).code).toBe("fetch_blocked");
  });

  it("maps unextractable content to fetch_blocked", async () => {
    const fetchPage = vi
      .fn()
      .mockResolvedValue(pageResult("<html><body><p>Subscribe to read this story.</p></body></html>"));
    await expect(
      ingestArticle({ url: "https://news.example.com/paywalled" }, { fetchPage }),
    ).rejects.toMatchObject({ code: "fetch_blocked" });
  });
});
