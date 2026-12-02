import type { ExtendedStudyProfile } from "@/lib/analysisSchemas";
import { containsInteger } from "@/lib/text";
import { QuoteDisclosure } from "./QuoteDisclosure";

const DESIGNS: Record<ExtendedStudyProfile["design"], string> = {
  rct: "Randomized controlled trial",
  observational: "Observational study",
  meta_analysis: "Meta-analysis",
  animal: "Animal study",
  in_vitro: "Laboratory (cell) study",
  modeling: "Simulation or model",
  experiment: "Experiment (lab or field)",
  survey: "Survey",
  simulation_or_model: "Simulation or model",
  qualitative: "Qualitative study",
  other: "Other design",
  not_stated: "Not stated",
};

const POPULATIONS: Record<ExtendedStudyProfile["population"], string> = {
  humans: "Humans",
  animals: "Animals",
  cells: "Cells",
  mixed: "Humans and animals",
  organisms_or_systems: "Non-human systems or organisms",
  not_stated: "Not stated",
};

export function StudyCard({ study }: { study: ExtendedStudyProfile }) {
  const limitationTexts = new Set(study.limitations);
  const sourceQuotes = study.evidence.filter((quote) => !limitationTexts.has(quote.text));
  const sizeQuotes =
    study.sampleSize === null
      ? []
      : study.evidence.filter((quote) => containsInteger(quote.text, study.sampleSize as number));
  const descriptive = sourceQuotes.slice(0, 2);

  return (
    <section aria-labelledby="study-heading" className="rounded-lg border border-rule bg-raised p-4 md:p-5">
      <h2 id="study-heading" className="text-xl font-semibold">
        About the study
      </h2>
      <dl className="mt-3 grid gap-x-8 gap-y-4 md:grid-cols-3">
        <div>
          <dt className="text-sm font-semibold uppercase tracking-wide text-muted">Design</dt>
          <dd>
            {DESIGNS[study.design]}
            {study.design !== "not_stated" ? <QuoteDisclosure summary="Source" quotes={descriptive} /> : null}
          </dd>
        </div>
        <div>
          <dt className="text-sm font-semibold uppercase tracking-wide text-muted">Population</dt>
          <dd>
            {POPULATIONS[study.population]}
            {study.population !== "not_stated" ? <QuoteDisclosure summary="Source" quotes={descriptive} /> : null}
          </dd>
        </div>
        <div>
          <dt className="text-sm font-semibold uppercase tracking-wide text-muted">Sample size</dt>
          <dd>
            {study.sampleSize === null ? "Not stated" : study.sampleSize.toLocaleString("en-US")}
            <QuoteDisclosure summary="Source" quotes={sizeQuotes.slice(0, 2)} />
          </dd>
        </div>
      </dl>
      <div className="mt-4">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">Limitations the authors state</h3>
        {study.limitations.length === 0 ? (
          <p className="text-muted">None found in the text we could read.</p>
        ) : (
          <details className="mt-1">
            <summary className="font-semibold underline decoration-dotted underline-offset-4">
              Show {study.limitations.length} {study.limitations.length === 1 ? "limitation" : "limitations"}
            </summary>
            <ul className="mt-2 list-disc space-y-2 pl-5">
              {study.limitations.map((text, index) => (
                <li key={index}>
                  <q className="font-serif">{text}</q>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}
