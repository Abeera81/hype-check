export type Sentence = {
  index: number;
  text: string;
  start: number;
  end: number;
};

export function normalize(text: string): string {
  return text
    .replace(/[­​‌‍⁠]/g, "")
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/…/g, "...")
    .replace(/\s+/g, " ")
    .trim();
}

const NEGATION_BEFORE =
  "(?<!\\b(?:not|never|cannot|can't|don't|doesn't|didn't|won't|couldn't|nor)\\s)";

const HYPE_PATTERNS: RegExp[] = [
  /\bprotect(?:s|ed|ing)?\b/i,
  /\bprevent(?:s|ed|ing)?\b/i,
  /\bcur(?:e|es|ed|ing)\b/i,
  /\bcut(?:s|ting)?\s+(?:\w+\s+){0,2}(?:risk|chance|chances|odds|mortality|deaths?)\b/i,
  /\bslash(?:es|ed|ing)?\b/i,
  /\b(?:reduc(?:e|es|ed|ing)|lower(?:s|ed|ing)?)\s+(?:your|the|their|his|her|its)\s+(?:risk|chance|chances|odds)\b/i,
  /\bboost(?:s|ed|ing)?\b/i,
  new RegExp(`${NEGATION_BEFORE}\\bprov(?:e|es|ed|en|ing)\\b`, "i"),
  /\bgood\s+for\b/i,
  /\bthe\s+secret\s+(?:to|of)\b/i,
  /\blinked\s+to\s+(?:a\s+)?(?:longer\b|longevity\b|living\s+longer\b)/i,
  /\badd(?:s|ed|ing)?\s+(?:\w+\s+){0,2}years?\s+to\s+(?:your|their|his|her|a|the)\s+(?:life|lives|lifespan)\b/i,
  /\badds?\s+years\b/i,
  /\bward(?:s|ed|ing)?\s+off\b/i,
  /\b(?:is|are|was|were)\s+(?:the\s+)?key\s+to\b/i,
  /\b(?:live|lives|living)\s+longer\b/i,
];

const UNCERTAIN_FRAMING: RegExp[] = [
  /\?/,
  /\bwhether\b/i,
  /\bargu(?:e|es|ed|ing)\b/i,
  /\bdebat(?:e|es|ed|ing|able)\b/i,
  /\bunclear\b/i,
  /\buncertain\b/i,
  /\bdisputed?\b/i,
  /\bmay or may not\b/i,
  /\b(?:ask(?:s|ed|ing)?|wonder(?:s|ed|ing)?|see|know|knows|say|tell|determine|determined|decide|find\s+out|unclear|uncertain|not\s+sure|not\s+clear)\s+if\b/i,
];

export function isUncertainFraming(sentence: string): boolean {
  const text = normalize(sentence);
  return UNCERTAIN_FRAMING.some((pattern) => pattern.test(text));
}

export function hypeMatches(sentence: string): string[] {
  const text = normalize(sentence);
  if (isUncertainFraming(text)) return [];
  const found: string[] = [];
  for (const pattern of HYPE_PATTERNS) {
    const match = pattern.exec(text);
    if (match) found.push(match[0].toLowerCase());
  }
  return found;
}

export function matchesHypeLexicon(sentence: string): boolean {
  return hypeMatches(sentence).length > 0;
}

const STOPWORDS = new Set(
  (
    "a an the and or but if then than that this these those of in on at to for from by with without " +
    "as is are was were be been being it its they them their there here which who whom whose what when " +
    "where why how we our us you your he she his her i not no also both each other such into over under " +
    "about between among during after before more most less than very can will would should could may " +
    "might has have had do does did so up out off per via among within across study studies found find"
  ).split(" "),
);

export function stem(word: string): string {
  let result = word;
  if (result.length > 4 && result.endsWith("ies")) result = `${result.slice(0, -3)}y`;
  else if (result.length > 4 && result.endsWith("sses")) result = result.slice(0, -2);
  else if (
    result.length > 3 &&
    result.endsWith("s") &&
    !result.endsWith("ss") &&
    !result.endsWith("us") &&
    !result.endsWith("is")
  ) {
    result = result.slice(0, -1);
  }
  if (result.length > 5 && result.endsWith("ing")) result = result.slice(0, -3);
  else if (result.length > 4 && result.endsWith("ed")) result = result.slice(0, -2);
  return result;
}

export function wordTokens(text: string): string[] {
  const lowered = normalize(text).toLowerCase().replace(/'s\b/g, "");
  return lowered.match(/[a-z0-9]+/g) ?? [];
}

export function contentTokens(text: string): string[] {
  return wordTokens(text).filter((token) => !STOPWORDS.has(token));
}

export const SYNONYM_GROUPS: string[][] = [
  ["mortality", "death", "deaths", "dying", "die", "died", "dies", "fatal", "all-cause mortality"],
  ["early", "premature", "prematurely", "untimely"],
  ["cardiovascular", "heart", "cardiac", "heart disease", "cvd", "coronary"],
  ["cancer", "cancers", "tumor", "tumors", "tumour", "tumours", "carcinoma", "malignancy"],
  ["risk", "likelihood", "odds", "hazard", "chance", "chances", "probability"],
  ["elderly", "older adults", "older people", "seniors", "aged"],
  ["obesity", "obese", "overweight", "bmi", "body mass index"],
  ["diabetes", "type 2 diabetes", "blood sugar", "glucose", "diabetic"],
  ["dementia", "cognitive decline", "cognitive impairment", "alzheimer's"],
  ["consumption", "intake", "drinking", "eating", "consumed", "consume", "drank", "ate"],
  ["stroke", "strokes", "cerebrovascular"],
  ["blood pressure", "hypertension", "hypertensive"],
  ["cholesterol", "lipid", "lipids", "ldl"],
  ["depression", "depressive", "low mood"],
  ["smoking", "smokers", "tobacco", "cigarette", "cigarettes"],
  ["alcohol", "alcoholic", "wine", "beer", "liquor"],
  ["exercise", "physical activity", "workout", "fitness"],
  ["sleep", "insomnia", "sleep duration"],
  ["diet", "dietary", "nutrition", "nutritional"],
  ["infection", "infections", "infectious", "virus", "viral", "pathogen"],
  ["children", "child", "kids", "pediatric", "paediatric", "adolescents"],
  ["women", "woman", "female", "females"],
  ["men", "man", "male", "males"],
  ["pregnancy", "pregnant", "maternal", "gestational"],
  ["vaccine", "vaccines", "vaccination", "vaccinated", "immunization", "immunisation"],
  ["lower", "lowers", "lowered", "lowering", "reduce", "reduces", "reduced", "reducing", "reduction", "decrease", "decreases", "decreased", "fewer"],
  ["higher", "increase", "increases", "increased", "increasing", "elevated", "greater", "raise", "raises", "raised"],
  ["hospital", "hospitalization", "hospitalisation", "admission", "admissions"],
  ["lung", "respiratory", "pulmonary", "copd"],
  ["kidney", "renal"],
  ["liver", "hepatic"],
];

type PhraseEntry = { tokens: string[]; groupIndex: number };

const SYNONYM_PHRASES: PhraseEntry[] = SYNONYM_GROUPS.flatMap((group, groupIndex) =>
  group.map((phrase) => ({ tokens: wordTokens(phrase), groupIndex })),
);

const EXPANSION_WEIGHT = 0.5;

function containsPhrase(tokens: string[], phrase: string[]): boolean {
  if (phrase.length === 0) return false;
  for (let start = 0; start + phrase.length <= tokens.length; start++) {
    if (phrase.every((token, offset) => tokens[start + offset] === token)) return true;
  }
  return false;
}

export function expandedGroupTokens(tokens: string[]): string[] {
  const triggered = new Set<number>();
  for (const entry of SYNONYM_PHRASES) {
    if (containsPhrase(tokens, entry.tokens)) triggered.add(entry.groupIndex);
  }
  const expanded: string[] = [];
  for (const entry of SYNONYM_PHRASES) {
    if (triggered.has(entry.groupIndex)) expanded.push(...entry.tokens);
  }
  return expanded;
}

export type Bm25Query = Map<string, number>;

export function buildBm25Query(text: string, options: { expand?: boolean } = {}): Bm25Query {
  const raw = wordTokens(text);
  const query: Bm25Query = new Map();
  for (const token of raw) {
    if (STOPWORDS.has(token)) continue;
    const key = stem(token);
    query.set(key, Math.max(query.get(key) ?? 0, 1));
  }
  if (options.expand ?? true) {
    for (const token of expandedGroupTokens(raw)) {
      if (STOPWORDS.has(token)) continue;
      const key = stem(token);
      if (!query.has(key)) query.set(key, EXPANSION_WEIGHT);
    }
  }
  return query;
}

export type Bm25Index = {
  documents: Map<string, number>[];
  lengths: number[];
  documentFrequency: Map<string, number>;
  averageLength: number;
};

const BM25_K1 = 1.2;
const BM25_B = 0.75;

export function buildBm25Index(texts: string[]): Bm25Index {
  const documents: Map<string, number>[] = [];
  const lengths: number[] = [];
  const documentFrequency = new Map<string, number>();
  for (const text of texts) {
    const frequencies = new Map<string, number>();
    let length = 0;
    for (const token of contentTokens(text)) {
      const key = stem(token);
      frequencies.set(key, (frequencies.get(key) ?? 0) + 1);
      length += 1;
    }
    for (const key of frequencies.keys()) {
      documentFrequency.set(key, (documentFrequency.get(key) ?? 0) + 1);
    }
    documents.push(frequencies);
    lengths.push(length);
  }
  const total = lengths.reduce((sum, length) => sum + length, 0);
  return {
    documents,
    lengths,
    documentFrequency,
    averageLength: lengths.length > 0 ? total / lengths.length : 0,
  };
}

export function scoreBm25(index: Bm25Index, query: Bm25Query): number[] {
  const count = index.documents.length;
  return index.documents.map((frequencies, position) => {
    let score = 0;
    const length = index.lengths[position];
    for (const [term, weight] of query) {
      const termFrequency = frequencies.get(term);
      if (!termFrequency) continue;
      const documentFrequency = index.documentFrequency.get(term) ?? 0;
      const idf = Math.log(1 + (count - documentFrequency + 0.5) / (documentFrequency + 0.5));
      const normalizer =
        1 - BM25_B + BM25_B * (index.averageLength > 0 ? length / index.averageLength : 1);
      score += weight * idf * ((termFrequency * (BM25_K1 + 1)) / (termFrequency + BM25_K1 * normalizer));
    }
    return score;
  });
}

const HIGHLIGHT_PATTERNS: RegExp[] = [
  /\b(?:cause[sd]?|causing|causal|causally)\b/gi,
  /\b(?:lead(?:s|ing)?|led)\s+to\b/gi,
  /\bresult(?:s|ed|ing)?\s+in\b/gi,
  /\b(?:prevent|protect|cur|slash|reduc|boost|improv|promot|trigger|kill)(?:e|es|ed|ing|s)?\b/gi,
  /\bcut(?:s|ting)?\b/gi,
  /\b(?:lower|increas|decreas)(?:e|es|ed|ing|s)?\b/gi,
  /\bsav(?:e|es|ed|ing)\s+lives\b/gi,
  /\bward(?:s|ed|ing)?\s+off\b/gi,
  /\b(?:efficacious|effective|efficacy)\b/gi,
  /\bassociat(?:ed|ion|ions)(?:\s+with)?\b/gi,
  /\b(?:link(?:ed|s)?|related|tied|connected)\s+(?:to|with)\b/gi,
  /\bcorrelat(?:ed|es|ion|ions)\b/gi,
  /\brelationship\b/gi,
  /\b(?:may|might|could|perhaps)\b/gi,
  /\b(?:suggest|appear|seem|indicat|hint)(?:s|ed|ing|e)?\b/gi,
  /\b(?:possibl[ey]|probabl[ey]|potential(?:ly)?|likely|unlikely|preliminary|tentative|presumably)\b/gi,
  /\b(?:prove[sd]?|proven|proof|definitely|clearly|always|certainly|undoubtedly|demonstrat(?:e|es|ed|ing))\b/gi,
];

export function highlightWords(sentence: string): string[] {
  const found: Array<{ index: number; text: string }> = [];
  for (const pattern of HIGHLIGHT_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of sentence.matchAll(pattern)) {
      found.push({ index: match.index, text: match[0] });
    }
  }
  found.sort((a, b) => a.index - b.index || b.text.length - a.text.length);
  const words: string[] = [];
  const seen = new Set<string>();
  let coveredUntil = -1;
  for (const entry of found) {
    if (entry.index < coveredUntil) continue;
    const key = entry.text.toLowerCase();
    coveredUntil = entry.index + entry.text.length;
    if (seen.has(key)) continue;
    seen.add(key);
    words.push(entry.text);
  }
  return words;
}

const NUMBER_RUN = /\d[\d.,    ]*\d|\d/g;
const GROUPED_NUMBER = /^\d{1,3}(?:[.,    ]\d{3})+$/;
const MAGNITUDE_WORD = /^\s*(?:million|billion|trillion|thousand|hundred|k\b)/i;

export function extractIntegers(text: string): Set<number> {
  const found = new Set<number>();
  for (const run of text.matchAll(NUMBER_RUN)) {
    const token = run[0];
    const after = text.slice(run.index + token.length);
    if (after.startsWith("%") || MAGNITUDE_WORD.test(after)) continue;
    if (GROUPED_NUMBER.test(token)) {
      found.add(Number(token.replace(/\D/g, "")));
      continue;
    }
    for (const piece of token.split(/[,    ]/)) {
      if (/^\d+$/.test(piece)) found.add(Number(piece));
    }
  }
  return found;
}

export function containsInteger(text: string, value: number): boolean {
  return extractIntegers(text).has(value);
}

const DECIMAL_NUMBER = /^\d+\.\d+$/;

export function extractNumbers(text: string): Set<string> {
  const found = new Set<string>();
  for (const run of text.matchAll(NUMBER_RUN)) {
    const token = run[0];
    if (GROUPED_NUMBER.test(token)) {
      found.add(token.replace(/\D/g, ""));
      continue;
    }
    for (const piece of token.split(/[,    ]/)) {
      if (DECIMAL_NUMBER.test(piece)) found.add(piece);
      else if (/^\d{2,}$/.test(piece)) found.add(String(Number(piece)));
    }
  }
  return found;
}

export function sharesNumber(a: string, b: string): boolean {
  const first = extractNumbers(a);
  if (first.size === 0) return false;
  for (const value of extractNumbers(b)) {
    if (first.has(value)) return true;
  }
  return false;
}

const BACKGROUND_PATTERNS: RegExp[] = [
  /\b(?:previous|prior|earlier|recent|past)\s+(?:studies|research|work|trials|evidence|findings|reports?)\b/i,
  /\b(?:has|have|had)\s+been\s+(?:shown|reported|suggested|demonstrated|proposed)\b/i,
  /\bit\s+is\s+(?:well\s+)?(?:known|established|recognized|recognised)\b/i,
  /\b(?:remains?|remained)\s+(?:unclear|unknown|uncertain|controversial|unexplored|poorly\s+understood)\b/i,
  /\b(?:this\s+study|our\s+study|we)\s+aimed\s+to\b/i,
];

export function isBackgroundSentence(sentence: string): boolean {
  const text = normalize(sentence);
  return BACKGROUND_PATTERNS.some((pattern) => pattern.test(text));
}

const GENERAL_ABBREVIATIONS = new Set([
  "e.g",
  "i.e",
  "al",
  "dr",
  "mr",
  "mrs",
  "ms",
  "prof",
  "fig",
  "figs",
  "vs",
  "approx",
  "eq",
  "eqs",
  "ref",
  "refs",
  "vol",
  "pp",
  "cf",
  "st",
  "inc",
  "ltd",
  "jr",
  "sr",
  "dept",
  "est",
  "resp",
  "viz",
  "ibid",
  "ed",
  "eds",
]);

const NUMBER_ABBREVIATIONS = new Set(["no", "nos"]);

const SENTENCE_STARTERS = /[\p{Lu}\p{N}"'“‘(\[]/u;
const BULLET_MARKER = /^(?:[-•*·▪●–—]|\d{1,2}[.)])\s+/;
const TERMINATOR = /([.!?]+)(["'”’)\]]*)(?=\s)/g;
const NEXT_CHARACTER = /\s+(\S)/y;
const LOOKBEHIND = 48;

function endsWithAbbreviation(before: string, nextChar: string): boolean {
  const word = before.match(/([A-Za-z][A-Za-z.]*)$/)?.[1];
  if (!word) return false;
  const lower = word.toLowerCase();
  if (GENERAL_ABBREVIATIONS.has(lower)) return true;
  if (NUMBER_ABBREVIATIONS.has(lower) && /\d/.test(nextChar)) return true;
  if (word.length >= 3 && /^(?:[a-z]\.)+[a-z]$/i.test(word)) return true;
  if (/^[A-Z]$/.test(word)) {
    const previousWord = before.slice(0, before.length - 1).match(/([A-Za-z]+)\s+$/)?.[1];
    return previousWord !== undefined && /^[A-Z]/.test(previousWord);
  }
  return false;
}

function splitLine(line: string, lineOffset: number, sentences: Sentence[]): void {
  const emit = (from: number, to: number) => {
    const raw = line.slice(from, to);
    const leading = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (trimmed.length === 0) return;
    const start = lineOffset + from + leading;
    sentences.push({
      index: sentences.length,
      text: trimmed,
      start,
      end: start + trimmed.length,
    });
  };

  let segmentStart = 0;
  TERMINATOR.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TERMINATOR.exec(line)) !== null) {
    const endIndex = match.index + match[0].length;
    NEXT_CHARACTER.lastIndex = endIndex;
    const following = NEXT_CHARACTER.exec(line);
    if (!following || !SENTENCE_STARTERS.test(following[1])) continue;
    const before = line.slice(Math.max(0, match.index - LOOKBEHIND), match.index);
    if (match[1] === "." && endsWithAbbreviation(before, following[1])) {
      continue;
    }
    emit(segmentStart, endIndex);
    segmentStart = endIndex;
  }
  emit(segmentStart, line.length);
}

export function splitSentences(text: string): Sentence[] {
  const sentences: Sentence[] = [];
  const linePattern = /[^\r\n]+/g;
  let lineMatch: RegExpExecArray | null;
  while ((lineMatch = linePattern.exec(text)) !== null) {
    const rawLine = lineMatch[0];
    const bullet = rawLine.match(/^\s*/)?.[0].length ?? 0;
    const afterIndent = rawLine.slice(bullet);
    const marker = afterIndent.match(BULLET_MARKER)?.[0].length ?? 0;
    const skipped = bullet + marker;
    splitLine(rawLine.slice(skipped), lineMatch.index + skipped, sentences);
  }
  return sentences;
}
