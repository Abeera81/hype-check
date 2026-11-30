import {
  attributeOf,
  childrenOf,
  collapse,
  findAll,
  findFirst,
  inlineText,
  parseOrdered,
} from "@/lib/xml";

export type PubmedRecord = {
  title: string | null;
  abstract: string;
  doi: string | null;
  pmid: string | null;
  pmcid: string | null;
};

export function parseEsearchIds(xml: string): string[] {
  const root = parseOrdered(xml);
  const idList = findFirst(root, "IdList");
  if (!idList) return [];
  return findAll(childrenOf(idList), "Id")
    .map((node) => collapse(inlineText(childrenOf(node))))
    .filter((id) => /^\d+$/.test(id));
}

function titleCaseLabel(label: string): string {
  return label.charAt(0).toUpperCase() + label.slice(1).toLowerCase();
}

export function parsePubmedArticle(xml: string): PubmedRecord | null {
  const root = parseOrdered(xml);
  const article = findFirst(root, "PubmedArticle");
  if (!article) return null;
  const nodes = childrenOf(article);

  const titleNode = findFirst(nodes, "ArticleTitle");
  const title = titleNode ? collapse(inlineText(childrenOf(titleNode))) : "";

  const abstractNode = findFirst(nodes, "Abstract");
  const lines: string[] = [];
  if (abstractNode) {
    for (const part of findAll(childrenOf(abstractNode), "AbstractText")) {
      const text = collapse(inlineText(childrenOf(part)));
      if (!text) continue;
      const label = attributeOf(part, "Label");
      if (label && label.toUpperCase() !== "UNLABELLED") lines.push(titleCaseLabel(label));
      lines.push(text);
    }
  }

  let doi: string | null = null;
  let pmid: string | null = null;
  let pmcid: string | null = null;
  const idList = findFirst(nodes, "ArticleIdList");
  if (idList) {
    for (const idNode of findAll(childrenOf(idList), "ArticleId")) {
      const value = collapse(inlineText(childrenOf(idNode)));
      const type = attributeOf(idNode, "IdType");
      if (type === "doi") doi = value.toLowerCase();
      else if (type === "pubmed") pmid = value;
      else if (type === "pmc") pmcid = value;
    }
  }
  if (!pmid) {
    const pmidNode = findFirst(nodes, "PMID");
    pmid = pmidNode ? collapse(inlineText(childrenOf(pmidNode))) || null : null;
  }

  return { title: title || null, abstract: lines.join("\n"), doi, pmid, pmcid };
}
