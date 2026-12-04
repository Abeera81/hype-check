const VERBS = String.raw`(?:predict|increase|lead|affect|change|differ|reduce|cause|improve|result|associate)\w*`;
const AUX = String.raw`(?:did|does|do|was|were|is|are|could|can|would)`;

const NULL_FINDING_PATTERNS: RegExp[] = [
  new RegExp(
    String.raw`\bno\s+(?:[\p{L}-]+\s+){0,3}?(?:associations?|evidence|relationships?|links?|effects?|differences?|correlations?|increases?|changes?)\b`,
    "iu",
  ),
  new RegExp(String.raw`\bno\s+(?:statistically\s+)?significant\b`, "iu"),
  new RegExp(String.raw`\bnot\s+(?:statistically\s+)?(?:significantly\s+)?(?:associated|related|linked|correlated)\b`, "iu"),
  new RegExp(String.raw`\b${AUX}\s+not\s+(?:significantly\s+)?${VERBS}`, "iu"),
  new RegExp(String.raw`\b${AUX}n['’]t\s+(?:significantly\s+)?${VERBS}`, "iu"),
  new RegExp(String.raw`\bnot\s+(?:statistically\s+)?significant`, "iu"),
  new RegExp(String.raw`\bnon-?significant\b`, "iu"),
  new RegExp(String.raw`\bfailed to (?:find|show|detect|predict)\b`, "iu"),
];

export function statesNullFinding(sentence: string): boolean {
  return NULL_FINDING_PATTERNS.some((pattern) => pattern.test(sentence));
}
