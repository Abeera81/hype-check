import type { ExtendedFlag } from "@/lib/analysisSchemas";
import { FLAG_TITLES } from "@/lib/ui/claims";
import { QuoteDisclosure } from "./QuoteDisclosure";

export function FlagList({ flags }: { flags: ExtendedFlag[] }) {
  if (flags.length === 0) return null;
  return (
    <ul className="mt-3 space-y-2" aria-label="Flags">
      {flags.map((flag, index) => (
        <li key={`${flag.type}-${index}`} data-flag={flag.type} className="rounded border border-rule bg-paper px-3 py-2">
          <p className="text-sm">
            <span aria-hidden="true">⚑ </span>
            <strong>{FLAG_TITLES[flag.type]}.</strong> {flag.explanation}
          </p>
          <QuoteDisclosure summary="Show the evidence" quotes={flag.evidence} />
        </li>
      ))}
    </ul>
  );
}
