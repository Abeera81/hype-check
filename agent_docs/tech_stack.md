# Tech Stack

Last verified: 2026-11

## Stack

| Area | Choice | Notes |
|------|--------|-------|
| Frontend | Next.js (App Router, latest stable) + React + TypeScript (strict) | One project for UI and server routes |
| Backend | Next.js route handlers on Vercel serverless (Node runtime) | `/api/analyze`; thin handler, logic in `lib/pipeline` |
| Database | None | In-memory LRU cache + committed demo fixtures |
| Auth | None | Not in scope |
| Styling | Tailwind CSS | Editorial look; see project_brief design direction |
| Validation | zod | All AI outputs and API inputs |
| Article extraction | @mozilla/readability + linkedom | Server-side only, through safeFetch |
| Paper data | Europe PMC REST API (no key) | Search by DOI/PMID; fullTextXML for open-access PMC articles |
| XML | fast-xml-parser | JATS → sections |
| Tests | Vitest, Playwright | Unit + one browser smoke test |
| Scripts | tsx (dev dependency) | Runs `scripts/*.ts` (benchmark fetch, eval runner, results) with the `@/` import alias; node flag `--env-file-if-exists=.env.local` loads the key |
| Deployment | Vercel Hobby | Preview deploys from branches; production only with approval |

## Environment variables

- `GEMINI_API_KEY` — server only, in `.env.local` and Vercel settings
- `GEMINI_MODEL_MAIN` — exact Flash model ID from the API model list
- `GEMINI_MODEL_LITE` — exact Flash-Lite model ID from the API model list
- `GEMINI_MODEL_FALLBACK` — optional second model ID tried when the primary model fails (503, 5xx, timeout, exhausted 429 backoff); chain is MAIN, FALLBACK, LITE for the main tier and LITE, FALLBACK for the lite tier; pass `fallback: false` to pin one model (the eval runner must)
- `NCBI_EMAIL` — contact email sent to NCBI E-utilities as the `email` parameter (optional; fallback lookups only)
- `OPENALEX_API_KEY` — OpenAlex API key, sent as a bearer token on single-work lookups by DOI (the general paper source for non-open-access and non-biomedical papers; lookups work without it at a lower daily budget; server only, never logged)

A committed `.env.example` lists these names with empty values.

## Commands

- Setup: `npm install`
- Dev: `npm run dev`
- Test: `npm test`
- Typecheck: `npm run typecheck`
- Lint/format: `npm run lint`
- Build: `npm run build`
- Browser check: `npm run test:e2e`
- Benchmark: `npm run eval:fetch` then `npm run eval -- --limit 50`; `npm run eval:results` writes `eval/RESULTS.md` from `eval/runs/*.jsonl`

## AI Runtime

- Provider/runtime: Gemini API free tier via `@google/genai`
- Model can see:
  - Public: news article text, open-access paper text
  - User-owned: none
  - Never send: API keys, env files, IPs, logs
- Tools/actions: read only; structured JSON output; temperature 0 for extraction and rating
- Approval gates: none at runtime
- Retention/training setting to verify: free-tier inputs may be used by Google to improve products — disclosed in the UI footer
- Fallback: retry 429 with backoff 1/2/4 s; then quota message + demo example links

## Important Patterns

- Data fetching: client posts to `/api/analyze`; server runs the pipeline; no client-side calls to Gemini or Europe PMC
- State management: React state in the page; no global store
- Forms/validation: zod schemas shared between route and client
- Error handling: each pipeline stage returns a typed result or a typed error; the UI shows partial results with a clear notice when a stage fails
- Logging/monitoring: console logs on the server with stage timings; never log article text or keys
