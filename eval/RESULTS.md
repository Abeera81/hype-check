# Benchmark results

Generated 2026-11-30 by `npm run eval:results` from `eval/runs/*.jsonl`.

Benchmark: copenlu/scientific-exaggeration-detection (GPL-3.0). The data is never committed; this file holds aggregates only. The benchmark label `same` is reported as `matches`.

## Run comparison: train split, model lite

| Run | System | n | Accuracy | Macro-F1 | matches recall | exaggerates recall | downplays recall |
|---|---|---:|---:|---:|---:|---:|---:|
| v1 | Hype Check | 100 | 64.0% | 0.605 | 0.623 | 0.682 | 0.647 |
| v2 | Hype Check | 100 | 73.0% | 0.663 | 0.787 | 0.727 | 0.529 |

The train split is a development set. Runs after v1 were produced after the rubric was revised using errors read from the train split, so their train numbers are development numbers, not held-out results.

## train split (development set), model lite, run v1

- Rows evaluated by every listed system: **100**
- Model IDs: `gemini-3.5-flash-lite`
- Systems with a model call: hype and zeroshot

| System | n | Accuracy | Macro-F1 | No label |
|---|---:|---:|---:|---:|
| Majority class | 100 | 61.0% | 0.253 | 0 |
| Zero-shot direct label | 100 | 57.0% | 0.374 | 0 |
| Hype Check (rate, then compare in code) | 100 | 64.0% | 0.605 | 0 |

Majority class: 3-way label (rows gold, columns predicted)

| gold \ predicted | matches | exaggerates | downplays | none |
|---|---:|---:|---:|---:|
| matches | 61 | 0 | 0 | 0 |
| exaggerates | 22 | 0 | 0 | 0 |
| downplays | 17 | 0 | 0 | 0 |

| Label | Support | Precision | Recall | F1 |
|---|---:|---:|---:|---:|
| matches | 61 | 0.610 | 1.000 | 0.758 |
| exaggerates | 22 | 0.000 | 0.000 | 0.000 |
| downplays | 17 | 0.000 | 0.000 | 0.000 |

Zero-shot direct label: 3-way label (rows gold, columns predicted)

| gold \ predicted | matches | exaggerates | downplays | none |
|---|---:|---:|---:|---:|
| matches | 47 | 13 | 1 | 0 |
| exaggerates | 12 | 10 | 0 | 0 |
| downplays | 15 | 2 | 0 | 0 |

| Label | Support | Precision | Recall | F1 |
|---|---:|---:|---:|---:|
| matches | 61 | 0.635 | 0.770 | 0.696 |
| exaggerates | 22 | 0.400 | 0.455 | 0.426 |
| downplays | 17 | 0.000 | 0.000 | 0.000 |

Hype Check (rate, then compare in code): 3-way label (rows gold, columns predicted)

| gold \ predicted | matches | exaggerates | downplays | none |
|---|---:|---:|---:|---:|
| matches | 38 | 13 | 10 | 0 |
| exaggerates | 4 | 15 | 3 | 0 |
| downplays | 2 | 4 | 11 | 0 |

| Label | Support | Precision | Recall | F1 |
|---|---:|---:|---:|---:|
| matches | 61 | 0.864 | 0.623 | 0.724 |
| exaggerates | 22 | 0.469 | 0.682 | 0.556 |
| downplays | 17 | 0.458 | 0.647 | 0.537 |

### Strength rating (Hype Check, 4-way)

| Sentence | n | Accuracy | Macro-F1 |
|---|---:|---:|---:|
| press_release_strength | 100 | 70.0% | 0.673 |
| abstract_strength | 100 | 59.0% | 0.574 |

press_release_strength (rows gold, columns predicted)

| gold \ predicted | 0 | 1 | 2 | 3 | none |
|---|---:|---:|---:|---:|---:|
| 0 | 7 | 1 | 2 | 2 | 0 |
| 1 | 4 | 20 | 3 | 2 | 0 |
| 2 | 2 | 0 | 18 | 1 | 0 |
| 3 | 5 | 2 | 6 | 25 | 0 |

abstract_strength (rows gold, columns predicted)

| gold \ predicted | 0 | 1 | 2 | 3 | none |
|---|---:|---:|---:|---:|---:|
| 0 | 8 | 1 | 1 | 2 | 0 |
| 1 | 8 | 18 | 4 | 4 | 0 |
| 2 | 3 | 0 | 12 | 3 | 0 |
| 3 | 6 | 2 | 7 | 21 | 0 |

## train split (development set), model lite, run v2

- Rows evaluated by every listed system: **100**
- Model IDs: `gemini-3.5-flash-lite`
- Systems with a model call: hype and zeroshot

| System | n | Accuracy | Macro-F1 | No label |
|---|---:|---:|---:|---:|
| Majority class | 100 | 61.0% | 0.253 | 0 |
| Zero-shot direct label | 100 | 57.0% | 0.374 | 0 |
| Hype Check (rate, then compare in code) | 100 | 73.0% | 0.663 | 0 |

Majority class: 3-way label (rows gold, columns predicted)

| gold \ predicted | matches | exaggerates | downplays | none |
|---|---:|---:|---:|---:|
| matches | 61 | 0 | 0 | 0 |
| exaggerates | 22 | 0 | 0 | 0 |
| downplays | 17 | 0 | 0 | 0 |

| Label | Support | Precision | Recall | F1 |
|---|---:|---:|---:|---:|
| matches | 61 | 0.610 | 1.000 | 0.758 |
| exaggerates | 22 | 0.000 | 0.000 | 0.000 |
| downplays | 17 | 0.000 | 0.000 | 0.000 |

Zero-shot direct label: 3-way label (rows gold, columns predicted)

| gold \ predicted | matches | exaggerates | downplays | none |
|---|---:|---:|---:|---:|
| matches | 47 | 13 | 1 | 0 |
| exaggerates | 12 | 10 | 0 | 0 |
| downplays | 15 | 2 | 0 | 0 |

| Label | Support | Precision | Recall | F1 |
|---|---:|---:|---:|---:|
| matches | 61 | 0.635 | 0.770 | 0.696 |
| exaggerates | 22 | 0.400 | 0.455 | 0.426 |
| downplays | 17 | 0.000 | 0.000 | 0.000 |

Hype Check (rate, then compare in code): 3-way label (rows gold, columns predicted)

| gold \ predicted | matches | exaggerates | downplays | none |
|---|---:|---:|---:|---:|
| matches | 48 | 6 | 7 | 0 |
| exaggerates | 3 | 16 | 3 | 0 |
| downplays | 3 | 5 | 9 | 0 |

| Label | Support | Precision | Recall | F1 |
|---|---:|---:|---:|---:|
| matches | 61 | 0.889 | 0.787 | 0.835 |
| exaggerates | 22 | 0.593 | 0.727 | 0.653 |
| downplays | 17 | 0.474 | 0.529 | 0.500 |

### Strength rating (Hype Check, 4-way)

| Sentence | n | Accuracy | Macro-F1 |
|---|---:|---:|---:|
| press_release_strength | 100 | 79.0% | 0.785 |
| abstract_strength | 100 | 72.0% | 0.714 |

press_release_strength (rows gold, columns predicted)

| gold \ predicted | 0 | 1 | 2 | 3 | none |
|---|---:|---:|---:|---:|---:|
| 0 | 11 | 0 | 0 | 1 | 0 |
| 1 | 4 | 24 | 0 | 1 | 0 |
| 2 | 0 | 2 | 17 | 2 | 0 |
| 3 | 3 | 4 | 4 | 27 | 0 |

abstract_strength (rows gold, columns predicted)

| gold \ predicted | 0 | 1 | 2 | 3 | none |
|---|---:|---:|---:|---:|---:|
| 0 | 10 | 1 | 0 | 1 | 0 |
| 1 | 4 | 26 | 0 | 4 | 0 |
| 2 | 2 | 0 | 15 | 1 | 0 |
| 3 | 4 | 6 | 5 | 21 | 0 |

## Tuning log

Train split only. The test split has not been run and was not looked at.

**v1 (baseline).** Rating rubric as first written in Phase 3, no tuning. 100 train rows, model `gemini-3.5-flash-lite`, minimal thinking, fallback off.

**What was read.** The 23 train rows where the gold label is `matches` but Hype Check predicted `exaggerates` (13) or `downplays` (10). Four rating patterns caused the one-level wobble:

1. Findings rated too low or 0: sentences reporting a result with verbs such as show, demonstrate, predict, regulate or activate, or "suggested that X regulates Y", were rated 0 to 2 where the gold rating is 1 to 3. The model read "0 = describes what was measured" as covering any result that does not use the word "cause".
2. Null or negative results rated high: statements of failure, no effect or non-detection were rated 2 or 3 where gold is 0.
3. Plain associations rated too high: risk-factor statements, trends over time and "significant differences" were rated 2 or 3 where gold is 1. A correlation followed only by a hypothesis about a cause was rated 2 where gold is 1.
4. Hedges and headlines: "can lead to" and "can mitigate" were rated 3 where gold is 2, and a headline that names a cause was rated 0 where gold is 3.

**v2 change.** Only the rating rubric in `lib/prompts/rateStrength.ts`. Each level gained a "Cues" line with boundary wording (level 1: associated with, linked to, lower risk among, plain statistics, trends; level 2: may reduce, could lower, can lead to, suggests that X reduces; level 3: reduces, cuts, prevents, protects, regulates, activates, predicts, identify the cause of; level 0: null and failed results, counts, prevalence, plans), plus rules that reporting verbs ("shows", "found") do not change the rating, hedges lower a causal claim to 2, and a null result is 0 even with a causal verb. The invented examples (two per level) did not change.

**Result (train, n = 100, Hype Check only; zero-shot and majority did not change).**

| Run | Accuracy | Macro-F1 | matches recall | exaggerates recall | downplays recall | press strength macro-F1 | abstract strength macro-F1 |
|---|---:|---:|---:|---:|---:|---:|---:|
| v1 | 64.0% | 0.605 | 0.623 | 0.682 | 0.647 | 0.673 | 0.574 |
| v2 | 73.0% | 0.663 | 0.787 | 0.727 | 0.529 | 0.785 | 0.714 |

**Decision.** Keep v2: train macro-F1 improved (0.605 to 0.663), which was the keep rule. The cost is lower downplays recall (0.647 to 0.529, 11 of 17 down to 9 of 17).

**Caveat.** v2 was written after reading train errors, so the v2 train numbers are development numbers and are optimistic; they are not evidence of held-out performance. This was one tuning pass; no further passes were made. A held-out estimate needs the test split, run once.

## Limitations

- Macro-F1 averages the F1 of each label with zero for a label that is never predicted or never present. "No label" counts rows where a system produced no usable label; they count as wrong.
- Small samples: with n of 100 or fewer, one row moves accuracy by a point or more. No confidence intervals are reported; treat differences of a few points as noise.
- Train-split numbers are development numbers: any prompt or rubric tuning uses the train split only, so they become optimistic as soon as tuning starts. The prompts behind a given table must be recorded in MEMORY.md. The test split is run once per final configuration and never used for tuning.
- One model, one run, temperature not set (Gemini 3.x thinking levels are used instead), so results can shift between runs and model versions.
- The benchmark pairs a press-release conclusion with an abstract conclusion, so it measures strength comparison only, not claim extraction, evidence pairing or quote verification.
- The zero-shot system sees both sentences together; Hype Check rates each sentence separately and compares in code.
