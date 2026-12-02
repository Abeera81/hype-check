import { LABEL_WORDS, type LabelKind } from "@/lib/ui/claims";

const INK: Record<LabelKind, string> = {
  exaggerates: "text-red-ink border-red-ink",
  matches: "text-green-ink border-green-ink",
  downplays: "text-blue-ink border-blue-ink",
  unpaired: "text-muted border-muted",
  advice: "text-muted border-muted",
};

const SYMBOLS: Record<LabelKind, string> = {
  exaggerates: "▲",
  matches: "＝",
  downplays: "▼",
  unpaired: "?",
  advice: "•",
};

export function LabelPill({ label }: { label: LabelKind }) {
  return (
    <span
      data-label={label}
      className={`label-mono inline-flex items-center gap-1.5 border px-2.5 py-0.5 font-medium ${INK[label]}`}
    >
      <span aria-hidden="true">{SYMBOLS[label]}</span>
      {LABEL_WORDS[label]}
    </span>
  );
}

export const LABEL_WORD_COLOR: Record<LabelKind, string> = {
  exaggerates: "text-red",
  matches: "text-green-ink",
  downplays: "text-blue-ink",
  unpaired: "text-muted",
  advice: "text-muted",
};
