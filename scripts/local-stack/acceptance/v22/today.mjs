// Epic 2 (Today workstation) browser verification on the running local app. Prints no credential or email.
import fs from "node:fs";
import path from "node:path";
import { launchBrowser, signIn } from "../harness.mjs";
import { REPO } from "../../lib.mjs";

const BASE = "http://127.0.0.1:3000";
const OUT = process.argv[2] ?? `${REPO}/.local/acceptance/v22/today`;
fs.mkdirSync(OUT, { recursive: true });
const users = JSON.parse(fs.readFileSync(`${REPO}/.local/seed-v2-users.json`, "utf8")).users;
const showcase = [...users].reverse().find(u => !u.scenario && u.showcase?.trades && u.seededAt);
const scenario = [...users].reverse().find(u => u.scenario && u.seededAt);
const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};
const LABELS = { d: "Today", w: "This week", m: "This month", y: "This year", all: "All time" };

const { instance: browser } = await launchBrowser({});
async function open(user, { phone = false, height = 1000 } = {}) {
  const ctx = await browser.newContext({
    baseURL: BASE, locale: "en-US", timezoneId: "UTC",
    ...(phone ? { viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1440, height } }),
  });
  ctx.setDefaultTimeout(120_000);
  ctx.setDefaultNavigationTimeout(180_000);
  const page = await ctx.newPage();
  await signIn(page, user);
  return { ctx, page };
}
async function go(ctx, page, account, range = "d") {
  await ctx.addCookies([{ name: "tos_account", value: account, url: BASE }]);
  await page.goto(range === "d" ? "/today" : `/today?range=${range}`);
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(500);
}
const shot = (page, name, fullPage = false) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage });

try {
  // ---- desktop, showcase user (two live trades) -----------------------------------------------------------------------
  {
    const { ctx, page } = await open(showcase);
    const ftmo = showcase.showcase.accounts.ftmo;
    await go(ctx, page, "all");
    await shot(page, "desktop-all-accounts-d");
    const fold = await page.evaluate(() => {
      const b = s => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().bottom) : null; };
      const lives = [...document.querySelectorAll('article[id^="live-trade-"]')].map(e => Math.round(e.getBoundingClientRect().bottom));
      return { kpis: b(".today-kpis"), verdict: b(".verdict-bar"), live: lives, plan: b('[aria-labelledby="today-plans-title"] li') };
    });
    check("TD1 above the fold at 1440×1000: KPI row, verdict bar, both live trades, first Plans waiting row", fold.kpis < 1000 && fold.verdict < 1000 && fold.live.length === 2 && fold.live.every(v => v <= 1000) && fold.plan <= 1000, JSON.stringify(fold));
    const td2 = await page.evaluate(() => {
      const reason = document.querySelector(".verdict-bar p.t-meta")?.textContent ?? "";
      const body = document.body.innerText;
      return { reason, count: reason ? body.split(reason).length - 1 : 0, rowsWithSentence: [...document.querySelectorAll(".today-permission")].filter(li => li.innerText.includes("until 18:00") || li.innerText.includes("already used today")).length };
    });
    check("TD2 the blocking reason sentence appears once, in the verdict bar", td2.count === 1 && td2.rowsWithSentence === 0, JSON.stringify(td2));
    const td5 = await page.evaluate(() => [...document.querySelectorAll(".today-permission")].map(li => ({
      name: li.querySelector("h3")?.textContent, trades: li.querySelector(".today-pips")?.parentElement?.textContent?.trim(), pips: li.querySelectorAll(".today-pips > span").length,
      exhausted: li.querySelector(".today-pips")?.hasAttribute("data-exhausted"), red: li.querySelector(".today-pips")?.parentElement?.querySelector(".text-neg") !== null,
    })));
    check("TD5 trades left with pips (red at 0) and risk left lead each row", td5.length === 3 && td5.every(r => r.pips > 0) && td5.filter(r => r.exhausted).every(r => r.red), JSON.stringify(td5));
    const td3 = await page.evaluate(() => [...document.querySelectorAll(".today-kpi .stat-early-tag")].length);
    check("TD3 Win rate and Avg R are tagged Early under 10 R trades", td3 === 2, `${td3} Early tags`);
    const today = async () => page.evaluate(() => [...document.querySelectorAll(".today-permission")].map(li => [...li.querySelectorAll("p.t-meta")].some(p => p.textContent.startsWith("Today"))));
    const onD = await today();
    await go(ctx, page, "all", "w");
    const onW = await today();
    check("TD6 each permission row shows Today on W, not on D", onD.every(v => !v) && onW.every(v => v), `D ${JSON.stringify(onD)} · W ${JSON.stringify(onW)}`);
    await shot(page, "desktop-all-accounts-w");
    // TD9 at 1440: the current segment's label never under the now-marker.
    const td9 = await page.evaluate(() => {
      const marker = [...document.querySelectorAll(".verdict-bar div")].find(e => e.className.includes("bg-text") && e.className.includes("w-0.5"));
      const label = document.querySelector("[data-label-side] > span");
      if (!marker || !label) return { missing: true };
      const m = marker.getBoundingClientRect();
      const l = label.getBoundingClientRect();
      return { overlap: l.left < m.right && l.right > m.left, marker: Math.round(m.left), label: [Math.round(l.left), Math.round(l.right)] };
    });
    check("TD9 the ribbon label is clear of the now-marker at 1440", td9.overlap === false, JSON.stringify(td9));
    // Every period, All Accounts and one account: figures, chart and no error.
    for (const [account, label] of [["all", "All Accounts"], [ftmo, "FTMO 100K"]]) {
      const seen = [];
      const wrong = [];
      for (const range of ["d", "w", "m", "y", "all"]) {
        await go(ctx, page, account, range);
        const state = await page.evaluate(() => ({
          kpis: document.querySelectorAll(".today-kpi").length, chart: document.querySelector(".today-rail h3")?.textContent ?? null,
          byAccount: document.body.innerText.includes("P&L by account"), switch: !!document.querySelector('[aria-label="Chart currency"]'),
          error: document.body.innerText.includes("could not be loaded"), net: document.querySelector(".today-kpi .stat-value")?.textContent,
        }));
        seen.push(`${range}: ${state.net}`);
        const titled = await page.evaluate(l => document.body.innerText.includes(`Cumulative P&L · ${l}`), LABELS[range]);
        const ok = state.kpis === 5 && !state.error && titled && (account === "all" ? state.byAccount : !state.byAccount && !state.switch);
        if (!ok) wrong.push(`${range} ${JSON.stringify(state)}`);
        if (account !== "all" && range === "w") await shot(page, "desktop-one-account-w");
        if (account !== "all" && range === "d") await shot(page, "desktop-one-account-d");
      }
      check(`D/W/M/Y/All on ${label}: KPI row and chart for every period, ${account === "all" ? "with P&L by account" : "no P&L by account, no currency switch"}`, wrong.length === 0, wrong.length ? wrong.join(" | ") : `Net P&L ${seen.join(" · ")}`);
    }
    // No period is read before it is chosen: hovering the links requests nothing.
    await go(ctx, page, ftmo, "d");
    const requests = [];
    page.on("request", request => { if (/range=/.test(request.url())) requests.push(request.url()); });
    for (const name of ["W", "M", "Y", "All"]) await page.getByRole("navigation", { name: "Period" }).first().getByRole("link", { name, exact: true }).hover();
    await page.waitForTimeout(1500);
    check("TD-S no read on prefetch or hover: hovering W, M, Y and All requests nothing", requests.length === 0, `${requests.length} requests`);
    await ctx.close();
  }
  // ---- desktop 1440×730: the rail stays pinned after scrolling ------------------------------------------------------------
  {
    const { ctx, page } = await open(showcase, { height: 730 });
    await go(ctx, page, "all");
    await page.mouse.wheel(0, 900);
    await page.waitForTimeout(500);
    const rail = await page.evaluate(() => { const r = document.querySelector(".today-rail"); const b = r.getBoundingClientRect(); return { pinned: r.dataset.pinned ?? null, top: Math.round(b.top), bottom: Math.round(b.bottom), scrollY: Math.round(scrollY) }; });
    check("TD1 the rail stays pinned after scrolling at 730 px tall", rail.pinned === "true" && rail.top >= 56 && rail.bottom <= 730, JSON.stringify(rail));
    await shot(page, "desktop-730-rail-pinned");
    await ctx.close();
  }
  // ---- phone, showcase user -----------------------------------------------------------------------------------------
  {
    const { ctx, page } = await open(showcase, { phone: true });
    await go(ctx, page, "all");
    await shot(page, "phone-all-accounts-d");
    const screen1 = await page.evaluate(() => {
      const b = s => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().bottom) : null; };
      const dock = document.querySelector('section[aria-label="Quick actions for a live trade"]');
      return { verdict: b(".verdict-bar"), strip: b(".today-permissions"), firstLive: b('article[id^="live-trade-"]'), dockTop: dock ? Math.round(dock.getBoundingClientRect().top) : null, wide: document.documentElement.scrollWidth };
    });
    check("TD7 phone screen 1: verdict, account strip and the whole first live card above the docked strip", screen1.firstLive <= screen1.dockTop && screen1.strip < screen1.firstLive && screen1.wide === 393, JSON.stringify(screen1));
    const toggle = page.getByRole("button", { name: /Performance summary/ });
    check("TD7 the summary is closed on arrival", (await toggle.getAttribute("aria-expanded")) === "false");
    await toggle.click();
    await page.waitForTimeout(300);
    await shot(page, "phone-summary-open");
    const opened = await page.evaluate(() => { const panel = document.querySelector('section[aria-label^="Performance summary"]'); return { hidden: panel?.hidden, text: panel?.innerText ?? "" }; });
    check("TD7 opened, it shows Win rate, Avg R (Early), Trades, the balances caveat and D/W/M/Y/All", opened.hidden === false && ["Win rate", "Avg R", "Early", "Trades", "Balances", "Chart and P&L by account"].every(part => opened.text.includes(part)), opened.text.replace(/\s+/g, " ").slice(0, 160));
    await page.reload();
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
    check("TD7 reloading shows it closed again (no stored state)", (await page.getByRole("button", { name: /Performance summary/ }).getAttribute("aria-expanded")) === "false");
    const end = await page.evaluate(() => {
      const perf = document.getElementById("today-performance")?.closest(".today-slot-performance");
      return { kpiVisible: [...document.querySelectorAll(".today-kpis")].some(e => e.offsetParent !== null), endText: perf?.innerText.replace(/\s+/g, " ") ?? null };
    });
    check("TD7 the end section holds the chart, P&L by account and D/W/M/Y/All, and repeats no KPI figure", !end.kpiVisible && end.endText?.includes("Performance") && end.endText?.includes("P&L by account"), JSON.stringify(end));
    await page.goto("/today#today-performance");
    await page.waitForTimeout(600);
    await shot(page, "phone-end-section");
    const ribbon = await page.evaluate(() => {
      const label = document.querySelector("[data-label-side]");
      return { inlineLabelShown: label ? getComputedStyle(label).display !== "none" : false, underRibbon: document.querySelector(".verdict-bar .session-label")?.textContent ?? null };
    });
    check("TD9 on the phone the session label sits under the ribbon, never under the marker", !ribbon.inlineLabelShown && !!ribbon.underRibbon, JSON.stringify(ribbon));
    await go(ctx, page, showcase.showcase.accounts.ftmo, "w");
    await shot(page, "phone-one-account-w");
    await ctx.close();
  }
  // ---- scenario user: no live trades; an account with neither live trades nor plans -----------------------------------
  {
    const { ctx, page } = await open(scenario);
    await go(ctx, page, "all");
    await shot(page, "desktop-no-live-trades-d");
    const order = await page.evaluate(() => ({ live: !!document.getElementById("today-live-title"), first: document.querySelector(".today-work section h2")?.textContent?.trim() }));
    check("TD8 without live trades Plans waiting leads the work column and no empty Live trades section renders", !order.live && order.first?.startsWith("Plans waiting"), JSON.stringify(order));
    await go(ctx, page, scenario.showcase.accounts.swing, "m");
    await shot(page, "desktop-swing-no-plans-m");
    const empty = await page.evaluate(() => document.querySelector(".today-work")?.innerText.slice(0, 80));
    check("TD8 with neither live trades nor plans, the two-action empty state leads", empty?.startsWith("Nothing planned or traded yet today"), empty);
    await ctx.close();
    const phone = await open(scenario, { phone: true });
    await go(phone.ctx, phone.page, "all");
    await shot(phone.page, "phone-no-live-trades-d");
    await phone.ctx.close();
  }
} finally {
  await browser.close();
  fs.writeFileSync(path.join(OUT, "results.json"), `${JSON.stringify(results, null, 2)}\n`);
  const failed = results.filter(r => !r.pass).length;
  console.log(`${results.length - failed}/${results.length} checks passed. Screenshots: ${OUT}`);
  process.exitCode = failed ? 1 : 0;
}
