import { parseJats, SECTION_ORDER, type PaperSection, type PaperSections } from "@/lib/jats";
import { LruCache } from "@/lib/lruCache";
import { lookupPubmed } from "@/lib/ncbi";
import { lookupOpenAlex, OPENALEX_TIMEOUT_MS, type OpenAlexRecord } from "@/lib/openalex";
import { safeFetch, SafeFetchError } from "@/lib/safeFetch";
import { splitSentences } from "@/lib/text";
import type { ArticleLink } from "./ingestArticle";
import {
  extractIdentifiers,
  normalizeDoi,
  parseExplicitId,
  type PaperIdentifier,
} from "./paperIdentifiers";

export const MAX_PAPER_CHARS = 200000;
export const SEARCH_TIMEOUT_MS = 15000;
export const FULL_TEXT_TIMEOUT_MS = 20000;
const MAX_CANDIDATES_TRIED = 3;
const FIELD_LOOKUP_TIMEOUT_MS = 4000;
const CACHE_MAX_ENTRIES = 100;
const CACHE_TTL_MS = 60 * 60 * 1000;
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
export type PaperMetadataSource = "europepmc" | "ncbi" | "openalex";
export type FullTextStatus = "ok" | "timeout" | "unavailable";

export type ResolvedPaper = {
  title: string;
  doi: string | null;
  pmid: string | null;
  pmcid: string | null;
  openAccess: boolean;
  source: PaperMetadataSource | null;
  fullTextStatus: FullTextStatus;
  textSource: PaperTextSource;
  sections: PaperSections;
  sentences: PaperSentence[];
  candidates: PaperIdentifier[];
  chosen: PaperIdentifier | null;
  truncated: boolean;
  field: string | null;
  year: number | null;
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

type CachedPaper = Omit<ResolvedPaper, "candidates" | "chosen">;

export const resolvedPaperCache = new LruCache<CachedPaper>(CACHE_MAX_ENTRIES, CACHE_TTL_MS);

export function clearResolvedPaperCache(): void {
  resolvedPaperCache.clear();
}

export type ResolveDeps = {
  fetchPage?: typeof safeFetch;
  cache?: LruCache<CachedPaper> | null;
  searchTimeoutMs?: number;
  fullTextTimeoutMs?: number;
  ncbiEmail?: string;
  ncbiMinIntervalMs?: number;
  openAlex?: boolean;
  openAlexApiKey?: string;
  openAlexTimeoutMs?: number;
};

type PaperRecord = {
  title: string | null;
  doi: string | null;
  pmid: string | null;
  pmcid: string | null;
  openAccess: boolean;
  abstract: string;
  field?: string | null;
  year?: number | null;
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

function isRetryable(error: unknown): boolean {
  if (!(error instanceof SafeFetchError)) return false;
  if (error.code === "timeout") return true;
  return error.code === "http_error" && (error.status ?? 0) >= 500;
}

async function searchEuropePmc(
  identifier: PaperIdentifier,
  fetchPage: typeof safeFetch,
  timeoutMs: number,
): Promise<PaperRecord | null> {
  const params = new URLSearchParams({
    query: queryFor(identifier),
    resultType: "core",
    format: "json",
    pageSize: "5",
  });
  const url = `${EUROPE_PMC_BASE}/search?${params.toString()}`;

  let body: string;
  try {
    body = (await fetchPage(url, { accept: ["json"], timeoutMs })).body;
  } catch (error) {
    if (!isRetryable(error)) throw error;
    body = (await fetchPage(url, { accept: ["json"], timeoutMs })).body;
  }

  const parsed = JSON.parse(body) as { resultList?: { result?: EuropePmcRecord[] } };
  const results = parsed.resultList?.result ?? [];
  if (results.length === 0) return null;
  const exact =
    identifier.kind === "doi"
      ? results.find((record) => record.doi && normalizeDoi(record.doi) === identifier.value)
      : undefined;
  const record = exact ?? results[0];
  return {
    title: record.title?.trim() || null,
    doi: record.doi ? normalizeDoi(record.doi) : null,
    pmid: record.pmid ?? null,
    pmcid: record.pmcid ?? null,
    openAccess: record.isOpenAccess === "Y",
    abstract: record.abstractText ? htmlToPlainText(record.abstractText) : "",
  };
}

async function lookupNcbi(
  identifier: PaperIdentifier,
  fetchPage: typeof safeFetch,
  deps: ResolveDeps,
): Promise<PaperRecord | null> {
  if (identifier.kind === "pmcid") return null;
  const record = await lookupPubmed(
    { kind: identifier.kind, value: identifier.value },
    {
      fetchPage,
      email: deps.ncbiEmail,
      timeoutMs: deps.searchTimeoutMs ?? SEARCH_TIMEOUT_MS,
      minIntervalMs: deps.ncbiMinIntervalMs,
    },
  );
  if (!record) return null;
  return {
    title: record.title,
    doi: record.doi,
    pmid: record.pmid,
    pmcid: record.pmcid,
    openAccess: false,
    abstract: record.abstract,
  };
}

async function fetchFullText(
  pmcid: string,
  fetchPage: typeof safeFetch,
  timeoutMs: number,
): Promise<{ sections: PaperSections | null; status: FullTextStatus }> {
  try {
    const response = await fetchPage(`${EUROPE_PMC_BASE}/${pmcid}/fullTextXML`, {
      accept: ["xml", "json"],
      timeoutMs,
    });
    const parsed = parseJats(response.body);
    const hasBody = SECTION_ORDER.filter((name) => name !== "abstract").some(
      (name) => parsed.sections[name],
    );
    return hasBody ? { sections: parsed.sections, status: "ok" } : { sections: null, status: "unavailable" };
  } catch (error) {
    const timedOut = error instanceof SafeFetchError && error.code === "timeout";
    return { sections: null, status: timedOut ? "timeout" : "unavailable" };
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

export function sentencesFromSections(sections: PaperSections): PaperSentence[] {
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
  base: Omit<CachedPaper, "sections" | "sentences" | "truncated">,
  rawSections: PaperSections,
  candidates: PaperIdentifier[],
): CachedPaper {
  const { sections, truncated } = capSections(rawSections);
  if (Object.keys(sections).length === 0) {
    throw new ResolvePaperError("no_text", "The paper has no usable text", candidates);
  }
  return { ...base, sections, sentences: sentencesFromSections(sections), truncated };
}

function resolvePasted(input: ResolveInput, candidates: PaperIdentifier[]): ResolvedPaper {
  const pasted = (input.paperText ?? "").replace(/\r\n?/g, "\n").trim();
  const explicit = input.paperId ? parseExplicitId(input.paperId) : null;
  const paper = assemble(
    {
      title: "Pasted abstract",
      doi: explicit?.kind === "doi" ? explicit.value : null,
      pmid: explicit?.kind === "pmid" ? explicit.value : null,
      pmcid: explicit?.kind === "pmcid" ? explicit.value : null,
      openAccess: false,
      source: null,
      fullTextStatus: "unavailable",
      textSource: "pasted",
      field: null,
      year: null,
    },
    { abstract: pasted },
    candidates,
  );
  return { ...paper, candidates, chosen: null };
}

function cacheKeys(paper: CachedPaper): string[] {
  const keys: string[] = [];
  if (paper.doi) keys.push(`doi:${paper.doi}`);
  if (paper.pmid) keys.push(`pmid:${paper.pmid}`);
  if (paper.pmcid) keys.push(`pmcid:${paper.pmcid}`);
  return keys;
}

function isCacheable(paper: CachedPaper): boolean {
  if (paper.source === "openalex") return true;
  if (paper.source !== "europepmc") return false;
  const fullTextExpected = paper.openAccess && paper.pmcid !== null;
  return !fullTextExpected || paper.fullTextStatus === "ok";
}

async function openAlexRecord(
  doi: string | null,
  fetchPage: typeof safeFetch,
  deps: ResolveDeps,
  timeoutMs: number,
): Promise<OpenAlexRecord | null> {
  if (!doi || deps.openAlex === false) return null;
  try {
    return await lookupOpenAlex(doi, { fetchPage, apiKey: deps.openAlexApiKey, timeoutMs });
  } catch {
    return null;
  }
}

type EuropeOutcome = { record: PaperRecord | null; error?: unknown };

function fromOpenAlex(record: OpenAlexRecord, doi: string): PaperRecord {
  return {
    title: record.title,
    doi: record.doi ?? doi,
    pmid: record.pmid,
    pmcid: record.pmcid,
    openAccess: record.openAccess,
    abstract: record.abstract,
    field: record.field,
    year: record.year,
  };
}

export async function resolvePaper(
  input: ResolveInput,
  deps: ResolveDeps = {},
): Promise<ResolvedPaper> {
  const fetchPage = deps.fetchPage ?? safeFetch;
  const cache = deps.cache === undefined ? resolvedPaperCache : deps.cache;
  const searchTimeoutMs = deps.searchTimeoutMs ?? SEARCH_TIMEOUT_MS;
  const fullTextTimeoutMs = deps.fullTextTimeoutMs ?? FULL_TEXT_TIMEOUT_MS;
  const openAlexTimeoutMs = deps.openAlexTimeoutMs ?? OPENALEX_TIMEOUT_MS;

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

  const tryList =
    candidates[0].source === "user" ? [candidates[0]] : candidates.slice(0, MAX_CANDIDATES_TRIED);
  let lookupError: unknown;

  for (const candidate of tryList) {
    const cached = cache?.get(`${candidate.kind}:${candidate.value}`);
    if (cached) return { ...cached, candidates, chosen: candidate };

    const openAlexPending =
      candidate.kind === "doi"
        ? openAlexRecord(candidate.value, fetchPage, deps, openAlexTimeoutMs)
        : Promise.resolve(null);
    const europePending: Promise<EuropeOutcome> = searchEuropePmc(candidate, fetchPage, searchTimeoutMs).then(
      (record) => ({ record }),
      (error: unknown) => ({ record: null, error }),
    );

    const openAlex = await openAlexPending;
    const openAlexUsable = openAlex !== null && openAlex.abstract !== "";
    const waitForEurope = candidate.kind !== "doi" || !openAlexUsable || openAlex.pmcid !== null;

    let paper: CachedPaper | null = null;

    if (!waitForEurope && openAlex) {
      paper = buildOpenAlexPaper(openAlex, candidate.value, candidates);
    } else {
      const europe = await europePending;
      const europeFullTextPossible =
        europe.record !== null && europe.record.openAccess && europe.record.pmcid !== null;

      if (openAlexUsable && openAlex && !europeFullTextPossible) {
        paper = buildOpenAlexPaper(openAlex, candidate.value, candidates);
      } else {
        let record = europe.record;
        let source: PaperMetadataSource = "europepmc";
        if (europe.error !== undefined) {
          try {
            record = await lookupNcbi(candidate, fetchPage, deps);
            source = "ncbi";
            if (!record) lookupError = europe.error;
          } catch {
            lookupError = europe.error;
          }
          if (lookupError !== undefined) break;
        }
        if (!record) continue;

        let sections: PaperSections = record.abstract ? { abstract: record.abstract } : {};
        let textSource: PaperTextSource = "abstract";
        let fullTextStatus: FullTextStatus = "unavailable";

        if (source === "europepmc" && record.openAccess && record.pmcid) {
          const fullText = await fetchFullText(record.pmcid, fetchPage, fullTextTimeoutMs);
          fullTextStatus = fullText.status;
          if (fullText.sections) {
            sections = fullText.sections.abstract
              ? fullText.sections
              : { ...(record.abstract ? { abstract: record.abstract } : {}), ...fullText.sections };
            textSource = "full_text";
          }
        }

        let field = openAlex?.field ?? null;
        let year = openAlex?.year ?? record.year ?? null;
        if (field === null && candidate.kind !== "doi") {
          const extra = await openAlexRecord(record.doi, fetchPage, deps, FIELD_LOOKUP_TIMEOUT_MS);
          field = extra?.field ?? null;
          year = extra?.year ?? year;
        }

        paper = assemble(
          {
            title: record.title || "Untitled paper",
            doi: record.doi,
            pmid: record.pmid,
            pmcid: record.pmcid,
            openAccess: record.openAccess,
            source,
            fullTextStatus,
            textSource,
            field,
            year,
          },
          sections,
          candidates,
        );
      }
    }

    if (cache && paper && isCacheable(paper)) {
      const keys = new Set([`${candidate.kind}:${candidate.value}`, ...cacheKeys(paper)]);
      for (const key of keys) cache.set(key, paper);
    }
    return { ...paper, candidates, chosen: candidate };
  }

  if (lookupError !== undefined) {
    throw new ResolvePaperError(
      "lookup_failed",
      "Neither Europe PMC nor NCBI could be reached",
      candidates,
      lookupError,
    );
  }
  throw new ResolvePaperError("not_found", "No matching paper was found", candidates);
}

function buildOpenAlexPaper(
  openAlex: OpenAlexRecord,
  doi: string,
  candidates: PaperIdentifier[],
): CachedPaper {
  const record = fromOpenAlex(openAlex, doi);
  return assemble(
    {
      title: record.title || "Untitled paper",
      doi: record.doi,
      pmid: record.pmid,
      pmcid: record.pmcid,
      openAccess: record.openAccess,
      source: "openalex",
      fullTextStatus: "unavailable",
      textSource: "abstract",
      field: record.field ?? null,
      year: record.year ?? null,
    },
    { abstract: record.abstract },
    candidates,
  );
}
