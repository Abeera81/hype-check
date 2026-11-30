import { parseJats, SECTION_ORDER, type PaperSection, type PaperSections } from "@/lib/jats";
import { safeFetch } from "@/lib/safeFetch";
import { splitSentences } from "@/lib/text";
import type { ArticleLink } from "./ingestArticle";
import {
  extractIdentifiers,
  normalizeDoi,
  parseExplicitId,
  type PaperIdentifier,
} from "./paperIdentifiers";

export const MAX_PAPER_CHARS = 200000;
const MAX_CANDIDATES_TRIED = 3;
const EUROPE_PMC_BASE = "https://www.ebi.ac.uk/europepmc/webservices/rest";

export type ResolveInput = {
  paperId?: string;
  paperText?: string;
  articleLinks: ArticleLink[];
  articleText: string;
};

export type PaperSentence = {
  index: number;
  section: PaperSection;
  text: string;
  start: number;
  end: number;
};

export type PaperTextSource = "full_text" | "abstract" | "pasted";

export type ResolvedPaper = {
  title: string;
  doi: string | null;
  pmid: string | null;
  pmcid: string | null;
  openAccess: boolean;
  textSource: PaperTextSource;
  sections: PaperSections;
  sentences: PaperSentence[];
  candidates: PaperIdentifier[];
  chosen: PaperIdentifier | null;
  truncated: boolean;
};

export type ResolveErrorCode = "no_identifier" | "not_found" | "no_text" | "lookup_failed";

export class ResolvePaperError extends Error {
  readonly code: ResolveErrorCode;
  readonly candidates: PaperIdentifier[];

  constructor(
    code: ResolveErrorCode,
    message: string,
    candidates: PaperIdentifier[] = [],
    cause?: unknown,
  ) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "ResolvePaperError";
    this.code = code;
    this.candidates = candidates;
  }
}

export type ResolveDeps = {
  fetchPage?: typeof safeFetch;
  timeoutMs?: number;
};

type EuropePmcRecord = {
  title?: string;
  doi?: string;
  pmid?: string;
  pmcid?: string;
  isOpenAccess?: string;
  abstractText?: string;
};

const HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function htmlToPlainText(html: string): string {
  return html
    .replace(/<\/(?:h[1-6]|p|div|li)>|<(?:h[1-6]|p|div|li)(?:\s[^>]*)?>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, entity: string) => {
      if (entity[0] === "#") {
        const code =
          entity[1].toLowerCase() === "x"
            ? parseInt(entity.slice(2), 16)
            : parseInt(entity.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
      }
      return HTML_ENTITIES[entity.toLowerCase()] ?? whole;
    })
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function queryFor(identifier: PaperIdentifier): string {
  if (identifier.kind === "doi") return `DOI:"${identifier.value}"`;
  if (identifier.kind === "pmcid") return `PMCID:${identifier.value}`;
  return `EXT_ID:${identifier.value} AND SRC:MED`;
}

async function searchEuropePmc(
  identifier: PaperIdentifier,
  fetchPage: typeof safeFetch,
): Promise<EuropePmcRecord | null> {
  const params = new URLSearchParams({
    query: queryFor(identifier),
    resultType: "core",
    format: "json",
    pageSize: "5",
  });
  const response = await fetchPage(`${EUROPE_PMC_BASE}/search?${params.toString()}`, {
    accept: ["json"],
  });
  const parsed = JSON.parse(response.body) as { resultList?: { result?: EuropePmcRecord[] } };
  const results = parsed.resultList?.result ?? [];
  if (results.length === 0) return null;
  if (identifier.kind === "doi") {
    const exact = results.find((record) => record.doi && normalizeDoi(record.doi) === identifier.value);
    if (exact) return exact;
  }
  return results[0];
}

async function fetchFullText(pmcid: string, fetchPage: typeof safeFetch): Promise<PaperSections | null> {
  try {
    const response = await fetchPage(`${EUROPE_PMC_BASE}/${pmcid}/fullTextXML`, {
      accept: ["xml", "json"],
    });
    const parsed = parseJats(response.body);
    const bodyText = SECTION_ORDER.filter((name) => name !== "abstract").some(
      (name) => parsed.sections[name],
    );
    return bodyText ? parsed.sections : null;
  } catch {
    return null;
  }
}

function capSections(sections: PaperSections): { sections: PaperSections; truncated: boolean } {
  let remaining = MAX_PAPER_CHARS;
  let truncated = false;
  const capped: PaperSections = {};
  for (const name of SECTION_ORDER) {
    const text = sections[name];
    if (!text) continue;
    if (remaining <= 0) {
      truncated = true;
      continue;
    }
    if (text.length > remaining) {
      capped[name] = text.slice(0, remaining).trimEnd();
      remaining = 0;
      truncated = true;
    } else {
      capped[name] = text;
      remaining -= text.length;
    }
  }
  return { sections: capped, truncated };
}

function sentencesFor(sections: PaperSections): PaperSentence[] {
  const sentences: PaperSentence[] = [];
  for (const name of SECTION_ORDER) {
    const text = sections[name];
    if (!text) continue;
    for (const sentence of splitSentences(text)) {
      sentences.push({
        index: sentences.length,
        section: name,
        text: sentence.text,
        start: sentence.start,
        end: sentence.end,
      });
    }
  }
  return sentences;
}

function assemble(
  base: Omit<ResolvedPaper, "sections" | "sentences" | "truncated">,
  rawSections: PaperSections,
): ResolvedPaper {
  const { sections, truncated } = capSections(rawSections);
  if (Object.keys(sections).length === 0) {
    throw new ResolvePaperError("no_text", "The paper has no usable text", base.candidates);
  }
  return { ...base, sections, sentences: sentencesFor(sections), truncated };
}

function resolvePasted(
  input: ResolveInput,
  candidates: PaperIdentifier[],
): ResolvedPaper {
  const pasted = (input.paperText ?? "").replace(/\r\n?/g, "\n").trim();
  const explicit = input.paperId ? parseExplicitId(input.paperId) : null;
  return assemble(
    {
      title: "Pasted abstract",
      doi: explicit?.kind === "doi" ? explicit.value : null,
      pmid: explicit?.kind === "pmid" ? explicit.value : null,
      pmcid: explicit?.kind === "pmcid" ? explicit.value : null,
      openAccess: false,
      textSource: "pasted",
      candidates,
      chosen: null,
    },
    { abstract: pasted },
  );
}

export async function resolvePaper(
  input: ResolveInput,
  deps: ResolveDeps = {},
): Promise<ResolvedPaper> {
  const baseFetch = deps.fetchPage ?? safeFetch;
  const fetchPage: typeof safeFetch = (url, options) =>
    baseFetch(url, deps.timeoutMs === undefined ? options : { ...options, timeoutMs: deps.timeoutMs });
  const candidates = extractIdentifiers({
    paperId: input.paperId,
    articleLinks: input.articleLinks,
    articleText: input.articleText,
  });

  if (input.paperText && input.paperText.trim() !== "") {
    return resolvePasted(input, candidates);
  }

  if (candidates.length === 0) {
    throw new ResolvePaperError(
      "no_identifier",
      "No DOI, PMID or PMCID was given or found in the article",
    );
  }

  const tryList = candidates[0].source === "user" ? [candidates[0]] : candidates.slice(0, MAX_CANDIDATES_TRIED);
  let lookupError: unknown;
  for (const candidate of tryList) {
    let record: EuropePmcRecord | null;
    try {
      record = await searchEuropePmc(candidate, fetchPage);
    } catch (cause) {
      lookupError = cause;
      continue;
    }
    if (!record) continue;

    const openAccess = record.isOpenAccess === "Y";
    const abstract = record.abstractText ? htmlToPlainText(record.abstractText) : "";
    let sections: PaperSections = abstract ? { abstract } : {};
    let textSource: PaperTextSource = "abstract";

    if (openAccess && record.pmcid) {
      const fullText = await fetchFullText(record.pmcid, fetchPage);
      if (fullText) {
        sections = fullText.abstract ? fullText : { ...(abstract ? { abstract } : {}), ...fullText };
        textSource = "full_text";
      }
    }

    return assemble(
      {
        title: (record.title ?? "").trim() || "Untitled paper",
        doi: record.doi ? normalizeDoi(record.doi) : null,
        pmid: record.pmid ?? null,
        pmcid: record.pmcid ?? null,
        openAccess,
        textSource,
        candidates,
        chosen: candidate,
      },
      sections,
    );
  }

  if (lookupError !== undefined) {
    throw new ResolvePaperError(
      "lookup_failed",
      "Europe PMC could not be reached",
      candidates,
      lookupError,
    );
  }
  throw new ResolvePaperError("not_found", "No matching paper was found in Europe PMC", candidates);
}
