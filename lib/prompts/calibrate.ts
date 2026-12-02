import { z } from "zod";
import { dataBlock, numberedLine, UNTRUSTED_DATA_RULE } from "./shared";

export const calibrateOutputSchema = z.object({
  headline: z.string().min(1).max(300),
  exposure: z.string().min(1).max(120),
  outcome: z.string().min(1).max(120),
});

export type CalibrateOutput = z.infer<typeof calibrateOutputSchema>;

const LEVEL_DESCRIPTIONS = [
  "0: describe only what was measured or studied, with no claim of any relationship",
  '1: report an association only ("linked to", "associated with", "tended to"), never cause',
  '2: hedged cause only ("may", "could", "suggests", "might")',
  "3: direct cause allowed",
];

export function buildCalibrateSystem(): string {
  return [
    "You rewrite a news headline so that it says no more than a scientific paper supports. You use only facts that appear in the paper sentences provided.",
    UNTRUSTED_DATA_RULE,
    "Rules:",
    "- Use only facts, populations, exposures and outcomes found in the paper sentences. Do not add numbers, causes, advice or claims that are not there.",
    "- Keep the headline short, plain and readable, under 20 words.",
    "- The wording strength must be at or below the allowed level. Levels: " + LEVEL_DESCRIPTIONS.join("; ") + ".",
    "- Respect the study design: for an observational study never use causal verbs such as cuts, prevents, causes, boosts, protects; for animal or cell studies say so.",
    '- Also return "exposure" and "outcome": the thing studied and the result measured, each a short noun phrase copied from the paper wording (for example "coffee drinking" and "all-cause mortality").',
    "Return JSON only.",
  ].join("\n");
}

export type CalibrateUserInput = {
  headline: string;
  paperLines: Array<{ id: number; text: string }>;
  targetStrength: number;
  design: string;
  population: string;
  retryNote?: string;
};

export function buildCalibrateUser(input: CalibrateUserInput): string {
  const lines = input.paperLines.map((line) => numberedLine(line.id, line.text)).join("\n");
  const parts = [
    "Original headline (rewrite it; do not copy its strength):",
    dataBlock("article_data", input.headline),
    `Study design: ${input.design}. Study population: ${input.population}.`,
    `Allowed wording strength: level ${input.targetStrength} or lower.`,
    "Paper sentences:",
    dataBlock("paper_data", lines),
  ];
  if (input.retryNote) parts.push(input.retryNote);
  parts.push("Respond with JSON only.");
  return parts.join("\n\n");
}
