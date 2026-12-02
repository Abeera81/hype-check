import { describe, expect, it } from "vitest";
import {
  calibrate,
  degradedHeadline,
  phraseAppearsInPaper,
  templateHeadline,
  type CalibrateInput,
} from "@/lib/pipeline/calibrate";
import type { PaperSentence } from "@/lib/pipeline/resolvePaper";
import type { ExtendedStudyProfile } from "@/lib/analysisSchemas";
import { deps, scriptedClient } from "./helpers/geminiMock";
import { ratingsFor } from "./helpers/promptParse";

const texts: Array<[string, PaperSentence["section"]]> = [
  ["Coffee drinking was associated with lower all-cause mortality among 498158 adults.", "abstract"],
  ["Tea intake was linked to fewer deaths from heart disease.", "results"],
];
const sentences: PaperSentence[] = texts.map(([text, section], index) => ({
  index,
  section,
  text,
  start: 0,
  end: text.length,
}));
const sections = { abstract: texts[0][0], results: texts[1][0] };

const study: ExtendedStudyProfile = {
  design: "observational",
  population: "humans",
  sampleSize: 498158,
  limitations: [],
  evidence: [],
};

const input: CalibrateInput = {
  headline: "Coffee slashes your risk of dying early",
  study,
  paper: { sections, sentences },
  target: { text: texts[0][0], strength: 1 },
};

const goodRewrite = {
  headline: "Coffee drinking linked to lower risk of death",
  exposure: "coffee drinking",
  outcome: "all-cause mortality",
};

const isRewriteCall = (system: string) => system.startsWith("You rewrite a news headline");

function scripted(rewrites: object[], ratingFor: (text: string) => number) {
  let rewriteIndex = 0;
  return scriptedClient([
    (request) => {
      if (isRewriteCall(request.system)) {
        const response = rewrites[Math.min(rewriteIndex, rewrites.length - 1)];
        rewriteIndex += 1;
        return response;
      }
      const lines = new Map<number, string>();
      for (const match of request.user.matchAll(/^\[(\d+)\] (.*)$/gm)) lines.set(Number(match[1]), match[2]);
      return ratingsFor(request.user, (id) => ratingFor(lines.get(id) ?? ""));
    },
  ]);
}

describe("calibrate", () => {
  it("accepts a rewrite rated at or below the target after two requests", async () => {
    const { client, requests } = scripted([goodRewrite], () => 1);
    const result = await calibrate(input, deps(client));
    expect(result).toMatchObject({
      text: goodRewrite.headline,
      strength: 1,
      fallbackUsed: false,
      targetStrength: 1,
      attempts: 1,
    });
    expect(requests).toHaveLength(2);
    expect(requests[0].model).toBe("test-lite-model");
  });

  it("sends the target level and puts the article headline in an article data block", async () => {
    const { client, requests } = scripted([goodRewrite], () => 1);
    await calibrate(input, deps(client));
    expect(requests[0].user).toContain("level 1 or lower");
    expect(requests[0].user).toContain("<article_data>\nCoffee slashes your risk of dying early\n</article_data>");
    expect(requests[0].user).toContain("<paper_data>");
  });

  it("retries once with a note when the rewrite is rated above the target, then accepts", async () => {
    const strong = { ...goodRewrite, headline: "Coffee cuts the risk of death" };
    const { client, requests } = scripted([strong, goodRewrite], (text) => (/cuts/.test(text) ? 3 : 1));
    const result = await calibrate(input, deps(client));
    expect(result.fallbackUsed).toBe(false);
    expect(result.text).toBe(goodRewrite.headline);
    expect(result.attempts).toBe(2);
    expect(requests).toHaveLength(4);
    expect(requests[2].user).toContain("rated at level 3, above the allowed level 1");
  });

  it("falls back to the template with verified exposure and outcome after two failures", async () => {
    const strong = { ...goodRewrite, headline: "Coffee cuts the risk of death" };
    const { client, requests } = scripted([strong], () => 3);
    const result = await calibrate(input, deps(client));
    expect(result).toMatchObject({
      text: "Observational study links coffee drinking to all-cause mortality",
      strength: 1,
      fallbackUsed: true,
      attempts: 2,
    });
    expect(requests).toHaveLength(4);
  });

  it("uses the target-0 template wording when the paper's conclusion is descriptive", async () => {
    const strong = { ...goodRewrite, headline: "Coffee cuts the risk of death" };
    const { client } = scripted([strong], (text) => (/cuts/.test(text) ? 3 : 1));
    const result = await calibrate({ ...input, target: { text: texts[0][0], strength: 0 } }, deps(client));
    expect(result.fallbackUsed).toBe(true);
    expect(result.text).toBe("Observational study examined coffee drinking and all-cause mortality");
    expect(result.strength).toBe(0);
  });

  it("degrades to design and population when exposure and outcome are not in the paper", async () => {
    const invented = {
      headline: "Chocolate cures baldness",
      exposure: "chocolate",
      outcome: "baldness",
    };
    const { client } = scripted([invented], () => 3);
    const result = await calibrate(input, deps(client));
    expect(result).toMatchObject({
      text: "Observational study in humans",
      strength: 0,
      fallbackUsed: true,
    });
  });

  it("treats a rewrite with an unsupported number as a failed attempt without rating it", async () => {
    const numbered = { ...goodRewrite, headline: "Coffee linked to 40% lower risk of death" };
    const { client, requests } = scripted([numbered, goodRewrite], () => 1);
    const result = await calibrate(input, deps(client));
    expect(result.text).toBe(goodRewrite.headline);
    expect(requests).toHaveLength(3);
    expect(requests[1].user).toContain("contained a number that does not appear");
  });

  it("allows numbers that appear in the paper", async () => {
    const numbered = { ...goodRewrite, headline: "Coffee linked to lower deaths among 498158 adults" };
    const { client } = scripted([numbered], () => 1);
    const result = await calibrate(input, deps(client));
    expect(result.fallbackUsed).toBe(false);
  });

  it("rates the target itself when no strength was supplied", async () => {
    const { client, requests } = scripted([goodRewrite], () => 1);
    const result = await calibrate({ ...input, target: { text: texts[0][0], strength: null } }, deps(client));
    expect(requests).toHaveLength(3);
    expect(requests[0].user).toContain("<paper_data>");
    expect(result.targetStrength).toBe(1);
  });

  it("accepts a rewrite weaker than the target", async () => {
    const { client } = scripted([goodRewrite], () => 0);
    const result = await calibrate({ ...input, target: { text: texts[0][0], strength: 2 } }, deps(client));
    expect(result.fallbackUsed).toBe(false);
    expect(result.strength).toBe(0);
  });
});

describe("headline templates", () => {
  it("builds the template for each design", () => {
    const parts = { exposure: "coffee", outcome: "mortality" };
    expect(templateHeadline({ ...study, design: "rct" }, parts, 2).text).toBe(
      "Randomized trial study links coffee to mortality",
    );
    expect(templateHeadline({ ...study, design: "not_stated" }, parts, 3).text).toBe(
      "A study links coffee to mortality",
    );
  });

  it("degrades with design and population labels", () => {
    expect(degradedHeadline({ ...study, design: "animal", population: "animals" })).toBe("Animal study in animals");
    expect(degradedHeadline({ ...study, design: "not_stated", population: "not_stated" })).toBe("Study");
    expect(degradedHeadline({ ...study, design: "not_stated", population: "humans" })).toBe("Study in humans");
  });

  it("checks phrases against the paper using stems", () => {
    const paper = "Coffee drinkers had fewer deaths";
    expect(phraseAppearsInPaper("coffee drinker", paper)).toBe(true);
    expect(phraseAppearsInPaper("tea", paper)).toBe(false);
    expect(phraseAppearsInPaper("", paper)).toBe(false);
  });
});
