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
  const bothMarkers = originalStrength !== null;

  return (
    <section aria-labelledby="headline-heading" className="record p-4 md:p-6">
      <p className="label-mono text-muted">Record · Headline</p>
      <h2 id="headline-heading" className="mt-1 text-3xl md:text-4xl">
        The headline, calibrated
      </h2>
      <div className="mt-4 grid gap-6 md:grid-cols-2">
        <div>
          {original ? (
            <>
              <p className="label-mono text-muted">Original headline</p>
              <p className="mt-1 text-xl leading-snug text-muted line-through decoration-1">{original}</p>
            </>
          ) : null}
          <p className="label-mono mt-4 text-muted">What the study supports</p>
          <p className="mt-1 text-2xl font-semibold leading-snug" data-testid="calibrated-headline">
            {calibrated.text}
          </p>
          {calibrated.fallbackUsed ? (
            <p className="label-mono mt-2 text-muted">
              Template headline: the AI rewrite did not stay within what the paper supports
            </p>
          ) : null}
        </div>
        <div data-testid="headline-dial">
          <HypeGapMeter
            tone="neutral"
            top={bothMarkers ? { strength: originalStrength, name: "Original" } : undefined}
            bottom={{ strength: calibrated.strength, name: "Rewrite" }}
          />
        </div>
      </div>
    </section>
  );
}
