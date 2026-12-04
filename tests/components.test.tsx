import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { demoExampleSchema, type FullAnalysis } from "@/lib/analysisSchemas";
import { Analyzer } from "@/components/Analyzer";
import { HypeGapMeter, describeMeter } from "@/components/HypeGapMeter";
import { LabelPill } from "@/components/LabelPill";
import { ProgressView } from "@/components/ProgressView";
import { ResultsView } from "@/components/ResultsView";
import { ExampleBanner } from "@/components/Sections";
import { isWeakMatch } from "@/lib/ui/claims";
import { applyStageEvent, initialStages } from "@/lib/ui/stages";

const example = demoExampleSchema.parse(JSON.parse(readFileSync("fixtures/demo/coffee.json", "utf8")));
const result: FullAnalysis = example.result;

describe("HypeGapMeter", () => {
  it("describes both markers and the gap for assistive technology", () => {
    expect(describeMeter({ strength: 3, name: "Article" }, { strength: 1, name: "Paper" })).toBe(
      "Article says Causes; Paper supports Linked; gap of 2 steps",
    );
    expect(describeMeter({ strength: 1, name: "Article" }, { strength: 1, name: "Paper" })).toContain("no gap");
  });

  it("renders two markers and a shaded span when the strengths differ", () => {
    const html = renderToStaticMarkup(
      <HypeGapMeter tone="exaggerates" top={{ strength: 3, name: "Article" }} bottom={{ strength: 1, name: "Paper" }} />,
    );
    expect(html).toContain('aria-label="Article says Causes; Paper supports Linked; gap of 2 steps"');
    expect(html).toContain("marker-top");
    expect(html).toContain("marker-bottom");
    expect(html).toContain("gap-span-exag");
    expect(html).toContain("width:50%");
    for (const step of ["No link", "Linked", "May cause", "Causes"]) expect(html).toContain(step);
  });

  it("omits the span when the strengths are equal and renders one marker in single mode", () => {
    const equal = renderToStaticMarkup(
      <HypeGapMeter tone="matches" top={{ strength: 1, name: "Article" }} bottom={{ strength: 1, name: "Paper" }} />,
    );
    expect(equal).not.toContain("gap-span");
    const single = renderToStaticMarkup(<HypeGapMeter tone="neutral" top={{ strength: 1, name: "Rewrite" }} />);
    expect(single).toContain("marker-top");
    expect(single).not.toContain("marker-bottom");
  });
});

describe("LabelPill", () => {
  it("always shows the label word", () => {
    for (const [label, word] of [
      ["exaggerates", "Overstates"],
      ["matches", "Matches"],
      ["downplays", "Understates"],
      ["unpaired", "Not matched"],
      ["advice", "Advice"],
    ] as const) {
      expect(renderToStaticMarkup(<LabelPill label={label} />)).toContain(word);
    }
  });
});

describe("ResultsView on the coffee fixture", () => {
  const html = renderToStaticMarkup(<ResultsView result={result} />);

  it("renders the header, summary, headline, study, claims, advice, unpaired and footer", () => {
    expect(html).toContain("Consumption of coffee and tea with all-cause and cause-specific mortality");
    expect(html).toContain("https://doi.org/10.1186/s12916-022-02636-2");
    expect(html).toContain("Source: Europe PMC");
    expect(html).toContain('data-testid="summary-line"');
    expect(html).toContain("The headline, calibrated");
    expect(html).toContain("About the study");
    expect(html).toContain("Claim by claim");
    expect(html).toContain('data-testid="advice-section"');
    expect(html).toContain("The study doesn&#x27;t make this recommendation.");
    expect(html).toContain('data-testid="unpaired-section"');
    expect(html).toContain("How it works");
    expect(html).toContain("About the project");
    expect(html).toContain("Built for SLAY HACKS 2026");
    expect(html).toContain("does not tell you whether a claim is true or false");
  });

  it("shows one card per compared claim with both columns, a pill, a meter and highlighted words", () => {
    const cards = html.split('data-testid="claim-card"').length - 1;
    expect(cards).toBe(result.claims.filter((claim) => ["exaggerates", "matches", "downplays"].includes(claim.label)).length);
    expect(html).toContain("The article said");
    expect(html).toContain("The paper found");
    expect(html).toContain('class="hl-article"');
    expect(html).toContain('class="hl-paper"');
    expect(html).toContain(">01</span>");
    expect(html).toContain("Overstates");
  });

  it("shows flags with evidence disclosures and plain titles", () => {
    expect(html).toContain("Causal wording, caution dropped");
    expect(html).toContain('data-flag="causal_from_observational dropped_hedge"');
    expect(html).toContain("Show the evidence");
  });

  it("shows no struck-through meter for a title that is not a claim", () => {
    expect(html).toContain("line-through");
    expect(html.split("Headline</span>").length - 1).toBe(0);
  });

  it("shows a partial notice naming the stage that failed", () => {
    const partial = renderToStaticMarkup(
      <ResultsView result={{ ...result, stageErrors: [{ stage: "rateStrength", code: "x", message: "m" }] }} />,
    );
    expect(partial).toContain('data-testid="partial-notice"');
    expect(partial).toContain("Rating how strongly each side states them did not finish");
    expect(html).not.toContain('data-testid="partial-notice"');
  });

  it("notes when only the abstract was read", () => {
    const abstractOnly = renderToStaticMarkup(<ResultsView result={{ ...result, textSource: "abstract" }} />);
    expect(abstractOnly).toContain("Only the abstract was available");
  });
});

describe("ExampleBanner", () => {
  it("carries the exact synthetic-article wording", () => {
    expect(renderToStaticMarkup(<ExampleBanner />)).toContain(
      "Sample article written for testing. The study is real (BMC Medicine, open access); the news article is not.",
    );
    expect(example.synthetic).toBe(true);
  });
});

describe("ProgressView", () => {
  it("lists every stage with its status word and time", () => {
    let stages = initialStages();
    stages = applyStageEvent(stages, { stage: "ingestArticle", status: "done", ms: 1500 });
    stages = applyStageEvent(stages, { stage: "resolvePaper", status: "start" });
    stages = applyStageEvent(stages, { stage: "profileStudy", status: "error", ms: 200 });
    const html = renderToStaticMarkup(<ProgressView stages={stages} summary="https://example.com/story" />);
    expect(html).toContain("https://example.com/story");
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Done · 1.5 s");
    expect(html).toContain("Working");
    expect(html).toContain("Could not finish · 0.2 s");
    expect(html).toContain("Waiting");
    expect(html.split("data-stage=").length - 1).toBe(8);
  });
});

describe("all-science wording and metadata", () => {
  const withMeta: FullAnalysis = {
    ...result,
    source: "openalex",
    textSource: "abstract",
    paper: { ...result.paper, field: "Environmental Science", year: 2018 },
    study: { ...result.study, design: "simulation_or_model", population: "organisms_or_systems" },
    flags: [
      {
        type: "model_result_as_real_world",
        claimId: result.claims[0].id,
        explanation: "The article states this as something that has happened.",
        evidence: [result.claims[0].articleSentence],
      },
    ],
  };
  const html = renderToStaticMarkup(<ResultsView result={withMeta} />);

  it("shows the OpenAlex badge, the field and year, and the abstract-only note", () => {
    expect(html).toContain("Source: OpenAlex");
    expect(html).toContain("Field: Environmental Science, 2018");
    expect(html).toContain("Only the abstract was available");
  });

  it("labels the new design and population in plain words", () => {
    expect(html).toContain("Simulation or model");
    expect(html).toContain("Non-human systems or organisms");
  });

  it("shows the new flag with its plain title", () => {
    expect(html).toContain("Model result as fact");
  });

  it("states the benchmark scope in the footer", () => {
    expect(html).toContain("Accuracy was measured on a health-science benchmark.");
    expect(html).toContain("Other fields use the same method but were not separately benchmarked.");
  });

  it("omits the field badge when there is no field", () => {
    expect(renderToStaticMarkup(<ResultsView result={result} />)).not.toContain("Field:");
  });
});

describe("archive-record redesign", () => {
  const html = renderToStaticMarkup(<ResultsView result={result} />);

  it("shows the masthead with the most exaggerated claim as a quote", () => {
    expect(html).toContain('data-testid="masthead-quote"');
    expect(html).toContain("Drinking coffee and tea every day protects you from an early death");
    expect(html).toContain("Article · Claim 01 · Overstates");
    expect(html).toContain('aria-label="Evidence, not verdicts"');
  });

  it("falls back to the original headline when nothing overstates", () => {
    const calm: FullAnalysis = {
      ...result,
      claims: result.claims.map((claim) =>
        claim.label === "exaggerates" ? { ...claim, label: "matches", articleStrength: 1, paperStrength: 1 } : claim,
      ),
    };
    const calmHtml = renderToStaticMarkup(<ResultsView result={calm} />);
    expect(calmHtml).toContain("Article · Original headline");
    expect(calmHtml).toContain("Coffee and tea together slash your risk of dying early, huge study proves");
  });

  it("shows the tagline in the masthead when there is neither a claim nor a title", () => {
    const bare: FullAnalysis = { ...result, claims: [], article: { ...result.article, title: null, url: null } };
    expect(renderToStaticMarkup(<ResultsView result={bare} />)).not.toContain('data-testid="masthead-quote"');
  });

  it("shows stamped counter boxes with big numbers and mono labels", () => {
    expect(html).toContain('data-testid="counter-row"');
    expect(html).toContain('data-counter="exaggerates"');
    expect(html).toContain("Advice not in study");
    expect(html).toContain("Not found");
  });

  it("renders the claim deck with every card in the DOM and controls for navigation", () => {
    expect(html).toContain('data-testid="claim-deck"');
    expect(html).toContain('aria-roledescription="carousel"');
    expect(html).toContain('aria-label="Previous claim"');
    expect(html).toContain('aria-label="Next claim"');
    expect(html).toContain('aria-label="Pick a claim"');
    expect(html).toContain("All claims");
    const slots = html.split('class="claim-slot"').length - 1;
    expect(slots).toBe(4);
    expect(html.split("hidden=").length - 1).toBeGreaterThanOrEqual(3);
  });

  it("renders the label word in the display font and a stamp for overstates", () => {
    expect(html).toContain("stamp-badge");
    expect(html).toContain('data-testid="label-word"');
  });

  it("offers the article and paper toggle for narrow screens", () => {
    expect(html).toContain('aria-label="Choose which side to read"');
    expect(html).toContain('aria-pressed="true"');
  });

  it("puts both markers on the headline dial only when the original headline was rated", () => {
    const titleClaim = result.claims[0];
    const rated: FullAnalysis = {
      ...result,
      article: { ...result.article, title: titleClaim.articleSentence.text },
      claims: result.claims.map((claim, index) => (index === 0 ? { ...claim, articleStrength: 3 } : claim)),
    };
    const both = renderToStaticMarkup(<ResultsView result={rated} />);
    const dial = both.split('data-testid="headline-dial"')[1].split("</section>")[0];
    expect(dial).toContain("Original");
    expect(dial).toContain("Rewrite");
    const single = html.split('data-testid="headline-dial"')[1].split("</section>")[0];
    expect(single).not.toContain("Original");
    expect(single).toContain("Rewrite");
    expect(single).toContain("No link");
    expect(single).toContain("Causes");
  });

  it("shows the study record metadata line", () => {
    expect(html).toContain('data-testid="study-metadata"');
    expect(html).toContain("Observational study · Humans · N 498,158");
  });

  it("uses the three-column footer with the privacy note and the evidence-not-verdict statement", () => {
    expect(html).toContain("Free-tier inputs may be used by Google");
    expect(html).toContain(">01<");
    expect(html).toContain(">04<");
  });
});

describe("noun cause is not highlighted in the coffee example", () => {
  const html = renderToStaticMarkup(<ResultsView result={result} />);

  it("keeps likely marked but leaves causes in other causes plain", () => {
    expect(html).toContain('<mark class="hl-article">likely</mark>');
    expect(html).toContain("and other causes.");
    expect(html).not.toContain('>causes</mark>');
    expect(html).not.toContain('>cause</mark>');
  });

  it("still marks protects and cut as causal wording in the article column", () => {
    expect(html).toContain('<mark class="hl-article">protects</mark>');
    expect(html).toContain('<mark class="hl-article">cut</mark>');
  });
});

describe("home preview label and example tabs", () => {
  const compared = result.claims.filter((claim) => claim.label === "exaggerates")[0];
  const examples = [
    { slug: "hothouse-earth", label: "Hothouse Earth could soon be unavoidable", synthetic: false, order: 2 },
    { slug: "coffee", label: "Coffee and tea and living longer", synthetic: true, order: 3 },
  ];

  it("labels a synthetic preview as synthetic and never calls it real", () => {
    const html = renderToStaticMarkup(
      <Analyzer preview={{ claim: compared, flags: [], total: 4, synthetic: true }} examples={examples} />,
    );
    expect(html).toContain("Example result card · synthetic");
    expect(html).not.toContain("real result card");
  });

  it("does not say synthetic for a real preview and marks only the synthetic tab", () => {
    const html = renderToStaticMarkup(
      <Analyzer preview={{ claim: compared, flags: [], total: 4, synthetic: false }} examples={examples} />,
    );
    expect(html).toContain("Example result card");
    expect(html).not.toContain("Example result card · synthetic");
    expect(html).toContain("01 · Hothouse Earth could soon be unavoidable");
    expect(html).not.toContain("Hothouse Earth could soon be unavoidable · synthetic");
    expect(html).toContain("02 · Coffee and tea and living longer");
    expect(html).toContain("Coffee and tea and living longer · synthetic");
    expect(html.indexOf("Hothouse Earth could soon")).toBeLessThan(html.indexOf("Coffee and tea and living longer"));
  });

  it("links every example tab to its page", () => {
    const html = renderToStaticMarkup(<Analyzer preview={null} examples={examples} />);
    expect(html).toContain('href="/examples/hothouse-earth"');
    expect(html).toContain('href="/examples/coffee"');
  });
});

describe("masthead quote guard in the page", () => {
  it("falls back to the original headline when the only overstated claim has a 0-rated paper sentence", () => {
    const zero: FullAnalysis = {
      ...result,
      claims: result.claims.map((claim) =>
        claim.label === "exaggerates" ? { ...claim, paperStrength: 0 } : claim,
      ),
    };
    const html = renderToStaticMarkup(<ResultsView result={zero} />);
    expect(html).toContain("Article · Original headline");
    expect(html).not.toContain("Article · Claim 01 · Overstates");
  });

  it("quotes the next qualifying overstated claim when the first has a 0-rated paper sentence", () => {
    const overstated = result.claims.filter((claim) => claim.label === "exaggerates");
    const mixed: FullAnalysis = {
      ...result,
      claims: result.claims.map((claim) =>
        claim.id === overstated[0].id ? { ...claim, paperStrength: 0, articleStrength: 3 } : claim,
      ),
    };
    const html = renderToStaticMarkup(<ResultsView result={mixed} />);
    const quote = html.split('data-testid="masthead-quote"')[1].split("</figure>")[0];
    expect(quote).toContain(overstated[1].articleSentence.text.slice(0, 30));
    expect(quote).not.toContain(overstated[0].articleSentence.text);
  });
});

describe("real examples: weak-match note and cause marking", () => {
  const load = (slug: string): FullAnalysis =>
    demoExampleSchema.parse(JSON.parse(readFileSync(`fixtures/demo/${slug}.json`, "utf8"))).result;

  it("shows the weak-match note once per claim rated 0 on the paper side, and none elsewhere", () => {
    for (const slug of ["social-media-depression", "hothouse-earth"]) {
      const data = load(slug);
      const weak = data.claims.filter(
        (claim) => isWeakMatch(claim) && ["exaggerates", "matches", "downplays"].includes(claim.label),
      ).length;
      const html = renderToStaticMarkup(<ResultsView result={data} />);
      expect(html.split('data-testid="weak-match-note"').length - 1).toBe(weak);
    }
    expect(renderToStaticMarkup(<ResultsView result={result} />)).not.toContain("weak-match-note");
  });

  it("marks the verb cause in the hothouse example and nothing else about cause", () => {
    const html = renderToStaticMarkup(<ResultsView result={load("hothouse-earth")} />);
    expect(html).toContain('>cause</mark>');
  });

  it("does not mark noun uses of cause in either real example", () => {
    for (const slug of ["social-media-depression", "hothouse-earth"]) {
      const html = renderToStaticMarkup(<ResultsView result={load(slug)} />);
      expect(html).not.toContain('>causes</mark>');
    }
  });
});

describe("partial read notice", () => {
  it("warns with the number of characters read and never hides the results", () => {
    const warned: FullAnalysis = { ...result, article: { ...result.article, charsRead: 1234, partialSignals: ["paywall_text"] } };
    const html = renderToStaticMarkup(<ResultsView result={warned} />);
    expect(html).toContain('data-testid="partial-read-notice"');
    expect(html).toContain("We may have read only part of this article (1,234 characters read).");
    expect(html).toContain('data-testid="claim-deck"');
  });

  it("shows nothing without signals or for pasted text", () => {
    expect(renderToStaticMarkup(<ResultsView result={result} />)).not.toContain("partial-read-notice");
    const pasted: FullAnalysis = { ...result, article: { ...result.article, charsRead: null, partialSignals: ["very_short"] } };
    expect(renderToStaticMarkup(<ResultsView result={pasted} />)).not.toContain("partial-read-notice");
  });
});

describe("wrong study picker", () => {
  const withCandidates: FullAnalysis = {
    ...result,
    candidates: [
      { kind: "doi", value: "10.1073/pnas.1810141115", source: "link", title: "Trajectories of the Earth System in the Anthropocene" },
      { kind: "doi", value: "10.1073/pnas.1807377115", source: "link", title: "Increased rainfall weakens the forest soil methane sink" },
    ],
    chosenCandidate: { kind: "doi", value: "10.1073/pnas.1810141115", source: "link", title: null },
  };

  it("shows other candidates by title and a field for a different study", () => {
    const html = renderToStaticMarkup(<ResultsView result={withCandidates} onUseStudy={() => undefined} />);
    expect(html).toContain('data-testid="study-picker"');
    expect(html).toContain("Increased rainfall weakens the forest soil methane sink (DOI: 10.1073/pnas.1807377115)");
    expect(html).not.toContain("Trajectories of the Earth System in the Anthropocene (DOI");
    expect(html).toContain("Use a different study: a DOI or a link");
  });

  it("is absent on example pages that have no re-run", () => {
    expect(renderToStaticMarkup(<ResultsView result={withCandidates} />)).not.toContain("study-picker");
  });
});

describe("error and not-found pages", () => {
  it("renders the styled 404 with links back", async () => {
    const { default: NotFound } = await import("@/app/not-found");
    const html = renderToStaticMarkup(<NotFound />);
    expect(html).toContain("That page is not in the archive.");
    expect(html).toContain('href="/"');
    expect(html).toContain('id="main"');
  });

  it("renders the styled error page without showing the error message", async () => {
    const { default: ErrorPage } = await import("@/app/error");
    const html = renderToStaticMarkup(<ErrorPage error={new Error("SECRET INTERNAL DETAIL")} reset={() => undefined} />);
    expect(html).toContain("This page could not be drawn.");
    expect(html).toContain("Try again");
    expect(html).not.toContain("SECRET INTERNAL DETAIL");
  });
});
