import { readFileSync, writeFileSync } from "node:fs";
import { demoExampleSchema, fullAnalysisSchema, type FullAnalysis } from "../lib/analysisSchemas";
import { createGeminiClient, GeminiError, type GeminiClient } from "../lib/gemini";
import { ingestArticle } from "../lib/pipeline/ingestArticle";
import { runAnalysis } from "../lib/pipeline/runAnalysis";
import { groupClaims, topClaim } from "../lib/ui/claims";

const MAX_QUOTE_CHARS = 400;
const MAX_ARTICLE_QUOTE_SHARE = 0.35;

type Args = {
  slug: string;
  paper: string;
  url: string;
  label: string;
  order: number;
  textFile: string | null;
  note: string | null;
  maxRequests: number;
  allowPartial: boolean;
};

function parseArgs(argv: string[]): Args {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("--")) flags.add(token.slice(2));
    else {
      values.set(token.slice(2), next);
      index += 1;
    }
  }
  const need = (name: string): string => {
    const value = values.get(name);
    if (!value) throw new Error(`Missing --${name}`);
    return value;
  };
  return {
    slug: need("slug"),
    paper: need("paper"),
    url: need("url"),
    label: need("label"),
    order: Number(values.get("order") ?? 50),
    textFile: values.get("text-file") ?? null,
    note: values.get("note") ?? null,
    maxRequests: Number(values.get("max-requests") ?? 12),
    allowPartial: flags.has("allow-partial"),
  };
}

function cappedClient(inner: GeminiClient, cap: number) {
  const state = { requests: 0 };
  const client: GeminiClient = {
    async generate(request) {
      state.requests += 1;
      if (state.requests > cap) {
        throw new GeminiError("ai_unavailable", "Fixture request budget exceeded");
      }
      return inner.generate(request);
    },
  };
  return { client, state };
}

function collectQuotes(result: FullAnalysis) {
  const article: string[] = [];
  const paper: string[] = [];
  for (const claim of result.claims) {
    article.push(claim.articleSentence.text);
    if (claim.paperSentence) paper.push(claim.paperSentence.text);
    if (claim.context) paper.push(claim.context.text);
  }
  for (const flag of result.flags) {
    for (const quote of flag.evidence) (quote.source === "article" ? article : paper).push(quote.text);
  }
  return { article, paper };
}

function enforceQuoteLimits(result: FullAnalysis, articleChars: number): { result: FullAnalysis; notes: string[] } {
  const notes: string[] = [];
  const { article, paper } = collectQuotes(result);
  const tooLong = [...article, ...paper].filter((text) => text.length > MAX_QUOTE_CHARS);
  if (tooLong.length > 0) {
    throw new Error(`Refusing to write: ${tooLong.length} claim or flag quote(s) longer than ${MAX_QUOTE_CHARS} characters`);
  }
  const distinctArticle = [...new Set(article)];
  const quotedChars = distinctArticle.reduce((sum, text) => sum + text.length, 0);
  if (articleChars > 0 && quotedChars / articleChars > MAX_ARTICLE_QUOTE_SHARE) {
    throw new Error(
      `Refusing to write: article quotes are ${Math.round((100 * quotedChars) / articleChars)}% of the article (limit ${MAX_ARTICLE_QUOTE_SHARE * 100}%)`,
    );
  }

  const limitations = result.study.limitations.filter((text) => text.length <= MAX_QUOTE_CHARS);
  const evidence = result.study.evidence.filter((quote) => quote.text.length <= MAX_QUOTE_CHARS);
  const dropped = result.study.limitations.length - limitations.length + (result.study.evidence.length - evidence.length);
  if (dropped > 0) notes.push(`dropped ${dropped} over-long study quote(s)`);
  notes.push(`article quotes: ${distinctArticle.length} sentence(s), ${quotedChars} of ${articleChars} characters (${articleChars > 0 ? Math.round((100 * quotedChars) / articleChars) : 0}%)`);
  return { result: { ...result, study: { ...result.study, limitations, evidence } }, notes };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let articleChars = 0;
  let input: { articleText: string; paperId: string } | { articleUrl: string; paperId: string };
  let titleFromFile: string | null = null;

  if (args.textFile) {
    const lines = readFileSync(args.textFile, "utf8").replace(/\r\n?/g, "\n").trim().split("\n");
    const title = (lines.shift() ?? "").trim();
    const body = lines.join("\n").trim();
    if (!title || !body) throw new Error("The text file needs a headline on the first line and the article below it");
    titleFromFile = title;
    articleChars = body.length + title.length;
    input = { articleText: `${title}\n\n${body}`, paperId: args.paper };
  } else {
    const ingested = await ingestArticle({ url: args.url });
    articleChars = ingested.text.length;
    console.log(`article fetched: ${articleChars} characters, title ${JSON.stringify(ingested.title)}`);
    input = { articleUrl: args.url, paperId: args.paper };
  }

  const { client, state } = cappedClient(createGeminiClient(), args.maxRequests);
  const started = Date.now();
  const raw = await runAnalysis(input, { gemini: { client }, resolve: { cache: null } });
  const wallMs = Date.now() - started;
  const parsed = fullAnalysisSchema.parse(raw);

  const withArticle: FullAnalysis = {
    ...parsed,
    article: { ...parsed.article, title: titleFromFile ?? parsed.article.title, url: args.url },
  };

  if (parsed.stageErrors.length > 0 && !args.allowPartial) {
    console.log("stage errors:", JSON.stringify(parsed.stageErrors));
    console.log(`requests used: ${state.requests}. Not writing a fixture with stage errors (use --allow-partial to keep it).`);
    process.exit(2);
  }

  const { result, notes } = enforceQuoteLimits(withArticle, articleChars);
  const pasted = args.textFile !== null;
  const example = demoExampleSchema.parse({
    slug: args.slug,
    synthetic: false,
    label: args.label,
    order: args.order,
    articleTextPasted: pasted,
    note: pasted
      ? (args.note ?? "The article text was pasted because the site blocks automated fetching.")
      : null,
    result,
  });
  writeFileSync(`fixtures/demo/${args.slug}.json`, `${JSON.stringify(example, null, 2)}\n`);

  const groups = groupClaims(result.claims);
  const counts: Record<string, number> = {};
  for (const claim of result.claims) counts[claim.label] = (counts[claim.label] ?? 0) + 1;
  const top = topClaim(result.claims);
  console.log(JSON.stringify({
    slug: args.slug,
    requests: state.requests,
    wallMs,
    timingsMs: result.meta.timingsMs,
    paper: {
      title: result.paper.title,
      source: result.source,
      textSource: result.textSource,
      fullTextStatus: result.fullTextStatus,
      field: result.paper.field,
      year: result.paper.year,
    },
    study: {
      design: result.study.design,
      population: result.study.population,
      sampleSize: result.study.sampleSize,
      limitations: result.study.limitations.length,
    },
    verdicts: counts,
    comparedOrder: groups.compared.map((claim) => `${claim.id}:${claim.label}:${claim.articleStrength}/${claim.paperStrength}`),
    mastheadQuote: top ? top.articleSentence.text : null,
    flags: result.flags.map((flag) => `${flag.type}:${flag.claimId}`),
    calibrated: result.calibratedHeadline,
    stageErrors: result.stageErrors,
    droppedQuotes: result.meta.droppedQuotes,
    notes,
  }, null, 2));
  for (const claim of result.claims) {
    console.log(
      `${claim.id} [${claim.label} ${claim.articleStrength ?? "-"}/${claim.paperStrength ?? "-"}] ARTICLE: ${claim.articleSentence.text}\n      PAPER: ${(claim.paperSentence ?? claim.context)?.text ?? "(none)"}`,
    );
  }
}

main().catch((error) => {
  console.error(`make-real-fixture failed: ${(error as Error).message}`);
  process.exit(1);
});
