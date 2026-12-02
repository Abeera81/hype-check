import { writeFileSync } from "node:fs";
import { OPENALEX_BASE } from "../lib/openalex";

async function main() {
  const [doi, out] = process.argv.slice(2);
  const select = "id,doi,title,publication_year,primary_topic,open_access,abstract_inverted_index,ids";
  const headers: Record<string, string> = process.env.OPENALEX_API_KEY
    ? { Authorization: `Bearer ${process.env.OPENALEX_API_KEY}` }
    : {};
  const response = await fetch(`${OPENALEX_BASE}/works/doi:${encodeURI(doi)}?select=${select}`, { headers });
  if (!response.ok) throw new Error(`status ${response.status}`);
  const body = await response.json();
  writeFileSync(out, `${JSON.stringify(body, null, 2)}\n`);
  console.log(`saved ${out}`);
}

main();
