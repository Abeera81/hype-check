import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { demoExampleSchema, type DemoExample } from "@/lib/analysisSchemas";

const DEMO_DIR = path.join(process.cwd(), "fixtures", "demo");

export function listExampleSlugs(): string[] {
  return readdirSync(DEMO_DIR)
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.slice(0, -".json".length))
    .filter((slug) => /^[a-z0-9-]+$/.test(slug));
}

export type ExampleSummary = { slug: string; label: string; synthetic: boolean; order: number };

export function listExamples(): ExampleSummary[] {
  return listExampleSlugs()
    .map((slug) => loadExample(slug))
    .filter((example): example is DemoExample => example !== null)
    .map((example) => ({
      slug: example.slug,
      label: example.label ?? example.result.article.title ?? example.slug,
      synthetic: example.synthetic,
      order: example.order,
    }))
    .sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
}

export function loadExample(slug: string): DemoExample | null {
  if (!listExampleSlugs().includes(slug)) return null;
  const raw = readFileSync(path.join(DEMO_DIR, `${slug}.json`), "utf8");
  return demoExampleSchema.parse(JSON.parse(raw));
}
