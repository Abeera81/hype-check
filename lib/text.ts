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
