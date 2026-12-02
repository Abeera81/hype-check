export type Segment = { text: string; marked: boolean };

function escapePattern(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
    if (start > cursor) segments.push({ text: text.slice(cursor, start), marked: false });
    segments.push({ text: match[0], marked: true });
    cursor = start + match[0].length;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), marked: false });
  return segments.length > 0 ? segments : [{ text, marked: false }];
}
