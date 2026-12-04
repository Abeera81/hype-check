import { lookupOpenAlex } from "@/lib/openalex";
import { safeFetch } from "@/lib/safeFetch";

import { MAX_TITLE_CANDIDATES } from "@/lib/ui/studyChoice";

export { MAX_TITLE_CANDIDATES };
export const TITLE_LOOKUP_TIMEOUT_MS = 5000;

const EUROPE_PMC_SEARCH = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";

export type TitleCandidate = { kind: "doi" | "pmid" | "pmcid"; value: string };

export type TitleDeps = {
  fetchPage?: typeof safeFetch;
  timeoutMs?: number;
};

export function candidateKey(candidate: TitleCandidate): string {
  return `${candidate.kind}:${candidate.value}`;
}

function europePmcQuery(candidate: TitleCandidate): string {
  if (candidate.kind === "doi") return `DOI:"${candidate.value}"`;
  if (candidate.kind === "pmcid") return `PMCID:${candidate.value}`;
  return `EXT_ID:${candidate.value} AND SRC:MED`;
}

async function titleFromEuropePmc(candidate: TitleCandidate, fetchPage: typeof safeFetch, timeoutMs: number): Promise<string | null> {
  const params = new URLSearchParams({
    query: europePmcQuery(candidate),
    resultType: "lite",
    format: "json",
    pageSize: "1",
  });
  const response = await fetchPage(`${EUROPE_PMC_SEARCH}?${params.toString()}`, { accept: ["json"], timeoutMs });
  const parsed = JSON.parse(response.body) as { resultList?: { result?: Array<{ title?: string }> } };
  const title = parsed.resultList?.result?.[0]?.title?.trim();
  return title ? title.replace(/\.$/, "") : null;
}

async function titleFor(candidate: TitleCandidate, deps: Required<TitleDeps>): Promise<string | null> {
  try {
    const found = await titleFromEuropePmc(candidate, deps.fetchPage, deps.timeoutMs);
    if (found) return found;
  } catch {
    if (candidate.kind !== "doi") return null;
  }
  if (candidate.kind !== "doi") return null;
  try {
    const record = await lookupOpenAlex(candidate.value, { fetchPage: deps.fetchPage, timeoutMs: deps.timeoutMs });
    const title = record?.title?.trim();
    return title ? title.replace(/\.$/, "") : null;
  } catch {
    return null;
  }
}

export async function lookupCandidateTitles(
  candidates: TitleCandidate[],
  deps: TitleDeps = {},
): Promise<Map<string, string>> {
  const resolved: Required<TitleDeps> = {
    fetchPage: deps.fetchPage ?? safeFetch,
    timeoutMs: deps.timeoutMs ?? TITLE_LOOKUP_TIMEOUT_MS,
  };
  const limited = candidates.slice(0, MAX_TITLE_CANDIDATES);
  const titles = await Promise.all(limited.map((candidate) => titleFor(candidate, resolved)));
  const map = new Map<string, string>();
  limited.forEach((candidate, index) => {
    const title = titles[index];
    if (title) map.set(candidateKey(candidate), title);
  });
  return map;
}
