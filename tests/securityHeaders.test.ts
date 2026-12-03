import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig, { SECURITY_HEADERS } from "@/next.config";

describe("security headers", () => {
  it("applies the headers to every route", async () => {
    const rules = await nextConfig.headers?.();
    expect(rules).toHaveLength(1);
    expect(rules?.[0].source).toBe("/:path*");
    expect(rules?.[0].headers).toEqual(SECURITY_HEADERS);
  });

  it("sets nosniff, a referrer policy, frame denial and a permissions policy", () => {
    const map = Object.fromEntries(SECURITY_HEADERS.map((header) => [header.key, header.value]));
    expect(map["X-Content-Type-Options"]).toBe("nosniff");
    expect(map["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(map["X-Frame-Options"]).toBe("DENY");
    expect(map["Permissions-Policy"]).toContain("camera=()");
    expect(map["Permissions-Policy"]).toContain("microphone=()");
    expect(map["Permissions-Policy"]).toContain("geolocation=()");
  });

  it("does not send a Content-Security-Policy yet", () => {
    expect(SECURITY_HEADERS.some((header) => header.key.toLowerCase() === "content-security-policy")).toBe(false);
  });

  it("hides the framework header", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...sourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry)) files.push(full);
  }
  return files;
}

describe("unsafe rendering and secrets in source", () => {
  const roots = ["app", "components", "lib"];
  const files = roots.flatMap((root) => sourceFiles(root));

  it("never renders raw HTML", () => {
    const offenders = files.filter((file) => /dangerouslySetInnerHTML|\.innerHTML\s*=|insertAdjacentHTML|document\.write/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("keeps API keys out of client components", () => {
    const clientFiles = files.filter((file) => /^\s*["']use client["']/.test(readFileSync(file, "utf8")));
    expect(clientFiles.length).toBeGreaterThan(0);
    const offenders = clientFiles.filter((file) => /process\.env|GEMINI_API_KEY|OPENALEX_API_KEY/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("never exposes secrets through NEXT_PUBLIC variables", () => {
    const offenders = files.filter((file) => /NEXT_PUBLIC_[A-Z_]*(KEY|SECRET|TOKEN)/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("mentions secret variable names only in the two server modules that use them", () => {
    const mentions = files.filter((file) => /GEMINI_API_KEY|OPENALEX_API_KEY/.test(readFileSync(file, "utf8")));
    expect(mentions.map((file) => file.replaceAll("\\", "/")).sort()).toEqual(["lib/gemini.ts", "lib/openalex.ts"]);
  });
});
