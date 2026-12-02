import type { AnalysisClaim } from "@/lib/analysisSchemas";
import type { Flag } from "@/lib/schemas";
import { gapSize } from "@/lib/ui/claims";
import { FlagList } from "./FlagList";
import { Highlighted } from "./Highlighted";
import { HypeGapMeter, type MeterTone } from "./HypeGapMeter";
import { LabelPill } from "./LabelPill";

export function ClaimCard({ claim, flags }: { claim: AnalysisClaim; flags: Flag[] }) {
  const tone: MeterTone =
    claim.label === "exaggerates" || claim.label === "matches" || claim.label === "downplays"
      ? claim.label
      : "neutral";
  const hasMeter = claim.articleStrength !== null && claim.paperStrength !== null;
  return (
    <article data-testid="claim-card" data-label={claim.label} className="rounded-lg border border-rule bg-raised p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <LabelPill label={claim.label} />
        {hasMeter && gapSize(claim) !== 0 ? (
          <span className="text-sm text-muted">
            Gap: {Math.abs(gapSize(claim))} {Math.abs(gapSize(claim)) === 1 ? "step" : "steps"}
          </span>
        ) : null}
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2 md:gap-6">
        <section aria-label="The article said">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">The article said</h3>
          <blockquote className="mt-1 font-serif text-lg leading-snug">
            <Highlighted text={claim.articleSentence.text} words={claim.highlight.article} />
          </blockquote>
        </section>
        <section aria-label="The paper found" className="md:border-l md:border-rule md:pl-6">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">The paper found</h3>
          {claim.paperSentence ? (
            <blockquote className="mt-1 font-serif text-lg leading-snug">
              <Highlighted text={claim.paperSentence.text} words={claim.highlight.paper} />
              {claim.paperSentence.section ? (
                <span className="mt-1 block font-sans text-xs uppercase tracking-wide text-muted">
                  {claim.paperSentence.section}
                </span>
              ) : null}
            </blockquote>
          ) : (
            <p className="mt-1 text-muted">No matching sentence found.</p>
          )}
        </section>
      </div>
      {hasMeter ? (
        <div className="mt-4">
          <HypeGapMeter
            tone={tone}
            top={{ strength: claim.articleStrength!, name: "Article" }}
            bottom={{ strength: claim.paperStrength!, name: "Paper" }}
          />
        </div>
      ) : null}
      <FlagList flags={flags} />
    </article>
  );
}
