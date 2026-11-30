#!/usr/bin/env node
// Request-count baseline and check (V2.2 story 1; docs/perf/BASELINE.md). Counts the Supabase calls of every V2.2
// route on the LOCAL seeded stack from the app's own `tos-perf` log lines (src/lib/perf.ts, one per stamped request,
// written by `next dev` into .local/logs/app.log), for a document load and for a client navigation (RSC request)
// separately, and records them in docs/perf/request-baseline.json or compares them with it.
//
// Usage: node scripts/local-stack/request-baseline.mjs --record|--check [--start-app] [--browser=edge|chrome] [--headed]
//   --record     measures and writes docs/perf/request-baseline.json. Refused unless the application code (src/,
//                next.config.ts, pnpm-lock.yaml) equals the baseline revision 474516f.
//   --check      measures and compares with the baseline and docs/perf/request-allowances.json (approved extra reads).
//                Exits 1 naming each route and kind whose count rose beyond its allowance, is missing or is unstable.
//   --start-app  starts `next dev` on 127.0.0.1:3000 for this run with the environment of control.mjs startApp, logging
//                into .local/logs/app.log, and stops it afterwards. Without it the app must already run on :3000 and
//                write its output into .local/logs/app.log (`npx pnpm@11.19.0 dev >> .local/logs/app.log 2>&1` after
//                env.mjs); an app started by startApp (screenshot.mjs, browser-smoke.mjs) does not, see startLoggedApp.
// Requires the local stack (node scripts/local-stack/start.mjs) and the seed-v2 user that has showcase ids
// (node scripts/local-stack/seed-v2.mjs). Exits 2 when the stack, the app or its log is unavailable. The user's
// credentials are read from .local/seed-v2-users.json inside this script and are never printed; the baseline holds
// route keys and counts only (no id, no email).
//
// Each route gets one warm-up (a document load and a client navigation, which also compiles it), then each kind is
// measured twice; two runs that differ are reported as unstable instead of guessed. A document load is `page.goto`. A
// client navigation is the one the app makes: from a page loaded as a document (/settings, or /journal when the target
// is /settings), once the log is quiet, `window.next.router.push(url)` in the page. Its RSC request carries
// Next-Router-State-Tree, so the shared (app) layout is not rendered again. Only one run may measure at a time
// (.local/pids/request-baseline.pid, created exclusively): a second one would add its requests' lines to this run's.
// Non-Today routes run in All Accounts; Today runs in All Accounts and in the FTMO account (`tos_account` cookie).
// `--check` exits 2 when the seeded user's datasetVersion or seededAt day differs from the baseline's `seed`.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { BASELINE_REVISION } from "../check-protected-paths.mjs";
import { compareRequestCounts, formatComparison, KINDS, parsePerfLines, stackUnavailable } from "../request-check.mjs";
import { launchBrowser, signIn } from "./acceptance/harness.mjs";
import { listeningPid, restoreTrackedFiles, snapshotTrackedFiles } from "./control.mjs";
import {
  APP_URL, GATEWAY_URL, LOCAL, PATHS, PORTS, REPO, httpStatus, imageName, isAlive, killTree, logFile, pidFile, portOpen, readPid, readStack, sleep, spawnDetached, tail,
  waitFor,
} from "./lib.mjs";

const BASELINE_FILE = path.join(REPO, "docs", "perf", "request-baseline.json");
const ALLOWANCES_FILE = path.join(REPO, "docs", "perf", "request-allowances.json");
const APP_LOG = logFile("app");
const NAV_TIMEOUT = 180_000; // the first request to each dev route compiles it
const LINE_TIMEOUT = 60_000;
const SETTLE_MS = 750;
const QUIET_MS = 1_000;
const RUNS = 2;
const TRADE_STATES = ["todayWaiting", "todayReady", "todayPlannedLive", "todayLiveFirst", "todayClosed", "liveFirstReviewed"];
const ONE_ACCOUNT_RANGES = ["w", "m", "y", "all"];
/** Application inputs that must equal the baseline revision before a baseline is recorded. */
const APP_CODE = ["src", "next.config.ts", "pnpm-lock.yaml"];

const flag = name => process.argv.includes(`--${name}`);
const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");
const out = message => console.log(`[requests] ${message}`);

/** The stack, the app or its log is not available (exit 2). */
class Unavailable extends Error {}
/** A usage or precondition error (exit 1). */
class Refused extends Error {}

/**
 * The measured routes: `key` names the baseline entry (the logged route, plus `#<variant>` where one logged route is
 * measured more than once), `route` is the route the tos-perf line logs, `url` the path opened.
 */
function routeList({ accounts, trades }) {
  const ftmo = accounts.ftmo;
  const all = "all";
  return [
    { key: "/today#all-accounts:d", route: "/today", url: "/today", account: all },
    { key: "/today#all-accounts:w", route: "/today", url: "/today?range=w", account: all },
    { key: "/today#one-account:d", route: "/today", url: "/today", account: ftmo },
    ...ONE_ACCOUNT_RANGES.map(range => ({ key: `/today#one-account:${range}`, route: "/today", url: `/today?range=${range}`, account: ftmo })),
    { key: "/journal", route: "/journal", url: "/journal", account: all },
    { key: "/edge", route: "/edge", url: "/edge", account: all },
    { key: "/accounts", route: "/accounts", url: "/accounts", account: all },
    { key: "/accounts/:id", route: "/accounts/:id", url: `/accounts/${ftmo}`, account: all },
    { key: "/review", route: "/review", url: "/review", account: all },
    ...TRADE_STATES.map(state => ({ key: `/trades/:id#${state}`, route: "/trades/:id", url: `/trades/${trades[state]}`, account: all })),
    { key: "/trades/new", route: "/trades/new", url: "/trades/new", account: all },
    { key: "/trades/live/new", route: "/trades/live/new", url: "/trades/live/new", account: all },
    { key: "/settings", route: "/settings", url: "/settings", account: all },
  ];
}

/** The seed-v2 user with showcase ids; its credentials stay in this process. */
function seededUser() {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(path.join(LOCAL, "seed-v2-users.json"), "utf8"));
  } catch {
    throw new Unavailable("No .local/seed-v2-users.json. Seed the synthetic users: node scripts/local-stack/seed-v2.mjs");
  }
  if (data.project !== GATEWAY_URL) throw new Unavailable(`.local/seed-v2-users.json belongs to another project. Seed the local stack: node scripts/local-stack/seed-v2.mjs`);
  // The scenario user (seed-v2.mjs) has no live trades, so it lacks showcase states the routes need.
  const user = data.users?.find(u => !u.scenario && u.showcase?.accounts && u.showcase?.trades && u.email && u.password);
  if (!user) throw new Unavailable("No seeded user with showcase ids. Seed one: node scripts/local-stack/seed-v2.mjs");
  const missing = ["ftmo"].filter(k => !user.showcase.accounts[k]).concat(TRADE_STATES.filter(k => !user.showcase.trades[k]));
  if (missing.length) throw new Unavailable(`The seeded user has no showcase id for ${missing.join(", ")}. Re-seed: node scripts/local-stack/seed-v2.mjs --reset-users`);
  return { email: user.email, password: user.password, showcase: user.showcase, datasetVersion: user.datasetVersion ?? null, seededOn: user.seededAt?.slice(0, 10) ?? null };
}

function git(args) {
  const r = spawnSync("git", args, { cwd: REPO, encoding: "utf8", windowsHide: true });
  if (r.status !== 0) throw new Refused(`git ${args[0]} failed: ${(r.stderr || "").trim()}`);
  return r.stdout.split(/\r?\n/).filter(Boolean);
}

// ---------------------------------------------------------------------------------------------------------------
// app.log reading
// ---------------------------------------------------------------------------------------------------------------
/** Set once any tos-perf line was read: the app writes its lines into app.log. */
let sawPerfLine = false;

const logSize = () => {
  try {
    return fs.statSync(APP_LOG).size;
  } catch {
    return 0;
  }
};

/** Complete lines appended since `offset`: `{ lines, next }` (a partial last line is left for the next read). */
function readLog(offset) {
  const size = logSize();
  const start = size < offset ? 0 : offset; // the log was truncated or replaced
  if (size <= start) return { lines: [], next: start };
  const fd = fs.openSync(APP_LOG, "r");
  try {
    const buffer = Buffer.alloc(size - start);
    fs.readSync(fd, buffer, 0, buffer.length, start);
    const end = buffer.lastIndexOf(0x0a);
    if (end < 0) return { lines: [], next: start };
    const lines = parsePerfLines(buffer.subarray(0, end + 1).toString("utf8"));
    if (lines.length) sawPerfLine = true;
    return { lines, next: start + end + 1 };
  } finally {
    fs.closeSync(fd);
  }
}

/** Waits until no tos-perf line was appended for QUIET_MS (at most 20 s); returns the offset to read from. */
async function quiet(offset) {
  let next = offset;
  let lastLine = Date.now();
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const read = readLog(next);
    next = read.next;
    if (read.lines.length) lastLine = Date.now();
    else if (Date.now() - lastLine >= QUIET_MS) break;
    await sleep(200);
  }
  return next;
}

/** The tos-perf lines matching `match` appended since `offset`, once at least one arrived and SETTLE_MS passed. */
async function linesAfter(offset, match) {
  const found = [];
  let next = offset;
  const deadline = Date.now() + LINE_TIMEOUT;
  let settleUntil = null;
  while (Date.now() < deadline) {
    const read = readLog(next);
    next = read.next;
    found.push(...read.lines.filter(match));
    if (found.length && settleUntil === null) settleUntil = Date.now() + SETTLE_MS;
    if (settleUntil !== null && Date.now() >= settleUntil) break;
    await sleep(150);
  }
  return { found, next };
}

// ---------------------------------------------------------------------------------------------------------------
// Measuring
// ---------------------------------------------------------------------------------------------------------------
const SESSION_LOST = "the session was lost (redirected to /login)";
const onLogin = page => new URL(page.url()).pathname.startsWith("/login");

/** A `page.goto` document load of `url`; returns its HTTP status, throws when the session was lost. */
async function loadDocument(page, url) {
  const response = await page.goto(url, { waitUntil: "load" });
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  if (onLogin(page)) throw new Error(SESSION_LOST);
  return response?.status() ?? 0;
}

/** The page a client navigation starts from: /settings, or /journal when the target is /settings. */
const originOf = spec => (spec.route === "/settings" ? "/journal" : "/settings");
const pathAndSearch = url => `${url.pathname}${url.search}`;

/**
 * A client navigation to `spec.url` the way the app makes one: `window.next.router.push` in the loaded page. Returns
 * the HTTP status of its RSC request, which must carry Next-Router-State-Tree (no bare `RSC: 1` request) and answer
 * with a flight. Router pushes add the `_rsc` parameter themselves, so Next's 307 for an RSC request without it does
 * not occur here.
 */
async function navigate(page, spec) {
  const target = new URL(spec.url, APP_URL);
  const answer = page.waitForResponse(
    response => {
      const headers = response.request().headers();
      return headers.rsc === "1" && headers["next-router-prefetch"] === undefined && new URL(response.url()).pathname === target.pathname;
    },
    { timeout: NAV_TIMEOUT },
  );
  answer.catch(() => {});
  await page.evaluate(url => {
    window.next.router.push(url);
  }, spec.url);
  const response = await answer;
  const status = response.status();
  await response.finished().catch(() => {});
  await page.waitForURL(url => pathAndSearch(url) === pathAndSearch(target) || url.pathname.startsWith("/login"), { timeout: NAV_TIMEOUT });
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  if (onLogin(page)) throw new Error(SESSION_LOST);
  if (response.request().headers()["next-router-state-tree"] === undefined) throw new Error("the navigation's RSC request carried no Next-Router-State-Tree");
  const type = String(response.headers()["content-type"] ?? "");
  if (status < 400 && !type.includes("text/x-component")) throw new Error(`not an RSC answer (HTTP ${status}, ${type || "no content type"})`);
  return status;
}

async function measureOnce(env, spec, kind) {
  const { context, page, base } = env;
  await context.addCookies([{ name: "tos_account", value: spec.account, url: base, sameSite: "Lax" }]);
  let offset;
  let status;
  try {
    if (kind === "document") {
      offset = await quiet(logSize());
      status = await loadDocument(page, spec.url);
    } else {
      const origin = originOf(spec);
      const originStatus = await loadDocument(page, origin);
      if (originStatus >= 400 || originStatus === 0) throw new Error(`HTTP ${originStatus} loading the origin page ${origin}`);
      await page.waitForFunction(() => typeof window.next?.router?.push === "function", null, { timeout: 60_000 });
      // The origin page's own line and anything it fetches after loading (prefetches) are not counted.
      offset = await quiet(logSize());
      status = await navigate(page, spec);
    }
  } catch (error) {
    await page.goto("about:blank").catch(() => {});
    throw error;
  }
  const { found } = await linesAfter(offset, line => line.route === spec.route && line.kind === kind);
  // Leaves the page so nothing it does in the background is counted with the next request.
  await page.goto("about:blank").catch(() => {});
  if (status >= 400 || status === 0) throw new Error(`HTTP ${status}`);
  if (found.length !== 1) throw new Error(found.length ? `${found.length} tos-perf lines for one request (counts ${found.map(l => l.calls).join(", ")})` : "no tos-perf line");
  return found[0].calls;
}

async function measureAll(env, specs, { ownApp }) {
  const measured = {};
  const errors = [];
  for (const spec of specs) {
    // Warm-up: compiles the route and fills per-instance caches; not counted.
    for (const kind of KINDS) {
      try {
        await measureOnce(env, spec, kind);
      } catch (error) {
        // Before the first tos-perf line was read, only a missing line means the app does not log into app.log; any
        // other error (a lost session, an HTTP error) is reported as itself.
        if (!sawPerfLine && error.message === "no tos-perf line") {
          const advice = ownApp ? "Check that TOS_PERF_LOG is not set to off." : "Stop it and rerun with --start-app.";
          throw new Unavailable(`No tos-perf line reached ${path.relative(REPO, APP_LOG)}: the app on :${PORTS.app} does not log there (or TOS_PERF_LOG=off). ${advice}`);
        }
        if (!sawPerfLine) throw new Refused(`${spec.key} (${kind}) warm-up: ${error.message.split("\n")[0]}`);
        if (!/no tos-perf line|tos-perf lines/.test(String(error.message))) errors.push(`${spec.key} (${kind}) warm-up: ${error.message.split("\n")[0]}`);
      }
    }
    measured[spec.key] = {};
    for (const kind of KINDS) {
      const runs = [];
      for (let run = 1; run <= RUNS; run++) {
        // A second line for the same route (a load the browser started on its own) makes the run unreadable; it is
        // measured once more, and reported when that happens again.
        for (let attempt = 1; attempt <= 2; attempt++) {
          try {
            runs.push(await measureOnce(env, spec, kind));
            break;
          } catch (error) {
            const message = error.message.split("\n")[0];
            if (attempt === 1 && /tos-perf lines for one request/.test(message)) {
              out(`${spec.key} (${kind}) run ${run}: ${message}; measuring it again`);
              continue;
            }
            errors.push(`${spec.key} (${kind}) run ${run}: ${message}`);
            break;
          }
        }
      }
      if (runs.length === RUNS) measured[spec.key][kind] = runs;
    }
    const shown = KINDS.map(kind => `${kind} ${measured[spec.key][kind]?.join("/") ?? "-"}`).join(", ");
    out(`${spec.key}: ${shown}`);
  }
  return { measured, errors };
}

// ---------------------------------------------------------------------------------------------------------------
// The dev server
// ---------------------------------------------------------------------------------------------------------------
/**
 * Starts `next dev --hostname 127.0.0.1` (what `pnpm dev` runs) with the environment of control.mjs startApp: local
 * Supabase variables only, AI off, the no-openai-network preload. Unlike startApp it runs Next's CLI with node directly
 * instead of through a detached cmd.exe: on Windows a detached shell gives the server a console of its own, so its
 * output (and with it every tos-perf line) never reaches .local/logs/app.log.
 */
async function startLoggedApp(stack) {
  const guard = pathToFileURL(path.join(REPO, "scripts", "no-openai-network.mjs")).href;
  const env = {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: GATEWAY_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: stack.publishableKey, SUPABASE_SECRET_KEY: stack.secretKey,
    AI_ENABLED: "false", OPENAI_API_KEY: "", NEXT_TELEMETRY_DISABLED: "1", BROWSER: "none",
    NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import=${guard}`.trim(),
  };
  delete env.TOS_PERF_LOG;
  const next = path.join(REPO, "node_modules", "next", "dist", "bin", "next");
  if (!fs.existsSync(next)) throw new Unavailable("Next.js is not installed (node_modules/next). Run npx pnpm@11.19.0 install first.");
  const pid = spawnDetached("app", process.execPath, [next, "dev", "--hostname", "127.0.0.1"], { env });
  out(`Started the Next.js dev server (pid ${pid}); waiting for ${APP_URL}/login (first compile can take a while)`);
  try {
    await waitFor(async () => (await httpStatus(`${APP_URL}/login`, { timeoutMs: 180_000 })) === 200, 300_000, 2_000, "the Next.js dev server");
  } catch (error) {
    throw new Unavailable(`${error.message}\n${tail(APP_LOG, 40)}`);
  }
  return pid;
}

async function stopLoggedApp(started) {
  // The pid file covers a start that failed before startLoggedApp returned.
  const recorded = readPid("app");
  const pid = started ?? (recorded && isAlive(recorded) && imageName(recorded) === "node.exe" ? recorded : null);
  if (pid && isAlive(pid)) killTree(pid);
  fs.rmSync(path.join(PATHS.pids, "app.pid"), { force: true });
  await waitFor(async () => !(await portOpen(PORTS.app)), 10_000, 300).catch(() => {});
  // A dev-server child that outlived the tree still owns the port.
  const orphan = listeningPid(PORTS.app);
  if (orphan && imageName(orphan) === "node.exe") {
    killTree(orphan);
    await waitFor(async () => !(await portOpen(PORTS.app)), 10_000, 300).catch(() => {});
  }
  return Boolean(pid);
}

// ---------------------------------------------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------------------------------------------
async function preflight(ownApp) {
  const stack = readStack();
  const probe = { stackSetUp: Boolean(stack), ownApp, gatewayUrl: GATEWAY_URL, appUrl: APP_URL, appPort: PORTS.app, gatewayStatus: 0 };
  if (probe.stackSetUp) probe.gatewayStatus = await httpStatus(`${GATEWAY_URL}/health`);
  if (probe.gatewayStatus === 200) {
    if (ownApp) probe.appPortOpen = await portOpen(PORTS.app);
    else probe.appStatus = await httpStatus(`${APP_URL}/login`, { timeoutMs: NAV_TIMEOUT });
  }
  const problem = stackUnavailable(probe);
  if (problem) throw new Unavailable(problem);
  return stack;
}

const LOCK = pidFile("request-baseline");

/** A live process that may be a request-baseline run (on Windows, a node.exe: a recycled pid is not). */
const runAlive = pid => Boolean(pid) && pid !== process.pid && isAlive(pid) && (process.platform !== "win32" || imageName(pid) === "node.exe");

const lockAge = () => {
  try {
    return Date.now() - fs.statSync(LOCK).mtimeMs;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
};

/**
 * Claims the single measuring run by creating the lock file exclusively (`wx`); a lock whose pid is not alive is
 * replaced. Returns its release.
 */
async function takeLock() {
  const lock = path.relative(REPO, LOCK);
  fs.mkdirSync(path.dirname(LOCK), { recursive: true });
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      fs.writeFileSync(LOCK, String(process.pid), { flag: "wx" });
      return () => {
        if (readPid("request-baseline") === process.pid) fs.rmSync(LOCK, { force: true });
      };
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    const other = readPid("request-baseline");
    if (runAlive(other)) {
      throw new Unavailable(`Another request-baseline run (pid ${other}) is measuring; its requests would be counted with this run's. Wait for it or stop it. If no run is active, delete ${lock}.`);
    }
    // A lock without a pid may belong to a run that created it a moment ago and is writing its pid.
    if (other === null && lockAge() < 5_000) {
      await sleep(500);
      continue;
    }
    fs.rmSync(LOCK, { force: true }); // stale: its run is gone
  }
  throw new Unavailable(`Cannot claim ${lock}. If no request-baseline run is active, delete it.`);
}

/** `--check` compares counts made against the seed the baseline was recorded with; another seed is not a regression. */
function checkSeed(baseline, user) {
  const recorded = { datasetVersion: baseline.seed?.datasetVersion ?? null, seededOn: baseline.seed?.seededOn ?? null };
  const current = { datasetVersion: user.datasetVersion, seededOn: user.seededOn };
  if (recorded.datasetVersion !== current.datasetVersion || recorded.seededOn !== current.seededOn) {
    throw new Unavailable(
      `The seed changed: the baseline was recorded against ${JSON.stringify(recorded)}, the local stack holds ${JSON.stringify(current)}. Counts on another seed are not comparable, so this is not a code regression. The baseline must be re-recorded at ${BASELINE_REVISION.slice(0, 7)} (requests:record in a worktree at that revision) with the owner's knowledge.`,
    );
  }
}

function recordable() {
  const changed = [...git(["diff", "--name-only", BASELINE_REVISION, "--", ...APP_CODE]), ...git(["ls-files", "--others", "--exclude-standard", "--", ...APP_CODE])];
  if (changed.length) {
    throw new Refused(`--record measures the baseline revision ${BASELINE_REVISION.slice(0, 7)} only, but the application code differs from it (${changed.slice(0, 5).join(", ")}${changed.length > 5 ? ", …" : ""}). Check out ${BASELINE_REVISION.slice(0, 7)} (a worktree) to record.`);
  }
}

function readJson(file, what) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    throw new Refused(`Cannot read ${what} ${path.relative(REPO, file)}${what === "the baseline" ? "; record it first: pnpm requests:record" : ""}.`);
  }
}

async function main() {
  const record = flag("record");
  const check = flag("check");
  if (record === check) throw new Refused("Usage: node scripts/local-stack/request-baseline.mjs --record|--check [--start-app] [--browser=edge|chrome] [--headed]");
  if (record) recordable();
  const baseline = check ? readJson(BASELINE_FILE, "the baseline") : null;
  const allowances = check ? readJson(ALLOWANCES_FILE, "the allowances") : null;
  const ownApp = flag("start-app");
  const stack = await preflight(ownApp);
  const user = seededUser();
  if (check) checkSeed(baseline, user);
  const specs = routeList(user.showcase);
  const releaseLock = await takeLock();

  const snapshot = ownApp ? snapshotTrackedFiles() : null;
  let browser = null;
  let appPid = null;
  let result;
  let stopping = null;
  const stopOwnApp = () => {
    stopping ??= (async () => {
      if (browser) await browser.close().catch(() => {});
      releaseLock();
      if (!ownApp) return;
      const stopped = await stopLoggedApp(appPid).catch(() => false);
      const restored = restoreTrackedFiles(snapshot);
      out(`${stopped ? "Stopped the Next.js dev server" : "The Next.js dev server was not running"}${restored.length ? `; restored ${restored.join(", ")} (rewritten by next dev)` : ""}`);
    })();
    return stopping;
  };
  const onInterrupt = () => {
    out("Interrupted");
    stopOwnApp().finally(() => process.exit(130));
  };
  process.once("SIGINT", onInterrupt);
  try {
    if (ownApp) appPid = await startLoggedApp(stack);
    browser = (await launchBrowser({ browser: arg("browser"), headed: flag("headed") })).instance;
    const context = await browser.newContext({ baseURL: APP_URL, viewport: { width: 1440, height: 1000 }, locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce" });
    context.setDefaultNavigationTimeout(NAV_TIMEOUT);
    context.setDefaultTimeout(60_000);
    const page = await context.newPage();
    page.on("dialog", dialog => dialog.dismiss().catch(() => {}));
    await signIn(page, user);
    out(`Signed in as the seeded showcase user; measuring ${specs.length} routes (warm-up, then ${RUNS} document loads and ${RUNS} client navigations each)`);
    result = await measureAll({ context, page, base: APP_URL }, specs, { ownApp });
  } finally {
    process.removeListener("SIGINT", onInterrupt);
    await stopOwnApp();
  }

  for (const error of result.errors) out(`measurement error: ${error}`);
  if (record) {
    const unstable = Object.entries(result.measured).flatMap(([key, kinds]) => KINDS.filter(kind => kinds[kind]?.some(n => n !== kinds[kind][0])).map(kind => `${key} (${kind}): ${kinds[kind].join(" and ")}`));
    const missing = specs.flatMap(spec => KINDS.filter(kind => !result.measured[spec.key]?.[kind]).map(kind => `${spec.key} (${kind})`));
    if (unstable.length || missing.length) {
      for (const entry of unstable) out(`unstable ${entry}`);
      for (const entry of missing) out(`missing ${entry}`);
      throw new Refused(`Not recorded: ${unstable.length} unstable and ${missing.length} missing count(s).`);
    }
    const routes = Object.fromEntries(specs.map(spec => [spec.key, { document: result.measured[spec.key].document[0], rsc: result.measured[spec.key].rsc[0] }]));
    const file = {
      note: "Supabase calls per V2.2 route at the baseline revision, measured locally by scripts/local-stack/request-baseline.mjs --record. See docs/perf/BASELINE.md.",
      revision: BASELINE_REVISION,
      recordedOn: new Date().toISOString().slice(0, 10),
      stack: "local seeded stack (scripts/local-stack), next dev on 127.0.0.1:3000",
      seed: { datasetVersion: user.datasetVersion, seededOn: user.seededOn },
      count: "`calls` of the request's tos-perf line (src/lib/perf.ts): the Supabase calls of the render; the proxy's own auth calls (proxyCalls) are not included",
      kinds: "document = a page load (page.goto); rsc = a client navigation: window.next.router.push(url) from /settings loaded as a document (from /journal when the target is /settings), so the shared (app) layout is not rendered again",
      contexts: "Today: all-accounts = All Accounts, one-account = the seeded FTMO account (tos_account cookie); d/w/m/y/all = ?range. Every other route: All Accounts. /trades/:id#<state>: the seed's showcase trade in that state",
      routes,
    };
    fs.mkdirSync(path.dirname(BASELINE_FILE), { recursive: true });
    fs.writeFileSync(BASELINE_FILE, `${JSON.stringify(file, null, 2)}\n`);
    out(`Recorded ${specs.length} routes into ${path.relative(REPO, BASELINE_FILE)}`);
    return 0;
  }
  const comparison = compareRequestCounts(baseline, result.measured, allowances);
  for (const line of formatComparison(comparison)) out(line);
  if (comparison.failures.length) {
    out(`Request check FAILED: ${comparison.failures.length} failure(s) against ${String(baseline.revision ?? "").slice(0, 7)}.`);
    return 1;
  }
  out(`Request check passed against ${String(baseline.revision ?? "").slice(0, 7)}: ${comparison.drops.length} drop(s), ${comparison.allowed.length} approved extra read(s).`);
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[requests] ERROR: ${message}`);
  if (!(error instanceof Unavailable) && !(error instanceof Refused) && error instanceof Error && process.env.LOCAL_STACK_DEBUG) console.error(error.stack);
  process.exitCode = error instanceof Unavailable ? 2 : 1;
}
