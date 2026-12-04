import { readFileSync, writeFileSync } from "node:fs";
import { demoExampleSchema } from "../lib/analysisSchemas";
import { sizeFlagFor } from "../lib/pipeline/magnitude";
import { resolvePaper } from "../lib/pipeline/resolvePaper";
import { verifyQuotes } from "../lib/pipeline/verifyQuotes";

async function main() {
  const slugs = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
  const write = !process.argv.includes("--dry-run");
  if (slugs.length === 0) throw new Error("Pass at least one fixture slug");

  for (const slug of slugs) {
    const path = `fixtures/demo/${slug}.json`;
    const example = demoExampleSchema.parse(JSON.parse(readFileSync(path, "utf8")));
    const { result } = example;
    const paperId = result.paper.doi ?? result.paper.pmid;
    if (!paperId) throw new Error(`${slug}: the fixture has no DOI or PMID to fetch the paper with`);

    const paper = await resolvePaper({ paperId, articleLinks: [], articleText: "" }, { cache: null });
    const paperText = paper.sentences.map((sentence) => sentence.text).join("\n");
    const articleSource = result.claims.map((claim) => claim.articleSentence.text).join("\n");

    const fresh = [];
    let dropped = 0;
    for (const claim of result.claims) {
      const flag = sizeFlagFor(claim, paperText);
      if (!flag) continue;
      const verified = verifyQuotes(flag.evidence, { article: articleSource, paper: paper.sections });
      dropped += verified.droppedCount;
      if (verified.kept.length > 0) fresh.push({ ...flag, evidence: verified.kept });
    }

    const kept = result.flags.filter((flag) => flag.type !== "size_not_found");
    const updated = { ...example, result: { ...result, flags: [...kept, ...fresh] } };
    demoExampleSchema.parse(updated);
    if (write) writeFileSync(path, `${JSON.stringify(updated, null, 2)}\n`);

    console.log(
      JSON.stringify({
        slug,
        paperTextSource: paper.textSource,
        paperChars: paperText.length,
        claims: result.claims.length,
        sizeFlags: fresh.map((flag) => ({ claimId: flag.claimId, explanation: flag.explanation, evidence: flag.evidence.map((quote) => `${quote.source}: ${quote.text}`) })),
        droppedQuotes: dropped,
        written: write,
      }, null, 2),
    );
  }
}

main().catch((error) => {
  console.error(`recheck-fixture-flags failed: ${(error as Error).message}`);
  process.exit(1);
});
