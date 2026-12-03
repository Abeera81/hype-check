import { Analyzer, type PreviewCard } from "@/components/Analyzer";
import { loadExample } from "@/lib/demo";
import { claimsForFlag, groupClaims } from "@/lib/ui/claims";

function buildPreview(): PreviewCard | null {
  const example = loadExample("coffee");
  if (!example) return null;
  const compared = groupClaims(example.result.claims).compared;
  const claim = compared[0];
  if (!claim) return null;
  return { claim, flags: claimsForFlag(example.result, claim.id), total: compared.length, synthetic: example.synthetic };
}

export default function Home() {
  return <Analyzer preview={buildPreview()} />;
}
