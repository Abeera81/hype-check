export type ConfusionMatrix<Label extends string> = {
  labels: Label[];
  matrix: number[][];
  none: number[];
};

export type ClassMetrics<Label extends string> = {
  label: Label;
  support: number;
  predicted: number;
  precision: number;
  recall: number;
  f1: number;
};

export function confusionMatrix<Label extends string>(
  labels: Label[],
  gold: Label[],
  predicted: Array<Label | null>,
): ConfusionMatrix<Label> {
  const matrix = labels.map(() => labels.map(() => 0));
  const none = labels.map(() => 0);
  gold.forEach((goldLabel, position) => {
    const row = labels.indexOf(goldLabel);
    if (row < 0) return;
    const guess = predicted[position];
    const column = guess === null || guess === undefined ? -1 : labels.indexOf(guess);
    if (column < 0) none[row] += 1;
    else matrix[row][column] += 1;
  });
  return { labels, matrix, none };
}

export function accuracy<Label extends string>(gold: Label[], predicted: Array<Label | null>): number {
  if (gold.length === 0) return 0;
  const correct = gold.filter((label, position) => predicted[position] === label).length;
  return correct / gold.length;
}

export function classMetrics<Label extends string>(
  labels: Label[],
  gold: Label[],
  predicted: Array<Label | null>,
): ClassMetrics<Label>[] {
  return labels.map((label) => {
    let truePositive = 0;
    let support = 0;
    let predictedCount = 0;
    gold.forEach((goldLabel, position) => {
      const guess = predicted[position];
      if (goldLabel === label) support += 1;
      if (guess === label) predictedCount += 1;
      if (goldLabel === label && guess === label) truePositive += 1;
    });
    const precision = predictedCount === 0 ? 0 : truePositive / predictedCount;
    const recall = support === 0 ? 0 : truePositive / support;
    const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
    return { label, support, predicted: predictedCount, precision, recall, f1 };
  });
}

export function macroF1<Label extends string>(
  labels: Label[],
  gold: Label[],
  predicted: Array<Label | null>,
): number {
  const metrics = classMetrics(labels, gold, predicted);
  if (metrics.length === 0) return 0;
  return metrics.reduce((sum, metric) => sum + metric.f1, 0) / metrics.length;
}

export function majorityClass<Label extends string>(labels: Label[], values: Label[]): Label {
  let best = labels[0];
  let bestCount = -1;
  for (const label of labels) {
    const count = values.filter((value) => value === label).length;
    if (count > bestCount) {
      best = label;
      bestCount = count;
    }
  }
  return best;
}

export const BOOTSTRAP_RESAMPLES = 1000;
export const BOOTSTRAP_SEED = 42;

export type BootstrapMetric = "accuracy" | "macroF1";

export type BootstrapOptions = { resamples?: number; seed?: number };

export type Interval = { estimate: number; low: number; high: number };

export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function metricValue<Label extends string>(
  metric: BootstrapMetric,
  labels: Label[],
  gold: Label[],
  predicted: Array<Label | null>,
): number {
  return metric === "accuracy" ? accuracy(gold, predicted) : macroF1(labels, gold, predicted);
}

function percentileInterval(estimate: number, samples: number[]): Interval {
  if (samples.length === 0) return { estimate, low: estimate, high: estimate };
  const sorted = [...samples].sort((a, b) => a - b);
  const pick = (fraction: number) =>
    sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(fraction * sorted.length)))];
  return { estimate, low: pick(0.025), high: pick(0.975) };
}

export function bootstrapInterval<Label extends string>(
  metric: BootstrapMetric,
  labels: Label[],
  gold: Label[],
  predicted: Array<Label | null>,
  options: BootstrapOptions = {},
): Interval {
  const resamples = options.resamples ?? BOOTSTRAP_RESAMPLES;
  const random = seededRandom(options.seed ?? BOOTSTRAP_SEED);
  const estimate = metricValue(metric, labels, gold, predicted);
  const n = gold.length;
  if (n === 0) return { estimate, low: estimate, high: estimate };
  const samples: number[] = [];
  for (let round = 0; round < resamples; round += 1) {
    const goldSample: Label[] = new Array(n);
    const predictedSample: Array<Label | null> = new Array(n);
    for (let position = 0; position < n; position += 1) {
      const pick = Math.floor(random() * n);
      goldSample[position] = gold[pick];
      predictedSample[position] = predicted[pick];
    }
    samples.push(metricValue(metric, labels, goldSample, predictedSample));
  }
  return percentileInterval(estimate, samples);
}

export function pairedBootstrapDifference<Label extends string>(
  metric: BootstrapMetric,
  labels: Label[],
  gold: Label[],
  predictedA: Array<Label | null>,
  predictedB: Array<Label | null>,
  options: BootstrapOptions = {},
): Interval {
  const resamples = options.resamples ?? BOOTSTRAP_RESAMPLES;
  const random = seededRandom(options.seed ?? BOOTSTRAP_SEED);
  const estimate =
    metricValue(metric, labels, gold, predictedA) - metricValue(metric, labels, gold, predictedB);
  const n = gold.length;
  if (n === 0) return { estimate, low: estimate, high: estimate };
  const samples: number[] = [];
  for (let round = 0; round < resamples; round += 1) {
    const goldSample: Label[] = new Array(n);
    const sampleA: Array<Label | null> = new Array(n);
    const sampleB: Array<Label | null> = new Array(n);
    for (let position = 0; position < n; position += 1) {
      const pick = Math.floor(random() * n);
      goldSample[position] = gold[pick];
      sampleA[position] = predictedA[pick];
      sampleB[position] = predictedB[pick];
    }
    samples.push(
      metricValue(metric, labels, goldSample, sampleA) - metricValue(metric, labels, goldSample, sampleB),
    );
  }
  return percentileInterval(estimate, samples);
}
