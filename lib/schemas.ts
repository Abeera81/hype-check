import { z } from "zod";

export const strengthSchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);

export const quoteSchema = z.object({
  text: z.string(),
  source: z.enum(["article", "paper"]),
  section: z.string().optional(),
});

export const studyProfileSchema = z.object({
  design: z.enum([
    "rct",
    "observational",
    "meta_analysis",
    "animal",
    "in_vitro",
    "modeling",
    "other",
    "not_stated",
  ]),
  population: z.enum(["humans", "animals", "cells", "mixed", "not_stated"]),
  sampleSize: z.number().nullable(),
  limitations: z.array(z.string()),
  evidence: z.array(quoteSchema),
});

export const claimResultSchema = z.object({
  id: z.string(),
  articleSentence: quoteSchema,
  paperSentence: quoteSchema.nullable(),
  articleStrength: strengthSchema,
  paperStrength: strengthSchema.nullable(),
  label: z.enum(["exaggerates", "matches", "downplays", "unpaired"]),
  highlight: z.object({
    article: z.array(z.string()),
    paper: z.array(z.string()),
  }),
});

export const flagSchema = z.object({
  type: z.enum([
    "causal_from_observational",
    "animal_to_human",
    "dropped_hedge",
    "advice_not_in_paper",
    "sample_size_omitted",
  ]),
  claimId: z.string().nullable(),
  explanation: z.string(),
  evidence: z.array(quoteSchema),
});

export const analysisResultSchema = z.object({
  article: z.object({
    title: z.string().nullable(),
    url: z.string().nullable(),
  }),
  paper: z.object({
    title: z.string(),
    doi: z.string().nullable(),
    pmid: z.string().nullable(),
    openAccess: z.boolean(),
  }),
  study: studyProfileSchema,
  claims: z.array(claimResultSchema),
  flags: z.array(flagSchema),
  calibratedHeadline: z.object({
    text: z.string(),
    strength: strengthSchema,
    fallbackUsed: z.boolean(),
  }),
  meta: z.object({
    models: z.array(z.string()),
    durationMs: z.number(),
    droppedQuotes: z.number(),
  }),
});

export type Strength = z.infer<typeof strengthSchema>;
export type Quote = z.infer<typeof quoteSchema>;
export type StudyProfile = z.infer<typeof studyProfileSchema>;
export type ClaimResult = z.infer<typeof claimResultSchema>;
export type Flag = z.infer<typeof flagSchema>;
export type AnalysisResult = z.infer<typeof analysisResultSchema>;
