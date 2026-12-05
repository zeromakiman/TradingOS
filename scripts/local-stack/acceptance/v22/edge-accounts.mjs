import fs from "node:fs";
import { launchBrowser, signIn } from "../harness.mjs";
import { REPO } from "../../lib.mjs";

// Epic 5 browser verification (EDGE E1–E8, Journal → EDGE, Accounts A1–A7). Screenshots into <dir>.
const dir = process.argv[2] ?? `${REPO}/.local/acceptance/v22/edge-accounts`;
fs.mkdirSync(dir, { recursive: true });
const users = JSON.parse(fs.readFileSync(`${REPO}/.local/seed-v2-users.json`, "utf8")).users;
const user = [...users].reverse().find(u => !u.scenario && u.showcase?.trades && u.seededAt);
const { instance: browser } = await launchBrowser({});
const results = [];
const check = (id, ok, detail = "") => {
  results.push({ id, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${id}${detail ? ` · ${detail}` : ""}`);
};

async function context(viewport) {
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:3000", viewport });
  ctx.setDefaultTimeout(120000);
  ctx.setDefaultNavigationTimeout(180000);
  const page = await ctx.newPage();
  await signIn(page, user);
  return { ctx, page };
}
const settle = async page => {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(400);
};
/** Requests the page sends while `action` runs (documents, RSC, fetches): switching views must send none. */
async function requestsDuring(page, action) {
  const seen = [];
  const listener = request => {
    if (["document", "fetch", "xhr"].includes(request.resourceType())) seen.push(request.url());
  };
  page.on("request", listener);
  await action();
  await page.waitForTimeout(500);
  page.off("request", listener);
  return seen;
}
const title = page => page.locator("#edge-breakdowns .chart-frame-title").first().textContent();

// ---------------------------------------------------------------- EDGE desktop
{
  const { ctx, page } = await context({ width: 1440, height: 1000 });
  await ctx.clearCookies({ name: "tos_explorer" }).catch(() => {});
  await page.goto("/edge");
  await settle(page);
  await page.screenshot({ path: `${dir}/edge-desktop.png`, fullPage: true });
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  check("E-page height", height < 3200, `${height}px (was about 4,680)`);
  // E1 sticky section bar.
  const bar = page.locator('nav[aria-label="Sections of this page"]');
  check("E1 jumps", (await bar.locator("a").allTextContents()).join("|") === "Results|Curve|Days|Distribution|Breakdowns");
  await page.mouse.wheel(0, 1600);
  await page.waitForTimeout(300);
  const barTop = await bar.evaluate(element => element.getBoundingClientRect().top);
  check("E1 sticky", barTop >= 50 && barTop <= 60, `top ${barTop}px after scrolling`);
  await page.evaluate(() => window.scrollTo(0, 0));
  // E2 equity + underwater in one card.
  check("E2 underwater", (await page.locator("#edge-curve .chart-underwater").count()) === 1 && (await page.locator("#edge-curve").textContent()).includes("R drawdown · distance below the running peak"));
  // E3 Days card: Calendar default, Daily bars on the device.
  const days = page.locator("#edge-days");
  const toBars = await requestsDuring(page, () => days.getByRole("button", { name: "Daily bars" }).first().click());
  const barsShown = await days.locator('[hidden] .calendar-grid, [hidden] table').count();
  check("E3 days switch", toBars.length === 0 && (await days.locator(".chart-frame-title:visible").first().textContent()) === "Days", `${toBars.length} requests`);
  await days.getByRole("button", { name: "Calendar" }).first().click();
  void barsShown;
  // E4 distribution beside Days, a third of the row.
  const [daysBox, distBox] = [await days.boundingBox(), await page.locator("#edge-distribution").boundingBox()];
  check("E4 beside", Math.abs(daysBox.y - distBox.y) < 2 && daysBox.width / distBox.width > 1.8, `${Math.round(daysBox.width)} / ${Math.round(distBox.width)}`);
  // E7 caveat line.
  check("E7 caveat", (await page.locator("#edge-results").textContent()).includes("How these numbers work") && !(await page.locator("#edge-results").textContent()).includes("R is per-trade risk units, not money."));
  // E5 explorer: grouped list, fixed order; choosing a breakdown sends no request and is remembered.
  const groups = await page.locator("#edge-breakdowns fieldset p").allTextContents();
  check("E5 groups", groups.join("|").toUpperCase() === "SETUP|TIMING|RISK|PROCESS|ACCOUNTS", groups.join(" · "));
  check("E5 initial", (await title(page)) === "Net R by model");
  // E8 on By model: fixed order on every measure, Other model hatched with Early.
  const order = [];
  for (const measure of ["Net R", "Expectancy", "Win rate", "Profit factor", "Trades"]) {
    await page.locator("#edge-breakdowns fieldset.choice-group").getByText(measure, { exact: true }).click();
    await page.waitForTimeout(150);
    order.push((await page.locator("#edge-breakdowns .hbar-name").allTextContents()).join(" > "));
    if (measure === "Expectancy") {
      const other = page.locator("#edge-breakdowns li", { hasText: "Other model" });
      check("E8 early", (await other.locator(".hbar-early").count()) > 0 && (await other.locator('[data-evidence="insufficient"]').count()) > 0, "Other model hatched with Early");
      check("E8 reference", (await page.locator("#edge-breakdowns .hbar-ref-label").allTextContents()).some(text => text.startsWith("All trades")));
      await page.screenshot({ path: `${dir}/edge-measure-expectancy.png`, clip: await page.locator("#edge-breakdowns").boundingBox() });
    }
    if (measure === "Profit factor") check("E8 pf line", (await page.locator("#edge-breakdowns .hbar-ref-label").allTextContents()).includes("1.00 break-even"));
  }
  check("E8 order", new Set(order).size === 1 && order[0].startsWith("OB first touch > OTE > Other model"), order[0]);
  const pick = await requestsDuring(page, async () => {
    await page.locator("#edge-breakdowns fieldset label", { hasText: "By entry session" }).click();
    await page.locator("#edge-breakdowns fieldset.choice-group").getByText("Win rate", { exact: true }).click();
  });
  check("E5/E8 no request", pick.length === 0, `${pick.length} requests`);
  await page.reload();
  await settle(page);
  check("E5/E8 remembered", (await title(page)) === "Win rate by entry session", await title(page));
  await page.getByText("Show all as cards").click();
  check("E5 cards", (await page.locator("#edge-breakdowns .chart-frame-title").count()) >= 8);
  await page.screenshot({ path: `${dir}/edge-cards.png`, clip: await page.locator("#edge-breakdowns").boundingBox() });
  // Back to the defaults for the next visit.
  await page.locator("#edge-breakdowns fieldset.choice-group").first().getByText("Net R", { exact: true }).click();
  await page.getByText("Explorer", { exact: true }).click();
  await page.locator("#edge-breakdowns fieldset label", { hasText: "By model" }).click();
  // E6 pills.
  await page.selectOption('select[name="model"]', "OTE");
  await page.waitForURL(/model=OTE/);
  await settle(page);
  const pill = await page.locator('select[name="model"] option:checked').textContent();
  check("E6 pill", pill === "Model: OTE" && (await page.getByRole("button", { name: "Remove filter: Model" }).count()) === 1 && (await page.getByRole("link", { name: "Clear all" }).count()) === 1, pill);
  await page.screenshot({ path: `${dir}/edge-pills.png`, clip: { x: 0, y: 0, width: 1440, height: 400 } });
  await ctx.close();
}

// ---------------------------------------------------------------- EDGE phone
{
  const { ctx, page } = await context({ width: 393, height: 852 });
  await page.goto("/edge");
  await settle(page);
  await page.screenshot({ path: `${dir}/edge-phone.png`, fullPage: true });
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  check("E-phone height", height < 4000, `${height}px (was about 4,760)`);
  check("E-phone switch", (await page.locator('#edge-breakdowns select').count()) === 2 && (await page.locator("#edge-breakdowns fieldset label:visible").count()) === 0);
  check("E-phone no overflow", (await page.evaluate(() => document.documentElement.scrollWidth)) <= 393);
  await ctx.close();
}

// ---------------------------------------------------------------- Journal → EDGE
{
  const { ctx, page } = await context({ width: 1440, height: 1000 });
  await page.goto("/journal?model=OTE");
  await settle(page);
  const plain = page.getByRole("link", { name: /^Statistics in EDGE/ });
  check("J7 plain", (await plain.textContent()).trim() === "Statistics in EDGE →", await plain.getAttribute("href"));
  await page.goto("/journal?model=OTE&state=live");
  await settle(page);
  const some = page.getByRole("link", { name: /^Statistics in EDGE/ });
  check("J7 some", (await some.textContent()).includes("(some filters not applied)") && (await some.getAttribute("title")).includes("State: Live"));
  await some.click();
  await page.waitForURL(/\/edge/);
  await settle(page);
  const notice = await page.getByRole("status").filter({ hasText: "From the Journal" }).textContent();
  check("J7 notice", notice.includes("Applied: Model: OTE") && notice.includes("State: Live (EDGE counts closed trades only)") && notice.includes("Back to the Journal"), notice.slice(0, 160));
  await page.screenshot({ path: `${dir}/edge-from-journal.png`, clip: { x: 0, y: 0, width: 1440, height: 560 } });
  await ctx.close();
}

// ---------------------------------------------------------------- Accounts
{
  const { ctx, page } = await context({ width: 1440, height: 1000 });
  await page.goto("/accounts");
  await settle(page);
  check("A9 accounts list without a trading-status column", !(await page.locator("table thead").first().textContent()).includes("Status"));
  const href = await page.locator("table a.ui-table-link").first().getAttribute("href");
  await page.goto(href);
  await settle(page);
  await page.screenshot({ path: `${dir}/account-desktop.png`, fullPage: true });
  const body = await page.locator("main").textContent();
  check("A1 statement", body.includes("Balance from trades excludes deposits, withdrawals and payouts: Trading OS doesn't record cash flows. Recorded balance and equity are the values you entered, so they can differ from it."));
  const equity = page.locator("#equity");
  // A2: Balance from trades only, green at or above the starting balance and red below, with a labelled dashed line.
  const balance = await equity.evaluate(node => {
    const svg = [...node.querySelectorAll(".chart-svg")].find(el => el.getClientRects().length > 0);
    const groups = svg ? [...svg.querySelectorAll(":scope > g")].map(group => group.getAttribute("class") ?? "") : [];
    const line = node.querySelector(".chart-sign-baseline");
    const label = node.querySelector(".chart-sign-baseline-label")?.textContent?.trim() ?? "";
    return { groups, dashed: line ? getComputedStyle(line).borderTopStyle || getComputedStyle(line).backgroundImage : "", label };
  });
  check(
    "A2 balance chart against the starting balance",
    balance.groups.some(cls => /pos/.test(cls)) && balance.label.length > 0 && /dashed|gradient/.test(balance.dashed),
    JSON.stringify(balance),
  );
  check("A3 money default", (await equity.locator(".chart-frame-title:visible").first().textContent()) === "Balance from trades");
  const toR = await requestsDuring(page, () => equity.getByRole("button", { name: "R", exact: true }).first().click());
  check("A3 R view", (await equity.locator(".chart-frame-title:visible").first().textContent()) === "Cumulative R" && (await equity.locator(".chart-underwater:visible").count()) === 1 && toR.length === 0);
  check("A4 days card", (await page.locator("#calendar .chart-frame-title:visible").first().textContent()) === "Days" && (await page.locator("#calendar").getByRole("button", { name: "Daily bars" }).count()) >= 1);
  const trades = page.locator('section[aria-labelledby="account-trades"]');
  check("A5 trades card", (await trades.count()) === 1 && (await page.locator('[aria-labelledby="live-trades"]').count()) <= 1);
  const options = await page.locator('#account-breakdowns ~ * input[name="edge-breakdown"], section[aria-labelledby="account-breakdowns"] input[name="edge-breakdown"]').evaluateAll(inputs => inputs.map(input => input.value));
  const edgeLink = await page.getByRole("link", { name: /All breakdowns for this account in EDGE/ }).getAttribute("href");
  check("A6 explorer", options.join("|") === "model|session" && /account=|accountFilter=/.test(edgeLink), `${options.join(",")} · ${edgeLink}`);
  await page.goto(`/accounts/${href.match(/accounts\/([^/?]+)/)[1]}/manage`);
  await settle(page);
  const zone = page.locator('section[aria-labelledby="danger-zone-heading"]');
  const zoneBox = await zone.boundingBox();
  const formBox = await page.locator('section[aria-labelledby="profile-heading"]').boundingBox();
  check("A7 danger zone", zoneBox && formBox && zoneBox.y > formBox.y + formBox.height && (await zone.textContent()).includes("Archive this account (recommended)"));
  await zone.screenshot({ path: `${dir}/account-danger-zone.png` });
  await ctx.close();
  const phone = await context({ width: 393, height: 852 });
  await phone.page.goto(href);
  await settle(phone.page);
  await phone.page.screenshot({ path: `${dir}/account-phone.png`, fullPage: true });
  check("A8 phone Account values show recorded equity", await phone.page.getByText("Recorded equity").first().isVisible());
  check("A-phone no overflow", (await phone.page.evaluate(() => document.documentElement.scrollWidth)) <= 393);
  await phone.ctx.close();
}

await browser.close();
const failed = results.filter(result => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(`${dir}/verify-epic5.json`, JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
