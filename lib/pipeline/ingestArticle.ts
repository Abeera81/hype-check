import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { safeFetch } from "@/lib/safeFetch";
import { detectPartialRead, type PartialSignal } from "./partialRead";
import { normalize, splitSentences, type Sentence } from "@/lib/text";

export const MAX_ARTICLE_CHARS = 60000;
const MIN_ARTICLE_CHARS = 200;

export type ArticleLink = {
  href: string;
  text: string;
  context: string;
};

export type IngestInput = { url: string } | { text: string };

export type IngestedArticle = {
  title: string | null;
  url: string | null;
  text: string;
  truncated: boolean;
  sentences: Sentence[];
  links: ArticleLink[];
  partialSignals: PartialSignal[];
};

export type IngestErrorCode = "fetch_blocked" | "no_text";

export class IngestError extends Error {
  readonly code: IngestErrorCode;

  constructor(code: IngestErrorCode, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "IngestError";
    this.code = code;
  }
}

export type IngestDeps = {
  fetchPage?: typeof safeFetch;
};

const BLOCK_SELECTOR = "h1,h2,h3,h4,h5,h6,p,li,blockquote,pre";
const CONTEXT_BLOCK_TAGS = new Set(["P", "LI", "BLOCKQUOTE", "TD", "DIV", "SECTION", "ARTICLE"]);

function truncateText(text: string): { text: string; truncated: boolean } {
  if (text.length <= MAX_ARTICLE_CHARS) return { text, truncated: false };
  const cut = text.slice(0, MAX_ARTICLE_CHARS);
  const lastBreak = Math.max(cut.lastIndexOf("\n"), cut.lastIndexOf(" "));
  return { text: (lastBreak > 0 ? cut.slice(0, lastBreak) : cut).trimEnd(), truncated: true };
}

function textFromContent(document: Document): string {
  const blocks = Array.from(document.querySelectorAll(BLOCK_SELECTOR)).filter(
    (element) => element.querySelector(BLOCK_SELECTOR) === null,
  );
  const paragraphs = blocks
    .map((element) => (element.textContent ?? "").replace(/\s+/g, " ").trim())
    .filter((paragraph) => paragraph.length > 0);
  if (paragraphs.length > 0) return paragraphs.join("\n\n");
  return (document.body?.textContent ?? "").replace(/\s+/g, " ").trim();
}

function contextFor(anchor: Element, linkText: string): string {
  let block: Element | null = anchor.parentElement;
  while (block && !CONTEXT_BLOCK_TAGS.has(block.tagName)) block = block.parentElement;
  const blockText = (block?.textContent ?? "").replace(/\s+/g, " ").trim();
  if (blockText === "") return linkText;
  const needle = normalize(linkText);
  const match = needle
    ? splitSentences(blockText).find((sentence) => normalize(sentence.text).includes(needle))
    : undefined;
  return (match?.text ?? blockText).slice(0, 400);
}

function extractLinks(document: Document, baseUrl: string | null): ArticleLink[] {
  const articleHost = baseUrl ? new URL(baseUrl).hostname : null;
  const seen = new Set<string>();
  const links: ArticleLink[] = [];
  for (const anchor of Array.from(document.querySelectorAll("a[href]"))) {
    const rawHref = anchor.getAttribute("href")?.trim();
    if (!rawHref || rawHref.startsWith("#")) continue;
    let resolved: URL;
    try {
      resolved = baseUrl ? new URL(rawHref, baseUrl) : new URL(rawHref);
    } catch {
      continue;
    }
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
    if (articleHost && resolved.hostname === articleHost) continue;
    if (seen.has(resolved.href)) continue;
    seen.add(resolved.href);
    const text = (anchor.textContent ?? "").replace(/\s+/g, " ").trim();
    links.push({ href: resolved.href, text, context: contextFor(anchor, text) });
  }
  return links;
}

function fromHtml(html: string, url: string): Omit<IngestedArticle, "sentences" | "truncated" | "partialSignals"> {
  const { document } = parseHTML(html);
  const parsed = new Readability(document as unknown as Document).parse();
  if (!parsed || !parsed.content) {
    throw new IngestError("fetch_blocked", "No article content could be extracted");
  }
  const { document: content } = parseHTML(`<html><body>${parsed.content}</body></html>`);
  const text = textFromContent(content as unknown as Document);
  if (text.length < MIN_ARTICLE_CHARS) {
    throw new IngestError("fetch_blocked", "Extracted article text is too short");
  }
  return {
    title: parsed.title?.trim() || null,
    url,
    text,
    links: extractLinks(content as unknown as Document, url),
  };
}

export async function ingestArticle(
  input: IngestInput,
  deps: IngestDeps = {},
): Promise<IngestedArticle> {
  const fetchPage = deps.fetchPage ?? safeFetch;

  if ("text" in input) {
    const pasted = input.text.replace(/\r\n?/g, "\n").trim();
    if (pasted === "") throw new IngestError("no_text", "Pasted text is empty");
    const { text, truncated } = truncateText(pasted);
    return {
      title: null,
      url: null,
      text,
      truncated,
      sentences: splitSentences(text),
      links: [],
      partialSignals: [],
    };
  }

  let page;
  try {
    page = await fetchPage(input.url, { accept: ["html"] });
  } catch (cause) {
    throw new IngestError("fetch_blocked", "The article could not be fetched", cause);
  }

  let extracted;
  try {
    extracted = fromHtml(page.body, page.url);
  } catch (cause) {
    if (cause instanceof IngestError) throw cause;
    throw new IngestError("fetch_blocked", "The article could not be read", cause);
  }

  const { text, truncated } = truncateText(extracted.text);
  return {
    ...extracted,
    text,
    truncated,
    sentences: splitSentences(text),
    partialSignals: detectPartialRead({ html: page.body, text: extracted.text }),
  };
}
