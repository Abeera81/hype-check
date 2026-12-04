export type PartialSignal = "paywall_markup" | "paywall_text" | "consent_wall" | "very_short";

export const VERY_SHORT_CHARS = 600;
export const CONSENT_WALL_MAX_CHARS = 3000;

const PAYWALL_MARKUP_PATTERNS: RegExp[] = [
  /"isAccessibleForFree"\s*:\s*(?:false|"false")/i,
  /\b(?:class|id)\s*=\s*"[^"]*\b(?:paywall|regwall|subscriber-only|subscribers-only|premium-gate)\b[^"]*"/i,
];

const PAYWALL_TEXT_PATTERNS: RegExp[] = [
  /\bsubscribe (?:now )?to (?:continue|keep) reading\b/i,
  /\b(?:log|sign) ?in to (?:continue|keep) reading\b/i,
  /\bto continue reading,? (?:please )?(?:subscribe|log|sign|create)/i,
  /\bthis (?:article|content|story) is (?:only )?(?:available )?(?:for|to) (?:paid )?subscribers\b/i,
  /\bsubscribers[- ]only\b/i,
  /\b(?:create|register for) a free account to (?:continue|read)\b/i,
  /\bunlock (?:this|the full) (?:article|story)\b/i,
  /\byou(?:'|’)ve (?:reached|used) your (?:limit|free articles)\b/i,
  /\bread the full (?:article|story) (?:with|by) (?:a )?(?:subscription|subscribing)\b/i,
];

const CONSENT_TEXT_PATTERNS: RegExp[] = [
  /\baccept all (?:cookies)?\b/i,
  /\bmanage (?:cookie )?(?:preferences|settings|consent)\b/i,
  /\bwe (?:value|respect) your privacy\b/i,
  /\bby (?:continuing|clicking) .{0,80}\b(?:cookies|consent)\b/i,
  /\bwe use cookies\b/i,
];

export function detectPartialRead(input: { html: string; text: string }): PartialSignal[] {
  const signals: PartialSignal[] = [];
  if (PAYWALL_MARKUP_PATTERNS.some((pattern) => pattern.test(input.html))) signals.push("paywall_markup");
  if (PAYWALL_TEXT_PATTERNS.some((pattern) => pattern.test(input.text))) signals.push("paywall_text");
  if (input.text.length < CONSENT_WALL_MAX_CHARS && CONSENT_TEXT_PATTERNS.some((pattern) => pattern.test(input.text))) {
    signals.push("consent_wall");
  }
  if (input.text.length < VERY_SHORT_CHARS) signals.push("very_short");
  return signals;
}

export function partialReadMessage(charsRead: number): string {
  return `We may have read only part of this article (${charsRead.toLocaleString("en-US")} characters read).`;
}
