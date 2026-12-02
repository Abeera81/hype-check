import type { FullAnalysis } from "@/lib/analysisSchemas";
import { groupClaims, claimsForFlag, summarizeClaims } from "@/lib/ui/claims";
import { ClaimCard } from "./ClaimCard";
import { HeadlineCard } from "./HeadlineCard";
import { ResultHeader } from "./ResultHeader";
import { AdviceSection, HowItWorks, PartialNotice, StudyFlags, UnpairedSection } from "./Sections";
import { StudyCard } from "./StudyCard";

export function ResultsView({
  result,
  onPickCandidate,
  actions,
}: {
  result: FullAnalysis;
  onPickCandidate?: (index: number) => void;
  actions?: React.ReactNode;
}) {
  const groups = groupClaims(result.claims);
  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-8 md:px-6">
      <ResultHeader result={result} onPickCandidate={onPickCandidate} />
      <PartialNotice result={result} />
      <p data-testid="summary-line" className="font-serif text-2xl leading-snug">
        {summarizeClaims(result.claims)}
      </p>
      {actions}
      <HeadlineCard result={result} />
      <StudyCard study={result.study} />
      <StudyFlags result={result} />
      <section aria-labelledby="claims-heading" className="space-y-4">
        <h2 id="claims-heading" className="text-2xl font-semibold">
          Claim by claim
        </h2>
        {groups.compared.length === 0 ? (
          <p className="text-muted">No claim could be compared directly with a sentence in the paper.</p>
        ) : null}
        {groups.compared.map((claim) => (
          <ClaimCard key={claim.id} claim={claim} flags={claimsForFlag(result, claim.id)} />
        ))}
      </section>
      <AdviceSection claims={groups.advice} result={result} />
      <UnpairedSection claims={groups.unpaired} result={result} />
      <HowItWorks />
    </div>
  );
}
