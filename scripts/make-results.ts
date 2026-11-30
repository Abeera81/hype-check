import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { BenchmarkSplit } from "@/lib/eval/benchmark";
import { renderResults, summarizeGroup, type RecordGroup } from "@/lib/eval/results";
import { parseRunFileName, readRecords, type EvalRecord } from "@/lib/eval/runner";

const RUNS_DIR = "eval/runs";
const OUT_FILE = "eval/RESULTS.md";
const TUNING_LOG = "eval/tuning-log.md";
const BASE_TAG = "v1";

function main() {
  const majorityBySplit = new Map<BenchmarkSplit, EvalRecord[]>();
  const tagged = new Map<string, RecordGroup>();

  for (const name of readdirSync(RUNS_DIR).sort()) {
    const parsed = parseRunFileName(name);
    if (!parsed) continue;
    const { split, system, modelKey, tag } = parsed;
    const records = readRecords(path.join(RUNS_DIR, name));
    if (system === "majority") {
      majorityBySplit.set(split, records);
      continue;
    }
    const key = `${split}:${modelKey}:${tag}`;
    const group = tagged.get(key) ?? { split, modelKey, tag, records: [] };
    group.records.push(...records);
    tagged.set(key, group);
  }

  const groups = [...tagged.values()];
  for (const group of groups) {
    const hasZeroShot = group.records.some((record) => record.system === "zeroshot");
    if (hasZeroShot) continue;
    const base = tagged.get(`${group.split}:${group.modelKey}:${BASE_TAG}`);
    if (base) group.records.push(...base.records.filter((record) => record.system === "zeroshot"));
  }

  const summaries = groups
    .map((group) => ({ ...group, records: [...group.records, ...(majorityBySplit.get(group.split) ?? [])] }))
    .sort(
      (a, b) =>
        a.split.localeCompare(b.split) || a.modelKey.localeCompare(b.modelKey) || a.tag.localeCompare(b.tag),
    )
    .map(summarizeGroup);

  const date = new Date().toISOString().slice(0, 10);
  const tuningLog = existsSync(TUNING_LOG) ? readFileSync(TUNING_LOG, "utf8") : undefined;
  writeFileSync(OUT_FILE, renderResults(summaries, { date, tuningLog }));
  console.log(`${OUT_FILE} written from ${summaries.length} group(s)`);
}

main();
