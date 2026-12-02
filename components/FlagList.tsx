import type { ExtendedFlag } from "@/lib/analysisSchemas";
import { mergeFlags } from "@/lib/ui/flags";
import { QuoteDisclosure } from "./QuoteDisclosure";

export function FlagList({ flags }: { flags: ExtendedFlag[] }) {
  const merged = mergeFlags(flags);
  if (merged.length === 0) return null;
  return (
    <ul className="mt-4 space-y-2" aria-label="Flags">
      {merged.map((flag) => (
        <li key={flag.types.join("+")} data-flag={flag.types.join(" ")} className="record-alt px-3 py-2">
          <p className="label-mono font-medium text-red-ink">
            <span aria-hidden="true">⚑ </span>
            {flag.title}
          </p>
          <p className="mt-1 text-[0.95rem] leading-snug">{flag.explanation}</p>
          <QuoteDisclosure summary="Show the evidence" quotes={flag.evidence} />
        </li>
      ))}
    </ul>
  );
}
