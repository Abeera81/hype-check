import type { AnalysisClaim } from "@/lib/analysisSchemas";
import type { Flag, Quote, StudyProfile } from "@/lib/schemas";
import { containsInteger } from "@/lib/text";
import type { ArticleClaim } from "./extractClaims";
import type { PaperSentence } from "./resolvePaper";
import { verifyQuotes, type QuoteSources } from "./verifyQuotes";

export const SMALL_SAMPLE_LIMIT = 100;

const HEDGE_PATTERN =
  /\b(?:may|might|could|suggests?|suggested|suggesting|appears?|seems?|possibly|potentially|preliminary|associated|association|linked|correlat\w*|likely|tend(?:s|ed)? to)\b/i;

const HUMAN_PATTERN =
  /\b(?:people|person|humans?|adults?|patients?|men|women|children|kids|drinkers?|consumers?|everyone|everybody|individuals?|smokers?|residents?|your|you)\b/i;

const NON_HUMAN_PATTERN =
  /\b(?:mice|mouse|rats?|rodents?|animals?|monkeys?|primates?|zebrafish|flies|worms|cells?|in vitro|petri dish|lab(?:oratory)? (?:dish|study|experiment)|cell lines?)\b/i;

const PARTICIPANT_COUNT_PATTERN =
  /\b\d[\d,.]*\s+(?:[a-z-]+\s+){0,2}(?:participants?|people|persons?|patients?|adults?|men|women|children|volunteers?|subjects?|individuals?|respondents?|students?|residents?|drinkers?|mice|rats|animals?)\b/i;

export type DistortionClaim = {
  claim: ArticleClaim;
  result: AnalysisClaim;
};

export type DistortionInput = {
  study: StudyProfile;
  claims: DistortionClaim[];
  paperSentences: PaperSentence[];
  articleText: string;
  sources: QuoteSources;
};

export type DistortionResult = {
  flags: Flag[];
  droppedQuotes: number;
};

export function hasHedge(sentence: string): boolean {
  return HEDGE_PATTERN.test(sentence);
}

export function mentionsHumans(sentence: string): boolean {
  return HUMAN_PATTERN.test(sentence);
}

export function mentionsNonHuman(sentence: string): boolean {
  return NON_HUMAN_PATTERN.test(sentence);
}

export function articleStatesParticipantCount(articleText: string, sampleSize: number): boolean {
  return PARTICIPANT_COUNT_PATTERN.test(articleText) || containsInteger(articleText, sampleSize);
}

function articleQuote(claim: ArticleClaim): Quote {
  return claim.articleSentence;
}

function paperEvidence(result: AnalysisClaim, study: StudyProfile): Quote | null {
  if (result.paperSentence) return result.paperSentence;
  return study.evidence[0] ?? null;
}

function compact(quotes: Array<Quote | null>): Quote[] {
  return quotes.filter((quote): quote is Quote => quote !== null);
}

export function detectDistortions(input: DistortionInput): DistortionResult {
  const { study, claims, paperSentences, articleText, sources } = input;
  const candidates: Flag[] = [];

  for (const { claim, result } of claims) {
    if (result.isAdvice) {
      if (result.label === "advice" && result.context === null) {
        candidates.push({
          type: "advice_not_in_paper",
          claimId: result.id,
          explanation:
            "The article gives advice, but the paper contains no recommendation of its own that this advice could be based on.",
          evidence: [articleQuote(claim)],
        });
      }
      continue;
    }

    if (study.design === "observational" && result.articleStrength === 3) {
      candidates.push({
        type: "causal_from_observational",
        claimId: result.id,
        explanation:
          "The article states a direct cause, but the study was observational, which can show association and cannot establish cause.",
        evidence: compact([articleQuote(claim), paperEvidence(result, study)]),
      });
    }

    const claimText = claim.articleSentence.text;
    if (
      (study.population === "animals" || study.population === "cells") &&
      (claim.mentionsHumans || mentionsHumans(claimText)) &&
      !mentionsNonHuman(claimText)
    ) {
      candidates.push({
        type: "animal_to_human",
        claimId: result.id,
        explanation:
          study.population === "animals"
            ? "The study was done in animals, but the article presents the result as applying to people."
            : "The study was done in cells, but the article presents the result as applying to people.",
        evidence: compact([articleQuote(claim), paperEvidence(result, study)]),
      });
    }

    if (
      result.paperSentence &&
      hasHedge(result.paperSentence.text) &&
      !hasHedge(claimText) &&
      !(
        result.articleStrength !== null &&
        result.paperStrength !== null &&
        result.articleStrength <= result.paperStrength
      )
    ) {
      candidates.push({
        type: "dropped_hedge",
        claimId: result.id,
        explanation:
          "The paper words this finding cautiously, and the article states it without any hedge.",
        evidence: [articleQuote(claim), result.paperSentence],
      });
    }
  }

  if (
    study.sampleSize !== null &&
    study.sampleSize < SMALL_SAMPLE_LIMIT &&
    !articleStatesParticipantCount(articleText, study.sampleSize)
  ) {
    const sizeQuote =
      study.evidence.find(
        (quote) => quote.source === "paper" && containsInteger(quote.text, study.sampleSize as number),
      ) ??
      toPaperQuote(
        paperSentences.find(
          (sentence) =>
            (sentence.section === "abstract" || sentence.section === "methods") &&
            containsInteger(sentence.text, study.sampleSize as number),
        ),
      );
    if (sizeQuote) {
      candidates.push({
        type: "sample_size_omitted",
        claimId: null,
        explanation: `The study had only ${study.sampleSize} participants, and the article never says how many people were studied.`,
        evidence: [sizeQuote],
      });
    }
  }

  let droppedQuotes = 0;
  const flags: Flag[] = [];
  for (const flag of candidates) {
    const verified = verifyQuotes(flag.evidence, sources);
    droppedQuotes += verified.droppedCount;
    if (verified.kept.length === 0) continue;
    flags.push({ ...flag, evidence: verified.kept });
  }
  return { flags, droppedQuotes };
}

function toPaperQuote(sentence: PaperSentence | undefined): Quote | null {
  return sentence ? { text: sentence.text, source: "paper", section: sentence.section } : null;
}
