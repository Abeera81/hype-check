import type { AnalysisClaim, FullAnalysis } from "@/lib/analysisSchemas";
import { benchmarkLine, BENCHMARK_SUMMARY, SCOPE_NOTE } from "@/lib/benchmarkSummary";
import { STAGE_NAMES } from "@/lib/ui/stages";
import { claimsForFlag } from "@/lib/ui/claims";
import { FlagList } from "./FlagList";
import { Highlighted } from "./Highlighted";
import { LabelPill } from "./LabelPill";

export function AdviceSection({ claims, result }: { claims: AnalysisClaim[]; result: FullAnalysis }) {
  if (claims.length === 0) return null;
  return (
    <section aria-labelledby="advice-heading" data-testid="advice-section" className="space-y-3">
      <h2 id="advice-heading" className="text-2xl font-semibold">
        Advice in the article
      </h2>
      <p className="text-muted">
        Advice is not a finding, so it gets no verdict. We only check whether the study makes the same recommendation.
      </p>
      {claims.map((claim) => (
        <article key={claim.id} className="rounded-lg border border-rule bg-raised p-4 md:p-5">
          <LabelPill label="advice" />
          <blockquote className="mt-3 font-serif text-lg leading-snug">
            <Highlighted text={claim.articleSentence.text} words={claim.highlight.article} />
          </blockquote>
          {claim.context ? (
            <div className="mt-3 border-l-4 border-rule pl-3">
              <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                The paper&apos;s own recommendation, for context
              </p>
              <q className="font-serif">{claim.context.text}</q>
            </div>
          ) : (
            <p className="mt-3 font-semibold">The study doesn&apos;t make this recommendation.</p>
          )}
          <FlagList flags={claimsForFlag(result, claim.id)} />
        </article>
      ))}
    </section>
  );
}

export function UnpairedSection({ claims, result }: { claims: AnalysisClaim[]; result: FullAnalysis }) {
  if (claims.length === 0) return null;
  return (
    <section aria-labelledby="unpaired-heading" data-testid="unpaired-section" className="space-y-3">
      <h2 id="unpaired-heading" className="text-2xl font-semibold">
        We couldn&apos;t find where the paper reports this
      </h2>
      <p className="text-muted">
        These claims have no matching result sentence in the text we could read. That does not mean they are wrong: the
        paper may report them in a table, in a part we could not read, or not at all.
      </p>
      {claims.map((claim) => (
        <article key={claim.id} className="rounded-lg border border-rule bg-raised p-4 md:p-5">
          <LabelPill label="unpaired" />
          <blockquote className="mt-3 font-serif text-lg leading-snug">
            <Highlighted text={claim.articleSentence.text} words={claim.highlight.article} />
          </blockquote>
          <FlagList flags={claimsForFlag(result, claim.id)} />
        </article>
      ))}
    </section>
  );
}

export function StudyFlags({ result }: { result: FullAnalysis }) {
  const flags = claimsForFlag(result, null);
  if (flags.length === 0) return null;
  return (
    <section aria-label="Flags about the whole study">
      <FlagList flags={flags} />
    </section>
  );
}

export function PartialNotice({ result }: { result: FullAnalysis }) {
  if (result.stageErrors.length === 0) return null;
  return (
    <div role="status" data-testid="partial-notice" className="rounded border border-exag-line bg-exag-bg p-3 text-exag-ink">
      <p className="font-semibold">Some parts could not be completed.</p>
      <ul className="list-disc pl-5">
        {result.stageErrors.map((error) => (
          <li key={error.stage}>{STAGE_NAMES[error.stage]} did not finish, so the results below may be incomplete.</li>
        ))}
      </ul>
    </div>
  );
}

export function HowItWorks() {
  return (
    <section aria-labelledby="how-heading" className="space-y-3 border-t border-rule pt-6">
      <h2 id="how-heading" className="text-2xl font-semibold">
        How this works
      </h2>
      <ol className="list-decimal space-y-1 pl-5">
        <li>We read the article and find the study it cites.</li>
        <li>We pick out the article&apos;s claims and match each to the sentence where the paper reports that result.</li>
        <li>An AI rates how strongly each sentence claims a link, from no link to direct cause. It rates each side separately.</li>
        <li>
          Plain code, not the AI, compares the two ratings and decides overstates, matches or understates. Every quote is
          checked word for word against its source.
        </li>
      </ol>
      <p>
        {benchmarkLine()} {SCOPE_NOTE}{" "}
        <a href={BENCHMARK_SUMMARY.resultsUrl} className="underline underline-offset-4" rel="noopener noreferrer">
          See the full results
        </a>
        .
      </p>
      <p className="font-semibold">
        Hype Check shows where the wording outruns the evidence. It does not tell you whether a claim is true or false.
      </p>
    </section>
  );
}

export function ExampleBanner() {
  return (
    <div role="note" data-testid="synthetic-banner" className="border-b border-neutral-line bg-neutral-bg">
      <p className="mx-auto max-w-5xl px-4 py-3 font-semibold text-neutral-ink md:px-6">
        Sample article written for testing. The study is real (BMC Medicine, open access); the news article is not.
      </p>
    </div>
  );
}
