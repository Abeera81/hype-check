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
