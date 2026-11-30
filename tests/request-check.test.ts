import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  compareRequestCounts,
  formatComparison,
  KINDS,
  parsePerfLines,
  type RequestAllowances,
  type RequestBaseline,
  stackUnavailable,
} from "../scripts/request-check.mjs";

// Request-count check (scripts/request-check.mjs, run by scripts/local-stack/request-baseline.mjs --check): a route's
// Supabase calls may not rise above the committed baseline unless an approved allowance declares the extra read.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (file: string) => JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"));

const baseline: RequestBaseline = {
  revision: "474516f8cd012d6f0ed56c89063f312d60930615",
  routes: {
    "/journal": { document: 7, rsc: 7 },
    "/test-route": { document: 5, rsc: 4 },
    "/today#one-account:d": { document: 24, rsc: 20 },
    "/today#one-account:w": { document: 24, rsc: 20 },
  },
};
const allowances: RequestAllowances = {
  allowances: [
    { id: "TD-S", route: "/today#one-account:w", kind: "document", extra: 1, reason: "single-account W period read", approved: "2026-11-20", approvedBy: "owner" },
    { id: "TD-S", route: "/today#one-account:w", kind: "rsc", extra: 1, reason: "single-account W period read", approved: "2026-11-20", approvedBy: "owner" },
  ],
};
const same = () => structuredClone(baseline.routes);

describe("request counts against the baseline", () => {
  it("reports no difference when every count equals the baseline", () => {
    const result = compareRequestCounts(baseline, same(), allowances);
    expect(result).toEqual({ failures: [], drops: [], allowed: [] });
    expect(formatComparison(result)).toEqual(["no difference"]);
  });

  it("self-test fixture: one extra read on a test route fails, naming the route, the kind and both counts", () => {
    const measured = { ...same(), "/test-route": { document: 6, rsc: 4 } };
    const result = compareRequestCounts(baseline, measured, allowances);
    expect(result.failures).toEqual([{ route: "/test-route", kind: "document", baseline: 5, measured: 6, reason: "increase" }]);
    const [line] = formatComparison(result);
    expect(line).toContain("/test-route (document)");
    expect(line).toContain("measured 6 calls, baseline 5 calls");
  });

  it("compares a document load and a client navigation separately", () => {
    const result = compareRequestCounts(baseline, { ...same(), "/journal": { document: 7, rsc: 8 } }, allowances);
    expect(result.failures).toEqual([{ route: "/journal", kind: "rsc", baseline: 7, measured: 8, reason: "increase" }]);
  });

  it("passes fewer reads and reports the drop", () => {
    const result = compareRequestCounts(baseline, { ...same(), "/journal": { document: 6, rsc: 7 } }, allowances);
    expect(result.failures).toEqual([]);
    expect(result.drops).toEqual([{ route: "/journal", kind: "document", baseline: 7, measured: 6 }]);
    expect(formatComparison(result)).toEqual(["drop /journal (document): measured 6 calls, baseline 7 calls; 1 fewer"]);
  });

  it("passes the approved TD-S read on single-account W and names the allowance", () => {
    const result = compareRequestCounts(baseline, { ...same(), "/today#one-account:w": { document: 25, rsc: 21 } }, allowances);
    expect(result.failures).toEqual([]);
    expect(result.allowed.map(a => [a.route, a.kind, a.baseline, a.measured, a.allowance.id])).toEqual([
      ["/today#one-account:w", "document", 24, 25, "TD-S"],
      ["/today#one-account:w", "rsc", 20, 21, "TD-S"],
    ]);
    expect(formatComparison(result)[0]).toBe("ok   /today#one-account:w (document): measured 25 calls, baseline 24 calls; +1 within allowance TD-S (owner 2026-11-20)");
  });

  it("fails a read beyond the allowance, and any extra read on single-account D", () => {
    const beyond = compareRequestCounts(baseline, { ...same(), "/today#one-account:w": { document: 26, rsc: 20 } }, allowances);
    expect(beyond.failures).toMatchObject([{ route: "/today#one-account:w", kind: "document", baseline: 24, measured: 26, reason: "beyond allowance" }]);
    expect(formatComparison(beyond)[0]).toContain("/today#one-account:w (document)");
    const onD = compareRequestCounts(baseline, { ...same(), "/today#one-account:d": { document: 25, rsc: 20 } }, allowances);
    expect(onD.failures).toEqual([{ route: "/today#one-account:d", kind: "document", baseline: 24, measured: 25, reason: "increase" }]);
  });

  it("fails without an allowances file when a count rises", () => {
    const result = compareRequestCounts(baseline, { ...same(), "/today#one-account:w": { document: 25, rsc: 20 } }, null);
    expect(result.failures).toMatchObject([{ route: "/today#one-account:w", kind: "document", reason: "increase" }]);
  });

  it("fails a baseline route that has no measurement, naming it", () => {
    const measured = same() as Record<string, unknown>;
    delete measured["/journal"];
    const result = compareRequestCounts(baseline, measured as ReturnType<typeof same>, allowances);
    expect(result.failures).toEqual([
      { route: "/journal", kind: "document", baseline: 7, measured: null, reason: "missing" },
      { route: "/journal", kind: "rsc", baseline: 7, measured: null, reason: "missing" },
    ]);
    expect(formatComparison(result)[0]).toBe("FAIL /journal (document): no tos-perf line was measured (baseline 7 calls)");
  });

  it("reports repeat runs that differ as unstable instead of guessing, and accepts equal runs", () => {
    const unstable = compareRequestCounts(baseline, { ...same(), "/journal": { document: [7, 8], rsc: [7, 7] } }, allowances);
    expect(unstable.failures).toEqual([{ route: "/journal", kind: "document", baseline: 7, measured: 7, runs: [7, 8], reason: "unstable" }]);
    expect(formatComparison(unstable)[0]).toContain("unstable");
  });

  it("fails a measured route the baseline does not hold", () => {
    const result = compareRequestCounts(baseline, { ...same(), "/new-route": { document: 3 } }, allowances);
    expect(result.failures).toEqual([{ route: "/new-route", kind: "document", baseline: null, measured: 3, reason: "not in baseline" }]);
  });
});

describe("the local stack before measuring", () => {
  const urls = { gatewayUrl: "http://127.0.0.1:54321", appUrl: "http://127.0.0.1:3000", appPort: 3000 };
  const up = { ...urls, stackSetUp: true, gatewayStatus: 200, appStatus: 200, appPortOpen: true, ownApp: false };

  it("measures when the gateway and the app answer", () => {
    expect(stackUnavailable(up)).toBeNull();
    expect(stackUnavailable({ ...up, ownApp: true, appStatus: 0, appPortOpen: false })).toBeNull();
  });

  it("stack down: an unreachable gateway or :3000 is refused with how to start it", () => {
    expect(stackUnavailable({ ...up, stackSetUp: false })).toMatch(/not set up.*node scripts\/local-stack\/start\.mjs/);
    expect(stackUnavailable({ ...up, gatewayStatus: 0 })).toMatch(/gateway is not reachable at http:\/\/127\.0\.0\.1:54321.*node scripts\/local-stack\/start\.mjs/);
    expect(stackUnavailable({ ...up, appStatus: 0, appPortOpen: false })).toMatch(/app is not reachable at http:\/\/127\.0\.0\.1:3000\. Pass --start-app/);
    expect(stackUnavailable({ ...up, ownApp: true })).toMatch(/Port 3000 is already in use.*Leave out --start-app/);
  });
});

describe("tos-perf log lines", () => {
  it("reads the JSON lines next dev writes and skips everything else", () => {
    const text = [
      " ✓ Compiling /today ...",
      '{"event":"tos-perf","route":"/today","kind":"document","cold":false,"region":"local","proxyMs":3,"proxyCalls":0,"calls":24}',
      "GET /today 200 in 812ms",
      '{"event":"other","route":"/today","kind":"document","calls":1}',
      '{"event":"tos-perf","route":"/journal","kind":"rsc","calls":7}\r',
      '{"event":"tos-perf", broken',
      '{"event":"tos-perf","route":"/x","kind":"rsc","calls":"7"}',
    ].join("\n");
    expect(parsePerfLines(text).map(line => [line.route, line.kind, line.calls])).toEqual([
      ["/today", "document", 24],
      ["/journal", "rsc", 7],
    ]);
  });
});

describe("the committed baseline and allowances", () => {
  const committed = readJson("docs/perf/request-baseline.json");
  const committedAllowances = readJson("docs/perf/request-allowances.json");

  it("holds a document and an rsc count for every listed route, recorded at 474516f", () => {
    expect(committed.revision).toBe("474516f8cd012d6f0ed56c89063f312d60930615");
    const keys = Object.keys(committed.routes).sort();
    expect(keys).toEqual([
      "/accounts", "/accounts/:id", "/edge", "/journal", "/review", "/settings",
      "/today#all-accounts:d", "/today#all-accounts:w",
      "/today#one-account:all", "/today#one-account:d", "/today#one-account:m", "/today#one-account:w", "/today#one-account:y",
      "/trades/:id#liveFirstReviewed", "/trades/:id#todayClosed", "/trades/:id#todayLiveFirst", "/trades/:id#todayPlannedLive",
      "/trades/:id#todayReady", "/trades/:id#todayWaiting",
      "/trades/live/new", "/trades/new",
    ]);
    for (const key of keys) for (const kind of KINDS) expect(Number.isInteger(committed.routes[key][kind]), `${key} ${kind}`).toBe(true);
  });

  it("measures a client navigation, not a second document load: Today All Accounts D navigates with fewer calls", () => {
    // A navigation (window.next.router.push) skips the shared (app) layout's reads, as in production (21 vs 26).
    const today = committed.routes["/today#all-accounts:d"];
    expect(today.rsc).toBeLessThan(today.document);
  });

  it("contains no id and no email", () => {
    const text = JSON.stringify(committed) + JSON.stringify(committedAllowances);
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    expect(text).not.toMatch(/@[a-z0-9-]+\.[a-z]/i);
  });

  it("declares TD-S as the only allowance: +1 on single-account W, M, Y and All, both kinds, never on D", () => {
    const entries = committedAllowances.allowances as RequestAllowances["allowances"];
    expect(entries.map(a => `${a.route} ${a.kind} +${a.extra}`).sort()).toEqual(
      ["all", "m", "w", "y"].flatMap(range => KINDS.map(kind => `/today#one-account:${range} ${kind} +1`)).sort(),
    );
    for (const entry of entries) expect(entry).toMatchObject({ id: "TD-S", approvedBy: "owner", approved: "2026-11-20", reason: expect.stringMatching(/\S/) });
    for (const entry of entries) expect(Object.keys(committed.routes)).toContain(entry.route);
  });

  it("passes the committed baseline against itself", () => {
    expect(compareRequestCounts(committed, committed.routes, committedAllowances)).toEqual({ failures: [], drops: [], allowed: [] });
  });
});
