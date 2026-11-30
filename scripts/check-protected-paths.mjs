#!/usr/bin/env node
// Protected-path guard (V2.2): fails when the working tree differs from the baseline revision under a protected path
// (migrations, the domain layer, the AI contracts, facts and prompts), or when the functions may run outside fra1:
// vercel.json `regions` other than ["fra1"], `regions` under vercel.json `functions`, or a changed or untracked file
// under src/app that exports a route segment `preferredRegion`. Owner decision 2026-11-20; see docs/perf/BASELINE.md.
//
// Usage: node scripts/check-protected-paths.mjs [--base=<revision>]
//   Compares `git diff --name-only --no-renames <base>` (committed and uncommitted changes, both sides of a rename)
//   plus untracked files with the protected patterns, reads the working tree's vercel.json, and reads the changed or
//   untracked source files under src/app. git runs with core.quotePath=false (and -z), so a non-ASCII path is
//   matched as itself, not in git's quoted octal form.
//   Exits 0 when nothing protected changed, 1 naming each violation, 2 when git cannot compare with <base>.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BASELINE_REVISION = "474516f8cd012d6f0ed56c89063f312d60930615";

/** Repository-relative globs: `**` is any number of segments, `*` anything within one segment. */
export const PROTECTED_PATTERNS = Object.freeze([
  "supabase/migrations/**",
  "src/domain/**",
  "src/ai/*-contract.ts",
  "src/ai/*-context.ts",
  "src/ai/periodic-facts.ts",
  "src/ai/analysis-prompt.ts",
  "src/ai/evaluator-system-prompt.txt",
  "src/ai/evaluation.schema.json",
]);

/** The only regions vercel.json may name, in this order. */
export const REQUIRED_REGIONS = Object.freeze(["fra1"]);

const REGIONS = "vercel.json regions";
const FUNCTION_REGIONS = "vercel.json functions regions";

/** Source files under src/app, whose content is checked for a `preferredRegion` export. */
const APP_SOURCE = /^src\/app\/.+\.[cm]?[jt]sx?$/;

function globToRegExp(glob) {
  let source = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      source += ".*";
      i++;
    } else if (c === "*") source += "[^/]*";
    else source += c.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${source}$`);
}

const MATCHERS = PROTECTED_PATTERNS.map(pattern => ({ pattern, test: globToRegExp(pattern) }));

const normalize = file => String(file).trim().replace(/\\/g, "/").replace(/^\.\//, "");

/** Whether a changed path is a source file under src/app, whose content the guard reads. */
export function isAppSource(file) {
  return APP_SOURCE.test(normalize(file));
}

/**
 * Whether module source text exports a route segment `preferredRegion`: `export const|let|var preferredRegion`,
 * `export function preferredRegion`, or `preferredRegion` as an exported name in an `export { ... }` list (also
 * `x as preferredRegion` and re-exports). Comments are not stripped, so a commented-out export fails too, which errs
 * on the safe side.
 */
export function exportsPreferredRegion(source) {
  const text = String(source ?? "");
  if (/\bexport\s+(?:const|let|var|(?:async\s+)?function\s*\*?)\s*preferredRegion\b/.test(text)) return true;
  for (const list of text.matchAll(/\bexport\s*\{([^}]*)\}/g)) {
    if (list[1].split(",").some(entry => /(?:^|\s)preferredRegion$/.test(entry.trim()))) return true;
  }
  return false;
}

/**
 * Violations of the guard:
 *   - `{ path, pattern }` for each changed path that matches a protected pattern;
 *   - `{ path: "vercel.json regions", regions }` when the parsed vercel.json is missing (null) or its `regions` is not
 *     exactly `["fra1"]`;
 *   - `{ path: "vercel.json functions regions", function, regions }` for each `functions` entry that sets `regions`;
 *   - `{ path, export: "preferredRegion" }` for each changed src/app source file whose content exports
 *     `preferredRegion`.
 * `sources` maps a changed path to its working-tree content; a changed path without content (deleted) is not read.
 */
export function protectedViolations(paths, vercelJson, sources = {}) {
  const violations = [];
  const seen = new Set();
  const contents = new Map(Object.entries(sources ?? {}).map(([file, text]) => [normalize(file), text]));
  for (const file of (paths ?? []).map(normalize).filter(Boolean)) {
    if (seen.has(file)) continue;
    seen.add(file);
    const hit = MATCHERS.find(matcher => matcher.test.test(file));
    const content = contents.get(file);
    if (hit) violations.push({ path: file, pattern: hit.pattern });
    else if (isAppSource(file) && typeof content === "string" && exportsPreferredRegion(content)) violations.push({ path: file, export: "preferredRegion" });
  }
  const vercel = vercelJson && typeof vercelJson === "object" ? vercelJson : null;
  const regions = vercel?.regions;
  const regionsOk = Array.isArray(regions) && regions.length === REQUIRED_REGIONS.length && regions.every((region, i) => region === REQUIRED_REGIONS[i]);
  if (!regionsOk) violations.push({ path: REGIONS, regions: regions ?? null });
  const functions = vercel?.functions && typeof vercel.functions === "object" ? vercel.functions : {};
  for (const [pattern, config] of Object.entries(functions)) {
    if (config && typeof config === "object" && Object.hasOwn(config, "regions")) {
      violations.push({ path: FUNCTION_REGIONS, function: pattern, regions: config.regions ?? null });
    }
  }
  return violations;
}

/** One line per violation. */
export function formatViolation(violation) {
  const fra1 = JSON.stringify(REQUIRED_REGIONS);
  if (violation.path === REGIONS) {
    return `${REGIONS}: ${violation.regions === null ? "missing (vercel.json absent, unreadable or without regions)" : JSON.stringify(violation.regions)}; must be ${fra1}`;
  }
  if (violation.path === FUNCTION_REGIONS) {
    return `${FUNCTION_REGIONS}: functions[${JSON.stringify(violation.function)}] sets regions ${JSON.stringify(violation.regions)}; no function may set its own regions (all run in ${fra1})`;
  }
  if ("export" in violation) {
    return `${violation.path}: exports preferredRegion, a route-level region override; every function runs in ${fra1}`;
  }
  return `${violation.path}: protected path (${violation.pattern}) changed against the baseline`;
}

function git(root, args) {
  const result = spawnSync("git", ["-c", "core.quotePath=false", ...args], { cwd: root, encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    return { ok: false, error: (result.stderr || result.error?.message || `git exited with ${result.status}`).trim() };
  }
  return { ok: true, lines: result.stdout.split("\0").filter(Boolean) };
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const base = process.argv.find(value => value.startsWith("--base="))?.slice("--base=".length) || BASELINE_REVISION;
  const changed = git(root, ["diff", "--name-only", "--no-renames", "-z", base, "--"]);
  const untracked = git(root, ["ls-files", "--others", "--exclude-standard", "-z"]);
  if (!changed.ok || !untracked.ok) {
    console.error(`Protected paths: cannot compare with ${base}: ${changed.error ?? untracked.error}`);
    console.error("Fetch the baseline revision (git fetch origin) or pass --base=<revision>.");
    process.exitCode = 2;
    return;
  }
  let vercelJson = null;
  try {
    vercelJson = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  } catch {
    vercelJson = null;
  }
  const files = [...changed.lines, ...untracked.lines];
  const sources = {};
  for (const file of files.filter(isAppSource)) {
    try {
      sources[file] = fs.readFileSync(path.join(root, file), "utf8");
    } catch {
      // deleted in the working tree: it exports nothing
    }
  }
  const violations = protectedViolations(files, vercelJson, sources);
  for (const violation of violations) console.error(`FAIL ${formatViolation(violation)}`);
  if (violations.length) {
    console.error(`Protected paths: ${violations.length} violation${violations.length === 1 ? "" : "s"} against ${base.slice(0, 7)} (${files.length} changed file${files.length === 1 ? "" : "s"} checked).`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `Protected paths: no protected change against ${base.slice(0, 7)} (${files.length} changed file${files.length === 1 ? "" : "s"} checked); ${REGIONS} are ${JSON.stringify(REQUIRED_REGIONS)} and no function or route sets its own region.`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
