import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { Strength } from "@/lib/schemas";

export const EVAL_LABELS = ["matches", "exaggerates", "downplays"] as const;
export type EvalLabel = (typeof EVAL_LABELS)[number];

export const STRENGTH_LABELS = ["0", "1", "2", "3"] as const;
export type StrengthLabel = (typeof STRENGTH_LABELS)[number];

export type BenchmarkSplit = "train" | "test";

export const EXPECTED_ROWS: Record<BenchmarkSplit, number> = { train: 100, test: 563 };

export const benchmarkRowSchema = z.object({
  original_file_id: z.string(),
  press_release_conclusion: z.string().min(1),
  press_release_strength: z.number().int().min(0).max(3),
  abstract_conclusion: z.string().min(1),
  abstract_strength: z.number().int().min(0).max(3),
  exaggeration_label: z.enum(["same", "exaggerates", "downplays"]),
});

export type RawBenchmarkRow = z.infer<typeof benchmarkRowSchema>;

export type BenchmarkRow = {
  id: string;
  fileId: string;
  press: string;
  pressStrength: Strength;
  abstract: string;
  abstractStrength: Strength;
  label: EvalLabel;
};

export function mapLabel(label: RawBenchmarkRow["exaggeration_label"]): EvalLabel {
  return label === "same" ? "matches" : label;
}

export function toBenchmarkRows(split: BenchmarkSplit, raw: unknown[]): BenchmarkRow[] {
  return raw.map((entry, index) => {
    const row = benchmarkRowSchema.parse(entry);
    return {
      id: `${split}-${index}`,
      fileId: row.original_file_id,
      press: row.press_release_conclusion,
      pressStrength: row.press_release_strength as Strength,
      abstract: row.abstract_conclusion,
      abstractStrength: row.abstract_strength as Strength,
      label: mapLabel(row.exaggeration_label),
    };
  });
}

export function benchmarkPath(split: BenchmarkSplit, dir = "eval/data"): string {
  return path.join(dir, `${split}.json`);
}

export function loadBenchmark(split: BenchmarkSplit, dir = "eval/data"): BenchmarkRow[] {
  const file = benchmarkPath(split, dir);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new Error(`Benchmark file ${file} not found. Run npm run eval:fetch first.`);
  }
  return toBenchmarkRows(split, JSON.parse(text) as unknown[]);
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let position = copy.length - 1; position > 0; position--) {
    const swap = Math.floor(random() * (position + 1));
    [copy[position], copy[swap]] = [copy[swap], copy[position]];
  }
  return copy;
}

export type SelectOptions = { limit?: number; stratified?: boolean; seed?: number };

export function selectRows(rows: BenchmarkRow[], options: SelectOptions = {}): BenchmarkRow[] {
  const { limit, stratified = false, seed = 42 } = options;
  if (limit === undefined || limit >= rows.length) return rows;
  if (!stratified) return rows.slice(0, limit);

  const groups = new Map<EvalLabel, BenchmarkRow[]>();
  for (const label of EVAL_LABELS) groups.set(label, rows.filter((row) => row.label === label));

  const quotas = EVAL_LABELS.map((label) => {
    const exact = ((groups.get(label)?.length ?? 0) * limit) / rows.length;
    return { label, whole: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  let assigned = quotas.reduce((sum, quota) => sum + quota.whole, 0);
  const byRemainder = [...quotas].sort((a, b) => b.remainder - a.remainder);
  for (const quota of byRemainder) {
    if (assigned >= limit) break;
    quota.whole += 1;
    assigned += 1;
  }

  const random = seededRandom(seed);
  const picked = new Set<string>();
  for (const quota of quotas) {
    const pool = shuffled(groups.get(quota.label) ?? [], random);
    for (const row of pool.slice(0, quota.whole)) picked.add(row.id);
  }
  return rows.filter((row) => picked.has(row.id));
}
