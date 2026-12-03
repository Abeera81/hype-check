import {
  analyzeRequestSchema,
  MAX_REQUEST_BODY_BYTES,
  type AnalyzeRequest,
  type FullAnalysis,
  type StreamEvent,
} from "@/lib/analysisSchemas";
import { mapAnalysisError } from "@/lib/analyzeErrors";
import { runAnalysis, type ProgressEvent } from "@/lib/pipeline/runAnalysis";
import {
  clientKey,
  createConcurrencyGate,
  createRateLimiter,
  type ConcurrencyGate,
  type RateLimiter,
} from "@/lib/rateLimit";

export type AnalyzeHandlerDeps = {
  run?: (input: AnalyzeRequest, onProgress?: (event: ProgressEvent) => void) => Promise<FullAnalysis>;
  limiter?: RateLimiter;
  gate?: ConcurrencyGate;
};

const sharedLimiter = createRateLimiter();
const sharedGate = createConcurrencyGate();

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

  const { stream, ...input } = validation.data;
  const run =
    deps.run ??
    ((request: AnalyzeRequest, onProgress?: (event: ProgressEvent) => void) =>
      runAnalysis(request, { onProgress }));

  const release = (deps.gate ?? sharedGate).tryAcquire();
  if (!release) {
    return failure(503, "busy", "The service is busy with other analyses. Try again in a moment.", {
      "Retry-After": "5",
    });
  }

  if (stream) return streamAnalysis(input, run, release);

  try {
    const result = await run(input);
    return json(200, result);
  } catch (error) {
    const mapped = mapAnalysisError(error);
    console.error(
      `analyze failed: ${error instanceof Error ? error.name : "unknown"} -> ${mapped.body.error.code}`,
    );
    return json(mapped.status, mapped.body);
  } finally {
    release();
  }
}

const encoder = new TextEncoder();

function streamAnalysis(
  input: AnalyzeRequest,
  run: NonNullable<AnalyzeHandlerDeps["run"]>,
  release: () => void,
): Response {
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (event: StreamEvent) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}
`));
      };
      try {
        const result = await run(input, (event) => send({ type: "stage", ...event }));
        send({ type: "result", data: result });
      } catch (error) {
        const mapped = mapAnalysisError(error);
        console.error(
          `analyze failed: ${error instanceof Error ? error.name : "unknown"} -> ${mapped.body.error.code}`,
        );
        send({ type: "error", ...mapped.body.error });
      } finally {
        closed = true;
        release();
        controller.close();
      }
    },
  });
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
