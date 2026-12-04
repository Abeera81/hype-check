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

**Known limitation observed in live use (2026-12-04).** Compound article sentences are paired on only one half. In the social-media example the sentence "Researchers found no evidence that depression led to more social media use—only that more use led to more depressive symptoms" was paired with the paper sentence about the reverse direction (no cross-lagged associations), so its rating and gap describe only one half of the claim. The display layer therefore orders claims in three tiers (paper sentence rated 1 or more, then null findings, then weak matches) and takes the masthead quote only from the first tier. No prompt, rubric or evaluation code was changed.
