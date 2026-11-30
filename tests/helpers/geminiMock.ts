import { vi } from "vitest";
import type { GeminiClient, GeminiRequest } from "@/lib/gemini";

export const TEST_ENV = {
  GEMINI_API_KEY: "test-key-not-real",
  GEMINI_MODEL_MAIN: "test-main-model",
  GEMINI_MODEL_LITE: "test-lite-model",
};

export type ScriptStep = string | object | Error | ((request: GeminiRequest) => string | object);

export function scriptedClient(steps: ScriptStep[]) {
  const requests: GeminiRequest[] = [];
  let position = 0;
  const generate = vi.fn(async (request: GeminiRequest): Promise<string> => {
    requests.push(request);
    const step = steps[Math.min(position, steps.length - 1)];
    position += 1;
    if (step instanceof Error) throw step;
    const value = typeof step === "function" ? step(request) : step;
    return typeof value === "string" ? value : JSON.stringify(value);
  });
  const client: GeminiClient = { generate };
  return { client, generate, requests };
}

export function httpError(status: number): Error & { status: number } {
  return Object.assign(new Error(`HTTP ${status}`), { status });
}

export function apiError(status: number, message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

export const noSleep = async () => undefined;

export function deps(client: GeminiClient, sleep: (ms: number) => Promise<void> = noSleep) {
  return { client, env: TEST_ENV, sleep };
}
