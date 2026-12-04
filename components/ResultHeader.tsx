"use client";

import { useId, useState } from "react";
import type { FullAnalysis } from "@/lib/analysisSchemas";
import { alternativeCandidates, candidateLabel, candidateRequestId, parseStudyInput } from "@/lib/ui/studyChoice";

function paperHref(paper: FullAnalysis["paper"]): string | null {
  if (paper.doi) return `https://doi.org/${paper.doi}`;
  if (paper.pmid) return `https://pubmed.ncbi.nlm.nih.gov/${paper.pmid}/`;
  return null;
}

const SOURCE_NAMES = { europepmc: "Europe PMC", ncbi: "PubMed", openalex: "OpenAlex" } as const;

export function ResultHeader({
  result,
  onUseStudy,
}: {
  result: FullAnalysis;
  onUseStudy?: (paperId: string) => void;
}) {
  const href = paperHref(result.paper);
  const sourceName = result.source ? SOURCE_NAMES[result.source] : "Pasted by you";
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
      </div>
      {onUseStudy ? <StudyPicker result={result} onUseStudy={onUseStudy} /> : null}
    </header>
  );
}

function StudyPicker({ result, onUseStudy }: { result: FullAnalysis; onUseStudy: (paperId: string) => void }) {
  const baseId = useId();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const alternatives = alternativeCandidates(result.candidates, result.chosenCandidate);

  const submit = () => {
    const parsed = parseStudyInput(value);
    if ("error" in parsed) {
      setError(parsed.error);
      return;
    }
    setError(null);
    onUseStudy(parsed.paperId);
  };

  return (
    <section aria-label="Wrong study?" data-testid="study-picker" className="no-print space-y-3 border-t border-ink pt-3">
      <p className="label-mono font-medium">Wrong study?</p>
      {alternatives.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={`${baseId}-pick`} className="text-sm text-muted">
            Other studies this article links to
          </label>
          <select
            id={`${baseId}-pick`}
            className="max-w-full border border-ink bg-card px-2 py-1 normal-case tracking-normal"
            value=""
            onChange={(event) => {
              const picked = alternatives[Number(event.target.value)];
              if (event.target.value !== "" && picked) onUseStudy(candidateRequestId(picked));
            }}
          >
            <option value="">Pick another</option>
            {alternatives.map((candidate, index) => (
              <option key={`${candidate.kind}-${candidate.value}`} value={index}>
                {candidateLabel(candidate)}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="min-w-[14rem] flex-1">
          <label htmlFor={`${baseId}-different`} className="block text-sm text-muted">
            Use a different study: a DOI or a link
          </label>
          <input
            id={`${baseId}-different`}
            type="text"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setError(null);
            }}
            aria-describedby={error ? `${baseId}-error` : undefined}
            aria-invalid={error ? true : undefined}
            className="mt-1 w-full border border-ink bg-card px-2 py-2 normal-case tracking-normal"
          />
        </div>
        <button type="submit" className="label-mono border border-ink bg-card px-3 py-2 font-medium">
          Use this study
        </button>
      </form>
      {error ? (
        <p id={`${baseId}-error`} role="alert" className="text-red-ink">
          {error}
        </p>
      ) : null}
    </section>
  );
}
