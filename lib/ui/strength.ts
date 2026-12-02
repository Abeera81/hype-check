import type { Strength } from "@/lib/schemas";

export const STRENGTH_STEPS: Array<{ value: Strength; name: string; short: string }> = [
  { value: 0, name: "No link", short: "No link" },
  { value: 1, name: "Linked", short: "Linked" },
  { value: 2, name: "May cause", short: "May cause" },
  { value: 3, name: "Causes", short: "Causes" },
];

export function strengthName(strength: Strength): string {
  return STRENGTH_STEPS[strength].name;
}
