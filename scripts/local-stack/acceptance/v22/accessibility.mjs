import fs from "node:fs";
import { launchBrowser, signIn } from "../harness.mjs";
import { REPO } from "../../lib.mjs";

// V2.2 automated accessibility audit (Epic 9 story 2, the automated part of R5 / G5), light and dark, desktop and phone.
// No dependency beyond playwright-core: WCAG 2.2 AA checks computed in the page.
//   contrast   1.4.3 text 4.5:1 (3:1 large), on solid backgrounds; disabled controls are exempt
//   names      4.1.2 every visible button, link, form control and named-role element has an accessible name
//   ids        4.1.1-style duplicate ids (they break aria-labelledby / aria-controls references)
//   refs       aria-labelledby / aria-describedby / aria-controls point at existing ids
//   hidden     no focusable element inside aria-hidden="true"
//   images     every <img> has alt
//   focus      2.4.11 a Tab stop is never entirely hidden under a sticky or fixed layer (first 60 stops)
//   motion     2.3.3 / reduced motion: no infinite animation keeps running under prefers-reduced-motion: reduce
//   reflow     1.4.10 no page-level horizontal scrolling at 320 CSS px
const dir = process.argv[2] ?? `${REPO}/.local/acceptance/v22/accessibility`;
fs.mkdirSync(dir, { recursive: true });
const users = JSON.parse(fs.readFileSync(`${REPO}/.local/seed-v2-users.json`, "utf8")).users;
const user = [...users].reverse().find(u => !u.scenario && u.showcase?.trades && u.seededAt);
const { instance: browser } = await launchBrowser({});

const findings = [];
const summary = [];

async function routesFor(page) {
  await page.goto("/journal");
  await page.waitForLoadState("networkidle").catch(() => {});
  const live = await page.locator("a[href^='/trades/']").evaluateAll(links => links.map(link => link.getAttribute("href")));
  await page.goto("/accounts");
  await page.waitForLoadState("networkidle").catch(() => {});
  const accountHref = (await page.locator("table a.ui-table-link").first().getAttribute("href")) ?? "";
  const trade = [...new Set(live.map(href => href?.match(/^\/trades\/[0-9a-f-]{36}/)?.[0]).filter(Boolean))];
  const id = accountHref.match(/accounts\/([^/?#]+)/)?.[1];
  const account = id ? `/accounts/${id}` : null;
  return [
    "/today", "/journal", "/edge", "/accounts", account, account && `${account}/manage`, "/review", "/review/weekly", "/review/monthly",
    "/trades/new", "/trades/live/new", "/settings", ...trade.slice(0, 2),
  ].filter(Boolean);
}

function audit() {
  const out = [];
  const visible = el => {
    if (!(el instanceof Element)) return false;
    const rects = el.getClientRects();
    if (rects.length === 0) return false;
    const style = getComputedStyle(el);
    return style.visibility !== "hidden" && style.display !== "none";
  };
  const srOnly = el => {
    for (let node = el; node && node !== document.body; node = node.parentElement) {
      const s = getComputedStyle(node);
      if ((s.position === "absolute" && (s.clipPath === "inset(50%)" || s.clip === "rect(0px, 0px, 0px, 0px)")) || (node.offsetWidth <= 1 && node.offsetHeight <= 1)) return true;
    }
    return false;
  };
  const parse = color => {
    const m = color.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const blend = (top, bottom) => ({ r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1 });
  const lum = c => {
    const f = v => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const ratio = (a, b) => {
    const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (l1 + 0.05) / (l2 + 0.05);
  };
  // The background behind an element: stacked translucent layers down to the first opaque one. Unknown over images or gradients.
  const background = el => {
    const layers = [];
    for (let node = el; node; node = node.parentElement) {
      const s = getComputedStyle(node);
      if (s.backgroundImage && s.backgroundImage !== "none") return null;
      const c = parse(s.backgroundColor);
      if (c && c.a > 0) {
        layers.push(c);
        if (c.a >= 1) break;
      }
    }
    let base = { r: 255, g: 255, b: 255, a: 1 };
    const root = parse(getComputedStyle(document.documentElement).backgroundColor);
    if (root && root.a >= 1) base = root;
    for (let i = layers.length - 1; i >= 0; i--) base = blend(layers[i], base);
    return base;
  };
  const describe = el => {
    const text = (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60);
    const cls = typeof el.className === "string" ? el.className.split(" ").slice(0, 3).join(".") : "";
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${cls ? `.${cls}` : ""} "${text}"`;
  };

  // contrast
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent.trim()) continue;
    const el = node.parentElement;
    if (!el || !visible(el) || srOnly(el) || el.closest("svg, [aria-hidden='true'] canvas")) continue;
    if (el.closest(":disabled, [aria-disabled='true'], [data-disabled]")) continue;
    const s = getComputedStyle(el);
    let opacity = 1;
    for (let n = el; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
    if (opacity < 0.99) continue;
    const fg = parse(s.color);
    const bg = background(el);
    if (!fg || !bg) continue;
    const color = blend(fg, bg);
    const size = parseFloat(s.fontSize);
    const bold = Number(s.fontWeight) >= 700;
    const large = size >= 24 || (bold && size >= 18.66);
    const r = ratio(color, bg);
    const need = large ? 3 : 4.5;
    if (r + 0.005 < need) {
      const key = `${s.color}|${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)}|${el.tagName}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ rule: "contrast", detail: `${r.toFixed(2)}:1 < ${need}:1 ${s.color} on rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)}) · ${describe(el)}` });
    }
  }

  // names
  const nameOf = el => {
    const labelled = el.getAttribute("aria-labelledby");
    if (labelled) {
      const text = labelled.split(/\s+/).map(id => document.getElementById(id)?.textContent ?? "").join(" ").trim();
      if (text) return text;
    }
    if (el.getAttribute("aria-label")?.trim()) return el.getAttribute("aria-label");
    if (["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName)) {
      if (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent?.trim()) return "label";
      if (el.closest("label")?.textContent?.trim()) return "label";
      if (el.type === "submit" || el.type === "button") return el.value;
      if (el.getAttribute("title")) return el.getAttribute("title");
      return "";
    }
    const text = (el.textContent ?? "").trim();
    if (text) return text;
    if (el.querySelector("img[alt]:not([alt=''])")) return "img";
    return el.getAttribute("title") ?? "";
  };
  const controls = document.querySelectorAll("button, a[href], input:not([type='hidden']), select, textarea, [role='button'], [role='link'], [role='checkbox'], [role='radio'], [role='switch'], [role='tab'], [role='combobox'], [role='slider'], [role='region'], [role='dialog']");
  for (const el of controls) {
    if (!visible(el) && !(el.tagName === "INPUT" && el.closest("label") && visible(el.closest("label")))) continue;
    if (el.closest("[aria-hidden='true']")) continue;
    if (!nameOf(el)) out.push({ rule: "names", detail: describe(el) });
  }

  // ids and references
  const ids = new Map();
  for (const el of document.querySelectorAll("[id]")) ids.set(el.id, (ids.get(el.id) ?? 0) + 1);
  for (const [id, count] of ids) if (count > 1 && id) out.push({ rule: "ids", detail: `#${id} ×${count}` });
  for (const attr of ["aria-labelledby", "aria-describedby", "aria-controls"]) {
    for (const el of document.querySelectorAll(`[${attr}]`)) {
      for (const id of el.getAttribute(attr).split(/\s+/).filter(Boolean)) {
        // Radix sets aria-controls to content that mounts only while open: not a defect.
        if (attr === "aria-controls" && el.getAttribute("aria-expanded") === "false") continue;
        if (!document.getElementById(id)) out.push({ rule: "refs", detail: `${attr}="${id}" missing · ${describe(el)}` });
      }
    }
  }

  // focusable in aria-hidden
  for (const el of document.querySelectorAll("[aria-hidden='true'] :is(a[href], button, input, select, textarea, [tabindex]:not([tabindex='-1']))")) {
    if (visible(el) && !el.disabled && el.tabIndex >= 0) out.push({ rule: "hidden", detail: describe(el) });
  }

  // images
  for (const img of document.querySelectorAll("img")) if (!img.hasAttribute("alt")) out.push({ rule: "images", detail: img.src.slice(0, 80) });
  return out;
}

// A Tab stop is "entirely hidden" when every sampled point of it is covered by an element inside a fixed or sticky layer
// that doesn't contain it.
function obscured() {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  const layered = node => {
    for (let n = node; n && n !== document.body; n = n.parentElement) {
      const p = getComputedStyle(n).position;
      if (p === "fixed" || p === "sticky") return n;
    }
    return null;
  };
  const points = [
    [rect.left + rect.width / 2, rect.top + rect.height / 2],
    [rect.left + 2, rect.top + 2],
    [rect.right - 2, rect.top + 2],
    [rect.left + 2, rect.bottom - 2],
    [rect.right - 2, rect.bottom - 2],
  ];
  let covered = 0;
  for (const [x, y] of points) {
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) {
      covered++;
      continue;
    }
    const top = document.elementFromPoint(x, y);
    if (!top || el.contains(top) || top.contains(el)) continue;
    const layer = layered(top);
    if (layer && !layer.contains(el)) covered++;
  }
  if (covered < points.length) return null;
  const text = (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 50);
  return `${el.tagName.toLowerCase()} "${text}" at y=${Math.round(rect.top)}`;
}

for (const scheme of ["light", "dark"]) {
  for (const [label, viewport, mobile] of [["desktop", { width: 1440, height: 1000 }, false], ["phone", { width: 393, height: 852 }, true]]) {
    const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:3000", viewport, colorScheme: scheme, ...(mobile ? { isMobile: true, hasTouch: true } : {}) });
    ctx.setDefaultTimeout(120000);
    ctx.setDefaultNavigationTimeout(180000);
    const page = await ctx.newPage();
    await signIn(page, user);
    const routes = await routesFor(page);
    for (const route of routes) {
      await page.goto(route);
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.waitForTimeout(700);
      const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? document.documentElement.className);
      const issues = await page.evaluate(audit);
      // Tab through the first 60 stops (desktop keyboard path).
      if (!mobile) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.locator("body").click({ position: { x: 1, y: 1 } }).catch(() => {});
        for (let i = 0; i < 60; i++) {
          await page.keyboard.press("Tab");
          const hidden = await page.evaluate(obscured);
          if (hidden) issues.push({ rule: "focus", detail: hidden });
        }
      }
      for (const issue of issues) findings.push({ scheme, viewport: label, route, ...issue });
      summary.push({ scheme, viewport: label, route, theme, issues: issues.length });
      console.log(`${scheme} ${label} ${route}: ${issues.length} finding(s)`);
    }
    await ctx.close();
  }
}

// Reduced motion and reflow, once per route set (light).
{
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:3000", viewport: { width: 320, height: 640 }, reducedMotion: "reduce", isMobile: true, hasTouch: true });
  ctx.setDefaultTimeout(120000);
  ctx.setDefaultNavigationTimeout(180000);
  const page = await ctx.newPage();
  await signIn(page, user);
  const routes = await routesFor(page);
  for (const route of routes) {
    await page.goto(route);
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForTimeout(700);
    const result = await page.evaluate(() => {
      const running = document.getAnimations().filter(animation => {
        const timing = animation.effect?.getComputedTiming?.();
        return animation.playState === "running" && timing && timing.iterations === Number.POSITIVE_INFINITY && Number(timing.duration) > 10;
      });
      const scroller = document.scrollingElement;
      return {
        motion: running.map(animation => animation.animationName ?? animation.id ?? "animation"),
        overflow: scroller.scrollWidth - scroller.clientWidth,
      };
    });
    if (result.motion.length) findings.push({ scheme: "light", viewport: "320 reduced-motion", route, rule: "motion", detail: result.motion.join(", ") });
    if (result.overflow > 1) findings.push({ scheme: "light", viewport: "320 reduced-motion", route, rule: "reflow", detail: `page scrolls ${result.overflow}px sideways at 320px` });
    console.log(`320 reduced ${route}: motion ${result.motion.length}, overflow ${result.overflow}`);
  }
  await ctx.close();
}

await browser.close();
fs.writeFileSync(`${dir}/a11y-findings.json`, JSON.stringify({ summary, findings }, null, 2));
const byRule = {};
for (const finding of findings) byRule[finding.rule] = (byRule[finding.rule] ?? 0) + 1;
console.log(`findings by rule: ${JSON.stringify(byRule)}`);
