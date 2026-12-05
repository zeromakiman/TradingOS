import fs from "node:fs";
import { launchBrowser, signIn } from "../harness.mjs";
import { REPO } from "../../lib.mjs";

// Epic 8 browser verification (Settings and navigation: S1–S8). Screenshots into <dir>. Synthetic seeded users only.
const dir = process.argv[2] ?? `${REPO}/.local/acceptance/v22/settings-navigation`;
fs.mkdirSync(dir, { recursive: true });
const users = JSON.parse(fs.readFileSync(`${REPO}/.local/seed-v2-users.json`, "utf8")).users;
const user = [...users].reverse().find(u => !u.scenario && u.showcase?.trades && u.seededAt);
const { instance: browser } = await launchBrowser({});
const results = [];
const check = (id, ok, detail = "") => {
  results.push({ id, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${id}${detail ? ` · ${detail}` : ""}`);
};

async function context(viewport, mobile = false, who = user) {
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:3000", viewport, ...(mobile ? { isMobile: true, hasTouch: true } : {}) });
  ctx.setDefaultTimeout(120000);
  ctx.setDefaultNavigationTimeout(180000);
  const page = await ctx.newPage();
  await signIn(page, who);
  return { ctx, page };
}
const settle = async page => {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(600);
};
const actions = page => {
  const seen = [];
  page.on("request", request => {
    if (request.method() === "POST" && request.headers()["next-action"]) seen.push(request.url());
  });
  return seen;
};
const visible = (page, selector) => page.locator(selector).evaluateAll(nodes => nodes.filter(node => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden").length);

let liveCount = 0;

// ---------------------------------------------------------------- Desktop: live badge, palette, Settings
{
  const { ctx, page } = await context({ width: 1440, height: 1000 });
  await page.goto("/journal");
  await settle(page);
  const badge = page.locator(".app-sidebar .live-badge");
  await badge.waitFor({ state: "visible", timeout: 30000 }).catch(() => {});
  liveCount = Number((await badge.getAttribute("data-live-count").catch(() => null)) ?? 0);
  const badgeText = (await badge.locator("[aria-hidden='true']").innerText().catch(() => "")).replace(/\s+/g, " ").trim();
  const todayName = await page.locator(".app-sidebar a.nav-link[href^='/today']").first().evaluate(link => link.textContent?.replace(/\s+/g, " ").trim() ?? "").catch(() => "");
  check("S5 sidebar", liveCount > 0 && badgeText === `${liveCount} live`, `badge "${badgeText}", link text "${todayName}"`);
  const named = await page.getByRole("link", { name: new RegExp(`^Today\\s*,\\s*${liveCount} live trades?$`) }).count();
  check("S5 name", named >= 1, `links named "Today, ${liveCount} live trade(s)": ${named}`);
  const liveRegion = await badge.evaluate(node => Boolean(node.closest("[aria-live]"))).catch(() => true);
  check("S5 not a live region", !liveRegion);
  await page.screenshot({ path: `${dir}/s5-sidebar-desktop.png`, clip: { x: 0, y: 0, width: 300, height: 420 } });

  // Palette: EDGE: Days, and the Journal commands.
  await page.keyboard.press("Control+k");
  const input = page.getByRole("combobox", { name: "Search trades, accounts and commands" });
  await input.waitFor({ state: "visible" });
  await input.fill("Journal:");
  await page.waitForTimeout(300);
  const journalCommands = await page.getByRole("option").evaluateAll(list => list.map(option => option.textContent?.replace(/\s+/g, " ").trim() ?? ""));
  const hasJournal = ["Journal: Open trades", "Journal: Needs review", "Journal: Closed"].every(title => journalCommands.some(text => text.startsWith(title)));
  check("S6 Journal commands", hasJournal, journalCommands.slice(0, 5).join(" | "));
  await page.screenshot({ path: `${dir}/s6-palette-journal.png` });
  await input.fill("EDGE: Days");
  await page.waitForTimeout(300);
  await page.keyboard.press("Enter");
  await page.waitForURL(url => url.pathname === "/edge", { timeout: 60000 }).catch(() => {});
  await settle(page);
  const url = new URL(page.url());
  check("S6 EDGE: Days", url.pathname === "/edge" && url.hash === "#edge-days", `${url.pathname}${url.hash}`);

  // Settings desktop: order, every section open, copy, outlined danger button, preferences scope.
  await page.goto("/settings");
  await settle(page);
  const order = await page.locator("main section[id]").evaluateAll(list => list.map(node => node.id));
  check("S3 order", order.join(",") === "general,ai,connections,data,security,developer,danger", order.join(","));
  const hiddenPanels = await page.locator("[id$='-panel']").evaluateAll(list => list.filter(node => node.getClientRects().length === 0).length);
  check("S1 desktop unchanged", hiddenPanels === 0 && (await visible(page, ".settings-row")) === 0, `${hiddenPanels} hidden panels`);
  const connections = await page.locator("#connections").innerText();
  check("S4 connections", (connections.match(/Planned · not available yet/g) ?? []).length === 2 && !/v2\.\d/i.test(connections), connections.split("\n").filter(line => /cTrader|MetaTrader|Planned/.test(line)).join(" | "));
  const scope = await page.getByText("Saved in this browser", { exact: true }).evaluateAll(list => list.filter(node => node.getClientRects().length > 0).length);
  check("S7 saved in this browser", scope === 3, `${scope} visible`);
  const trigger = page.getByRole("button", { name: "Delete Trading OS account…" });
  const style = await trigger.evaluate(node => {
    const s = getComputedStyle(node);
    return { bg: s.backgroundColor, border: s.borderColor, color: s.color };
  });
  check("S3 outlined", style.bg !== style.color && /rgb\(255, 255, 255\)|rgba\(0, 0, 0, 0\)/.test(style.bg), JSON.stringify(style));
  await trigger.click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ state: "visible" });
  const dialogText = await dialog.innerText();
  const hasPassword = (await dialog.locator("input[type='password']").count()) === 1;
  check("S3 safeguards", /DELETE/.test(dialogText) && hasPassword, `typed DELETE and password fields: ${hasPassword}`);
  await page.screenshot({ path: `${dir}/s3-delete-dialog.png` });
  await page.keyboard.press("Escape");

  // S2: one row per account, the limit saved through the existing action, then restored.
  const rows = page.locator("#ai article[aria-label^='AI · ']");
  const rowCount = await rows.count();
  const accountCount = await page.locator("#connections li a[href$='/manage']").count();
  check("S2 rows", rowCount > 0 && rowCount === accountCount, `${rowCount} rows, ${accountCount} active accounts`);
  await page.locator("#ai").screenshot({ path: `${dir}/s2-ai-rows-desktop.png` });
  const first = rows.first();
  const amount = first.getByLabel(/^Custom monthly limit for /);
  const before = await amount.inputValue();
  const target = before === "10.00" ? "€5" : "€10";
  const seen = actions(page);
  await first.getByRole("button", { name: target, exact: true }).click();
  await first.getByRole("button", { name: /^Save limit for / }).click();
  await first.getByText(/saved|updated/i).first().waitFor({ state: "visible", timeout: 60000 }).catch(() => {});
  const saved = await first.innerText();
  const savedOk = seen.length === 1 && /saved|updated/i.test(saved);
  // Restore the original limit.
  await amount.fill(before);
  await first.getByRole("button", { name: /^Save limit for / }).click();
  await page.waitForTimeout(1500);
  check("S2 preset saved", savedOk && seen.length === 2, `${target} then back to €${before}: ${seen.length} actions`);
  const turnOn = await first.getByRole("button", { name: /^Turn (on|off) AI/ }).count();
  check("S2 turn on or off", turnOn >= 1, "AI is off for this deployment locally, so Turn on stays disabled; the consent dialog is unchanged (unit tests)");
  await ctx.close();
}

// ---------------------------------------------------------------- Tablet rail: count only
{
  const { ctx, page } = await context({ width: 900, height: 900 });
  await page.goto("/journal");
  await settle(page);
  const badge = page.locator(".app-sidebar .live-badge");
  await badge.waitFor({ state: "visible", timeout: 30000 }).catch(() => {});
  const text = (await badge.locator("[aria-hidden='true']").innerText().catch(() => "")).trim();
  const box = await badge.boundingBox().catch(() => null);
  check("S5 rail", text === String(liveCount) && box && box.width <= 28, `"${text}" ${box ? `${Math.round(box.width)}×${Math.round(box.height)}` : ""}`);
  await page.screenshot({ path: `${dir}/s5-rail-tablet.png`, clip: { x: 0, y: 0, width: 120, height: 360 } });
  await ctx.close();
}

// ---------------------------------------------------------------- Phone: tab badge, tab bar, Settings one at a time
{
  const { ctx, page } = await context({ width: 393, height: 852 }, true);
  await page.goto("/journal");
  await settle(page);
  const tab = page.locator(".mobile-tabbar .live-badge");
  await tab.waitFor({ state: "visible", timeout: 30000 }).catch(() => {});
  const text = (await tab.locator("[aria-hidden='true']").innerText().catch(() => "")).trim();
  check("S5 tab", text === String(liveCount), `"${text}"`);
  const labels = await page.locator(".mobile-tabbar").innerText();
  check("S8 tab bar", labels.replace(/\s+/g, " ").includes("Today") && /Today[\s\S]*Journal[\s\S]*Accounts[\s\S]*More/.test(labels) && !/review/i.test(labels), labels.replace(/\s+/g, " "));
  await page.locator(".mobile-tabbar").screenshot({ path: `${dir}/s5-tab-phone.png` });

  await page.goto("/settings#ai");
  await settle(page);
  const open = await page.locator("[id$='-panel']").evaluateAll(list => list.filter(node => node.getClientRects().length > 0).map(node => node.id));
  const focused = await page.evaluate(() => document.activeElement?.id ?? "");
  check("S1 deep link", open.join(",") === "ai-panel" && focused === "ai-title", `open ${open.join(",")}, focus #${focused}`);
  await page.screenshot({ path: `${dir}/s1-phone-ai.png`, fullPage: false });
  await page.getByRole("button", { name: /^Connections/ }).click();
  await page.waitForTimeout(300);
  const after = await page.locator("[id$='-panel']").evaluateAll(list => list.filter(node => node.getClientRects().length > 0).map(node => node.id));
  const expanded = await page.locator(".settings-row[aria-expanded='true']").count();
  check("S1 one at a time", after.join(",") === "connections-panel" && expanded === 1, after.join(","));
  await page.getByRole("button", { name: /^Connections/ }).click();
  await page.waitForTimeout(300);
  await page.evaluate(() => window.scrollTo(0, 0));
  const rowsText = await page.locator(".settings-row").evaluateAll(list => list.map(node => node.textContent?.trim() ?? ""));
  check("S1 rows", rowsText.length === 7 && rowsText[6].startsWith("Danger zone"), rowsText.map(row => row.slice(0, 40)).join(" | "));
  await page.screenshot({ path: `${dir}/s1-phone-list.png`, fullPage: true });
  await ctx.close();
}

// ---------------------------------------------------------------- A user without live trades: no badge
{
  // The seed's "user with no live trades" (status.mjs).
  const other = users.find(u => u.email?.startsWith("v2.trader.c+r2@") && u.seededAt);
  if (!other) check("S5 hidden at 0", false, "seeded user without live trades not found");
  else {
    const { ctx, page } = await context({ width: 1440, height: 900 }, false, other);
    await page.goto("/journal");
    await settle(page);
    await page.waitForTimeout(1500);
    const count = await page.locator(".live-badge").count();
    check("S5 hidden at 0", count === 0, `${count} badges for the seeded user without live trades`);
    await ctx.close();
  }
}

await browser.close();
fs.writeFileSync(`${dir}/results.json`, JSON.stringify(results, null, 2));
const failed = results.filter(result => !result.ok);
console.log(`${results.length - failed.length}/${results.length} passed`);
