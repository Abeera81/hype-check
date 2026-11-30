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
    "You receive numbered claims inside an <article_data> block. For each claim you also receive a list of candidate paper sentences inside a <paper_data> block, each with its own number in square brackets.",
    "For each claim, return the number of the candidate sentence where THIS study reports its finding about the same outcome, even if the wording differs. Example: a claim about 'dying early' matches a sentence reporting 'all-cause mortality'; a claim about 'a sharper mind' matches a sentence reporting 'cognitive decline'. Prefer the sentence that states the result itself over one that only names the topic or describes the method.",
    "Never pick a sentence about previous or earlier studies, general background, or what the study set out to do. Those do not report this study's result.",
    "Return null only if no candidate reports this study's result on that outcome. Do not return null just because the wording is different.",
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
    "Match each claim to the candidate sentence that reports this study's finding on the same outcome, or null.",
    dataBlock("article_data", claimLines.join("\n")),
    dataBlock("paper_data", candidateLines.join("\n")),
    "Respond with JSON only.",
  ].join("\n\n");
}
