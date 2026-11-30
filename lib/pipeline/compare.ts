import type { ClaimResult, Quote, Strength } from "@/lib/schemas";
import { highlightWords } from "@/lib/text";

export type ComparisonLabel = ClaimResult["label"];

export function compareStrength(
  articleStrength: Strength | null,
  paperStrength: Strength | null,
): ComparisonLabel {
  if (articleStrength === null || paperStrength === null) return "unpaired";
  if (articleStrength > paperStrength) return "exaggerates";
  if (articleStrength < paperStrength) return "downplays";
  return "matches";
}

export type BuildClaimInput = {
  id: string;
  articleSentence: Quote;
  paperSentence: Quote | null;
  articleStrength: Strength;
  paperStrength: Strength | null;
};

export function buildClaimResult(input: BuildClaimInput): ClaimResult {
  const paperStrength = input.paperSentence ? input.paperStrength : null;
  return {
    id: input.id,
    articleSentence: input.articleSentence,
    paperSentence: input.paperSentence,
    articleStrength: input.articleStrength,
    paperStrength,
    label: compareStrength(input.articleStrength, paperStrength),
    highlight: {
      article: highlightWords(input.articleSentence.text),
      paper: input.paperSentence ? highlightWords(input.paperSentence.text) : [],
    },
  };
}
