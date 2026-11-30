// Request-count comparison (repository tooling): the pure core of scripts/local-stack/request-baseline.mjs, tested by
// tests/request-check.test.ts. A route's count is the `calls` field of its `tos-perf` log line (src/lib/perf.ts): the
// Supabase calls the page render made. Document loads and client navigations (RSC requests) are counted and compared
// separately. A count above the committed baseline (docs/perf/request-baseline.json) fails unless an approved
// allowance (docs/perf/request-allowances.json) declares that extra read for that route and kind; a count below it
// passes and is reported as a drop.

/** The request kinds that are measured and compared; server actions are not. */
export const KINDS = Object.freeze(["document", "rsc"]);

/**
 * The `tos-perf` lines of a log text, in order: each line's JSON object (from its first `{`) whose `event` is
 * `tos-perf` and which has a string `route` and `kind` and an integer `calls`. Other output is skipped.
 */
export function parsePerfLines(text) {
  const lines = [];
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const start = raw.indexOf("{");
    if (start < 0 || !raw.includes("tos-perf")) continue;
    let value;
    try {
      value = JSON.parse(raw.slice(start));
    } catch {
      continue;
    }
    if (value && value.event === "tos-perf" && typeof value.route === "string" && typeof value.kind === "string" && Number.isInteger(value.calls)) {
      lines.push(value);
    }
  }
  return lines;
}

const isCount = value => Number.isInteger(value) && value >= 0;

/** The allowance entries of an allowances file (`{ allowances: [...] }`) or a bare list; none when absent. */
function allowanceList(allowances) {
  if (!allowances) return [];
  const list = Array.isArray(allowances) ? allowances : allowances.allowances;
  return Array.isArray(list) ? list : [];
}

/**
 * Compares measured counts with the baseline.
 *   baseline:   the baseline file, `{ routes: { [routeKey]: { document: n, rsc: n } } }`
 *   measured:   `{ [routeKey]: { document: n | n[], rsc: n | n[] } }`; an array holds repeat runs of one request
 *   allowances: the allowances file, `{ allowances: [{ id, route, kind, extra, reason, approved, approvedBy }] }`
 * Returns `{ failures, drops, allowed }`; every entry names the route, the kind and both counts. A failure's `reason`
 * is `increase` (above the baseline, no allowance), `beyond allowance` (above baseline + the allowance's extra),
 * `missing` (a baseline count without a measurement), `unstable` (repeat runs differ), `not in baseline` (a measured
 * route or kind the baseline does not hold) or `invalid` (not a non-negative integer).
 */
export function compareRequestCounts(baseline, measured, allowances) {
  const routes = baseline?.routes ?? {};
  const counts = measured ?? {};
  const grants = allowanceList(allowances);
  const failures = [];
  const drops = [];
  const allowed = [];

  for (const route of Object.keys(routes).sort()) {
    for (const kind of KINDS) {
      const base = routes[route]?.[kind];
      if (base === undefined) continue;
      const value = counts[route]?.[kind];
      if (!isCount(base)) {
        failures.push({ route, kind, baseline: base, measured: value ?? null, reason: "invalid" });
        continue;
      }
      if (value === undefined || value === null || (Array.isArray(value) && value.length === 0)) {
        failures.push({ route, kind, baseline: base, measured: null, reason: "missing" });
        continue;
      }
      const runs = Array.isArray(value) ? value : [value];
      if (!runs.every(isCount)) {
        failures.push({ route, kind, baseline: base, measured: value, reason: "invalid" });
        continue;
      }
      if (runs.some(run => run !== runs[0])) {
        failures.push({ route, kind, baseline: base, measured: runs[0], runs, reason: "unstable" });
        continue;
      }
      const count = runs[0];
      if (count < base) drops.push({ route, kind, baseline: base, measured: count });
      if (count <= base) continue;
      const grant = grants.find(entry => entry?.route === route && entry?.kind === kind && isCount(entry?.extra));
      if (!grant) failures.push({ route, kind, baseline: base, measured: count, reason: "increase" });
      else if (count - base > grant.extra) failures.push({ route, kind, baseline: base, measured: count, reason: "beyond allowance", allowance: grant });
      else allowed.push({ route, kind, baseline: base, measured: count, allowance: grant });
    }
  }

  for (const route of Object.keys(counts).sort()) {
    for (const kind of KINDS) {
      const value = counts[route]?.[kind];
      if (value === undefined || routes[route]?.[kind] !== undefined) continue;
      failures.push({ route, kind, baseline: null, measured: Array.isArray(value) ? value[0] ?? null : value, reason: "not in baseline" });
    }
  }
  return { failures, drops, allowed };
}

/**
 * Why the local stack cannot be measured, or null when it can. The caller probes and passes:
 *   stackSetUp:    .local/stack.json exists
 *   gatewayStatus: HTTP status of the gateway's /health (0 when unreachable)
 *   ownApp:        --start-app was passed, so :appPort must be free
 *   appPortOpen:   something listens on :appPort (read only with ownApp)
 *   appStatus:     HTTP status of the app's /login (0 when unreachable; read only without ownApp)
 * The message says how to start what is missing; the CLI exits 2 with it.
 */
export function stackUnavailable({ stackSetUp, gatewayStatus, ownApp, appPortOpen, appStatus, gatewayUrl, appUrl, appPort }) {
  const start = "node scripts/local-stack/start.mjs";
  if (!stackSetUp) return `The local stack is not set up (.local/stack.json is missing). Start it: ${start}`;
  if (gatewayStatus !== 200) return `The local gateway is not reachable at ${gatewayUrl}. Start the stack: ${start}`;
  if (ownApp) {
    return appPortOpen
      ? `Port ${appPort} is already in use, so --start-app cannot start the app. Leave out --start-app to measure the running app, or stop it first (node scripts/local-stack/stop.mjs stops one started by these scripts).`
      : null;
  }
  return appStatus === 200 ? null : `The app is not reachable at ${appUrl}. Pass --start-app to start it for this run (or start the stack first: ${start}).`;
}

const calls = value => (value === null || value === undefined ? "none" : `${value} call${value === 1 ? "" : "s"}`);

/** One human-readable line per finding of compareRequestCounts, or `["no difference"]` when it found none. */
export function formatComparison({ failures, drops, allowed }) {
  const lines = [];
  for (const f of failures) {
    const where = `${f.route} (${f.kind})`;
    if (f.reason === "missing") lines.push(`FAIL ${where}: no tos-perf line was measured (baseline ${calls(f.baseline)})`);
    else if (f.reason === "unstable") lines.push(`FAIL ${where}: unstable, repeat runs measured ${f.runs.join(" and ")} calls (baseline ${calls(f.baseline)})`);
    else if (f.reason === "not in baseline") lines.push(`FAIL ${where}: measured ${calls(f.measured)}, but the baseline has no count for it; record it at the baseline revision`);
    else if (f.reason === "invalid") lines.push(`FAIL ${where}: invalid count (measured ${JSON.stringify(f.measured)}, baseline ${JSON.stringify(f.baseline)})`);
    else if (f.reason === "beyond allowance") {
      lines.push(`FAIL ${where}: measured ${calls(f.measured)}, baseline ${calls(f.baseline)}; ${f.measured - f.baseline} more than the baseline, but allowance ${f.allowance.id ?? "?"} permits only +${f.allowance.extra}`);
    } else lines.push(`FAIL ${where}: measured ${calls(f.measured)}, baseline ${calls(f.baseline)}; ${f.measured - f.baseline} undeclared extra read${f.measured - f.baseline === 1 ? "" : "s"}`);
  }
  for (const a of allowed) {
    const approval = [a.allowance.approvedBy, a.allowance.approved].filter(Boolean).join(" ");
    lines.push(`ok   ${a.route} (${a.kind}): measured ${calls(a.measured)}, baseline ${calls(a.baseline)}; +${a.measured - a.baseline} within allowance ${a.allowance.id ?? "?"}${approval ? ` (${approval})` : ""}`);
  }
  for (const d of drops) lines.push(`drop ${d.route} (${d.kind}): measured ${calls(d.measured)}, baseline ${calls(d.baseline)}; ${d.baseline - d.measured} fewer`);
  return lines.length ? lines : ["no difference"];
}
