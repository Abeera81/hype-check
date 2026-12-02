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

export function loadExample(slug: string): DemoExample | null {
  if (!listExampleSlugs().includes(slug)) return null;
  const raw = readFileSync(path.join(DEMO_DIR, `${slug}.json`), "utf8");
  return demoExampleSchema.parse(JSON.parse(raw));
}
