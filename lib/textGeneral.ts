import {
  buildBm25Query,
  contentTokens,
  hypeMatches,
  isUncertainFraming,
  normalize,
  stem,
  wordTokens,
  type Bm25Query,
} from "@/lib/text";

const NEGATION_BEFORE = String.raw`(?<!\b(?:not|never|cannot|can't|don't|doesn't|didn't|won't|couldn't|nor)\s)`;

const GENERAL_HYPE_PATTERNS: RegExp[] = [
  /\bbreakthroughs?\b/i,
  /\brevolution(?:ary|ise|ises|ised|ising|ize|izes|ized|izing)\b/i,
  /\bgame[\s-]?chang(?:er|ers|ing)\b/i,
  new RegExp(NEGATION_BEFORE + String.raw`\bprov(?:e|es|ed|en|ing)\b`, "i"),
  new RegExp(NEGATION_BEFORE + String.raw`\bconfirm(?:s|ed|ing)?\b`, "i"),
  new RegExp(NEGATION_BEFORE + String.raw`\bsolv(?:e|es|ed|ing)\b`, "i"),
  /\bwill\s+end\b/i,
  /\brewrit(?:e|es|ing)\b|\brewrote\b/i,
  /\boverturn(?:s|ed|ing)?\b/i,
  /\bfinally\s+(?:explains?|explained|reveals?|revealed|solves?|solved|answers?|answered)\b/i,
  /\bcould\s+change\s+everything\b/i,
  /\bscientists\s+(?:discover(?:s|ed)?|find|found)\b/i,
  /\bthe\s+answer\s+to\b/i,
];

export function generalHypeMatches(sentence: string): string[] {
  const text = normalize(sentence);
  if (isUncertainFraming(text)) return [];
  const found: string[] = [];
  for (const pattern of GENERAL_HYPE_PATTERNS) {
    const match = pattern.exec(text);
    if (match) found.push(match[0].toLowerCase());
  }
  return found;
}

export function allHypeMatches(sentence: string): string[] {
  return [...new Set([...hypeMatches(sentence), ...generalHypeMatches(sentence)])];
}

export function matchesAnyHypeLexicon(sentence: string): boolean {
  return allHypeMatches(sentence).length > 0;
}

export const GENERAL_SYNONYM_GROUPS: string[][] = [
  ["global warming", "climate change", "temperature rise", "rising temperatures", "climate crisis", "warming"],
  ["emissions", "co2", "carbon dioxide", "greenhouse gases", "greenhouse gas", "carbon emissions"],
  ["students", "learners", "pupils", "schoolchildren"],
  ["productivity", "performance", "output", "efficiency"],
  ["artificial intelligence", "ai", "machine learning", "model", "models", "language model", "neural network"],
  ["social media", "online platforms", "apps", "social networks", "facebook", "instagram", "tiktok"],
  ["anxiety", "stress", "wellbeing", "well-being", "mental health", "distress"],
  ["screen time", "device use", "smartphone use", "phone use", "screens"],
  ["sleep", "rest", "sleeping"],
  ["income", "earnings", "wages", "salary", "pay"],
  ["biodiversity", "species", "wildlife", "extinction", "ecosystem", "ecosystems"],
  ["renewable", "renewables", "solar", "wind power", "clean energy"],
  ["sea level", "sea levels", "ocean rise", "coastal flooding"],
  ["economy", "economic growth", "gdp", "economic output"],
  ["teachers", "teaching", "instruction", "classroom", "school"],
  ["employment", "jobs", "unemployment", "labor", "labour", "workers"],
  ["memory", "recall", "remembering", "retention"],
  ["bias", "discrimination", "prejudice", "inequality"],
  ["energy consumption", "energy use", "electricity demand"],
];

type PhraseEntry = { tokens: string[]; groupIndex: number };

const GENERAL_PHRASES: PhraseEntry[] = GENERAL_SYNONYM_GROUPS.flatMap((group, groupIndex) =>
  group.map((phrase) => ({ tokens: wordTokens(phrase), groupIndex })),
);

const EXPANSION_WEIGHT = 0.5;

function containsPhrase(tokens: string[], phrase: string[]): boolean {
  if (phrase.length === 0) return false;
  for (let start = 0; start + phrase.length <= tokens.length; start++) {
    if (phrase.every((token, offset) => tokens[start + offset] === token)) return true;
  }
  return false;
}

export function generalExpansionTokens(tokens: string[]): string[] {
  const triggered = new Set<number>();
  for (const entry of GENERAL_PHRASES) {
    if (containsPhrase(tokens, entry.tokens)) triggered.add(entry.groupIndex);
  }
  const expanded: string[] = [];
  for (const entry of GENERAL_PHRASES) {
    if (triggered.has(entry.groupIndex)) expanded.push(...entry.tokens);
  }
  return expanded;
}

export function buildGeneralBm25Query(text: string, options: { expand?: boolean } = {}): Bm25Query {
  const query = buildBm25Query(text, options);
  if (!(options.expand ?? true)) return query;
  const extra = new Set(contentTokens(generalExpansionTokens(wordTokens(text)).join(" ")));
  for (const token of extra) {
    const key = stem(token);
    if (!query.has(key)) query.set(key, EXPANSION_WEIGHT);
  }
  return query;
}
