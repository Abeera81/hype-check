import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { generateJson, STAGE_TIERS, type GenerateDeps } from "@/lib/gemini";
import { compareStrength } from "@/lib/pipeline/compare";
import { rateStrength, RATING_BATCH_SIZE } from "@/lib/pipeline/rateStrength";
import {
  buildZeroShotSystem,
  buildZeroShotUser,
  zeroShotOutputSchema,
} from "@/lib/prompts/zeroShotLabel";
import type { Strength } from "@/lib/schemas";
import type { BenchmarkRow, BenchmarkSplit, EvalLabel } from "./benchmark";
import type { EvalSystemName } from "./cli";

export const ZERO_SHOT_BATCH_SIZE = 10;

export type EvalRecord = {
  system: EvalSystemName;
  split: BenchmarkSplit;
  id: string;
  model: string;
  gold: { label: EvalLabel; pressStrength: Strength; abstractStrength: Strength };
  predicted: {
    label: EvalLabel | null;
    pressStrength?: Strength | null;
    abstractStrength?: Strength | null;
  };
  at: string;
};

export type SystemContext = {
  split: BenchmarkSplit;
  deps: GenerateDeps;
  emit: (record: EvalRecord) => void;
  now?: () => Date;
};

export function parseRecords(text: string): EvalRecord[] {
  const records: EvalRecord[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      records.push(JSON.parse(trimmed) as EvalRecord);
    } catch {
      continue;
    }
  }
  return records;
}

export function readRecords(file: string): EvalRecord[] {
  if (!existsSync(file)) return [];
  return parseRecords(readFileSync(file, "utf8"));
}

export function appendRecord(file: string, record: EvalRecord): void {
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(record)}\n`);
}

export function doneIds(records: EvalRecord[]): Set<string> {
  return new Set(records.map((record) => record.id));
}

export function runFilePath(
  outDir: string,
  split: BenchmarkSplit,
  system: EvalSystemName,
  modelKey: string,
  tag = "v1",
): string {
  const suffix = system === "majority" ? "" : `-${modelKey}${tag === "v1" ? "" : `-${tag}`}`;
  return path.join(outDir, `${split}-${system}${suffix}.jsonl`);
}

export type ParsedRunFile = {
  split: BenchmarkSplit;
  system: EvalSystemName;
  modelKey: string;
  tag: string;
};

const RUN_FILE_PATTERN =
  /^(train|test)-(majority|zeroshot|hype)(?:-(lite|fallback))?(?:-([a-z0-9]+(?:-[a-z0-9]+)*))?\.jsonl$/;

export function parseRunFileName(name: string): ParsedRunFile | null {
  const match = RUN_FILE_PATTERN.exec(name);
  if (!match) return null;
  return {
    split: match[1] as BenchmarkSplit,
    system: match[2] as EvalSystemName,
    modelKey: match[3] ?? "lite",
    tag: match[4] ?? "v1",
  };
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) chunks.push(items.slice(start, start + size));
  return chunks;
}

function baseRecord(
  system: EvalSystemName,
  context: SystemContext,
  row: BenchmarkRow,
  model: string,
): Omit<EvalRecord, "predicted"> {
  return {
    system,
    split: context.split,
    id: row.id,
    model,
    gold: { label: row.label, pressStrength: row.pressStrength, abstractStrength: row.abstractStrength },
    at: (context.now?.() ?? new Date()).toISOString(),
  };
}

export function runMajority(
  rows: BenchmarkRow[],
  majority: EvalLabel,
  context: SystemContext,
  done: Set<string>,
): number {
  let written = 0;
  for (const row of rows) {
    if (done.has(row.id)) continue;
    context.emit({ ...baseRecord("majority", context, row, "none"), predicted: { label: majority } });
    written += 1;
  }
  return written;
}

export async function runZeroShot(
  rows: BenchmarkRow[],
  context: SystemContext,
  done: Set<string>,
): Promise<{ written: number; missing: number }> {
  let written = 0;
  let missing = 0;
  const pending = rows.filter((row) => !done.has(row.id));
  for (const batch of chunk(pending, ZERO_SHOT_BATCH_SIZE)) {
    const result = await generateJson({
      model: STAGE_TIERS.zeroShotLabel,
      stage: "zeroShotLabel",
      system: buildZeroShotSystem(),
      user: buildZeroShotUser(batch.map((row, id) => ({ id, press: row.press, abstract: row.abstract }))),
      schema: zeroShotOutputSchema,
      deps: context.deps,
    });
    const labels = new Map<number, EvalLabel>();
    for (const entry of result.data.labels) {
      if (entry.id < 0 || entry.id >= batch.length || labels.has(entry.id)) continue;
      labels.set(entry.id, entry.label === "same" ? "matches" : entry.label);
    }
    batch.forEach((row, id) => {
      const label = labels.get(id) ?? null;
      if (label === null) missing += 1;
      context.emit({ ...baseRecord("zeroshot", context, row, result.modelId), predicted: { label } });
      written += 1;
    });
  }
  return { written, missing };
}

export async function runHype(
  rows: BenchmarkRow[],
  context: SystemContext,
  done: Set<string>,
): Promise<{ written: number; unrated: number }> {
  let written = 0;
  let unrated = 0;
  const pending = rows.filter((row) => !done.has(row.id));
  for (const batch of chunk(pending, RATING_BATCH_SIZE)) {
    const result = await rateStrength(
      batch.flatMap((row) => [
        { key: `press:${row.id}`, text: row.press, role: "article" as const },
        { key: `abstract:${row.id}`, text: row.abstract, role: "paper" as const },
      ]),
      context.deps,
    );
    unrated += result.unrated;
    for (const row of batch) {
      const pressStrength = result.ratings.get(`press:${row.id}`) ?? null;
      const abstractStrength = result.ratings.get(`abstract:${row.id}`) ?? null;
      const label = compareStrength(pressStrength, abstractStrength);
      context.emit({
        ...baseRecord("hype", context, row, result.model ?? "unknown"),
        predicted: { label: label === "unpaired" ? null : label, pressStrength, abstractStrength },
      });
      written += 1;
    }
  }
  return { written, unrated };
}
