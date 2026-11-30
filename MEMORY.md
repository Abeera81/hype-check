# Memory

Update after major decisions, completed phases, or bugs future agents need to know about. Keep it short.

## Current State

- Current task: Phase 0 — scaffold Next.js app, tooling, folder structure, env setup
- Current phase: 0 of 7 (see TechDesign §10)
- Next step: propose Phase 0 plan, get approval, scaffold
- Blocked by: none

## Decisions

- 2026-11-30 Chose Hype Check over Context Lock: text-only (lower solo risk), measurable on a published benchmark, strong fit for a researcher/educator judge.
- 2026-11-30 Next.js App Router + TypeScript on Vercel free tier; no database, no auth.
- 2026-11-30 LLM extracts and rates; code decides labels; every quote verified verbatim.
- 2026-11-30 Scope: English, health/life-science news, open-access papers via Europe PMC.

## AI / Tooling Decisions

- 2026-11-30 Provider: Gemini API free tier ($0). Model IDs in env vars GEMINI_MODEL_MAIN / GEMINI_MODEL_LITE, confirmed from the API model list on Day 0.
- 2026-11-30 Eval: copenlu/scientific-exaggeration-detection (HF, GPL-3.0, train 100 / test 563). Data never committed. Baselines: majority class, zero-shot direct label.

## Known Issues

- Free-tier quota limits are per project and not guaranteed; eval runner must be resumable and throttled.

## Completed

- [ ] Phase 0 — Scaffold and tooling
- [ ] Phase 1 — Ingestion (F1, F2)
- [ ] Phase 2 — Study profile, claims, quote verifier (F3, F4)
- [ ] Phase 3 — Strength comparison + eval harness (F5, F8)
- [ ] Phase 4 — Distortion flags, calibrated headline, results UI (F6, F7)
- [ ] Phase 5 — Demo fixtures, polish, deploy, security pass (F9)
- [ ] Phase 6 — Full eval, README, screenshots, video
- [ ] Phase 7 — Devpost submission
