import { LABEL_WORDS, type LabelKind } from "@/lib/ui/claims";

const STYLES: Record<LabelKind, string> = {
  exaggerates: "bg-exag-bg text-exag-ink border-exag-line",
  matches: "bg-match-bg text-match-ink border-match-line",
  downplays: "bg-down-bg text-down-ink border-down-line",
  unpaired: "bg-neutral-bg text-neutral-ink border-neutral-line",
  advice: "bg-neutral-bg text-neutral-ink border-neutral-line",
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
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-sm font-semibold ${STYLES[label]}`}
    >
      <span aria-hidden="true">{SYMBOLS[label]}</span>
      {LABEL_WORDS[label]}
    </span>
  );
}
