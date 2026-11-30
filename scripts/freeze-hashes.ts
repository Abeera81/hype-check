import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const FROZEN_FILES = [
  "lib/prompts/rateStrength.ts",
  "lib/prompts/zeroShotLabel.ts",
  "lib/prompts/shared.ts",
  "lib/pipeline/rateStrength.ts",
  "lib/pipeline/compare.ts",
  "lib/gemini.ts",
  "lib/eval/runner.ts",
  "lib/eval/client.ts",
  "lib/eval/benchmark.ts",
  "lib/eval/cli.ts",
  "lib/schemas.ts",
  "lib/text.ts",
  "scripts/run-eval.ts",
];

for (const file of FROZEN_FILES) {
  const digest = createHash("sha256").update(readFileSync(file)).digest("hex");
  console.log(`${digest.slice(0, 16)}  ${file}`);
}
