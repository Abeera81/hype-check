import { statesNullFinding } from "./nullFinding";
import type { AnalysisClaim, FullAnalysis } from "@/lib/analysisSchemas";

export type LabelKind = AnalysisClaim["label"];

export const LABEL_WORDS: Record<LabelKind, string> = {
  exaggerates: "Overstates",
  matches: "Matches",
  downplays: "Understates",
  unpaired: "Not matched",
  advice: "Advice",
};

export function gapSize(claim: AnalysisClaim): number {
  if (claim.articleStrength === null || claim.paperStrength === null) return 0;
  return claim.articleStrength - claim.paperStrength;
}

export function isNullFinding(claim: AnalysisClaim): boolean {
  return claim.paperStrength === 0 && claim.paperSentence !== null && statesNullFinding(claim.paperSentence.text);
}

export function isWeakMatch(claim: AnalysisClaim): boolean {
  return claim.paperStrength === 0 && !isNullFinding(claim);
}

export function claimTier(claim: AnalysisClaim): 0 | 1 | 2 {
  if (isWeakMatch(claim)) return 2;
  return isNullFinding(claim) ? 1 : 0;
}

export const WEAK_MATCH_NOTE =
  "Weak match: the closest sentence we found in the paper doesn't directly address this claim.";

export type GroupedClaims = {
  compared: AnalysisClaim[];
  advice: AnalysisClaim[];
  unpaired: AnalysisClaim[];
};

const LABEL_ORDER: Record<LabelKind, number> = {
  exaggerates: 0,
  matches: 1,
  downplays: 2,
  unpaired: 3,
  advice: 4,
};

export function groupClaims(claims: AnalysisClaim[]): GroupedClaims {
  const position = new Map(claims.map((claim, index) => [claim.id, index]));
  const compared = claims
    .filter((claim) => claim.label === "exaggerates" || claim.label === "matches" || claim.label === "downplays")
    .sort(
      (a, b) =>
        claimTier(a) - claimTier(b) ||
        LABEL_ORDER[a.label] - LABEL_ORDER[b.label] ||
        gapSize(b) * (a.label === "downplays" ? -1 : 1) - gapSize(a) * (a.label === "downplays" ? -1 : 1) ||
        (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0),
    );
  return {
    compared,
    advice: claims.filter((claim) => claim.label === "advice"),
    unpaired: claims.filter((claim) => claim.label === "unpaired"),
  };
}

export function summarizeClaims(claims: AnalysisClaim[]): string {
  if (claims.length === 0) return "No claims about the findings could be picked out of this article.";
  const count = (label: LabelKind) => claims.filter((claim) => claim.label === label).length;
  const adviceMissing = claims.filter((claim) => claim.label === "advice" && claim.context === null).length;
  const adviceCovered = claims.filter((claim) => claim.label === "advice" && claim.context !== null).length;
  const parts: string[] = [];
  const add = (n: number, singular: string, plural: string) => {
    if (n > 0) parts.push(`${n} ${n === 1 ? singular : plural}`);
  };
  add(count("exaggerates"), "overstates the study", "overstate the study");
  add(count("matches"), "matches it", "match it");
  add(count("downplays"), "understates it", "understate it");
  add(adviceMissing, "gives advice the study doesn't", "give advice the study doesn't");
  add(adviceCovered, "gives advice with some support in the paper", "give advice with some support in the paper");
  add(count("unpaired"), "couldn't be matched to the paper", "couldn't be matched to the paper");
  const total = claims.length;
  return `${total} ${total === 1 ? "claim" : "claims"} checked: ${parts.join(", ")}.`;
}

export function claimsForFlag(result: FullAnalysis, claimId: string | null) {
  return result.flags.filter((flag) => flag.claimId === claimId);
}

export const FLAG_TITLES: Record<FullAnalysis["flags"][number]["type"], string> = {
  causal_from_observational: "Causal wording for an observational study",
  animal_to_human: "Animal or cell result presented as human",
  dropped_hedge: "Caution dropped",
  advice_not_in_paper: "Advice the study doesn't make",
  sample_size_omitted: "Small study, size not mentioned",
  model_result_as_real_world: "Model result presented as observed fact",
  size_not_found: "Size not found in paper",
};

export type CounterBox = { key: string; label: string; count: number; tone: LabelKind };

export function countClaims(claims: AnalysisClaim[]): CounterBox[] {
  const count = (label: LabelKind) => claims.filter((claim) => claim.label === label).length;
  const adviceMissing = claims.filter((claim) => claim.label === "advice" && claim.context === null).length;
  const adviceCovered = claims.filter((claim) => claim.label === "advice" && claim.context !== null).length;
  const boxes: CounterBox[] = [
    { key: "exaggerates", label: "Overstates", count: count("exaggerates"), tone: "exaggerates" },
    { key: "matches", label: "Matches", count: count("matches"), tone: "matches" },
    { key: "downplays", label: "Understates", count: count("downplays"), tone: "downplays" },
    { key: "advice-missing", label: "Advice not in study", count: adviceMissing, tone: "advice" },
    { key: "advice-covered", label: "Advice with support", count: adviceCovered, tone: "advice" },
    { key: "unpaired", label: "Not found", count: count("unpaired"), tone: "unpaired" },
  ];
  return boxes.filter((box) => box.count > 0);
}

export const MIN_QUOTE_PAPER_STRENGTH = 1;

export function topClaim(claims: AnalysisClaim[]): AnalysisClaim | null {
  const qualifying = groupClaims(claims).compared.find(
    (claim) =>
      claim.label === "exaggerates" &&
      claim.paperStrength !== null &&
      claim.paperStrength >= MIN_QUOTE_PAPER_STRENGTH,
  );
  return qualifying ?? null;
}
