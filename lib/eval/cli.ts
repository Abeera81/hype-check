import type { BenchmarkSplit } from "./benchmark";

export type EvalSystemName = "majority" | "zeroshot" | "hype";
export type EvalModelKey = "lite" | "fallback";

export type EvalArgs = {
  split: BenchmarkSplit;
  limit?: number;
  stratified: boolean;
  model: EvalModelKey;
  resume: boolean;
  tag: string;
  systems: EvalSystemName[];
  delayMs: number;
  maxRequests: number;
  outDir: string;
};

const SYSTEMS: EvalSystemName[] = ["majority", "zeroshot", "hype"];

function readInteger(name: string, value: string | undefined, minimum: number): number {
  const parsed = Number(value);
  if (value === undefined || !Number.isInteger(parsed) || parsed < minimum) {
    throw new Error(`${name} needs an integer of at least ${minimum}`);
  }
  return parsed;
}

export function parseEvalArgs(argv: string[]): EvalArgs {
  const args: EvalArgs = {
    split: "train",
    stratified: false,
    model: "lite",
    resume: false,
    tag: "v1",
    systems: [...SYSTEMS],
    delayMs: 4000,
    maxRequests: 10,
    outDir: "eval/runs",
  };

  for (let position = 0; position < argv.length; position++) {
    const flag = argv[position];
    const value = argv[position + 1];
    switch (flag) {
      case "--split":
        if (value !== "train" && value !== "test") throw new Error("--split must be train or test");
        args.split = value;
        position += 1;
        break;
      case "--limit":
        args.limit = readInteger("--limit", value, 1);
        position += 1;
        break;
      case "--stratified":
        args.stratified = true;
        break;
      case "--resume":
        args.resume = true;
        break;
      case "--tag":
        if (!value || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) throw new Error("--tag must be lowercase letters and digits, optionally joined by single hyphens");
        args.tag = value;
        position += 1;
        break;
      case "--model":
        if (value !== "lite" && value !== "fallback") throw new Error("--model must be lite or fallback");
        args.model = value;
        position += 1;
        break;
      case "--systems": {
        const requested = (value ?? "").split(",").map((name) => name.trim());
        if (requested.length === 0 || requested.some((name) => !SYSTEMS.includes(name as EvalSystemName))) {
          throw new Error(`--systems must be a comma list of ${SYSTEMS.join(", ")}`);
        }
        args.systems = requested as EvalSystemName[];
        position += 1;
        break;
      }
      case "--delay-ms":
        args.delayMs = readInteger("--delay-ms", value, 0);
        position += 1;
        break;
      case "--max-requests":
        args.maxRequests = readInteger("--max-requests", value, 1);
        position += 1;
        break;
      case "--out-dir":
        if (!value) throw new Error("--out-dir needs a path");
        args.outDir = value;
        position += 1;
        break;
      default:
        throw new Error(`Unknown flag ${flag}`);
    }
  }

  if (args.stratified && args.limit === undefined) throw new Error("--stratified needs --limit");
  return args;
}
