import type { AnalysisClaim } from "@/lib/analysisSchemas";
import { countClaims } from "@/lib/ui/claims";
import { LABEL_WORD_COLOR } from "./LabelPill";

export function CounterRow({ claims }: { claims: AnalysisClaim[] }) {
  const boxes = countClaims(claims);
  if (boxes.length === 0) return null;
  return (
    <ul data-testid="counter-row" aria-label="Claim counts" className="flex flex-wrap gap-3">
      {boxes.map((box) => (
        <li
          key={box.key}
          data-counter={box.key}
          className="record min-w-[8.5rem] flex-1 px-4 py-3 shadow-[3px_3px_0_var(--card-alt),3px_3px_0_1px_var(--ink)]"
        >
          <p className={`font-display text-5xl leading-none ${LABEL_WORD_COLOR[box.tone]}`}>{box.count}</p>
          <p className="label-mono mt-2 text-ink">{box.label}</p>
        </li>
      ))}
    </ul>
  );
}
