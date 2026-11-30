# Memory

Update after major decisions, completed phases, or bugs future agents need to know about. Keep it short.

## Current State

- Current task: Phase 2 code complete and passing offline (280 tests); live smoke passes for profile (lite) and claims (lite, pinned) but not for claims on the main tier
- Current phase: 2 of 7 in progress (Gemini client with thinking levels, timeouts, stage deadline and model fallback chain, prompts, profileStudy, extractClaims, verifyQuotes)
- Next step: get one live claims answer from GEMINI_MODEL_MAIN or GEMINI_MODEL_FALLBACK (one live request left of the 4 granted on 2026-11-30), or decide to run claims on lite; then commit "Phase 2: live smoke passing"
- Blocked by: gemini-3.8-flash (GEMINI_MODEL_MAIN) returned 503 "high demand" on every live claims request, now also with thinking level low; the fallback gemini-3.6-flash has only been tried before the thinking change

## Decisions

- 2026-11-30 Chose Hype Check over Context Lock: text-only (lower solo risk), measurable on a published benchmark, strong fit for a researcher/educator judge.
- 2026-11-30 Next.js App Router + TypeScript on Vercel free tier; no database, no auth.
- 2026-11-30 LLM extracts and rates; code decides labels; every quote verified verbatim.
- 2026-11-30 Scope: English, health/life-science news, open-access papers via Europe PMC.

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

- Live results 2026-11-30 (10 real requests in total): profileStudy on the lite model worked first try (1.9 s, valid JSON, schema accepted); the exact response is saved as `tests/fixtures/gemini/profile-coffee-response.json` with a regression test. extractClaims on the main model (gemini-3.8-flash) got 503 UNAVAILABLE ("This model is currently experiencing high demand") on 4 of 5 requests and a 30 s timeout on the fifth; the fallback (gemini-3.6-flash) also timed out at 30 s. Not a 429 and not a schema problem. extractClaims pinned to the lite model (gemini-3.5-flash-lite) passed in 1.5 s with 4 valid verbatim claims and 0 dropped, so the claims prompt, schema and parsing work live.
- Claims prompt v2 (headline rule, advice rule, strongest-wording preference, invented few-shot example): with the old prompt the lite model skipped the headline, the most causal opening sentence and both advice sentences. With v2 (live, lite pinned, 1.3 s, 8 claims, 0 dropped) it captured the headline, the opening sentence ("protects you from an early death") and both advice sentences with isAdvice true. It still skipped "The findings mean that coffee and tea are good for everyone's heart" (a strong causal sentence) while keeping weaker findings sentences, so the cap-8 "most strongly worded" preference is not reliable on lite. Judge claims quality in the Phase 3 eval before trusting lite for this stage.
- Gemini 3.x settings (`MODEL_SETTINGS` in `lib/gemini.ts`): no temperature; `thinkingConfig.thinkingLevel` is "low" for the main tier and "minimal" for lite (overridable per call or via deps); request timeout 45 s main, 30 s lite; 75 s stage deadline across the whole fallback chain, after which `generateJson` throws `ai_unavailable` with `stage` set to the stage name (`profileStudy`, `extractClaims`) so the UI can show partial results. The level follows the requested tier even when a fallback model answers.
- Model chain (`lib/gemini.ts`): main tier tries GEMINI_MODEL_MAIN, then GEMINI_MODEL_FALLBACK, then GEMINI_MODEL_LITE; lite tier tries LITE then FALLBACK; missing fallback means a shorter chain, duplicates dropped. Per model: 429 uses the 1/2/4 s backoff; 5xx or a 30 s timeout gets one retry (the last model in the chain gets three); 404 moves on; other 4xx throw `ai_unavailable` at once. `generateJson` returns `modelId` (the model that answered) and `fallbackUsed`; the stage results already expose it as `model` for `meta.models`. `deps.fallback: false` pins one model; the Phase 3 eval runner must use it. Worst case when every model fails is 8 requests and roughly 4 minutes, which needs a UI progress state or a lower overall deadline.
- The live test (`tests/live/phase2.live.test.ts`) is skipped unless `RUN_LIVE=1`; `LIVE_MAX_REQUESTS` caps total requests (retries included), `LIVE_STAGES` picks `profile`, `claims` or both, and a recorder writes per-request model, status, duration and raw response to `LIVE_OUTPUT_FILE`.
- Sentence numbering: paper prompts use the original `PaperSentence.index`; article prompts use `sentence.index + 1`, with id 0 reserved for a title that is not already a body sentence.
- Live test switches: `LIVE_STAGES` (profile, claims), `LIVE_MAX_REQUESTS` (hard cap, retries included), `LIVE_CLAIMS_MODEL=lite` (pins claims to the lite model, fallback off), `LIVE_OUTPUT_FILE`. The report also has a `captured` block (headline, opening sentence, both advice sentences). Raw recorder output from this session is in `eval/runs/phase2-live*.json` (gitignored).

## Known Issues

- Free-tier quota limits are per project and not guaranteed; eval runner must be resumable and throttled.
- DNS rebinding: `safeFetch` resolves and checks the host, then `fetch` resolves it again. A hostile DNS server could answer differently the second time. Accepted for the MVP; closing it needs a custom connection agent that pins the checked IP.
- Europe PMC latency is erratic (0.8 s to 30 s+, occasional 503s and timeouts on 2026-11-30). Phase 1.1 added longer timeouts, a retry and the NCBI fallback; a live run on 2026-11-30 hit two Europe PMC timeouts and the NCBI fallback answered in 32.5 s total. User wait can reach about 30 s for the search plus 20 s for full text, so the UI needs a progress state. Keep demo fixtures as the last-resort fallback.

## Completed

- [x] Phase 0 — Scaffold and tooling (typecheck, test, lint, build, test:e2e all green 2026-11-30)
- [x] Phase 1 — Ingestion (F1, F2) (typecheck, unit tests, lint, build green 2026-11-30)
- [x] Phase 1.1 — Resilient paper lookup (typecheck, 160 unit tests, lint, build green; live test passed in 6.1 s on its last run, 2026-11-30)
- [ ] Phase 2 — Study profile, claims, quote verifier (F3, F4)
- [ ] Phase 3 — Strength comparison + eval harness (F5, F8)
- [ ] Phase 4 — Distortion flags, calibrated headline, results UI (F6, F7)
- [ ] Phase 5 — Demo fixtures, polish, deploy, security pass (F9)
- [ ] Phase 6 — Full eval, README, screenshots, video
- [ ] Phase 7 — Devpost submission
