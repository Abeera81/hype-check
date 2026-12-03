import type { PaperSections } from "@/lib/jats";
import { GeminiError, generateJson, type GenerateDeps } from "@/lib/gemini";
import {
  buildCalibrateSystem,
  buildCalibrateUser,
  calibrateOutputSchema,
} from "@/lib/prompts/calibrate";
import type { ExtendedStudyProfile } from "@/lib/analysisSchemas";
import type { Strength } from "@/lib/schemas";
import { contentTokens, extractNumbers, stem } from "@/lib/text";
import { selectSentencesWithinBudget } from "./profileStudy";
import { rateStrength } from "./rateStrength";
import type { PaperSentence } from "./resolvePaper";

export const CALIBRATE_PAPER_BUDGET_CHARS = 6000;
export const MAX_REWRITE_ATTEMPTS = 2;

export type CalibrateTarget = { text: string; strength: Strength | null };

export type CalibrateInput = {
  headline: string;
  study: ExtendedStudyProfile;
  paper: { sections: PaperSections; sentences: PaperSentence[] };
  target: CalibrateTarget;
};

export type CalibrateResult = {
  text: string;
  strength: Strength;
  fallbackUsed: boolean;
  targetStrength: Strength;
  attempts: number;
  models: string[];
};

const DESIGN_LABELS: Record<ExtendedStudyProfile["design"], string> = {
  rct: "Randomized trial",
  observational: "Observational",
  meta_analysis: "Meta-analysis",
  animal: "Animal",
  in_vitro: "Laboratory",
  modeling: "Simulation",
  experiment: "Experimental",
  survey: "Survey",
  simulation_or_model: "Simulation",
  qualitative: "Qualitative",
  other: "",
  not_stated: "",
};

const POPULATION_PHRASES: Record<ExtendedStudyProfile["population"], string> = {
  humans: "in humans",
  animals: "in animals",
  cells: "in cells",
  mixed: "in humans and animals",
  organisms_or_systems: "in non-human systems",
  not_stated: "",
};

function designPrefix(design: ExtendedStudyProfile["design"]): string {
  return DESIGN_LABELS[design] === "" ? "A" : DESIGN_LABELS[design];
}

export function degradedHeadline(study: ExtendedStudyProfile): string {
  const design = DESIGN_LABELS[study.design];
  const population = POPULATION_PHRASES[study.population];
  const subject = design === "" ? "Study" : `${design} study`;
  return population === "" ? subject : `${subject} ${population}`;
}

export function templateHeadline(
  study: ExtendedStudyProfile,
  parts: { exposure: string; outcome: string },
  targetStrength: Strength,
): { text: string; strength: Strength } {
  const prefix = designPrefix(study.design);
  if (targetStrength === 0) {
    return {
      text: `${prefix} study examined ${parts.exposure} and ${parts.outcome}`,
      strength: 0,
    };
  }
  return { text: `${prefix} study links ${parts.exposure} to ${parts.outcome}`, strength: 1 };
}

export function phraseAppearsInPaper(phrase: string, paperText: string): boolean {
  const tokens = contentTokens(phrase);
  if (tokens.length === 0) return false;
  const paperStems = new Set(contentTokens(paperText).map(stem));
  return tokens.every((token) => paperStems.has(stem(token)));
}

function paperTextOf(paper: CalibrateInput["paper"]): string {
  return paper.sentences.map((sentence) => sentence.text).join("\n");
}

export const MAX_HEADLINE_WORDS = 30;

export function isSafeHeadline(headline: string): boolean {
  if (/https?:|www\.|[<>`]|\]\(|@|javascript:/i.test(headline)) return false;
  return headline.trim().split(/\s+/).length <= MAX_HEADLINE_WORDS;
}

function numbersAreSupported(headline: string, paperNumbers: Set<string>): boolean {
  for (const value of extractNumbers(headline)) {
    if (!paperNumbers.has(value)) return false;
  }
  return true;
}

export async function calibrate(
  input: CalibrateInput,
  deps: GenerateDeps = {},
): Promise<CalibrateResult> {
  const models: string[] = [];
  let targetStrength = input.target.strength;
  if (targetStrength === null) {
    const rated = await rateStrength(
      [{ key: "target", text: input.target.text, role: "paper" }],
      deps,
    );
    if (rated.model) models.push(rated.model);
    targetStrength = rated.ratings.get("target") ?? null;
  }
  if (targetStrength === null) {
    throw new GeminiError(
      "invalid_output",
      "The paper's main conclusion could not be rated",
      undefined,
      "calibrate",
    );
  }

  const paperText = paperTextOf(input.paper);
  const paperNumbers = extractNumbers(paperText);
  const shown = selectSentencesWithinBudget(input.paper.sentences, CALIBRATE_PAPER_BUDGET_CHARS);
  const paperLines = shown.map((sentence) => ({ id: sentence.index, text: sentence.text }));

  let attempts = 0;
  let retryNote: string | undefined;
  let supportedParts: { exposure: string; outcome: string } | null = null;

  for (let attempt = 0; attempt < MAX_REWRITE_ATTEMPTS; attempt += 1) {
    attempts += 1;
    const rewrite = await generateJson({
      model: "lite",
      stage: "calibrate",
      system: buildCalibrateSystem(),
      user: buildCalibrateUser({
        headline: input.headline,
        paperLines,
        targetStrength,
        design: input.study.design,
        population: input.study.population,
        retryNote,
      }),
      schema: calibrateOutputSchema,
      deps,
    });
    models.push(rewrite.modelId);

    const { headline, exposure, outcome } = rewrite.data;
    if (
      supportedParts === null &&
      phraseAppearsInPaper(exposure, paperText) &&
      phraseAppearsInPaper(outcome, paperText)
    ) {
      supportedParts = { exposure: exposure.trim(), outcome: outcome.trim() };
    }

    if (!isSafeHeadline(headline)) {
      retryNote =
        "Your previous headline contained a link, markup or was too long. Write one plain sentence of under 20 words.";
      continue;
    }

    if (!numbersAreSupported(headline, paperNumbers)) {
      retryNote =
        "Your previous headline contained a number that does not appear in the paper sentences. Use only numbers that appear there, or none.";
      continue;
    }

    const rated = await rateStrength([{ key: "rewrite", text: headline, role: "article" }], deps);
    if (rated.model) models.push(rated.model);
    const strength = rated.ratings.get("rewrite") ?? null;
    if (strength !== null && strength <= targetStrength) {
      return {
        text: headline.trim(),
        strength,
        fallbackUsed: false,
        targetStrength,
        attempts,
        models: [...new Set(models)],
      };
    }
    retryNote = `Your previous headline was rated at level ${strength ?? "unknown"}, above the allowed level ${targetStrength}. Use weaker wording: remove causal verbs and hedge or describe an association only.`;
  }

  const fallback = supportedParts
    ? templateHeadline(input.study, supportedParts, targetStrength)
    : { text: degradedHeadline(input.study), strength: 0 as Strength };
  return {
    text: fallback.text,
    strength: fallback.strength,
    fallbackUsed: true,
    targetStrength,
    attempts,
    models: [...new Set(models)],
  };
}
