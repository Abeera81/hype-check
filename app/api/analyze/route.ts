import { handleAnalyze } from "@/lib/analyzeHandler";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request): Promise<Response> {
  return handleAnalyze(request);
}
