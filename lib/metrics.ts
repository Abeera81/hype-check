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
