import { readFileSync } from "node:fs";
import path from "node:path";
import type { GeminiRequest } from "@/lib/gemini";
import { ratingsFor } from "./promptParse";

const fixture = (...segments: string[]) =>
  readFileSync(path.join(__dirname, "..", "fixtures", ...segments), "utf8");

export const coffeeArticleBody = fixture("articles", "coffee-news.txt").split("\n").slice(2).join("\n");
export const coffeeArticleTitle = fixture("articles", "coffee-news.txt").split("\n")[1];
export const coffeeClaimsResponse = JSON.parse(fixture("gemini", "claims-coffee-response.json"));
export const coffeeProfileResponse = JSON.parse(fixture("gemini", "profile-coffee-response.json"));
export const COFFEE_DOI = "10.1186/s12916-022-02636-2";

export type StageKind = "profile" | "claims" | "pair" | "rate" | "calibrate";

export function stageOf(request: GeminiRequest): StageKind {
  if (request.system.startsWith("You classify a scientific paper")) return "profile";
  if (request.system.startsWith("You select the key claims")) return "claims";
  if (request.system.startsWith("You match claims")) return "pair";
  if (request.system.startsWith("You rate how strongly")) return "rate";
  if (request.system.startsWith("You rewrite a news headline")) return "calibrate";
  throw new Error("unknown stage prompt");
}

export function pairResponse(user: string) {
  const sections = user.split("## Candidates for claim ").slice(1);
  return {
    pairs: sections.map((section) => {
      const claim = Number(section.slice(0, section.indexOf("\n")));
      const lines = [...section.matchAll(/^\[(\d+)\] (.*)$/gm)];
      const best = lines.find((line) => /mortality/i.test(line[2]));
      return { claim, best: best ? Number(best[1]) : null };
    }),
  };
}

export function strengthOfText(text: string): number {
  if (/linked|associated/i.test(text)) return 1;
  if (/slash|protects|\bcut\b|good for|prevents/i.test(text)) return 3;
  return 1;
}

export function rateResponse(user: string) {
  const lines = new Map<number, string>();
  for (const match of user.matchAll(/^\[(\d+)\] (.*)$/gm)) lines.set(Number(match[1]), match[2]);
  return ratingsFor(user, (id) => strengthOfText(lines.get(id) ?? ""));
}

export const rewriteResponse = {
  headline: "Coffee and tea drinking linked to lower risk of death",
  exposure: "coffee and tea consumption",
  outcome: "all-cause mortality",
};

export function coffeeGemini(overrides: Partial<Record<StageKind, (request: GeminiRequest) => string | object>> = {}) {
  return (request: GeminiRequest): string | object => {
    const stage = stageOf(request);
    const override = overrides[stage];
    if (override) return override(request);
    if (stage === "profile") return coffeeProfileResponse;
    if (stage === "claims") return coffeeClaimsResponse;
    if (stage === "pair") return pairResponse(request.user);
    if (stage === "rate") return rateResponse(request.user);
    return rewriteResponse;
  };
}
