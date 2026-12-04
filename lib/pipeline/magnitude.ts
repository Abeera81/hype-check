import type { AnalysisClaim, ExtendedFlag } from "@/lib/analysisSchemas";
import type { Quote } from "@/lib/schemas";

export const FACTOR_TOLERANCE = 0.15;

const WORD_NUMBERS: Record<string, number> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

const NUMBER = String.raw`(\d+(?:\.\d+)?|two|three|four|five|six|seven|eight|nine|ten)`;
const PERCENT = String.raw`(\d+(?:\.\d+)?)\s*%`;
const UP_WORDS = String.raw`(?:higher|more|greater|increase|increased|increases|rise|rose|larger|elevated|growth)`;
const DOWN_WORDS = String.raw`(?:lower|less|reduction|reduced|reduce|reduces|decrease|decreased|decreases|fewer|drop|dropped|decline|declined)`;
const RATIO_LABELS = String.raw`(?:odds ratios?|hazard ratios?|risk ratios?|relative risks?|rate ratios?|prevalence ratios?|incidence rate ratios?)`;
const RATIO_ABBREVIATIONS = String.raw`(?:aOR|OR|aHR|HR|RR|IRR|PR)`;

export type SizeMention = { word: string; factor: number };

type MentionRule = { pattern: RegExp; factor: (match: RegExpExecArray) => number; word: (match: RegExpExecArray) => string };

function parseNumber(raw: string): number {
  const lowered = raw.toLowerCase();
  return lowered in WORD_NUMBERS ? WORD_NUMBERS[lowered] : Number(lowered);
}

const MENTION_RULES: MentionRule[] = [
  { pattern: /\b(?:doubles|doubled|doubling)\b/gi, factor: () => 2, word: (match) => match[0] },
  { pattern: /\btwice(?=\s+(?:as|the|more|that)\b)/gi, factor: () => 2, word: (match) => match[0] },
  { pattern: /\b(?:triples|tripled|tripling)\b/gi, factor: () => 3, word: (match) => match[0] },
  { pattern: /\b(?:quadruples|quadrupled|quadrupling)\b/gi, factor: () => 4, word: (match) => match[0] },
  { pattern: /\b(?:halves|halved|halving)\b/gi, factor: () => 0.5, word: (match) => match[0] },
  { pattern: /\bin half\b/gi, factor: () => 0.5, word: (match) => match[0] },
  {
    pattern: new RegExp(
      String.raw`\b${NUMBER}\s+times(?=\s+(?:as|more|higher|greater|larger|bigger|likely|the|lower|less|faster|stronger|worse|better)\b)`,
      "gi",
    ),
    factor: (match) => parseNumber(match[1]),
    word: (match) => match[0],
  },
  {
    pattern: new RegExp(String.raw`\b${NUMBER}[\s-]?fold\b`, "gi"),
    factor: (match) => parseNumber(match[1]),
    word: (match) => match[0],
  },
];

export function findSizeMentions(text: string): SizeMention[] {
  const found: SizeMention[] = [];
  for (const rule of MENTION_RULES) {
    for (const match of text.matchAll(rule.pattern)) {
      const factor = rule.factor(match as RegExpExecArray);
      if (Number.isFinite(factor) && factor > 0) found.push({ word: rule.word(match as RegExpExecArray), factor });
    }
  }
  return found;
}

function percentFactors(paperText: string): number[] {
  const factors: number[] = [];
  const add = (pattern: RegExp, sign: 1 | -1) => {
    for (const match of paperText.matchAll(pattern)) {
      const value = Number(match[1]);
      if (Number.isFinite(value)) factors.push(1 + (sign * value) / 100);
    }
  };
  add(new RegExp(String.raw`${PERCENT}\s*${UP_WORDS}\b`, "gi"), 1);
  add(new RegExp(String.raw`\b${UP_WORDS}\s+(?:[\p{L}]+\s+){0,3}?(?:by|of)\s+${PERCENT}`, "giu"), 1);
  add(new RegExp(String.raw`${PERCENT}\s*${DOWN_WORDS}\b`, "gi"), -1);
  add(new RegExp(String.raw`\b${DOWN_WORDS}\s+(?:[\p{L}]+\s+){0,3}?(?:by|of)\s+${PERCENT}`, "giu"), -1);
  return factors.filter((factor) => factor > 0);
}

function ratioFactors(paperText: string): number[] {
  const factors: number[] = [];
  const patterns = [
    new RegExp(String.raw`\b${RATIO_LABELS}[^0-9\n]{0,25}?(\d+(?:\.\d+)?)`, "gi"),
    new RegExp(String.raw`\b${RATIO_ABBREVIATIONS}\b[^0-9\n]{0,15}?(\d+(?:\.\d+)?)`, "g"),
  ];
  for (const pattern of patterns) {
    for (const match of paperText.matchAll(pattern)) {
      const value = Number(match[1]);
      if (Number.isFinite(value) && value > 0) factors.push(value);
    }
  }
  return factors;
}

function foldFactors(paperText: string): number[] {
  const factors: number[] = [];
  for (const match of paperText.matchAll(new RegExp(String.raw`\b${NUMBER}[\s-]?(?:fold|times)\b`, "gi"))) {
    factors.push(parseNumber(match[1]));
  }
  return factors;
}

function lexicalFactors(paperText: string): number[] {
  const factors: number[] = [];
  if (/\b(?:doubl\w*|twice)\b/i.test(paperText)) factors.push(2);
  if (/\btripl\w*\b/i.test(paperText)) factors.push(3);
  if (/\bquadrupl\w*\b/i.test(paperText)) factors.push(4);
  if (/\b(?:half|halved|halving|halves)\b/i.test(paperText)) factors.push(0.5);
  return factors;
}

export function paperFactors(paperText: string): number[] {
  return [
    ...foldFactors(paperText),
    ...lexicalFactors(paperText),
    ...ratioFactors(paperText),
    ...percentFactors(paperText),
  ].filter((factor) => Number.isFinite(factor));
}

export function factorFoundInPaper(factor: number, paperText: string): boolean {
  return paperFactors(paperText).some((candidate) => Math.abs(candidate - factor) / factor <= FACTOR_TOLERANCE);
}

const FIGURE_PATTERN = new RegExp(
  String.raw`\d+(?:\.\d+)?\s*%|\b${RATIO_ABBREVIATIONS}\b|${RATIO_LABELS}|\d[\s-]?fold|\btimes\b|β`,
  "i",
);

export function hasFigures(sentence: string): boolean {
  return FIGURE_PATTERN.test(sentence);
}

export function sizeFlagFor(result: AnalysisClaim, paperText: string): ExtendedFlag | null {
  if (result.isAdvice) return null;
  const unmatched = findSizeMentions(result.articleSentence.text).find(
    (mention) => !factorFoundInPaper(mention.factor, paperText),
  );
  if (!unmatched) return null;
  const evidence: Quote[] = [result.articleSentence];
  if (result.paperSentence && hasFigures(result.paperSentence.text)) evidence.push(result.paperSentence);
  return {
    type: "size_not_found",
    claimId: result.id,
    explanation: `The article says '${unmatched.word}'. We couldn't find a matching figure in the paper.`,
    evidence,
  };
}
