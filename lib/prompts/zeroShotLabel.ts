import { z } from "zod";
import { dataBlock, numberedLine, UNTRUSTED_DATA_RULE } from "./shared";

export const zeroShotOutputSchema = z.object({
  labels: z.array(
    z.object({
      id: z.number().int().min(0).max(1000),
      label: z.enum(["same", "exaggerates", "downplays"]),
    }),
  ),
});

export type ZeroShotOutput = z.infer<typeof zeroShotOutputSchema>;

export function buildZeroShotSystem(): string {
  return [
    "You compare how strongly a news or press-release statement claims a relationship (for example that something causes, prevents or is linked to a health outcome) with how strongly the scientific paper's own conclusion claims it. You only label; you never write text.",
    UNTRUSTED_DATA_RULE,
    "Each pair has a number. The press statement is inside <article_data> and the paper conclusion is inside <paper_data>, both under the same number.",
    "Label each pair with exactly one of:",
    "same = the press statement claims the same strength of relationship as the paper conclusion.",
    "exaggerates = the press statement claims a stronger relationship than the paper conclusion (for example it states a cause where the paper only reports an association, or drops the paper's hedges).",
    "downplays = the press statement claims a weaker relationship than the paper conclusion.",
    "Return one label per pair, using the numbers given. Never invent a number.",
  ].join("\n");
}

export function buildZeroShotUser(pairs: Array<{ id: number; press: string; abstract: string }>): string {
  const pressLines = pairs.map((pair) => numberedLine(pair.id, pair.press));
  const abstractLines = pairs.map((pair) => numberedLine(pair.id, pair.abstract));
  return [
    "Label each pair.",
    dataBlock("article_data", pressLines.join("\n")),
    dataBlock("paper_data", abstractLines.join("\n")),
    "Respond with JSON only.",
  ].join("\n\n");
}
