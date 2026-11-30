import { describe, expect, it } from "vitest";
import { quoteSchema } from "@/lib/schemas";

describe("schemas", () => {
  it("accepts a valid quote", () => {
    const parsed = quoteSchema.parse({ text: "Coffee was linked to lower risk.", source: "paper" });
    expect(parsed.source).toBe("paper");
  });

  it("rejects an unknown source", () => {
    expect(quoteSchema.safeParse({ text: "x", source: "blog" }).success).toBe(false);
  });
});
