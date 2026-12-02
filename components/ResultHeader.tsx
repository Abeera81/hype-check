"use client";

import type { FullAnalysis } from "@/lib/analysisSchemas";

function paperHref(paper: FullAnalysis["paper"]): string | null {
  if (paper.doi) return `https://doi.org/${paper.doi}`;
  if (paper.pmid) return `https://pubmed.ncbi.nlm.nih.gov/${paper.pmid}/`;
  return null;
}

const SOURCE_NAMES = { europepmc: "Europe PMC", ncbi: "PubMed", openalex: "OpenAlex" } as const;

export function ResultHeader({
  result,
  onPickCandidate,
}: {
  result: FullAnalysis;
  onPickCandidate?: (index: number) => void;
}) {
  const href = paperHref(result.paper);
  const sourceName = result.source ? SOURCE_NAMES[result.source] : "Pasted by you";
  const chosenIndex = result.chosenCandidate
    ? result.candidates.findIndex(
        (candidate) =>
          candidate.kind === result.chosenCandidate?.kind && candidate.value === result.chosenCandidate?.value,
      )
    : -1;
  return (
    <header className="space-y-3">
      <p className="text-sm font-semibold uppercase tracking-wide text-muted">Article</p>
      <h1 className="font-serif text-3xl font-semibold leading-tight md:text-4xl">
        {result.article.url ? (
          <a href={result.article.url} className="underline decoration-1 underline-offset-4" rel="noopener noreferrer">
            {result.article.title ?? result.article.url}
          </a>
        ) : (
          (result.article.title ?? "Pasted article")
        )}
      </h1>
      <p className="text-sm font-semibold uppercase tracking-wide text-muted">Compared with the study</p>
      <p className="font-serif text-xl leading-snug">
        {href ? (
          <a href={href} className="underline decoration-1 underline-offset-4" rel="noopener noreferrer">
            {result.paper.title}
          </a>
        ) : (
          result.paper.title
        )}
      </p>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="rounded border border-neutral-line bg-neutral-bg px-2 py-0.5 font-semibold text-neutral-ink">
          Source: {sourceName}
        </span>
        {result.paper.field ? (
          <span className="rounded border border-neutral-line bg-neutral-bg px-2 py-0.5 font-semibold text-neutral-ink">
            Field: {result.paper.field}
            {result.paper.year ? `, ${result.paper.year}` : ""}
          </span>
        ) : null}
        {result.textSource === "full_text" ? (
          <span className="text-muted">Full text read</span>
        ) : (
          <span className="rounded border border-exag-line bg-exag-bg px-2 py-0.5 font-semibold text-exag-ink">
            {result.textSource === "pasted" ? "Based on the abstract you pasted" : "Only the abstract was available"}
          </span>
        )}
        {onPickCandidate && result.candidates.length > 1 ? (
          <label className="flex items-center gap-2">
            <span className="font-semibold">Wrong study?</span>
            <select
              className="rounded border border-neutral-line bg-raised px-2 py-1"
              value=""
              onChange={(event) => {
                if (event.target.value !== "") onPickCandidate(Number(event.target.value));
              }}
            >
              <option value="">Pick another</option>
              {result.candidates.map((candidate, index) =>
                index === chosenIndex ? null : (
                  <option key={`${candidate.kind}-${candidate.value}`} value={index}>
                    {candidate.kind.toUpperCase()}: {candidate.value}
                  </option>
                ),
              )}
            </select>
          </label>
        ) : null}
      </div>
    </header>
  );
}
