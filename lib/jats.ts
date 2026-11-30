import { XMLParser } from "fast-xml-parser";

export type PaperSection =
  | "abstract"
  | "introduction"
  | "methods"
  | "results"
  | "discussion"
  | "conclusion"
  | "limitations"
  | "other";

export const SECTION_ORDER: PaperSection[] = [
  "abstract",
  "introduction",
  "methods",
  "results",
  "discussion",
  "limitations",
  "conclusion",
  "other",
];

export type PaperSections = Partial<Record<PaperSection, string>>;

export type ParsedJats = {
  title: string | null;
  sections: PaperSections;
};

type XmlNode = Record<string, unknown>;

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

const SEC_TYPE_HINTS: Record<string, PaperSection> = {
  intro: "introduction",
  introduction: "introduction",
  background: "introduction",
  methods: "methods",
  materials: "methods",
  "materials|methods": "methods",
  results: "results",
  discussion: "discussion",
  conclusions: "conclusion",
  conclusion: "conclusion",
  limitations: "limitations",
};

function tagOf(node: XmlNode): string | undefined {
  return Object.keys(node).find((key) => key !== ":@");
}

function childrenOf(node: XmlNode): XmlNode[] {
  const tag = tagOf(node);
  const value = tag ? node[tag] : undefined;
  return Array.isArray(value) ? (value as XmlNode[]) : [];
}

function attributeOf(node: XmlNode, name: string): string | undefined {
  const attributes = node[":@"] as Record<string, string> | undefined;
  return attributes?.[`@_${name}`];
}

function inlineText(nodes: XmlNode[]): string {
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

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function findFirst(nodes: XmlNode[], tag: string): XmlNode | undefined {
  for (const node of nodes) {
    if (tagOf(node) === tag) return node;
    const inner = findFirst(childrenOf(node), tag);
    if (inner) return inner;
  }
  return undefined;
}

function classifyTitle(title: string): PaperSection | null {
  const lower = title.toLowerCase().replace(/^[\d.\s]+/, "");
  if (/limitation/.test(lower)) return "limitations";
  if (/conclusion|interpretation|implications/.test(lower)) return "conclusion";
  if (/discussion/.test(lower)) return "discussion";
  if (/result|findings/.test(lower)) return "results";
  if (/method|materials|patients|participants|study design|subjects/.test(lower)) {
    return "methods";
  }
  if (/introduction|background/.test(lower)) return "introduction";
  if (/^(abstract|summary)/.test(lower)) return "abstract";
  return null;
}

function classifySection(node: XmlNode, inherited: PaperSection | null): PaperSection | null {
  const titleNode = childrenOf(node).find((child) => tagOf(child) === "title");
  const title = titleNode ? collapse(inlineText(childrenOf(titleNode))) : "";
  const fromTitle = title ? classifyTitle(title) : null;
  if (fromTitle === "limitations") return "limitations";
  if (inherited && inherited !== "other") return inherited;
  if (fromTitle) return fromTitle;
  const secType = attributeOf(node, "sec-type")?.toLowerCase();
  if (secType && SEC_TYPE_HINTS[secType]) return SEC_TYPE_HINTS[secType];
  return inherited;
}

function collectParagraphs(
  nodes: XmlNode[],
  inherited: PaperSection | null,
  sink: Map<PaperSection, string[]>,
): void {
  for (const node of nodes) {
    const tag = tagOf(node);
    if (tag === "sec") {
      const section = classifySection(node, inherited);
      collectParagraphs(childrenOf(node), section, sink);
    } else if (tag === "p") {
      const text = collapse(inlineText(childrenOf(node)));
      if (text) {
        const name = inherited ?? "other";
        const list = sink.get(name) ?? [];
        list.push(text);
        sink.set(name, list);
      }
    } else if (tag === "list" || tag === "list-item" || tag === "boxed-text") {
      collectParagraphs(childrenOf(node), inherited, sink);
    }
  }
}

function abstractParagraphs(root: XmlNode[]): string[] {
  const abstractNodes: XmlNode[] = [];
  const walk = (nodes: XmlNode[]) => {
    for (const node of nodes) {
      if (tagOf(node) === "abstract" && !attributeOf(node, "abstract-type")) {
        abstractNodes.push(node);
      } else if (tagOf(node) === "front" || tagOf(node) === "article" || tagOf(node) === "article-meta") {
        walk(childrenOf(node));
      }
    }
  };
  walk(root);
  const first = abstractNodes[0];
  if (!first) return [];
  const sink = new Map<PaperSection, string[]>();
  collectParagraphs(childrenOf(first), "abstract", sink);
  return sink.get("abstract") ?? [];
}

export function parseJats(xml: string): ParsedJats {
  const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: false,
  });
  const root = parser.parse(xml) as XmlNode[];

  const titleNode = findFirst(root, "article-title");
  const title = titleNode ? collapse(inlineText(childrenOf(titleNode))) : "";

  const sink = new Map<PaperSection, string[]>();
  const abstract = abstractParagraphs(root);
  if (abstract.length > 0) sink.set("abstract", abstract);

  const body = findFirst(root, "body");
  if (body) collectParagraphs(childrenOf(body), null, sink);

  const sections: PaperSections = {};
  for (const name of SECTION_ORDER) {
    const paragraphs = sink.get(name);
    if (paragraphs && paragraphs.length > 0) sections[name] = paragraphs.join("\n\n");
  }
  return { title: title || null, sections };
}
