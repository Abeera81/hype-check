import {
  accuracy,
  classMetrics,
  confusionMatrix,
  macroF1,
  type ClassMetrics,
  type ConfusionMatrix,
} from "@/lib/metrics";
import { EVAL_LABELS, STRENGTH_LABELS, type BenchmarkSplit, type EvalLabel, type StrengthLabel } from "./benchmark";
import type { EvalSystemName } from "./cli";
import type { EvalRecord } from "./runner";

export type SystemSummary = {
  system: EvalSystemName;
  n: number;
  accuracy: number;
  macroF1: number;
  none: number;
  confusion: ConfusionMatrix<EvalLabel>;
  classes: ClassMetrics<EvalLabel>[];
};

export type StrengthSummary = {
  side: "press" | "abstract";
  n: number;
  macroF1: number;
  accuracy: number;
  confusion: ConfusionMatrix<StrengthLabel>;
};

export type GroupSummary = {
  split: BenchmarkSplit;
  modelKey: string;
  tag: string;
  modelIds: string[];
  n: number;
  systems: SystemSummary[];
  strengths: StrengthSummary[];
  limitedBy: string;
};

export type RecordGroup = {
  split: BenchmarkSplit;
  modelKey: string;
  tag: string;
  records: EvalRecord[];
};

function toStrengthLabel(value: number | null | undefined): StrengthLabel | null {
  return value === null || value === undefined ? null : (String(value) as StrengthLabel);
}

export function summarizeGroup(group: RecordGroup): GroupSummary {
  const bySystem = new Map<EvalSystemName, Map<string, EvalRecord>>();
  for (const record of group.records) {
    const map = bySystem.get(record.system) ?? new Map<string, EvalRecord>();
    map.set(record.id, record);
    bySystem.set(record.system, map);
  }

  const modelSystems = [...bySystem.keys()].filter((system) => system !== "majority");
  let commonIds: string[] = [...(bySystem.get(modelSystems[0] ?? "majority")?.keys() ?? [])];
  for (const system of [...modelSystems.slice(1), "majority" as const]) {
    const map = bySystem.get(system);
    if (map) commonIds = commonIds.filter((id) => map.has(id));
  }
  commonIds.sort((a, b) => Number(a.split("-")[1]) - Number(b.split("-")[1]));

  const order: EvalSystemName[] = ["majority", "zeroshot", "hype"];
  const systems: SystemSummary[] = [];
  for (const system of order) {
    const map = bySystem.get(system);
    if (!map) continue;
    const records = commonIds.map((id) => map.get(id)).filter((record): record is EvalRecord => !!record);
    const gold = records.map((record) => record.gold.label);
    const predicted = records.map((record) => record.predicted.label);
    const matrix = confusionMatrix([...EVAL_LABELS], gold, predicted);
    systems.push({
      system,
      n: records.length,
      accuracy: accuracy(gold, predicted),
      macroF1: macroF1([...EVAL_LABELS], gold, predicted),
      none: matrix.none.reduce((sum, count) => sum + count, 0),
      confusion: matrix,
      classes: classMetrics([...EVAL_LABELS], gold, predicted),
    });
  }

  const strengths: StrengthSummary[] = [];
  const hype = bySystem.get("hype");
  if (hype) {
    for (const side of ["press", "abstract"] as const) {
      const records = commonIds.map((id) => hype.get(id)).filter((record): record is EvalRecord => !!record);
      const gold = records.map((record) =>
        String(side === "press" ? record.gold.pressStrength : record.gold.abstractStrength),
      ) as StrengthLabel[];
      const predicted = records.map((record) =>
        toStrengthLabel(side === "press" ? record.predicted.pressStrength : record.predicted.abstractStrength),
      );
      strengths.push({
        side,
        n: records.length,
        macroF1: macroF1([...STRENGTH_LABELS], gold, predicted),
        accuracy: accuracy(gold, predicted),
        confusion: confusionMatrix([...STRENGTH_LABELS], gold, predicted),
      });
    }
  }

  const modelIds = [
    ...new Set(group.records.filter((record) => record.model !== "none").map((record) => record.model)),
  ];
  return {
    split: group.split,
    modelKey: group.modelKey,
    tag: group.tag,
    modelIds,
    n: commonIds.length,
    systems,
    strengths,
    limitedBy: modelSystems.length > 0 ? modelSystems.join(" and ") : "majority only",
  };
}

const SYSTEM_NAMES: Record<EvalSystemName, string> = {
  majority: "Majority class",
  zeroshot: "Zero-shot direct label",
  hype: "Hype Check (rate, then compare in code)",
};

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function fixed(value: number): string {
  return value.toFixed(3);
}

function renderConfusion<Label extends string>(matrix: ConfusionMatrix<Label>, title: string): string[] {
  const lines = [`${title} (rows gold, columns predicted)`, ""];
  lines.push(`| gold \\ predicted | ${matrix.labels.join(" | ")} | none |`);
  lines.push(`|---|${matrix.labels.map(() => "---:").join("|")}|---:|`);
  matrix.labels.forEach((label, row) => {
    lines.push(`| ${label} | ${matrix.matrix[row].join(" | ")} | ${matrix.none[row]} |`);
  });
  lines.push("");
  return lines;
}

function renderClasses(classes: ClassMetrics<EvalLabel>[]): string[] {
  const lines = ["| Label | Support | Precision | Recall | F1 |", "|---|---:|---:|---:|---:|"];
  for (const entry of classes) {
    lines.push(
      `| ${entry.label} | ${entry.support} | ${fixed(entry.precision)} | ${fixed(entry.recall)} | ${fixed(entry.f1)} |`,
    );
  }
  lines.push("");
  return lines;
}

export type RenderMeta = { date: string; tuningLog?: string };

function renderComparison(summaries: GroupSummary[], level: string): string[] {
  const lines: string[] = [];
  const keys = [...new Set(summaries.map((summary) => `${summary.split}:${summary.modelKey}`))];
  for (const key of keys) {
    const group = summaries.filter((summary) => `${summary.split}:${summary.modelKey}` === key);
    if (group.length < 2) continue;
    lines.push(`${level} Run comparison: ${group[0].split} split, model ${group[0].modelKey}`, "");
    lines.push(
      "| Run | System | n | Accuracy | Macro-F1 | matches recall | exaggerates recall | downplays recall |",
      "|---|---|---:|---:|---:|---:|---:|---:|",
    );
    for (const summary of group) {
      const hype = summary.systems.find((system) => system.system === "hype");
      if (!hype) continue;
      const recall = (label: EvalLabel) => fixed(hype.classes.find((entry) => entry.label === label)?.recall ?? 0);
      lines.push(
        `| ${summary.tag} | Hype Check | ${hype.n} | ${percent(hype.accuracy)} | ${fixed(hype.macroF1)} | ${recall("matches")} | ${recall("exaggerates")} | ${recall("downplays")} |`,
      );
    }
    lines.push("");
  }
  return lines;
}

function renderGroup(summary: GroupSummary, level: string): string[] {
  const lines: string[] = [];
  const inner = `${level}#`;
  lines.push(`${level} ${summary.split} split, model ${summary.modelKey}, run ${summary.tag}`, "");
  lines.push(`- Rows evaluated by every listed system: **${summary.n}**`);
  lines.push(`- Model IDs: ${summary.modelIds.length > 0 ? summary.modelIds.map((id) => `\`${id}\``).join(", ") : "none"}`);
  lines.push(`- Systems with a model call: ${summary.limitedBy}`, "");
  lines.push("| System | n | Accuracy | Macro-F1 | No label |", "|---|---:|---:|---:|---:|");
  for (const system of summary.systems) {
    lines.push(
      `| ${SYSTEM_NAMES[system.system]} | ${system.n} | ${percent(system.accuracy)} | ${fixed(system.macroF1)} | ${system.none} |`,
    );
  }
  lines.push("");
  for (const system of summary.systems) {
    lines.push(...renderConfusion(system.confusion, `${SYSTEM_NAMES[system.system]}: 3-way label`));
    lines.push(...renderClasses(system.classes));
  }
  if (summary.strengths.length > 0) {
    lines.push(`${inner} Strength rating (Hype Check, 4-way)`, "");
    lines.push("| Sentence | n | Accuracy | Macro-F1 |", "|---|---:|---:|---:|");
    for (const strength of summary.strengths) {
      const name = strength.side === "press" ? "press_release_strength" : "abstract_strength";
      lines.push(`| ${name} | ${strength.n} | ${percent(strength.accuracy)} | ${fixed(strength.macroF1)} |`);
    }
    lines.push("");
    for (const strength of summary.strengths) {
      lines.push(
        ...renderConfusion(
          strength.confusion,
          strength.side === "press" ? "press_release_strength" : "abstract_strength",
        ),
      );
    }
  }
  return lines;
}

export function renderResults(summaries: GroupSummary[], meta: RenderMeta): string {
  const lines: string[] = [
    "# Benchmark results",
    "",
    `Generated ${meta.date} by \`npm run eval:results\` from \`eval/runs/*.jsonl\`.`,
    "",
    "Benchmark: copenlu/scientific-exaggeration-detection (GPL-3.0). The data is never committed; this file holds aggregates only. The benchmark label \`same\` is reported as \`matches\`.",
    "",
  ];

  const test = summaries.filter((summary) => summary.split === "test");
  const development = summaries.filter((summary) => summary.split === "train");

  if (summaries.length === 0) {
    lines.push("No evaluation runs found yet.", "");
  }

  lines.push("## Headline results: test split (held-out)", "");
  if (test.length > 0) {
    lines.push(
      "The test split is held out: it is run once per final configuration and was never used to write or tune a prompt or rubric. These are the numbers to quote.",
      "",
    );
    lines.push(...renderComparison(test, "###"));
    for (const summary of test) lines.push(...renderGroup(summary, "###"));
  } else {
    lines.push("The test split has not been run yet.", "");
  }

  if (development.length > 0) {
    lines.push("## Development results: train split (used for tuning)", "");
    lines.push(
      "The train split was used to write and tune the rating rubric (see the tuning log below). These are development numbers and are optimistic; they are kept for the before and after of the tuning pass and for comparison, not as evidence of held-out performance.",
      "",
    );
    lines.push(...renderComparison(development, "###"));
    for (const summary of development) lines.push(...renderGroup(summary, "###"));
  }

  if (meta.tuningLog && meta.tuningLog.trim() !== "") {
    lines.push("## Tuning log and frozen configuration", "", meta.tuningLog.trim(), "");
  }

  lines.push(
    "## Limitations",
    "",
    "- Single model: every Hype Check and zero-shot number comes from one small, fast model with minimal thinking (the model IDs are listed with each table). Larger models may behave differently, and the zero-shot baseline may gain more from a larger model than Hype Check does.",
    "- Sample size: the test split has 563 rows and the train split 100. One row moves the 100-row accuracy by a full point. No confidence intervals are reported, so treat differences of a few points as noise.",
    "- Train-tuned rubric: the Hype Check rating rubric was tuned in one pass on errors read from the train split. The zero-shot prompt was written once and never tuned. That asymmetry favors Hype Check, and the train numbers for Hype Check are optimistic. The test split was not used for tuning.",
    "- Non-determinism: a fixed generation seed is sent, but the API does not guarantee identical output, and thinking is enabled at a minimal level, so a rerun can change a few rows. Each configuration was run once.",
    "- Macro-F1 averages the F1 of each label, counting zero for a label that is never predicted or never present. \"No label\" counts rows where a system produced no usable label; they count as wrong.",
    "- The benchmark pairs a press-release conclusion with an abstract conclusion, so it measures strength comparison only, not claim extraction, evidence pairing or quote verification.",
    "- The zero-shot system sees both sentences together; Hype Check rates each sentence separately and compares in code.",
    "",
  );
  return lines.join("\n");
}
