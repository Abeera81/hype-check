import type { FullAnalysis } from "@/lib/analysisSchemas";
import { normalize } from "@/lib/text";
import { HypeGapMeter } from "./HypeGapMeter";

export function HeadlineCard({ result }: { result: FullAnalysis }) {
  const calibrated = result.calibratedHeadline;
  if (!calibrated) return null;
  const original = result.article.title;
  const originalClaim = original
    ? result.claims.find((claim) => normalize(claim.articleSentence.text) === normalize(original))
    : undefined;
  const originalStrength = originalClaim?.articleStrength ?? null;
  return (
    <section aria-labelledby="headline-heading" className="rounded-lg border border-rule bg-raised p-4 md:p-5">
      <h2 id="headline-heading" className="text-xl font-semibold">
        The headline, calibrated
      </h2>
      {original ? (
        <div className="mt-3">
          <p className="text-sm font-semibold uppercase tracking-wide text-muted">Original headline</p>
          <p className="font-serif text-lg text-muted line-through decoration-1">{original}</p>
          {originalStrength !== null ? (
            <HypeGapMeter tone="neutral" top={{ strength: originalStrength, name: "Headline" }} />
          ) : null}
        </div>
      ) : null}
      <div className="mt-4">
        <p className="text-sm font-semibold uppercase tracking-wide text-muted">What the study supports</p>
        <p className="font-serif text-2xl leading-snug" data-testid="calibrated-headline">
          {calibrated.text}
        </p>
        {calibrated.fallbackUsed ? (
          <p className="mt-1 text-sm text-muted">
            Built from a fixed template because the AI rewrite did not stay within what the paper supports.
          </p>
        ) : null}
        <div className="mt-3">
          <HypeGapMeter tone="neutral" top={{ strength: calibrated.strength, name: "Rewrite" }} />
        </div>
      </div>
    </section>
  );
}
