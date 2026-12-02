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
    <header className="record space-y-3 p-4 md:p-6">
      <p className="label-mono text-muted">Record · Article</p>
      <h1 className="text-4xl leading-none md:text-6xl">
        {result.article.url ? (
          <a href={result.article.url} className="underline decoration-2 underline-offset-4" rel="noopener noreferrer">
            {result.article.title ?? result.article.url}
          </a>
        ) : (
          (result.article.title ?? "Pasted article")
        )}
      </h1>
      <p className="label-mono text-muted">Compared with the study</p>
      <p className="text-xl font-semibold leading-snug">
        {href ? (
          <a href={href} className="underline decoration-1 underline-offset-4" rel="noopener noreferrer">
            {result.paper.title}
          </a>
        ) : (
          result.paper.title
        )}
      </p>
      <div className="label-mono flex flex-wrap items-center gap-3">
        <span className="border border-ink px-2 py-0.5 font-medium">Source: {sourceName}</span>
        {result.paper.field ? (
          <span className="border border-ink px-2 py-0.5 font-medium">
            Field: {result.paper.field}
            {result.paper.year ? `, ${result.paper.year}` : ""}
          </span>
        ) : null}
        {result.textSource === "full_text" ? (
          <span className="text-muted">Full text read</span>
        ) : (
          <span className="bg-gold px-2 py-0.5 font-medium text-ink">
            {result.textSource === "pasted" ? "Based on the abstract you pasted" : "Only the abstract was available"}
          </span>
        )}
        {onPickCandidate && result.candidates.length > 1 ? (
          <label className="flex items-center gap-2">
            <span className="font-medium">Wrong study?</span>
            <select
              className="border border-ink bg-card px-2 py-1 normal-case tracking-normal"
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
