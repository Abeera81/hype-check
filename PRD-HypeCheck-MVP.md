# PRD — Hype Check (MVP)

**Hackathon:** SLAY HACKS 2026 (Devpost) · **Builder:** Javeria Lodhi (solo) · **Level:** C (in-between)
**Deadline:** Dec 7, 2026, 5:00 PM EST (= Dec 8, 3:00 AM PKT). Internal target: submit by Dec 7, 12:00 PM EST.
**Budget:** $0 · **Status:** Draft v1, Nov 30, 2026

---

## 1. Product overview

**One-liner:** Hype Check shows you, sentence by sentence, where a health-science news story claims more than the study behind it actually found — with the paper's own words as proof.

**Launch goal:** A deployed, working web app plus a measured evaluation on a published research benchmark, submitted to SLAY HACKS 2026 with a 2–4 minute demo video.

**What it is not:** It is not a "fake news" detector and never labels an article true or false. It reports the gap between what the article says and what the paper supports, and it shows its evidence so a human can judge.

## 2. The problem

- Readers, students, and even journalists see headlines like "X prevents cancer" when the study was observational, in mice, or tiny.
- Expert annotation studies found that about one third of health-science press releases contain exaggerated claims and about 40% contain exaggerated advice (Sumner et al. 2014 / Bratton et al. 2019, as summarized in Wright 2025, arXiv:2506.23990).
- Checking this today means reading the paper yourself. Most readers can't access, find, or interpret it.
- Existing work is academic: research prototypes (e.g., IBM's MISSCI, the Stevens LLM pipelines, Copenhagen's MT-PET) — no simple tool a reader can use.

## 3. Target users

| User | Frustration | What they need from Hype Check |
|---|---|---|
| Curious reader (primary, demo persona) | "Is this coffee/cancer headline real?" — can't read papers | A plain verdict per claim, with the paper sentence beside it |
| Student / educator | Teaching science literacy is abstract | A concrete, explorable example of how findings get inflated |
| Science writer / editor | Wants to avoid overstating before publishing | Paste a draft, see which sentences outrun the evidence, get a calibrated rewrite |

**Demo persona:** Sara, 34, sees "Daily coffee cuts heart failure risk by 30%" shared in a family group chat. She pastes the link into Hype Check and in 20 seconds sees that the study was observational, so the article's causal wording ("cuts") is stronger than the paper's ("was associated with").

## 4. User journey (core flow)

1. Sara opens Hype Check and pastes an article URL (or the article text if the site blocks fetching).
2. Hype Check finds the cited study (DOI/PubMed link in the article) or Sara pastes the DOI/PMID.
3. Within ~20–40 s she sees:
   - **Study card:** design (e.g., observational cohort), population (humans / mice / cells), sample size, stated limitations — each with a quoted source line.
   - **Claim list:** each article claim about the findings, tagged **Exaggerates / Matches / Downplays**, with the paper sentence it was compared to shown side by side and the strength words highlighted ("cuts" vs "associated with").
   - **Distortion flags:** e.g., "Causal language for an observational study", "Mouse result presented as human", "Hedge dropped", "Advice not in paper".
   - **Calibrated headline:** a rewrite that says only what the paper supports.
4. Sara can expand any flag to read why, and copy a short shareable summary.

## 5. MVP features (must-have, P0)

| # | Feature | User story | Success criteria (checkable) |
|---|---|---|---|
| F1 | Article input | As a reader, I can paste a URL or raw text so I can check any story | URL fetch works on ≥3 of 5 test news sites; paste always works; clear error if fetch is blocked |
| F2 | Paper resolution | As a reader, the app finds the study from a DOI/PMID/link | Resolves DOI and PMID via Europe PMC; pulls abstract always and full text when open access; manual abstract paste fallback |
| F3 | Study profile | As a reader, I see what kind of study it was | Extracts design, population, sample size, limitations as validated JSON; every field has a supporting quote that exists verbatim in the paper text (or is marked "not stated") |
| F4 | Claim extraction + pairing | As a reader, I see each claim matched to what the paper says | Extracts 1–8 finding claims; each paired with the most relevant paper sentence; both shown side by side |
| F5 | Claim-strength comparison | As a reader, I know if each claim exaggerates | Both sentences rated on the benchmark's 0–3 scale (no relation / correlation / conditional causation / causation); label computed in code: Exaggerates / Matches / Downplays |
| F6 | Distortion flags | As a reader, I learn *how* it was inflated | At least 4 flag types implemented, each with evidence quotes |
| F7 | Calibrated headline | As a writer, I get wording the paper supports | Rewrite is re-rated and must not exceed the paper's strength; otherwise regenerated once, then template fallback |
| F8 | Evaluation report | As a judge, I can see how accurate it is | Script runs on the published benchmark (test split) and outputs macro-F1 vs baselines into `eval/RESULTS.md` |
| F9 | Demo examples | As a judge, I can try it instantly | 3 preloaded real examples that render even if the AI quota is exhausted |

## 6. Nice-to-have (only after all P0s pass)

- Shareable result link (encoded in URL).
- "Writer mode": paste your own draft before publishing.
- Running the published MT-PET model as an extra baseline (Colab notebook).
- Browser bookmarklet.

## 7. Out of scope (MVP) — and when it comes back

| Item | Why not now | Returns at |
|---|---|---|
| Paywalled papers | No legal access | v2 via user-uploaded PDF |
| Non-health science domains | Benchmark and Europe PMC are biomedical | v2 |
| Non-English articles | Eval data is English | v2 |
| Accounts, history, database | Not needed for the demo | v2 |
| Video/audio claims | Different problem (see Context Lock) | Separate project |

## 8. Success metrics

**For the hackathon (by Dec 7):**
- Deployed URL works end-to-end on the 3 demo examples.
- Benchmark eval completed; exaggeration-label macro-F1 reported against two baselines (majority class, zero-shot direct LLM label).
- 100% of quotes shown in the UI exist verbatim in their source (verified in code).
- Median analysis time ≤ 40 s.

**Short term (after the hackathon):** 20 real users try it; ≥ 50% say a flag changed how they read the story.

## 9. Design and feel

- Calm, editorial, trustworthy — closer to a newspaper fact-box than a dashboard.
- Signature element: **side-by-side "Article said / Paper found" cards** with strength words highlighted.
- Three colors only for labels: Exaggerates (warm amber/red), Matches (neutral green), Downplays (blue). Never color alone — always the word too.
- Mobile-friendly, keyboard accessible, readable type.

## 10. Technical and security requirements (summary — details in Tech Design)

- Web app on Vercel free tier; AI via Gemini API free tier; paper data via Europe PMC (no key).
- API key only on the server. Fetching user URLs must block private/internal addresses, cap size and time.
- Article and paper text are treated as data, never as instructions to the model.
- No personal data stored. Free-tier Gemini inputs may be used by Google to improve products — inputs are public news/papers only, and the UI says so.

## 11. AI scope

| Question | Answer |
|---|---|
| What the AI reads | Public article text and open-access paper text |
| What the AI writes | Structured JSON (study profile, claims, ratings, flags, rewrite). No free-form verdicts |
| What the AI must not do | Decide the final label (code does), invent quotes (verifier drops them), call anything "fake" |
| Actions needing confirmation | None — read-only tool |
| Fallback | Retry with backoff on rate limits; then show cached demo results and a clear message |
| Evaluation | Published benchmark (Wright & Augenstein 2021, EMNLP; Hugging Face `copenlu/scientific-exaggeration-detection`) + 10 hand-checked real article/paper pairs |

## 12. Budget and constraints

- $0. Solo builder. ~7 days. Gemini free-tier rate limits are per project and not guaranteed — design must cache and degrade gracefully.
- Benchmark data is GPL-3.0: download it at eval time; do not commit it to the repo; publish only aggregate results.

## 13. Judging alignment (SLAY HACKS official rules weights)

| Criterion | Weight | How Hype Check scores |
|---|---|---|
| Innovation & Originality | 25% | Turns academic research into the first usable reader tool; evidence-first design |
| Technical Implementation | 25% | Multi-stage pipeline, deterministic label logic, quote verifier, benchmark eval with ablation |
| Real World Impact | 20% | Health misinformation is global; useful to readers, teachers, writers |
| AI Integration & Responsible Use | 15% | AI does extraction/rating; code decides; every claim cited; no "fake" labels; measured accuracy and stated limits |
| UX & Presentation | 15% | Side-by-side evidence cards; instant demo examples; clear 3-minute video |

## 14. Open questions and assumptions

- ASSUMPTION: Gemini free-tier Flash/Flash-Lite models are sufficient for quality and quota. Confirm exact model IDs in AI Studio on Day 0 (model names change often).
- OPEN: Which 3 real news stories to use as demo examples (need open-access papers). Pick on Day 1.
- OPEN: Whether judges try URLs from paywalled news sites — paste fallback covers this.

## 15. Definition of done

- All P0 features meet their success criteria.
- Unit tests, typecheck, build, and the browser smoke test pass.
- `eval/RESULTS.md` contains real numbers produced by the committed script.
- Deployed URL, public repo with README and setup steps, screenshots, demo video, and Devpost write-up submitted before the deadline.

---

## Handoff Context

Next step: Tech Design (TechDesign-HypeCheck-MVP.md), then Part 4 agent files (AGENTS.md, MEMORY.md, REVIEW-CHECKLIST.md, agent_docs/, CLAUDE.md pointer) for Claude Code.

```json
{
  "app_name": "Hype Check",
  "doc_type": "prd",
  "user_level": "C",
  "platform": "web",
  "must_have_features": ["F1 Article input", "F2 Paper resolution", "F3 Study profile", "F4 Claim extraction and pairing", "F5 Claim-strength comparison", "F6 Distortion flags", "F7 Calibrated headline", "F8 Evaluation report", "F9 Demo examples"],
  "ai_features": true,
  "budget": "$0",
  "deadline": "2026-12-07T17:00:00-05:00",
  "team_size": 1
}
```
