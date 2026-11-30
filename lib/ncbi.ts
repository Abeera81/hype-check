import { parseEsearchIds, parsePubmedArticle, type PubmedRecord } from "@/lib/pubmed";
import { safeFetch } from "@/lib/safeFetch";

const EUTILS_BASE = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
const TOOL_NAME = "hype-check";
const DEFAULT_MIN_INTERVAL_MS = 340;
const DEFAULT_TIMEOUT_MS = 15000;

export type NcbiLookupOptions = {
  fetchPage?: typeof safeFetch;
  email?: string;
  timeoutMs?: number;
  minIntervalMs?: number;
};

let lastRequestAt = 0;

async function waitForTurn(minIntervalMs: number): Promise<void> {
  const wait = lastRequestAt + minIntervalMs - Date.now();
  lastRequestAt = Date.now() + Math.max(0, wait);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
}

function baseParams(email: string | undefined): URLSearchParams {
  const params = new URLSearchParams({ tool: TOOL_NAME });
  const resolvedEmail = (email ?? process.env.NCBI_EMAIL ?? "").trim();
  if (resolvedEmail) params.set("email", resolvedEmail);
  return params;
}

export async function lookupPubmed(
  identifier: { kind: "doi" | "pmid"; value: string },
  options: NcbiLookupOptions = {},
): Promise<PubmedRecord | null> {
  const fetchPage = options.fetchPage ?? safeFetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;

  let pmid: string;
  if (identifier.kind === "pmid") {
    pmid = identifier.value;
  } else {
    const search = baseParams(options.email);
    search.set("db", "pubmed");
    search.set("term", `"${identifier.value}"[AID]`);
    search.set("retmode", "xml");
    await waitForTurn(minIntervalMs);
    const response = await fetchPage(`${EUTILS_BASE}/esearch.fcgi?${search.toString()}`, {
      accept: ["xml"],
      timeoutMs,
    });
    const ids = parseEsearchIds(response.body);
    if (ids.length === 0) return null;
    pmid = ids[0];
  }

  const fetchParams = baseParams(options.email);
  fetchParams.set("db", "pubmed");
  fetchParams.set("id", pmid);
  fetchParams.set("rettype", "abstract");
  fetchParams.set("retmode", "xml");
  await waitForTurn(minIntervalMs);
  const response = await fetchPage(`${EUTILS_BASE}/efetch.fcgi?${fetchParams.toString()}`, {
    accept: ["xml"],
    timeoutMs,
  });
  return parsePubmedArticle(response.body);
}
