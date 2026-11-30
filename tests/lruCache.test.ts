import { describe, expect, it } from "vitest";
import { LruCache } from "@/lib/lruCache";

describe("LruCache", () => {
  it("stores and returns values", () => {
    const cache = new LruCache<number>(3, 1000);
    cache.set("a", 1);
    expect(cache.get("a")).toBe(1);
    expect(cache.get("missing")).toBeUndefined();
  });

  it("evicts the least recently used entry past the maximum", () => {
    const cache = new LruCache<number>(2, 1000);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.get("a");
    cache.set("c", 3);
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")).toBe(1);
    expect(cache.get("c")).toBe(3);
    expect(cache.size).toBe(2);
  });

  it("holds exactly 100 entries by default sizing and drops the oldest", () => {
    const cache = new LruCache<number>(100, 1000);
    for (let index = 0; index < 101; index++) cache.set(`k${index}`, index);
    expect(cache.size).toBe(100);
    expect(cache.get("k0")).toBeUndefined();
    expect(cache.get("k100")).toBe(100);
  });

  it("expires entries after the TTL", () => {
    let now = 0;
    const cache = new LruCache<number>(5, 1000, () => now);
    cache.set("a", 1);
    now = 999;
    expect(cache.get("a")).toBe(1);
    now = 1000;
    expect(cache.get("a")).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it("refreshes the TTL when a key is set again", () => {
    let now = 0;
    const cache = new LruCache<number>(5, 1000, () => now);
    cache.set("a", 1);
    now = 800;
    cache.set("a", 2);
    now = 1500;
    expect(cache.get("a")).toBe(2);
  });

  it("clears everything", () => {
    const cache = new LruCache<number>(5, 1000);
    cache.set("a", 1);
    cache.clear();
    expect(cache.size).toBe(0);
  });
});
