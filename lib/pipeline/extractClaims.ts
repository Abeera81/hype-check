import { generateJson, STAGE_TIERS, type GenerateDeps } from "@/lib/gemini";
import {
  buildClaimsSystem,
  buildClaimsUser,
  claimsOutputSchema,
} from "@/lib/prompts/extractClaims";
import type { Quote } from "@/lib/schemas";
import { normalize, type Sentence } from "@/lib/text";
import { matchesAnyHypeLexicon } from "@/lib/textGeneral";
import { verifyQuotes } from "./verifyQuotes";

export const MAX_CLAIMS = 10;
const TITLE_ID = 0;

const ADVICE_PATTERN = /\b(?:should|try|consider|avoid|drink|eat|start|stop|switch|make sure)\b/i;
const PEOPLE_PATTERN =
  /\b(?:people|person|adults?|patients?|men|women|children|kids|humans?|drinkers?|consumers?|participants?|volunteers?|everyone|everybody|you|your|we|us|individuals?|users?|readers?|smokers?|residents?)\b/i;

export type ClaimsInput = {
  title: string | null;
  text: string;
  sentences: Sentence[];
};

export type ClaimsDeps = GenerateDeps & { lexicon?: boolean };

export type ClaimSource = "model" | "lexicon";

export type ArticleClaim = {
  id: string;
  sentenceIndex: number | null;
  articleSentence: Quote;
  isAdvice: boolean;
  mentionsHumans: boolean;
  source: ClaimSource;
};

export type ClaimsResult = {
  claims: ArticleClaim[];
  droppedQuotes: number;
  droppedIndices: number;
  model: string;
};

type Candidate = { id: number; sentenceIndex: number | null; text: string };

type Pick = {
  candidate: Candidate;
  isAdvice: boolean;
  mentionsHumans: boolean;
  source: ClaimSource;
};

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
  deps: ClaimsDeps = {},
): Promise<ClaimsResult> {
  const { lexicon = true, ...geminiDeps } = deps;
  const candidates = buildCandidates(input);
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));

  const { data, modelId } = await generateJson({
    model: STAGE_TIERS.extractClaims,
    stage: "extractClaims",
    system: buildClaimsSystem(),
    user: buildClaimsUser(candidates.map(({ id, text }) => ({ id, text }))),
    schema: claimsOutputSchema,
    deps: geminiDeps,
  });

  const seen = new Set<number>();
  const picks: Pick[] = [];
  let droppedIndices = 0;
  for (const claim of data.claims) {
    const candidate = byId.get(claim.id);
    if (!candidate || seen.has(claim.id)) {
      droppedIndices += 1;
      continue;
    }
    seen.add(claim.id);
    picks.push({
      candidate,
      isAdvice: claim.isAdvice,
      mentionsHumans: claim.mentionsHumans,
      source: "model",
    });
  }

  if (lexicon) {
    for (const candidate of candidates) {
      if (seen.has(candidate.id) || !matchesAnyHypeLexicon(candidate.text)) continue;
      picks.push({
        candidate,
        isAdvice: ADVICE_PATTERN.test(candidate.text),
        mentionsHumans: PEOPLE_PATTERN.test(candidate.text),
        source: "lexicon",
      });
    }
  }

  const capped = picks.slice(0, MAX_CLAIMS);
  const quotes: Quote[] = capped.map(({ candidate }) => ({ text: candidate.text, source: "article" }));
  const articleSource = [input.title ?? "", input.text].join("\n");
  const verified = verifyQuotes(quotes, { article: articleSource });
  const keptTexts = new Set(verified.kept.map((quote) => quote.text));

  const claims = capped
    .filter(({ candidate }) => keptTexts.has(candidate.text))
    .map(({ candidate, isAdvice, mentionsHumans, source }, position) => ({
      id: `c${position + 1}`,
      sentenceIndex: candidate.sentenceIndex,
      articleSentence: { text: candidate.text, source: "article" as const },
      isAdvice,
      mentionsHumans,
      source,
    }));

  return { claims, droppedQuotes: verified.droppedCount, droppedIndices, model: modelId };
}
