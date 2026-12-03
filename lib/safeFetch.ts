import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export type SafeFetchErrorCode =
  | "invalid_url"
  | "blocked_scheme"
  | "blocked_address"
  | "blocked_port"
  | "too_many_redirects"
  | "timeout"
  | "too_large"
  | "bad_content_type"
  | "http_error"
  | "network";

export class SafeFetchError extends Error {
  readonly code: SafeFetchErrorCode;
  readonly status?: number;

  constructor(code: SafeFetchErrorCode, message: string, details?: { status?: number; cause?: unknown }) {
    super(message, details?.cause === undefined ? undefined : { cause: details.cause });
    this.name = "SafeFetchError";
    this.code = code;
    this.status = details?.status;
  }
}

export type AcceptKind = "html" | "xml" | "json";

export type SafeFetchOptions = {
  accept?: AcceptKind[];
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  headers?: Record<string, string>;
  resolveHost?: (hostname: string) => Promise<string[]>;
  fetchImpl?: typeof fetch;
};

export type SafeFetchResult = {
  url: string;
  status: number;
  contentType: string;
  body: string;
};

const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_REDIRECTS = 3;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const CONTENT_TYPES: Record<AcceptKind, string[]> = {
  html: ["text/html", "application/xhtml+xml"],
  xml: ["application/xml", "text/xml"],
  json: ["application/json"],
};

const ACCEPT_HEADERS: Record<AcceptKind, string> = {
  html: "text/html,application/xhtml+xml",
  xml: "application/xml,text/xml",
  json: "application/json",
};

function isBlockedIPv4(octets: number[]): boolean {
  const [a, b, c] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

function parseIPv6(address: string): number[] | null {
  let text = address.toLowerCase();
  const zoneIndex = text.indexOf("%");
  if (zoneIndex >= 0) text = text.slice(0, zoneIndex);

  let embedded: number[] | null = null;
  if (text.includes(".")) {
    const lastColon = text.lastIndexOf(":");
    const v4 = text.slice(lastColon + 1);
    if (isIP(v4) !== 4) return null;
    const octets = v4.split(".").map(Number);
    embedded = [octets[0] * 256 + octets[1], octets[2] * 256 + octets[3]];
    text = text.slice(0, lastColon + 1) + "0:0";
  }

  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? 8 - head.length - rest.length : 0;
  if (fill < 0) return null;

  const groups = [...head, ...new Array<string>(fill).fill("0"), ...rest].map((group) =>
    /^[0-9a-f]{1,4}$/.test(group) ? parseInt(group, 16) : NaN,
  );
  if (groups.length !== 8 || groups.some((group) => Number.isNaN(group))) return null;
  if (embedded) {
    groups[6] = embedded[0];
    groups[7] = embedded[1];
  }
  return groups;
}

function octetsFromGroups(high: number, low: number): number[] {
  return [high >> 8, high & 0xff, low >> 8, low & 0xff];
}

function isBlockedIPv6(groups: number[]): boolean {
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
  const leadingZeros = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
  if (leadingZeros && g5 === 0 && g6 === 0 && (g7 === 0 || g7 === 1)) return true;
  if (leadingZeros && g5 === 0xffff) return isBlockedIPv4(octetsFromGroups(g6, g7));
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0) return true;
  if (leadingZeros && g5 === 0) return isBlockedIPv4(octetsFromGroups(g6, g7));
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return isBlockedIPv4(octetsFromGroups(g6, g7));
  }
  if (g0 === 0x2002) return isBlockedIPv4(octetsFromGroups(g1, g2));
  if ((g0 & 0xfe00) === 0xfc00) return true;
  if ((g0 & 0xffc0) === 0xfe80) return true;
  if ((g0 & 0xffc0) === 0xfec0) return true;
  if ((g0 & 0xff00) === 0xff00) return true;
  if (g0 === 0x2001 && (g1 === 0 || g1 === 0x0db8)) return true;
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) return true;
  return false;
}

export function isBlockedAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isBlockedIPv4(address.split(".").map(Number));
  if (version === 6) {
    const groups = parseIPv6(address);
    return groups === null ? true : isBlockedIPv6(groups);
  }
  return true;
}

async function defaultResolveHost(hostname: string): Promise<string[]> {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => record.address);
}

function parseHttpUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch (cause) {
    throw new SafeFetchError("invalid_url", "URL could not be parsed", { cause });
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new SafeFetchError("blocked_scheme", `Scheme ${url.protocol} is not allowed`);
  }
  if (url.username !== "" || url.password !== "") {
    throw new SafeFetchError("invalid_url", "URLs with credentials are not allowed");
  }
  if (url.port !== "" && url.port !== "80" && url.port !== "443") {
    throw new SafeFetchError("blocked_port", "Only ports 80 and 443 are allowed");
  }
  return url;
}

async function assertPublicHost(
  url: URL,
  resolveHost: (hostname: string) => Promise<string[]>,
): Promise<void> {
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (hostname === "") {
    throw new SafeFetchError("invalid_url", "URL has no host");
  }
  if (isIP(hostname) !== 0) {
    if (isBlockedAddress(hostname)) {
      throw new SafeFetchError("blocked_address", "Address is not publicly routable");
    }
    return;
  }
  let addresses: string[];
  try {
    addresses = await resolveHost(hostname);
  } catch (cause) {
    throw new SafeFetchError("network", "Host could not be resolved", { cause });
  }
  if (addresses.length === 0 || addresses.some(isBlockedAddress)) {
    throw new SafeFetchError("blocked_address", "Host resolves to a non-public address");
  }
}

function mediaType(contentType: string | null): string {
  return (contentType ?? "").split(";")[0].trim().toLowerCase();
}

async function discardBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    return;
  }
}

async function readLimited(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await discardBody(response);
    throw new SafeFetchError("too_large", "Response is larger than the size limit");
  }
  if (!response.body) {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) {
      throw new SafeFetchError("too_large", "Response is larger than the size limit");
    }
    return bytes.toString("utf8");
  }
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new SafeFetchError("too_large", "Response is larger than the size limit");
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResult> {
  const accept = options.accept ?? ["html"];
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const resolveHost = options.resolveHost ?? defaultResolveHost;
  const fetchImpl = options.fetchImpl ?? fetch;
  const allowedTypes = new Set(accept.flatMap((kind) => CONTENT_TYPES[kind]));
  const requestHeaders = {
    "User-Agent": "Mozilla/5.0 (compatible; HypeCheckBot/1.0)",
    Accept: accept.map((kind) => ACCEPT_HEADERS[kind]).join(","),
    ...options.headers,
  };

  const controller = new AbortController();
  const timeoutError = () => new SafeFetchError("timeout", `Request exceeded ${timeoutMs} ms`);
  const deadline = new Promise<never>((_, reject) => {
    controller.signal.addEventListener("abort", () => reject(timeoutError()), { once: true });
  });
  deadline.catch(() => undefined);
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const run = async (): Promise<SafeFetchResult> => {
    let current = parseHttpUrl(rawUrl);
    for (let redirects = 0; ; redirects++) {
      await assertPublicHost(current, resolveHost);
      const response = await fetchImpl(current.href, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: requestHeaders,
      });

      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get("location");
        await discardBody(response);
        if (!location) {
          throw new SafeFetchError("http_error", "Redirect without a location", {
            status: response.status,
          });
        }
        if (redirects >= maxRedirects) {
          throw new SafeFetchError("too_many_redirects", `More than ${maxRedirects} redirects`);
        }
        let next: string;
        try {
          next = new URL(location, current).href;
        } catch (cause) {
          throw new SafeFetchError("invalid_url", "Redirect location could not be parsed", {
            cause,
          });
        }
        current = parseHttpUrl(next);
        continue;
      }

      if (!response.ok) {
        await discardBody(response);
        throw new SafeFetchError("http_error", `Server responded with ${response.status}`, {
          status: response.status,
        });
      }

      const contentType = mediaType(response.headers.get("content-type"));
      if (!allowedTypes.has(contentType)) {
        await discardBody(response);
        throw new SafeFetchError(
          "bad_content_type",
          `Content type ${contentType || "(none)"} is not accepted`,
        );
      }

      const body = await readLimited(response, maxBytes);
      return { url: current.href, status: response.status, contentType, body };
    }
  };

  try {
    return await Promise.race([run(), deadline]);
  } catch (error) {
    if (error instanceof SafeFetchError) throw error;
    if (controller.signal.aborted) throw timeoutError();
    throw new SafeFetchError("network", "Request failed", { cause: error });
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
