export type Sentence = {
  index: number;
  text: string;
  start: number;
  end: number;
};

export function normalize(text: string): string {
  return text
    .replace(/[­​‌‍⁠]/g, "")
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/…/g, "...")
    .replace(/\s+/g, " ")
    .trim();
}

const NEGATION_BEFORE =
  "(?<!\\b(?:not|never|cannot|can't|don't|doesn't|didn't|won't|couldn't|nor)\\s)";

const HYPE_PATTERNS: RegExp[] = [
  /\bprotect(?:s|ed|ing)?\b/i,
  /\bprevent(?:s|ed|ing)?\b/i,
  /\bcur(?:e|es|ed|ing)\b/i,
  /\bcut(?:s|ting)?\s+(?:\w+\s+){0,2}(?:risk|chance|chances|odds|mortality|deaths?)\b/i,
  /\bslash(?:es|ed|ing)?\b/i,
  /\b(?:reduc(?:e|es|ed|ing)|lower(?:s|ed|ing)?)\s+(?:your|the|their|his|her|its)\s+(?:risk|chance|chances|odds)\b/i,
  /\bboost(?:s|ed|ing)?\b/i,
  new RegExp(`${NEGATION_BEFORE}\\bprov(?:e|es|ed|en|ing)\\b`, "i"),
  /\bgood\s+for\b/i,
  /\bthe\s+secret\s+(?:to|of)\b/i,
  /\blinked\s+to\s+(?:a\s+)?(?:longer\b|longevity\b|living\s+longer\b)/i,
  /\badd(?:s|ed|ing)?\s+(?:\w+\s+){0,2}years?\s+to\s+(?:your|their|his|her|a|the)\s+(?:life|lives|lifespan)\b/i,
  /\badds?\s+years\b/i,
  /\bward(?:s|ed|ing)?\s+off\b/i,
  /\b(?:is|are|was|were)\s+(?:the\s+)?key\s+to\b/i,
  /\b(?:live|lives|living)\s+longer\b/i,
];

export function hypeMatches(sentence: string): string[] {
  const text = normalize(sentence);
  const found: string[] = [];
  for (const pattern of HYPE_PATTERNS) {
    const match = pattern.exec(text);
    if (match) found.push(match[0].toLowerCase());
  }
  return found;
}

export function matchesHypeLexicon(sentence: string): boolean {
  return hypeMatches(sentence).length > 0;
}

const NUMBER_RUN = /\d[\d.,    ]*\d|\d/g;
const GROUPED_NUMBER = /^\d{1,3}(?:[.,    ]\d{3})+$/;
const MAGNITUDE_WORD = /^\s*(?:million|billion|trillion|thousand|hundred|k\b)/i;

export function extractIntegers(text: string): Set<number> {
  const found = new Set<number>();
  for (const run of text.matchAll(NUMBER_RUN)) {
    const token = run[0];
    const after = text.slice(run.index + token.length);
    if (after.startsWith("%") || MAGNITUDE_WORD.test(after)) continue;
    if (GROUPED_NUMBER.test(token)) {
      found.add(Number(token.replace(/\D/g, "")));
      continue;
    }
    for (const piece of token.split(/[,    ]/)) {
      if (/^\d+$/.test(piece)) found.add(Number(piece));
    }
  }
  return found;
}

export function containsInteger(text: string, value: number): boolean {
  return extractIntegers(text).has(value);
}

const GENERAL_ABBREVIATIONS = new Set([
  "e.g",
  "i.e",
  "al",
  "dr",
  "mr",
  "mrs",
  "ms",
  "prof",
  "fig",
  "figs",
  "vs",
  "approx",
  "eq",
  "eqs",
  "ref",
  "refs",
  "vol",
  "pp",
  "cf",
  "st",
  "inc",
  "ltd",
  "jr",
  "sr",
  "dept",
  "est",
  "resp",
  "viz",
  "ibid",
  "ed",
  "eds",
]);

const NUMBER_ABBREVIATIONS = new Set(["no", "nos"]);

const SENTENCE_STARTERS = /[\p{Lu}\p{N}"'“‘(\[]/u;
const BULLET_MARKER = /^(?:[-•*·▪●–—]|\d{1,2}[.)])\s+/;
const TERMINATOR = /([.!?]+)(["'”’)\]]*)(?=\s)/g;
const NEXT_CHARACTER = /\s+(\S)/y;
const LOOKBEHIND = 48;

function endsWithAbbreviation(before: string, nextChar: string): boolean {
  const word = before.match(/([A-Za-z][A-Za-z.]*)$/)?.[1];
  if (!word) return false;
  const lower = word.toLowerCase();
  if (GENERAL_ABBREVIATIONS.has(lower)) return true;
  if (NUMBER_ABBREVIATIONS.has(lower) && /\d/.test(nextChar)) return true;
  if (word.length >= 3 && /^(?:[a-z]\.)+[a-z]$/i.test(word)) return true;
  if (/^[A-Z]$/.test(word)) {
    const previousWord = before.slice(0, before.length - 1).match(/([A-Za-z]+)\s+$/)?.[1];
    return previousWord !== undefined && /^[A-Z]/.test(previousWord);
  }
  return false;
}

function splitLine(line: string, lineOffset: number, sentences: Sentence[]): void {
  const emit = (from: number, to: number) => {
    const raw = line.slice(from, to);
    const leading = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (trimmed.length === 0) return;
    const start = lineOffset + from + leading;
    sentences.push({
      index: sentences.length,
      text: trimmed,
      start,
      end: start + trimmed.length,
    });
  };

  let segmentStart = 0;
  TERMINATOR.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TERMINATOR.exec(line)) !== null) {
    const endIndex = match.index + match[0].length;
    NEXT_CHARACTER.lastIndex = endIndex;
    const following = NEXT_CHARACTER.exec(line);
    if (!following || !SENTENCE_STARTERS.test(following[1])) continue;
    const before = line.slice(Math.max(0, match.index - LOOKBEHIND), match.index);
    if (match[1] === "." && endsWithAbbreviation(before, following[1])) {
      continue;
    }
    emit(segmentStart, endIndex);
    segmentStart = endIndex;
  }
  emit(segmentStart, line.length);
}

export function splitSentences(text: string): Sentence[] {
  const sentences: Sentence[] = [];
  const linePattern = /[^\r\n]+/g;
  let lineMatch: RegExpExecArray | null;
  while ((lineMatch = linePattern.exec(text)) !== null) {
    const rawLine = lineMatch[0];
    const bullet = rawLine.match(/^\s*/)?.[0].length ?? 0;
    const afterIndent = rawLine.slice(bullet);
    const marker = afterIndent.match(BULLET_MARKER)?.[0].length ?? 0;
    const skipped = bullet + marker;
    splitLine(rawLine.slice(skipped), lineMatch.index + skipped, sentences);
  }
  return sentences;
}
