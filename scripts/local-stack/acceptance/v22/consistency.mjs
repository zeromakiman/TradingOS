import fs from "node:fs";
import { launchBrowser, signIn } from "../harness.mjs";
import { REPO } from "../../lib.mjs";

// V2.2 cross-area consistency pass (Epic 9 story 1): the seams no single epic owns. Read-only.
//   C1 sign rule: the three cumulative charts (Today, EDGE Cumulative R, account balance) split at their baseline with
//      the same profit and loss colours
//   C2 selection: every selected chip, segment, toggle and tab shows more than a fill change (G5)
//   C3 internals and tone: no raw ids, enum names, null/undefined/NaN or exclamation marks in visible text (G6)
// T1 (Position now vs Today's live card), J7 (Journal → EDGE) and R1 (canonical cost strings) are re-run by the closing
// suite's epic checks.
const dir = process.argv[2] ?? `${REPO}/.local/acceptance/v22/consistency`;
fs.mkdirSync(dir, { recursive: true });
const users = JSON.parse(fs.readFileSync(`${REPO}/.local/seed-v2-users.json`, "utf8")).users;
const user = [...users].reverse().find(u => !u.scenario && u.showcase?.trades && u.seededAt);
const { instance: browser } = await launchBrowser({});
const results = [];
const check = (id, ok, detail = "") => {
  results.push({ id, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${id}${detail ? ` · ${detail}` : ""}`);
};
const settle = async page => {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(700);
};

function chartTones() {
  const svg = document.querySelector(".chart-svg");
  if (!svg) return null;
  const groups = [...svg.querySelectorAll(":scope > g")].map(group => {
    const line = group.querySelector(".chart-line");
    return { cls: group.getAttribute("class") ?? "", stroke: line ? getComputedStyle(line).stroke : "" };
  });
  return groups;
}

function selectionIndicators() {
  // Chips, segments, pressed toggles and tabs (the 9.1 seam), compared through the element that draws them: a segment's
  // `.segmented-label`, a chip's own label. Navigation's current-page markers are not chips or segments.
  const drawn = el => (el.matches("label.segmented-item") ? el.querySelector(".segmented-label") : el);
  const items = [...document.querySelectorAll(".chip-toggle, .segmented-item, a.segmented-label, button[aria-pressed], [role='tab']")]
    .map(drawn)
    .filter(el => el && el.getClientRects().length > 0);
  const on = el =>
    el.matches("[aria-pressed='true'], [aria-current='true'], [aria-current='page'], [aria-selected='true']") ||
    Boolean(el.querySelector("input:checked")) ||
    Boolean(el.previousElementSibling?.matches("input:checked"));
  const selected = items.filter(on);
  const problems = [];
  const signature = el => {
    const s = getComputedStyle(el);
    const before = getComputedStyle(el, "::before");
    const after = getComputedStyle(el, "::after");
    return {
      border: `${s.borderTopWidth} ${s.borderBottomWidth} ${s.borderTopColor} ${s.borderBottomColor}`,
      weight: s.fontWeight,
      shadow: s.boxShadow,
      decoration: s.textDecorationLine,
      outline: s.outlineStyle,
      pseudo: `${before.content} ${after.content}`,
      icons: el.querySelectorAll("svg").length,
      text: el.textContent?.trim() ?? "",
    };
  };
  for (const el of selected) {
    const group = el.closest("[role='tablist'], .segmented, .filter-chips, fieldset") ?? el.parentElement;
    const peer = items.find(item => item !== el && !on(item) && group?.contains(item));
    if (!peer) continue;
    const a = signature(el);
    const b = signature(peer);
    const differs = a.border !== b.border || a.weight !== b.weight || a.shadow !== b.shadow || a.decoration !== b.decoration || a.outline !== b.outline || a.pseudo !== b.pseudo || a.icons !== b.icons;
    if (!differs) problems.push(`${el.tagName.toLowerCase()} "${a.text.slice(0, 30)}"`);
  }
  return { count: selected.length, problems };
}

function internals() {
  const text = document.body.innerText;
  const problems = [];
  const uuid = text.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i);
  if (uuid) problems.push(`uuid ${uuid[0]}`);
  const enums = text.match(/\b[A-Z]{3,}_[A-Z_]{3,}\b/g);
  if (enums) problems.push(`enum ${[...new Set(enums)].slice(0, 3).join(", ")}`);
  const raw = text.match(/\b(undefined|NaN|\[object Object\])\b|(^|\s)null(\s|$)/);
  if (raw) problems.push(`raw "${raw[0].trim()}"`);
  const bang = text.match(/[A-Za-z)]![\s"]/);
  if (bang) problems.push(`exclamation near "${text.slice(Math.max(0, text.indexOf(bang[0]) - 30), text.indexOf(bang[0]) + 2)}"`);
  return problems;
}

const { page, ctx } = await (async () => {
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:3000", viewport: { width: 1440, height: 1000 } });
  ctx.setDefaultTimeout(120000);
  ctx.setDefaultNavigationTimeout(180000);
  const page = await ctx.newPage();
  await signIn(page, user);
  return { page, ctx };
})();

// C1: three cumulative charts.
await page.goto("/accounts");
await settle(page);
const accountHref = await page.locator("table a.ui-table-link").first().getAttribute("href");
const account = `/accounts/${accountHref.match(/accounts\/([^/?#]+)/)[1]}`;
const charts = {};
await page.goto("/today?range=all");
await page.locator(".chart-svg").first().waitFor({ state: "attached", timeout: 60000 }).catch(() => {});
await settle(page);
charts.today = await page.evaluate(chartTones);
await page.goto("/edge");
await settle(page);
charts.edge = await page.locator("#edge-curve").evaluate(node => {
  const svg = node.querySelector(".chart-svg");
  return svg ? [...svg.querySelectorAll(":scope > g")].map(group => ({ cls: group.getAttribute("class") ?? "", stroke: group.querySelector(".chart-line") ? getComputedStyle(group.querySelector(".chart-line")).stroke : "" })) : null;
});
await page.goto(account);
await settle(page);
charts.account = await page.evaluate(chartTones);
const colours = { pos: new Set(), neg: new Set() };
const split = {};
for (const [name, groups] of Object.entries(charts)) {
  split[name] = groups ? groups.filter(group => group.stroke && group.stroke !== "none").map(group => group.cls).join(" / ") : "no chart";
  for (const group of groups ?? []) {
    if (/pos/.test(group.cls) && group.stroke !== "none") colours.pos.add(group.stroke);
    if (/neg/.test(group.cls) && group.stroke !== "none") colours.neg.add(group.stroke);
  }
}
const allSplit = Object.values(charts).every(groups => groups?.some(group => /pos/.test(group.cls)) && groups.some(group => /neg/.test(group.cls)));
check("C1 sign rule on Today, EDGE and Accounts", allSplit && colours.pos.size === 1 && colours.neg.size === 1, `pos ${[...colours.pos].join(",")} · neg ${[...colours.neg].join(",")} · ${JSON.stringify(split)}`);

// C2 and C3 across the changed routes, desktop and phone.
await page.goto("/journal");
await settle(page);
const trades = [...new Set((await page.locator("a[href^='/trades/']").evaluateAll(links => links.map(link => link.getAttribute("href")))).map(href => href?.match(/^\/trades\/[0-9a-f-]{36}/)?.[0]).filter(Boolean))].slice(0, 3);
const routes = ["/today", "/today?range=w", "/journal", "/journal?state=closed", "/edge", "/accounts", account, `${account}/manage`, "/review", "/review/weekly", "/review/monthly", "/trades/new", "/trades/live/new", "/settings", ...trades];
await ctx.close();
for (const [label, viewport, mobile] of [["desktop", { width: 1440, height: 1000 }, false], ["phone", { width: 393, height: 852 }, true]]) {
  const c = await browser.newContext({ baseURL: "http://127.0.0.1:3000", viewport, ...(mobile ? { isMobile: true, hasTouch: true } : {}) });
  c.setDefaultTimeout(120000);
  c.setDefaultNavigationTimeout(180000);
  const p = await c.newPage();
  await signIn(p, user);
  for (const route of routes) {
    await p.goto(route);
    await settle(p);
    const selection = await p.evaluate(selectionIndicators);
    check(`C2 selection ${label} ${route}`, selection.problems.length === 0, `${selection.count} selected${selection.problems.length ? ` · fill only: ${selection.problems.join(", ")}` : ""}`);
    const raw = await p.evaluate(internals);
    check(`C3 internals ${label} ${route}`, raw.length === 0, raw.join(" | "));
  }
  await c.close();
}

await browser.close();
fs.writeFileSync(`${dir}/consistency.json`, JSON.stringify(results, null, 2));
const failed = results.filter(result => !result.ok);
console.log(`${results.length - failed.length}/${results.length} passed`);
