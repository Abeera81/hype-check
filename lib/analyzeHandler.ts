import {
  analyzeRequestSchema,
  MAX_REQUEST_BODY_BYTES,
  type AnalyzeRequest,
  type FullAnalysis,
} from "@/lib/analysisSchemas";
import { mapAnalysisError } from "@/lib/analyzeErrors";
import { runAnalysis } from "@/lib/pipeline/runAnalysis";
import { clientKey, createRateLimiter, type RateLimiter } from "@/lib/rateLimit";

export type AnalyzeHandlerDeps = {
  run?: (input: AnalyzeRequest) => Promise<FullAnalysis>;
  limiter?: RateLimiter;
};

const sharedLimiter = createRateLimiter();

function json(status: number, payload: unknown, headers: Record<string, string> = {}): Response {
  return Response.json(payload, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

function failure(status: number, code: string, message: string, headers: Record<string, string> = {}) {
  return json(status, { error: { code, message } }, headers);
}

export async function handleAnalyze(
  request: Request,
  deps: AnalyzeHandlerDeps = {},
): Promise<Response> {
  const limiter = deps.limiter ?? sharedLimiter;
  const verdict = limiter.check(clientKey(request.headers));
  if (!verdict.allowed) {
    return failure(429, "rate_limited", "Too many requests. Wait a moment and try again.", {
      "Retry-After": String(verdict.retryAfterSeconds),
    });
  }

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_REQUEST_BODY_BYTES) {
    return failure(413, "body_too_large", "That request is too large.");
  }

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return failure(400, "invalid_request", "The request body could not be read.");
  }
  if (Buffer.byteLength(raw) > MAX_REQUEST_BODY_BYTES) {
    return failure(413, "body_too_large", "That request is too large.");
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(raw);
  } catch {
    return failure(400, "invalid_request", "The request body must be JSON.");
  }

  const validation = analyzeRequestSchema.safeParse(parsedBody);
  if (!validation.success) {
    const first = validation.error.issues[0];
    const field = first?.path.join(".") || "request";
    return failure(400, "invalid_request", `${field}: ${first?.message ?? "invalid"}`);
  }

  try {
    const run = deps.run ?? ((input: AnalyzeRequest) => runAnalysis(input));
    const result = await run(validation.data);
    return json(200, result);
  } catch (error) {
    const mapped = mapAnalysisError(error);
    console.error(
      `analyze failed: ${error instanceof Error ? error.name : "unknown"} -> ${mapped.body.error.code}`,
    );
    return json(mapped.status, mapped.body);
  }
}
