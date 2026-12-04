"use client";

import { useState } from "react";
import type { AnalysisClaim, ExtendedFlag } from "@/lib/analysisSchemas";
import { gapSize, isWeakMatch, LABEL_WORDS, WEAK_MATCH_NOTE } from "@/lib/ui/claims";
import { FlagList } from "./FlagList";
import { Highlighted } from "./Highlighted";
import { HypeGapMeter, type MeterTone } from "./HypeGapMeter";
import { LABEL_WORD_COLOR } from "./LabelPill";

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function ClaimCard({
  claim,
  flags,
  position,
  total,
  variant = "list",
}: {
  claim: AnalysisClaim;
  flags: ExtendedFlag[];
  position: number;
  total: number;
  variant?: "deck" | "list";
}) {
  const [side, setSide] = useState<"article" | "paper">("article");
  const tone: MeterTone =
    claim.label === "exaggerates" || claim.label === "matches" || claim.label === "downplays"
      ? claim.label
      : "neutral";
  const hasMeter = claim.articleStrength !== null && claim.paperStrength !== null;
  const gap = Math.abs(gapSize(claim));

  return (
    <article
      data-testid="claim-card"
      data-label={claim.label}
      className={`${variant === "deck" ? "deck-card" : "list-card"} p-4 md:p-6`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="label-mono text-muted">
            Claim <span className="font-medium text-red-ink">{pad(position)}</span> / {pad(total)}
          </p>
          {claim.label === "exaggerates" ? (
            <span className="stamp-badge mt-2" data-testid="label-word">
              {LABEL_WORDS[claim.label]}
            </span>
          ) : (
            <p
              data-testid="label-word"
              className={`font-display mt-1 text-4xl md:text-5xl ${LABEL_WORD_COLOR[claim.label]}`}
            >
              {LABEL_WORDS[claim.label]}
            </p>
          )}
        </div>
        {hasMeter && gap !== 0 ? (
          <p className="label-mono text-muted">
            Gap · {gap} {gap === 1 ? "step" : "steps"}
          </p>
        ) : null}
      </div>

      <div
        role="group"
        aria-label="Choose which side to read"
        className="label-mono mt-4 grid grid-cols-2 border border-ink md:hidden"
      >
        <button
          type="button"
          aria-pressed={side === "article"}
          onClick={() => setSide("article")}
          className={`px-3 py-2 font-medium ${side === "article" ? "bg-ink text-card" : "bg-card text-ink"}`}
        >
          Article
        </button>
        <button
          type="button"
          aria-pressed={side === "paper"}
          onClick={() => setSide("paper")}
          className={`px-3 py-2 font-medium ${side === "paper" ? "bg-gold text-ink" : "bg-card text-ink"}`}
        >
          Paper
        </button>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2 md:gap-8">
        <section aria-label="The article said" className={side === "article" ? "" : "hidden md:block"}>
          <h3 className="label-mono font-medium text-muted">The article said</h3>
          <blockquote className="mt-2 text-xl leading-snug">
            <Highlighted text={claim.articleSentence.text} words={claim.highlight.article} tone="article" />
          </blockquote>
        </section>
        <section
          aria-label="The paper found"
          className={`md:border-l md:border-ink md:pl-8 ${side === "paper" ? "" : "hidden md:block"}`}
        >
          <h3 className="label-mono font-medium text-muted">The paper found</h3>
          {claim.paperSentence ? (
            <blockquote className="mt-2 text-xl leading-snug">
              <Highlighted text={claim.paperSentence.text} words={claim.highlight.paper} tone="paper" />
              {claim.paperSentence.section ? (
                <span className="label-mono mt-2 block text-muted">{claim.paperSentence.section}</span>
              ) : null}
            </blockquote>
          ) : (
            <p className="mt-2 text-muted">No matching sentence found.</p>
          )}
        </section>
      </div>

      {isWeakMatch(claim) ? (
        <p data-testid="weak-match-note" className="label-mono mt-4 border-l-4 border-gold pl-3 text-ink">
          {WEAK_MATCH_NOTE}
        </p>
      ) : null}

      {hasMeter ? (
        <div className="mt-5">
          <HypeGapMeter
            tone={tone}
            top={{ strength: claim.articleStrength!, name: "Article" }}
            bottom={{ strength: claim.paperStrength!, name: "Paper" }}
          />
        </div>
      ) : null}
      <FlagList flags={flags} />
    </article>
  );
}
