#!/usr/bin/env node
// Trading OS V2.2 closing suite (Epic 9 stories 3 and 5): runs the V2.2 browser checks against the RUNNING local app
// (http://127.0.0.1:3000) as the seeded synthetic users (scripts/local-stack/seed-v2.mjs), and reports every
// acceptance-criterion ID of _bmad-output/tradingos-ux-audit/acceptance-criteria.md as tested (with its checks) or as
// checked by hand (with the reason).
//
// Usage: node scripts/local-stack/acceptance/v22/run.mjs [--only=today,trade,...] [--out=<dir>]
//   Output: .local/acceptance/v22/<run-id>/ (or --out): one folder per check with its screenshots, the checks' logs,
//   results.json and summary.md. Prints no credential.
// Writes made by the checks, all on synthetic users and through the app's own actions: forms records two live trades
// with a screenshot (the PT6 forced-failure path), review-ai saves Today's plan notes, settings-navigation saves an AI
// limit and restores it. Exit code 0 when no check failed.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LOCAL } from "../../lib.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHECKS = ["today", "trade", "journal", "edge-accounts", "review-ai", "forms", "settings-navigation", "consistency", "accessibility"];

/** Every acceptance-criterion ID, in document order. */
const CRITERIA = [
  "G1", "G2", "G3", "G4", "G5", "G6",
  "TD1", "TD2", "TD3", "TD4", "TD5", "TD6", "TD7", "TD8", "TD-S", "TD9",
  "J1", "J2", "J3", "J4", "J5", "J6", "J7", "J8", "J9",
  "T1", "T2", "T3", "T4", "T5", "T6", "T7",
  "E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8",
  "A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8", "A9",
  "R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8", "R9", "R-INC",
  "PT1", "PT2", "PT3", "PT4", "PT5", "PT6", "PT7",
  "S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8",
];

/** Criteria covered outside the browser checks, or by a person. */
const ELSEWHERE = {
  G1: "Request check: node scripts/local-stack/request-baseline.mjs --check (every route against 474516f)",
  G2: "By hand: production timing by the story 1.1 method after the owner-approved release (fra1)",
  G3: "Unit suites: the full Vitest run (Risk Engine parity, safeguards, AI accounting and consent)",
  G4: "Request check and the forms (PT6) and review-ai (R6) write checks",
  G5: "accessibility check (automated part); by hand: the owner's screen-reader pass",
  G6: "consistency check (C3) and tests/v22-voice-and-tone.test.ts",
  TD4: "consistency check C1: Today's cumulative P&L split at 0 in the profit and loss colours of EDGE's and the account's charts",
};

/** Checks that need something the local stack can't provide; the reason is reported with the criterion. */
const BY_HAND = {
  R7: "Needs AI available (AI is off for the local deployment); the picker is covered by tests/v2-ai-review-epic6.test.ts",
  S2: "Turning AI on (the consent dialog) needs AI available; the dialog is covered by tests/v2-v1-replacements-ai-settings.test.ts",
  PT6: "Camera capture on a real phone (Take photo opens the camera)",
};

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const only = arg("only")?.split(",") ?? CHECKS;
const runId = new Date().toISOString().replace(/[:.]/g, "-");
const out = arg("out") ?? path.join(LOCAL, "acceptance", "v22", runId);
fs.mkdirSync(out, { recursive: true });

/** `PASS TD1 above the fold · …` → { ok, id: "TD1", name: "TD1 above the fold" }. */
function parse(line) {
  const match = /^(PASS|FAIL) (.+)$/.exec(line.trim());
  if (!match) return null;
  const name = match[2].split(" · ")[0].replace(/\s+\{.*$/, "").trim();
  const id = /^(TD-S|R-INC|[A-Z]{1,2}\d+)\b/.exec(name)?.[1] ?? null;
  return { ok: match[1] === "PASS", id, name, line: line.trim() };
}

const results = [];
for (const check of only) {
  const dir = path.join(out, check);
  console.log(`[v22] ${check} …`);
  const run = spawnSync(process.execPath, [path.join(HERE, `${check}.mjs`), dir], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const log = `${run.stdout ?? ""}${run.stderr ?? ""}`;
  fs.writeFileSync(path.join(out, `${check}.log`), log);
  const lines = log.split(/\r?\n/).map(parse).filter(Boolean);
  for (const line of lines) results.push({ check, ...line });
  const failed = lines.filter(line => !line.ok).length;
  // A check exits 1 after reporting a failure; a non-zero exit without one means it stopped early.
  const crashed = run.status !== 0 && failed === 0;
  if (crashed) results.push({ check, ok: false, id: null, name: `${check} stopped (exit ${run.status})`, line: log.split(/\r?\n/).filter(Boolean).slice(-3).join(" ") });
  console.log(`[v22] ${check}: ${lines.length - failed}/${lines.length} passed${crashed ? `, stopped with exit ${run.status}` : ""}`);
}

// The accessibility check reports findings, not PASS lines: no finding on a route is its pass.
const a11y = path.join(out, "accessibility", "a11y-findings.json");
if (fs.existsSync(a11y)) {
  const { findings } = JSON.parse(fs.readFileSync(a11y, "utf8"));
  results.push({ check: "accessibility", ok: findings.length === 0, id: "G5", name: `G5 automated audit: ${findings.length} finding(s)`, line: "" });
}

const rows = CRITERIA.map(id => {
  const own = results.filter(result => result.id === id);
  if (own.length) {
    const failed = own.filter(result => !result.ok);
    const status = failed.length ? "FAIL" : BY_HAND[id] ? "tested · part by hand" : "tested";
    return { id, status, detail: `${own.length - failed.length}/${own.length} checks${BY_HAND[id] ? ` · by hand: ${BY_HAND[id]}` : ""}${failed.length ? ` · failed: ${failed.map(result => result.name).join("; ")}` : ""}` };
  }
  if (ELSEWHERE[id]) return { id, status: "elsewhere", detail: ELSEWHERE[id] };
  if (BY_HAND[id]) return { id, status: "by hand", detail: BY_HAND[id] };
  return { id, status: "MISSING", detail: "no check" };
});
const failures = results.filter(result => !result.ok);
const summary = [
  `# Trading OS V2.2 closing suite · ${runId}`,
  "",
  `${results.length - failures.length}/${results.length} checks passed.`,
  "",
  "| Criterion | Status | Evidence |",
  "|---|---|---|",
  ...rows.map(row => `| ${row.id} | ${row.status} | ${row.detail.replace(/\|/g, "/")} |`),
  "",
  ...(failures.length ? ["## Failed checks", "", ...failures.map(result => `- ${result.check}: ${result.line || result.name}`)] : []),
].join("\n");
fs.writeFileSync(path.join(out, "results.json"), JSON.stringify({ runId, results, criteria: rows }, null, 2));
fs.writeFileSync(path.join(out, "summary.md"), summary);
console.log(`[v22] ${results.length - failures.length}/${results.length} checks passed; criteria: ${rows.filter(row => row.status.startsWith("tested")).length} tested, ${rows.filter(row => row.status === "elsewhere").length} elsewhere, ${rows.filter(row => row.status === "by hand").length} by hand, ${rows.filter(row => row.status === "MISSING" || row.status === "FAIL").length} missing or failed`);
console.log(`[v22] summary: ${path.relative(process.cwd(), path.join(out, "summary.md"))}`);
process.exitCode = failures.length ? 1 : 0;
