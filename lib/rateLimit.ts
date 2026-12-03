export type RateLimiter = {
  check(key: string): { allowed: boolean; retryAfterSeconds: number };
};

export const DEFAULT_LIMIT = 10;
export const DEFAULT_WINDOW_MS = 60000;
const MAX_TRACKED_KEYS = 5000;

export function createRateLimiter(
  options: { limit?: number; windowMs?: number; now?: () => number } = {},
): RateLimiter {
  const limit = options.limit ?? DEFAULT_LIMIT;
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const now = options.now ?? Date.now;
  const hits = new Map<string, number[]>();

  const prune = (current: number) => {
    for (const [key, times] of hits) {
      const fresh = times.filter((time) => current - time < windowMs);
      if (fresh.length === 0) hits.delete(key);
      else hits.set(key, fresh);
    }
  };

  return {
    check(key) {
      const current = now();
      if (hits.size > MAX_TRACKED_KEYS) prune(current);
      const times = (hits.get(key) ?? []).filter((time) => current - time < windowMs);
      if (times.length >= limit) {
        hits.set(key, times);
        const retryAfterMs = windowMs - (current - times[0]);
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
      }
      times.push(current);
      hits.set(key, times);
      return { allowed: true, retryAfterSeconds: 0 };
    },
  };
}

export function clientKey(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "unknown";
}

export const MAX_CONCURRENT_ANALYSES = 3;

export type ConcurrencyGate = {
  tryAcquire(): (() => void) | null;
  active(): number;
};

export function createConcurrencyGate(max: number = MAX_CONCURRENT_ANALYSES): ConcurrencyGate {
  let running = 0;
  return {
    tryAcquire() {
      if (running >= max) return null;
      running += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        running -= 1;
      };
    },
    active() {
      return running;
    },
  };
}
