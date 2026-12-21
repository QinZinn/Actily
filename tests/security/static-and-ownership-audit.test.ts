import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC_DIR = path.resolve(process.cwd(), "src");

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (/\.(ts|tsx|js|jsx|json)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe("Task 9: Static security, ownership & global constraints audit", () => {
  const srcFiles = walkFiles(SRC_DIR);

  it("contains zero hard-coded AI model names anywhere in src/", () => {
    const forbiddenModelPattern =
      /\b(gpt-[0-9]|claude-[0-9a-z-]|gemini-[0-9a-z-]|llama-[0-9]|mistral-|deepseek-|qwen-|o1-|o3-)/i;

    const offenders: string[] = [];
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, "utf8");
      if (forbiddenModelPattern.test(content)) {
        offenders.push(path.relative(process.cwd(), file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("never uses dangerouslySetInnerHTML in src/", () => {
    const offenders: string[] = [];
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, "utf8");
      if (content.includes("dangerouslySetInnerHTML")) {
        offenders.push(path.relative(process.cwd(), file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("does not implement understanding percentage or 85% mastery cutoff logic in src/", () => {
    const forbiddenMastery = /(understanding percentage|masteryPercentage|85%\s*cutoff|score\s*>=\s*85)/i;
    const offenders: string[] = [];
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, "utf8");
      if (forbiddenMastery.test(content)) {
        offenders.push(path.relative(process.cwd(), file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("enforces session authentication on every protected API route handler", () => {
    const apiDir = path.join(SRC_DIR, "app", "api");
    const routeFiles = walkFiles(apiDir).filter((f) => f.endsWith("route.ts"));
    const publicRoutes = new Set([
      path.join("src", "app", "api", "auth", "login", "route.ts"),
      path.join("src", "app", "api", "auth", "register", "route.ts"),
      path.join("src", "app", "api", "auth", "logout", "route.ts"),
      path.join("src", "app", "api", "health", "route.ts"),
    ]);

    const unprotected: string[] = [];
    for (const file of routeFiles) {
      const rel = path.relative(process.cwd(), file);
      if (publicRoutes.has(rel)) continue;
      const content = fs.readFileSync(file, "utf8");
      const hasSessionGuard =
        content.includes("requireSessionUser") ||
        content.includes("getOrCreateSessionUser");
      if (!hasSessionGuard) {
        unprotected.push(rel);
      }
    }
    expect(unprotected).toEqual([]);
  });
});
