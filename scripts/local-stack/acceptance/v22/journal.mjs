import fs from "node:fs";
import { launchBrowser, signIn } from "../harness.mjs";
import { REPO } from "../../lib.mjs";
const OUT = process.argv[2] ?? `${REPO}/.local/acceptance/v22/journal`;
fs.mkdirSync(OUT, { recursive: true });
const users = JSON.parse(fs.readFileSync(`${REPO}/.local/seed-v2-users.json`, "utf8")).users;
const user = [...users].reverse().find(u => !u.scenario && u.showcase?.trades && u.seededAt);
const { instance: browser } = await launchBrowser({});
let pass = 0, fail = 0;
const check = (name, ok, detail) => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${name}`, detail === undefined ? "" : JSON.stringify(detail)); };
const settle = async p => { await p.waitForLoadState("networkidle").catch(() => {}); await p.waitForTimeout(400); };

/** Average height per trade of days holding exactly one trade (day row + row), and rows per day. */
const perTrade = p => p.evaluate(() => {
  const out = [];
  for (const section of document.querySelectorAll("main section[aria-labelledby^='journal-day-']")) {
    if (section.querySelectorAll("ol > li").length === 1) out.push(section.getBoundingClientRect().height);
  }
  return { days: out.length, avg: out.length ? Math.round(out.reduce((a, b) => a + b, 0) / out.length) : null };
});

async function context(vp) {
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:3000", viewport: vp });
  ctx.setDefaultTimeout(120000); ctx.setDefaultNavigationTimeout(180000);
  const p = await ctx.newPage(); await signIn(p, user);
  return { ctx, p };
}

// ── Desktop 1440×1000 ─────────────────────────────────────────────────────────────────────────────
{
  const { ctx, p } = await context({ width: 1440, height: 1000 });
  await p.goto("/journal"); await settle(p);
  const d = await p.evaluate(() => {
    const qv = [...document.querySelectorAll("nav[aria-label='Quick views'] a")].map(a => ({ text: a.textContent, href: a.getAttribute("href"), current: a.getAttribute("aria-current") }));
    const cards = document.querySelectorAll("main .card").length;
    const rows = [...document.querySelectorAll("main ol > li")];
    const thumbs = rows.map(li => ({ img: !!li.querySelector("img"), count: li.querySelector("a")?.innerText.match(/\d+ screenshots?/)?.[0] ?? null }));
    const dashed = document.querySelectorAll("main ol .border-dashed").length;
    const model = [...document.querySelectorAll("main ol [title='TSP + IFVG + CISD']")].map(e => ({ sw: e.scrollWidth, cw: e.clientWidth }));
    const summary = document.querySelector("main [aria-hidden='true'] .max-md\\:hidden")?.parentElement?.parentElement?.innerText.replace(/\n/g, " | ");
    const fold = rows.filter(li => li.getBoundingClientRect().bottom <= innerHeight).length;
    const heights = rows.slice(0, 6).map(li => Math.round(li.getBoundingClientRect().height));
    return { qv, cards, thumbs, dashed, model, summary, fold, heights, sw: document.documentElement.scrollWidth };
  });
  check("J1 quick views All · Open · Needs review · Closed, All current, no counts", d.qv.map(v => v.text).join("|") === "All|Open|Needs review|Closed" && d.qv[0].current === "page" && d.qv.every(v => !/\d/.test(v.text)), d.qv);
  check("J1 quick views link to State filter URLs", d.qv[1].href.includes("state=draft%2Clocked%2Clive") || /state=draft(,|%2C)locked(,|%2C)live/.test(d.qv[1].href), d.qv.map(v => v.href));
  check("J5 one card per page", d.cards === 1, d.cards);
  check("J2 desktop: no placeholder; thumbnail only with evidence", d.dashed === 0 && d.thumbs.every(t => t.img === (t.count !== null)), d.thumbs.slice(0, 8));
  check("J6 TSP + IFVG + CISD in full at 1440", d.model.length > 0 && d.model.every(m => m.sw <= m.cw), d.model);
  check("J8 Older in the summary line", /Older/.test(d.summary ?? ""), d.summary);
  check("desktop rows about 51 px; about 12 above the fold", d.heights.every(h => h >= 49 && h <= 54) && d.fold >= 11, { heights: d.heights, fold: d.fold });
  check("desktop no horizontal overflow", d.sw === 1440, d.sw);
  await p.screenshot({ path: `${OUT}/desktop.png` });

  // Sticky day rows.
  await p.mouse.move(700, 600); await p.mouse.wheel(0, 450); await p.waitForTimeout(400);
  const sticky = await p.evaluate(() => {
    const top = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--docked-top")) || 0;
    // Every day whose section spans the top edge shows its day row right under the top bar.
    const spanning = [...document.querySelectorAll("main section[aria-labelledby^='journal-day-']")].filter(s => { const b = s.getBoundingClientRect(); return b.top < top && b.bottom > top + 80; });
    return { top, spanning: spanning.length, pinned: spanning.filter(s => Math.abs(s.firstElementChild.getBoundingClientRect().top - top) <= 1).length };
  });
  check("J5 a day row sticks under the top bar while its trades scroll", sticky.spanning === 1 && sticky.pinned === 1, sticky);
  await p.screenshot({ path: `${OUT}/desktop-scrolled.png` });

  // Needs review combined with a model filter.
  await p.goto("/journal?model=OTE"); await settle(p);
  await p.click("nav[aria-label='Quick views'] a:has-text('Needs review')"); await p.waitForURL(/state=closed/); await settle(p);
  const url = new URL(p.url());
  const pill = await p.evaluate(() => [...document.querySelectorAll("main button")].map(b => b.innerText.replace(/\n/g, " ")).find(t => /^State/.test(t)) ?? null);
  const current = await p.getAttribute("nav[aria-label='Quick views'] a[aria-current='page']", "href").catch(() => null);
  check("J1 Needs review + model filter keeps both in the URL and the State pill", url.searchParams.get("state") === "closed" && url.searchParams.get("model") === "OTE" && /Closed/.test(pill ?? "") && current !== null, { url: url.search, pill, current });

  // A sparse filtered list: about 85 px per trade.
  await p.goto("/journal?state=reviewed"); await settle(p);
  const sparse = await perTrade(p);
  check("J5 one trade per day: about 85 px per trade on desktop", sparse.days > 0 && sparse.avg >= 78 && sparse.avg <= 92, sparse);
  await p.screenshot({ path: `${OUT}/desktop-filtered.png` });

  // Page 2: Newer in the summary line.
  await p.goto("/journal"); await settle(p);
  const older = await p.getAttribute("main a[rel='next']", "href");
  await p.goto(older); await settle(p);
  const top = await p.evaluate(() => [...document.querySelectorAll("main a[rel='prev']")].length);
  check("J8 Newer in the summary line on page 2 (and in the pagination)", top >= 2, top);

  // Desktop is unaffected by density.
  await p.goto("/journal"); await settle(p);
  const detailShown = await p.evaluate(() => document.querySelector("[data-density]")?.getAttribute("data-density") === "compact" && [...document.querySelectorAll("main [data-row-detail]")].every(e => getComputedStyle(e).position !== "absolute"));
  const toggleHidden = await p.evaluate(() => [...document.querySelectorAll("input[name='journal-density']")].every(i => i.getBoundingClientRect().width === 0));
  check("J9 desktop unaffected (no switch, detail not hidden)", detailShown && toggleHidden, { detailShown, toggleHidden });
  await ctx.close();
}

// ── Phone 393×852 ────────────────────────────────────────────────────────────────────────────────
{
  const { ctx, p } = await context({ width: 393, height: 852 });
  const images = [];
  p.on("request", r => { if (r.resourceType() === "image" || r.url().includes("/api/evidence/")) images.push(r.url()); });
  await p.goto("/journal"); await settle(p);
  await p.mouse.wheel(0, 3000); await p.waitForTimeout(600); await p.mouse.wheel(0, -3000); await p.waitForTimeout(300);
  check("J2 phone loads no thumbnail image (whole page scrolled)", images.filter(u => u.includes("/api/evidence/")).length === 0, images.slice(0, 3));
  const ph = await p.evaluate(() => {
    const r = e => { const b = e?.getBoundingClientRect(); return b ? [Math.round(b.top), Math.round(b.bottom)] : null; };
    const h1 = document.querySelector("main h1");
    const deleted = [...document.querySelectorAll("main a[href='/trades/deleted']")].find(a => a.getBoundingClientRect().width > 0);
    const rows = [...document.querySelectorAll("main ol > li")];
    const zone = [...document.querySelectorAll("main span")].find(s => s.innerText === "UTC−5" && s.getBoundingClientRect().width > 0);
    const info = [...document.querySelectorAll("main button")].find(b => /How trades are dated/.test(b.textContent) && b.getBoundingClientRect().width > 0);
    const summary = [...document.querySelectorAll("main span.md\\:hidden")].find(s => /^\d+ of \d+$/.test(s.innerText) && s.getBoundingClientRect().width > 0);
    const tabTop = document.querySelector(".mobile-tabbar")?.getBoundingClientRect().top ?? innerHeight;
    const fold = rows.filter(li => li.getBoundingClientRect().bottom <= tabTop).length;
    const first = rows[0]?.querySelector("a");
    return {
      h1: r(h1), deleted: r(deleted), deletedName: deleted?.innerText, zone: r(zone), info: r(info), summary: r(summary),
      heights: rows.slice(0, 8).map(li => Math.round(li.getBoundingClientRect().height)), fold,
      firstText: first?.innerText.split("\n"), firstA11y: first?.textContent,
      details: [...document.querySelectorAll("main [data-row-detail]")].map(e => getComputedStyle(e).position).slice(0, 3),
      density: document.querySelector("[data-density]")?.getAttribute("data-density"), sw: document.documentElement.scrollWidth,
    };
  });
  check("J4 Deleted trades in the title row", ph.deleted && Math.abs(ph.deleted[0] - ph.h1[0]) < 12, { h1: ph.h1, deleted: ph.deleted, name: ph.deletedName });
  check("J4 summary, UTC−5 and ⓘ on one line", ph.zone && ph.info && ph.summary && Math.abs(ph.zone[0] - ph.summary[0]) < 6 && Math.abs(ph.info[0] - ph.zone[0]) < 12, { zone: ph.zone, info: ph.info, summary: ph.summary });
  check("J3 Compact rows about 61 px", ph.heights.every(h => h >= 57 && h <= 66), ph.heights);
  check("J3 about 8 trades on screen 1", ph.fold >= 7, ph.fold);
  check("J3 tags and model hidden but in the accessible text", ph.details.every(v => v === "absolute") && ph.density === "compact", ph.details);
  check("phone no horizontal overflow", ph.sw === 393, ph.sw);
  await p.screenshot({ path: `${OUT}/phone.png` });

  // Detailed: no request, survives a reload with no flash.
  const requests = [];
  const listen = r => requests.push(`${r.method()} ${r.url()}`);
  p.on("request", listen);
  await p.click("label:has(input[name='journal-density'][value='detailed'])");
  await p.waitForTimeout(800);
  p.off("request", listen);
  const after = await p.evaluate(() => ({ density: document.querySelector("[data-density]")?.getAttribute("data-density"), heights: [...document.querySelectorAll("main ol > li")].slice(0, 4).map(li => Math.round(li.getBoundingClientRect().height)) }));
  check("J9 Detailed switches instantly with no request", after.density === "detailed" && requests.length === 0 && after.heights.some(h => h > 70), { after, requests });
  await p.screenshot({ path: `${OUT}/phone-detailed.png` });
  const cookie = (await ctx.cookies()).find(c => c.name === "tos_density");
  const html = await (await p.request.get("/journal")).text();
  check("J9 remembered per device: the server renders Detailed (no flash)", cookie?.value === "detailed" && html.includes('data-density="detailed"'), { cookie: cookie?.value });
  await p.click("label:has(input[name='journal-density'][value='compact'])"); await p.waitForTimeout(400);

  // A sparse filtered list: about 90 px per trade on the phone.
  await p.goto("/journal?state=reviewed"); await settle(p);
  const sparse = await perTrade(p);
  check("J5 one trade per day: about 90 px per trade on the phone", sparse.days > 0 && sparse.avg >= 82 && sparse.avg <= 96, sparse);
  await p.screenshot({ path: `${OUT}/phone-filtered.png` });

  // Deleted trades screen unchanged.
  await p.goto("/trades/deleted"); await settle(p);
  check("Deleted trades screen still opens", (await p.locator("main h1").innerText()).length > 0);
  await ctx.close();
}
console.log(`${pass}/${pass + fail} passed`);
await browser.close();
