import fs from "node:fs";
import { launchBrowser, signIn } from "../harness.mjs";
import { REPO } from "../../lib.mjs";

const OUT = process.argv[2] ?? `${REPO}/.local/acceptance/v22/trade`;
fs.mkdirSync(OUT, { recursive: true });
const users = JSON.parse(fs.readFileSync(`${REPO}/.local/seed-v2-users.json`, "utf8")).users;
const user = [...users].reverse().find(u => !u.scenario && u.showcase?.trades && u.seededAt);
const { instance: browser } = await launchBrowser({});
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(ok ? "PASS" : "FAIL", name, detail === undefined ? "" : JSON.stringify(detail));
}
async function settle(p) {
  await p.waitForLoadState("networkidle").catch(() => {});
  await p.waitForTimeout(500);
}
async function context(vp) {
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:3000", viewport: vp });
  ctx.setDefaultTimeout(120000);
  ctx.setDefaultNavigationTimeout(180000);
  const p = await ctx.newPage();
  await signIn(p, user);
  return { ctx, p };
}
function box(p, selector) {
  return p.evaluate(sel => {
    const e = document.querySelector(sel);
    if (!e) return null;
    const b = e.getBoundingClientRect();
    return { top: Math.round(b.top + scrollY), bottom: Math.round(b.bottom + scrollY) };
  }, selector);
}

// ---------------------------------------------------------------- Desktop
{
  const { ctx, p } = await context({ width: 1440, height: 1000 });
  await p.goto("/today");
  await settle(p);
  const cards = await p.$$eval("section[aria-labelledby='today-live-title'] article", arts =>
    arts.map(a => ({
      href: a.querySelector("h3 a").getAttribute("href"),
      title: a.querySelector("h3").innerText,
      facts: Object.fromEntries([...a.querySelectorAll("dl > div")].map(d => [d.querySelector("dt").innerText, [...d.querySelectorAll("dd")].map(x => x.innerText.trim())])),
    })),
  );
  check("Today lists live trades", cards.length > 0, cards.length);
  for (const card of cards) {
    await p.goto(card.href);
    await settle(p);
    const pn = await p.$$eval("#position-now [data-fact]", ds => Object.fromEntries(ds.map(d => [d.dataset.fact, [...d.querySelectorAll("dd")].map(x => x.innerText.trim())])));
    const f = card.facts;
    const moved = Boolean(f.Stop);
    const stopCard = f.Stop ?? f["Initial stop"];
    const problems = [];
    if (f.Entry[0] !== pn.entry[0]) problems.push(["entry", f.Entry[0], pn.entry[0]]);
    if (stopCard[0] !== pn.stop[0]) problems.push(["stop", stopCard[0], pn.stop[0]]);
    if (moved) {
      const movedHint = stopCard.find(h => /^Moved /.test(h)).replace(/^Moved /, "");
      if (!pn.stop[1].toLowerCase().includes(`moved ${movedHint}`.toLowerCase())) problems.push(["moved", movedHint, pn.stop[1]]);
      if (stopCard.includes("At entry") !== pn.stop[1].startsWith("At entry")) problems.push(["atEntry", stopCard, pn.stop[1]]);
      const initial = stopCard.find(h => /^Initial /.test(h))?.replace(/^Initial /, "");
      if (initial && initial !== pn.initialStop[0]) problems.push(["initial", initial, pn.initialStop[0]]);
    } else if (stopCard[0] !== pn.initialStop[0]) {
      problems.push(["initial", stopCard[0], pn.initialStop[0]]);
    }
    if (f["Initial risk"][0] !== pn.initialRisk[0] || (f["Initial risk"][1] ?? null) !== (pn.initialRisk[1] ?? null)) problems.push(["risk", f["Initial risk"], pn.initialRisk]);
    const partial = f.Size[1];
    if (partial && !(pn.openSize[1] ?? "").startsWith(partial)) problems.push(["partials", partial, pn.openSize]);
    if (!partial && pn.openSize[0] !== f.Size[0]) problems.push(["size", f.Size[0], pn.openSize[0]]);
    check(`T1 parity with Today · ${card.title}`, problems.length === 0, problems.length ? problems : pn);

    if (/GBPUSD/.test(card.title)) {
      const pnow = await box(p, "#position-now");
      const close = await box(p, "#result");
      check("T2 GBPUSD 1440x1000: Position now and the whole Close form above the fold", pnow.bottom <= 1000 && close.bottom <= 1000, { pnow, close });
      const order = await p.$$eval("[data-block='main'] section[id]", es => es.filter(e => e.parentElement.closest("section[id]") === null).map(e => e.id));
      check("T2 live order: Close trade, Plan, Execution, Tags", JSON.stringify(order.slice(0, 4)) === JSON.stringify(["result", "plan", "execution", "review"]), order);
      const planBtn = await p.$eval("#plan-heading ~ * button[aria-expanded], #plan button[aria-controls='plan-panel']", b => ({
        name: b.textContent.replace(/\s+/g, " ").trim(),
        expanded: b.getAttribute("aria-expanded"),
        hidden: document.getElementById("plan-panel").hidden,
      }));
      check("T3 live plan collapsed behind 'Show locked plan'", planBtn.expanded === "false" && planBtn.hidden && planBtn.name === "Show locked plan", planBtn);
      const exec = await p.$eval("#execution button[aria-controls='execution-panel']", b => ({ name: b.textContent.replace(/\s+/g, " ").trim(), expanded: b.getAttribute("aria-expanded") }));
      check("T3 Plan vs reality collapsed", exec.expanded === "false" && exec.name === "Show Plan vs reality", exec);
      const band = await p.$eval("#journal [data-collapsible] button[aria-expanded]", b => ({ name: b.textContent.replace(/\s+/g, " ").trim(), expanded: b.getAttribute("aria-expanded") }));
      check("T4 Before entry band collapsed with a specific name", band.expanded === "false" && /^Show \d+ Before entry records?$/.test(band.name), band);
      await p.screenshot({ path: `${OUT}/desktop-live.png` });
      await p.click("#plan button[aria-controls='plan-panel']");
      const opened = await p.$eval("#plan-panel", e => ({ hidden: e.hidden, thesis: /Thesis/.test(e.innerText), risk: /Risk Engine at lock/.test(e.innerText) }));
      check("T3 Show locked plan opens the unchanged plan", !opened.hidden && opened.risk, opened);
      await p.click("#plan button[aria-controls='plan-panel']");
      await p.evaluate(() => window.scrollTo(0, 700));
      await p.waitForTimeout(300);
      const comp = await p.$eval("[data-journal-composer]", e => {
        const b = e.getBoundingClientRect();
        return { top: Math.round(b.top), bottom: Math.round(b.bottom), vh: innerHeight };
      });
      check("T4 desktop composer stays in view as the timeline scrolls", comp.top >= 0 && comp.bottom <= comp.vh, comp);
      await p.screenshot({ path: `${OUT}/desktop-live-scrolled.png` });
      // A link to a Before entry record opens the band first.
      const beforeId = await p.$$eval("#journal [data-collapsible] li[id]", lis => lis.map(li => li.id).find(id => /^(journal|event):/.test(id)) ?? null);
      if (beforeId === null) {
        // No linkable record before entry on this trade: open the band the way a link does.
        await p.evaluate(() => document.querySelector("#journal [data-collapsible] li[id]").dispatchEvent(new Event("probe")));
      }
      if (beforeId !== null) {
        await p.evaluate(id => { window.location.hash = id; }, beforeId);
        await p.waitForTimeout(800);
        const shown = await p.evaluate(id => { const li = document.getElementById(id); return { id, focused: document.activeElement === li, visible: li.offsetParent !== null }; }, beforeId);
        check("T4 a link to a Before entry record opens the band", shown.visible && shown.focused, shown);
      } else {
        console.log("note: no journal or event record before entry on this trade");
      }
    }
  }

  // Every trade state: the evidence grid, thumbnail requests and one Technical details.
  await p.goto("/journal");
  await settle(p);
  const hrefs = [...new Set(await p.$$eval("a[href^='/trades/']", as => as.map(a => a.getAttribute("href").split("#")[0]).filter(h => /^\/trades\/[0-9a-f-]{36}$/.test(h))))];
  const seen = {};
  for (const href of hrefs) {
    const thumbs = [];
    const onRequest = r => { if (/variant=thumb/.test(r.url())) thumbs.push(r.url()); };
    p.on("request", onRequest);
    await p.goto(href);
    await settle(p);
    p.off("request", onRequest);
    const info = await p.evaluate(() => ({
      state: document.querySelector("[data-trade-workspace]")?.dataset.tradeWorkspace,
      td: document.querySelectorAll("details.technical-details").length,
      summaries: [...document.querySelectorAll("summary")].filter(s => /Technical details/.test(s.textContent)).length,
      grids: [...document.querySelectorAll("#evidence ul.grid")].map(u => getComputedStyle(u).gridTemplateColumns.split(" ").length),
      thumbs: new Set([...document.querySelectorAll("img")].map(i => i.getAttribute("src")).filter(s => /variant=thumb/.test(s ?? ""))).size,
      collapsedPlan: Boolean(document.querySelector("#plan[data-collapsible]")),
      sections: [...document.querySelectorAll("#technical-details h3")].map(h => h.textContent),
    }));
    seen[info.state] = (seen[info.state] ?? 0) + 1;
    if (seen[info.state] > 2) continue;
    const tag = `${info.state} ${href.slice(8, 16)}`;
    check(`T7 ${tag}: exactly one Technical details`, info.td === 1 && info.summaries === 1, { td: info.td, summaries: info.summaries, sections: info.sections });
    if (info.grids.length) check(`T6 ${tag}: evidence 3 across`, info.grids.every(n => n === 3), info.grids);
    check(`T6 ${tag}: each thumbnail requested once`, new Set(thumbs).size === info.thumbs && thumbs.length === info.thumbs, { requests: thumbs.length, shown: info.thumbs });
    if (info.state === "closed" || info.state === "reviewed") check(`T3 ${tag}: plan open by default`, !info.collapsedPlan);
  }
  console.log("states seen", JSON.stringify(seen));
  await ctx.close();
}

// ---------------------------------------------------------------- Developer mode opens it
{
  const { ctx, p } = await context({ width: 1440, height: 1000 });
  await ctx.addCookies([{ name: "tos_dev", value: "1", url: "http://127.0.0.1:3000" }]);
  await p.goto("/today");
  await settle(p);
  const href = await p.$eval("section[aria-labelledby='today-live-title'] h3 a", a => a.getAttribute("href"));
  await p.goto(href);
  await settle(p);
  const open = await p.$$eval("details.technical-details", ds => ds.map(d => d.open));
  check("T7 Developer mode opens the one Technical details", open.length === 1 && open[0] === true, open);
  await ctx.close();
}

// ---------------------------------------------------------------- Phone
{
  const { ctx, p } = await context({ width: 393, height: 852 });
  await p.goto("/today");
  await settle(p);
  const href = await p.$$eval("section[aria-labelledby='today-live-title'] h3 a", as => (as.find(a => /GBPUSD/.test(a.textContent)) ?? as[0]).getAttribute("href"));
  await p.goto(href);
  await settle(p);
  const close = await box(p, "#result");
  check("T2 phone: Close starts within about 1.2 screens", close.top <= 852 * 1.2, close);
  const dock = await p.$eval("[data-live-dock]", e => ({
    text: e.innerText.replace(/\s+/g, " "),
    bottom: Math.round(e.getBoundingClientRect().bottom),
    titleWidth: Math.round(e.querySelector("p").getBoundingClientRect().width),
  }));
  check("T5 docked bar: Note, Stop, Partial, Close", /Note.*Stop.*Partial.*Close/.test(dock.text), dock);
  await p.screenshot({ path: `${OUT}/phone-live.png` });
  const writes = [];
  p.on("request", r => { if (r.method() !== "GET" && r.method() !== "HEAD") writes.push(`${r.method()} ${r.url()}`); });
  await p.click("[data-live-dock] button[aria-label^='Stop']");
  await p.waitForTimeout(900);
  const state = await p.evaluate(() => ({
    focused: document.activeElement?.matches("[data-journal-composer]") ?? false,
    kind: document.querySelector("form[aria-label='Add to trade journal'] input[name='kind']:checked")?.value,
    stopField: [...document.querySelectorAll("label")].some(l => /New stop price/.test(l.textContent)),
  }));
  check("T5 Stop opens the composer on Stop with focus in it", state.focused && state.kind === "STOP_CHANGE" && state.stopField, state);
  await p.screenshot({ path: `${OUT}/phone-stop.png` });
  check("T5 nothing is written until Save (Stop)", writes.length === 0, writes);
  await p.evaluate(() => document.activeElement?.blur());
  await p.click("[data-live-dock] button[aria-label='Close trade']");
  await p.waitForTimeout(900);
  const closeFocus = await p.evaluate(() => ({ id: document.activeElement?.id, inClose: Boolean(document.activeElement?.closest("#close-trade")) }));
  check("T5 Close focuses the existing close form", closeFocus.inClose, closeFocus);
  check("T5 nothing is written until confirmed (Close)", writes.length === 0, writes);
  const width = await p.evaluate(() => document.documentElement.scrollWidth);
  check("phone page fits 393 px", width <= 393, width);
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await p.waitForTimeout(300);
  const last = await p.evaluate(() => {
    const td = document.querySelector("#technical-details").getBoundingClientRect();
    const dockTop = document.querySelector("[data-live-dock]").getBoundingClientRect().top;
    return { tdBottom: Math.round(td.bottom), dockTop: Math.round(dockTop) };
  });
  check("T5 nothing important hides beneath the bar (page end clears it)", last.tdBottom <= last.dockTop, last);
  await ctx.close();
}

await browser.close();
const failed = results.filter(r => !r.ok);
console.log(`${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
