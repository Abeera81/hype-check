function channel(value: number): number {
  const scaled = value / 255;
  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const clean = hex.replace("#", "");
  const red = parseInt(clean.slice(0, 2), 16);
  const green = parseInt(clean.slice(2, 4), 16);
  const blue = parseInt(clean.slice(4, 6), 16);
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

export function contrastRatio(foreground: string, background: string): number {
  const a = luminance(foreground);
  const b = luminance(background);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

export function readTokens(css: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  const rootStart = css.indexOf(":root");
  const rootEnd = css.indexOf("}", rootStart);
  const block = css.slice(rootStart, rootEnd);
  for (const line of block.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("--")) continue;
    const colon = trimmed.indexOf(":");
    const name = trimmed.slice(2, colon).trim();
    const value = trimmed.slice(colon + 1).replace(";", "").trim();
    if (value.startsWith("#")) tokens[name] = value;
  }
  return tokens;
}
