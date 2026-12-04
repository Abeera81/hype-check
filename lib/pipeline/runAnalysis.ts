import type {
  AnalysisClaim,
  ExtendedStudyProfile,
  AnalyzeRequest,
  FullAnalysis,
  StageError,
  StageName,
} from "@/lib/analysisSchemas";
import {
  createGeminiClient,
  GeminiError,
  type GenerateDeps,
  type GeminiClient,
} from "@/lib/gemini";
import type { Quote, Strength } from "@/lib/schemas";
import { highlightWords } from "@/lib/text";
import { findRecommendationSentences, resolveAdvice } from "./advice";
import { candidateKey, lookupCandidateTitles } from "./candidateTitles";
import { calibrate, degradedHeadline } from "./calibrate";
import { buildClaimResult } from "./compare";
import { detectDistortions, type DistortionClaim } from "./detectDistortions";
import { extractClaims, type ArticleClaim } from "./extractClaims";
import { ingestArticle, type IngestDeps } from "./ingestArticle";
import { pairEvidence, type PairedClaim } from "./pairEvidence";
import { extractIdentifiers } from "./paperIdentifiers";
import { profileStudy } from "./profileStudy";
import { rateStrength, type RateItem } from "./rateStrength";
import {
  resolvePaper,
  ResolvePaperError,
  type PaperSentence,
  type ResolveDeps,
  type ResolvedPaper,
} from "./resolvePaper";
import { verifyQuotes } from "./verifyQuotes";

export const ANALYSIS_BUDGET_MS = 100000;

export type AnalysisInput = AnalyzeRequest;

export type ProgressStage = StageName | "ingestArticle" | "resolvePaper";

export type ProgressEvent = {
  stage: ProgressStage;
  status: "start" | "done" | "error";
  ms?: number;
};

export type AnalysisDeps = {
  gemini?: GenerateDeps;
  ingest?: IngestDeps;
  resolve?: ResolveDeps;
  budgetMs?: number;
  now?: () => number;
  onProgress?: (event: ProgressEvent) => void;
};

const FATAL_AI_CODES = new Set(["quota_exhausted", "config_missing"]);
export const STAGE_ERROR_MESSAGES: Record<string, string> = {
  quota_exhausted: "The AI quota is used up for now.",
  config_missing: "The AI service is not configured on this server.",
  ai_unavailable: "The AI service did not answer in time.",
  invalid_output: "The AI returned an answer we could not use.",
  time_budget: "Skipped: the time budget was used up.",
  stage_failed: "This step failed unexpectedly.",
};

const EMPTY_PROFILE: ExtendedStudyProfile = {
  design: "not_stated",
  population: "not_stated",
  sampleSize: null,
  limitations: [],
  evidence: [],
};

function lastAbstractSentence(sentences: PaperSentence[]): PaperSentence | null {
  const abstract = sentences.filter((sentence) => sentence.section === "abstract");
  if (abstract.length > 0) return abstract[abstract.length - 1];
  const conclusion = sentences.find((sentence) => sentence.section === "conclusion");
  if (conclusion) return conclusion;
  return sentences.length > 0 ? sentences[sentences.length - 1] : null;
}

function describeError(error: unknown): { code: string; message: string } {
  const code = error instanceof GeminiError && error.code in STAGE_ERROR_MESSAGES ? error.code : "stage_failed";
  return { code, message: STAGE_ERROR_MESSAGES[code] };
}

export async function runAnalysis(
  input: AnalysisInput,
  deps: AnalysisDeps = {},
): Promise<FullAnalysis> {
  const now = deps.now ?? Date.now;
  const budgetMs = deps.budgetMs ?? ANALYSIS_BUDGET_MS;
  const startedAt = now();
  const timingsMs: Record<string, number> = {};
  const stageErrors: StageError[] = [];
  const models = new Set<string>();
  let droppedQuotes = 0;

  const emit = (event: ProgressEvent) => {
    try {
      deps.onProgress?.(event);
    } catch {
      return;
    }
  };

  const timed = async <T>(name: ProgressStage, task: () => Promise<T> | T): Promise<T> => {
    const begun = now();
    emit({ stage: name, status: "start" });
    try {
      const value = await task();
      emit({ stage: name, status: "done", ms: now() - begun });
      return value;
    } catch (error) {
      emit({ stage: name, status: "error", ms: now() - begun });
      throw error;
    } finally {
      timingsMs[name] = now() - begun;
    }
  };

  const settle = async <T>(stage: StageName, task: () => Promise<T> | T): Promise<T | null> => {
    try {
      return await timed(stage, task);
    } catch (error) {
      if (error instanceof GeminiError && FATAL_AI_CODES.has(error.code)) throw error;
      stageErrors.push({ stage, ...describeError(error) });
      return null;
    }
  };

  const withinBudget = (stage: StageName): boolean => {
    if (now() - startedAt <= budgetMs) return true;
    stageErrors.push({ stage, code: "time_budget", message: STAGE_ERROR_MESSAGES.time_budget });
    emit({ stage, status: "error" });
    return false;
  };

  const article = await timed("ingestArticle", () =>
    ingestArticle(
      input.articleUrl !== undefined ? { url: input.articleUrl } : { text: input.articleText ?? "" },
      deps.ingest,
    ),
  );

  let paperId = input.paperId;
  if (input.candidateIndex !== undefined && paperId === undefined && !input.paperText) {
    const options = extractIdentifiers({ articleLinks: article.links, articleText: article.text });
    const picked = options[input.candidateIndex];
    if (!picked) {
      throw new ResolvePaperError("not_found", "That study option does not exist", options);
    }
    paperId = picked.value;
  }

  const paper: ResolvedPaper = await timed("resolvePaper", () =>
    resolvePaper(
      {
        paperId,
        paperText: input.paperText,
        articleLinks: article.links,
        articleText: article.text,
      },
      deps.resolve,
    ),
  );

  const chosenKey = paper.chosen ? candidateKey(paper.chosen) : null;
  const otherCandidates = paper.candidates.filter((candidate) => candidateKey(candidate) !== chosenKey);
  const titlesPromise: Promise<Map<string, string>> =
    otherCandidates.length > 0
      ? lookupCandidateTitles(otherCandidates, { fetchPage: deps.resolve?.fetchPage }).catch(() => new Map<string, string>())
      : Promise.resolve(new Map<string, string>());

  const baseClient: GeminiClient = deps.gemini?.client ?? createGeminiClient(deps.gemini?.env);
  let requests = 0;
  const countingClient: GeminiClient = {
    generate: (request) => {
      requests += 1;
      return baseClient.generate(request);
    },
  };
  const geminiDeps: GenerateDeps = { ...deps.gemini, client: countingClient };
  const noteModel = (model: string | null | undefined) => {
    if (model) models.add(model);
  };

  const [profileResult, claimsResult] = await Promise.all([
    settle("profileStudy", () =>
      profileStudy({ sections: paper.sections, sentences: paper.sentences }, geminiDeps),
    ),
    settle("extractClaims", () =>
      extractClaims(
        { title: article.title, text: article.text, sentences: article.sentences },
        geminiDeps,
      ),
    ),
  ]);
  if (profileResult) {
    noteModel(profileResult.model);
    droppedQuotes += profileResult.droppedQuotes;
  }
  if (claimsResult) {
    noteModel(claimsResult.model);
    droppedQuotes += claimsResult.droppedQuotes;
  }
  const study = profileResult?.profile ?? EMPTY_PROFILE;
  const claims: ArticleClaim[] = claimsResult?.claims ?? [];

  const factualClaims = claims.filter((claim) => !claim.isAdvice);
  const pairs = new Map<string, PairedClaim>();
  if (factualClaims.length > 0 && paper.sentences.length > 0 && withinBudget("pairEvidence")) {
    const paired = await settle("pairEvidence", () =>
      pairEvidence(
        factualClaims.map((claim) => ({ id: claim.id, text: claim.articleSentence.text })),
        { sections: paper.sections, sentences: paper.sentences },
        geminiDeps,
      ),
    );
    if (paired) {
      noteModel(paired.model);
      droppedQuotes += paired.droppedQuotes;
      for (const pair of paired.pairs) pairs.set(pair.claimId, pair);
    }
  }

  const targetSentence = lastAbstractSentence(paper.sentences);
  const rateItems: RateItem[] = factualClaims.map((claim) => ({
    key: `claim:${claim.id}`,
    text: claim.articleSentence.text,
    role: "article",
  }));
  const paperKeys = new Set<number>();
  const addPaperItem = (sentence: PaperSentence) => {
    if (paperKeys.has(sentence.index)) return;
    paperKeys.add(sentence.index);
    rateItems.push({ key: `paper:${sentence.index}`, text: sentence.text, role: "paper" });
  };
  for (const pair of pairs.values()) if (pair.paperSentence) addPaperItem(pair.paperSentence);
  if (targetSentence) addPaperItem(targetSentence);

  let ratings = new Map<string, Strength | null>();
  if (rateItems.length > 0 && withinBudget("rateStrength")) {
    const rated = await settle("rateStrength", () => rateStrength(rateItems, geminiDeps));
    if (rated) {
      noteModel(rated.model);
      ratings = rated.ratings;
    }
  }

  const recommendations = findRecommendationSentences(paper.sentences);
  const analysisClaims: AnalysisClaim[] = claims.map((claim) => {
    const highlightArticle = highlightWords(claim.articleSentence.text);
    if (claim.isAdvice) {
      const outcome = resolveAdvice(claim.articleSentence.text, recommendations);
      let context: Quote | null = null;
      if (outcome.kind === "paper_context") {
        const verified = verifyQuotes([outcome.quote], { paper: paper.sections });
        droppedQuotes += verified.droppedCount;
        context = verified.kept[0] ?? null;
      }
      return {
        id: claim.id,
        articleSentence: claim.articleSentence,
        paperSentence: null,
        articleStrength: null,
        paperStrength: null,
        label: "advice",
        isAdvice: true,
        context,
        highlight: { article: highlightArticle, paper: [] },
      };
    }
    const pair = pairs.get(claim.id);
    const paperSentence = pair?.paperSentence ?? null;
    const articleStrength = ratings.get(`claim:${claim.id}`) ?? null;
    const paperStrength = paperSentence ? (ratings.get(`paper:${paperSentence.index}`) ?? null) : null;
    const paperQuote = pair?.quote ?? null;
    if (articleStrength === null) {
      return {
        id: claim.id,
        articleSentence: claim.articleSentence,
        paperSentence: paperQuote,
        articleStrength: null,
        paperStrength,
        label: "unpaired",
        isAdvice: false,
        context: null,
        highlight: { article: highlightArticle, paper: paperQuote ? highlightWords(paperQuote.text) : [] },
      };
    }
    return {
      ...buildClaimResult({
        id: claim.id,
        articleSentence: claim.articleSentence,
        paperSentence: paperQuote,
        articleStrength,
        paperStrength,
      }),
      isAdvice: false,
      context: null,
    };
  });

  const distortionClaims: DistortionClaim[] = claims.map((claim, position) => ({
    claim,
    result: analysisClaims[position],
  }));
  const distortions = await settle("detectDistortions", () =>
    detectDistortions({
      study,
      claims: distortionClaims,
      paperSentences: paper.sentences,
      articleText: article.text,
      sources: {
        article: [article.title ?? "", article.text].join("\n"),
        paper: paper.sections,
      },
    }),
  );
  if (distortions) droppedQuotes += distortions.droppedQuotes;

  const headlineClaimIndex = claims.findIndex((claim) => claim.sentenceIndex === null && !claim.isAdvice);
  const headlineText =
    article.title ??
    factualClaims[0]?.articleSentence.text ??
    article.sentences[0]?.text ??
    null;
  let calibratedHeadline: FullAnalysis["calibratedHeadline"] = null;
  if (headlineText !== null && targetSentence && withinBudget("calibrate")) {
    const headlinePair = headlineClaimIndex >= 0 ? pairs.get(claims[headlineClaimIndex].id) : undefined;
    const pairedStrength = headlinePair?.paperSentence
      ? (ratings.get(`paper:${headlinePair.paperSentence.index}`) ?? null)
      : null;
    const target =
      headlinePair?.paperSentence && pairedStrength !== null
        ? { text: headlinePair.paperSentence.text, strength: pairedStrength }
        : { text: targetSentence.text, strength: ratings.get(`paper:${targetSentence.index}`) ?? null };
    const calibrated = await settle("calibrate", () =>
      calibrate(
        {
          headline: headlineText,
          study,
          paper: { sections: paper.sections, sentences: paper.sentences },
          target,
        },
        geminiDeps,
      ),
    );
    if (calibrated) {
      for (const model of calibrated.models) noteModel(model);
      calibratedHeadline = {
        text: calibrated.text,
        strength: calibrated.strength,
        fallbackUsed: calibrated.fallbackUsed,
      };
    } else if (profileResult) {
      calibratedHeadline = { text: degradedHeadline(study), strength: 0, fallbackUsed: true };
    }
  }

  const titles = await titlesPromise;
  const candidates = paper.candidates.map(({ kind, value, source }) => ({
    kind,
    value,
    source,
    title: candidateKey({ kind, value }) === chosenKey ? paper.title : (titles.get(candidateKey({ kind, value })) ?? null),
  }));
  const chosen = paper.chosen
    ? { kind: paper.chosen.kind, value: paper.chosen.value, source: paper.chosen.source, title: paper.title }
    : null;

  return {
    article: {
      title: article.title,
      url: article.url,
      charsRead: article.url ? article.text.length : null,
      partialSignals: article.partialSignals,
    },
    paper: {
      title: paper.title,
      doi: paper.doi,
      pmid: paper.pmid,
      openAccess: paper.openAccess,
      field: paper.field,
      year: paper.year,
    },
    study,
    claims: analysisClaims,
    flags: distortions?.flags ?? [],
    calibratedHeadline,
    stageErrors,
    candidates,
    chosenCandidate: chosen,
    fullTextStatus: paper.fullTextStatus,
    textSource: paper.textSource,
    source: paper.source,
    meta: {
      models: [...models],
      durationMs: now() - startedAt,
      droppedQuotes,
      timingsMs,
      requests,
    },
  };
}
