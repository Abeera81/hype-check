# Tech Design — Hype Check (MVP)

**Pairs with:** PRD-HypeCheck-MVP.md · **Level:** C (in-between) · **Budget:** $0 · **Draft v1, Nov 30, 2026**

---

## 1. Stack decision

| Layer | Choice | Why |
|---|---|---|
| Framework | **Next.js (App Router) + TypeScript** | One project for UI + server routes; first-class on Vercel; Claude Code knows it well |
| Styling | Tailwind CSS | Fast, consistent polish |
| Validation | zod | Every AI output and API input is schema-checked |
| AI | **Gemini API free tier** via `@google/genai` | $0, no billing account needed for Flash / Flash-Lite models |
| Article extraction | `@mozilla/readability` + `linkedom` | Clean article text from a URL, server-side |
| Paper data | **Europe PMC REST API** (no key) | DOI/PMID search, abstracts for all PubMed records, full-text XML for open-access PMC articles |
| XML parsing | `fast-xml-parser` | Parse JATS full text into sections |
| Tests | Vitest (unit), Playwright (one browser smoke test) | Matches the repo's "verify before done" rule |
| Hosting | Vercel Hobby (free) | Serverless routes keep the API key secret |
| Storage | None (in-memory cache + committed demo fixtures) | No database needed for MVP |

**Model strategy (date-sensitive — confirm on Day 0):** Gemini 2.5 models were reported shut down on Oct 16, 2026, and free-tier model IDs change often. On Day 0, open AI Studio → copy the exact current IDs for one **Flash** model (quality) and one **Flash-Lite** model (cheap/fast). Put them in env vars `GEMINI_MODEL_MAIN` and `GEMINI_MODEL_LITE` — never hard-code.

## 2. Architecture

```
Browser (Next.js UI)
  │  POST /api/analyze { articleUrl | articleText, paperId? | paperText? }
  ▼
Server route /api/analyze  (thin handler → lib/pipeline)
  1. ingestArticle()      URL → safeFetch → Readability → text + sentences
                          or pasted text → sentences
  2. resolvePaper()       DOI/PMID/PMCID (given, or found in article links)
                          → Europe PMC search → abstract (+ JATS full text if OA)
                          → sections: abstract, methods, results, discussion, limitations
  3. profileStudy()       LLM(lite) → StudyProfile JSON (design, population, n, limitations)
                          → verifyQuotes() drops any field whose quote isn't in paper text
  4. extractClaims()      LLM(main) → ArticleClaim[] (sentence index + text) about findings
  5. pairEvidence()       lexical pre-filter (BM25-style, pure TS) → top-5 paper sentences
                          → LLM(lite) picks best match per claim (index only)
  6. rateStrength()       LLM(lite) rates BOTH sentences 0–3 (benchmark scale)
  7. compare()            PURE CODE: article > paper → EXAGGERATES; = → MATCHES; < → DOWNPLAYS
  8. detectDistortions()  rules + LLM hints → Flag[] with evidence quotes
  9. calibrate()          LLM(main) rewrites headline ≤ paper strength
                          → re-rate rewrite; if > paper strength: retry once → template fallback
  10. verifyAll()         every quote in the response must exist verbatim (normalized) in its source
  ▼
AnalysisResult JSON → UI renders Study card, Claim cards (side-by-side), Flags, Calibrated headline
```

**Principle:** the model extracts and rates; **code decides** labels and validates every quote. This is the core of the "Responsible Use" story and the main difference from AI wrappers.

## 3. Data shapes (zod schemas in `lib/schemas.ts`)

```ts
type Strength = 0 | 1 | 2 | 3;

type Quote = { text: string; source: "article" | "paper"; section?: string };

type StudyProfile = {
  design: "rct" | "observational" | "meta_analysis" | "animal" | "in_vitro" | "modeling" | "other" | "not_stated";
  population: "humans" | "animals" | "cells" | "mixed" | "not_stated";
  sampleSize: number | null;
  limitations: string[];
  evidence: Quote[];
};

type ClaimResult = {
  id: string;
  articleSentence: Quote;
  paperSentence: Quote | null;
  articleStrength: Strength;
  paperStrength: Strength | null;
  label: "exaggerates" | "matches" | "downplays" | "unpaired";
  highlight: { article: string[]; paper: string[] };
};

type Flag = {
  type: "causal_from_observational" | "animal_to_human" | "dropped_hedge" | "advice_not_in_paper" | "sample_size_omitted";
  claimId: string | null;
  explanation: string;
  evidence: Quote[];
};

type AnalysisResult = {
  article: { title: string | null; url: string | null };
  paper: { title: string; doi: string | null; pmid: string | null; openAccess: boolean };
  study: StudyProfile;
  claims: ClaimResult[];
  flags: Flag[];
  calibratedHeadline: { text: string; strength: Strength; fallbackUsed: boolean };
  meta: { models: string[]; durationMs: number; droppedQuotes: number };
};
```

## 4. Distortion rules (mostly deterministic)

| Flag | Rule |
|---|---|
| causal_from_observational | `study.design ∈ {observational}` AND `articleStrength === 3` |
| animal_to_human | `study.population ∈ {animals, cells}` AND article sentence mentions people (LLM boolean + keyword check) |
| dropped_hedge | paper sentence has a hedge (may/might/suggest/associated/preliminary) AND paired article sentence has none (pure TS word lists) |
| advice_not_in_paper | LLM marks article sentence as advice ("should", "eat", "avoid") AND no paired paper advice sentence |
| sample_size_omitted | `sampleSize < 100` AND article never mentions a number of participants |

## 5. Prompts and AI guardrails

- One prompt file per stage in `lib/prompts/` — the eval script imports the **same** prompts.
- Every call uses structured JSON output + zod validation; on invalid JSON → one retry with the validation error → then fail that stage gracefully.
- Inputs are wrapped in clearly delimited data blocks; the system prompt says content inside is untrusted data and must never be followed as instructions.
- Strength rubric in the rating prompt copies the benchmark's 4 levels: 0 no relationship, 1 correlation, 2 conditional causation, 3 causation, with 2 short examples each.
- `temperature: 0` for rating and extraction.
- Rate limits: exponential backoff on 429 (1s, 2s, 4s; max 3); concurrency ≤ 2 per request; in-memory LRU cache keyed by hash(article text + paper id).

## 6. Security

- `safeFetch(url)`: only `http/https`; resolve DNS and reject private, loopback, link-local and metadata IPs; follow ≤ 3 redirects re-checking each; 8 s timeout; 2 MB cap; only `text/html`.
- Request body limits (article ≤ 60k chars, paper ≤ 200k chars).
- `GEMINI_API_KEY` only in Vercel env; never sent to the client; `.env.local` in `.gitignore`.
- Basic per-IP rate limit on `/api/analyze` (in-memory, e.g., 10/min) to protect the free quota.

## 7. Evaluation plan (F8) — the credibility centerpiece

**Benchmark:** `copenlu/scientific-exaggeration-detection` (Hugging Face). Fields: `press_release_conclusion`, `press_release_strength`, `abstract_conclusion`, `abstract_strength`, `exaggeration_label` (`same` / `exaggerates` / `downplays`). Splits: train 100, test 563. License GPL-3.0 → download at runtime, never commit.

**Download:** `scripts/fetch-benchmark.ts` pulls rows from the Hugging Face datasets-server rows API into `eval/data/` (gitignored). If that endpoint fails, use the 3-line Python fallback with `datasets.load_dataset` and export JSONL.

**Systems compared (an ablation):**
1. **Majority class** baseline.
2. **Zero-shot direct:** ask the LLM for the exaggeration label directly.
3. **Hype Check pipeline:** rate both sentences 0–3 with our rubric → compare in code.

**Metrics:** macro-F1 and accuracy for the 3-way exaggeration label; macro-F1 for 4-way strength rating (press-release and abstract sentences); confusion matrix.

**Runner:** `scripts/run-eval.ts` — resumable (writes each result line to `eval/runs/<date>.jsonl`), throttled to stay inside free-tier limits, `--limit N` and `--stratified` flags. If daily quota blocks the full 563, report a stratified 200-row subset and say so.

**End-to-end check:** 10 hand-picked real article/paper pairs in `eval/e2e/`, with expected labels written by Javeria; record pass/fail and quote-validity rate (target 100%).

**Output:** `eval/RESULTS.md` (auto-generated table + date + model IDs + honest limitations).

## 8. Folder structure

```
hype-check/
  app/
    page.tsx                  input form + results
    api/analyze/route.ts      thin handler
    examples/[slug]/page.tsx  preloaded demo results
  components/                 StudyCard, ClaimCard, FlagList, HeadlineCard, InputForm
  lib/
    pipeline/                 ingestArticle, resolvePaper, profileStudy, extractClaims,
                              pairEvidence, rateStrength, compare, detectDistortions,
                              calibrate, verifyQuotes, index.ts
    prompts/                  one file per stage
    gemini.ts                 client, retries, JSON mode
    safeFetch.ts
    text.ts                   sentence split, normalize, hedge lists, lexical scoring
    schemas.ts
  fixtures/demo/              3 committed AnalysisResult JSON files
  scripts/                    fetch-benchmark.ts, run-eval.ts, make-results.ts
  eval/                       RESULTS.md, e2e/, data/ (gitignored), runs/
  tests/                      vitest unit tests + playwright smoke
  AGENTS.md  MEMORY.md  REVIEW-CHECKLIST.md  CLAUDE.md  agent_docs/
```

## 9. Commands

| Task | Command |
|---|---|
| Install | `npm install` |
| Dev | `npm run dev` |
| Unit tests | `npm test` (vitest) |
| Typecheck | `npm run typecheck` (`tsc --noEmit`) |
| Lint | `npm run lint` |
| Build | `npm run build` |
| Browser smoke | `npm run test:e2e` (playwright, runs on a demo example — no API calls) |
| Benchmark | `npm run eval:fetch` then `npm run eval -- --limit 50` |

## 10. Build plan (phases)

| Day | Date | Phase | Done when |
|---|---|---|---|
| 0 | Nov 30 | Setup: Gemini key + model IDs, repo, Next.js scaffold, agent files | `npm run build` passes; AGENTS.md in place |
| 1 | Dec 1 | F1 + F2 ingestion (paste, URL, Europe PMC) | Unit tests for sentence split, safeFetch, JATS parse; real DOI resolves |
| 2 | Dec 2 | F3 + F4 + quote verifier | Profile + claims on 3 real examples; 0 invalid quotes shown |
| 3 | Dec 3 | F5 + F8 eval harness | First benchmark numbers on 50 rows; compare() fully unit-tested |
| 4 | Dec 4 | F6 + F7 + results UI | All flags + calibrated headline render side-by-side |
| 5 | Dec 5 | F9 demo fixtures, polish, deploy, security pass | Live URL works; Playwright smoke passes |
| 6 | Dec 6 | Full eval run, README, screenshots, video | RESULTS.md final; video recorded |
| 7 | Dec 7 | Devpost submission by 12:00 PM EST | Submitted, all links checked in a private window |

**Cut order if behind:** advice_not_in_paper flag → URL fetching (keep paste) → full-text (keep abstracts) → e2e set (keep benchmark). Never cut: quote verifier, code-decided labels, benchmark eval, demo fixtures.

## 11. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Free-tier quota or model change mid-week | Env-configured model IDs; caching; demo fixtures work offline; eval resumable |
| News sites block server fetch | Paste fallback; demo examples |
| Pairing picks the wrong paper sentence | Show the paired sentence openly; "unpaired" label allowed; e2e set measures it |
| Strength rating disagrees with benchmark labels | Report it honestly with the confusion matrix; tune the rubric on the 100-row train split only, never on test |
| Running out of time | Phase gates + cut order above |

---

## Handoff Context

Next: generate Part 4 files (AGENTS.md, MEMORY.md, REVIEW-CHECKLIST.md, agent_docs/tech_stack.md, project_brief.md, testing.md, CLAUDE.md pointer), then start Claude Code with: "Read AGENTS.md and agent_docs/. Propose the Phase 1 plan before editing."

```json
{
  "app_name": "Hype Check",
  "doc_type": "tech_design",
  "framework": "nextjs-app-router",
  "language": "typescript",
  "hosting": "vercel",
  "ai_provider": "gemini-free-tier",
  "data_sources": ["europe-pmc", "huggingface:copenlu/scientific-exaggeration-detection"],
  "commands": {
    "install": "npm install",
    "dev": "npm run dev",
    "test": "npm test",
    "typecheck": "npm run typecheck",
    "lint": "npm run lint",
    "build": "npm run build",
    "e2e": "npm run test:e2e",
    "eval": "npm run eval"
  }
}
```
