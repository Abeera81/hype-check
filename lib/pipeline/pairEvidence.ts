import type { PaperSection, PaperSections } from "@/lib/jats";
import { generateJson, STAGE_TIERS, type GenerateDeps } from "@/lib/gemini";
import {
  buildPairSystem,
  buildPairUser,
  pairOutputSchema,
  type PromptPairClaim,
} from "@/lib/prompts/pairEvidence";
import type { Quote } from "@/lib/schemas";
import {
  buildBm25Index,
  extractNumbers,
  isBackgroundSentence,
  scoreBm25,
} from "@/lib/text";
import { buildGeneralBm25Query } from "@/lib/textGeneral";
import type { PaperSentence } from "./resolvePaper";
import { verifyQuotes } from "./verifyQuotes";

export const CANDIDATES_PER_CLAIM = 8;
export const ABSTRACT_ANCHORS = 2;
export const CONCLUSION_ANCHORS = 3;
export const BACKGROUND_PENALTY = 0.3;

export const SECTION_WEIGHTS: Record<PaperSection, number> = {
  abstract: 1,
  results: 1,
  conclusion: 1,
  discussion: 0.6,
  limitations: 0.3,
  methods: 0.3,
  introduction: 0.3,
  other: 0.3,
};

const NUMBER_SECTIONS = new Set<PaperSection>(["abstract", "results"]);

export type PairClaimInput = { id: string; text: string };

export type PairPaperInput = {
  sections: PaperSections;
  sentences: PaperSentence[];
};

export type PairedClaim = {
  claimId: string;
  candidates: PaperSentence[];
  paperSentence: PaperSentence | null;
  quote: Quote | null;
};

export type PairResult = {
  pairs: PairedClaim[];
  droppedIndices: number;
  droppedQuotes: number;
  reasked: number;
  model: string | null;
};

export type RetrieveOptions = { expand?: boolean; limit?: number };

export type PairDeps = GenerateDeps & RetrieveOptions;

export type Retriever = (claimText: string) => PaperSentence[];

function anchorSentences(sentences: PaperSentence[], background: boolean[]): PaperSentence[] {
  const usable = (section: PaperSection) =>
    sentences.filter((sentence, position) => sentence.section === section && !background[position]);
  const abstract = usable("abstract").slice(-ABSTRACT_ANCHORS);
  const conclusion = usable("conclusion").slice(0, CONCLUSION_ANCHORS);
  return [...abstract, ...conclusion].sort((a, b) => a.index - b.index);
}

export function createRetriever(sentences: PaperSentence[], options: RetrieveOptions = {}): Retriever {
  const limit = options.limit ?? CANDIDATES_PER_CLAIM;
  const index = buildBm25Index(sentences.map((sentence) => sentence.text));
  const background = sentences.map((sentence) => isBackgroundSentence(sentence.text));
  const numbers = sentences.map((sentence) => extractNumbers(sentence.text));
  const anchors = anchorSentences(sentences, background);

  return (claimText) => {
    const chosen = new Map<number, PaperSentence>();
    const add = (sentence: PaperSentence) => {
      if (chosen.size < limit && !chosen.has(sentence.index)) chosen.set(sentence.index, sentence);
    };

    for (const anchor of anchors) add(anchor);

    const scores = scoreBm25(index, buildGeneralBm25Query(claimText, { expand: options.expand }));
    const ranked = sentences
      .map((sentence, position) => ({
        sentence,
        position,
        score:
          scores[position] * SECTION_WEIGHTS[sentence.section] * (background[position] ? BACKGROUND_PENALTY : 1),
      }))
      .sort((a, b) => b.score - a.score || a.sentence.index - b.sentence.index);

    const claimNumbers = extractNumbers(claimText);
    if (claimNumbers.size > 0) {
      for (const entry of ranked) {
        if (!NUMBER_SECTIONS.has(entry.sentence.section) || background[entry.position]) continue;
        if ([...numbers[entry.position]].some((value) => claimNumbers.has(value))) add(entry.sentence);
      }
    }

    for (const entry of ranked) {
      if (entry.score > 0) add(entry.sentence);
    }

    return Array.from(chosen.values());
  };
}

export function retrieveCandidates(
  claimText: string,
  sentences: PaperSentence[],
  options: RetrieveOptions = {},
): PaperSentence[] {
  return createRetriever(sentences, options)(claimText);
}

export async function pairEvidence(
  claims: PairClaimInput[],
  paper: PairPaperInput,
  deps: PairDeps = {},
): Promise<PairResult> {
  const { expand, limit, ...geminiDeps } = deps;
  const retrieve = createRetriever(paper.sentences, { expand, limit });
  const entries = claims.map((claim) => ({ claim, candidates: retrieve(claim.text) }));

  const prompted: PromptPairClaim[] = [];
  entries.forEach((entry, position) => {
    if (entry.candidates.length === 0) return;
    const inPaperOrder = [...entry.candidates].sort((a, b) => a.index - b.index);
    prompted.push({
      claim: position,
      text: entry.claim.text,
      candidates: inPaperOrder.map((candidate) => ({ id: candidate.index, text: candidate.text })),
    });
  });

  const chosen = new Map<number, number | null>();
  let model: string | null = null;
  let droppedIndices = 0;
  let reasked = 0;

  const ask = async (batch: PromptPairClaim[]): Promise<number[]> => {
    const result = await generateJson({
      model: STAGE_TIERS.pairEvidence,
      stage: "pairEvidence",
      system: buildPairSystem(),
      user: buildPairUser(batch),
      schema: pairOutputSchema,
      deps: geminiDeps,
    });
    model = result.modelId;
    const allowed = new Map(
      batch.map((claim) => [claim.claim, new Set(claim.candidates.map((candidate) => candidate.id))]),
    );
    const invalid: number[] = [];
    const answered = new Set<number>();
    for (const pair of result.data.pairs) {
      const candidateIds = allowed.get(pair.claim);
      if (!candidateIds || answered.has(pair.claim) || chosen.has(pair.claim)) {
        droppedIndices += 1;
        continue;
      }
      answered.add(pair.claim);
      if (pair.best !== null && !candidateIds.has(pair.best)) {
        droppedIndices += 1;
        invalid.push(pair.claim);
        continue;
      }
      chosen.set(pair.claim, pair.best);
    }
    return invalid;
  };

  if (prompted.length > 0) {
    const invalid = await ask(prompted);
    if (invalid.length > 0) {
      const retry = prompted.filter((claim) => invalid.includes(claim.claim));
      reasked = retry.length;
      const stillInvalid = await ask(retry);
      for (const claim of stillInvalid) chosen.set(claim, null);
    }
  }

  const byIndex = new Map(paper.sentences.map((sentence) => [sentence.index, sentence]));
  const quotes: Quote[] = [];
  const pending: Array<{ position: number; sentence: PaperSentence; quote: Quote }> = [];
  entries.forEach((_, position) => {
    const bestIndex = chosen.get(position);
    const sentence = bestIndex === null || bestIndex === undefined ? undefined : byIndex.get(bestIndex);
    if (!sentence) return;
    const quote: Quote = { text: sentence.text, source: "paper", section: sentence.section };
    quotes.push(quote);
    pending.push({ position, sentence, quote });
  });
  const verified = verifyQuotes(quotes, { paper: paper.sections });
  const keptQuotes = new Set(verified.kept);

  const pairs: PairedClaim[] = entries.map((entry, position) => {
    const match = pending.find((item) => item.position === position && keptQuotes.has(item.quote));
    return {
      claimId: entry.claim.id,
      candidates: entry.candidates,
      paperSentence: match?.sentence ?? null,
      quote: match?.quote ?? null,
    };
  });

  return { pairs, droppedIndices, droppedQuotes: verified.droppedCount, reasked, model };
}
