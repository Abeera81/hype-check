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

function renderComparison(summaries: GroupSummary[]): string[] {
  const lines: string[] = [];
  const keys = [...new Set(summaries.map((summary) => `${summary.split}:${summary.modelKey}`))];
  for (const key of keys) {
    const group = summaries.filter((summary) => `${summary.split}:${summary.modelKey}` === key);
    if (group.length < 2) continue;
    lines.push(`## Run comparison: ${group[0].split} split, model ${group[0].modelKey}`, "");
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

export function renderResults(summaries: GroupSummary[], meta: RenderMeta): string {
  const lines: string[] = [
    "# Benchmark results",
    "",
    `Generated ${meta.date} by \`npm run eval:results\` from \`eval/runs/*.jsonl\`.`,
    "",
    "Benchmark: copenlu/scientific-exaggeration-detection (GPL-3.0). The data is never committed; this file holds aggregates only. The benchmark label `same` is reported as `matches`.",
    "",
  ];

  if (summaries.length === 0) {
    lines.push("No evaluation runs found yet.", "");
  }

  lines.push(...renderComparison(summaries));

  if (summaries.some((summary) => summary.split === "train" && summary.tag !== "v1")) {
    lines.push(
      "The train split is a development set. Runs after v1 were produced after the rubric was revised using errors read from the train split, so their train numbers are development numbers, not held-out results.",
      "",
    );
  }

  for (const summary of summaries) {
    const role = summary.split === "train" ? "development set" : "held-out";
    lines.push(`## ${summary.split} split (${role}), model ${summary.modelKey}, run ${summary.tag}`, "");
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
      lines.push("### Strength rating (Hype Check, 4-way)", "");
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
            `${strength.side === "press" ? "press_release_strength" : "abstract_strength"}`,
          ),
        );
      }
    }
  }

  if (meta.tuningLog && meta.tuningLog.trim() !== "") {
    lines.push("## Tuning log", "", meta.tuningLog.trim(), "");
  }

  lines.push(
    "## Limitations",
    "",
    "- Macro-F1 averages the F1 of each label with zero for a label that is never predicted or never present. \"No label\" counts rows where a system produced no usable label; they count as wrong.",
    "- Small samples: with n of 100 or fewer, one row moves accuracy by a point or more. No confidence intervals are reported; treat differences of a few points as noise.",
    "- Train-split numbers are development numbers: any prompt or rubric tuning uses the train split only, so they become optimistic as soon as tuning starts. The prompts behind a given table must be recorded in MEMORY.md. The test split is run once per final configuration and never used for tuning.",
    "- One model, one run, temperature not set (Gemini 3.x thinking levels are used instead), so results can shift between runs and model versions.",
    "- The benchmark pairs a press-release conclusion with an abstract conclusion, so it measures strength comparison only, not claim extraction, evidence pairing or quote verification.",
    "- The zero-shot system sees both sentences together; Hype Check rates each sentence separately and compares in code.",
    "",
  );
  return lines.join("\n");
}
