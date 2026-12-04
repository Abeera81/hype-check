export type Segment = { text: string; marked: boolean };

const NOUN_PRECEDERS = new Set([
  "other",
  "others",
  "all",
  "any",
  "some",
  "of",
  "from",
  "by",
  "for",
  "in",
  "the",
  "a",
  "an",
  "these",
  "those",
  "many",
  "several",
  "various",
  "multiple",
  "most",
  "main",
  "major",
  "leading",
  "common",
  "known",
  "possible",
  "probable",
  "underlying",
  "primary",
  "root",
  "specific",
  "different",
  "same",
  "true",
  "real",
  "single",
  "one",
  "two",
  "three",
  "four",
  "five",
  "own",
]);

const SINGULAR_QUANTIFIERS = new Set(["any", "all", "every"]);

const OUTCOME_WORDS = new Set([
  "death",
  "deaths",
  "mortality",
  "disability",
  "disabilities",
  "disease",
  "diseases",
  "illness",
  "illnesses",
]);

const DETERMINERS = new Set(["the", "a", "an", "their", "his", "her", "its", "this", "that"]);

function escapePattern(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

function wordBefore(text: string, start: number): string | null {
  const match = /([\p{L}']+)\s+$/u.exec(text.slice(0, start));
  return match ? match[1].toLowerCase() : null;
}

function wordsAfter(text: string, end: number): string[] {
  const run = /^(?:\s+[\p{L}']+){1,3}/u.exec(text.slice(end))?.[0] ?? "";
  return run
    .split(/\s+/)
    .filter((word) => word.length > 0)
    .map((word) => word.toLowerCase());
}

function isNounUseOfCause(text: string, start: number, end: number, plural: boolean): boolean {
  const before = wordBefore(text, start);
  const after = wordsAfter(text, end);
  if (plural) {
    if (before !== null && NOUN_PRECEDERS.has(before)) return true;
    return after[0] === "of";
  }
  if (before !== null && SINGULAR_QUANTIFIERS.has(before)) return true;
  if (after[0] !== "of") return false;
  const target = DETERMINERS.has(after[1] ?? "") ? after[2] : after[1];
  return target !== undefined && OUTCOME_WORDS.has(target);
}

function shouldMark(text: string, start: number, matched: string): boolean {
  const lowered = matched.toLowerCase();
  if (lowered !== "cause" && lowered !== "causes") return true;
  return !isNounUseOfCause(text, start, start + matched.length, lowered === "causes");
}

export function highlightSegments(text: string, words: string[]): Segment[] {
  const usable = [...new Set(words.map((word) => word.trim()).filter((word) => word.length > 0))].sort(
    (a, b) => b.length - a.length,
  );
  if (usable.length === 0) return [{ text, marked: false }];
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}-])(?:${usable.map(escapePattern).join("|")})(?![\\p{L}\\p{N}-])`, "giu");
  const segments: Segment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (!shouldMark(text, start, match[0])) continue;
    if (start > cursor) segments.push({ text: text.slice(cursor, start), marked: false });
    segments.push({ text: match[0], marked: true });
    cursor = start + match[0].length;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), marked: false });
  return segments.length > 0 ? segments : [{ text, marked: false }];
}
