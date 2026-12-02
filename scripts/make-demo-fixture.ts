import { readFileSync, writeFileSync } from "node:fs";
import { parseJats } from "../lib/jats";
import { demoExampleSchema, fullAnalysisSchema } from "../lib/analysisSchemas";
import { detectDistortions } from "../lib/pipeline/detectDistortions";
import { ingestArticle } from "../lib/pipeline/ingestArticle";
import { sentencesFromSections } from "../lib/pipeline/resolvePaper";

async function main() {
  const live = JSON.parse(readFileSync("eval/runs/phase4a-live.json", "utf8"));
  const base = fullAnalysisSchema.parse(live.result);

  const articleRaw = readFileSync("tests/fixtures/articles/coffee-news.txt", "utf8").split("\n");
  const title = articleRaw[1];
  const article = await ingestArticle({ text: articleRaw.slice(2).join("\n") });
  const { sections } = parseJats(readFileSync("tests/fixtures/europepmc/fulltext-PMC9673438.xml", "utf8"));
  const sentences = sentencesFromSections(sections);

  const distortions = detectDistortions({
    study: base.study,
    claims: base.claims.map((result, index) => ({
      claim: {
        id: result.id,
        sentenceIndex: index,
        articleSentence: result.articleSentence,
        isAdvice: result.isAdvice,
        mentionsHumans: false,
        source: "model" as const,
      },
      result,
    })),
    paperSentences: sentences,
    articleText: article.text,
    sources: { article: ["", article.text].join("\n"), paper: sections },
  });

  const example = demoExampleSchema.parse({
    slug: "coffee",
    synthetic: true,
    result: { ...base, article: { title, url: null }, flags: distortions.flags },
  });
  writeFileSync("fixtures/demo/coffee.json", `${JSON.stringify(example, null, 2)}\n`);
  console.log(`flags: ${distortions.flags.map((flag) => `${flag.type}:${flag.claimId}`).join(", ")}`);
}

main();
