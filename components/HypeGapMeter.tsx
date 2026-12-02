import type { Strength } from "@/lib/schemas";
import { STRENGTH_STEPS } from "@/lib/ui/strength";

export type MeterMarker = { strength: Strength; name: string };

export type MeterTone = "exaggerates" | "matches" | "downplays" | "neutral";

const SPAN_CLASS: Record<MeterTone, string> = {
  exaggerates: "gap-span-exag",
  matches: "gap-span-match",
  downplays: "gap-span-down",
  neutral: "",
};

const MARKER_COLOR: Record<MeterTone, string> = {
  exaggerates: "var(--exag-ink)",
  matches: "var(--match-ink)",
  downplays: "var(--down-ink)",
  neutral: "var(--neutral-ink)",
};

function center(strength: Strength): string {
  return `${(strength + 0.5) * 25}%`;
}

export function describeMeter(top?: MeterMarker, bottom?: MeterMarker): string {
  const parts: string[] = [];
  if (top) parts.push(`${top.name} says ${STRENGTH_STEPS[top.strength].name}`);
  if (bottom) parts.push(`${bottom.name} supports ${STRENGTH_STEPS[bottom.strength].name}`);
  if (top && bottom) {
    const steps = Math.abs(top.strength - bottom.strength);
    parts.push(steps === 0 ? "no gap" : `gap of ${steps} ${steps === 1 ? "step" : "steps"}`);
  }
  return parts.join("; ");
}

export function HypeGapMeter({
  top,
  bottom,
  tone,
}: {
  top?: MeterMarker;
  bottom?: MeterMarker;
  tone: MeterTone;
}) {
  const color = MARKER_COLOR[tone];
  const showSpan = top && bottom && top.strength !== bottom.strength;
  const low = top && bottom ? Math.min(top.strength, bottom.strength) : 0;
  const steps = top && bottom ? Math.abs(top.strength - bottom.strength) : 0;

  return (
    <div data-testid="hype-gap-meter" className="w-full select-none">
      <div role="img" aria-label={describeMeter(top, bottom)} className="relative h-[104px] w-full">
        <div className="absolute left-[12.5%] right-[12.5%] top-[51px] h-[2px] bg-neutral-line" aria-hidden="true" />
        {STRENGTH_STEPS.map((step) => (
          <span
            key={step.value}
            aria-hidden="true"
            className="absolute top-[47px] h-[10px] w-[10px] -translate-x-1/2 rounded-full border-2 border-neutral-line bg-paper"
            style={{ left: center(step.value) }}
          />
        ))}
        {showSpan ? (
          <span
            aria-hidden="true"
            data-testid="gap-span"
            className={`absolute top-[45px] h-[14px] rounded-sm ${SPAN_CLASS[tone]}`}
            style={{ left: center(low as Strength), width: `${steps * 25}%` }}
          />
        ) : null}
        {top ? (
          <div
            aria-hidden="true"
            className="absolute top-0 flex -translate-x-1/2 flex-col items-center"
            style={{ left: center(top.strength) }}
          >
            <span className="text-[11px] font-bold uppercase tracking-wide" style={{ color }}>
              {top.name}
            </span>
            <span
              data-testid="marker-top"
              className="mt-1 block h-[16px] w-[16px] rounded-full border-2"
              style={{ background: color, borderColor: "var(--ink)" }}
            />
            <span className="block h-[10px] w-px" style={{ background: color }} />
          </div>
        ) : null}
        {bottom ? (
          <div
            aria-hidden="true"
            className="absolute bottom-0 flex -translate-x-1/2 flex-col items-center"
            style={{ left: center(bottom.strength) }}
          >
            <span className="block h-[10px] w-px" style={{ background: color }} />
            <span
              data-testid="marker-bottom"
              className="mb-1 block h-[14px] w-[14px] rotate-45 border-2 bg-paper"
              style={{ borderColor: color }}
            />
            <span className="text-[11px] font-bold uppercase tracking-wide" style={{ color }}>
              {bottom.name}
            </span>
          </div>
        ) : null}
      </div>
      <div aria-hidden="true" className="grid grid-cols-4 text-center text-xs text-muted sm:text-sm">
        {STRENGTH_STEPS.map((step) => {
          const active = top?.strength === step.value || bottom?.strength === step.value;
          return (
            <span key={step.value} className={active ? "font-bold text-ink" : ""}>
              {step.short}
            </span>
          );
        })}
      </div>
    </div>
  );
}
