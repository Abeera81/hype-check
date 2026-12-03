import { Analyzer, type PreviewCard } from "@/components/Analyzer";
import { listExamples, loadExample } from "@/lib/demo";
import { claimsForFlag, groupClaims } from "@/lib/ui/claims";

function buildPreview(slugs: string[]): PreviewCard | null {
  for (const slug of slugs) {
    const example = loadExample(slug);
    if (!example) continue;
    const compared = groupClaims(example.result.claims).compared;
    const claim = compared[0];
    if (!claim) continue;
    return {
      claim,
      flags: claimsForFlag(example.result, claim.id),
      total: compared.length,
      synthetic: example.synthetic,
    };
  }
  return null;
}

export default function Home() {
  const examples = listExamples();
  return <Analyzer preview={buildPreview(examples.map((example) => example.slug))} examples={examples} />;
}
