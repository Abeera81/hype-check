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
    "You rate how strongly each sentence claims a relationship between two things, such as a food, drug, gene, exposure or behavior and an outcome. You only rate; you never write or rephrase text, and you do not judge whether the claim is true.",
    UNTRUSTED_DATA_RULE,
    "Each sentence is rated on its own wording. Sentences arrive as numbered items. Rate every item and return its number with a strength from 0 to 3.",
    "Scale:",
    "0 = no relationship: the sentence reports no effect or no link, a null or failed result, or only describes what was measured, how common something is, who is affected, a plan, or a topic.",
    '  Cues: "no effect", "no discernible effect", "did not", "failed to", "failing to improve", "not significantly different", "no evidence", "would not be detected", "no objections", counts and prevalence, willingness, topic-only headlines.',
    '  Examples: "Researchers measured sleep duration in 200 students." / "No link between screen time and test scores was found."',
    "1 = correlation: the sentence reports that two things are associated or differ, without saying one causes or changes the other.",
    '  Cues: "associated with", "linked to", "connection between", "correlated", "more likely", "risk factor", "lower risk among", "differences between", plain statistics ("had a 22% lower risk"), trends over time ("has fallen"), groups that "show increased" values. If a sentence reports a correlation and then only hypothesizes a cause ("we hypothesize that it may increase..."), rate the finding that was reported: 1.',
    '  Examples: "Higher fiber intake was associated with lower blood pressure." / "People who nap are more likely to report headaches."',
    "2 = conditional causation: the sentence says one thing may cause or change another, using hedged or tentative wording.",
    '  Cues: "may reduce", "could lower", "might", "can lead to", "can help", "suggests that X reduces", "suggested that", "appears to", "is likely to", "may hold the key", "may indicate".',
    '  Examples: "Fiber intake may lower blood pressure." / "The results suggest that zinc could shorten colds."',
    "3 = direct causation: the sentence states plainly, with no hedge, that one thing causes or changes another, including mechanisms and regulation.",
    '  Cues: "reduces", "cuts", "prevents", "protects", "boosts", "cures", "causes", "drives", "regulates", "activates", "influences", "determines", "predicts", "results in", "leads to", "identify the cause of", "proves"; a headline such as "Scientists identify cause of X" is 3.',
    '  Examples: "Fiber lowers blood pressure." / "Daily walking prevents heart disease."',
    "Rules: judge only the wording of the sentence in front of you. Words like \"shows\", \"found\", \"demonstrated\" or \"discovered\" do not change the rating by themselves: look at the claim that follows them. A hedge (may, might, could, can, suggests) lowers a causal claim to 2. A negative or null result is 0 even when it contains a causal verb. If a sentence contains several claims, rate the main conclusion it states. Never invent a number: use only the numbers given, and return exactly one rating per item.",
  ].join("\n");
}

export function buildRatingUser(items: Array<{ id: number; text: string }>, tag: DataBlockTag): string {
  const lines = items.map((item) => numberedLine(item.id, item.text));
  return ["Rate each sentence below.", dataBlock(tag, lines.join("\n")), "Respond with JSON only."].join("\n\n");
}
