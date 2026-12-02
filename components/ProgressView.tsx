import { formatSeconds, STAGE_NAMES, STAGE_ORDER, type StageState } from "@/lib/ui/stages";

const STATUS_WORDS = { pending: "Waiting", running: "Working", done: "Done", error: "Could not finish" } as const;

function Icon({ status }: { status: StageState[keyof StageState]["status"] }) {
  if (status === "running") {
    return (
      <svg className="spinner h-5 w-5" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
        <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  }
  const symbol = status === "done" ? "✓" : status === "error" ? "!" : "○";
  return (
    <span aria-hidden="true" className="inline-block w-5 text-center font-bold">
      {symbol}
    </span>
  );
}

export function ProgressView({ stages, summary }: { stages: StageState; summary: string }) {
  return (
    <div className="space-y-4">
      <p className="rounded border border-rule bg-raised px-3 py-2 text-sm">
        <span className="font-semibold">Checking: </span>
        {summary}
      </p>
      <ol aria-live="polite" aria-label="Progress" className="space-y-2">
        {STAGE_ORDER.map((stage) => {
          const { status, ms } = stages[stage];
          return (
            <li
              key={stage}
              data-stage={stage}
              data-status={status}
              className={`flex items-center gap-3 ${status === "pending" ? "text-muted" : ""} ${
                status === "error" ? "text-exag-ink" : ""
              }`}
            >
              <Icon status={status} />
              <span className="flex-1">{STAGE_NAMES[stage]}</span>
              <span className="text-sm">
                {STATUS_WORDS[status]}
                {status === "done" || status === "error" ? (ms !== undefined ? ` · ${formatSeconds(ms)}` : "") : ""}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
