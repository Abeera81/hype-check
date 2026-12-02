import type { PaperSection, PaperSections } from "@/lib/jats";
import { generateJson, STAGE_TIERS, type GenerateDeps } from "@/lib/gemini";
import {
  buildProfileSystem,
  buildProfileUser,
  profileOutputSchema,
  type ProfileOutput,
} from "@/lib/prompts/profileStudy";
import type { ExtendedStudyProfile } from "@/lib/analysisSchemas";
import type { Quote } from "@/lib/schemas";
import { containsInteger } from "@/lib/text";
import type { PaperSentence } from "./resolvePaper";
import { verifyQuotes } from "./verifyQuotes";

export const PROFILE_BUDGET_CHARS = 30000;
const MAX_EVIDENCE_PER_FIELD = 3;
const MAX_LIMITATIONS = 6;

const SECTION_PRIORITY: PaperSection[] = [
  "abstract",
  "methods",
  "results",
  "limitations",
  "discussion",
  "conclusion",
  "introduction",
  "other",
];

const SECTION_SHARE: Record<PaperSection, number> = {
  abstract: 0.2,
  methods: 0.3,
  results: 0.25,
  limitations: 0.1,
  discussion: 0.2,
  conclusion: 0.05,
  introduction: 0.05,
  other: 0.02,
};

export type ProfileInput = {
  sections: PaperSections;
  sentences: PaperSentence[];
};

export type ProfileDeps = GenerateDeps & { budgetChars?: number };

export type ProfileResult = {
  profile: ExtendedStudyProfile;
  droppedQuotes: number;
  model: string;
};

const LINE_OVERHEAD = 8;

export function selectSentencesWithinBudget(
  sentences: PaperSentence[],
  budgetChars: number,
): PaperSentence[] {
  const chosen = new Set<number>();
  let used = 0;
  const cost = (sentence: PaperSentence) => sentence.text.length + LINE_OVERHEAD;

  for (const section of SECTION_PRIORITY) {
    const allowance = Math.floor(budgetChars * SECTION_SHARE[section]);
    let spent = 0;
    for (const sentence of sentences) {
      if (sentence.section !== section) continue;
      const price = cost(sentence);
      if (spent + price > allowance || used + price > budgetChars) break;
      chosen.add(sentence.index);
      spent += price;
      used += price;
    }
  }

  for (const section of SECTION_PRIORITY) {
    for (const sentence of sentences) {
      if (sentence.section !== section || chosen.has(sentence.index)) continue;
      const price = cost(sentence);
      if (used + price > budgetChars) continue;
      chosen.add(sentence.index);
      used += price;
    }
  }

  return sentences.filter((sentence) => chosen.has(sentence.index));
}

function toQuote(sentence: PaperSentence): Quote {
  return { text: sentence.text, source: "paper", section: sentence.section };
}

function resolveCitations(
  indices: number[],
  shown: Map<number, PaperSentence>,
  limit: number,
): PaperSentence[] {
  const resolved: PaperSentence[] = [];
  for (const index of indices) {
    const sentence = shown.get(index);
    if (sentence && !resolved.includes(sentence)) resolved.push(sentence);
    if (resolved.length >= limit) break;
  }
  return resolved;
}

export async function profileStudy(
  paper: ProfileInput,
  deps: ProfileDeps = {},
): Promise<ProfileResult> {
  const { budgetChars = PROFILE_BUDGET_CHARS, ...geminiDeps } = deps;
  const selected = selectSentencesWithinBudget(paper.sentences, budgetChars);
  const shown = new Map(selected.map((sentence) => [sentence.index, sentence]));

  const { data, modelId } = await generateJson({
    model: STAGE_TIERS.profileStudy,
    stage: "profileStudy",
    system: buildProfileSystem(),
    user: buildProfileUser(
      selected.map((sentence) => ({
        id: sentence.index,
        section: sentence.section,
        text: sentence.text,
      })),
    ),
    schema: profileOutputSchema,
    deps: geminiDeps,
  });

  return { ...buildProfile(data, shown, paper.sections), model: modelId };
}

function buildProfile(
  output: ProfileOutput,
  shown: Map<number, PaperSentence>,
  sections: PaperSections,
): Omit<ProfileResult, "model"> {
  let droppedQuotes = 0;
  const verify = (sentences: PaperSentence[]): PaperSentence[] => {
    const result = verifyQuotes(sentences.map(toQuote), { paper: sections });
    droppedQuotes += result.droppedCount;
    const keptTexts = new Set(result.kept.map((quote) => quote.text));
    return sentences.filter((sentence) => keptTexts.has(sentence.text));
  };

  const designSupport = verify(
    resolveCitations(output.design.evidenceIndices, shown, MAX_EVIDENCE_PER_FIELD),
  );
  const populationSupport = verify(
    resolveCitations(output.population.evidenceIndices, shown, MAX_EVIDENCE_PER_FIELD),
  );
  const sampleCandidates = verify(
    resolveCitations(output.sampleSize.evidenceIndices, shown, MAX_EVIDENCE_PER_FIELD),
  );
  const limitationSentences = verify(
    resolveCitations(output.limitationIndices, shown, MAX_LIMITATIONS),
  );

  const design =
    designSupport.length > 0
      ? output.design.value === "modeling"
        ? "simulation_or_model"
        : output.design.value
      : "not_stated";
  const population = populationSupport.length > 0 ? output.population.value : "not_stated";

  const sampleValue = output.sampleSize.value;
  const sampleSupport =
    sampleValue === null
      ? []
      : sampleCandidates.filter((sentence) => containsInteger(sentence.text, sampleValue));
  const sampleSize = sampleSupport.length > 0 ? sampleValue : null;

  const evidenceSentences: PaperSentence[] = [];
  const addEvidence = (sentences: PaperSentence[]) => {
    for (const sentence of sentences) {
      if (!evidenceSentences.includes(sentence)) evidenceSentences.push(sentence);
    }
  };
  if (design !== "not_stated") addEvidence(designSupport);
  if (population !== "not_stated") addEvidence(populationSupport);
  if (sampleSize !== null) addEvidence(sampleSupport);
  addEvidence(limitationSentences);

  return {
    profile: {
      design,
      population,
      sampleSize,
      limitations: limitationSentences.map((sentence) => sentence.text),
      evidence: evidenceSentences.map(toQuote),
    },
    droppedQuotes,
  };
}
