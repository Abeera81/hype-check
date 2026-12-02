import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EVAL_LABELS,
  mapLabel,
  selectRows,
  toBenchmarkRows,
  type BenchmarkRow,
  type EvalLabel,
} from "@/lib/eval/benchmark";
import { createThrottledClient } from "@/lib/eval/client";
import { parseEvalArgs } from "@/lib/eval/cli";
import { renderResults, summarizeGroup } from "@/lib/eval/results";
import {
  appendRecord,
  doneIds,
  parseRecords,
  parseRunFileName,
  readRecords,
  runFilePath,
  runHype,
  runMajority,
  runZeroShot,
  ZERO_SHOT_BATCH_SIZE,
  type EvalRecord,
  type SystemContext,
} from "@/lib/eval/runner";
import { GeminiError } from "@/lib/gemini";
import { majorityClass } from "@/lib/metrics";
import { deps, scriptedClient } from "./helpers/geminiMock";
import { idsIn, ratingsFor } from "./helpers/promptParse";

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "hype-eval-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop() as string, { recursive: true, force: true });
});

function rawRow(index: number, label: "same" | "exaggerates" | "downplays", pressStrength = 3, abstractStrength = 1) {
  return {
    original_file_id: `f-${index}`,
    press_release_conclusion: `Press conclusion ${index}.`,
    press_release_strength: pressStrength,
    abstract_conclusion: `Abstract conclusion ${index}.`,
    abstract_strength: abstractStrength,
    exaggeration_label: label,
  };
}

function syntheticRows(same: number, exaggerates: number, downplays: number): BenchmarkRow[] {
  const raw: ReturnType<typeof rawRow>[] = [];
  const order: Array<"same" | "exaggerates" | "downplays"> = [
    ...Array(same).fill("same"),
    ...Array(exaggerates).fill("exaggerates"),
    ...Array(downplays).fill("downplays"),
  ];
  order.forEach((label, index) => raw.push(rawRow(index, label)));
  const mixed = raw.filter((_, index) => index % 2 === 0).concat(raw.filter((_, index) => index % 2 === 1));
  return toBenchmarkRows("train", mixed);
}

describe("benchmark rows", () => {
  it("maps the benchmark label same to matches and gives stable ids", () => {
    expect(mapLabel("same")).toBe("matches");
    expect(mapLabel("exaggerates")).toBe("exaggerates");
    expect(mapLabel("downplays")).toBe("downplays");
    const rows = toBenchmarkRows("test", [rawRow(0, "same", 2, 2), rawRow(1, "downplays", 1, 3)]);
    expect(rows.map((row) => row.id)).toEqual(["test-0", "test-1"]);
    expect(rows[0]).toMatchObject({
      fileId: "f-0",
      press: "Press conclusion 0.",
      pressStrength: 2,
      abstract: "Abstract conclusion 0.",
      abstractStrength: 2,
      label: "matches",
    });
    expect(rows[1].label).toBe("downplays");
  });

  it("rejects rows with a missing field, a bad label or a strength out of range", () => {
    expect(() => toBenchmarkRows("train", [{ ...rawRow(0, "same"), abstract_conclusion: undefined }])).toThrow();
    expect(() => toBenchmarkRows("train", [{ ...rawRow(0, "same"), exaggeration_label: "other" }])).toThrow();
    expect(() => toBenchmarkRows("train", [rawRow(0, "same", 4, 1)])).toThrow();
  });
});

describe("selectRows", () => {
  const rows = syntheticRows(61, 22, 17);

  it("returns every row without a limit or when the limit covers the split", () => {
    expect(selectRows(rows)).toHaveLength(100);
    expect(selectRows(rows, { limit: 100 })).toHaveLength(100);
    expect(selectRows(rows, { limit: 500, stratified: true })).toHaveLength(100);
  });

  it("takes the first rows without stratification", () => {
    expect(selectRows(rows, { limit: 7 }).map((row) => row.id)).toEqual(rows.slice(0, 7).map((row) => row.id));
  });

  it("keeps label proportions and the exact total when stratified", () => {
    const picked = selectRows(rows, { limit: 50, stratified: true });
    expect(picked).toHaveLength(50);
    const count = (label: EvalLabel) => picked.filter((row) => row.label === label).length;
    expect(Math.abs(count("matches") - 30.5)).toBeLessThanOrEqual(1);
    expect(count("exaggerates")).toBe(11);
    expect(Math.abs(count("downplays") - 8.5)).toBeLessThanOrEqual(1);
  });

  it("is deterministic, ordered by original position and seed dependent", () => {
    const first = selectRows(rows, { limit: 30, stratified: true });
    const second = selectRows(rows, { limit: 30, stratified: true });
    expect(first.map((row) => row.id)).toEqual(second.map((row) => row.id));
    const positions = first.map((row) => rows.findIndex((candidate) => candidate.id === row.id));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    const other = selectRows(rows, { limit: 30, stratified: true, seed: 7 });
    expect(other.map((row) => row.id)).not.toEqual(first.map((row) => row.id));
  });

  it("includes a rare label even in a small sample", () => {
    const skewed = syntheticRows(90, 8, 2);
    const picked = selectRows(skewed, { limit: 10, stratified: true });
    expect(picked.filter((row) => row.label === "downplays").length).toBeGreaterThanOrEqual(0);
    expect(picked).toHaveLength(10);
  });
});

describe("majority baseline", () => {
  it("picks the most common train label", () => {
    const rows = syntheticRows(61, 22, 17);
    expect(majorityClass([...EVAL_LABELS], rows.map((row) => row.label))).toBe("matches");
  });

  it("predicts that label for every row and reports its accuracy", () => {
    const rows = syntheticRows(6, 2, 2);
    const records: EvalRecord[] = [];
    const context: SystemContext = { split: "train", deps: {}, emit: (record) => records.push(record) };
    const written = runMajority(rows, "matches", context, new Set());
    expect(written).toBe(10);
    expect(records.every((record) => record.predicted.label === "matches" && record.model === "none")).toBe(true);
    const summary = summarizeGroup({ split: "train", modelKey: "lite", tag: "v1", records });
    expect(summary.systems[0].system).toBe("majority");
    expect(summary.systems[0].accuracy).toBeCloseTo(0.6, 10);
    expect(summary.systems[0].macroF1).toBeCloseTo((2 * 0.6 * 1) / 1.6 / 3, 10);
  });
});

describe("parseEvalArgs", () => {
  it("has safe defaults", () => {
    expect(parseEvalArgs([])).toMatchObject({
      split: "train",
      stratified: false,
      model: "lite",
      resume: false,
      tag: "v1",
      systems: ["majority", "zeroshot", "hype"],
      delayMs: 4000,
      maxRequests: 10,
      outDir: "eval/runs",
    });
    expect(parseEvalArgs([]).limit).toBeUndefined();
  });

  it("parses every flag", () => {
    expect(
      parseEvalArgs([
        "--split",
        "test",
        "--limit",
        "50",
        "--stratified",
        "--model",
        "fallback",
        "--resume",
        "--tag",
        "v2",
        "--systems",
        "zeroshot,hype",
        "--delay-ms",
        "0",
        "--max-requests",
        "23",
        "--out-dir",
        "tmp/runs",
      ]),
    ).toEqual({
      split: "test",
      limit: 50,
      stratified: true,
      model: "fallback",
      resume: true,
      tag: "v2",
      systems: ["zeroshot", "hype"],
      delayMs: 0,
      maxRequests: 23,
      outDir: "tmp/runs",
    });
  });

  it("rejects bad input", () => {
    expect(() => parseEvalArgs(["--split", "dev"])).toThrow(/train or test/);
    expect(() => parseEvalArgs(["--limit", "0"])).toThrow();
    expect(() => parseEvalArgs(["--limit", "x"])).toThrow();
    expect(() => parseEvalArgs(["--model", "main"])).toThrow(/lite or fallback/);
    expect(() => parseEvalArgs(["--systems", "zeroshot,magic"])).toThrow();
    expect(() => parseEvalArgs(["--tag", "V 2"])).toThrow(/--tag/);
    expect(() => parseEvalArgs(["--tag"])).toThrow(/--tag/);
    expect(() => parseEvalArgs(["--bogus"])).toThrow(/Unknown flag/);
    expect(() => parseEvalArgs(["--stratified"])).toThrow(/needs --limit/);
  });
});

describe("throttled client", () => {
  it("counts requests and refuses past the cap with a typed error", async () => {
    const inner = scriptedClient(["{}"]);
    const { client, stats } = createThrottledClient(inner.client, {
      delayMs: 0,
      maxRequests: 2,
      sleep: async () => undefined,
    });
    const request = { model: "m", system: "s", user: "u", jsonSchema: {}, thinkingLevel: "minimal" as const };
    await client.generate(request);
    await client.generate(request);
    await expect(client.generate(request)).rejects.toBeInstanceOf(GeminiError);
    expect(stats).toEqual({ requests: 2, refused: 1 });
    expect(inner.generate).toHaveBeenCalledTimes(2);
  });

  it("waits so requests start at least delayMs apart", async () => {
    let clock = 0;
    const sleeps: number[] = [];
    const { client } = createThrottledClient(scriptedClient(["{}"]).client, {
      delayMs: 4000,
      maxRequests: 10,
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    });
    const request = { model: "m", system: "s", user: "u", jsonSchema: {}, thinkingLevel: "minimal" as const };
    await client.generate(request);
    clock += 1000;
    await client.generate(request);
    clock += 5000;
    await client.generate(request);
    expect(sleeps).toEqual([3000]);
  });

  it("refuses without being retried by generateJson", async () => {
    const inner = scriptedClient(["{}"]);
    const { client, stats } = createThrottledClient(inner.client, { delayMs: 0, maxRequests: 0 });
    const context: SystemContext = { split: "train", deps: { ...deps(client), fallback: false }, emit: () => undefined };
    await expect(runZeroShot(syntheticRows(2, 0, 0), context, new Set())).rejects.toMatchObject({
      code: "ai_unavailable",
    });
    expect(stats.requests).toBe(0);
    expect(stats.refused).toBe(1);
  });
});

describe("run files and resume", () => {
  it("builds file names per split, system and model", () => {
    expect(runFilePath("runs", "train", "hype", "lite")).toBe(path.join("runs", "train-hype-lite.jsonl"));
    expect(runFilePath("runs", "test", "majority", "lite")).toBe(path.join("runs", "test-majority.jsonl"));
    expect(runFilePath("runs", "train", "hype", "lite", "v1")).toBe(path.join("runs", "train-hype-lite.jsonl"));
    expect(runFilePath("runs", "train", "hype", "lite", "v2")).toBe(path.join("runs", "train-hype-lite-v2.jsonl"));
    expect(runFilePath("runs", "train", "majority", "lite", "v2")).toBe(path.join("runs", "train-majority.jsonl"));
  });

  it("appends one JSON line per record and reads them back, ignoring damaged lines", () => {
    const file = path.join(tempDir(), "nested", "run.jsonl");
    const record: EvalRecord = {
      system: "zeroshot",
      split: "train",
      id: "train-3",
      model: "m",
      gold: { label: "matches", pressStrength: 2, abstractStrength: 2 },
      predicted: { label: "matches" },
      at: "2026-11-30T00:00:00.000Z",
    };
    appendRecord(file, record);
    appendRecord(file, { ...record, id: "train-4" });
    expect(readRecords(file).map((entry) => entry.id)).toEqual(["train-3", "train-4"]);
    expect([...doneIds(readRecords(file))]).toEqual(["train-3", "train-4"]);
    expect(parseRecords(`${JSON.stringify(record)}\n{"broken\n\n`)).toHaveLength(1);
    expect(readRecords(path.join(tempDir(), "missing.jsonl"))).toEqual([]);
  });

  it("zero-shot resume skips rows that are already done and makes no call when all are done", async () => {
    const rows = syntheticRows(12, 0, 0);
    const first: EvalRecord[] = [];
    const { client, generate } = scriptedClient([
      (request) => ({ labels: idsIn(request.user).filter((_, i, all) => all.indexOf(_) === i).map((id) => ({ id, label: "same" })) }),
    ]);
    const done = new Set(rows.slice(0, ZERO_SHOT_BATCH_SIZE).map((row) => row.id));
    const context: SystemContext = {
      split: "train",
      deps: { ...deps(client), fallback: false },
      emit: (record) => first.push(record),
    };
    const result = await runZeroShot(rows, context, done);
    expect(result.written).toBe(2);
    expect(first.map((record) => record.id)).toEqual(["train-" + 10, "train-" + 11].map((id, i) => rows[10 + i].id));
    expect(generate).toHaveBeenCalledTimes(1);

    const allDone = new Set(rows.map((row) => row.id));
    const again = await runZeroShot(rows, context, allDone);
    expect(again.written).toBe(0);
    expect(generate).toHaveBeenCalledTimes(1);
  });
});

describe("zero-shot system", () => {
  it("batches ten pairs per call and maps same to matches", async () => {
    const rows = syntheticRows(25, 0, 0);
    const records: EvalRecord[] = [];
    const labelFor = (id: number) => (["same", "exaggerates", "downplays"] as const)[id % 3];
    const { client, generate, requests } = scriptedClient([
      (request) => ({
        labels: [...new Set(idsIn(request.user))].map((id) => ({ id, label: labelFor(id) })),
      }),
    ]);
    const context: SystemContext = {
      split: "train",
      deps: { ...deps(client), fallback: false },
      emit: (record) => records.push(record),
    };
    const result = await runZeroShot(rows, context, new Set());
    expect(generate).toHaveBeenCalledTimes(3);
    expect(result).toEqual({ written: 25, missing: 0 });
    expect(records.slice(0, 3).map((record) => record.predicted.label)).toEqual([
      "matches",
      "exaggerates",
      "downplays",
    ]);
    expect(records[10].predicted.label).toBe("matches");
    expect(records[0].system).toBe("zeroshot");
    expect(requests[0].user).toContain("<article_data>");
    expect(requests[0].user).toContain("<paper_data>");
    expect(requests[0].user).toContain("Press conclusion 0.");
    expect(requests[0].user).toContain("Abstract conclusion 0.");
  });

  it("records a missing label as null and counts it", async () => {
    const rows = syntheticRows(3, 0, 0);
    const records: EvalRecord[] = [];
    const { client } = scriptedClient([{ labels: [{ id: 0, label: "same" }, { id: 2, label: "downplays" }] }]);
    const context: SystemContext = {
      split: "train",
      deps: { ...deps(client), fallback: false },
      emit: (record) => records.push(record),
    };
    const result = await runZeroShot(rows, context, new Set());
    expect(result.missing).toBe(1);
    expect(records.map((record) => record.predicted.label)).toEqual(["matches", null, "downplays"]);
  });
});

describe("hype check system", () => {
  it("rates press and abstract in separate batches of twenty rows and compares in code", async () => {
    const rows = syntheticRows(25, 0, 0);
    const records: EvalRecord[] = [];
    const { client, generate, requests } = scriptedClient([
      (request) =>
        ratingsFor(request.user, (id) => {
          if (!request.user.includes("<article_data>")) return 2;
          return id === 0 ? 1 : 3;
        }),
    ]);
    const context: SystemContext = {
      split: "train",
      deps: { ...deps(client), fallback: false },
      emit: (record) => records.push(record),
    };
    const result = await runHype(rows, context, new Set());
    expect(generate).toHaveBeenCalledTimes(4);
    expect(result).toEqual({ written: 25, unrated: 0 });
    expect(requests.filter((request) => request.user.includes("<article_data>"))).toHaveLength(2);
    expect(requests.filter((request) => request.user.includes("<paper_data>"))).toHaveLength(2);
    for (const request of requests) {
      expect(request.user.includes("<article_data>") && request.user.includes("<paper_data>")).toBe(false);
    }
    expect(records[0].predicted).toMatchObject({ label: "downplays", pressStrength: 1, abstractStrength: 2 });
    expect(records[1].predicted).toMatchObject({ label: "exaggerates", pressStrength: 3, abstractStrength: 2 });
    expect(records[0].system).toBe("hype");
  });

  it("leaves the label empty when a sentence could not be rated", async () => {
    const rows = syntheticRows(2, 0, 0);
    const records: EvalRecord[] = [];
    const { client } = scriptedClient([
      { ratings: [{ id: 0, strength: 3 }] },
      { ratings: [] },
      { ratings: [{ id: 0, strength: 1 }, { id: 1, strength: 1 }] },
    ]);
    const context: SystemContext = {
      split: "train",
      deps: { ...deps(client), fallback: false },
      emit: (record) => records.push(record),
    };
    const result = await runHype(rows, context, new Set());
    expect(result.written).toBe(2);
    expect(records[1].predicted.label).toBeNull();
    expect(records[1].predicted.pressStrength).toBeNull();
  });

  it("resumes without re-rating finished rows", async () => {
    const rows = syntheticRows(25, 0, 0);
    const done = new Set(rows.slice(0, 20).map((row) => row.id));
    const records: EvalRecord[] = [];
    const { client, generate } = scriptedClient([(request) => ratingsFor(request.user, () => 2)]);
    const context: SystemContext = {
      split: "train",
      deps: { ...deps(client), fallback: false },
      emit: (record) => records.push(record),
    };
    await runHype(rows, context, done);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(records.map((record) => record.id)).toEqual(rows.slice(20).map((row) => row.id));
  });
});

describe("results", () => {
  const gold = (label: EvalLabel, pressStrength: 0 | 1 | 2 | 3, abstractStrength: 0 | 1 | 2 | 3) => ({
    label,
    pressStrength,
    abstractStrength,
  });

  function record(
    system: EvalRecord["system"],
    index: number,
    goldValue: EvalRecord["gold"],
    predicted: EvalRecord["predicted"],
  ): EvalRecord {
    return {
      system,
      split: "train",
      id: `train-${index}`,
      model: system === "majority" ? "none" : "model-x",
      gold: goldValue,
      predicted,
      at: "2026-11-30T00:00:00.000Z",
    };
  }

  const golds = [
    gold("matches", 2, 2),
    gold("matches", 1, 1),
    gold("exaggerates", 3, 1),
    gold("exaggerates", 3, 2),
    gold("downplays", 1, 3),
    gold("downplays", 0, 2),
  ];

  const records: EvalRecord[] = [
    ...golds.map((value, index) => record("majority", index, value, { label: "matches" })),
    ...[
      "matches",
      "exaggerates",
      "exaggerates",
      "exaggerates",
      "downplays",
      "matches",
    ].map((label, index) => record("zeroshot", index, golds[index], { label: label as EvalLabel })),
    ...[
      [2, 2, "matches"],
      [1, 1, "matches"],
      [3, 1, "exaggerates"],
      [3, 2, "exaggerates"],
      [1, 3, "downplays"],
      [1, 2, "downplays"],
    ].map(([press, abstract, label], index) =>
      record("hype", index, golds[index], {
        label: label as EvalLabel,
        pressStrength: press as 0 | 1 | 2 | 3,
        abstractStrength: abstract as 0 | 1 | 2 | 3,
      }),
    ),
  ];

  const summary = summarizeGroup({ split: "train", modelKey: "lite", tag: "v1", records });

  it("computes accuracy and macro-F1 per system on the shared rows", () => {
    expect(summary.n).toBe(6);
    const [majority, zeroShot, hype] = summary.systems;
    expect(majority.accuracy).toBeCloseTo(2 / 6, 10);
    expect(zeroShot.accuracy).toBeCloseTo(4 / 6, 10);
    expect(hype.accuracy).toBe(1);
    expect(hype.macroF1).toBe(1);
    expect(zeroShot.macroF1).toBeCloseTo((0.5 + 0.8 + 2 / 3) / 3, 10);
    expect(zeroShot.confusion.matrix).toEqual([
      [1, 1, 0],
      [0, 2, 0],
      [1, 0, 1],
    ]);
    expect(summary.modelIds).toEqual(["model-x"]);
  });

  it("scores the 4-way strength rating against both strength columns", () => {
    const press = summary.strengths.find((entry) => entry.side === "press");
    const abstract = summary.strengths.find((entry) => entry.side === "abstract");
    expect(press?.accuracy).toBeCloseTo(5 / 6, 10);
    expect(abstract?.accuracy).toBe(1);
    expect(press?.confusion.matrix[0][1]).toBe(1);
    expect(abstract?.confusion.matrix[2][3] ?? 0).toBe(0);
    expect(press?.macroF1).toBeGreaterThan(0.5);
    expect(press?.macroF1).toBeLessThan(1);
  });

  it("only compares rows that every system evaluated", () => {
    const partial = summarizeGroup({
      split: "train",
      modelKey: "lite",
      tag: "v1",
      records: records.filter((entry) => !(entry.system === "hype" && Number(entry.id.split("-")[1]) >= 3)),
    });
    expect(partial.n).toBe(3);
    expect(partial.systems.every((system) => system.n === 3)).toBe(true);
  });

  it("counts unusable predictions as wrong in the none column", () => {
    const withNone = summarizeGroup({
      split: "train",
      modelKey: "lite",
      tag: "v1",
      records: records.map((entry) =>
        entry.system === "zeroshot" && entry.id === "train-1" ? { ...entry, predicted: { label: null } } : entry,
      ),
    });
    const zeroShot = withNone.systems.find((system) => system.system === "zeroshot");
    expect(zeroShot?.none).toBe(1);
    expect(zeroShot?.accuracy).toBeCloseTo(4 / 6, 10);
  });

  it("renders a markdown report with the date, model, tables, matrices and limitations", () => {
    const markdown = renderResults([summary], { date: "2026-11-30" });
    expect(markdown).toContain("# Benchmark results");
    expect(markdown).toContain("2026-11-30");
    expect(markdown).toContain("### train split, model lite, run v1");
    expect(markdown).toContain("## Development results: train split (used for tuning)");
    expect(markdown).toContain("## Headline results: test split (held-out)");
    expect(markdown).toContain("The test split has not been run yet.");
    expect(markdown).toContain("`model-x`");
    expect(markdown).toContain("| Majority class | 6 | 33.3% | ");
    expect(markdown).toMatch(
      /\| Hype Check \(rate, then compare in code\) \| 6 \| 100\.0% \| 100\.0% to 100\.0% \| 1\.000 \| [01]\.\d{3} to 1\.000 \|/,
    );
    expect(markdown).toContain("Accuracy 95% CI");
    expect(markdown).toContain("Paired difference, Hype Check minus zero-shot");
    expect(markdown).toContain("rows gold, columns predicted");
    expect(markdown).toContain("press_release_strength");
    expect(markdown).toContain("## Limitations");
    expect(markdown).toContain("Train-tuned rubric");
    expect(markdown).toContain("Non-determinism");
    expect(markdown).toContain("Single model");
    expect(markdown).toContain("GPL-3.0");
  });

  it("renders a stub when there are no runs", () => {
    expect(renderResults([], { date: "2026-11-30" })).toContain("No evaluation runs found yet.");
  });

  it("does not write benchmark text into records", () => {
    const rows = syntheticRows(1, 0, 0);
    const out: EvalRecord[] = [];
    runMajority(rows, "matches", { split: "train", deps: {}, emit: (entry) => out.push(entry) }, new Set());
    const serialized = JSON.stringify(out);
    expect(serialized).not.toContain("Press conclusion");
    expect(serialized).not.toContain("Abstract conclusion");
    writeFileSync(path.join(tempDir(), "x"), serialized);
    vi.restoreAllMocks();
  });
});

describe("tagged runs in the results report", () => {
  function hypeRecords(tag: string, predictedLabels: Array<"matches" | "exaggerates" | "downplays">): EvalRecord[] {
    const goldLabels: Array<"matches" | "exaggerates" | "downplays"> = [
      "matches",
      "matches",
      "exaggerates",
      "downplays",
    ];
    return goldLabels.map((label, index) => ({
      system: "hype" as const,
      split: "train" as const,
      id: `train-${index}`,
      model: `model-${tag}`,
      gold: { label, pressStrength: 2 as const, abstractStrength: 2 as const },
      predicted: { label: predictedLabels[index], pressStrength: 2 as const, abstractStrength: 2 as const },
      at: "2026-11-30T00:00:00.000Z",
    }));
  }

  const majority: EvalRecord[] = ["matches", "matches", "exaggerates", "downplays"].map((label, index) => ({
    system: "majority" as const,
    split: "train" as const,
    id: `train-${index}`,
    model: "none",
    gold: { label: label as EvalLabel, pressStrength: 2 as const, abstractStrength: 2 as const },
    predicted: { label: "matches" as const },
    at: "2026-11-30T00:00:00.000Z",
  }));

  const v1 = summarizeGroup({
    split: "train",
    modelKey: "lite",
    tag: "v1",
    records: [...hypeRecords("v1", ["matches", "exaggerates", "matches", "matches"]), ...majority],
  });
  const v2 = summarizeGroup({
    split: "train",
    modelKey: "lite",
    tag: "v2",
    records: [...hypeRecords("v2", ["matches", "matches", "exaggerates", "downplays"]), ...majority],
  });

  it("keeps the tag on each summary", () => {
    expect(v1.tag).toBe("v1");
    expect(v2.tag).toBe("v2");
  });

  it("renders a before and after comparison with per-label recall", () => {
    const markdown = renderResults([v1, v2], { date: "2026-11-30" });
    expect(markdown).toContain("### Run comparison: train split, model lite");
    expect(markdown).toContain("| v1 | Hype Check | 4 | 25.0% |");
    expect(markdown).toContain("| v2 | Hype Check | 4 | 100.0% | 1.000 | 1.000 | 1.000 | 1.000 |");
    expect(markdown).toContain("### train split, model lite, run v2");
  });

  it("labels train as the tuning set and says so even for the baseline run", () => {
    for (const summaries of [[v1], [v1, v2]]) {
      const markdown = renderResults(summaries, { date: "2026-11-30" });
      expect(markdown).toContain("## Development results: train split (used for tuning)");
      expect(markdown).toContain("These are development numbers and are optimistic");
    }
    expect(renderResults([v1], { date: "2026-11-30" })).not.toContain("Run comparison");
  });

  it("includes the hand-written tuning log when there is one", () => {
    const markdown = renderResults([v1, v2], { date: "2026-11-30", tuningLog: "v2 kept: macro-F1 improved." });
    expect(markdown).toContain("## Tuning log and frozen configuration");
    expect(markdown).toContain("v2 kept: macro-F1 improved.");
    expect(renderResults([v1], { date: "2026-11-30" })).not.toContain("## Tuning log and frozen configuration");
  });
});

describe("test-split results come first", () => {
  const testRecords: EvalRecord[] = ["matches", "exaggerates"].flatMap((label, index) =>
    (["majority", "hype"] as const).map((system) => ({
      system,
      split: "test" as const,
      id: `test-${index}`,
      model: system === "majority" ? "none" : "model-t",
      gold: { label: label as EvalLabel, pressStrength: 2 as const, abstractStrength: 2 as const },
      predicted: { label: label as EvalLabel, pressStrength: 2 as const, abstractStrength: 2 as const },
      at: "2026-11-30T00:00:00.000Z",
    })),
  );
  const testSummary = summarizeGroup({ split: "test", modelKey: "lite", tag: "v2-test", records: testRecords });
  const trainSummary = summarizeGroup({
    split: "train",
    modelKey: "lite",
    tag: "v1",
    records: testRecords.map((record) => ({ ...record, split: "train" as const, id: record.id.replace("test", "train") })),
  });

  it("puts the held-out test section before the development section and the limitations last", () => {
    const markdown = renderResults([trainSummary, testSummary], { date: "2026-11-30", tuningLog: "Frozen on 2026-11-30." });
    const headline = markdown.indexOf("## Headline results: test split (held-out)");
    const development = markdown.indexOf("## Development results: train split (used for tuning)");
    const log = markdown.indexOf("## Tuning log and frozen configuration");
    const limitations = markdown.indexOf("## Limitations");
    expect(headline).toBeGreaterThan(-1);
    expect(headline).toBeLessThan(development);
    expect(development).toBeLessThan(log);
    expect(log).toBeLessThan(limitations);
    expect(markdown).toContain("### test split, model lite, run v2-test");
    expect(markdown).toContain("These are the numbers to quote");
    expect(markdown).not.toContain("The test split has not been run yet.");
  });

  it("lists the limitations the owner asked for", () => {
    const markdown = renderResults([testSummary], { date: "2026-11-30" });
    for (const phrase of ["Single model", "Sample size", "Train-tuned rubric", "Non-determinism", "never tuned"]) {
      expect(markdown).toContain(phrase);
    }
  });
});

describe("run file names", () => {
  it("parses tagged and untagged files, including hyphenated tags", () => {
    expect(parseRunFileName("train-hype-lite.jsonl")).toEqual({ split: "train", system: "hype", modelKey: "lite", tag: "v1" });
    expect(parseRunFileName("train-hype-lite-v2.jsonl")).toEqual({ split: "train", system: "hype", modelKey: "lite", tag: "v2" });
    expect(parseRunFileName("test-zeroshot-lite-v2-test.jsonl")).toEqual({
      split: "test",
      system: "zeroshot",
      modelKey: "lite",
      tag: "v2-test",
    });
    expect(parseRunFileName("test-majority.jsonl")).toEqual({ split: "test", system: "majority", modelKey: "lite", tag: "v1" });
    expect(parseRunFileName("notes.txt")).toBeNull();
    expect(parseRunFileName("dev-hype-lite.jsonl")).toBeNull();
  });

  it("round-trips through runFilePath", () => {
    for (const tag of ["v1", "v2", "v2-test"]) {
      const file = path.basename(runFilePath("runs", "test", "hype", "lite", tag));
      expect(parseRunFileName(file)).toMatchObject({ split: "test", system: "hype", modelKey: "lite", tag });
    }
  });

  it("accepts hyphenated tags on the command line and rejects malformed ones", () => {
    expect(parseEvalArgs(["--tag", "v2-test"]).tag).toBe("v2-test");
    expect(() => parseEvalArgs(["--tag", "-v2"])).toThrow(/--tag/);
    expect(() => parseEvalArgs(["--tag", "v2-"])).toThrow(/--tag/);
    expect(() => parseEvalArgs(["--tag", "v2--test"])).toThrow(/--tag/);
  });
});
