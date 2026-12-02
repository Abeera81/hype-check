import { splitSentences } from "@/lib/text";
import type { ArticleLink } from "./ingestArticle";

export type PaperIdKind = "doi" | "pmid" | "pmcid";

export type IdentifierSource = "user" | "link" | "text";

export type PaperIdentifier = {
  kind: PaperIdKind;
  value: string;
  source: IdentifierSource;
  tier: 0 | 1 | 2 | 3;
  evidence: string;
};

export type ExtractInput = {
  paperId?: string;
  articleLinks: ArticleLink[];
  articleText: string;
};

const CONTEXT_WORDS = /\b(study|studies|published|journal|researchers?|paper|trial|findings)\b/i;

const JOURNAL_HOSTS = [
  "doi.org",
  "arxiv.org",
  "pubmed.ncbi.nlm.nih.gov",
  "ncbi.nlm.nih.gov",
  "europepmc.org",
  "nature.com",
  "sciencedirect.com",
  "thelancet.com",
  "jamanetwork.com",
  "bmj.com",
  "nejm.org",
  "springer.com",
  "wiley.com",
  "cell.com",
  "plos.org",
  "biomedcentral.com",
  "frontiersin.org",
  "mdpi.com",
  "oup.com",
  "science.org",
  "pnas.org",
  "tandfonline.com",
  "sagepub.com",
  "cambridge.org",
  "acpjournals.org",
  "ahajournals.org",
  "diabetesjournals.org",
  "elifesciences.org",
];

const DOI_PATTERN = /\b10\.\d{4,9}\/[^\s"'<>]+/gi;
const PMCID_PATTERN = /\bPMC(\d{4,9})\b/gi;
const PUBMED_URL_PATTERNS = [
  /pubmed\.ncbi\.nlm\.nih\.gov\/(\d{1,9})/gi,
  /ncbi\.nlm\.nih\.gov\/pubmed\/(\d{1,9})/gi,
  /europepmc\.org\/(?:abstract|article)\/med\/(\d{1,9})/gi,
];
const ARXIV_URL_PATTERN = /arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5})(?:v\d+)?/gi;
const ARXIV_TEXT_PATTERN = /\barxiv\b[^\d\n]{0,20}(\d{4}\.\d{4,5})(?:v\d+)?\b/gi;
const ARXIV_BARE_PATTERN = /^(?:arxiv:?\s*)?(\d{4}\.\d{4,5})(?:v\d+)?$/i;

export function arxivDoi(id: string): string {
  return `10.48550/arxiv.${id}`;
}

const PMID_TEXT_PATTERN = /\bPMID:?\s*(\d{5,9})\b/gi;

function stripUnbalancedTrailing(candidate: string): string {
  let value = candidate;
  for (;;) {
    const last = value[value.length - 1];
    if (last === undefined) return value;
    if (/[.,;:'"\]}>]/.test(last)) {
      value = value.slice(0, -1);
    } else if (last === ")") {
      const opens = (value.match(/\(/g) ?? []).length;
      const closes = (value.match(/\)/g) ?? []).length;
      if (closes > opens) value = value.slice(0, -1);
      else return value;
    } else {
      return value;
    }
  }
}

export function normalizeDoi(raw: string): string | null {
  let value = raw.trim();
  try {
    value = decodeURIComponent(value);
  } catch {
    value = raw.trim();
  }
  value = value.replace(/^doi:\s*/i, "").replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");
  const match = value.match(/10\.\d{4,9}\/\S+/i);
  if (!match) return null;
  const cleaned = stripUnbalancedTrailing(match[0]);
  const lowered = cleaned.toLowerCase();
  if (!/^10\.\d{4,9}\/.+/.test(lowered)) return null;
  return lowered.startsWith("10.48550/arxiv.") ? lowered.replace(/v\d+$/, "") : lowered;
}

type RawFind = { kind: PaperIdKind; value: string };

function findInString(text: string, isHref: boolean): RawFind[] {
  const finds: RawFind[] = [];
  let subject = isHref ? text.split("#")[0] : text;
  if (isHref) {
    try {
      subject = decodeURIComponent(subject);
    } catch {
      subject = text.split("#")[0];
    }
  }
  for (const match of subject.matchAll(DOI_PATTERN)) {
    let candidate = match[0];
    if (isHref) candidate = candidate.split("?")[0];
    const doi = normalizeDoi(candidate);
    if (doi) finds.push({ kind: "doi", value: doi });
  }
  for (const pattern of [ARXIV_URL_PATTERN, ARXIV_TEXT_PATTERN]) {
    for (const match of subject.matchAll(pattern)) {
      finds.push({ kind: "doi", value: arxivDoi(match[1]) });
    }
  }
  for (const pattern of PUBMED_URL_PATTERNS) {
    for (const match of subject.matchAll(pattern)) {
      finds.push({ kind: "pmid", value: match[1] });
    }
  }
  for (const match of subject.matchAll(PMCID_PATTERN)) {
    finds.push({ kind: "pmcid", value: `PMC${match[1]}` });
  }
  if (!isHref) {
    for (const match of subject.matchAll(PMID_TEXT_PATTERN)) {
      finds.push({ kind: "pmid", value: match[1] });
    }
  }
  return finds;
}

function hostOf(href: string): string {
  try {
    return new URL(href).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function isJournalHost(hostname: string): boolean {
  return JOURNAL_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

export function parseExplicitId(raw: string): { kind: PaperIdKind; value: string } | null {
  const input = raw.trim();
  if (input === "") return null;
  const doi = normalizeDoi(input);
  if (doi) return { kind: "doi", value: doi };
  const arxivUrl = new RegExp(ARXIV_URL_PATTERN.source, "i").exec(input);
  if (arxivUrl) return { kind: "doi", value: arxivDoi(arxivUrl[1]) };
  const arxivBare = ARXIV_BARE_PATTERN.exec(input);
  if (arxivBare) return { kind: "doi", value: arxivDoi(arxivBare[1]) };
  const pmc = input.match(/PMC(\d{4,9})/i);
  if (pmc) return { kind: "pmcid", value: `PMC${pmc[1]}` };
  for (const pattern of PUBMED_URL_PATTERNS) {
    pattern.lastIndex = 0;
    const match = pattern.exec(input);
    if (match) return { kind: "pmid", value: match[1] };
  }
  const pmid = input.match(/^(?:pmid:?\s*)?(\d{1,9})$/i);
  if (pmid) return { kind: "pmid", value: pmid[1] };
  return null;
}

export function extractIdentifiers(input: ExtractInput): PaperIdentifier[] {
  type Scored = PaperIdentifier & { position: number };
  const found = new Map<string, Scored>();
  let position = 0;

  const add = (candidate: Omit<Scored, "position">) => {
    const key = `${candidate.kind}:${candidate.value}`;
    const existing = found.get(key);
    if (existing && existing.tier <= candidate.tier) return;
    found.set(key, { ...candidate, position: existing ? existing.position : position++ });
  };

  if (input.paperId) {
    const explicit = parseExplicitId(input.paperId);
    if (explicit) {
      add({ ...explicit, source: "user", tier: 0, evidence: input.paperId.trim() });
    }
  }

  for (const link of input.articleLinks) {
    const finds = [...findInString(link.href, true), ...findInString(link.text, false)];
    if (finds.length === 0) continue;
    const hasContext = CONTEXT_WORDS.test(`${link.text} ${link.context}`);
    const journalHost = isJournalHost(hostOf(link.href));
    const tier = hasContext ? 1 : journalHost ? 2 : 3;
    for (const find of finds) {
      add({
        ...find,
        source: "link",
        tier,
        evidence: link.context || link.text || link.href,
      });
    }
  }

  for (const sentence of splitSentences(input.articleText)) {
    const finds = findInString(sentence.text, false);
    if (finds.length === 0) continue;
    const tier = CONTEXT_WORDS.test(sentence.text) ? 1 : 3;
    for (const find of finds) {
      add({ ...find, source: "text", tier, evidence: sentence.text });
    }
  }

  return Array.from(found.values())
    .sort((a, b) => a.tier - b.tier || a.position - b.position)
    .map((entry) => ({
      kind: entry.kind,
      value: entry.value,
      source: entry.source,
      tier: entry.tier,
      evidence: entry.evidence,
    }));
}
