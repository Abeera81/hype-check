import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LruCache } from "@/lib/lruCache";
import { clearResolvedPaperCache, resolvePaper, type ResolveInput } from "@/lib/pipeline/resolvePaper";
import { safeFetch, SafeFetchError } from "@/lib/safeFetch";
import {
  closedSearch,
  coffeeFullText,
  coffeeSearch,
  emptySearch,
  europePmcMock,
  ncbiEfetch,
  ncbiEsearch,
  ok,
} from "./helpers/paperMocks";

const hothouse = JSON.parse(
  readFileSync(path.join(__dirname, "fixtures", "openalex", "work-hothouse-earth.json"), "utf8"),
);

const HOTHOUSE_DOI = "10.1073/pnas.1810141115";
const COFFEE_DOI = "10.1186/s12916-022-02636-2";
const CLOSED_DOI = "10.1111/jgs.17407";

type OpenAlexBody = string | Error | Promise<never>;

function openAlexWork(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ ...hothouse, ...overrides });
}

function router(options: {
  europe?: ReturnType<typeof europePmcMock>;
  openAlex?: (url: string) => OpenAlexBody;
}) {
  const europe = options.europe ?? europePmcMock({ search: () => emptySearch });
  const hosts: string[] = [];
  const fetchPage = vi.fn<typeof safeFetch>(async (url, fetchOptions) => {
    const host = new URL(url).hostname;
    hosts.push(host);
    if (host === "api.openalex.org") {
      const body = options.openAlex ? options.openAlex(url) : new SafeFetchError("http_error", "404", { status: 404 });
      if (body instanceof Error) throw body;
      return ok(await body, "application/json", url);
    }
    return europe(url, fetchOptions);
  });
  return { fetchPage, hosts };
}

const input = (paperId: string): ResolveInput => ({ paperId, articleLinks: [], articleText: "" });

beforeEach(() => clearResolvedPaperCache());

describe("resolution order", () => {
  it("uses Europe PMC for a PMID and fills the field from OpenAlex afterwards", async () => {
    const { fetchPage, hosts } = router({
      europe: europePmcMock({ search: () => coffeeSearch, fullText: coffeeFullText }),
      openAlex: () => openAlexWork({ doi: `https://doi.org/${COFFEE_DOI}` }),
    });
    const paper = await resolvePaper(input("36397104"), { fetchPage, cache: null });
    expect(paper.source).toBe("europepmc");
    expect(paper.textSource).toBe("full_text");
    expect(paper.field).toBe("Environmental Science");
    expect(paper.year).toBe(2018);
    expect(hosts.indexOf("api.openalex.org")).toBeGreaterThan(hosts.indexOf("www.ebi.ac.uk"));
  });

  it("keeps a PMID result when the field lookup fails", async () => {
    const { fetchPage } = router({
      europe: europePmcMock({ search: () => coffeeSearch, fullText: coffeeFullText }),
      openAlex: () => new SafeFetchError("timeout", "slow"),
    });
    const paper = await resolvePaper(input("36397104"), { fetchPage, cache: null });
    expect(paper.source).toBe("europepmc");
    expect(paper.field).toBeNull();
  });

  it("uses Europe PMC full text for an open-access DOI and records the field from OpenAlex", async () => {
    const { fetchPage } = router({
      europe: europePmcMock({ search: () => coffeeSearch, fullText: coffeeFullText }),
      openAlex: () =>
        openAlexWork({
          doi: `https://doi.org/${COFFEE_DOI}`,
          ids: { pmcid: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9673438" },
        }),
    });
    const paper = await resolvePaper(input(COFFEE_DOI), { fetchPage, cache: null });
    expect(paper.source).toBe("europepmc");
    expect(paper.textSource).toBe("full_text");
    expect(paper.fullTextStatus).toBe("ok");
    expect(paper.field).toBe("Environmental Science");
  });

  it("uses the OpenAlex abstract when Europe PMC has no open-access full text", async () => {
    const { fetchPage } = router({
      europe: europePmcMock({ search: () => closedSearch }),
      openAlex: () => openAlexWork({ doi: `https://doi.org/${CLOSED_DOI}`, open_access: { is_oa: true, oa_status: "gold" } }),
    });
    const paper = await resolvePaper(input(CLOSED_DOI), { fetchPage, cache: null });
    expect(paper.source).toBe("openalex");
    expect(paper.textSource).toBe("abstract");
    expect(paper.fullTextStatus).toBe("unavailable");
    expect(paper.sections.abstract?.startsWith("We explore the risk")).toBe(true);
    expect(paper.title).toBe("Trajectories of the Earth System in the Anthropocene");
    expect(paper.field).toBe("Environmental Science");
    expect(paper.year).toBe(2018);
    expect(paper.openAccess).toBe(true);
    expect(paper.chosen?.value).toBe(CLOSED_DOI);
  });

  it("does not wait for a slow Europe PMC when OpenAlex has a closed-access abstract", async () => {
    const never = new Promise<never>(() => undefined);
    const europeFetch = vi.fn<typeof safeFetch>(() => never);
    const openAlex = vi.fn(() => openAlexWork({ open_access: { is_oa: false, oa_status: "closed" }, ids: {} }));
    const fetchPage = vi.fn<typeof safeFetch>(async (url, fetchOptions) => {
      if (new URL(url).hostname === "api.openalex.org") return ok(openAlex(), "application/json", url);
      return europeFetch(url, fetchOptions);
    });
    const paper = await resolvePaper(input(HOTHOUSE_DOI), { fetchPage, cache: null });
    expect(paper.source).toBe("openalex");
    expect(paper.openAccess).toBe(false);
  });

  it("does not wait for Europe PMC for an open-access paper that has no PMC copy", async () => {
    const never = new Promise<never>(() => undefined);
    const fetchPage = vi.fn<typeof safeFetch>(async (url) => {
      if (new URL(url).hostname === "api.openalex.org") {
        return ok(openAlexWork({ open_access: { is_oa: true, oa_status: "green" }, ids: {} }), "application/json", url);
      }
      return never;
    });
    const paper = await resolvePaper(input(HOTHOUSE_DOI), { fetchPage, cache: null });
    expect(paper.source).toBe("openalex");
    expect(paper.openAccess).toBe(true);
  });

  it("waits for Europe PMC when OpenAlex lists a PMC copy, then falls back to OpenAlex", async () => {
    const { fetchPage, hosts } = router({
      europe: europePmcMock({ search: () => emptySearch }),
      openAlex: () => openAlexWork({ ids: { pmcid: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC1234567" } }),
    });
    const paper = await resolvePaper(input(HOTHOUSE_DOI), { fetchPage, cache: null });
    expect(paper.source).toBe("openalex");
    expect(hosts).toContain("www.ebi.ac.uk");
  });

  it("resolves an arXiv DOI through OpenAlex when Europe PMC does not know it", async () => {
    const { fetchPage } = router({
      europe: europePmcMock({ search: () => emptySearch }),
      openAlex: (url) => {
        expect(url).toContain("/works/doi:10.48550/arxiv.1706.03762");
        return openAlexWork({ doi: "https://doi.org/10.48550/arxiv.1706.03762", title: "Attention Is All You Need" });
      },
    });
    const paper = await resolvePaper(input("arXiv:1706.03762"), { fetchPage, cache: null });
    expect(paper.source).toBe("openalex");
    expect(paper.doi).toBe("10.48550/arxiv.1706.03762");
    expect(paper.title).toBe("Attention Is All You Need");
  });

  it("falls back to the Europe PMC abstract when OpenAlex fails", async () => {
    const { fetchPage } = router({
      europe: europePmcMock({ search: () => closedSearch }),
      openAlex: () => new SafeFetchError("http_error", "500", { status: 500 }),
    });
    const paper = await resolvePaper(input(CLOSED_DOI), { fetchPage, cache: null });
    expect(paper.source).toBe("europepmc");
    expect(paper.textSource).toBe("abstract");
  });

  it("ignores an OpenAlex record without an abstract", async () => {
    const { fetchPage } = router({
      europe: europePmcMock({ search: () => closedSearch }),
      openAlex: () => openAlexWork({ abstract_inverted_index: null }),
    });
    const paper = await resolvePaper(input(CLOSED_DOI), { fetchPage, cache: null });
    expect(paper.source).toBe("europepmc");
  });

  it("falls back to NCBI when both Europe PMC and OpenAlex fail", async () => {
    const { fetchPage } = router({
      europe: europePmcMock({
        search: () => {
          throw new SafeFetchError("http_error", "503", { status: 503 });
        },
        ncbi: { esearch: ncbiEsearch, efetch: ncbiEfetch },
      }),
      openAlex: () => new SafeFetchError("timeout", "slow"),
    });
    const paper = await resolvePaper(input(CLOSED_DOI), { fetchPage, cache: null, ncbiMinIntervalMs: 0 });
    expect(paper.source).toBe("ncbi");
  });

  it("reports not_found when no source knows the DOI", async () => {
    const { fetchPage } = router({ europe: europePmcMock({ search: () => emptySearch }) });
    await expect(resolvePaper(input("10.1000/none"), { fetchPage, cache: null })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("can be switched off", async () => {
    const { fetchPage, hosts } = router({
      europe: europePmcMock({ search: () => closedSearch }),
      openAlex: () => openAlexWork(),
    });
    const paper = await resolvePaper(input(CLOSED_DOI), { fetchPage, cache: null, openAlex: false });
    expect(paper.source).toBe("europepmc");
    expect(hosts).not.toContain("api.openalex.org");
  });

  it("caches OpenAlex results by DOI", async () => {
    const { fetchPage } = router({
      europe: europePmcMock({ search: () => emptySearch }),
      openAlex: () => openAlexWork({ open_access: { is_oa: false }, ids: {} }),
    });
    const cache = new LruCache<never>(10, 60000) as never;
    const first = await resolvePaper(input(HOTHOUSE_DOI), { fetchPage, cache });
    const calls = fetchPage.mock.calls.length;
    const second = await resolvePaper(input(HOTHOUSE_DOI), { fetchPage, cache });
    expect(fetchPage.mock.calls.length).toBe(calls);
    expect(second.title).toBe(first.title);
    expect(second.source).toBe("openalex");
  });
});
