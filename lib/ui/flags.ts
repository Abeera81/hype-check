import type { ExtendedFlag } from "@/lib/analysisSchemas";
import type { Quote } from "@/lib/schemas";

export type FlagType = ExtendedFlag["type"];

export const SHORT_FLAG_TITLES: Record<FlagType, string> = {
  causal_from_observational: "Causal wording",
  animal_to_human: "Animal result as human",
  dropped_hedge: "Caution dropped",
  advice_not_in_paper: "Advice not in study",
  sample_size_omitted: "Small sample not mentioned",
  model_result_as_real_world: "Model result as fact",
  size_not_found: "Size not found in paper",
};

export type MergedFlag = {
  types: FlagType[];
  title: string;
  explanation: string;
  evidence: Quote[];
};

const MERGE_PARTNER: Partial<Record<FlagType, FlagType>> = {
  causal_from_observational: "dropped_hedge",
  model_result_as_real_world: "dropped_hedge",
};

function dedupe(quotes: Quote[]): Quote[] {
  const seen = new Set<string>();
  const kept: Quote[] = [];
  for (const quote of quotes) {
    const key = `${quote.source}:${quote.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(quote);
  }
  return kept;
}

function lowerFirst(text: string): string {
  return text.length === 0 ? text : `${text[0].toLowerCase()}${text.slice(1)}`;
}

export function mergeFlags(flags: ExtendedFlag[]): MergedFlag[] {
  const used = new Set<number>();
  const merged: MergedFlag[] = [];

  flags.forEach((flag, index) => {
    if (used.has(index)) return;
    const partnerType = MERGE_PARTNER[flag.type];
    const partnerIndex = partnerType
      ? flags.findIndex((other, otherIndex) => otherIndex !== index && !used.has(otherIndex) && other.type === partnerType)
      : -1;
    used.add(index);
    if (partnerIndex >= 0) {
      const partner = flags[partnerIndex];
      used.add(partnerIndex);
      merged.push({
        types: [flag.type, partner.type],
        title: `${SHORT_FLAG_TITLES[flag.type]}, ${lowerFirst(SHORT_FLAG_TITLES[partner.type])}`,
        explanation: `${flag.explanation} ${partner.explanation}`,
        evidence: dedupe([...flag.evidence, ...partner.evidence]),
      });
      return;
    }
    merged.push({
      types: [flag.type],
      title: SHORT_FLAG_TITLES[flag.type],
      explanation: flag.explanation,
      evidence: dedupe(flag.evidence),
    });
  });

  return merged;
}
