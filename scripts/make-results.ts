import { readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { BenchmarkSplit } from "@/lib/eval/benchmark";
import { renderResults, summarizeGroup, type RecordGroup } from "@/lib/eval/results";
import { readRecords } from "@/lib/eval/runner";

const RUNS_DIR = "eval/runs";
const OUT_FILE = "eval/RESULTS.md";
const FILE_PATTERN = /^(train|test)-(majority|zeroshot|hype)(?:-(lite|fallback))?\.jsonl$/;

function main() {
  const groups = new Map<string, RecordGroup>();
  const majorityBySplit = new Map<BenchmarkSplit, ReturnType<typeof readRecords>>();

  for (const name of readdirSync(RUNS_DIR).sort()) {
    const match = FILE_PATTERN.exec(name);
    if (!match) continue;
    const split = match[1] as BenchmarkSplit;
    const system = match[2];
    const records = readRecords(path.join(RUNS_DIR, name));
    if (system === "majority") {
      majorityBySplit.set(split, records);
      continue;
    }
    const modelKey = match[3] ?? "lite";
    const key = `${split}:${modelKey}`;
    const group = groups.get(key) ?? { split, modelKey, records: [] };
    group.records.push(...records);
    groups.set(key, group);
  }

  const summaries = [...groups.values()]
    .map((group) => ({
      ...group,
      records: [...group.records, ...(majorityBySplit.get(group.split) ?? [])],
    }))
    .sort((a, b) => a.split.localeCompare(b.split) || a.modelKey.localeCompare(b.modelKey))
    .map(summarizeGroup);

  const date = new Date().toISOString().slice(0, 10);
  writeFileSync(OUT_FILE, renderResults(summaries, { date }));
  console.log(`${OUT_FILE} written from ${summaries.length} group(s)`);
}

main();
