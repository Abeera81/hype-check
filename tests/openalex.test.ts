import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { lookupOpenAlex, OpenAlexError, parseWork, rebuildAbstract } from "@/lib/openalex";
import { safeFetch, SafeFetchError } from "@/lib/safeFetch";

const hothouse = readFileSync(path.join(__dirname, "fixtures", "openalex", "work-hothouse-earth.json"), "utf8");

const ok = (body: string) => ({ url: "https://api.openalex.org/works/x", status: 200, contentType: "application/json", body });

describe("rebuildAbstract", () => {
  it("orders words by position and joins them with single spaces", () => {
    expect(rebuildAbstract({ the: [0, 3], cat: [1], sat: [2], mat: [4] })).toBe("the cat sat the mat");
  });

  it("handles gaps, unsorted positions and repeated words", () => {
    expect(rebuildAbstract({ b: [2], a: [0], c: [5], d: [3] })).toBe("a b d c");
  });

  it("returns an empty string for a missing, null or malformed index", () => {
    expect(rebuildAbstract(null)).toBe("");
    expect(rebuildAbstract(undefined)).toBe("");
    expect(rebuildAbstract({})).toBe("");
    expect(rebuildAbstract({ word: "nope" as unknown as number[] })).toBe("");
    expect(rebuildAbstract({ word: [-1, 1.5] })).toBe("");
  });

  it("rebuilds the saved real abstract into readable sentences", () => {
    const record = parseWork(hothouse);
    expect(record.abstract.startsWith("We explore the risk that self-reinforcing feedbacks")).toBe(true);
    expect(record.abstract).toContain("Hothouse Earth");
    expect(record.abstract).not.toContain("  ");
  });
});

describe("parseWork on a real non-health paper", () => {
  const record = parseWork(hothouse);

  it("extracts title, DOI, year, field, topic and open access status", () => {
    expect(record.title).toBe("Trajectories of the Earth System in the Anthropocene");
    expect(record.doi).toBe("10.1073/pnas.1810141115");
    expect(record.year).toBe(2018);
    expect(record.field).toBe("Environmental Science");
    expect(record.topic).toBe("Climate variability and models");
    expect(record.openAccess).toBe(true);
    expect(record.oaStatus).not.toBeNull();
    expect(record.pmid === null || /^\d+$/.test(record.pmid)).toBe(true);
  });

  it("rejects malformed bodies", () => {
    expect(() => parseWork("not json")).toThrow(OpenAlexError);
    expect(() => parseWork("null")).toThrow(OpenAlexError);
  });

  it("tolerates a work with no abstract, topic or ids", () => {
    const sparse = parseWork(JSON.stringify({ title: " T ", doi: "https://doi.org/10.1/ABC" }));
    expect(sparse).toMatchObject({ title: "T", doi: "10.1/abc", abstract: "", field: null, year: null, openAccess: false });
    expect(sparse.pmid).toBeNull();
    expect(sparse.pmcid).toBeNull();
  });

  it("reads PubMed and PMC ids from the ids block", () => {
    const withIds = parseWork(
      JSON.stringify({
        ids: {
          pmid: "https://pubmed.ncbi.nlm.nih.gov/36397104",
          pmcid: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9673438",
        },
      }),
    );
    expect(withIds.pmid).toBe("36397104");
    expect(withIds.pmcid).toBe("PMC9673438");
  });
});

describe("lookupOpenAlex", () => {
  it("sends the key as a bearer header and never in the URL", async () => {
    const fetchPage = vi.fn<typeof safeFetch>(async () => ok(hothouse));
    await lookupOpenAlex("10.1073/pnas.1810141115", { fetchPage, apiKey: "secret-key-123" });
    const [url, options] = fetchPage.mock.calls[0];
    expect(url).toContain("https://api.openalex.org/works/doi:10.1073/pnas.1810141115");
    expect(url).toContain("select=");
    expect(url).not.toContain("secret-key-123");
    expect(options?.headers).toEqual({ Authorization: "Bearer secret-key-123" });
    expect(options?.accept).toEqual(["json"]);
  });

  it("sends no authorization header when there is no key", async () => {
    const saved = process.env.OPENALEX_API_KEY;
    delete process.env.OPENALEX_API_KEY;
    const fetchPage = vi.fn<typeof safeFetch>(async () => ok(hothouse));
    await lookupOpenAlex("10.1/x", { fetchPage });
    expect(fetchPage.mock.calls[0][1]?.headers).toEqual({});
    if (saved !== undefined) process.env.OPENALEX_API_KEY = saved;
  });

  it("returns null for a 404", async () => {
    const fetchPage = vi.fn<typeof safeFetch>(async () => {
      throw new SafeFetchError("http_error", "404", { status: 404 });
    });
    expect(await lookupOpenAlex("10.1/none", { fetchPage })).toBeNull();
  });

  it("throws a sanitized error for other failures", async () => {
    const fetchPage = vi.fn<typeof safeFetch>(async () => {
      throw new SafeFetchError("http_error", "500 https://api.openalex.org/works?api_key=secret", { status: 500 });
    });
    const error = await lookupOpenAlex("10.1/x", { fetchPage, apiKey: "secret" }).catch((caught) => caught);
    expect(error).toBeInstanceOf(OpenAlexError);
    expect(error.code).toBe("request_failed");
    expect(String(error.message)).not.toContain("secret");
  });

  it("throws bad_response when the body is not JSON", async () => {
    const fetchPage = vi.fn<typeof safeFetch>(async () => ok("<html>"));
    await expect(lookupOpenAlex("10.1/x", { fetchPage })).rejects.toMatchObject({ code: "bad_response" });
  });
});
