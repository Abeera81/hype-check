"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import {
  fullAnalysisSchema,
  type AnalysisClaim,
  type AnalyzeRequest,
  type ExtendedFlag,
  type FullAnalysis,
} from "@/lib/analysisSchemas";
import { summarizeClaims } from "@/lib/ui/claims";
import { createNdjsonParser } from "@/lib/ui/ndjson";
import { classifyPaperField } from "@/lib/ui/paperField";
import { applyStageEvent, initialStages, type StageState } from "@/lib/ui/stages";
import type { ExampleSummary } from "@/lib/demo";
import { ClaimCard } from "./ClaimCard";
import { InputForm, type FormState } from "./InputForm";
import { Masthead } from "./Masthead";
import { ProgressView } from "./ProgressView";
import { ResultsView } from "./ResultsView";
import { Footer } from "./Sections";

type Notice = {
  message: string;
  candidates?: Array<{ kind: string; value: string }>;
  showExample?: boolean;
};

const EMPTY_FORM: FormState = { tab: "url", url: "", text: "", paper: "", paperOpen: false };

function summarizeRequest(request: AnalyzeRequest): string {
  if (request.articleUrl) return request.articleUrl;
  const length = request.articleText?.length ?? 0;
  return `pasted article text (${length.toLocaleString("en-US")} characters)`;
}

export type PreviewCard = { claim: AnalysisClaim; flags: ExtendedFlag[]; total: number; synthetic: boolean };

export function Analyzer({
  preview,
  examples = [],
}: {
  preview?: PreviewCard | null;
  examples?: ExampleSummary[];
}) {
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [phase, setPhase] = useState<"input" | "running" | "results">("input");
  const [stages, setStages] = useState<StageState>(initialStages);
  const [result, setResult] = useState<FullAnalysis | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [copied, setCopied] = useState(false);
  const [lastRequest, setLastRequest] = useState<AnalyzeRequest | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const showError = (code: string, message: string, candidates?: Notice["candidates"]) => {
    setPhase("input");
    if (code === "fetch_blocked") {
      setForm((current) => ({ ...current, tab: "text", paperOpen: true }));
      setNotice({ message: `${message} We switched you to the paste tab and opened the study field.` });
      return;
    }
    if (code === "no_identifier" || code === "not_found" || code === "no_text") {
      setForm((current) => ({ ...current, paperOpen: true }));
      setNotice({ message, candidates });
      return;
    }
    const wantsExample = ["quota_exhausted", "rate_limited", "ai_unavailable", "not_configured"].includes(code);
    setNotice({ message, showExample: wantsExample });
  };

  const analyze = async (request: AnalyzeRequest) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLastRequest(request);
    setNotice(null);
    setResult(null);
    setStages(initialStages());
    setPhase("running");

    let response: Response;
    try {
      response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...request, stream: true }),
        signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) return;
      showError("network", "We could not reach the server. Check your connection and try again.");
      return;
    }

    if (!response.ok || !response.body) {
      let code = "internal_error";
      let message = "Something went wrong. Try again.";
      try {
        const body = (await response.json()) as { error?: { code?: string; message?: string } };
        code = body.error?.code ?? code;
        message = body.error?.message ?? message;
      } catch {
        message = "Something went wrong. Try again.";
      }
      showError(code, message);
      return;
    }

    const parse = createNdjsonParser();
    const decoder = new TextDecoder();
    const reader = response.body.getReader();
    let finished = false;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        for (const event of parse(decoder.decode(value, { stream: true }))) {
          if (event.type === "stage") {
            setStages((current) => applyStageEvent(current, event));
          } else if (event.type === "result") {
            const parsed = fullAnalysisSchema.safeParse(event.data);
            finished = true;
            if (parsed.success) {
              setResult(parsed.data);
              setPhase("results");
            } else {
              showError("invalid_output", "The analysis came back in an unexpected shape. Try again.");
            }
          } else {
            finished = true;
            showError(event.code, event.message, event.candidates);
          }
        }
      }
    } catch {
      if (controller.signal.aborted) return;
    }
    if (!finished && !controller.signal.aborted) {
      showError("interrupted", "The connection ended before the analysis finished. Try again.");
    }
  };

  const submit = () => {
    const request: AnalyzeRequest =
      form.tab === "url"
        ? { articleUrl: form.url.trim(), ...classifyPaperField(form.paper) }
        : { articleText: form.text, ...classifyPaperField(form.paper) };
    void analyze(request);
  };

  const pickCandidate = (index: number) => {
    if (!lastRequest) return;
    const { articleUrl, articleText } = lastRequest;
    void analyze({ ...(articleUrl ? { articleUrl } : { articleText }), candidateIndex: index });
  };

  const useStudy = (paperId: string) => {
    if (!lastRequest) return;
    const { articleUrl, articleText } = lastRequest;
    void analyze({ ...(articleUrl ? { articleUrl } : { articleText }), paperId });
  };

  const reset = () => {
    abortRef.current?.abort();
    setPhase("input");
    setResult(null);
    setNotice(null);
  };

  const copySummary = async () => {
    if (!result) return;
    const lines = [summarizeClaims(result.claims)];
    if (result.calibratedHeadline) lines.push(`What the study supports: ${result.calibratedHeadline.text}`);
    lines.push("Checked with Hype Check.");
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  if (phase === "results" && result) {
    return (
      <ResultsView
        result={result}
        onUseStudy={useStudy}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={copySummary} className="rounded border border-ink px-4 py-2 font-semibold">
              Copy summary
            </button>
            <button type="button" onClick={reset} className="rounded border border-neutral-line px-4 py-2 font-semibold">
              Check another article
            </button>
            <span role="status" className="text-sm text-ink">
              {copied ? "Summary copied." : ""}
            </span>
          </div>
        }
      />
    );
  }

  return (
    <>
      <Masthead />
      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl space-y-8 px-4 py-8 focus:outline-none md:px-6 md:py-12">
        <div className="max-w-3xl space-y-3">
          <p className="label-mono text-ink">Record · New check</p>
          <h1 className="text-5xl leading-[0.95] md:text-7xl">See where the headline outruns the science.</h1>
          <p className="text-lg">
            Paste a science news article. We find the study it cites and show, claim by claim, where the wording goes
            beyond the evidence, with the exact quotes from both.
          </p>
        </div>

        {notice ? (
          <div role="alert" data-testid="notice" className="border-2 border-red-ink bg-card p-4 text-red-ink">
            <p className="font-semibold">{notice.message}</p>
            {notice.showExample ? (
              <p className="mt-1">
                <Link href={`/examples/${examples[0]?.slug ?? "coffee"}`} className="underline underline-offset-4">
                  Open an example
                </Link>{" "}
                to see how results look.
              </p>
            ) : null}
            {notice.candidates && notice.candidates.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {notice.candidates.map((candidate, index) => (
                  <button
                    key={`${candidate.kind}-${candidate.value}`}
                    type="button"
                    onClick={() => pickCandidate(index)}
                    className="label-mono border border-red-ink bg-card px-3 py-1 font-medium"
                  >
                    Try {candidate.kind.toUpperCase()}: {candidate.value}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {phase === "running" && lastRequest ? (
          <div className="max-w-3xl">
            <ProgressView stages={stages} summary={summarizeRequest(lastRequest)} />
          </div>
        ) : (
          <div className="grid items-start gap-8 md:grid-cols-2">
            <div className="space-y-4">
              <InputForm form={form} onChange={setForm} onSubmit={submit} />
              <div className="flex flex-wrap items-center gap-2">
                <span className="label-mono text-ink">Try an example</span>
                {examples.map((example, index) => (
                  <Link
                    key={example.slug}
                    href={`/examples/${example.slug}`}
                    className="label-mono border border-ink bg-card px-3 py-2 font-medium underline-offset-4 hover:underline"
                  >
                    {String(index + 1).padStart(2, "0")} · {example.label}
                    {example.synthetic ? " · synthetic" : ""}
                  </Link>
                ))}
              </div>
              <p className="label-mono text-ink">Uses Google&apos;s free Gemini API; only paste public content.</p>
            </div>
            {preview ? (
              <section aria-label="Example result card" className="space-y-3" data-testid="home-preview">
                <p className="label-mono text-ink">{preview.synthetic ? "Example result card · synthetic" : "Example result card"}</p>
                <ClaimCard
                  claim={preview.claim}
                  flags={preview.flags}
                  position={1}
                  total={preview.total}
                  variant="list"
                />
              </section>
            ) : null}
          </div>
        )}
      </main>
      <Footer />
    </>
  );
}
