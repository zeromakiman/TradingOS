import fs from "node:fs";
import { launchBrowser, signIn } from "../harness.mjs";
import { REPO } from "../../lib.mjs";

// Epic 7 browser verification (Plan Trade and Record Live Trade: PT1–PT7). Screenshots into <dir>. Synthetic seeded user only.
const dir = process.argv[2] ?? `${REPO}/.local/acceptance/v22/forms`;
fs.mkdirSync(dir, { recursive: true });
const users = JSON.parse(fs.readFileSync(`${REPO}/.local/seed-v2-users.json`, "utf8")).users;
const user = [...users].reverse().find(u => !u.scenario && u.showcase?.trades && u.seededAt);
const { instance: browser } = await launchBrowser({});
const results = [];
const check = (id, ok, detail = "") => {
  results.push({ id, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${id}${detail ? ` · ${detail}` : ""}`);
};
// A 1×1 PNG: the upload route validates real image bytes.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

async function context(viewport, mobile = false) {
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:3000", viewport, ...(mobile ? { isMobile: true, hasTouch: true } : {}) });
  ctx.setDefaultTimeout(120000);
  ctx.setDefaultNavigationTimeout(180000);
  const page = await ctx.newPage();
  await signIn(page, user);
  return { ctx, page };
}
const settle = async page => {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(500);
};
const actions = page => {
  const seen = [];
  page.on("request", request => {
    if (request.method() === "POST" && request.headers()["next-action"]) seen.push(request.url());
  });
  return seen;
};
const chipSymbols = page => page.locator('input[name="instrument"]').evaluateAll(inputs => inputs.map(input => input.closest("label")?.textContent?.trim() ?? ""));


async function chooseAccount(page, id) {
  const select = page.locator(id);
  if ((await select.inputValue()) !== "") return;
  const options = await select.locator("option:not([disabled])").evaluateAll(list => list.map(option => ({ value: option.value, label: option.textContent ?? "" })));
  const pick = options.find(option => option.label.startsWith("FTMO")) ?? options[0];
  await select.selectOption(pick.value);
  await page.waitForTimeout(300);
}

async function pickInstrument(page, symbol) {
  const chip = page.locator("label.chip-toggle", { hasText: new RegExp(`^${symbol}$`) });
  if (await chip.count()) await chip.first().click();
  else await page.getByLabel("All instruments").selectOption({ label: symbol });
}

// ---------------------------------------------------------------- Plan Trade, desktop: markers, chips, sticky preview
{
  const { ctx, page } = await context({ width: 1440, height: 1000 });
  await page.goto("/trades/new");
  await settle(page);
  await chooseAccount(page, "#plan-account");
  const text = await page.locator("main").innerText();
  check("PT1 plan legend", text.includes("required to save") && text.includes("needed to lock: you can save a draft without it"), "");
  const stop = page.locator("#plan-stop");
  const described = (await stop.getAttribute("aria-describedby")) ?? "";
  check("PT1 stop is described, not required", described.includes("plan-stop-lock") && (await stop.getAttribute("aria-required")) === null, described);
  check("PT1 entry required", (await page.locator("#plan-entry").getAttribute("aria-required")) === "true");
  const lockColor = await page.locator("#plan-stop-lock").evaluate(el => getComputedStyle(el).backgroundColor);
  check("PT1 lock pill warning-soft, not an error", !/rgb\(2\d\d, \d{1,2}, \d{1,2}\)/.test(lockColor), lockColor);
  const newsDescribed = await page.locator("#plan-news fieldset").getAttribute("aria-describedby");
  check("PT1 news marker described", newsDescribed === "plan-news-marker plan-news-hint" && text.includes("Affects risk check"), newsDescribed ?? "");
  check("PT1 model note", text.includes("Planned trades use a model the Risk Engine validates. Custom models can be recorded on live-first trades."));
  const chips = await chipSymbols(page);
  const all = await page.getByLabel("All instruments").count();
  check("PT7 plan chips", chips.length > 0 && (all ? chips.length <= 4 : chips.length <= 6), `${chips.join(", ")}${all ? " + All instruments" : ""}`);
  const aside = page.locator('aside[aria-label="Risk check and save"]');
  const position = await aside.evaluate(el => getComputedStyle(el).position);
  const asideBox = await aside.boundingBox();
  const cardBox = await page.locator("#plan-setup").boundingBox();
  check("PT3 desktop preview unchanged (sticky, right column)", position === "sticky" && asideBox && cardBox && asideBox.x > cardBox.x + cardBox.width, `${position} x=${asideBox?.x}`);
  await page.screenshot({ path: `${dir}/plan-desktop.png`, fullPage: true });
  await page.mouse.wheel(0, 1400);
  await page.waitForTimeout(400);
  const stuck = await aside.boundingBox();
  check("PT3 desktop preview stays in view after scrolling", stuck && stuck.y >= 0 && stuck.y < 200, `y=${stuck?.y}`);
  await ctx.close();
}

// ---------------------------------------------------------------- Plan Trade, phone: docked summary and preview placement
{
  const { ctx, page } = await context({ width: 393, height: 852 }, true);
  await page.goto("/trades/new");
  await settle(page);
  await chooseAccount(page, "#plan-account");
  const chips = await chipSymbols(page);
  const symbol = chips.includes("EURUSD") ? "EURUSD" : chips[0];
  await pickInstrument(page, symbol);
  await page.locator("label.segmented-item", { hasText: "Long" }).first().click();
  await page.locator('input[name="model"]').first().check({ force: true });
  const isFx = symbol === "EURUSD";
  await page.locator("#plan-entry").fill(isFx ? "1.10000" : "100");
  await page.locator("#plan-stop").fill(isFx ? "1.09800" : "99");
  await page.locator("#plan-target").fill(isFx ? "1.10700" : "104");
  await page.waitForTimeout(400);
  const dock = page.locator('form [data-docked="bottom"]');
  const dockText = (await dock.innerText()).replace(/\s+/g, " ");
  const figures = dockText.match(/[\d.,]+ \S+ · \S+ \([\d.]+%\) · [\d.]+R/)?.[0] ?? null;
  const previewText = (await page.locator("#risk-preview").innerText()).replace(/\s+/g, " ");
  const [quantity] = figures ? figures.split(" ") : [""];
  check("PT2 dock shows size · risk (%) · RR", figures !== null && previewText.includes(quantity), dockText);
  const pricesY = (await page.locator("#plan-prices").boundingBox())?.y ?? -1;
  const previewY = (await page.locator("#risk-preview").boundingBox())?.y ?? -1;
  const thesisY = (await page.locator("#plan-thesis-section").boundingBox())?.y ?? -1;
  check("PT3 phone preview follows Prices and risk", previewY > pricesY && thesisY > previewY, `prices ${Math.round(pricesY)} · preview ${Math.round(previewY)} · thesis ${Math.round(thesisY)}`);
  await page.screenshot({ path: `${dir}/plan-phone-filled.png`, fullPage: false });
  // A blocked plan: the pill counts the blocking reasons the preview lists.
  await page.locator("label.chip-toggle", { hasText: "Custom" }).click();
  await page.locator("#plan-risk-custom").fill("9");
  await page.waitForTimeout(400);
  const pill = (await dock.locator(".pill").innerText()).replace(/\s+/g, " ");
  const reasons = await page.locator('#risk-preview ul[aria-label="Blocking reasons"] > li').count();
  check("PT2 blocked pill with the reason count", pill.startsWith("Blocked") && pill.includes(`· ${reasons}`), `${pill} · ${reasons} listed`);
  await dock.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${dir}/plan-phone-blocked.png`, fullPage: false });
  await ctx.close();
}

// ---------------------------------------------------------------- Record Live Trade: legend, chips, model chips, 1R
let liveSymbol = "EURUSD";
{
  const { ctx, page } = await context({ width: 1440, height: 1000 });
  await page.goto("/trades/live/new");
  await settle(page);
  await chooseAccount(page, "#live-account");
  const text = await page.locator("main").innerText();
  check("PT1 live legend", /required\s+everything else is optional and can be added later/.test(text));
  const chips = await chipSymbols(page);
  liveSymbol = chips.includes("EURUSD") ? "EURUSD" : chips[0];
  check("PT7 live chips", chips.length > 0, chips.join(", "));
  const checkedModel = await page.locator('input[name="entryModel"]:checked').evaluate(el => el.closest("label")?.textContent?.trim());
  check("PT4 No model is the default", checkedModel === "No model", checkedModel ?? "");
  const dashed = await page.locator("label.chip-toggle-dashed").evaluateAll(labels => labels.map(label => `${label.textContent?.trim()}:${getComputedStyle(label).borderTopStyle}`));
  check("PT4 custom models dashed", dashed.every(entry => entry.endsWith(":dashed")), dashed.join(" | ") || "no custom models on this account");
  await pickInstrument(page, liveSymbol);
  await page.locator("label.segmented-item", { hasText: "Long" }).first().click();
  const isFx = liveSymbol === "EURUSD";
  await page.locator("#live-entry").fill(isFx ? "1.10000" : "100");
  await page.locator("summary", { hasText: "Size, stop and risk" }).click();
  await page.locator("#live-size").fill("1");
  await page.locator("#live-stop").fill(isFx ? "1.09800" : "99");
  await page.waitForTimeout(300);
  const line = (await page.locator("[data-one-r]").innerText().catch(() => "")).trim();
  check("PT5 visible 1R", /^Risk at stop \S+ · this is 1R for this trade$/.test(line), line);
  await page.screenshot({ path: `${dir}/live-desktop.png`, fullPage: true });
  await ctx.close();
}

// ---------------------------------------------------------------- Record Live Trade, phone: forced upload failure → one trade, Retry
{
  const { ctx, page } = await context({ width: 393, height: 852 }, true);
  const sent = actions(page);
  const uploads = [];
  page.on("response", response => {
    if (/\/api\/trades\/[^/]+\/evidence$/.test(new URL(response.url()).pathname) && response.request().method() === "POST") uploads.push(response.status());
  });
  await page.route("**/api/trades/*/evidence", route => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) }));
  await page.goto("/trades/live/new");
  await settle(page);
  await chooseAccount(page, "#live-account");
  check("PT6 camera offered on a phone", await page.getByRole("button", { name: "Take photo" }).isVisible());
  await pickInstrument(page, liveSymbol);
  await page.locator("label.segmented-item", { hasText: "Long" }).first().click();
  await page.locator("#live-entry").fill(liveSymbol === "EURUSD" ? "1.10000" : "100");
  await page.locator('input[type="file"]:not([capture])').first().setInputFiles({ name: "m5.png", mimeType: "image/png", buffer: PNG });
  await page.waitForTimeout(300);
  const dockText = (await page.locator('form [data-docked="bottom"]').innerText()).replace(/\s+/g, " ");
  check("PT6 staged · dock summary", dockText.startsWith(`${liveSymbol} · Long`), dockText);
  await page.screenshot({ path: `${dir}/live-phone-staged.png`, fullPage: true });
  await page.getByRole("button", { name: "Start live journal" }).click();
  await page.waitForURL(/\/trades\/[0-9a-f-]{36}/, { timeout: 120000 });
  await settle(page);
  const tradeUrl = page.url();
  const notice = page.getByText("1 screenshot didn't upload. Your trade is saved.");
  check("PT6 trade page opens with the failure", await notice.first().isVisible(), tradeUrl.replace(/^.*\/trades\//, "/trades/"));
  const status = await page.locator('p[role="status"]', { hasText: "didn't upload" }).count();
  check("PT6 failure announced politely", status === 1);
  const retry = page.getByRole("button", { name: /^Retry uploading / });
  check("PT6 named Retry", await retry.isVisible(), await retry.innerText());
  check("PT6 recorded once (1 action), uploads only refused", sent.length === 1 && uploads.length >= 1 && uploads.every(code => code === 503), `${sent.length} action(s) · uploads ${uploads.join(",")}`);
  await page.screenshot({ path: `${dir}/live-phone-upload-failed.png`, fullPage: false });
  await page.unroute("**/api/trades/*/evidence");
  const before = sent.length;
  uploads.length = 0;
  await retry.click();
  await page.getByText(/Screenshot saved/).first().waitFor({ timeout: 60000 });
  await settle(page);
  const thumbs = await page.locator('img[src*="/api/evidence/"]').count();
  check("PT6 Retry uploads the image only", sent.length === before && uploads.length === 1 && uploads[0] < 300 && page.url() === tradeUrl, `actions +${sent.length - before} · uploads ${uploads.join(",")} · thumbnails ${thumbs}`);
  await page.screenshot({ path: `${dir}/live-phone-retried.png`, fullPage: false });
  await ctx.close();
}

await browser.close();
const passed = results.filter(result => result.ok).length;
console.log(`${passed}/${results.length} passed`);
fs.writeFileSync(`${dir}/results.json`, JSON.stringify(results, null, 2));
