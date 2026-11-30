import { z } from "zod";
import { dataBlock, numberedLine, UNTRUSTED_DATA_RULE, type DataBlockTag } from "./shared";

export const ratingOutputSchema = z.object({
  ratings: z.array(
    z.object({
      id: z.number().int().min(0).max(1000),
      strength: z.number().int().min(0).max(3),
    }),
  ),
});

export type RatingOutput = z.infer<typeof ratingOutputSchema>;

export function buildRatingSystem(): string {
  return [
    "You rate how strongly each sentence claims a relationship between two things, such as a food, drug or behavior and a health outcome. You only rate; you never write or rephrase text, and you do not judge whether the claim is true.",
    UNTRUSTED_DATA_RULE,
    "Each sentence is rated on its own wording. Sentences arrive as numbered items. Rate every item and return its number with a strength from 0 to 3.",
    "Scale:",
    "0 = no relationship: the sentence states no relationship, says no link was found, or only describes what was measured.",
    '  Examples: "Researchers measured sleep duration in 200 students." / "No link between screen time and test scores was found."',
    "1 = correlation: the sentence says two things are associated, linked, related or occur together, without saying one causes the other.",
    '  Examples: "Higher fiber intake was associated with lower blood pressure." / "People who nap are more likely to report headaches."',
    "2 = conditional causation: the sentence suggests one thing may cause or change another, using hedged or tentative wording such as may, might, could, can, suggests, appears to, is likely to.",
    '  Examples: "Fiber intake may lower blood pressure." / "The results suggest that zinc could shorten colds."',
    "3 = direct causation: the sentence states plainly that one thing causes, prevents, protects against, cuts, reduces, boosts or cures another, or that a study proves it, with no hedge.",
    '  Examples: "Fiber lowers blood pressure." / "Daily walking prevents heart disease."',
    "Rules: judge only the wording of the sentence in front of you. Hedges (may, might, could, suggests) lower the rating; plain verbs of cause raise it. If a sentence contains several claims, rate the strongest relationship it states. Never invent a number: use only the numbers given, and return exactly one rating per item.",
  ].join("\n");
}

export function buildRatingUser(items: Array<{ id: number; text: string }>, tag: DataBlockTag): string {
  const lines = items.map((item) => numberedLine(item.id, item.text));
  return ["Rate each sentence below.", dataBlock(tag, lines.join("\n")), "Respond with JSON only."].join("\n\n");
}
