import { describe, expect, it } from "vitest";
import {
  extendedFlagSchema,
  extendedStudyProfileSchema,
  fullAnalysisSchema,
  studyDesignSchema,
  studyPopulationSchema,
} from "@/lib/analysisSchemas";
import { profileStudy } from "@/lib/pipeline/profileStudy";
import type { PaperSentence } from "@/lib/pipeline/resolvePaper";
import { buildProfileSystem, profileOutputSchema } from "@/lib/prompts/profileStudy";
import { readFileSync } from "node:fs";
import { deps, scriptedClient } from "./helpers/geminiMock";

const texts = [
  "We ran a lab experiment with 48 volunteers.",
  "Results were consistent across conditions.",
];
const sentences: PaperSentence[] = texts.map((text, index) => ({
  index,
  section: "methods",
  text,
  start: 0,
  end: text.length,
}));
const paper = { sections: { methods: texts.join(" ") }, sentences };

function output(design: string, population: string) {
  return {
    design: { value: design, evidenceIndices: [0] },
    population: { value: population, evidenceIndices: [0] },
    sampleSize: { value: 48, evidenceIndices: [0] },
    limitationIndices: [],
  };
}

describe("profile categories for non-health research", () => {
  it.each(["experiment", "survey", "simulation_or_model", "qualitative"])("accepts design %s", async (design) => {
    const { client } = scriptedClient([output(design, "humans")]);
    const result = await profileStudy(paper, deps(client));
    expect(result.profile.design).toBe(design);
  });

  it("accepts the organisms_or_systems population", async () => {
    const { client } = scriptedClient([output("experiment", "organisms_or_systems")]);
    const result = await profileStudy(paper, deps(client));
    expect(result.profile.population).toBe("organisms_or_systems");
  });

  it("maps the older modeling answer to simulation_or_model", async () => {
    const { client } = scriptedClient([output("modeling", "organisms_or_systems")]);
    const result = await profileStudy(paper, deps(client));
    expect(result.profile.design).toBe("simulation_or_model");
  });

  it("falls back to not_stated when the design has no verified evidence", async () => {
    const { client } = scriptedClient([
      { ...output("survey", "humans"), design: { value: "survey", evidenceIndices: [] } },
    ]);
    const result = await profileStudy(paper, deps(client));
    expect(result.profile.design).toBe("not_stated");
  });

  it("rejects a design that is not in the list after one retry", async () => {
    const { client, generate } = scriptedClient([output("vibes", "humans")]);
    await expect(profileStudy(paper, deps(client))).rejects.toMatchObject({ code: "invalid_output" });
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("describes the new categories in the prompt in field-neutral words", () => {
    const system = buildProfileSystem();
    for (const word of ["experiment", "survey", "simulation_or_model", "qualitative", "organisms_or_systems"]) {
      expect(system).toContain(word);
    }
    expect(system).not.toMatch(/people;/);
  });

  it("is listed in the output and analysis schemas", () => {
    expect(profileOutputSchema.shape.design.shape.value.options).toEqual(
      expect.arrayContaining(["experiment", "survey", "simulation_or_model", "qualitative"]),
    );
    expect(studyDesignSchema.options).toEqual(expect.arrayContaining(["rct", "experiment", "survey", "simulation_or_model", "qualitative"]));
    expect(studyPopulationSchema.options).toContain("organisms_or_systems");
    expect(extendedFlagSchema.shape.type.options).toContain("model_result_as_real_world");
  });
});

describe("extended analysis schema", () => {
  const demo = JSON.parse(readFileSync("fixtures/demo/coffee.json", "utf8"));

  it("still parses the saved coffee fixture and defaults the new paper fields", () => {
    const parsed = fullAnalysisSchema.parse(demo.result);
    expect(parsed.paper.field).toBeNull();
    expect(parsed.paper.year).toBeNull();
  });

  it("accepts the openalex source, a field and the new study categories", () => {
    const parsed = fullAnalysisSchema.parse({
      ...demo.result,
      source: "openalex",
      paper: { ...demo.result.paper, field: "Environmental Science", year: 2018 },
      study: { ...demo.result.study, design: "simulation_or_model", population: "organisms_or_systems" },
    });
    expect(parsed.source).toBe("openalex");
    expect(parsed.paper.field).toBe("Environmental Science");
    expect(extendedStudyProfileSchema.safeParse(parsed.study).success).toBe(true);
  });
});
