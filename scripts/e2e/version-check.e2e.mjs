// Browser E2E — "Is this app up to date?" on a school's landing page (2026-12-09).
//   • /version.json names the newest build (vite.config.js writes it at build time; the dev server answers
//     the same address). The landing page compares it with the build it runs (__APP_BUILD__).
//   • Up to date → a quiet green line with the version. Older → an amber box with both versions and
//     "⟳ Update now", which restarts the page; still old after that → "close the app completely".
//   • No answer (offline, an error, not JSON) → "could not check" + Check again — never a false "newer".
//   • Checked once per page load; only on the landing page (never on judge / admin screens); below the
//     Judge / Admin cards (never pushes them down); no sideways scrolling on a phone.
// Run: see scan.e2e.mjs header (dev server on :5199 with mock Supabase env).
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { freshStore, installMock } from "./mock.mjs";

const BASE = "http://localhost:5199";
let pass = 0; const failures = [];
const ok = (m) => { pass++; console.log("  ✓", m); };
const check = async (m, fn) => { try { await fn(); ok(m); } catch (e) { failures.push(m); console.log("  ✗", m, "\n     ", String(e.message).split("\n")[0]); } };
const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || "msedge", headless: true });
const errs = [];
const store = freshStore();

async function newPage(vp = { width: 820, height: 1180 }) {
  const ctx = await browser.newContext({ viewport: vp });
  const page = await ctx.newPage();
  page.on("console", m => { if (m.type() === "error") errs.push(m.text()); });
  page.on("pageerror", e => errs.push("PAGEERROR " + e.message));
  await installMock(page, store, []);
  const versionReqs = [];
  page.on("request", r => { if (new URL(r.url()).pathname === "/version.json") versionReqs.push(r); });
  return { ctx, page, versionReqs };
}
const landing = async (page, path = "/s/test") => { await page.goto(BASE + path); await page.locator(".school-name").waitFor(); };
const line = (page) => page.getByTestId("app-version");
const statusIs = async (page, s) => page.locator(`[data-testid="app-version"][data-status="${s}"]`).waitFor({ timeout: 5000 });
const outdatedRoute = (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ build: "zzzzzzz·2099-01-01 00:00Z" }) });

// The build this dev server runs — what the page itself says it is.
let ownBuild = "";

console.log("\n── Up to date");
{
  const { ctx, page, versionReqs } = await newPage();
  await landing(page);
  await check("the landing page says the app is up to date, with its version", async () => {
    await statusIs(page, "current");
    const t = await line(page).innerText();
    assert.match(t, /✓ App up to date · version /);
    ownBuild = (await line(page).locator("code").innerText()).trim();
    assert.ok(ownBuild.length > 5, "a version is shown");
    const served = await page.evaluate(() => fetch("/version.json", { cache: "no-store" }).then(r => r.json()));
    assert.equal(ownBuild, served.build, "the version shown is the one the server names");
  });
  await check("it asks the network every time (no-store + a fresh address), and GET only", async () => {
    assert.ok(versionReqs.length >= 1);
    const r = versionReqs[0];
    assert.equal(r.method(), "GET");
    assert.match(r.url(), /\/version\.json\?t=\d+$/);
  });
  await check("no Update button when up to date", async () => {
    assert.equal(await page.getByTestId("update-now").count(), 0);
  });
  await check("it sits BELOW the Judge / Admin cards and does not overlap them", async () => {
    const cards = await page.locator(".role-grid").boundingBox();
    const v = await line(page).boundingBox();
    assert.ok(v.y >= cards.y + cards.height, `version line top ${v.y} is below the cards' bottom ${cards.y + cards.height}`);
  });
  await check("checked ONCE per page load — going to the judge sign-in and back does not ask again", async () => {
    const before = versionReqs.length;
    await page.locator(".role-card").first().click();
    await page.getByRole("heading", { name: /Judge Sign In/i }).waitFor();
    await check2(page);
    await page.locator("button.back", { hasText: "Back" }).first().click();   // the app's own ← Back
    await page.locator(".school-name").waitFor();
    await page.waitForTimeout(400);
    assert.equal(versionReqs.length, before, "no second request");
    assert.equal(await line(page).getAttribute("data-status"), "current");
  });
  await ctx.close();
}
// Only on the landing page: the judge sign-in screen has no version line.
async function check2(page) {
  await check("never on the judge sign-in screen", async () => {
    assert.equal(await page.getByTestId("app-version").count(), 0);
  });
}

console.log("\n── An older copy (a tablet that has not updated yet)");
{
  const { ctx, page } = await newPage();
  await page.route("**/version.json*", outdatedRoute);
  await landing(page);
  await check("an amber box says a newer version is available, with both versions", async () => {
    await statusIs(page, "outdated");
    const t = await line(page).innerText();
    assert.match(t, /A newer version of the app is available/);
    assert.match(t, /This device: /);
    assert.ok(t.includes(ownBuild), "this device's version is shown");
    assert.ok(t.includes("zzzzzzz·2099-01-01 00:00Z"), "the newest version is shown");
  });
  await check("it offers ⟳ Update now, and no 'still old' advice yet", async () => {
    assert.match(await page.getByTestId("update-now").innerText(), /Update now/);
    assert.equal(await page.getByTestId("update-hint").count(), 0);
  });
  await check("Update now restarts the page (no service worker here → straight away)", async () => {
    await page.evaluate(() => { window.__beforeUpdate = 1; });
    await Promise.all([page.waitForEvent("load"), page.getByTestId("update-now").click()]);
    await page.locator(".school-name").waitFor();
    assert.equal(await page.evaluate(() => window.__beforeUpdate), undefined, "the page was reloaded");
  });
  await check("still old after the restart → 'close the app completely' advice", async () => {
    await statusIs(page, "outdated");
    assert.match(await page.getByTestId("update-hint").innerText(), /Close the app completely/);
  });
  // Unsent scores, drafts and the sign-in live in localStorage; the restart must keep it. (A neutral key:
  // a fake entry in sf_offline_queue would be sent by the app and is not what this checks.)
  await check("the device's saved data is untouched by the restart (localStorage kept)", async () => {
    await page.evaluate(() => localStorage.setItem("e2e_marker", "kept"));
    await Promise.all([page.waitForEvent("load"), page.getByTestId("update-now").click()]);
    await page.locator(".school-name").waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem("e2e_marker")), "kept");
    await page.evaluate(() => localStorage.removeItem("e2e_marker"));
  });
  await ctx.close();
}

console.log("\n── No answer: never a false 'newer version'");
{
  const { ctx, page } = await newPage();
  await page.route("**/version.json*", (route) => route.abort("internetdisconnected"));
  await landing(page);
  await check("offline → 'could not check for updates' with this device's version and Check again", async () => {
    await statusIs(page, "unknown");
    const t = await line(page).innerText();
    assert.match(t, /could not check for updates/);
    assert.ok(t.includes(ownBuild));
    assert.equal(await page.getByTestId("update-now").count(), 0);
  });
  await check("Check again asks again — and says up to date once it gets an answer", async () => {
    await page.unroute("**/version.json*");
    await page.getByTestId("version-recheck").click();
    await statusIs(page, "current");
  });
  await ctx.close();
}
for (const [label, handler] of [
  ["a server error", (route) => route.fulfill({ status: 500, body: "oops" })],
  ["an HTML page instead of the file", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>x</title>" })],
  ["JSON without a version", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{}" })],
]) {
  const { ctx, page } = await newPage();
  await page.route("**/version.json*", handler);
  await landing(page);
  await check(`${label} → 'could not check', not 'newer version'`, async () => {
    await statusIs(page, "unknown");
    assert.equal(await page.getByTestId("update-now").count(), 0);
  });
  await ctx.close();
}

console.log("\n── Phones and other screens");
for (const vp of [{ width: 320, height: 640 }, { width: 390, height: 844 }]) {
  const { ctx, page } = await newPage(vp);
  await page.route("**/version.json*", outdatedRoute);   // the bigger (amber) box
  await landing(page);
  await check(`${vp.width} px: no sideways scrolling, Update now fully on screen`, async () => {
    await statusIs(page, "outdated");
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= vp.width, `page is ${sw}px wide on a ${vp.width}px screen`);
    const b = await page.getByTestId("update-now").boundingBox();
    assert.ok(b.x >= 0 && b.x + b.width <= vp.width, "button inside the screen");
  });
  await ctx.close();
}
{
  const { ctx, page } = await newPage();
  await page.goto(BASE + "/s/test");
  await page.locator(".school-name").waitFor();
  await page.locator(".role-card.adm").click();
  await page.waitForTimeout(500);
  await check("never on the admin sign-in screen", async () => {
    assert.equal(await page.getByTestId("app-version").count(), 0);
  });
  await ctx.close();
}

const real = errs.filter(e => !/WebSocket|realtime|ERR_NAME_NOT_RESOLVED|Failed to load resource|mock\.supabase\.co|Failed to fetch|ERR_INTERNET_DISCONNECTED/i.test(e));
await check("no React/JS errors in the console", async () => assert.deepEqual(real, []));
if (real.length) console.log(real.slice(0, 8).join("\n"));
await browser.close();
console.log(`\n${pass} passed, ${failures.length} failed${failures.length ? ":\n - " + failures.join("\n - ") : ""}`);
process.exit(failures.length ? 1 : 0);
