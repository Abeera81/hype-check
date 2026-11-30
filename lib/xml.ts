import { XMLParser } from "fast-xml-parser";

export type XmlNode = Record<string, unknown>;

const SKIPPED_INLINE_TAGS = new Set([
  "xref",
  "fig",
  "table-wrap",
  "inline-formula",
  "disp-formula",
  "supplementary-material",
  "label",
  "object-id",
  "graphic",
  "inline-graphic",
  "media",
]);

export function parseOrdered(xml: string): XmlNode[] {
  const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: false,
    htmlEntities: true,
  });
  return parser.parse(xml) as XmlNode[];
}

export function tagOf(node: XmlNode): string | undefined {
  return Object.keys(node).find((key) => key !== ":@");
}

export function childrenOf(node: XmlNode): XmlNode[] {
  const tag = tagOf(node);
  const value = tag ? node[tag] : undefined;
  return Array.isArray(value) ? (value as XmlNode[]) : [];
}

export function attributeOf(node: XmlNode, name: string): string | undefined {
  const attributes = node[":@"] as Record<string, string> | undefined;
  return attributes?.[`@_${name}`];
}

export function inlineText(nodes: XmlNode[]): string {
  let text = "";
  for (const node of nodes) {
    const tag = tagOf(node);
    if (tag === undefined) continue;
    if (tag === "#text") {
      text += String(node["#text"] ?? "");
    } else if (!SKIPPED_INLINE_TAGS.has(tag)) {
      text += inlineText(childrenOf(node));
    }
  }
  return text;
}

export function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function findFirst(nodes: XmlNode[], tag: string): XmlNode | undefined {
  for (const node of nodes) {
    if (tagOf(node) === tag) return node;
    const inner = findFirst(childrenOf(node), tag);
    if (inner) return inner;
  }
  return undefined;
}

export function findAll(nodes: XmlNode[], tag: string): XmlNode[] {
  const found: XmlNode[] = [];
  for (const node of nodes) {
    if (tagOf(node) === tag) found.push(node);
    found.push(...findAll(childrenOf(node), tag));
  }
  return found;
}
