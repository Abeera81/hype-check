import type { ProgressStageName } from "@/lib/analysisSchemas";

export const STAGE_ORDER: ProgressStageName[] = [
  "ingestArticle",
  "resolvePaper",
  "profileStudy",
  "extractClaims",
  "pairEvidence",
  "rateStrength",
  "detectDistortions",
  "calibrate",
];

export const STAGE_NAMES: Record<ProgressStageName, string> = {
  ingestArticle: "Reading the article",
  resolvePaper: "Finding the study",
  profileStudy: "Profiling the study design",
  extractClaims: "Picking out the article's claims",
  pairEvidence: "Matching claims to the paper",
  rateStrength: "Rating how strongly each side states them",
  detectDistortions: "Checking for distortion patterns",
  calibrate: "Writing what the study supports",
};

export type StageStatus = "pending" | "running" | "done" | "error";

export type StageState = Record<ProgressStageName, { status: StageStatus; ms?: number }>;

export function initialStages(): StageState {
  const state = {} as StageState;
  for (const stage of STAGE_ORDER) state[stage] = { status: "pending" };
  state.ingestArticle = { status: "running" };
  return state;
}

export function applyStageEvent(
  state: StageState,
  event: { stage: ProgressStageName; status: "start" | "done" | "error"; ms?: number },
): StageState {
  const status: StageStatus = event.status === "start" ? "running" : event.status;
  return { ...state, [event.stage]: { status, ms: event.ms } };
}

export function formatSeconds(ms: number | undefined): string {
  if (ms === undefined) return "";
  return `${(ms / 1000).toFixed(1)} s`;
}
