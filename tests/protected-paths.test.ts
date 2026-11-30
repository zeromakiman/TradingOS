import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BASELINE_REVISION, exportsPreferredRegion, formatViolation, isAppSource, PROTECTED_PATTERNS, protectedViolations } from "../scripts/check-protected-paths.mjs";

// Protected-path guard (scripts/check-protected-paths.mjs, `pnpm check:protected`): no V2.2 change may touch the
// migrations, the domain layer, the AI contracts, facts and prompts, or move the functions out of fra1.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FRA1 = { regions: ["fra1"] };

describe("protected paths", () => {
  it("compares with 474516f by default", () => {
    expect(BASELINE_REVISION).toBe("474516f8cd012d6f0ed56c89063f312d60930615");
  });

  it("self-test fixture: an edit under src/domain fails, naming the path; an unprotected src/components edit passes", () => {
    const violations = protectedViolations(["src/components/today/today-screen.tsx", "src/domain/x.ts"], FRA1);
    expect(violations).toEqual([{ path: "src/domain/x.ts", pattern: "src/domain/**" }]);
    expect(formatViolation(violations[0])).toContain("src/domain/x.ts");
    expect(protectedViolations(["src/components/today/today-screen.tsx"], FRA1)).toEqual([]);
  });

  it("protects migrations, the whole domain layer and the named AI files", () => {
    const protectedFiles = [
      "supabase/migrations/0042_new.sql",
      "src/domain/risk/deep/engine.ts",
      "src/ai/trade-review-contract.ts",
      "src/ai/monthly-review-context.ts",
      "src/ai/periodic-facts.ts",
      "src/ai/analysis-prompt.ts",
      "src/ai/evaluator-system-prompt.txt",
      "src/ai/evaluation.schema.json",
    ];
    expect(protectedViolations(protectedFiles, FRA1).map(v => v.path)).toEqual(protectedFiles);
  });

  it("leaves other AI, app and tooling files alone", () => {
    const free = ["src/ai/pricing.ts", "src/ai/sub/x-contract.ts", "src/ai/contract.ts", "src/app/(app)/today/page.tsx", "src/domainx/a.ts", "supabase/config.toml", "scripts/x.mjs", "docs/perf/BASELINE.md"];
    expect(protectedViolations(free, FRA1)).toEqual([]);
  });

  it("normalizes Windows separators and reports a path once", () => {
    expect(protectedViolations(["src\\domain\\x.ts", "./src/domain/x.ts"], FRA1)).toEqual([{ path: "src/domain/x.ts", pattern: "src/domain/**" }]);
  });

  it("fails when vercel.json regions are not exactly fra1, naming vercel.json regions", () => {
    for (const vercel of [{ regions: ["iad1"] }, { regions: ["fra1", "iad1"] }, { regions: "fra1" }, {}, null]) {
      const violations = protectedViolations([], vercel);
      expect(violations.map(v => v.path)).toEqual(["vercel.json regions"]);
      expect(formatViolation(violations[0])).toMatch(/^vercel\.json regions: .*must be \["fra1"\]$/);
    }
  });

  it("fails a region set under vercel.json functions, naming the function", () => {
    const vercel = { regions: ["fra1"], functions: { "src/app/api/**/*.ts": { maxDuration: 30 }, "src/app/(app)/today/page.tsx": { regions: ["iad1"] } } };
    const violations = protectedViolations([], vercel);
    expect(violations).toEqual([{ path: "vercel.json functions regions", function: "src/app/(app)/today/page.tsx", regions: ["iad1"] }]);
    expect(formatViolation(violations[0])).toContain('functions["src/app/(app)/today/page.tsx"] sets regions ["iad1"]');
    expect(protectedViolations([], { regions: ["fra1"], functions: { "src/app/api/**/*.ts": { regions: ["fra1"] } } })).toHaveLength(1);
  });

  it("fails a changed or new src/app file that exports preferredRegion, naming the path", () => {
    const page = "src/app/(app)/today/page.tsx";
    const sources = { [page]: 'export const preferredRegion = "iad1";\nexport default function Page() { return null; }\n', "src/app/(app)/journal/page.tsx": "export default function Page() {}\n" };
    const violations = protectedViolations([page, "src/app/(app)/journal/page.tsx", "src/components/x.tsx"], FRA1, sources);
    expect(violations).toEqual([{ path: page, export: "preferredRegion" }]);
    expect(formatViolation(violations[0])).toContain(page);
    // A deleted file (no content) and a file outside src/app are not read.
    expect(protectedViolations([page], FRA1, {})).toEqual([]);
    expect(protectedViolations(["src/lib/x.ts"], FRA1, { "src/lib/x.ts": 'export const preferredRegion = "iad1";' })).toEqual([]);
  });

  it("recognises every form of a preferredRegion export, and only exports", () => {
    for (const source of [
      'export const preferredRegion = ["iad1"];',
      "export let preferredRegion = 'auto';",
      "export function preferredRegion() {}",
      'const region = "iad1";\nexport { region as preferredRegion };',
      'export { preferredRegion } from "./region";',
      'export { dynamic, preferredRegion, revalidate };',
    ]) {
      expect(exportsPreferredRegion(source), source).toBe(true);
    }
    for (const source of ['const preferredRegion = "iad1";', "export { preferredRegion as region };", "export const preferredRegionNote = 1;", "// preferredRegion is not set"]) {
      expect(exportsPreferredRegion(source), source).toBe(false);
    }
    expect(["src/app/a/page.tsx", "src/app/route.ts", "src/app/x.mjs"].every(isAppSource)).toBe(true);
    expect(["src/app/globals.css", "src/components/a.tsx", "src/app/icon.svg"].some(isAppSource)).toBe(false);
  });

  it("matches a non-ASCII protected path as git prints it with core.quotePath=false", () => {
    expect(protectedViolations(["src/domain/é.ts"], FRA1)).toEqual([{ path: "src/domain/é.ts", pattern: "src/domain/**" }]);
  });

  it("lists the protected patterns of the owner decision (2026-11-20)", () => {
    expect(PROTECTED_PATTERNS).toEqual([
      "supabase/migrations/**", "src/domain/**", "src/ai/*-contract.ts", "src/ai/*-context.ts", "src/ai/periodic-facts.ts",
      "src/ai/analysis-prompt.ts", "src/ai/evaluator-system-prompt.txt", "src/ai/evaluation.schema.json",
    ]);
  });

  it("passes the repository's own vercel.json", () => {
    expect(protectedViolations([], JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8")))).toEqual([]);
  });
});
