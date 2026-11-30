import { generateJson, type GenerateDeps } from "@/lib/gemini";
import {
  buildClaimsSystem,
  buildClaimsUser,
  claimsOutputSchema,
} from "@/lib/prompts/extractClaims";
import type { Quote } from "@/lib/schemas";
import { normalize, type Sentence } from "@/lib/text";
import { verifyQuotes } from "./verifyQuotes";

export const MAX_CLAIMS = 8;
const TITLE_ID = 0;

export type ClaimsInput = {
  title: string | null;
  text: string;
  sentences: Sentence[];
};

export type ArticleClaim = {
  id: string;
  sentenceIndex: number | null;
  articleSentence: Quote;
  isAdvice: boolean;
  mentionsHumans: boolean;
};

export type ClaimsResult = {
  claims: ArticleClaim[];
  droppedQuotes: number;
  droppedIndices: number;
  model: string;
};

type Candidate = { id: number; sentenceIndex: number | null; text: string };

function buildCandidates(input: ClaimsInput): Candidate[] {
  const candidates: Candidate[] = [];
  const title = input.title?.trim();
  if (title) {
    const normalizedTitle = normalize(title);
    const repeated = input.sentences.some((sentence) => normalize(sentence.text) === normalizedTitle);
    if (!repeated) candidates.push({ id: TITLE_ID, sentenceIndex: null, text: title });
  }
  for (const sentence of input.sentences) {
    candidates.push({ id: sentence.index + 1, sentenceIndex: sentence.index, text: sentence.text });
  }
  return candidates;
}

export async function extractClaims(
  input: ClaimsInput,
  deps: GenerateDeps = {},
): Promise<ClaimsResult> {
  const candidates = buildCandidates(input);
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));

  const { data, modelId } = await generateJson({
    model: "main",
    stage: "extractClaims",
    system: buildClaimsSystem(),
    user: buildClaimsUser(candidates.map(({ id, text }) => ({ id, text }))),
    schema: claimsOutputSchema,
    deps,
  });

  const seen = new Set<number>();
  const picked: Array<{ candidate: Candidate; isAdvice: boolean; mentionsHumans: boolean }> = [];
  let droppedIndices = 0;
  for (const claim of data.claims) {
    const candidate = byId.get(claim.id);
    if (!candidate || seen.has(claim.id)) {
      droppedIndices += 1;
      continue;
    }
    seen.add(claim.id);
    picked.push({ candidate, isAdvice: claim.isAdvice, mentionsHumans: claim.mentionsHumans });
  }

  const quotes: Quote[] = picked.map(({ candidate }) => ({ text: candidate.text, source: "article" }));
  const articleSource = [input.title ?? "", input.text].join("\n");
  const verified = verifyQuotes(quotes, { article: articleSource });
  const keptTexts = new Set(verified.kept.map((quote) => quote.text));

  const claims = picked
    .filter(({ candidate }) => keptTexts.has(candidate.text))
    .slice(0, MAX_CLAIMS)
    .map(({ candidate, isAdvice, mentionsHumans }, position) => ({
      id: `c${position + 1}`,
      sentenceIndex: candidate.sentenceIndex,
      articleSentence: { text: candidate.text, source: "article" as const },
      isAdvice,
      mentionsHumans,
    }));

  return { claims, droppedQuotes: verified.droppedCount, droppedIndices, model: modelId };
}
