import { z } from "zod";
import { dataBlock, numberedLine, UNTRUSTED_DATA_RULE } from "./shared";

export const claimsOutputSchema = z.object({
  claims: z.array(
    z.object({
      id: z.number().int().min(0).max(100000),
      isAdvice: z.boolean(),
      mentionsHumans: z.boolean(),
    }),
  ),
});

export type ClaimsOutput = z.infer<typeof claimsOutputSchema>;

export type PromptArticleSentence = { id: number; text: string };

export function buildClaimsSystem(): string {
  return [
    "You select the key claims in a health-science news article for a fact-checking tool. You only select; you never write or rephrase text.",
    UNTRUSTED_DATA_RULE,
    "The article arrives as numbered sentences. Sentence 0, when present, is the headline. Refer to sentences only by their number in square brackets.",
    "Pick between 1 and 8 sentences that state what the study found or concluded: an effect, an association, a risk, a benefit, or a recommendation drawn from the findings. Consider the headline first; include it only if it makes such a claim.",
    "Exclude: general background about the topic, descriptions of how the study was done without a result, opinions from outside experts who did not do the study, other studies, marketing copy, and sentences that are not about this study's findings.",
    "For each chosen sentence return: id (its number), isAdvice (true if it tells readers what to do, using words like should, avoid, eat, drink, stop), and mentionsHumans (true if it refers to people, such as adults, patients, drinkers or consumers).",
    "Order claims by importance. Never invent a sentence number. Use only numbers that appear in the list. If no sentence qualifies, return an empty claims array.",
  ].join("\n");
}

export function buildClaimsUser(sentences: PromptArticleSentence[]): string {
  const lines = sentences.map((sentence) => numberedLine(sentence.id, sentence.text));
  return [
    "Select the key claims from the article below.",
    dataBlock("article_data", lines.join("\n")),
    "Respond with JSON only.",
  ].join("\n\n");
}
