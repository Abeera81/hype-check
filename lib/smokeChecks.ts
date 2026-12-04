export type ChunkArrival = { atMs: number; bytes: number };

export type StreamShape = {
  chunks: number;
  firstChunkMs: number | null;
  lastChunkMs: number | null;
  spreadMs: number;
  arrivesInChunks: boolean;
};

export const MIN_STREAM_CHUNKS = 3;
export const MIN_STREAM_SPREAD_MS = 1500;

export function describeStream(arrivals: ChunkArrival[]): StreamShape {
  if (arrivals.length === 0) {
    return { chunks: 0, firstChunkMs: null, lastChunkMs: null, spreadMs: 0, arrivesInChunks: false };
  }
  const first = arrivals[0].atMs;
  const last = arrivals[arrivals.length - 1].atMs;
  const spreadMs = last - first;
  return {
    chunks: arrivals.length,
    firstChunkMs: first,
    lastChunkMs: last,
    spreadMs,
    arrivesInChunks: arrivals.length >= MIN_STREAM_CHUNKS && spreadMs >= MIN_STREAM_SPREAD_MS,
  };
}

export const REQUIRED_HEADERS: Array<{ name: string; test: (value: string) => boolean; describe: string }> = [
  { name: "x-content-type-options", test: (value) => value.toLowerCase() === "nosniff", describe: "nosniff" },
  {
    name: "referrer-policy",
    test: (value) => value === "strict-origin-when-cross-origin",
    describe: "strict-origin-when-cross-origin",
  },
  { name: "x-frame-options", test: (value) => value.toUpperCase() === "DENY", describe: "DENY" },
  { name: "permissions-policy", test: (value) => value.includes("camera=()"), describe: "camera=() and the rest" },
];

export function checkSecurityHeaders(headers: Headers): { name: string; ok: boolean; detail: string }[] {
  const results = REQUIRED_HEADERS.map((rule) => {
    const value = headers.get(rule.name);
    return {
      name: rule.name,
      ok: value !== null && rule.test(value),
      detail: value === null ? "missing" : `expected ${rule.describe}`,
    };
  });
  const powered = headers.get("x-powered-by");
  results.push({ name: "x-powered-by", ok: powered === null, detail: powered === null ? "absent" : "should be absent" });
  return results;
}

export function normalizeBaseUrl(raw: string): string {
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("The deployment URL must be http or https");
  return `${url.protocol}//${url.host}`;
}
