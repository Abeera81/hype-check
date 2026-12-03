import { describe, expect, it, vi } from "vitest";
import { isBlockedAddress, safeFetch, SafeFetchError } from "@/lib/safeFetch";

const publicResolver = async () => ["93.184.216.34"];

function htmlResponse(body = "<html>ok</html>", init: ResponseInit = {}) {
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
    ...init,
  });
}

function redirect(location: string, status = 302) {
  return new Response(null, { status, headers: { location } });
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof SafeFetchError) return error.code;
    throw error;
  }
  return "no_error";
}

describe("isBlockedAddress", () => {
  it.each([
    "127.0.0.1",
    "0.0.0.0",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "100.100.100.200",
    "198.18.0.1",
    "224.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "fe80::1",
    "fc00::1",
    "fd00:ec2::254",
    "ff02::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:169.254.169.254",
    "64:ff9b::a00:1",
    "2002:7f00:1::",
    "2001:db8::1",
    "::ffff:0:7f00:1",
    "::ffff:0:8.8.8.8",
    "not-an-ip",
  ])("blocks %s", (address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it.each(["93.184.216.34", "8.8.8.8", "172.32.0.1", "100.63.255.255", "2606:4700::1111", "::ffff:8.8.8.8"])(
    "allows %s",
    (address) => {
      expect(isBlockedAddress(address)).toBe(false);
    },
  );
});

describe("safeFetch blocking", () => {
  it.each([
    "http://127.0.0.1/",
    "http://10.0.0.5/admin",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[fd00:ec2::254]/",
    "http://100.64.0.1/",
    "http://2130706433/",
    "http://0x7f.0.0.1/",
  ])("rejects %s without making a request", async (url) => {
    const fetchImpl = vi.fn();
    const code = await codeOf(safeFetch(url, { fetchImpl: fetchImpl as unknown as typeof fetch }));
    expect(code).toBe("blocked_address");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects a hostname that resolves to a private address", async () => {
    const fetchImpl = vi.fn();
    const code = await codeOf(
      safeFetch("http://internal.example.com/", {
        resolveHost: async () => ["192.168.0.10"],
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    );
    expect(code).toBe("blocked_address");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects when any resolved address is private", async () => {
    const code = await codeOf(
      safeFetch("http://mixed.example.com/", {
        resolveHost: async () => ["93.184.216.34", "10.0.0.1"],
        fetchImpl: vi.fn() as unknown as typeof fetch,
      }),
    );
    expect(code).toBe("blocked_address");
  });

  it("rejects non-http schemes and credentials", async () => {
    const options = { resolveHost: publicResolver, fetchImpl: vi.fn() as unknown as typeof fetch };
    expect(await codeOf(safeFetch("file:///etc/passwd", options))).toBe("blocked_scheme");
    expect(await codeOf(safeFetch("ftp://example.com/x", options))).toBe("blocked_scheme");
    expect(await codeOf(safeFetch("http://user:pass@example.com/", options))).toBe("invalid_url");
    expect(await codeOf(safeFetch("not a url", options))).toBe("invalid_url");
  });

  it("reports DNS failure as a network error", async () => {
    const code = await codeOf(
      safeFetch("http://nowhere.example.com/", {
        resolveHost: async () => {
          throw new Error("ENOTFOUND");
        },
        fetchImpl: vi.fn() as unknown as typeof fetch,
      }),
    );
    expect(code).toBe("network");
  });
});

describe("safeFetch redirects", () => {
  it("blocks a redirect to a private IP literal", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(redirect("http://10.0.0.1/secret"));
    const code = await codeOf(
      safeFetch("https://example.com/", {
        resolveHost: publicResolver,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    );
    expect(code).toBe("blocked_address");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("blocks a redirect to a hostname that resolves privately", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(redirect("http://sneaky.example.org/"));
    const resolveHost = async (hostname: string) =>
      hostname === "sneaky.example.org" ? ["127.0.0.1"] : ["93.184.216.34"];
    const code = await codeOf(
      safeFetch("https://example.com/", {
        resolveHost,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    );
    expect(code).toBe("blocked_address");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("follows relative redirects and returns the final URL", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(redirect("/final", 301))
      .mockResolvedValueOnce(htmlResponse("<p>done</p>"));
    const result = await safeFetch("https://example.com/start", {
      resolveHost: publicResolver,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.url).toBe("https://example.com/final");
    expect(result.body).toBe("<p>done</p>");
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({ redirect: "manual" });
  });

  it("allows exactly three redirects and rejects a fourth", async () => {
    const three = vi
      .fn()
      .mockResolvedValueOnce(redirect("/a"))
      .mockResolvedValueOnce(redirect("/b"))
      .mockResolvedValueOnce(redirect("/c"))
      .mockResolvedValueOnce(htmlResponse());
    const ok = await safeFetch("https://example.com/", {
      resolveHost: publicResolver,
      fetchImpl: three as unknown as typeof fetch,
    });
    expect(ok.url).toBe("https://example.com/c");

    const four = vi.fn().mockImplementation(async () => redirect("/again"));
    const code = await codeOf(
      safeFetch("https://example.com/", {
        resolveHost: publicResolver,
        fetchImpl: four as unknown as typeof fetch,
      }),
    );
    expect(code).toBe("too_many_redirects");
    expect(four).toHaveBeenCalledTimes(4);
  });
});

describe("safeFetch limits", () => {
  it("rejects a streamed body over the size cap", async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        if (sent > 6) controller.close();
        else controller.enqueue(chunk);
      },
    });
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response(stream, { status: 200, headers: { "content-type": "text/html" } }));
    const code = await codeOf(
      safeFetch("https://example.com/", {
        resolveHost: publicResolver,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    );
    expect(code).toBe("too_large");
    expect(sent).toBeLessThan(6);
  });

  it("rejects a declared content-length over the cap", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      htmlResponse("tiny", {
        headers: { "content-type": "text/html", "content-length": String(5 * 1024 * 1024) },
      }),
    );
    const code = await codeOf(
      safeFetch("https://example.com/", {
        resolveHost: publicResolver,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    );
    expect(code).toBe("too_large");
  });

  it("accepts a body exactly at a custom cap", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(htmlResponse("x".repeat(100)));
    const result = await safeFetch("https://example.com/", {
      maxBytes: 100,
      resolveHost: publicResolver,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.body).toHaveLength(100);
  });

  it("times out when the server never answers", async () => {
    const fetchImpl = vi.fn().mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    const code = await codeOf(
      safeFetch("https://example.com/", {
        timeoutMs: 30,
        resolveHost: publicResolver,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    );
    expect(code).toBe("timeout");
  });

  it("times out when DNS hangs", async () => {
    const code = await codeOf(
      safeFetch("https://example.com/", {
        timeoutMs: 30,
        resolveHost: () => new Promise<string[]>(() => undefined),
        fetchImpl: vi.fn() as unknown as typeof fetch,
      }),
    );
    expect(code).toBe("timeout");
  });

  it("maps HTTP error statuses", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("nope", { status: 403 }));
    try {
      await safeFetch("https://example.com/", {
        resolveHost: publicResolver,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(SafeFetchError);
      expect((error as SafeFetchError).code).toBe("http_error");
      expect((error as SafeFetchError).status).toBe(403);
    }
  });
});

describe("safeFetch content types", () => {
  const run = (contentType: string | null, accept?: ("html" | "xml" | "json")[]) =>
    codeOf(
      safeFetch("https://example.com/", {
        accept,
        resolveHost: publicResolver,
        fetchImpl: vi.fn().mockResolvedValue(
          new Response("body", {
            status: 200,
            headers: contentType === null ? {} : { "content-type": contentType },
          }),
        ) as unknown as typeof fetch,
      }),
    );

  it("rejects non-HTML content by default", async () => {
    expect(await run("application/pdf")).toBe("bad_content_type");
    expect(await run("application/json")).toBe("bad_content_type");
    expect(await run("application/xml")).toBe("bad_content_type");
    expect(await run(null)).toBe("bad_content_type");
  });

  it("accepts HTML with a charset parameter", async () => {
    expect(await run("text/html; charset=UTF-8")).toBe("no_error");
  });

  it("accepts XML and JSON only when requested", async () => {
    expect(await run("application/xml", ["xml", "json"])).toBe("no_error");
    expect(await run("text/xml;charset=UTF-8", ["xml", "json"])).toBe("no_error");
    expect(await run("application/json", ["xml", "json"])).toBe("no_error");
    expect(await run("text/html", ["xml", "json"])).toBe("bad_content_type");
  });
});
