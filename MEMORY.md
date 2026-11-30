# Memory

Update after major decisions, completed phases, or bugs future agents need to know about. Keep it short.

## Current State

- Current task: Phase 2 complete (348 offline tests, full live smoke passed on 2026-11-30)
- Current phase: 2 of 7 done; next is Phase 3 — Strength comparison + eval harness (F5, F8), TechDesign §10
- Next step: propose the Phase 3 plan (pairEvidence, rateStrength, compare, eval scripts), wait for approval
- Blocked by: none

## Decisions

- 2026-11-30 Chose Hype Check over Context Lock: text-only (lower solo risk), measurable on a published benchmark, strong fit for a researcher/educator judge.
- 2026-11-30 Next.js App Router + TypeScript on Vercel free tier; no database, no auth.
- 2026-11-30 LLM extracts and rates; code decides labels; every quote verified verbatim.
- 2026-11-30 Scope: English, health/life-science news, open-access papers via Europe PMC.
- 2026-11-30 Model decision: profileStudy and extractClaims both run on the lite tier (`STAGE_TIERS` in `lib/gemini.ts`) because gemini-3.8-flash (GEMINI_MODEL_MAIN) returned 503 "high demand" on every live request that day. Phase 3 eval will compare lite vs flash per stage if quota allows, and the eval runner must pin one model with `deps.fallback: false`.

## AI / Tooling Decisions

- 2026-11-30 Provider: Gemini API free tier ($0). Model IDs in env vars GEMINI_MODEL_MAIN / GEMINI_MODEL_LITE, confirmed from the API model list on Day 0.
- 2026-11-30 Eval: copenlu/scientific-exaggeration-detection (HF, GPL-3.0, train 100 / test 563). Data never committed. Baselines: majority class, zero-shot direct label.

## Phase 0 Notes

- Installed: Next 16.4.6, React 19.3, Tailwind 4.3, zod 4, @google/genai 3, vitest 5, @playwright/test. `@types/node` is ^24 because vitest 5 rejects ^20.
- `lint` is `eslint .`; `test:e2e` builds and starts the server, reusing one on port 3000 if present.
- Pipeline, prompts, gemini, safeFetch, text and components are placeholders. Eval scripts print "not implemented".
- Removed scaffold options cacheComponents and partialPrefetching from next.config.ts to keep dynamic routes simple.
- First Playwright launch after browser install crashed once ("Target crashed"); two later runs passed.

## Phase 1 Notes

- `lib/text.ts`: `normalize()` is the shared normalizer for `verifyQuotes` (curly quotes/dashes to ASCII, zero-width removed, whitespace collapsed). `splitSentences()` splits on line breaks too, strips bullet markers, skips abbreviations, decimals, p-values; linear time (a 200k-char single line splits in well under a second).
- `lib/safeFetch.ts`: `SafeFetchError` has a `code`. Options: `accept` (html default; xml/json for Europe PMC), `timeoutMs`, `maxBytes`, `maxRedirects`, injectable `resolveHost` and `fetchImpl` for tests. `isBlockedAddress()` is exported.
- `lib/jats.ts`: `parseJats()` returns title plus sections (abstract, introduction, methods, results, discussion, limitations, conclusion, other). Headings are excluded from section text. Limitations come from a section title or a "limitation" sub-heading; paragraphs with no heading stay in discussion.
- `lib/pipeline/ingestArticle.ts`: `links` are `{ href, text, context }`, not bare hrefs, so identifiers can be ranked by link text and surrounding sentence. Same-host links are dropped. Over 60k chars truncates with `truncated: true`. Errors: `fetch_blocked`, `no_text` (empty paste).
- `lib/pipeline/paperIdentifiers.ts`: ranked candidates, tier 0 explicit user input, 1 context words (study, published, journal, researchers, paper...), 2 journal/doi.org hosts, 3 rest; first appearance breaks ties.
- `lib/pipeline/resolvePaper.ts`: input `{ paperId?, paperText?, articleLinks, articleText }`. A pasted `paperText` skips all network calls. Tries up to 3 ranked candidates (only the explicit one when the user gave an id). Returns `candidates` and `chosen`. Errors: `no_identifier`, `not_found`, `no_text`, plus `lookup_failed` (both services failed). Output also has `source` ("europepmc" | "ncbi" | null for pasted) and `fullTextStatus` ("ok" | "timeout" | "unavailable"). Deps for tests: `fetchPage`, `cache` (null disables), `searchTimeoutMs`, `fullTextTimeoutMs`, `ncbiEmail`, `ncbiMinIntervalMs`.
- Phase 1.1 resilience: Europe PMC search 15 s timeout with one retry on timeout or 5xx (about 30 s worst case); full text 20 s, no retry, falls back to abstract only with `fullTextStatus`. If the search still fails, `lib/ncbi.ts` tries NCBI E-utilities (esearch by DOI `[AID]`, efetch `rettype=abstract`, `retmode=xml`) through safeFetch with `tool=hype-check` and `email` from `NCBI_EMAIL` when set, spaced at least 340 ms apart. NCBI is skipped for PMCIDs, reports `openAccess: false` and no full text. When both services fail for the first candidate, resolvePaper stops and throws `lookup_failed` instead of trying more candidates.
- Cache: `LruCache` (100 entries, 1 hour TTL) in `lib/lruCache.ts`, keyed by `doi:`, `pmid:` and `pmcid:`; a paper is stored under all its ids. Only Europe PMC results with complete text are cached (not NCBI fallbacks, not open-access papers whose full text timed out). Tests call `clearResolvedPaperCache()` in `beforeEach`.
- `lib/xml.ts` holds shared XML helpers (parser has `htmlEntities: true`; without it numeric references like `&#xa0;` stay undecoded and would corrupt quote text). `lib/pubmed.ts` parses esearch and PubMed article XML.
- Fixtures in `tests/fixtures/europepmc/`: two OA searches (BMC Medicine coffee/tea, CC BY 4.0, plus a nutrition paper), one closed paper search, and the coffee paper's fullTextXML (PMC9673438).
- `tests/resolve.network.test.ts` runs only with `RUN_NETWORK=1`.

## Phase 2 Notes

- Live results 2026-11-30 (13 real requests in total). Final full smoke, 2 requests, all on gemini-3.5-flash-lite: profileStudy 1.6 s (minimal thinking; observational, humans, n=498158, 4 verbatim discussion limitations, 0 dropped) and extractClaims 3.2 s (7 model claims plus 2 lexicon claims, 0 dropped). It captured the headline, the causal opening sentence and both advice sentences. Raw recorder output is in `eval/runs/phase2-live*.json` (gitignored).
- Earlier live failures: gemini-3.8-flash (main) got 503 "This model is currently experiencing high demand" on 5 claims requests (also with thinking level low) and had one 30 s timeout; gemini-3.6-flash (fallback) timed out once at default thinking, then answered in 2.0 s with thinking low and returned the same claim ids as lite. This was a capacity problem, not a schema one: Gemini accepted the profile and claims schemas on the first try.
- Tiers and settings (`lib/gemini.ts`): `STAGE_TIERS` maps each stage to a tier (both lite now); `MODEL_SETTINGS` holds thinking level and timeout per tier (main: low, 45 s; lite: minimal, 30 s); no temperature is sent. A model's thinking level and timeout come from its own tier (the GEMINI_MODEL_LITE id is lite, anything else is main), so a pinned or fallback model never inherits the requested tier. Overrides: `thinkingLevel` per call or in deps, `requestTimeoutMs` in deps.
- Model chain: main tier tries GEMINI_MODEL_MAIN, GEMINI_MODEL_FALLBACK, GEMINI_MODEL_LITE; lite tier tries LITE then FALLBACK; a missing fallback is a shorter chain; duplicates dropped. Per model: 429 uses the 1/2/4 s backoff then moves on; 5xx or timeout gets one retry (the last model gets three); 404 moves on; other 4xx throw `ai_unavailable`. A 75 s stage deadline covers the whole chain, then `ai_unavailable` with `stage` set so the UI can show partial results. `generateJson` returns `modelId` (the answering model, goes to `meta.models`) and `fallbackUsed`; `deps.fallback: false` pins one model.
- extractClaims: the model picks sentence numbers only (article ids are `sentence.index + 1`; id 0 is a title that is not already a body sentence). A deterministic hype lexicon (`hypeMatches` in `lib/text.ts`: protects, prevents, cures, cuts the risk, slashes, reduces your risk, boosts, proves (not after a negation), good for, the secret to, linked to longer life, adds years, wards off, is key to, live longer) then adds any matching sentence the model skipped, marked `source: "lexicon"` (model picks are `"model"`). Total cap 10: all model picks first, then lexicon picks in article order. `deps.lexicon: false` turns it off. Known false positive: "Scientists have argued for decades about whether either one is good for the body." matched "good for" on the live run; consider skipping lexicon matches in sentences with whether/if or question wording.
- Claims prompt v2 (headline rule, advice rule, strongest-wording preference, invented blueberry few-shot) fixed the lite model skipping the headline and advice sentences. Lite and gemini-3.6-flash both still skipped "The findings mean that coffee and tea are good for everyone's heart" (a strong overreach), which is why the lexicon exists. Judge claims quality in the Phase 3 eval.
- profileStudy: the model returns sentence numbers for design, population, sampleSize and limitations; code keeps a field only if a cited number was shown, and keeps sampleSize only if the number appears in a cited sentence (thousands separators handled; "1.2 million" and "5%" never match). The real response is saved as `tests/fixtures/gemini/profile-coffee-response.json` with a regression test.
- Live test (`tests/live/phase2.live.test.ts`, skipped unless `RUN_LIVE=1`): `LIVE_MAX_REQUESTS` is a hard cap (retries included), `LIVE_STAGES` picks profile and/or claims, `LIVE_CLAIMS_MODEL=lite|fallback` pins claims through the GEMINI_MODEL_MAIN override (this no longer matches the lite-tier stage config, so update it before reuse), `LIVE_OUTPUT_FILE` saves the recorder report. Run it with `node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/live/phase2.live.test.ts`.

## Known Issues

- Free-tier quota limits are per project and not guaranteed; eval runner must be resumable and throttled.
- DNS rebinding: `safeFetch` resolves and checks the host, then `fetch` resolves it again. A hostile DNS server could answer differently the second time. Accepted for the MVP; closing it needs a custom connection agent that pins the checked IP.
- Europe PMC latency is erratic (0.8 s to 30 s+, occasional 503s and timeouts on 2026-11-30). Phase 1.1 added longer timeouts, a retry and the NCBI fallback; a live run on 2026-11-30 hit two Europe PMC timeouts and the NCBI fallback answered in 32.5 s total. User wait can reach about 30 s for the search plus 20 s for full text, so the UI needs a progress state. Keep demo fixtures as the last-resort fallback.

## Completed

- [x] Phase 0 — Scaffold and tooling (typecheck, test, lint, build, test:e2e all green 2026-11-30)
- [x] Phase 1 — Ingestion (F1, F2) (typecheck, unit tests, lint, build green 2026-11-30)
- [x] Phase 1.1 — Resilient paper lookup (typecheck, 160 unit tests, lint, build green; live test passed in 6.1 s on its last run, 2026-11-30)
- [x] Phase 2 — Study profile, claims, quote verifier (F3, F4) (typecheck, 348 unit tests, lint, build green; full live smoke passed 2026-11-30)
- [ ] Phase 3 — Strength comparison + eval harness (F5, F8)
- [ ] Phase 4 — Distortion flags, calibrated headline, results UI (F6, F7)
- [ ] Phase 5 — Demo fixtures, polish, deploy, security pass (F9)
- [ ] Phase 6 — Full eval, README, screenshots, video
- [ ] Phase 7 — Devpost submission
