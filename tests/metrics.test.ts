import { describe, expect, it } from "vitest";
import {
  accuracy,
  classMetrics,
  confusionMatrix,
  macroF1,
  majorityClass,
} from "@/lib/metrics";

const labels = ["a", "b", "c"] as const;
type Label = (typeof labels)[number];

const gold: Label[] = ["a", "a", "b", "b", "c", "c"];
const predicted: Array<Label | null> = ["a", "b", "b", "b", "c", "a"];

describe("confusion matrix", () => {
  it("counts gold rows against predicted columns", () => {
    const result = confusionMatrix([...labels], gold, predicted);
    expect(result.matrix).toEqual([
      [1, 1, 0],
      [0, 2, 0],
      [1, 0, 1],
    ]);
    expect(result.none).toEqual([0, 0, 0]);
  });

  it("counts rows with no prediction in a separate column", () => {
    const result = confusionMatrix([...labels], ["a", "b", "b"], [null, "b", null]);
    expect(result.matrix).toEqual([
      [0, 0, 0],
      [0, 1, 0],
      [0, 0, 0],
    ]);
    expect(result.none).toEqual([1, 1, 0]);
  });
});

describe("accuracy", () => {
  it("is correct predictions over all rows", () => {
    expect(accuracy(gold, predicted)).toBeCloseTo(4 / 6, 10);
  });

  it("counts a missing prediction as wrong and handles empty input", () => {
    expect(accuracy(["a", "b"], [null, "b"])).toBe(0.5);
    expect(accuracy([], [])).toBe(0);
  });
});

describe("per-class metrics and macro-F1 against a hand-computed example", () => {
  const metrics = classMetrics([...labels], gold, predicted);

  it("computes precision, recall and F1 per class", () => {
    expect(metrics[0]).toMatchObject({ label: "a", support: 2, predicted: 2 });
    expect(metrics[0].precision).toBeCloseTo(0.5, 10);
    expect(metrics[0].recall).toBeCloseTo(0.5, 10);
    expect(metrics[0].f1).toBeCloseTo(0.5, 10);

    expect(metrics[1]).toMatchObject({ label: "b", support: 2, predicted: 3 });
    expect(metrics[1].precision).toBeCloseTo(2 / 3, 10);
    expect(metrics[1].recall).toBeCloseTo(1, 10);
    expect(metrics[1].f1).toBeCloseTo(0.8, 10);

    expect(metrics[2]).toMatchObject({ label: "c", support: 2, predicted: 1 });
    expect(metrics[2].precision).toBeCloseTo(1, 10);
    expect(metrics[2].recall).toBeCloseTo(0.5, 10);
    expect(metrics[2].f1).toBeCloseTo(2 / 3, 10);
  });

  it("averages the class F1 scores for macro-F1", () => {
    expect(macroF1([...labels], gold, predicted)).toBeCloseTo((0.5 + 0.8 + 2 / 3) / 3, 10);
  });

  it("scores a perfect classifier as 1", () => {
    expect(macroF1([...labels], gold, gold)).toBe(1);
    expect(accuracy(gold, gold)).toBe(1);
  });

  it("gives a label that is never predicted an F1 of 0 and still averages it in", () => {
    expect(macroF1(["a", "b"], ["a", "a"], ["a", "a"])).toBeCloseTo(0.5, 10);
  });

  it("gives a label with no support and no predictions an F1 of 0", () => {
    const result = classMetrics(["a", "b"], ["a"], ["a"]);
    expect(result[1]).toMatchObject({ support: 0, predicted: 0, precision: 0, recall: 0, f1: 0 });
  });

  it("matches the majority-class baseline arithmetic", () => {
    const goldLabels: Label[] = ["a", "a", "a", "b", "c"];
    const guesses: Label[] = goldLabels.map(() => "a");
    expect(accuracy(goldLabels, guesses)).toBeCloseTo(0.6, 10);
    expect(macroF1([...labels], goldLabels, guesses)).toBeCloseTo((2 * 0.6 * 1) / (0.6 + 1) / 3, 10);
  });
});

describe("majorityClass", () => {
  it("returns the most frequent label", () => {
    expect(majorityClass([...labels], ["b", "a", "b", "c", "b"])).toBe("b");
  });

  it("breaks ties by label order", () => {
    expect(majorityClass([...labels], ["c", "b", "c", "b"])).toBe("b");
  });

  it("returns the first label for no values", () => {
    expect(majorityClass([...labels], [])).toBe("a");
  });
});

import { bootstrapInterval, pairedBootstrapDifference, seededRandom } from "@/lib/metrics";

describe("seeded random", () => {
  it("repeats for the same seed and differs across seeds", () => {
    const a = seededRandom(7);
    const b = seededRandom(7);
    const c = seededRandom(8);
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
    expect([c(), c(), c()]).not.toEqual(first);
    for (const value of first) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe("bootstrap intervals", () => {
  const rows = 200;
  const goldRows: Label[] = Array.from({ length: rows }, (_, i) => labels[i % 3]);
  const mixed: Array<Label | null> = goldRows.map((label, i) => (i % 4 === 0 ? labels[(i + 1) % 3] : label));

  it("is deterministic for a fixed seed and brackets the point estimate", () => {
    const first = bootstrapInterval("accuracy", [...labels], goldRows, mixed);
    const second = bootstrapInterval("accuracy", [...labels], goldRows, mixed);
    expect(second).toEqual(first);
    expect(first.estimate).toBeCloseTo(accuracy(goldRows, mixed), 10);
    expect(first.low).toBeLessThanOrEqual(first.estimate);
    expect(first.high).toBeGreaterThanOrEqual(first.estimate);
    expect(first.high - first.low).toBeGreaterThan(0.02);
    expect(first.high - first.low).toBeLessThan(0.2);
  });

  it("changes with the seed", () => {
    const a = bootstrapInterval("macroF1", [...labels], goldRows, mixed, { seed: 1 });
    const b = bootstrapInterval("macroF1", [...labels], goldRows, mixed, { seed: 2 });
    expect(a.low === b.low && a.high === b.high).toBe(false);
  });

  it("collapses to a point for a perfect classifier", () => {
    const result = bootstrapInterval("macroF1", [...labels], goldRows, goldRows);
    expect(result).toEqual({ estimate: 1, low: 1, high: 1 });
  });

  it("handles empty input", () => {
    expect(bootstrapInterval("accuracy", [...labels], [], [])).toEqual({ estimate: 0, low: 0, high: 0 });
  });

  it("narrows with more rows", () => {
    const small = bootstrapInterval("accuracy", [...labels], goldRows.slice(0, 40), mixed.slice(0, 40));
    const large = bootstrapInterval("accuracy", [...labels], goldRows, mixed);
    expect(small.high - small.low).toBeGreaterThan(large.high - large.low);
  });
});

describe("paired bootstrap difference", () => {
  const goldRows: Label[] = Array.from({ length: 150 }, (_, i) => labels[i % 3]);
  const good: Array<Label | null> = goldRows.map((label, i) => (i % 10 === 0 ? labels[(i + 1) % 3] : label));
  const poor: Array<Label | null> = goldRows.map((label, i) => (i % 2 === 0 ? labels[(i + 1) % 3] : label));

  it("is zero for identical systems", () => {
    expect(pairedBootstrapDifference("macroF1", [...labels], goldRows, good, good)).toEqual({
      estimate: 0,
      low: 0,
      high: 0,
    });
  });

  it("excludes zero when one system is clearly better", () => {
    const result = pairedBootstrapDifference("macroF1", [...labels], goldRows, good, poor);
    expect(result.estimate).toBeGreaterThan(0.2);
    expect(result.low).toBeGreaterThan(0);
  });

  it("flips sign when the systems swap", () => {
    const forward = pairedBootstrapDifference("accuracy", [...labels], goldRows, good, poor);
    const reverse = pairedBootstrapDifference("accuracy", [...labels], goldRows, poor, good);
    expect(reverse.estimate).toBeCloseTo(-forward.estimate, 10);
    expect(reverse.high).toBeCloseTo(-forward.low, 10);
  });
});
