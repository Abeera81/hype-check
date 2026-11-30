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
