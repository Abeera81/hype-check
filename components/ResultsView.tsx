import type { FullAnalysis } from "@/lib/analysisSchemas";
import { groupClaims, claimsForFlag, summarizeClaims, topClaim } from "@/lib/ui/claims";
import { ClaimDeck } from "./ClaimDeck";
import { CounterRow } from "./CounterRow";
import { HeadlineCard } from "./HeadlineCard";
import { Masthead, type MastheadQuote } from "./Masthead";
import { ResultHeader } from "./ResultHeader";
import { AdviceSection, ArticleReadNotice, Footer, PartialNotice, StudyFlags, UnpairedSection } from "./Sections";
import { StudyCard } from "./StudyCard";

function mastheadQuote(result: FullAnalysis): MastheadQuote | null {
  const claim = topClaim(result.claims);
  if (claim) {
    const position = groupClaims(result.claims).compared.findIndex((entry) => entry.id === claim.id) + 1;
    return {
      text: claim.articleSentence.text,
      attribution: `Article · Claim ${String(position).padStart(2, "0")} · Overstates`,
    };
  }
  if (result.article.title) {
    return { text: result.article.title, attribution: "Article · Original headline" };
  }
  return null;
}

export function ResultsView({
  result,
  onUseStudy,
  actions,
}: {
  result: FullAnalysis;
  onUseStudy?: (paperId: string) => void;
  actions?: React.ReactNode;
}) {
  const groups = groupClaims(result.claims);
  const flagsByClaim = Object.fromEntries(
    groups.compared.map((claim) => [claim.id, claimsForFlag(result, claim.id)]),
  );
  return (
    <>
      <Masthead quote={mastheadQuote(result)} />
      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl space-y-8 px-4 py-8 focus:outline-none md:px-6">
        <ResultHeader result={result} onUseStudy={onUseStudy} />
        <PartialNotice result={result} />
        <ArticleReadNotice result={result} />
        <CounterRow claims={result.claims} />
        <p data-testid="summary-line" className="label-mono max-w-4xl normal-case tracking-[0.08em] text-ink">
          {summarizeClaims(result.claims)}
        </p>
        {actions}
        <HeadlineCard result={result} />
        <StudyCard study={result.study} field={result.paper.field} year={result.paper.year} />
        <StudyFlags result={result} />
        <section aria-labelledby="claims-heading" className="space-y-4">
          <p className="label-mono text-ink">Record · Claims</p>
          <h2 id="claims-heading" className="text-3xl md:text-4xl">
            Claim by claim
          </h2>
          {groups.compared.length === 0 ? (
            <p>No claim could be compared directly with a sentence in the paper.</p>
          ) : (
            <ClaimDeck claims={groups.compared} flagsByClaim={flagsByClaim} />
          )}
        </section>
        <AdviceSection claims={groups.advice} result={result} />
        <UnpairedSection claims={groups.unpaired} result={result} />
      </main>
      <Footer />
    </>
  );
}
