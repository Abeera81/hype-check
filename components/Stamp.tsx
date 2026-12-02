import { useId } from "react";

export function Stamp() {
  const id = useId();
  const pathId = `${id}-ring`;
  return (
    <svg
      viewBox="0 0 120 120"
      role="img"
      aria-label="Evidence, not verdicts"
      className="h-24 w-24 shrink-0 text-red-ink md:h-28 md:w-28"
    >
      <defs>
        <path id={pathId} d="M60,60 m-44,0 a44,44 0 1,1 88,0 a44,44 0 1,1 -88,0" />
      </defs>
      <circle cx="60" cy="60" r="56" fill="none" stroke="currentColor" strokeWidth="3" />
      <circle cx="60" cy="60" r="30" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <text
        fill="currentColor"
        fontSize="11"
        style={{ fontFamily: "var(--font-mono), monospace", fontWeight: 500 }}
      >
        <textPath href={`#${pathId}`} startOffset="0" textLength="268" lengthAdjust="spacing">
          EVIDENCE · NOT VERDICTS ·
        </textPath>
      </text>
      <text
        x="60"
        y="66"
        textAnchor="middle"
        fill="currentColor"
        fontSize="20"
        style={{ fontFamily: "var(--font-display), sans-serif", fontWeight: 700 }}
      >
        H·C
      </text>
    </svg>
  );
}
