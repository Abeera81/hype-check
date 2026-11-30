# Benchmark results

Generated 2026-11-30 by `npm run eval:results` from `eval/runs/*.jsonl`.

Benchmark: copenlu/scientific-exaggeration-detection (GPL-3.0). The data is never committed; this file holds aggregates only. The benchmark label `same` is reported as `matches`.

## train split, model lite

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

## Limitations

- Macro-F1 averages the F1 of each label with zero for a label that is never predicted or never present. "No label" counts rows where a system produced no usable label; they count as wrong.
- Small samples: with n of 100 or fewer, one row moves accuracy by a point or more. No confidence intervals are reported; treat differences of a few points as noise.
- Train-split numbers are development numbers: any prompt or rubric tuning uses the train split only, so they become optimistic as soon as tuning starts. The prompts behind a given table must be recorded in MEMORY.md. The test split is run once per final configuration and never used for tuning.
- One model, one run, temperature not set (Gemini 3.x thinking levels are used instead), so results can shift between runs and model versions.
- The benchmark pairs a press-release conclusion with an abstract conclusion, so it measures strength comparison only, not claim extraction, evidence pairing or quote verification.
- The zero-shot system sees both sentences together; Hype Check rates each sentence separately and compares in code.
