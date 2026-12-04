import type { PaperCandidate } from "@/lib/analysisSchemas";
import { classifyPaperField } from "./paperField";

export const MAX_TITLE_CANDIDATES = 5;

export function candidateRequestId(candidate: Pick<PaperCandidate, "kind" | "value">): string {
  return candidate.kind === "pmid" ? `PMID:${candidate.value}` : candidate.value;
}

export function candidateLabel(candidate: PaperCandidate): string {
  const id = `${candidate.kind.toUpperCase()}: ${candidate.value}`;
  if (!candidate.title) return id;
  const title = candidate.title.length > 90 ? `${candidate.title.slice(0, 87).trimEnd()}...` : candidate.title;
  return `${title} (${id})`;
}

export function alternativeCandidates(
  candidates: PaperCandidate[],
  chosen: Pick<PaperCandidate, "kind" | "value"> | null,
): PaperCandidate[] {
  return candidates
    .filter((candidate) => !(chosen && candidate.kind === chosen.kind && candidate.value === chosen.value))
    .slice(0, MAX_TITLE_CANDIDATES);
}

export type StudyInput = { paperId: string } | { error: string };

export function parseStudyInput(raw: string): StudyInput {
  const classified = classifyPaperField(raw);
  if ("paperId" in classified) return { paperId: classified.paperId };
  return { error: "Enter a DOI or a link to the study." };
}
