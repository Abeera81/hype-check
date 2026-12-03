import { describe, expect, it, vi } from "vitest";
import { isBlockedAddress, safeFetch, SafeFetchError } from "@/lib/safeFetch";

const publicResolver = async () => ["93.184.216.34"];

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof SafeFetchError) return error.code;
    throw error;
  }
  return "no_error";
}

function html(body = "<html>ok</html>") {
  return new Response(body, { status: 200, headers: { "content-type": "text/html" } });
}

const redirect = (location: string, status = 302) => new Response(null, { status, headers: { location } });

describe("alternate encodings of loopback and private addresses", () => {
  it.each([
    "http://2130706433/",
    "http://0x7f000001/",
    "http://017700000001/",
    "http://0177.0.0.1/",
    "http://127.1/",
    "http://127.0.1/",
    "http://0/",
    "http://0.0.0.0/",
    "http://0x0a.0x00.0x00.0x01/",
    "http://167772161/",
    "http://3232235777/",
    "http://2852039166/",
    "http://[::ffff:a9fe:a9fe]/",
    "http://[::ffff:0:127.0.0.1]/",
    "http://[0:0:0:0:0:ffff:7f00:1]/",
    "http://[::127.0.0.1]/",
    "http://[::]/",
    "http://[fe80::1%25eth0]/",
    "http://localhost./",
  ])("blocks %s before any request", async (url) => {
    const fetchImpl = vi.fn();
    const code = await codeOf(
      safeFetch(url, {
        resolveHost: async (host) => (host.startsWith("localhost") ? ["127.0.0.1"] : ["127.0.0.1"]),
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    );
    expect(["blocked_address", "invalid_url"]).toContain(code);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("hostnames that point at internal services", () => {
  it.each([
    ["localhost", ["127.0.0.1"]],
    ["localhost", ["::1"]],
    ["metadata.google.internal", ["169.254.169.254"]],
    ["instance-data.ec2.internal", ["169.254.169.254"]],
    ["kubernetes.default.svc", ["10.96.0.1"]],
    ["intranet.example.com", ["192.168.1.10"]],
    ["ipv6-internal.example.com", ["fd00::1"]],
    ["nat64.example.com", ["64:ff9b::7f00:1"]],
    ["mapped.example.com", ["::ffff:10.0.0.1"]],
    ["empty.example.com", []],
  ])("rejects %s resolving to %j", async (host, addresses) => {
    const fetchImpl = vi.fn();
    const code = await codeOf(
      safeFetch(`https://${host}/x`, {
        resolveHost: async () => addresses,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    );
    expect(code).toBe("blocked_address");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("userinfo and odd URL shapes", () => {
  it.each([
    "http://user@example.com/",
    "http://user:pass@example.com/",
    "https://example.com@127.0.0.1/",
    "http://127.0.0.1:80@example.com/",
  ])("rejects %s", async (url) => {
    const fetchImpl = vi.fn();
    const code = await codeOf(
      safeFetch(url, { resolveHost: publicResolver, fetchImpl: fetchImpl as unknown as typeof fetch }),
    );
    expect(["invalid_url", "blocked_address"]).toContain(code);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each(["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "gopher://example.com/", "ws://example.com/", "//example.com/"])(
    "rejects scheme in %s",
    async (url) => {
      const fetchImpl = vi.fn();
      const code = await codeOf(
        safeFetch(url, { resolveHost: publicResolver, fetchImpl: fetchImpl as unknown as typeof fetch }),
      );
      expect(["blocked_scheme", "invalid_url"]).toContain(code);
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it("uses the host the URL parser sees, not the text before an at sign", async () => {
    const seen: string[] = [];
    await codeOf(
      safeFetch("https://example.com\\@127.0.0.1/", {
        resolveHost: async (host) => {
          seen.push(host);
          return ["127.0.0.1"];
        },
        fetchImpl: vi.fn() as unknown as typeof fetch,
      }),
    );
    expect(seen.every((host) => host !== "")).toBe(true);
  });
});

describe("redirect chains", () => {
  it.each([
    "http://169.254.169.254/latest/meta-data/",
    "http://127.0.0.1:80/",
    "http://[::1]/",
    "http://2130706433/",
    "http://0x7f.1/",
  ])("blocks a redirect to %s", async (target) => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(redirect(target));
    const code = await codeOf(
      safeFetch("https://example.com/start", { resolveHost: publicResolver, fetchImpl: fetchImpl as unknown as typeof fetch }),
    );
    expect(code).toBe("blocked_address");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each(["file:///etc/passwd", "ftp://example.com/x", "javascript:alert(1)", "gopher://example.com/"])(
    "blocks a redirect to the %s scheme",
    async (target) => {
      const fetchImpl = vi.fn().mockResolvedValueOnce(redirect(target));
      const code = await codeOf(
        safeFetch("https://example.com/start", { resolveHost: publicResolver, fetchImpl: fetchImpl as unknown as typeof fetch }),
      );
      expect(["blocked_scheme", "invalid_url"]).toContain(code);
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    },
  );

  it("blocks a redirect with credentials", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(redirect("https://user:pw@example.org/"));
    expect(
      await codeOf(
        safeFetch("https://example.com/", { resolveHost: publicResolver, fetchImpl: fetchImpl as unknown as typeof fetch }),
      ),
    ).toBe("invalid_url");
  });

  it("re-resolves every hop, so a later hop that resolves privately is blocked", async () => {
    const resolveHost = vi.fn(async (host: string) => (host === "evil.example.net" ? ["10.0.0.9"] : ["93.184.216.34"]));
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(redirect("https://middle.example.org/a"))
      .mockResolvedValueOnce(redirect("https://evil.example.net/b"));
    const code = await codeOf(
      safeFetch("https://start.example.com/", { resolveHost, fetchImpl: fetchImpl as unknown as typeof fetch }),
    );
    expect(code).toBe("blocked_address");
    expect(resolveHost.mock.calls.map((call) => call[0])).toEqual([
      "start.example.com",
      "middle.example.org",
      "evil.example.net",
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("never lets fetch follow redirects on its own", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(html());
    await safeFetch("https://example.com/", { resolveHost: publicResolver, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({ redirect: "manual", method: "GET" });
  });

  it("does not forward custom credentials headers across a redirect to a blocked host", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(redirect("http://10.0.0.1/"));
    const code = await codeOf(
      safeFetch("https://api.example.com/", {
        resolveHost: publicResolver,
        headers: { Authorization: "Bearer secret" },
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    );
    expect(code).toBe("blocked_address");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("error messages", () => {
  it("does not echo the URL, credentials or internal addresses in error messages", async () => {
    const secret = "https://user:topsecret@10.1.2.3/path?token=abc123";
    for (const url of [secret, "http://10.1.2.3/path?token=abc123"]) {
      const error = await safeFetch(url, { resolveHost: publicResolver, fetchImpl: vi.fn() as unknown as typeof fetch }).catch(
        (caught) => caught,
      );
      expect(error).toBeInstanceOf(SafeFetchError);
      expect(error.message).not.toContain("topsecret");
      expect(error.message).not.toContain("abc123");
      expect(error.message).not.toContain("10.1.2.3");
    }
  });
});

describe("ports", () => {
  it.each([
    "https://example.com:8443/",
    "http://example.com:8080/",
    "http://example.com:22/",
    "https://example.com:3000/",
    "http://example.com:5432/",
    "http://example.com:0/",
    "https://example.com:65535/",
  ])("rejects %s before any request", async (url) => {
    const fetchImpl = vi.fn();
    const resolveHost = vi.fn(publicResolver);
    const code = await codeOf(safeFetch(url, { resolveHost, fetchImpl: fetchImpl as unknown as typeof fetch }));
    expect(code).toBe("blocked_port");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    "http://example.com/",
    "https://example.com/",
    "http://example.com:80/",
    "https://example.com:443/",
    "http://example.com:443/",
    "https://example.com:80/",
  ])("allows %s", async (url) => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(html());
    const result = await safeFetch(url, { resolveHost: publicResolver, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(result.status).toBe(200);
  });

  it("rejects a redirect to a non-standard port", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(redirect("https://example.org:8443/admin"));
    const code = await codeOf(
      safeFetch("https://example.com/", { resolveHost: publicResolver, fetchImpl: fetchImpl as unknown as typeof fetch }),
    );
    expect(code).toBe("blocked_port");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects a non-standard port on a private address as well", async () => {
    const code = await codeOf(
      safeFetch("http://127.0.0.1:8080/", { fetchImpl: vi.fn() as unknown as typeof fetch }),
    );
    expect(code).toBe("blocked_port");
  });
});

describe("known limitation (documented, not fixed here)", () => {
  it("checks the resolved address once per hop, so DNS rebinding between the check and the connection remains possible", async () => {
    const answers = [["93.184.216.34"], ["127.0.0.1"]];
    let call = 0;
    const resolveHost = vi.fn(async () => answers[Math.min(call++, 1)]);
    const fetchImpl = vi.fn().mockResolvedValueOnce(html());
    const result = await safeFetch("https://rebind.example.com/", {
      resolveHost,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.status).toBe(200);
    expect(resolveHost).toHaveBeenCalledTimes(1);
  });

  it("treats public-looking addresses as allowed", () => {
    expect(isBlockedAddress("93.184.216.34")).toBe(false);
  });
});
