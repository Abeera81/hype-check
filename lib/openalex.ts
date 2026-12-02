import { safeFetch, SafeFetchError } from "@/lib/safeFetch";

export const OPENALEX_BASE = "https://api.openalex.org";
export const OPENALEX_TIMEOUT_MS = 8000;

const SELECT_FIELDS = [
  "id",
  "doi",
  "title",
  "publication_year",
  "primary_topic",
  "open_access",
  "abstract_inverted_index",
  "ids",
].join(",");

export type OpenAlexRecord = {
  title: string | null;
  doi: string | null;
  year: number | null;
  field: string | null;
  topic: string | null;
  openAccess: boolean;
  oaStatus: string | null;
  abstract: string;
  pmid: string | null;
  pmcid: string | null;
};

export type OpenAlexErrorCode = "not_found" | "request_failed" | "bad_response";

export class OpenAlexError extends Error {
  readonly code: OpenAlexErrorCode;

  constructor(code: OpenAlexErrorCode, message: string) {
    super(message);
    this.name = "OpenAlexError";
    this.code = code;
  }
}

export type OpenAlexOptions = {
  fetchPage?: typeof safeFetch;
  apiKey?: string;
  timeoutMs?: number;
};

type RawWork = {
  title?: string | null;
  doi?: string | null;
  publication_year?: number | null;
  primary_topic?: {
    display_name?: string | null;
    field?: { display_name?: string | null } | null;
  } | null;
  open_access?: { is_oa?: boolean; oa_status?: string | null } | null;
  abstract_inverted_index?: Record<string, number[]> | null;
  ids?: { pmid?: string | null; pmcid?: string | null } | null;
};

export function rebuildAbstract(index: Record<string, number[]> | null | undefined): string {
  if (!index || typeof index !== "object") return "";
  const placed: Array<[number, string]> = [];
  for (const [word, positions] of Object.entries(index)) {
    if (!Array.isArray(positions)) continue;
    for (const position of positions) {
      if (Number.isInteger(position) && position >= 0) placed.push([position, word]);
    }
  }
  placed.sort((a, b) => a[0] - b[0]);
  return placed
    .map(([, word]) => word)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function lastPathSegment(url: string | null | undefined, marker: string): string | null {
  if (!url) return null;
  const at = url.indexOf(marker);
  if (at < 0) return null;
  const value = url.slice(at + marker.length).replace(/\/+$/, "");
  return value === "" ? null : value;
}

export function parseWork(body: string): OpenAlexRecord {
  let raw: RawWork;
  try {
    raw = JSON.parse(body) as RawWork;
  } catch {
    throw new OpenAlexError("bad_response", "OpenAlex returned invalid JSON");
  }
  if (!raw || typeof raw !== "object") {
    throw new OpenAlexError("bad_response", "OpenAlex returned an unexpected response");
  }
  const doiUrl = raw.doi ?? null;
  const doi = doiUrl ? doiUrl.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").toLowerCase() : null;
  return {
    title: raw.title?.trim() || null,
    doi,
    year: typeof raw.publication_year === "number" ? raw.publication_year : null,
    field: raw.primary_topic?.field?.display_name?.trim() || null,
    topic: raw.primary_topic?.display_name?.trim() || null,
    openAccess: raw.open_access?.is_oa === true,
    oaStatus: raw.open_access?.oa_status ?? null,
    abstract: rebuildAbstract(raw.abstract_inverted_index),
    pmid: lastPathSegment(raw.ids?.pmid, "pubmed.ncbi.nlm.nih.gov/") ?? lastPathSegment(raw.ids?.pmid, "pubmed/"),
    pmcid: lastPathSegment(raw.ids?.pmcid, "/pmc/articles/") ?? lastPathSegment(raw.ids?.pmcid, "pmc/"),
  };
}

export async function lookupOpenAlex(
  doi: string,
  options: OpenAlexOptions = {},
): Promise<OpenAlexRecord | null> {
  const fetchPage = options.fetchPage ?? safeFetch;
  const apiKey = options.apiKey ?? process.env.OPENALEX_API_KEY;
  const url = `${OPENALEX_BASE}/works/doi:${encodeURI(doi)}?select=${SELECT_FIELDS}`;
  const headers: Record<string, string> = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};

  let body: string;
  try {
    body = (
      await fetchPage(url, {
        accept: ["json"],
        timeoutMs: options.timeoutMs ?? OPENALEX_TIMEOUT_MS,
        headers,
      })
    ).body;
  } catch (error) {
    if (error instanceof SafeFetchError && error.code === "http_error" && error.status === 404) return null;
    throw new OpenAlexError("request_failed", "The OpenAlex lookup failed");
  }
  return parseWork(body);
}
