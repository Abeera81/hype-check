import { GeminiError, type GeminiClient } from "@/lib/gemini";

export type ThrottleOptions = {
  delayMs: number;
  maxRequests: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

export type ThrottleStats = { requests: number; refused: number };

export function createThrottledClient(inner: GeminiClient, options: ThrottleOptions) {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;
  const stats: ThrottleStats = { requests: 0, refused: 0 };
  let lastStartedAt = Number.NEGATIVE_INFINITY;

  const client: GeminiClient = {
    async generate(request) {
      if (stats.requests >= options.maxRequests) {
        stats.refused += 1;
        throw new GeminiError(
          "ai_unavailable",
          `Request cap of ${options.maxRequests} reached; resume the run with a higher --max-requests`,
        );
      }
      const wait = lastStartedAt + options.delayMs - now();
      if (wait > 0) await sleep(wait);
      lastStartedAt = now();
      stats.requests += 1;
      return inner.generate(request);
    },
  };
  return { client, stats };
}
