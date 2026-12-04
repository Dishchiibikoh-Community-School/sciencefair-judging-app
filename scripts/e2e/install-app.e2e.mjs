// Browser E2E — "📲 Install app" on a school's landing page (2026-12-04).
//   • Chrome / Edge / Android / Chromebook: the button appears only when the browser offers to install
//     (beforeinstallprompt — faked here, headless browsers never fire it), shows the browser's own box
//     once, logs the answer (counts only) and hides; "appinstalled" shows "✓ Installed".
//   • iPhone / iPad (no such event): the button opens the Share → Add to Home Screen steps.
//   • Never inside the installed app, never on any other screen; never covers the logo on a phone.
//   • A school page points its manifest at /s/{slug}/manifest.webmanifest (index.html; vercel.json serves
//     it) and goes back to /manifest.webmanifest when that address is not a manifest (the dev server).
//   • An installed app opening "/" goes to the school this device opened last — once per launch, only
//     as the installed app, only for a valid slug, never with ?link parameters.
// Run: see scan.e2e.mjs header (dev server on :5199 with mock Supabase env).
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { freshStore, installMock } from "./mock.mjs";

const BASE = "http://localhost:5199";
let pass = 0; const failures = [];
const ok = (m) => { pass++; console.log("  ✓", m); };
const check = async (m, fn) => { try { await fn(); ok(m); } catch (e) { failures.push(m); console.log("  ✗", m, "\n     ", String(e.message).split("\n")[0]); } };
const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || "msedge", headless: true });
const errs = [];

const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const IPAD_DESKTOP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
// The manifest Vercel serves at /s/{slug}/manifest.webmanifest — the built file when there is one.
const DIST_MANIFEST = new URL("../../dist/manifest.webmanifest", import.meta.url);
const MANIFEST = existsSync(DIST_MANIFEST) ? readFileSync(DIST_MANIFEST, "utf8") : JSON.stringify({
  name: "Qritiko — Science Fair Judging", short_name: "Qritiko", start_url: "./", scope: "/", display: "standalone",
  icons: [{ src: "/icons/qritiko-192.png", sizes: "192x192", type: "image/png" }, { src: "/icons/qritiko-512.png", sizes: "512x512", type: "image/png" }],
});

const store = freshStore();

// opts: vp, ua, standalone (fake display-mode: standalone), touch (maxTouchPoints), init (extra init script)
async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.vp || { width: 820, height: 1180 }, ...(opts.ua ? { userAgent: opts.ua } : {}) });
  const page = await ctx.newPage();
  page.on("console", m => { if (m.type() === "error") errs.push(m.text()); });
  page.on("pageerror", e => errs.push("PAGEERROR " + e.message));
  await installMock(page, store, []);
  if (opts.standalone) await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q) => /display-mode:\s*standalone/.test(q)
      ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : real(q);
  });
  if (opts.touch) await page.addInitScript((n) => { Object.defineProperty(Navigator.prototype, "maxTouchPoints", { get: () => n }); }, opts.touch);
  if (opts.init) await page.addInitScript(opts.init);
  return { ctx, page };
}
// A fake beforeinstallprompt, as Chrome would fire it. window.__bip records what the app did with it.
async function offerInstall(page, outcome = "accepted") {
  await page.evaluate((outcome) => {
    window.__bip = { prompted: 0, defaultPrevented: false };
    const e = new Event("beforeinstallprompt", { cancelable: true });
    e.prompt = () => { window.__bip.prompted++; return Promise.resolve(); };
    e.userChoice = Promise.resolve({ outcome, platform: "web" });
    window.dispatchEvent(e);
    window.__bip.defaultPrevented = e.defaultPrevented;
  }, outcome);
}
const box = (loc) => loc.boundingBox();
const overlaps = (a, b) => !!a && !!b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const landing = async (page, path = "/s/test") => { await page.goto(BASE + path); await page.locator(".school-name").waitFor(); };

console.log("\n── Chrome / Edge: only when the browser offers to install");
{
  const { ctx, page } = await newPage();
  await landing(page);
  await check("no button while the browser has not offered to install", async () => {
    await page.waitForTimeout(300);
    assert.equal(await page.getByTestId("install-app").count(), 0);
  });
  await offerInstall(page);
  await check("the offer is taken over (the browser's own bar is suppressed) and the button appears", async () => {
    await page.getByTestId("install-app").waitFor({ timeout: 3000 });
    assert.equal(await page.evaluate(() => window.__bip.defaultPrevented), true);
    assert.match(await page.getByTestId("install-app").innerText(), /Install app/);
  });
  await check("it sits in the upper right and does not cover the logo or the school name", async () => {
    const b = await box(page.getByTestId("install-app"));
    const vw = page.viewportSize().width;
    assert.ok(b.y < 40, `top ${b.y}`); assert.ok(b.x + b.width > vw - 40, `right edge ${b.x + b.width} of ${vw}`);
    assert.ok(!overlaps(b, await box(page.locator(".school-banner > :first-child"))), "covers the logo");
    assert.ok(!overlaps(b, await box(page.locator(".school-name"))), "covers the school name");
  });
  await check("pressing it opens the browser's install box ONCE and logs the answer (no names)", async () => {
    await page.getByTestId("install-app").click();
    await page.waitForFunction(() => window.__bip.prompted === 1);
    const log = await (async () => { for (let i = 0; i < 30; i++) { const l = store.it_logs.find(x => x.event === "APP_INSTALL_PROMPT"); if (l) return l; await page.waitForTimeout(100); } return null; })();
    assert.ok(log, "no APP_INSTALL_PROMPT entry");
    assert.equal(log.payload.outcome, "accepted");
    assert.deepEqual(Object.keys(log.payload).filter(k => k !== "ctx"), ["outcome"]);
  });
  await check("a used offer cannot be shown again — the button goes away", async () => {
    await page.getByTestId("install-app").waitFor({ state: "detached", timeout: 3000 });
    assert.equal(await page.evaluate(() => window.__bip.prompted), 1);
  });
  await check("after install it says so", async () => {
    await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
    await page.getByTestId("install-done").waitFor({ timeout: 3000 });
    assert.match(await page.getByTestId("install-done").innerText(), /Installed/);
  });
  await ctx.close();
}
{
  const { ctx, page } = await newPage();
  await landing(page);
  await check("a dismissed box is logged as dismissed", async () => {
    store.it_logs = [];
    await offerInstall(page, "dismissed");
    await page.getByTestId("install-app").click();
    await page.waitForFunction(() => window.__bip.prompted === 1);
    for (let i = 0; i < 30 && !store.it_logs.some(x => x.event === "APP_INSTALL_PROMPT"); i++) await page.waitForTimeout(100);
    assert.equal(store.it_logs.find(x => x.event === "APP_INSTALL_PROMPT")?.payload?.outcome, "dismissed");
  });
  await ctx.close();
}
{
  const { ctx, page } = await newPage();
  await landing(page);
  await page.locator(".role-card").first().click();               // → judge sign-in
  await page.getByRole("heading", { name: "Judge Sign In" }).waitFor();
  await offerInstall(page);
  await check("never on another screen (the judge sign-in), even with an offer", async () => {
    await page.waitForTimeout(300);
    assert.equal(await page.getByTestId("install-app").count(), 0);
  });
  await check("an offer that arrived on another screen is still there back on the school page", async () => {
    await page.getByText("← Back").click();
    await page.getByTestId("install-app").waitFor({ timeout: 3000 });
  });
  await ctx.close();
}

console.log("\n── iPhone / iPad: the Add to Home Screen steps");
{
  const { ctx, page } = await newPage({ ua: IPHONE_UA, vp: { width: 390, height: 844 } });
  await landing(page);
  await check("iPhone: the button shows with no browser offer", async () => {
    await page.getByTestId("install-app").waitFor({ timeout: 3000 });
  });
  await check("it opens the steps: Share → Add to Home Screen → Add, naming this school", async () => {
    await page.getByTestId("install-app").click();
    const t = await page.getByTestId("install-help").innerText();
    assert.match(t, /Share/); assert.match(t, /Add to Home Screen/); assert.match(t, /Tap Add/i);
    assert.match(t, /Dishchii'bikoh Test/);
  });
  await check("it warns to install BEFORE signing in (the Home Screen app has its own sign-in)", async () => {
    const t = await page.getByTestId("install-help").innerText();
    assert.match(t, /before you sign in/i); assert.match(t, /keep using Safari/i);
  });
  await check("Got it closes the steps; tapping outside closes them too", async () => {
    await page.getByRole("button", { name: "Got it" }).click();
    assert.equal(await page.getByTestId("install-help").count(), 0);
    await page.getByTestId("install-app").click();
    await page.locator(".modal-overlay").click({ position: { x: 5, y: 5 } });
    assert.equal(await page.getByTestId("install-help").count(), 0);
  });
  await ctx.close();
}
await check("iPad (Safari asks for the desktop site: 'Macintosh' + a touch screen): the button shows", async () => {
  const { ctx, page } = await newPage({ ua: IPAD_DESKTOP_UA, touch: 5, vp: { width: 820, height: 1180 } });
  await landing(page);
  await page.getByTestId("install-app").waitFor({ timeout: 3000 });
  await ctx.close();
});
await check("a real Mac (no touch screen) gets no button", async () => {
  const { ctx, page } = await newPage({ ua: IPAD_DESKTOP_UA, vp: { width: 1280, height: 800 } });
  await landing(page);
  await page.waitForTimeout(300);
  assert.equal(await page.getByTestId("install-app").count(), 0);
  await ctx.close();
});
for (const vp of [{ width: 320, height: 640 }, { width: 375, height: 667 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
  await check(`phone ${vp.width}×${vp.height}: the button covers nothing and nothing overflows sideways`, async () => {
    const { ctx, page } = await newPage({ ua: IPHONE_UA, vp });
    await landing(page);
    const b = await box(page.getByTestId("install-app"));
    for (const sel of [".school-banner > :first-child", ".school-name", ".land-badge", ".land-h1"])
      assert.ok(!overlaps(b, await box(page.locator(sel))), `covers ${sel}`);
    assert.ok(b.x >= 0 && b.x + b.width <= vp.width, "off screen");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "horizontal overflow");
    await ctx.close();
  });
}

console.log("\n── Inside the installed app");
await check("no button when the page already runs as the installed app (iPhone, and with an offer)", async () => {
  const { ctx, page } = await newPage({ ua: IPHONE_UA, standalone: true, vp: { width: 390, height: 844 } });
  await landing(page);
  await offerInstall(page);
  await page.waitForTimeout(300);
  assert.equal(await page.getByTestId("install-app").count(), 0);
  await ctx.close();
});

console.log("\n── The school's own manifest");
const manifestHrefs = (page) => page.evaluate(() => [...document.querySelectorAll('link[rel="manifest"]')].map(l => l.getAttribute("href")));
await check("vite.config.js: start_url \"./\" and absolute icon paths (they must work from /s/{slug}/)", async () => {
  const cfg = readFileSync(new URL("../../vite.config.js", import.meta.url), "utf8");
  assert.match(cfg, /start_url: '\.\/'/);
  assert.equal((cfg.match(/src: '\/icons\/qritiko-[a-z0-9-]+\.png'/g) || []).length, 3);
  assert.doesNotMatch(cfg, /src: 'icons\//);
});
await check("vercel.json serves the manifest at /s/{slug}/manifest.webmanifest, BEFORE the app's catch-all", async () => {
  const v = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"));
  const i = v.rewrites.findIndex(r => r.source === "/s/:slug/manifest.webmanifest" && r.destination === "/manifest.webmanifest");
  assert.ok(i >= 0, "rule missing");
  assert.ok(i < v.rewrites.findIndex(r => r.source === "/s/:slug/(.*)"), "catch-all comes first");
  assert.ok(i < v.rewrites.findIndex(r => r.source === "/s/:slug"), "/s/:slug comes first");
});
if (existsSync(DIST_MANIFEST)) await check("the built manifest: start_url \"./\", scope \"/\", every icon absolute", async () => {
  const m = JSON.parse(MANIFEST);
  assert.equal(m.start_url, "./"); assert.equal(m.scope, "/");
  assert.ok(m.icons.length >= 2 && m.icons.every(i => i.src.startsWith("/icons/")));
});
await check("where the address is not a manifest (dev server) the school page goes back to the root manifest", async () => {
  const { ctx, page } = await newPage();
  await landing(page);
  await page.waitForFunction(() => [...document.querySelectorAll('link[rel="manifest"]')].every(l => l.getAttribute("href") === "/manifest.webmanifest"), null, { timeout: 5000 });
  await ctx.close();
});
await check("…and on a 404 too", async () => {
  const { ctx, page } = await newPage();
  await page.route("**/s/test/manifest.webmanifest", r => r.fulfill({ status: 404, body: "nope" }));
  await landing(page);
  await page.waitForFunction(() => [...document.querySelectorAll('link[rel="manifest"]')].every(l => l.getAttribute("href") === "/manifest.webmanifest"), null, { timeout: 5000 });
  await ctx.close();
});
await check("where it IS the manifest (as on Vercel) the school page keeps its own — Edge reads it, start_url = this school", async () => {
  const { ctx, page } = await newPage();
  let served = 0;
  await page.route("**/s/test/manifest.webmanifest", r => { served++; return r.fulfill({ status: 200, contentType: "application/manifest+json", body: MANIFEST }); });
  await landing(page);
  await page.waitForTimeout(800);
  assert.ok(served >= 1, "never fetched");
  assert.deepEqual([...new Set(await manifestHrefs(page))], ["/s/test/manifest.webmanifest"]);
  const cdp = await ctx.newCDPSession(page);
  const am = await cdp.send("Page.getAppManifest");
  assert.equal(am.url, `${BASE}/s/test/manifest.webmanifest`);
  assert.deepEqual(am.errors.filter(e => e.critical), [], JSON.stringify(am.errors));
  // start_url "./" resolved against the manifest's address → the school's page.
  assert.equal(new URL(JSON.parse(am.data).start_url, am.url).href, `${BASE}/s/test/`);
  for (const ic of JSON.parse(am.data).icons) {
    const r = await page.request.get(new URL(ic.src, am.url).href);
    assert.equal(r.status(), 200, ic.src); assert.match(r.headers()["content-type"] || "", /image\/png/, ic.src);
  }
  await ctx.close();
});
await check("the homepage keeps the root manifest", async () => {
  const { ctx, page } = await newPage();
  await page.goto(BASE + "/");
  await page.waitForTimeout(500);
  assert.deepEqual([...new Set(await manifestHrefs(page))], ["/manifest.webmanifest"]);
  await ctx.close();
});
await check("the installed app opened at /s/test/ (the manifest's start_url, trailing slash) shows the school", async () => {
  const { ctx, page } = await newPage({ standalone: true });
  await page.goto(BASE + "/s/test/");
  await page.locator(".school-name").waitFor();
  assert.match(await page.locator(".school-name").innerText(), /Dishchii'bikoh Test/);
  await ctx.close();
});

console.log("\n── Opening the installed app at \"/\"");
await check("visiting a school remembers it on this device (slug only)", async () => {
  const { ctx, page } = await newPage();
  await landing(page);
  assert.equal(await page.evaluate(() => localStorage.getItem("sf_last_school_slug")), "test");
  await ctx.close();
});
await check("installed app at \"/\" → the school this device opened last", async () => {
  const { ctx, page } = await newPage({ standalone: true, init: () => { if (!sessionStorage.getItem("__seeded")) { localStorage.setItem("sf_last_school_slug", "test"); sessionStorage.setItem("__seeded", "1"); } } });
  await page.goto(BASE + "/");
  await page.locator(".school-name").waitFor();
  assert.equal(new URL(page.url()).pathname, "/s/test");
  await check("…only once per launch: going Home again in the same launch stays on the homepage", async () => {
    await page.goto(BASE + "/");
    await page.waitForTimeout(800);
    assert.equal(new URL(page.url()).pathname, "/");
    assert.equal(await page.locator(".school-name").count(), 0);
  });
  await ctx.close();
});
for (const [label, opts, path] of [
  ["a browser tab (not the installed app) at \"/\" stays on the homepage", { standalone: false, slug: "test" }, "/"],
  ["a stored value that is not a valid school address is ignored", { standalone: true, slug: "../evil" }, "/"],
  ["an upper-case stored value is ignored (slugs are lower case)", { standalone: true, slug: "Test" }, "/"],
  ["a link with ?token= is never redirected", { standalone: true, slug: "test" }, "/?token=abc"],
]) {
  await check(label, async () => {
    const { ctx, page } = await newPage({ standalone: opts.standalone, init: `localStorage.setItem("sf_last_school_slug", ${JSON.stringify(opts.slug)});` });
    await page.goto(BASE + path);
    await page.waitForTimeout(1000);
    const u = new URL(page.url());
    assert.equal(u.pathname + u.search, path);
    await ctx.close();
  });
}
await check("a school that no longer exists is forgotten (the app stops opening it)", async () => {
  const { ctx, page } = await newPage({ init: () => { if (!sessionStorage.getItem("__seeded")) { localStorage.setItem("sf_last_school_slug", "gone-school"); sessionStorage.setItem("__seeded", "1"); } } });
  await page.goto(BASE + "/s/gone-school");
  await page.getByText("School Not Found").waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("sf_last_school_slug")), null);
  await ctx.close();
});
await check("a school that cannot be REACHED (offline) is not forgotten", async () => {
  const { ctx, page } = await newPage({ init: () => { if (!sessionStorage.getItem("__seeded")) { localStorage.setItem("sf_last_school_slug", "test"); sessionStorage.setItem("__seeded", "1"); } } });
  store.failReads = ["schools"];
  await page.goto(BASE + "/s/test");
  await page.waitForTimeout(1500);
  store.failReads = [];
  assert.equal(await page.evaluate(() => localStorage.getItem("sf_last_school_slug")), "test");
  await ctx.close();
});

const real = errs.filter(e => !/WebSocket|realtime|ERR_NAME_NOT_RESOLVED|Failed to load resource|mock\.supabase\.co|Failed to fetch/i.test(e));
await check("no React/JS errors in the console", async () => assert.deepEqual(real, []));
if (real.length) console.log(real.slice(0, 8).join("\n"));
await browser.close();
console.log(`\n${pass} passed, ${failures.length} failed${failures.length ? ":\n - " + failures.join("\n - ") : ""}`);
process.exit(failures.length ? 1 : 0);
