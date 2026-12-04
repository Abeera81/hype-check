import { z } from "zod";
import {
  analysisResultSchema,
  claimResultSchema,
  flagSchema,
  quoteSchema,
  strengthSchema,
  studyProfileSchema,
} from "./schemas";

export const MAX_ARTICLE_INPUT_CHARS = 60000;
export const MAX_PAPER_INPUT_CHARS = 200000;
export const MAX_REQUEST_BODY_BYTES = 300000;

export const studyDesignSchema = z.enum([
  ...studyProfileSchema.shape.design.options,
  "experiment",
  "survey",
  "simulation_or_model",
  "qualitative",
]);

export const studyPopulationSchema = z.enum([
  ...studyProfileSchema.shape.population.options,
  "organisms_or_systems",
]);

export const extendedStudyProfileSchema = studyProfileSchema.extend({
  design: studyDesignSchema,
  population: studyPopulationSchema,
});

export const extendedFlagSchema = flagSchema.extend({
  type: z.enum([...flagSchema.shape.type.options, "model_result_as_real_world", "size_not_found"]),
});

export const analysisClaimSchema = claimResultSchema.extend({
  articleStrength: strengthSchema.nullable(),
  label: z.enum(["exaggerates", "matches", "downplays", "unpaired", "advice"]),
  isAdvice: z.boolean(),
  context: quoteSchema.nullable(),
});

export const stageNameSchema = z.enum([
  "profileStudy",
  "extractClaims",
  "pairEvidence",
  "rateStrength",
  "detectDistortions",
  "calibrate",
]);

export const progressStageSchema = z.enum([
  "ingestArticle",
  "resolvePaper",
  ...stageNameSchema.options,
]);

export const streamEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("stage"),
    stage: progressStageSchema,
    status: z.enum(["start", "done", "error"]),
    ms: z.number().optional(),
  }),
  z.object({ type: z.literal("result"), data: z.unknown() }),
  z.object({
    type: z.literal("error"),
    code: z.string(),
    message: z.string(),
    candidates: z.array(z.object({ kind: z.string(), value: z.string(), source: z.string() })).optional(),
  }),
]);

export const stageErrorSchema = z.object({
  stage: stageNameSchema,
  code: z.string(),
  message: z.string(),
});

export const paperCandidateSchema = z.object({
  kind: z.enum(["doi", "pmid", "pmcid"]),
  value: z.string(),
  source: z.enum(["user", "link", "text"]),
  title: z.string().nullable().default(null),
});

export const fullAnalysisSchema = analysisResultSchema.extend({
  claims: z.array(analysisClaimSchema),
  study: extendedStudyProfileSchema,
  flags: z.array(extendedFlagSchema),
  article: analysisResultSchema.shape.article.extend({
    charsRead: z.number().nullable().default(null),
    partialSignals: z.array(z.enum(["paywall_markup", "paywall_text", "consent_wall", "very_short"])).default([]),
  }),
  paper: analysisResultSchema.shape.paper.extend({
    field: z.string().nullable().default(null),
    year: z.number().nullable().default(null),
  }),
  calibratedHeadline: analysisResultSchema.shape.calibratedHeadline.nullable(),
  stageErrors: z.array(stageErrorSchema),
  candidates: z.array(paperCandidateSchema),
  chosenCandidate: paperCandidateSchema.nullable(),
  fullTextStatus: z.enum(["ok", "timeout", "unavailable"]),
  textSource: z.enum(["full_text", "abstract", "pasted"]),
  source: z.enum(["europepmc", "ncbi", "openalex"]).nullable(),
  meta: analysisResultSchema.shape.meta.extend({
    timingsMs: z.record(z.string(), z.number()),
    requests: z.number(),
  }),
});

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname !== "";
  } catch {
    return false;
  }
}

export const analyzeRequestSchema = z
  .object({
    articleUrl: z
      .string()
      .trim()
      .min(1)
      .max(2048)
      .refine(isHttpUrl, { message: "articleUrl must be an http or https link" })
      .optional(),
    articleText: z.string().max(MAX_ARTICLE_INPUT_CHARS).optional(),
    paperId: z.string().trim().min(1).max(300).optional(),
    paperText: z.string().max(MAX_PAPER_INPUT_CHARS).optional(),
    candidateIndex: z.number().int().min(0).max(20).optional(),
    stream: z.boolean().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    const hasUrl = value.articleUrl !== undefined;
    const hasText = value.articleText !== undefined && value.articleText.trim() !== "";
    if (hasUrl === hasText) {
      context.addIssue({
        code: "custom",
        message: "Provide exactly one of articleUrl or articleText",
        path: ["articleUrl"],
      });
    }
  });

export type ExtendedStudyProfile = z.infer<typeof extendedStudyProfileSchema>;
export type ExtendedFlag = z.infer<typeof extendedFlagSchema>;
export type AnalysisClaim = z.infer<typeof analysisClaimSchema>;
export type ProgressStageName = z.infer<typeof progressStageSchema>;
export type StreamEvent = z.infer<typeof streamEventSchema>;
export type StageName = z.infer<typeof stageNameSchema>;
export type StageError = z.infer<typeof stageErrorSchema>;
export type PaperCandidate = z.infer<typeof paperCandidateSchema>;
export type FullAnalysis = z.infer<typeof fullAnalysisSchema>;
export type AnalyzeRequest = z.infer<typeof analyzeRequestSchema>;

export const demoExampleSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  synthetic: z.boolean(),
  label: z.string().optional(),
  order: z.number().default(99),
  articleTextPasted: z.boolean().default(false),
  note: z.string().nullable().default(null),
  result: fullAnalysisSchema,
});

export type DemoExample = z.infer<typeof demoExampleSchema>;
