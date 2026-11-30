import { createGeminiClient, GeminiError } from "@/lib/gemini";
import { EVAL_LABELS, loadBenchmark, selectRows } from "@/lib/eval/benchmark";
import { createThrottledClient } from "@/lib/eval/client";
import { parseEvalArgs } from "@/lib/eval/cli";
import {
  appendRecord,
  doneIds,
  readRecords,
  runFilePath,
  runHype,
  runMajority,
  runZeroShot,
  type SystemContext,
} from "@/lib/eval/runner";
import { majorityClass } from "@/lib/metrics";

function modelIdFor(key: "lite" | "fallback"): string {
  const variable = key === "lite" ? "GEMINI_MODEL_LITE" : "GEMINI_MODEL_FALLBACK";
  const value = process.env[variable]?.trim();
  if (!value) throw new Error(`${variable} is not set`);
  return value;
}

async function main() {
  const args = parseEvalArgs(process.argv.slice(2));
  const allRows = loadBenchmark(args.split);
  const rows = selectRows(allRows, { limit: args.limit, stratified: args.stratified });
  const majority = majorityClass(
    [...EVAL_LABELS],
    loadBenchmark("train").map((row) => row.label),
  );

  console.log(
    `split=${args.split} tag=${args.tag} rows=${rows.length}/${allRows.length} stratified=${args.stratified} model=${args.model} systems=${args.systems.join(",")} maxRequests=${args.maxRequests} delayMs=${args.delayMs}`,
  );

  const needsModel = args.systems.some((system) => system !== "majority");
  let modelId = "none";
  let throttled: ReturnType<typeof createThrottledClient> | null = null;
  if (needsModel) {
    modelId = modelIdFor(args.model);
    throttled = createThrottledClient(createGeminiClient(), {
      delayMs: args.delayMs,
      maxRequests: args.maxRequests,
    });
    console.log(`pinned model: ${modelId} (fallback off)`);
  }

  let failure: unknown;
  for (const system of args.systems) {
    const file = runFilePath(args.outDir, args.split, system, args.model, args.tag);
    const existing = readRecords(file);
    if (existing.length > 0 && !args.resume) {
      throw new Error(`${file} already has ${existing.length} rows; pass --resume to continue it or remove it first`);
    }
    const done = doneIds(existing);
    const context: SystemContext = {
      split: args.split,
      deps: { client: throttled?.client, fallback: false, model: modelId },
      emit: (record) => appendRecord(file, record),
    };

    try {
      if (system === "majority") {
        const written = runMajority(rows, majority, context, done);
        console.log(`majority (${majority}): ${written} rows written`);
      } else if (system === "zeroshot") {
        const result = await runZeroShot(rows, context, done);
        console.log(`zeroshot: ${result.written} rows written, ${result.missing} without a label`);
      } else {
        const result = await runHype(rows, context, done);
        console.log(`hype: ${result.written} rows written, ${result.unrated} sentences unrated`);
      }
    } catch (error) {
      failure = error;
      const code = error instanceof GeminiError ? ` [${error.code}]` : "";
      console.error(`${system} stopped${code}: ${error instanceof Error ? error.message : String(error)}`);
      break;
    }
  }

  if (throttled) console.log(`requests used: ${throttled.stats.requests}`);
  if (failure) {
    console.error("Run stopped early; records written so far are kept. Re-run with --resume to continue.");
    process.exit(1);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
