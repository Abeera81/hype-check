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

const NOUN_FOLLOWERS = new Set(["of"]);

function escapePattern(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isNounUseOfCause(text: string, start: number, end: number): boolean {
  const before = /([\p{L}']+)\s+$/u.exec(text.slice(0, start));
  if (before && NOUN_PRECEDERS.has(before[1].toLowerCase())) return true;
  const after = /^\s+([\p{L}']+)/u.exec(text.slice(end));
  return after !== null && NOUN_FOLLOWERS.has(after[1].toLowerCase());
}

function shouldMark(text: string, start: number, matched: string): boolean {
  const lowered = matched.toLowerCase();
  if (lowered !== "cause" && lowered !== "causes") return true;
  return !isNounUseOfCause(text, start, start + matched.length);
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
