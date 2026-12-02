export const BENCHMARK_SUMMARY = {
  hypeCheckMacroF1: "0.583",
  directPromptingMacroF1: "0.363",
  differenceCi: "+0.166 to +0.271",
  resultsUrl: "https://github.com/Abeera81/hype-check/blob/main/eval/RESULTS.md",
} as const;

export const SCOPE_NOTE =
  "Accuracy was measured on a health-science benchmark. Other fields use the same method but were not separately benchmarked.";

export function benchmarkLine(): string {
  const { hypeCheckMacroF1, directPromptingMacroF1, differenceCi } = BENCHMARK_SUMMARY;
  return `On a published benchmark of 563 held-out press-release and abstract pairs, this method scored a macro-F1 of ${hypeCheckMacroF1} against ${directPromptingMacroF1} for asking an AI directly (95% CI for the difference ${differenceCi}).`;
}
