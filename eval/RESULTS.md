# Benchmark results

Generated 2026-12-03 by `npm run eval:results` from `eval/runs/*.jsonl`.

Benchmark: copenlu/scientific-exaggeration-detection (GPL-3.0). The data is never committed; this file holds aggregates only. The benchmark label `same` is reported as `matches`.

## Headline results: test split (held-out)

The test split is held out: it is run once per final configuration and was never used to write or tune a prompt or rubric. These are the numbers to quote.

### test split, model lite, run v2-test

- Rows evaluated by every listed system: **563**
- Model IDs: `gemini-3.5-flash-lite`
- Systems with a model call: hype and zeroshot

| System | n | Accuracy | Accuracy 95% CI | Macro-F1 | Macro-F1 95% CI | No label |
|---|---:|---:|---:|---:|---:|---:|
| Majority class | 563 | 61.3% | 57.2% to 65.2% | 0.253 | 0.243 to 0.263 | 0 |
| Zero-shot direct label | 563 | 57.2% | 53.1% to 61.3% | 0.363 | 0.329 to 0.400 | 0 |
| Hype Check (rate, then compare in code) | 563 | 64.1% | 60.0% to 68.0% | 0.583 | 0.537 to 0.625 | 0 |

Paired difference, Hype Check minus zero-shot (same rows, 1,000 bootstrap resamples, seed 42): macro-F1 +0.220 (95% CI +0.166 to +0.271); accuracy +6.9 pts (95% CI +1.8 pts to +12.1 pts).

Majority class: 3-way label (rows gold, columns predicted)

| gold \ predicted | matches | exaggerates | downplays | none |
|---|---:|---:|---:|---:|
| matches | 345 | 0 | 0 | 0 |
| exaggerates | 122 | 0 | 0 | 0 |
| downplays | 96 | 0 | 0 | 0 |

| Label | Support | Precision | Recall | F1 |
|---|---:|---:|---:|---:|
| matches | 345 | 0.613 | 1.000 | 0.760 |
| exaggerates | 122 | 0.000 | 0.000 | 0.000 |
| downplays | 96 | 0.000 | 0.000 | 0.000 |

Zero-shot direct label: 3-way label (rows gold, columns predicted)

| gold \ predicted | matches | exaggerates | downplays | none |
|---|---:|---:|---:|---:|
| matches | 279 | 62 | 4 | 0 |
| exaggerates | 81 | 41 | 0 | 0 |
| downplays | 69 | 25 | 2 | 0 |

| Label | Support | Precision | Recall | F1 |
|---|---:|---:|---:|---:|
| matches | 345 | 0.650 | 0.809 | 0.721 |
| exaggerates | 122 | 0.320 | 0.336 | 0.328 |
| downplays | 96 | 0.333 | 0.021 | 0.039 |

Hype Check (rate, then compare in code): 3-way label (rows gold, columns predicted)

| gold \ predicted | matches | exaggerates | downplays | none |
|---|---:|---:|---:|---:|
| matches | 237 | 61 | 47 | 0 |
| exaggerates | 29 | 78 | 15 | 0 |
| downplays | 33 | 17 | 46 | 0 |

| Label | Support | Precision | Recall | F1 |
|---|---:|---:|---:|---:|
| matches | 345 | 0.793 | 0.687 | 0.736 |
| exaggerates | 122 | 0.500 | 0.639 | 0.561 |
| downplays | 96 | 0.426 | 0.479 | 0.451 |

#### Strength rating (Hype Check, 4-way)

| Sentence | n | Accuracy | Macro-F1 |
|---|---:|---:|---:|
| press_release_strength | 563 | 71.8% | 0.707 |
| abstract_strength | 563 | 72.1% | 0.682 |

press_release_strength (rows gold, columns predicted)

| gold \ predicted | 0 | 1 | 2 | 3 | none |
|---|---:|---:|---:|---:|---:|
| 0 | 58 | 11 | 11 | 6 | 0 |
| 1 | 23 | 116 | 20 | 7 | 0 |
| 2 | 3 | 8 | 98 | 22 | 0 |
| 3 | 16 | 14 | 18 | 132 | 0 |

abstract_strength (rows gold, columns predicted)

| gold \ predicted | 0 | 1 | 2 | 3 | none |
|---|---:|---:|---:|---:|---:|
| 0 | 63 | 5 | 4 | 3 | 0 |
| 1 | 32 | 172 | 17 | 27 | 0 |
| 2 | 2 | 2 | 36 | 8 | 0 |
| 3 | 16 | 10 | 31 | 135 | 0 |

## Development results: train split (used for tuning)

The train split was used to write and tune the rating rubric (see the tuning log below). These are development numbers and are optimistic; they are kept for the before and after of the tuning pass and for comparison, not as evidence of held-out performance.

### Run comparison: train split, model lite

| Run | System | n | Accuracy | Macro-F1 | matches recall | exaggerates recall | downplays recall |
|---|---|---:|---:|---:|---:|---:|---:|
| v1 | Hype Check | 100 | 64.0% | 0.605 | 0.623 | 0.682 | 0.647 |
| v2 | Hype Check | 100 | 73.0% | 0.663 | 0.787 | 0.727 | 0.529 |

### train split, model lite, run v1

- Rows evaluated by every listed system: **100**
- Model IDs: `gemini-3.5-flash-lite`
- Systems with a model call: hype and zeroshot

| System | n | Accuracy | Accuracy 95% CI | Macro-F1 | Macro-F1 95% CI | No label |
|---|---:|---:|---:|---:|---:|---:|
| Majority class | 100 | 61.0% | 51.0% to 70.0% | 0.253 | 0.225 to 0.275 | 0 |
| Zero-shot direct label | 100 | 57.0% | 48.0% to 67.0% | 0.374 | 0.299 to 0.449 | 0 |
| Hype Check (rate, then compare in code) | 100 | 64.0% | 54.0% to 73.0% | 0.605 | 0.499 to 0.707 | 0 |

Paired difference, Hype Check minus zero-shot (same rows, 1,000 bootstrap resamples, seed 42): macro-F1 +0.231 (95% CI +0.107 to +0.363); accuracy +7.0 pts (95% CI -6.0 pts to +21.0 pts).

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

#### Strength rating (Hype Check, 4-way)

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

### train split, model lite, run v2

- Rows evaluated by every listed system: **100**
- Model IDs: `gemini-3.5-flash-lite`
- Systems with a model call: hype and zeroshot

| System | n | Accuracy | Accuracy 95% CI | Macro-F1 | Macro-F1 95% CI | No label |
|---|---:|---:|---:|---:|---:|---:|
| Majority class | 100 | 61.0% | 51.0% to 70.0% | 0.253 | 0.225 to 0.275 | 0 |
| Zero-shot direct label | 100 | 57.0% | 48.0% to 67.0% | 0.374 | 0.299 to 0.449 | 0 |
| Hype Check (rate, then compare in code) | 100 | 73.0% | 65.0% to 81.0% | 0.663 | 0.551 to 0.763 | 0 |

Paired difference, Hype Check minus zero-shot (same rows, 1,000 bootstrap resamples, seed 42): macro-F1 +0.289 (95% CI +0.167 to +0.413); accuracy +16.0 pts (95% CI +4.0 pts to +28.0 pts).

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

#### Strength rating (Hype Check, 4-way)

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

## Tuning log and frozen configuration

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

**Freeze (2026-11-30).** Rubric v2 is frozen: no further tuning of any prompt, rubric or evaluation code. The test split was run once on this configuration (`--split test --tag v2-test`, model lite pinned, fallback off, fixed generation seed, `--resume`, 5 s between requests), starting from commit `7c1400a`. SHA-256 prefixes of the files that determine the run, taken immediately before it started (and checked again after it finished):

```
a0b7e2ddaf96501b  lib/prompts/rateStrength.ts
dc4f1913791b8c3c  lib/prompts/zeroShotLabel.ts
31855513713020ea  lib/prompts/shared.ts
4875c544461a5dc1  lib/pipeline/rateStrength.ts
10e8c7c43ee61f03  lib/pipeline/compare.ts
7d20a739505d60c1  lib/gemini.ts
a32512457b29ca6a  lib/eval/runner.ts
41a70eed36d01764  lib/eval/client.ts
4d876b889bd5f102  lib/eval/benchmark.ts
442f059e5725f692  lib/eval/cli.ts
39dbfa1338e1e2f6  lib/schemas.ts
5f8bea9633d05550  lib/text.ts
fcddd6999e855425  scripts/run-eval.ts
```

**Held-out result (2026-11-30).** The single test run (563 rows, 115 requests, no quota errors, no missing labels) gave Hype Check 64.1% accuracy and 0.583 macro-F1, against 57.2% / 0.363 for zero-shot and 61.3% / 0.253 for the majority class. The v2 numbers on the tuning set were 73.0% / 0.663, so the development numbers overstated held-out performance by about 9 points of accuracy and 0.08 macro-F1. The file hashes above were recomputed after the run and were identical. Re-check them at commit `7c1400a` or later with `npx tsx scripts/freeze-hashes.ts`.

**Known limitation observed in live use (2026-12-03).** On a first full run through the app (a science news article about a Hothouse Earth paper and the PNAS perspective it reports on), the single claim labeled as overstating was a hedged article sentence ("humans might already have triggered a cascade of feedbacks...", rated 2) that the pairing step matched to a paper sentence about how uncertain the threshold is ("where such a threshold might be is uncertain, but it could be only decades ahead...", rated 0). Both sentences are hedged, so the 2-versus-0 gap comes from the pairing choice and one rating of an uncertainty sentence, not from a real difference in strength. The method was not changed: this is a pairing and rating limitation of the kind the held-out numbers already imply, and the rubric, prompts and comparison code are frozen. The only mitigation is in the display layer: the masthead quote skips an overstated claim whose paper sentence was rated 0.

## Limitations

- Single model: every Hype Check and zero-shot number comes from one small, fast model with minimal thinking (the model IDs are listed with each table). Larger models may behave differently, and the zero-shot baseline may gain more from a larger model than Hype Check does.
- Sample size: the test split has 563 rows and the train split 100. One row moves the 100-row accuracy by a full point. Confidence intervals are 95% percentile bootstrap intervals over rows (1,000 resamples, fixed seed). They cover sampling noise only, not run-to-run model variation; treat differences that fall inside them as noise.
- Train-tuned rubric: the Hype Check rating rubric was tuned in one pass on errors read from the train split. The zero-shot prompt was written once and never tuned. That asymmetry favors Hype Check, and the train numbers for Hype Check are optimistic. The test split was not used for tuning.
- Non-determinism: a fixed generation seed is sent, but the API does not guarantee identical output, and thinking is enabled at a minimal level, so a rerun can change a few rows. Each configuration was run once.
- Macro-F1 averages the F1 of each label, counting zero for a label that is never predicted or never present. "No label" counts rows where a system produced no usable label; they count as wrong.
- The benchmark pairs a press-release conclusion with an abstract conclusion, so it measures strength comparison only, not claim extraction, evidence pairing or quote verification.
- The zero-shot system sees both sentences together; Hype Check rates each sentence separately and compares in code.
