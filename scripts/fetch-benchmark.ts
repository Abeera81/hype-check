import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  benchmarkPath,
  benchmarkRowSchema,
  EXPECTED_ROWS,
  type BenchmarkSplit,
} from "@/lib/eval/benchmark";
import { safeFetch } from "@/lib/safeFetch";

const DATASET = "copenlu/scientific-exaggeration-detection";
const ROWS_URL = "https://datasets-server.huggingface.co/rows";
const PAGE_SIZE = 100;
const OUT_DIR = "eval/data";
const SPLITS: BenchmarkSplit[] = ["train", "test"];

type RowsResponse = { rows: Array<{ row: unknown }>; num_rows_total: number };

async function fetchPage(split: BenchmarkSplit, offset: number): Promise<RowsResponse> {
  const params = new URLSearchParams({
    dataset: DATASET,
    config: "default",
    split,
    offset: String(offset),
    length: String(PAGE_SIZE),
  });
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await safeFetch(`${ROWS_URL}?${params.toString()}`, {
        accept: ["json"],
        timeoutMs: 30000,
      });
      return JSON.parse(response.body) as RowsResponse;
    } catch (error) {
      if (attempt >= 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
}

async function fetchSplit(split: BenchmarkSplit): Promise<unknown[]> {
  const rows: unknown[] = [];
  let total = EXPECTED_ROWS[split];
  for (let offset = 0; offset < total; offset += PAGE_SIZE) {
    const page = await fetchPage(split, offset);
    total = page.num_rows_total;
    for (const entry of page.rows) rows.push(benchmarkRowSchema.parse(entry.row));
  }
  if (rows.length !== EXPECTED_ROWS[split]) {
    throw new Error(`${split}: expected ${EXPECTED_ROWS[split]} rows but received ${rows.length}`);
  }
  return rows;
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  for (const split of SPLITS) {
    const rows = await fetchSplit(split);
    const file = benchmarkPath(split, OUT_DIR);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(rows));
    console.log(`${split}: ${rows.length} rows written to ${file}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
