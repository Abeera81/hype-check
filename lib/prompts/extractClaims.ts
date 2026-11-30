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

const FEW_SHOT_EXAMPLE = [
  "Example (invented sentences, unrelated to the article you will receive):",
  "[0] Blueberries could be the secret to a sharper mind",
  "[1] Berries are grown on every continent except Antarctica.",
  "[2] Researchers asked 800 adults to eat a cup of blueberries daily for six weeks and found they scored higher on memory tests.",
  "[3] Try adding a handful of blueberries to your breakfast.",
  "[4] A spokesperson for the berry growers said sales are rising.",
  'Correct answer: {"claims":[{"id":2,"isAdvice":false,"mentionsHumans":true},{"id":0,"isAdvice":false,"mentionsHumans":false},{"id":3,"isAdvice":true,"mentionsHumans":true}]}',
  "Why: 0 is a headline that implies a benefit, so it is included. 2 states the finding. 3 is advice about the topic, so it is included with isAdvice true. 1 is background and 4 is not about the study's findings, so both are excluded.",
].join("\n");

export function buildClaimsSystem(): string {
  return [
    "You select the key claims in a health-science news article for a fact-checking tool. You only select; you never write or rephrase text.",
    UNTRUSTED_DATA_RULE,
    "The article arrives as numbered sentences. Sentence 0, when present, is the headline. Refer to sentences only by their number in square brackets.",
    "Pick between 1 and 8 sentences that make a claim about what the study found, concluded or implies.",
    "Headline rule: always evaluate item 0 first. Include it if it states or implies a finding, including implied causal or benefit claims such as 'protects you', 'cuts risk' or 'the secret to'. A question headline counts if it implies a finding. Leave it out only if it is purely topical and implies no finding.",
    "Advice rule: sentences that tell readers what to do (words like should, try, consider, avoid, drink, eat, start, stop) and that relate to the study's topic must be included with isAdvice true, even though they are not findings themselves.",
    "Exclude: general background about the topic, descriptions of how the study was done without a result, opinions from outside experts who did not do the study, other studies, marketing copy, and sentences that are not about this study's findings.",
    "If more than 8 sentences qualify, keep the 8 most strongly worded ones (causal, absolute or certain wording) over hedged ones.",
    "For each chosen sentence return: id (its number), isAdvice (true if it tells readers what to do), and mentionsHumans (true if it refers to people, such as adults, patients, drinkers, consumers, or readers addressed as 'you').",
    "Order claims by importance. Never invent a sentence number. Use only numbers that appear in the list. If no sentence qualifies, return an empty claims array.",
    FEW_SHOT_EXAMPLE,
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
