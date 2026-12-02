import { z } from "zod";
import { dataBlock, numberedLine, UNTRUSTED_DATA_RULE } from "./shared";

const sentenceId = z.number().int().min(0).max(100000);
const evidenceIds = z.array(sentenceId).max(6);

export const profileOutputSchema = z.object({
  design: z.object({
    value: z.enum([
      "rct",
      "observational",
      "meta_analysis",
      "animal",
      "in_vitro",
      "modeling",
      "experiment",
      "survey",
      "simulation_or_model",
      "qualitative",
      "other",
      "not_stated",
    ]),
    evidenceIndices: evidenceIds,
  }),
  population: z.object({
    value: z.enum(["humans", "animals", "cells", "organisms_or_systems", "mixed", "not_stated"]),
    evidenceIndices: evidenceIds,
  }),
  sampleSize: z.object({
    value: z.number().int().min(0).max(1000000000).nullable(),
    evidenceIndices: evidenceIds,
  }),
  limitationIndices: z.array(sentenceId).max(8),
});

export type ProfileOutput = z.infer<typeof profileOutputSchema>;

export type PromptSentence = { id: number; section: string; text: string };

export function buildProfileSystem(): string {
  return [
    "You classify a scientific paper for a fact-checking tool. You only read and label; you never write new text about the paper.",
    UNTRUSTED_DATA_RULE,
    "The paper arrives as numbered sentences, grouped under section headings. Refer to sentences only by their number in square brackets.",
    "Return JSON with these fields:",
    "- design: the study design, for any field of science. rct = randomized controlled trial; observational = cohort, case-control, cross-sectional or other non-randomized study that observes people or real-world data without intervening; experiment = a laboratory or field experiment that is not a clinical trial, where the researchers manipulate conditions; survey = a questionnaire, poll or self-report study of a sample; simulation_or_model = a computer simulation, climate, economic or statistical model, or machine-learning model whose result is a projection or prediction; qualitative = interviews, case studies, ethnography or analysis of texts; meta_analysis = systematic review or meta-analysis; animal = study in live animals; in_vitro = cells or tissue in a lab; other = anything else; not_stated = the sentences do not make it clear.",
    "- population: who or what was studied: humans, animals, cells, organisms_or_systems (plants, microbes, ecosystems, materials, the climate or other subjects that are not human, animal or cells), mixed, or not_stated.",
    "- sampleSize: the total number of participants or subjects analyzed, as an integer, or null if no sentence states it as digits. Do not convert words such as 'half a million'.",
    "- limitationIndices: the numbers of sentences in which the authors state a limitation, weakness or caveat of their own study. These may appear anywhere, including the discussion.",
    "For design, population and sampleSize, evidenceIndices must list the numbers of the sentences that directly support your answer (at most 3). If you answer not_stated or null, leave evidenceIndices empty.",
    "Never invent a sentence number. Use only numbers that appear in the list. Do not guess: when the text does not say, answer not_stated or null.",
  ].join("\n");
}

export function buildProfileUser(sentences: PromptSentence[]): string {
  const lines: string[] = [];
  let currentSection = "";
  for (const sentence of sentences) {
    if (sentence.section !== currentSection) {
      currentSection = sentence.section;
      lines.push(`## ${currentSection}`);
    }
    lines.push(numberedLine(sentence.id, sentence.text));
  }
  return [
    "Classify the study described in the paper below.",
    dataBlock("paper_data", lines.join("\n")),
    "Respond with JSON only.",
  ].join("\n\n");
}
