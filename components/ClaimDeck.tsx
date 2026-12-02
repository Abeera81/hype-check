"use client";

import { useState, useSyncExternalStore } from "react";
import type { AnalysisClaim, ExtendedFlag } from "@/lib/analysisSchemas";
import { ClaimCard } from "./ClaimCard";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void): () => void {
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function reducedMotionSnapshot(): boolean {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function ClaimDeck({
  claims,
  flagsByClaim,
}: {
  claims: AnalysisClaim[];
  flagsByClaim: Record<string, ExtendedFlag[]>;
}) {
  const prefersReducedMotion = useSyncExternalStore(subscribeReducedMotion, reducedMotionSnapshot, () => false);
  const [chosenMode, setChosenMode] = useState<"deck" | "list" | null>(null);
  const [active, setActive] = useState(0);
  const mode = chosenMode ?? (prefersReducedMotion ? "list" : "deck");
  const total = claims.length;

  if (total === 0) return null;

  const go = (next: number) => setActive(Math.min(total - 1, Math.max(0, next)));

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label="Claims"
      data-testid="claim-deck"
      data-mode={mode}
      onKeyDown={(event) => {
        if (mode !== "deck") return;
        const target = event.target as HTMLElement;
        if (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.tagName === "SELECT") return;
        if (event.key === "ArrowRight") {
          event.preventDefault();
          go(active + 1);
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          go(active - 1);
        }
      }}
    >
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
        {mode === "deck" ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => go(active - 1)}
              disabled={active === 0}
              aria-label="Previous claim"
              className="label-mono record px-3 py-2 font-medium disabled:opacity-40"
            >
              ← Prev
            </button>
            <button
              type="button"
              onClick={() => go(active + 1)}
              disabled={active === total - 1}
              aria-label="Next claim"
              className="label-mono record px-3 py-2 font-medium disabled:opacity-40"
            >
              Next →
            </button>
            <div role="group" aria-label="Pick a claim" className="flex flex-wrap gap-1">
              {claims.map((claim, index) => (
                <button
                  key={claim.id}
                  type="button"
                  aria-label={`Claim ${index + 1} of ${total}`}
                  aria-current={index === active ? "true" : undefined}
                  onClick={() => go(index)}
                  className={`label-mono border border-ink px-2 py-2 font-medium ${
                    index === active ? "bg-ink text-card" : "bg-card text-ink"
                  }`}
                >
                  {pad(index + 1)}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="label-mono text-ink">All {total} claims, biggest gap first</p>
        )}
        <button
          type="button"
          aria-pressed={mode === "list"}
          onClick={() => setChosenMode(mode === "list" ? "deck" : "list")}
          className={`label-mono border border-ink px-3 py-2 font-medium ${
            mode === "list" ? "bg-gold text-ink" : "bg-card text-ink"
          }`}
        >
          All claims
        </button>
      </div>

      <div className={mode === "deck" ? "" : "space-y-6"} aria-live={mode === "deck" ? "polite" : undefined}>
        {claims.map((claim, index) => (
          <div key={claim.id} className="claim-slot" hidden={mode === "deck" && index !== active}>
            <ClaimCard
              claim={claim}
              flags={flagsByClaim[claim.id] ?? []}
              position={index + 1}
              total={total}
              variant={mode === "deck" ? "deck" : "list"}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
