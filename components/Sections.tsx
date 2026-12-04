import type { AnalysisClaim, FullAnalysis } from "@/lib/analysisSchemas";
import { benchmarkLine, BENCHMARK_SUMMARY, SCOPE_NOTE } from "@/lib/benchmarkSummary";
import { partialReadMessage } from "@/lib/pipeline/partialRead";
import { STAGE_NAMES } from "@/lib/ui/stages";
import { claimsForFlag } from "@/lib/ui/claims";
import { FlagList } from "./FlagList";
import { Highlighted } from "./Highlighted";
import { LabelPill } from "./LabelPill";

export function AdviceSection({ claims, result }: { claims: AnalysisClaim[]; result: FullAnalysis }) {
  if (claims.length === 0) return null;
  return (
    <section aria-labelledby="advice-heading" data-testid="advice-section" className="space-y-3">
      <p className="label-mono text-ink">Record · Advice</p>
      <h2 id="advice-heading" className="text-3xl md:text-4xl">
        Advice in the article
      </h2>
      <p className="max-w-3xl">
        Advice is not a finding, so it gets no verdict. We only check whether the study makes the same recommendation.
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        {claims.map((claim) => (
          <article key={claim.id} className="record p-4">
            <LabelPill label="advice" />
            <blockquote className="mt-3 text-lg leading-snug">
              <Highlighted text={claim.articleSentence.text} words={claim.highlight.article} tone="article" />
            </blockquote>
            {claim.context ? (
              <div className="mt-3 border-l-4 border-ink pl-3">
                <p className="label-mono text-muted">The paper&apos;s own recommendation, for context</p>
                <q>{claim.context.text}</q>
              </div>
            ) : (
              <p className="mt-3 font-semibold">The study doesn&apos;t make this recommendation.</p>
            )}
            <FlagList flags={claimsForFlag(result, claim.id)} />
          </article>
        ))}
      </div>
    </section>
  );
}

export function UnpairedSection({ claims, result }: { claims: AnalysisClaim[]; result: FullAnalysis }) {
  if (claims.length === 0) return null;
  return (
    <section aria-labelledby="unpaired-heading" data-testid="unpaired-section" className="space-y-3">
      <p className="label-mono text-ink">Record · Not found</p>
      <h2 id="unpaired-heading" className="text-3xl md:text-4xl">
        We couldn&apos;t find where the paper reports this
      </h2>
      <p className="max-w-3xl">
        These claims have no matching result sentence in the text we could read. That does not mean they are wrong: the
        paper may report them in a table, in a part we could not read, or not at all.
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        {claims.map((claim) => (
          <article key={claim.id} className="record p-4">
            <LabelPill label="unpaired" />
            <blockquote className="mt-3 text-lg leading-snug">
              <Highlighted text={claim.articleSentence.text} words={claim.highlight.article} tone="article" />
            </blockquote>
            <FlagList flags={claimsForFlag(result, claim.id)} />
          </article>
        ))}
      </div>
    </section>
  );
}

export function StudyFlags({ result }: { result: FullAnalysis }) {
  const flags = claimsForFlag(result, null);
  if (flags.length === 0) return null;
  return (
    <section aria-label="Flags about the whole study" className="record px-4 pb-4 md:px-6">
      <FlagList flags={flags} />
    </section>
  );
}

export function PartialNotice({ result }: { result: FullAnalysis }) {
  if (result.stageErrors.length === 0) return null;
  return (
    <div role="status" data-testid="partial-notice" className="border-2 border-red-ink bg-card p-3 text-red-ink">
      <p className="label-mono font-medium">Some parts could not be completed</p>
      <ul className="mt-1 list-disc pl-5">
        {result.stageErrors.map((error) => (
          <li key={error.stage}>{STAGE_NAMES[error.stage]} did not finish, so the results below may be incomplete.</li>
        ))}
      </ul>
    </div>
  );
}

export function ArticleReadNotice({ result }: { result: FullAnalysis }) {
  const { partialSignals, charsRead } = result.article;
  if (partialSignals.length === 0 || charsRead === null) return null;
  return (
    <div role="status" data-testid="partial-read-notice" className="border-2 border-gold bg-card p-3 text-ink">
      <p className="label-mono font-medium">{partialReadMessage(charsRead)}</p>
      <p className="mt-1">
        The page may have a paywall or a cookie wall. If claims are missing below, copy the full article text and paste it
        instead.
      </p>
    </div>
  );
}

export function Footer() {
  return (
    <footer className="mt-4 border-t border-ink bg-card">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-8 md:grid-cols-3 md:px-6">
        <section aria-labelledby="about-heading" className="space-y-2">
          <h2 id="about-heading" className="label-mono font-medium text-muted">
            About the project
          </h2>
          <p>
            Hype Check compares a science news article with the study it cites and shows, claim by claim, where the
            wording outruns the evidence. Every quote is checked word for word against its source.
          </p>
        </section>
        <section aria-labelledby="how-heading" className="space-y-2">
          <h2 id="how-heading" className="label-mono font-medium text-muted">
            How it works
          </h2>
          <ol className="space-y-2">
            {[
              "We read the article and find the study it cites.",
              "We pick out the article's claims and match each to the sentence where the paper reports that result.",
              "An AI rates how strongly each sentence claims a link, from no link to direct cause. It rates each side separately.",
              "Plain code, not the AI, compares the two ratings and decides overstates, matches or understates.",
            ].map((step, index) => (
              <li key={step} className="flex gap-3">
                <span className="label-mono pt-1 font-medium text-red-ink">{String(index + 1).padStart(2, "0")}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </section>
        <section aria-labelledby="note-heading" className="space-y-2">
          <h2 id="note-heading" className="label-mono font-medium text-muted">
            Note
          </h2>
          <p>
            {benchmarkLine()} {SCOPE_NOTE}{" "}
            <a href={BENCHMARK_SUMMARY.resultsUrl} className="underline underline-offset-4" rel="noopener noreferrer">
              See the full results
            </a>
            .
          </p>
          <p>
            Uses Google&apos;s free Gemini API. Free-tier inputs may be used by Google to improve its products, so only
            paste public content.
          </p>
          <p className="font-semibold">
            Hype Check shows where the wording outruns the evidence. It does not tell you whether a claim is true or
            false.
          </p>
        </section>
      </div>
      <div className="label-mono flex flex-wrap items-center justify-between gap-2 border-t border-ink px-4 py-3 md:px-6">
        <span className="font-medium">Hype Check</span>
        <span>Built for SLAY HACKS 2026</span>
      </div>
    </footer>
  );
}

export function ExampleBanner() {
  return (
    <div role="note" data-testid="synthetic-banner" className="border-b border-ink bg-gold">
      <p className="label-mono mx-auto max-w-6xl px-4 py-2 font-medium text-ink md:px-6">
        Sample article written for testing. The study is real (BMC Medicine, open access); the news article is not.
      </p>
    </div>
  );
}

export function ExampleNote({ children }: { children: React.ReactNode }) {
  return (
    <div role="note" data-testid="example-note" className="border-b border-ink bg-card-alt">
      <p className="label-mono mx-auto max-w-6xl px-4 py-2 font-medium text-ink md:px-6">{children}</p>
    </div>
  );
}
