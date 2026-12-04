import { describe, expect, it } from "vitest";
import { checkSecurityHeaders, describeStream, normalizeBaseUrl } from "@/lib/smokeChecks";

describe("describeStream", () => {
  it("calls several chunks spread over time a stream", () => {
    const shape = describeStream([
      { atMs: 900, bytes: 80 },
      { atMs: 2500, bytes: 90 },
      { atMs: 9000, bytes: 70 },
      { atMs: 21000, bytes: 4000 },
    ]);
    expect(shape).toMatchObject({ chunks: 4, firstChunkMs: 900, lastChunkMs: 21000, spreadMs: 20100, arrivesInChunks: true });
  });

  it("calls one buffered body, or chunks that all arrive together, not a stream", () => {
    expect(describeStream([{ atMs: 30000, bytes: 5000 }]).arrivesInChunks).toBe(false);
    expect(
      describeStream([
        { atMs: 30000, bytes: 100 },
        { atMs: 30010, bytes: 100 },
        { atMs: 30020, bytes: 100 },
      ]).arrivesInChunks,
    ).toBe(false);
    expect(describeStream([])).toMatchObject({ chunks: 0, arrivesInChunks: false });
  });
});

describe("checkSecurityHeaders", () => {
  const good = new Headers({
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "x-frame-options": "DENY",
    "permissions-policy": "camera=(), microphone=()",
  });

  it("passes the expected headers and requires x-powered-by to be absent", () => {
    expect(checkSecurityHeaders(good).every((entry) => entry.ok)).toBe(true);
    const withPowered = new Headers(good);
    withPowered.set("x-powered-by", "Next.js");
    expect(checkSecurityHeaders(withPowered).find((entry) => entry.name === "x-powered-by")?.ok).toBe(false);
  });

  it("fails missing or wrong headers", () => {
    const bad = new Headers({ "x-content-type-options": "sniff" });
    const results = checkSecurityHeaders(bad);
    expect(results.filter((entry) => !entry.ok).map((entry) => entry.name)).toEqual([
      "x-content-type-options",
      "referrer-policy",
      "x-frame-options",
      "permissions-policy",
    ]);
  });
});

describe("normalizeBaseUrl", () => {
  it("keeps only the origin and rejects other schemes", () => {
    expect(normalizeBaseUrl("https://hype-check.vercel.app/some/path?x=1")).toBe("https://hype-check.vercel.app");
    expect(() => normalizeBaseUrl("ftp://example.com")).toThrow();
  });
});
