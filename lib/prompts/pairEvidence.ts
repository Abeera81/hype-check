import { z } from "zod";
import { dataBlock, numberedLine, UNTRUSTED_DATA_RULE } from "./shared";

export const pairOutputSchema = z.object({
  pairs: z.array(
    z.object({
      claim: z.number().int().min(0).max(1000),
      best: z.number().int().min(0).max(100000).nullable(),
    }),
  ),
});

export type PairOutput = z.infer<typeof pairOutputSchema>;

export type PromptPairClaim = {
  claim: number;
  text: string;
  candidates: Array<{ id: number; text: string }>;
};

export function buildPairSystem(): string {
  return [
    "You match claims from a health-science news article to sentences from the scientific paper they report on. You only choose; you never write or rephrase text.",
    UNTRUSTED_DATA_RULE,
    "You receive numbered claims inside an <article_data> block. For each claim you also receive a short list of candidate paper sentences inside a <paper_data> block, each with its own number in square brackets.",
    "For each claim, return the number of the one candidate sentence that reports the same finding: the same exposure or treatment, the same outcome, and the same direction of effect. Choose the sentence that states the result itself, not one that only mentions the same topic or describes the study method.",
    "If no candidate actually reports the same finding, return null for that claim. Returning null is correct and expected when nothing matches.",
    "Return one entry per claim, using the claim number given. Use only candidate numbers listed under that claim. Never invent a number.",
  ].join("\n");
}

export function buildPairUser(claims: PromptPairClaim[]): string {
  const claimLines = claims.map((claim) => numberedLine(claim.claim, claim.text));
  const candidateLines: string[] = [];
  for (const claim of claims) {
    candidateLines.push(`## Candidates for claim ${claim.claim}`);
    for (const candidate of claim.candidates) {
      candidateLines.push(numberedLine(candidate.id, candidate.text));
    }
  }
  return [
    "Match each claim to the candidate sentence that reports the same finding, or null.",
    dataBlock("article_data", claimLines.join("\n")),
    dataBlock("paper_data", candidateLines.join("\n")),
    "Respond with JSON only.",
  ].join("\n\n");
}
