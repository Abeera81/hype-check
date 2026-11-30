import type { PaperSection, PaperSections } from "@/lib/jats";
import { generateJson, STAGE_TIERS, type GenerateDeps } from "@/lib/gemini";
import {
  buildPairSystem,
  buildPairUser,
  pairOutputSchema,
  type PromptPairClaim,
} from "@/lib/prompts/pairEvidence";
import type { Quote } from "@/lib/schemas";
import { buildBm25Index, buildBm25Query, scoreBm25 } from "@/lib/text";
import type { PaperSentence } from "./resolvePaper";
import { verifyQuotes } from "./verifyQuotes";

export const CANDIDATES_PER_CLAIM = 5;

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
  model: string | null;
};

export type PairDeps = GenerateDeps & { expand?: boolean; limit?: number };

export type Retriever = (claimText: string) => PaperSentence[];

export function createRetriever(
  sentences: PaperSentence[],
  options: { expand?: boolean; limit?: number } = {},
): Retriever {
  const index = buildBm25Index(sentences.map((sentence) => sentence.text));
  const limit = options.limit ?? CANDIDATES_PER_CLAIM;
  return (claimText) => {
    const scores = scoreBm25(index, buildBm25Query(claimText, { expand: options.expand }));
    return sentences
      .map((sentence, position) => ({
        sentence,
        score: scores[position] * SECTION_WEIGHTS[sentence.section],
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.sentence.index - b.sentence.index)
      .slice(0, limit)
      .map((entry) => entry.sentence);
  };
}

export function retrieveCandidates(
  claimText: string,
  sentences: PaperSentence[],
  options: { expand?: boolean; limit?: number } = {},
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
    prompted.push({
      claim: position,
      text: entry.claim.text,
      candidates: entry.candidates.map((candidate) => ({ id: candidate.index, text: candidate.text })),
    });
  });

  const chosen = new Map<number, number | null>();
  let model: string | null = null;
  let droppedIndices = 0;

  if (prompted.length > 0) {
    const result = await generateJson({
      model: STAGE_TIERS.pairEvidence,
      stage: "pairEvidence",
      system: buildPairSystem(),
      user: buildPairUser(prompted),
      schema: pairOutputSchema,
      deps: geminiDeps,
    });
    model = result.modelId;
    const allowed = new Map(
      prompted.map((claim) => [claim.claim, new Set(claim.candidates.map((candidate) => candidate.id))]),
    );
    for (const pair of result.data.pairs) {
      const candidateIds = allowed.get(pair.claim);
      if (!candidateIds || chosen.has(pair.claim)) {
        droppedIndices += 1;
        continue;
      }
      if (pair.best !== null && !candidateIds.has(pair.best)) {
        droppedIndices += 1;
        chosen.set(pair.claim, null);
        continue;
      }
      chosen.set(pair.claim, pair.best);
    }
  }

  const byIndex = new Map(paper.sentences.map((sentence) => [sentence.index, sentence]));
  const quotes: Quote[] = [];
  const pending: Array<{ position: number; sentence: PaperSentence; quote: Quote }> = [];
  entries.forEach((entry, position) => {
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

  return { pairs, droppedIndices, droppedQuotes: verified.droppedCount, model };
}
