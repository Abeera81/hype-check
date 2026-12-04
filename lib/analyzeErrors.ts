import { GeminiError } from "@/lib/gemini";
import { IngestError } from "@/lib/pipeline/ingestArticle";
import { ResolvePaperError } from "@/lib/pipeline/resolvePaper";

export const BLOCKED_SITE_MESSAGE =
  "We could not read that page: the site refused the request or took too long to answer. Open the article in your browser, select the article text, copy it and paste it into the box below. A pasted article has no study link, so also fill in the study field with the paper's DOI or link.";

export type ApiErrorBody = {
  error: {
    code: string;
    message: string;
    candidates?: Array<{ kind: string; value: string; source: string }>;
  };
};

export type MappedError = { status: number; body: ApiErrorBody };

function body(code: string, message: string, candidates?: ApiErrorBody["error"]["candidates"]): ApiErrorBody {
  return { error: { code, message, ...(candidates ? { candidates } : {}) } };
}

export function mapAnalysisError(error: unknown): MappedError {
  if (error instanceof IngestError) {
    if (error.code === "fetch_blocked") {
      return {
        status: 422,
        body: body(
          "fetch_blocked",
          BLOCKED_SITE_MESSAGE,
        ),
      };
    }
    return { status: 400, body: body("no_text", "The article text is empty. Paste the article text.") };
  }

  if (error instanceof ResolvePaperError) {
    const candidates = error.candidates.map(({ kind, value, source }) => ({ kind, value, source }));
    if (error.code === "no_identifier") {
      return {
        status: 422,
        body: body(
          "no_identifier",
          "We could not find a study link in the article. Paste the study's DOI or PubMed ID, or paste its abstract.",
        ),
      };
    }
    if (error.code === "not_found") {
      return {
        status: 404,
        body: body(
          "not_found",
          "No matching study was found. Try another study option, or paste the DOI, PubMed ID or abstract.",
          candidates,
        ),
      };
    }
    if (error.code === "no_text") {
      return {
        status: 422,
        body: body("no_text", "That study has no readable text. Paste its abstract instead.", candidates),
      };
    }
    return {
      status: 502,
      body: body(
        "lookup_failed",
        "The paper databases could not be reached. Try again, or paste the study's abstract.",
        candidates,
      ),
    };
  }

  if (error instanceof GeminiError) {
    if (error.code === "quota_exhausted") {
      return {
        status: 429,
        body: body(
          "quota_exhausted",
          "The AI quota is used up for now. Try again later, or open one of the demo examples, which work without it.",
        ),
      };
    }
    if (error.code === "config_missing") {
      return { status: 500, body: body("not_configured", "The server is not configured for analysis.") };
    }
    if (error.code === "ai_unavailable") {
      return {
        status: 503,
        body: body("ai_unavailable", "The AI service is busy right now. Try again in a minute."),
      };
    }
    return {
      status: 502,
      body: body("invalid_output", "The AI returned an unusable answer. Try again."),
    };
  }

  return { status: 500, body: body("internal_error", "Something went wrong on our side. Try again.") };
}
