import type { Quote } from "@/lib/schemas";
import {
  buildBm25Index,
  buildBm25Query,
  isBackgroundSentence,
  scoreBm25,
} from "@/lib/text";
import type { PaperSentence } from "./resolvePaper";

const RECOMMENDATION_PATTERN =
  /\b(?:recommend(?:s|ed|ation|ations|ing)?|should|advis(?:e|es|ed|ing)|advice|guidelines?|we suggest|public health implications?|clinicians?)\b/i;

const CAUTION_PATTERN =
  /(?:limitations?|caution|cautiously|should be (?:interpreted|considered|noted|acknowledged|taken|viewed|treated|replicated|confirmed)|further (?:research|studies|study|investigation))/i;

const SKIPPED_SECTIONS = new Set<PaperSentence["section"]>(["methods", "introduction", "limitations"]);

export type AdviceOutcome =
  | { kind: "not_in_paper" }
  | { kind: "paper_context"; sentence: PaperSentence; quote: Quote };

export function findRecommendationSentences(sentences: PaperSentence[]): PaperSentence[] {
  return sentences.filter(
    (sentence) =>
      !SKIPPED_SECTIONS.has(sentence.section) &&
      RECOMMENDATION_PATTERN.test(sentence.text) &&
      !CAUTION_PATTERN.test(sentence.text) &&
      !isBackgroundSentence(sentence.text),
  );
}

export function resolveAdvice(adviceText: string, recommendations: PaperSentence[]): AdviceOutcome {
  if (recommendations.length === 0) return { kind: "not_in_paper" };
  const index = buildBm25Index(recommendations.map((sentence) => sentence.text));
  const scores = scoreBm25(index, buildBm25Query(adviceText, { expand: true }));
  let best = 0;
  for (let position = 1; position < recommendations.length; position += 1) {
    if (scores[position] > scores[best]) best = position;
  }
  const sentence = recommendations[best];
  return {
    kind: "paper_context",
    sentence,
    quote: { text: sentence.text, source: "paper", section: sentence.section },
  };
}
