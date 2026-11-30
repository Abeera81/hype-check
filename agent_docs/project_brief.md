# Project Brief

## Product

- One-line vision: Show readers exactly where a health-science news story claims more than its study found, using the paper's own words as proof.
- Target users: curious readers (primary), students/educators, science writers.
- Primary user outcome: in under 40 seconds, see each article claim side by side with the paper sentence it was compared to, labeled Exaggerates / Matches / Downplays, plus a headline the paper actually supports.

## Scope

- Must ship (PRD §5):
  - F1 Article input (URL or paste)
  - F2 Paper resolution via Europe PMC (DOI/PMID/PMCID or pasted abstract)
  - F3 Study profile with verified quotes
  - F4 Claim extraction and evidence pairing
  - F5 Claim-strength rating (0–3) and code-decided label
  - F6 Distortion flags (≥4 types)
  - F7 Calibrated headline, re-rated so it never exceeds the paper's strength
  - F8 Benchmark evaluation report
  - F9 Three preloaded demo examples that work with zero API calls
- Not in v1: paywalled papers, non-health domains, non-English, accounts, history, database, audio/video.

## Principles

- Evidence before opinion: never show a claim without its paired quote, never call anything "fake".
- The model extracts; code decides.
- Solve the core flow before adding polish; polish before extra features.
- Verify user-visible work in the browser.

## AI Position

- AI is used for: study profiling, claim extraction, evidence pairing, strength rating, calibrated rewriting.
- AI is not used for: the final label, quote validity, distortion rule logic (beyond boolean hints), anything shown as a verbatim quote without verification.
- Human approval required for: nothing at runtime (read-only). Dev-time: full eval runs and production deploys.

## Design direction

- Calm, editorial, trustworthy — a newspaper fact-box, not a dashboard.
- Signature component: side-by-side "Article said / Paper found" cards with strength words highlighted.
- Label colors: Exaggerates amber/red, Matches green, Downplays blue — always paired with the word.
- Mobile-friendly, keyboard accessible, WCAG AA contrast.
