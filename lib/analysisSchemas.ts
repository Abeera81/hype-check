import { z } from "zod";
import {
  analysisResultSchema,
  claimResultSchema,
  quoteSchema,
  strengthSchema,
} from "./schemas";

export const MAX_ARTICLE_INPUT_CHARS = 60000;
export const MAX_PAPER_INPUT_CHARS = 200000;
export const MAX_REQUEST_BODY_BYTES = 300000;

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

export const stageErrorSchema = z.object({
  stage: stageNameSchema,
  code: z.string(),
  message: z.string(),
});

export const paperCandidateSchema = z.object({
  kind: z.enum(["doi", "pmid", "pmcid"]),
  value: z.string(),
  source: z.enum(["user", "link", "text"]),
});

export const fullAnalysisSchema = analysisResultSchema.extend({
  claims: z.array(analysisClaimSchema),
  calibratedHeadline: analysisResultSchema.shape.calibratedHeadline.nullable(),
  stageErrors: z.array(stageErrorSchema),
  candidates: z.array(paperCandidateSchema),
  chosenCandidate: paperCandidateSchema.nullable(),
  fullTextStatus: z.enum(["ok", "timeout", "unavailable"]),
  textSource: z.enum(["full_text", "abstract", "pasted"]),
  source: z.enum(["europepmc", "ncbi"]).nullable(),
  meta: analysisResultSchema.shape.meta.extend({
    timingsMs: z.record(z.string(), z.number()),
    requests: z.number(),
  }),
});

export const analyzeRequestSchema = z
  .object({
    articleUrl: z.string().trim().min(1).max(2048).optional(),
    articleText: z.string().max(MAX_ARTICLE_INPUT_CHARS).optional(),
    paperId: z.string().trim().min(1).max(300).optional(),
    paperText: z.string().max(MAX_PAPER_INPUT_CHARS).optional(),
    candidateIndex: z.number().int().min(0).max(20).optional(),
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

export type AnalysisClaim = z.infer<typeof analysisClaimSchema>;
export type StageName = z.infer<typeof stageNameSchema>;
export type StageError = z.infer<typeof stageErrorSchema>;
export type PaperCandidate = z.infer<typeof paperCandidateSchema>;
export type FullAnalysis = z.infer<typeof fullAnalysisSchema>;
export type AnalyzeRequest = z.infer<typeof analyzeRequestSchema>;
