import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AnalysisClaim } from "@/lib/analysisSchemas";
import { BENCHMARK_SUMMARY, benchmarkLine } from "@/lib/benchmarkSummary";
import { countClaims, groupClaims, isNullFinding, isWeakMatch, summarizeClaims, topClaim, WEAK_MATCH_NOTE } from "@/lib/ui/claims";
import { mergeFlags } from "@/lib/ui/flags";
import { highlightSegments } from "@/lib/ui/highlight";
import { createNdjsonParser } from "@/lib/ui/ndjson";
import { classifyPaperField } from "@/lib/ui/paperField";
import { applyStageEvent, initialStages, STAGE_ORDER } from "@/lib/ui/stages";

function claim(id: string, label: AnalysisClaim["label"], article: number | null, paper: number | null, extra: Partial<AnalysisClaim> = {}): AnalysisClaim {
  return {
    id,
    articleSentence: { text: `Claim ${id}`, source: "article" },
    paperSentence: null,
    articleStrength: article as AnalysisClaim["articleStrength"],
    paperStrength: paper as AnalysisClaim["paperStrength"],
    label,
    isAdvice: label === "advice",
    context: null,
    highlight: { article: [], paper: [] },
    ...extra,
  };
}

describe("highlightSegments", () => {
  it("marks whole words case-insensitively and keeps the original text", () => {
    const segments = highlightSegments("Coffee Cuts the risk, and cutting costs.", ["cuts"]);
    expect(segments.map((segment) => segment.text).join("")).toBe("Coffee Cuts the risk, and cutting costs.");
    expect(segments.filter((segment) => segment.marked).map((segment) => segment.text)).toEqual(["Cuts"]);
  });

  it("prefers longer phrases and escapes regex characters", () => {
    const segments = highlightSegments("It may reduce (maybe) risk.", ["may", "may reduce", "(maybe)"]);
    expect(segments.filter((segment) => segment.marked).map((segment) => segment.text)).toEqual(["may reduce", "(maybe)"]);
  });

  it("does not mark a word that is part of a hyphenated compound", () => {
    const segments = highlightSegments("All-cause mortality and cause-specific deaths, but it will cause harm.", ["cause"]);
    expect(segments.filter((segment) => segment.marked)).toHaveLength(1);
  });

  it("returns the text unchanged when there is nothing to mark", () => {
    expect(highlightSegments("Plain text", [])).toEqual([{ text: "Plain text", marked: false }]);
    expect(highlightSegments("Plain text", ["absent"])).toEqual([{ text: "Plain text", marked: false }]);
  });
});

describe("claim grouping and summary", () => {
  const claims = [
    claim("c1", "matches", 1, 1),
    claim("c2", "exaggerates", 2, 1),
    claim("c3", "exaggerates", 3, 0),
    claim("c4", "advice", null, null),
    claim("c5", "advice", null, null, { context: { text: "We recommend x.", source: "paper" } }),
    claim("c6", "unpaired", 3, null),
    claim("c7", "downplays", 0, 2),
    claim("c8", "downplays", 1, 2),
  ];

  it("orders compared claims with the biggest overstatement first, then matches, then understatements, with paper-rated-0 claims last", () => {
    expect(groupClaims(claims).compared.map((entry) => entry.id)).toEqual(["c2", "c1", "c7", "c8", "c3"]);
  });

  it("separates advice and unpaired claims", () => {
    const groups = groupClaims(claims);
    expect(groups.advice.map((entry) => entry.id)).toEqual(["c4", "c5"]);
    expect(groups.unpaired.map((entry) => entry.id)).toEqual(["c6"]);
  });

  it("describes the counts in words", () => {
    expect(summarizeClaims(claims)).toBe(
      "8 claims checked: 2 overstate the study, 1 matches it, 2 understate it, 1 gives advice the study doesn't, 1 gives advice with some support in the paper, 1 couldn't be matched to the paper.",
    );
  });

  it("handles one claim and no claims", () => {
    expect(summarizeClaims([claim("c1", "exaggerates", 3, 1)])).toBe("1 claim checked: 1 overstates the study.");
    expect(summarizeClaims([])).toMatch(/No claims/);
  });
});

describe("ndjson parser", () => {
  it("handles lines split across chunks and ignores blanks and junk", () => {
    const parse = createNdjsonParser();
    const line = JSON.stringify({ type: "stage", stage: "ingestArticle", status: "start" });
    expect(parse(line.slice(0, 10))).toEqual([]);
    expect(parse(`${line.slice(10)}\n\nnot json\n${JSON.stringify({ type: "error", code: "x", message: "m" })}\n`)).toEqual([
      { type: "stage", stage: "ingestArticle", status: "start" },
      { type: "error", code: "x", message: "m" },
    ]);
  });

  it("drops events that do not match the schema", () => {
    const parse = createNdjsonParser();
    expect(parse(`${JSON.stringify({ type: "stage", stage: "nope", status: "start" })}\n`)).toEqual([]);
  });
});

describe("stage progress", () => {
  it("starts with the first stage running and applies events", () => {
    let state = initialStages();
    expect(state.ingestArticle.status).toBe("running");
    expect(state.calibrate.status).toBe("pending");
    state = applyStageEvent(state, { stage: "ingestArticle", status: "done", ms: 40 });
    state = applyStageEvent(state, { stage: "resolvePaper", status: "start" });
    state = applyStageEvent(state, { stage: "profileStudy", status: "error", ms: 5 });
    expect(state.ingestArticle).toEqual({ status: "done", ms: 40 });
    expect(state.resolvePaper.status).toBe("running");
    expect(state.profileStudy.status).toBe("error");
    expect(STAGE_ORDER).toHaveLength(8);
  });
});

describe("paper field", () => {
  it("treats identifiers and links as ids and longer text as an abstract", () => {
    expect(classifyPaperField("10.1186/s12916-022-02636-2")).toEqual({ paperId: "10.1186/s12916-022-02636-2" });
    expect(classifyPaperField(" PMC9673438 ")).toEqual({ paperId: "PMC9673438" });
    expect(classifyPaperField("PMID: 36397104")).toEqual({ paperId: "PMID: 36397104" });
    expect(classifyPaperField("https://pubmed.ncbi.nlm.nih.gov/36397104/")).toEqual({
      paperId: "https://pubmed.ncbi.nlm.nih.gov/36397104/",
    });
    expect(classifyPaperField("Background: Coffee was studied in many adults.")).toEqual({
      paperText: "Background: Coffee was studied in many adults.",
    });
    expect(classifyPaperField("   ")).toEqual({});
  });
});

describe("benchmark line", () => {
  it("quotes numbers that appear in eval/RESULTS.md", () => {
    const results = readFileSync("eval/RESULTS.md", "utf8");
    expect(results).toContain(BENCHMARK_SUMMARY.hypeCheckMacroF1);
    expect(results).toContain(BENCHMARK_SUMMARY.directPromptingMacroF1);
    expect(results).toContain(`(95% CI ${BENCHMARK_SUMMARY.differenceCi.replace(" to ", " to ")})`);
    expect(benchmarkLine()).toContain(BENCHMARK_SUMMARY.differenceCi);
  });
});

describe("counters and top claim", () => {
  const claims = [
    claim("c1", "exaggerates", 3, 1),
    claim("c2", "exaggerates", 2, 1),
    claim("c3", "matches", 1, 1),
    claim("c4", "advice", null, null),
    claim("c5", "unpaired", 3, null),
  ];

  it("counts only non-empty boxes with labels", () => {
    expect(countClaims(claims).map((box) => [box.key, box.count])).toEqual([
      ["exaggerates", 2],
      ["matches", 1],
      ["advice-missing", 1],
      ["unpaired", 1],
    ]);
  });

  it("picks the biggest overstatement, and none when nothing overstates", () => {
    expect(topClaim(claims)?.id).toBe("c1");
    expect(topClaim([claim("c3", "matches", 1, 1)])).toBeNull();
    expect(topClaim([])).toBeNull();
  });
});

describe("mergeFlags", () => {
  const quote = (text: string, source: "article" | "paper" = "article") => ({ text, source });
  const flag = (type: Parameters<typeof mergeFlags>[0][number]["type"], evidence = [quote("a")]) => ({
    type,
    claimId: "c1",
    explanation: type + " explained.",
    evidence,
  });

  it("merges causal wording and a dropped hedge into one line with deduplicated evidence", () => {
    const merged = mergeFlags([
      flag("causal_from_observational", [quote("a"), quote("p", "paper")]),
      flag("dropped_hedge", [quote("a"), quote("p", "paper")]),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0].title).toBe("Causal wording, caution dropped");
    expect(merged[0].types).toEqual(["causal_from_observational", "dropped_hedge"]);
    expect(merged[0].evidence).toHaveLength(2);
    expect(merged[0].explanation).toContain("causal_from_observational explained.");
    expect(merged[0].explanation).toContain("dropped_hedge explained.");
  });

  it("merges a model result stated as fact with a dropped hedge", () => {
    expect(mergeFlags([flag("model_result_as_real_world"), flag("dropped_hedge")])[0].title).toBe(
      "Model result as fact, caution dropped",
    );
  });

  it("keeps unrelated flags and lone flags separate", () => {
    expect(mergeFlags([flag("causal_from_observational"), flag("animal_to_human")]).map((entry) => entry.title)).toEqual([
      "Causal wording",
      "Animal result as human",
    ]);
    expect(mergeFlags([flag("dropped_hedge")]).map((entry) => entry.title)).toEqual(["Caution dropped"]);
    expect(mergeFlags([])).toEqual([]);
  });
});

describe("cause highlighting", () => {
  const marked = (text: string, words: string[]) =>
    highlightSegments(text, words)
      .filter((segment) => segment.marked)
      .map((segment) => segment.text);

  it("does not mark cause as a noun after other, all or any", () => {
    expect(marked("far less likely to die from heart disease, lung disease and other causes.", ["causes"])).toEqual([]);
    expect(marked("lower risk of dying from any cause than people who drank neither", ["cause"])).toEqual([]);
    expect(marked("It reduced deaths from all causes.", ["causes"])).toEqual([]);
  });

  it("does not mark all-cause or cause-specific compounds", () => {
    expect(marked("inversely associated with all-cause and cause-specific mortality", ["cause"])).toEqual([]);
    expect(marked("all-cause mortality", ["cause"])).toEqual([]);
  });

  it("does not mark the noun in causes of death or the cause of", () => {
    expect(marked("Heart disease is among the leading causes of death.", ["causes"])).toEqual([]);
    expect(marked("Causes of death were recorded.", ["Causes"])).toEqual([]);
    expect(marked("The cause of the illness is unknown.", ["cause"])).toEqual([]);
    expect(marked("Stroke is the second cause of death worldwide.", ["cause"])).toEqual([]);
    expect(marked("It is a leading cause of disability.", ["cause"])).toEqual([]);
    expect(marked("Mortality from heart disease, the top cause of mortality.", ["cause"])).toEqual([]);
    expect(marked("There are two causes.", ["causes"])).toEqual([]);
  });

  it("marks a singular cause of something that is not an outcome word", () => {
    expect(marked("Social media is a cause of depression.", ["cause"])).toEqual(["cause"]);
    expect(marked("Screens are the cause of poor sleep.", ["cause"])).toEqual(["cause"]);
    expect(marked("Researchers studied the main cause.", ["cause"])).toEqual(["cause"]);
    expect(marked("Social media use was the cause.", ["cause"])).toEqual(["cause"]);
  });

  it("still marks real causal wording", () => {
    expect(marked("Coffee causes early death.", ["causes"])).toEqual(["causes"]);
    expect(marked("X causes Y", ["causes"])).toEqual(["causes"]);
    expect(marked("Smoking Causes Cancer", ["Causes"])).toEqual(["Causes"]);
    expect(marked("Too little sleep may cause weight gain.", ["may", "cause"])).toEqual(["may", "cause"]);
    expect(marked("This also causes headaches, which cause stress.", ["causes", "cause"])).toEqual(["causes", "cause"]);
    expect(marked("What causes it? Coffee can cause jitters.", ["causes", "cause"])).toEqual(["causes", "cause"]);
  });

  it("marks only the verb when a sentence has both uses", () => {
    expect(marked("Coffee causes early death, but other causes exist.", ["causes"])).toEqual(["causes"]);
    const segments = highlightSegments("Coffee causes early death, but other causes exist.", ["causes"]);
    expect(segments.map((segment) => segment.text).join("")).toBe("Coffee causes early death, but other causes exist.");
  });

  it("keeps marking other strength words in the same sentence", () => {
    expect(marked("Far less likely to die from other causes.", ["likely", "causes"])).toEqual(["likely"]);
  });
});

describe("masthead quote guard", () => {
  it("uses the most overstated claim when its paper sentence was rated at least 1", () => {
    const claims = [claim("c1", "exaggerates", 3, 1), claim("c2", "exaggerates", 2, 1)];
    expect(topClaim(claims)?.id).toBe("c1");
  });

  it("skips a most-overstated claim whose paper sentence was rated 0 and uses the next one", () => {
    const claims = [
      claim("c1", "exaggerates", 3, 0),
      claim("c2", "exaggerates", 3, 0),
      claim("c3", "exaggerates", 2, 1),
      claim("c4", "matches", 1, 1),
    ];
    expect(topClaim(claims)?.id).toBe("c3");
  });

  it("keeps the biggest-gap order among the claims that qualify", () => {
    const claims = [claim("c1", "exaggerates", 2, 1), claim("c2", "exaggerates", 3, 1), claim("c3", "exaggerates", 3, 0)];
    expect(topClaim(claims)?.id).toBe("c2");
  });

  it("returns null when no overstated claim qualifies", () => {
    expect(topClaim([claim("c1", "exaggerates", 3, 0), claim("c2", "matches", 1, 1)])).toBeNull();
    expect(topClaim([claim("c1", "exaggerates", 2, null as unknown as number)])).toBeNull();
    expect(topClaim([claim("c1", "downplays", 0, 2), claim("c2", "advice", null, null)])).toBeNull();
  });
});

describe("weak match ordering", () => {
  const claims = [
    claim("c1", "exaggerates", 3, 0),
    claim("c2", "matches", 1, 1),
    claim("c3", "exaggerates", 2, 1),
    claim("c4", "downplays", 0, 0),
    claim("c5", "exaggerates", 3, 1),
  ];

  it("sorts claims whose paper sentence was rated 0 after every other claim", () => {
    expect(groupClaims(claims).compared.map((entry) => entry.id)).toEqual(["c5", "c3", "c2", "c1", "c4"]);
  });

  it("keeps the pipeline label on weak matches", () => {
    const byId = new Map(groupClaims(claims).compared.map((entry) => [entry.id, entry.label]));
    expect(byId.get("c1")).toBe("exaggerates");
    expect(byId.get("c4")).toBe("downplays");
  });

  it("flags only compared claims rated 0 on the paper side", () => {
    expect(claims.filter(isWeakMatch).map((entry) => entry.id)).toEqual(["c1", "c4"]);
    expect(isWeakMatch(claim("u", "unpaired", null, null))).toBe(false);
  });

  it("does not change the counts", () => {
    expect(countClaims(claims).find((box) => box.key === "exaggerates")?.count).toBe(3);
  });

  it("exposes the note text", () => {
    expect(WEAK_MATCH_NOTE).toBe("Weak match: the closest sentence we found in the paper doesn't directly address this claim.");
  });
});

describe("null findings", () => {
  const withPaper = (text: string, paper = 0) =>
    claim("n", "exaggerates", 3, paper, { paperSentence: { text, source: "paper", section: "results" } });

  const nulls = [
    "There were no cross-lagged associations between depressive symptoms and later social media use at either interval (eg, year 1 depressive symptoms and year 2 social media use: β, 0.00 [95% CI, –0.007 to 0.01]; P = .65).",
    "We found no association between coffee and sleep.",
    "Screen time was not associated with grades.",
    "There was no evidence of an effect.",
    "Depression did not predict later social media use.",
    "Social media use did not increase symptoms.",
    "The difference was not statistically significant.",
    "The effect was nonsignificant.",
  ];

  it("treats a rated-0 sentence with an explicit absence of a link as a null finding", () => {
    for (const text of nulls) {
      expect(isNullFinding(withPaper(text))).toBe(true);
      expect(isWeakMatch(withPaper(text))).toBe(false);
    }
  });

  it("keeps rated-0 sentences without a negation as weak matches", () => {
    const hothouseC5 =
      "Where such a threshold might be is uncertain, but it could be only decades ahead at a temperature rise of ∼2.0 °C above preindustrial, and thus, it could be within the range of the Paris Accord temperature targets.";
    const advice = "The findings suggest that clinicians should provide anticipatory guidance regarding social media use for young adolescents and their parents.";
    for (const text of [hothouseC5, advice, "The cohort included 11 876 children."]) {
      expect(isNullFinding(withPaper(text))).toBe(false);
      expect(isWeakMatch(withPaper(text))).toBe(true);
    }
  });

  it("is not a null finding unless the paper side was rated 0", () => {
    expect(isNullFinding(withPaper(nulls[1], 1))).toBe(false);
    expect(isWeakMatch(withPaper(nulls[1], 1))).toBe(false);
    expect(isNullFinding(claim("x", "exaggerates", 3, 0))).toBe(false);
  });

  it("orders three tiers: rated 1 or more, then null findings, then weak matches", () => {
    const nf = { ...withPaper(nulls[0]), id: "nf" };
    const w = claim("w", "exaggerates", 3, 0, { paperSentence: { text: "It is uncertain.", source: "paper", section: "results" } });
    const small = claim("k", "exaggerates", 2, 1);
    const big = claim("b", "exaggerates", 3, 1);
    const match = claim("m", "matches", 1, 1);
    expect(groupClaims([w, nf, match, small, big]).compared.map((entry) => entry.id)).toEqual(["b", "k", "m", "nf", "w"]);
  });

  it("takes the masthead quote only from the first tier", () => {
    const nf = { ...withPaper(nulls[0]), id: "nf" };
    const k = claim("k", "exaggerates", 2, 1);
    expect(topClaim([nf, k])?.id).toBe("k");
    expect(topClaim([nf])).toBeNull();
    expect(topClaim([claim("w", "exaggerates", 3, 0)])).toBeNull();
  });
});
