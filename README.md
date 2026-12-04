# Hype Check

Hype Check compares a science news article with the study it cites and shows, claim by claim, where the article says more than the study found. Every claim is shown next to the sentence in the paper it was compared with, using exact quotes from both, so you can judge the gap yourself.

Built solo for SLAY HACKS 2026.

**Live demo:** https://hype-check-beige.vercel.app

It reports where the wording outruns the evidence. It does not say whether a claim is true or false.

## Try it without using any quota

Four examples are built in and load with no AI calls:

| Example | What it shows |
|---|---|
| [Social media and depression in pre-teens](https://hype-check-beige.vercel.app/examples/social-media-depression) | A TV station article ("Social media use triples depression symptoms") against a JAMA Network Open cohort study. The article text was pasted, because the site did not respond to an automated fetch when the example was made. Shows causal wording from an observational study, a dropped hedge, and a size word ("triples") with no matching figure in the paper. |
| [Hothouse Earth, Physics World](https://hype-check-beige.vercel.app/examples/hothouse-earth) | A news piece against a PNAS paper on climate tipping points. Full paper text. Mostly matches. |
| [Hothouse Earth, the Guardian](https://hype-check-beige.vercel.app/examples/hothouse-earth-guardian) | A second outlet on the same paper, so the two can be compared. Only the abstract was available. |
| [Coffee and tea and living longer](https://hype-check-beige.vercel.app/examples/coffee) | A synthetic article written for testing, against a real open-access paper. It is labelled synthetic on the page. |

## How it works

1. **Read the article and find the study.** The server fetches the article, extracts its text and links, and finds the paper's DOI, PubMed ID or PMC ID. The paper's text comes from Europe PMC, with OpenAlex and PubMed as fallbacks. You can also paste the article text or name the study yourself.
2. **Pick out the claims and match them.** An AI model lists the article's claims about the findings and profiles the study (design, population, sample size, limitations). Each claim is then matched to the one paper sentence that reports that result.
3. **Rate how strongly each side claims a link.** The model rates each sentence from 0 (no link) to 3 (direct cause), separately for the article and the paper.
4. **Decide in code.** Plain code compares the two ratings and labels each claim Overstates, Matches or Understates. Code also raises flags (causal wording for an observational study, an animal result presented as human, a dropped hedge, a small sample not mentioned, a model result presented as fact, advice the study does not make, a size word with no matching figure), writes a calibrated headline that never claims more than the paper, and checks that every quote appears word for word in its source.

## Benchmark result

The rating-then-compare method was tested on the held-out test split (563 rows) of the public [scientific exaggeration detection](https://huggingface.co/datasets/copenlu/scientific-exaggeration-detection) benchmark, run once on the frozen configuration.

| System | Macro-F1 | Accuracy |
|---|---:|---:|
| Majority class | 0.253 | 61.3% |
| Asking the model for the label directly (zero-shot) | 0.363 | 57.2% |
| Hype Check (rate, then compare in code) | 0.583 | 64.1% |

Hype Check beat the zero-shot baseline on macro-F1 by +0.220 (95% bootstrap CI +0.166 to +0.271, paired on the same rows).

Caveats, stated plainly:

- The accuracy gain over always guessing the majority class is within noise: the 95% intervals overlap (60.0% to 68.0% against 57.2% to 65.2%). The macro-F1 gain is the real result, because the majority baseline never finds an exaggeration.
- Hype Check is still far from perfect. Per-label F1 on the test split is 0.74 for matches, 0.56 for overstates and 0.45 for understates.
- The benchmark is health and life-science text. Other fields use the same method but have not been benchmarked.
- The prompts were tuned once on a separate 100-row training split, then frozen. The test split was never used for tuning. Full numbers and the tuning log are in `eval/RESULTS.md` and `eval/tuning-log.md`.
- The benchmark data is GPL-3.0 and is not included in this repository. Only aggregate results are.

## Limitations

- **Abstract-only papers.** When the full text cannot be fetched in time, only the abstract is read, and the page says so. Full-text lookup through Europe PMC is slow and unreliable: on the deployed site it took 48 s once and returned the abstract only. Closed-access papers are never read beyond their abstract.
- **Pairing misses.** Each claim is matched to one paper sentence. Sometimes it is the wrong one, a generic one, or it covers only half of a compound sentence. Claims whose paired sentence was rated 0 sort last and carry a "weak match" note. Claims with no match are listed separately.
- **Run-to-run variation.** The model is not deterministic. The same article can get different ratings on different runs.
- **Size check.** The "size not found" flag looks for a matching multiplier, ratio or percentage in the text we read. It can miss figures that appear only in tables.
- **Rate limiting.** The in-app limit (10 requests a minute per IP, 3 analyses at once) is held in memory per server instance, so it is best effort. The deployment also has a Vercel Firewall rule of 5 requests per 60 seconds per IP on the analysis route.
- **Fetching articles.** Some sites refuse or time out automated requests. Then you are asked to paste the article text and name the study. A possible paywall or cookie wall produces a warning, never a block. The address check in the fetcher resolves a host and then connects, so a hostile DNS server could answer differently the second time (DNS rebinding). This is a known gap.
- **Scope.** English news only. A pasted article has no links, so the study has to be named.
- **Privacy.** The app uses the Gemini API free tier, where Google may use inputs to improve its products. Only paste public content. Nothing is stored by the app.

## AI use

- **Model:** Google Gemini, through `@google/genai`. Model IDs come from environment variables, never from code.
- **Where it is used:** profiling the study, extracting claims, choosing which paper sentence matches each claim, rating strength from 0 to 3, and rewriting the headline in a calibrated form. The model returns structured JSON, checked against a schema. It has no tools and takes no actions.
- **Code decides the labels.** The model never says Overstates, Matches or Understates. Plain code in `lib/pipeline/compare.ts` compares the two ratings. Asking the model for the label directly is the zero-shot baseline in the benchmark above.
- **Quotes are verified in code.** Every quote shown must appear word for word in the article or the paper, after whitespace and quote-mark normalisation. A quote that fails is dropped and counted, never shown. The model never writes a quote.
- **Untrusted text.** Article and paper text is wrapped in delimited data blocks and the prompts tell the model never to follow instructions inside them. The calibrated headline is also checked for links and markup.
- **The rewrite cannot overshoot.** The calibrated headline is re-rated, and if it still claims more than the paper, a plain template headline is used instead.

## Run it yourself

You need Node.js and a Gemini API key. The install, typecheck, lint, build and unit tests were run from a fresh clone on Node 24.14 (npm 11.9) with no `.env.local`. No other Node version has been tested.

```
npm install
cp .env.example .env.local
npm run dev
```

On Windows PowerShell, use `copy .env.example .env.local` for the second line. Then fill in the values in `.env.local` and open http://localhost:3000.

Without a Gemini key the app still builds and the four built-in examples work. Starting an analysis then returns a "not configured" message.

Environment variables (set them in `.env.local`, and in your host's settings when deploying):

| Name | Needed | What it is |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Gemini API key. Server only, never sent to the browser. |
| `GEMINI_MODEL_MAIN` | Yes | Model ID for the main tier. |
| `GEMINI_MODEL_LITE` | Yes | Model ID for the lite tier. |
| `GEMINI_MODEL_FALLBACK` | No | A second model tried when the first fails. |
| `OPENALEX_API_KEY` | No | Raises the OpenAlex lookup budget. |
| `NCBI_EMAIL` | No | Contact address sent to NCBI for fallback lookups. |

### Tests and checks

```
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```

The end-to-end tests use Playwright. If it has no browser yet, run `npx playwright install chromium` first.

Unit and end-to-end tests never call the Gemini API. The end-to-end tests build and start the app and use the built-in examples and mocked streams.

### Benchmark evaluation

```
npm run eval:fetch
npm run eval -- --limit 50
npm run eval:results
```

`eval:fetch` downloads the benchmark into `eval/data/`, which is ignored by git. `eval` calls the real Gemini API and uses free-tier quota, so always pass `--limit` unless you mean to run the whole split. See `scripts/run-eval.ts` for the other options. `eval:results` writes the aggregate tables to `eval/RESULTS.md`.

### Check a deployment

```
npm run smoke -- https://your-deployment.example --skip-analysis
```

Without `--skip-analysis` it also runs one real analysis and reports stage timings and whether the response streams in chunks. That uses about 8 Gemini requests. If the deployment is behind Vercel Deployment Protection, set `VERCEL_AUTOMATION_BYPASS_SECRET` in your shell first.

## Project layout

- `app/` and `components/`: the Next.js pages and the interface.
- `lib/pipeline/`: ingestion, paper lookup, claim extraction, pairing, rating, comparison, flags, calibration and quote verification.
- `lib/prompts/`: the model prompts, shared by the app and the evaluation.
- `fixtures/demo/`: the four built-in examples.
- `eval/`: benchmark results and the tuning log.
- `scripts/`: evaluation, fixture and smoke-check scripts.

## License

The code is released under the [MIT License](LICENSE). The benchmark dataset used for evaluation is GPL-3.0 and is not included in this repository; only aggregate results are. Article quotes in the built-in examples are short and are shown for commentary, with a link to the source.

