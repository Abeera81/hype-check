import { highlightSegments } from "@/lib/ui/highlight";

export function Highlighted({
  text,
  words,
  tone = "article",
}: {
  text: string;
  words: string[];
  tone?: "article" | "paper";
}) {
  const className = tone === "article" ? "hl-article" : "hl-paper";
  return (
    <>
      {highlightSegments(text, words).map((segment, index) =>
        segment.marked ? (
          <mark key={index} className={className}>
            {segment.text}
          </mark>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  );
}
