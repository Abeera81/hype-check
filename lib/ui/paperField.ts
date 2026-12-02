const ID_PATTERN = /^(?:https?:\/\/\S+|10\.\d{4,9}\/\S+|PMC\d{4,9}|(?:arxiv:?\s*)?\d{4}\.\d{4,5}(?:v\d+)?|(?:PMID:?\s*)?\d{1,9})$/i;

export function classifyPaperField(
  raw: string,
): { paperId: string } | { paperText: string } | Record<string, never> {
  const value = raw.trim();
  if (value === "") return {};
  if (ID_PATTERN.test(value)) return { paperId: value };
  return { paperText: value };
}
