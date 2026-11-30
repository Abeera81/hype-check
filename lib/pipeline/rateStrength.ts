import { generateJson, STAGE_TIERS, type GenerateDeps } from "@/lib/gemini";
import { buildRatingSystem, buildRatingUser, ratingOutputSchema } from "@/lib/prompts/rateStrength";
import type { Strength } from "@/lib/schemas";

export const RATING_BATCH_SIZE = 20;

export type RateRole = "article" | "paper";

export type RateItem = { key: string; text: string; role: RateRole };

export type RateResult = {
  ratings: Map<string, Strength | null>;
  model: string | null;
  batches: number;
  unrated: number;
};

const ROLE_TAG = { article: "article_data", paper: "paper_data" } as const;

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) chunks.push(items.slice(start, start + size));
  return chunks;
}

async function rateBatch(
  batch: RateItem[],
  role: RateRole,
  deps: GenerateDeps,
): Promise<{ ratings: Map<number, Strength>; model: string }> {
  const result = await generateJson({
    model: STAGE_TIERS.rateStrength,
    stage: "rateStrength",
    system: buildRatingSystem(),
    user: buildRatingUser(
      batch.map((item, id) => ({ id, text: item.text })),
      ROLE_TAG[role],
    ),
    schema: ratingOutputSchema,
    deps,
  });
  const ratings = new Map<number, Strength>();
  for (const entry of result.data.ratings) {
    if (entry.id < 0 || entry.id >= batch.length || ratings.has(entry.id)) continue;
    ratings.set(entry.id, entry.strength as Strength);
  }
  return { ratings, model: result.modelId };
}

export async function rateStrength(items: RateItem[], deps: GenerateDeps = {}): Promise<RateResult> {
  const ratings = new Map<string, Strength | null>();
  let model: string | null = null;
  let batches = 0;

  for (const role of ["article", "paper"] as const) {
    const roleItems = items.filter((item) => item.role === role);
    for (const batch of chunk(roleItems, RATING_BATCH_SIZE)) {
      const first = await rateBatch(batch, role, deps);
      batches += 1;
      model = first.model;
      const missing: RateItem[] = [];
      batch.forEach((item, id) => {
        const strength = first.ratings.get(id);
        if (strength === undefined) missing.push(item);
        else ratings.set(item.key, strength);
      });
      if (missing.length === 0) continue;

      const second = await rateBatch(missing, role, deps);
      batches += 1;
      model = second.model;
      missing.forEach((item, id) => {
        ratings.set(item.key, second.ratings.get(id) ?? null);
      });
    }
  }

  const unrated = [...ratings.values()].filter((strength) => strength === null).length;
  return { ratings, model, batches, unrated };
}
