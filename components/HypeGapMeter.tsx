import type { Strength } from "@/lib/schemas";
import { STRENGTH_STEPS } from "@/lib/ui/strength";

export type MeterMarker = { strength: Strength; name: string };

export type MeterTone = "exaggerates" | "matches" | "downplays" | "neutral";

const SPAN_CLASS: Record<MeterTone, string> = {
  exaggerates: "gap-span-exag",
  matches: "gap-span-match",
  downplays: "gap-span-down",
  neutral: "gap-span-match",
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
  const showSpan = top && bottom && top.strength !== bottom.strength;
  const low = top && bottom ? Math.min(top.strength, bottom.strength) : 0;
  const steps = top && bottom ? Math.abs(top.strength - bottom.strength) : 0;

  return (
    <div data-testid="hype-gap-meter" className="w-full select-none">
      <div role="img" aria-label={describeMeter(top, bottom)} className="relative h-[112px] w-full">
        <div className="absolute left-[12.5%] right-[12.5%] top-[55px] h-px bg-ink" aria-hidden="true" />
        {STRENGTH_STEPS.map((step) => (
          <span
            key={step.value}
            aria-hidden="true"
            className="absolute top-[50px] h-[11px] w-px -translate-x-1/2 bg-ink"
            style={{ left: center(step.value) }}
          />
        ))}
        {showSpan ? (
          <span
            aria-hidden="true"
            data-testid="gap-span"
            className={`absolute top-[48px] h-[15px] ${SPAN_CLASS[tone]}`}
            style={{ left: center(low as Strength), width: `${steps * 25}%` }}
          />
        ) : null}
        {top ? (
          <div
            aria-hidden="true"
            className="absolute top-0 flex -translate-x-1/2 flex-col items-center"
            style={{ left: center(top.strength) }}
          >
            <span className="label-mono text-[10px] font-medium tracking-[0.15em] text-ink">{top.name}</span>
            <span data-testid="marker-top" className="mt-1 block h-[16px] w-[16px] bg-ink" />
            <span className="block h-[12px] w-px bg-ink" />
          </div>
        ) : null}
        {bottom ? (
          <div
            aria-hidden="true"
            className="absolute bottom-0 flex -translate-x-1/2 flex-col items-center"
            style={{ left: center(bottom.strength) }}
          >
            <span className="block h-[12px] w-px bg-ink" />
            <span
              data-testid="marker-bottom"
              className="mb-1 block h-[14px] w-[14px] rotate-45 border-2 border-ink bg-card"
            />
            <span className="label-mono text-[10px] font-medium tracking-[0.15em] text-ink">{bottom.name}</span>
          </div>
        ) : null}
      </div>
      <div aria-hidden="true" className="label-mono grid grid-cols-4 text-center text-[10px] tracking-[0.1em] sm:text-[11px]">
        {STRENGTH_STEPS.map((step) => {
          const active = top?.strength === step.value || bottom?.strength === step.value;
          return (
            <span key={step.value} className={active ? "font-medium text-ink" : "text-muted"}>
              {step.short}
            </span>
          );
        })}
      </div>
    </div>
  );
}
