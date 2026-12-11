// Browser E2E — "Forgot your password?" and "Forgot your PIN?" (2026-12-11): a school's admin gets
// back in WITHOUT the platform owner. Supabase Auth is faked by mock.mjs: /recover (the reset email),
// PUT /user (the new password), /token (sign-in, and the PIN's password check), /logout.
// Run: see scan.e2e.mjs header (dev server on :5199 with mock Supabase env).
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { freshStore, installMock, ADMIN_TOKEN } from "./mock.mjs";

const BASE = "http://localhost:5199";
let pass = 0; const failures = [];
const ok = (m) => { pass++; console.log("  ✓", m); };
const check = async (m, fn) => { try { await fn(); ok(m); } catch (e) { failures.push(m); console.log("  ✗", m, "\n     ", String(e.message).split("\n")[0]); } };
const until = async (fn, ms = 5000) => {
  const t0 = Date.now();
  while (!fn()) { if (Date.now() - t0 > ms) throw new Error("timed out waiting"); await new Promise(r => setTimeout(r, 50)); }
};
const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || "msedge", headless: true });
const open = async (store) => {
  const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 } });
  const page = await ctx.newPage();
  await installMock(page, store, []);
  return { ctx, page };
};
const itEvents = (store, ev) => store.it_logs.filter(r => r.event === ev);
const signIn = async (page, password = "correct-horse") => {
  await page.goto(`${BASE}/s/test`);
  await page.locator(".role-card.adm").click();
  await page.locator("input[type=email]").fill("admin@test.edu");
  await page.locator("input[type=password]").fill(password);
  await page.getByRole("button", { name: /Access Dashboard/ }).click();
};

// ── 1. Asking for the reset email ─────────────────────────────────────────────
console.log("Forgot your password? — the email");
let store = freshStore();
let { ctx, page } = await open(store);
await page.goto(`${BASE}/s/test`);
await page.locator(".role-card.adm").click();
await page.locator("input[type=email]").fill("admin@test.edu");
await page.getByRole("button", { name: "Forgot your password?" }).click();
const panel = page.getByTestId("pw-reset");
const send = panel.getByRole("button", { name: /Send reset link|Sending/ });
await check("Forgot your password? opens the reset box with the email already typed", async () => {
  await panel.waitFor({ timeout: 4000 });
  assert.equal(await panel.locator("input[type=email]").inputValue(), "admin@test.edu");
});
await panel.locator("input[type=email]").fill("not-an-email");
await send.click();
await check("a mistyped address is caught on the device — nothing is sent", async () => {
  await panel.getByText("Type the email address you sign in with.").waitFor({ timeout: 3000 });
  assert.equal((store.recoverCalls || []).length, 0);
});
store.recoverDelayMs = 900;
await panel.locator("input[type=email]").fill(" admin@test.edu ");
await send.dblclick();
// Enter in the email box is not stopped by the button being disabled — only the in-flight guard
// stops it (a double-click alone does not prove the guard: the disabled button swallows the 2nd click).
await panel.locator("input[type=email]").press("Enter");
await check("a double tap / Enter on Send reset link asks Supabase ONCE (the 2nd would be refused as 'too many')", async () => {
  await panel.getByText(/an email with a reset link is on its way/).waitFor({ timeout: 6000 });
  assert.equal(store.recoverCalls.length, 1);
  assert.equal(store.recoverCalls[0].email, "admin@test.edu");
});
await check("the link in the email points back to THIS school's page", async () =>
  assert.equal(store.recoverCalls[0].redirectTo, `${BASE}/s/test`));
await check("the answer does not say whether the address has an account; the IT log never holds the address", async () => {
  assert.ok(await panel.getByText(/If admin@test\.edu belongs to an admin account/).isVisible());
  await until(() => itEvents(store, "ADMIN_PASSWORD_RESET_REQUESTED").length === 1);
  assert.ok(!JSON.stringify(store.it_logs).includes("admin@test.edu"));
});
store.recoverDelayMs = 0; store.recoverStatus = 429;
await send.click();
await check("Supabase's email limit is explained — never shown as sent", async () => {
  await panel.getByText(/Too many reset emails were asked for/).waitFor({ timeout: 4000 });
  assert.equal(await panel.getByText(/is on its way/).count(), 0);
  await until(() => itEvents(store, "ADMIN_PASSWORD_RESET_FAILED").length === 1);
});
await ctx.close();

// ── 2. The link in the email ──────────────────────────────────────────────────
console.log("Forgot your password? — the link");
store = freshStore();
({ ctx, page } = await open(store));
const exp = Math.floor(Date.now() / 1000) + 3600;
await page.goto(`${BASE}/s/test#access_token=${ADMIN_TOKEN}&refresh_token=r1&expires_in=3600&expires_at=${exp}&token_type=bearer&type=recovery`);
const card = page.getByTestId("pw-new");
const pw1 = card.locator("input[type=password]").nth(0), pw2 = card.locator("input[type=password]").nth(1);
const save = card.getByRole("button", { name: /Save new password|Saving/ });
await check("the link opens 'Choose a new password' — not the dashboard, not the school's landing page", async () => {
  await pw1.waitFor({ timeout: 10000 });
  assert.ok(await card.getByText("Choose a new password").isVisible());
  assert.equal(await page.locator(".adm-side").count(), 0);
});
await check("the sign-in tokens are gone from the address bar", async () => {
  await until(() => !page.url().includes("access_token"));
});
await pw1.fill("short"); await pw2.fill("short");
await save.click();
await check("a password under 8 characters is refused on the device (sign-up's rule)", async () => {
  await card.getByText("Password must be at least 8 characters.").waitFor({ timeout: 3000 });
  assert.equal((store.passwordUpdates || []).length, 0);
});
await pw1.fill("new-strong-pass"); await pw2.fill("new-strong-typo");
await save.click();
await check("two different passwords are refused", async () => {
  await card.getByText("Passwords do not match.").waitFor({ timeout: 3000 });
  assert.equal((store.passwordUpdates || []).length, 0);
});
store.updateUserError = true;
await pw2.fill("new-strong-pass");
await save.click();
await check("a password Supabase refuses says NOT saved, and the form stays open", async () => {
  await card.getByText(/NOT saved: New password should be different/).waitFor({ timeout: 4000 });
  assert.equal(await page.locator(".adm-side").count(), 0);
});
store.updateUserError = false;
await save.click();
await check("Save new password stores it and opens the dashboard", async () => {
  await page.locator(".adm-side").waitFor({ timeout: 8000 });
  assert.deepEqual(store.passwordUpdates, ["new-strong-pass"]);
});
await check("the change is in the activity log and the IT log — never the password", async () => {
  await until(() => itEvents(store, "ADMIN_PASSWORD_CHANGED").length === 1
    && store.activity_log.some(a => /new account password/.test(a.message || "")));
  assert.ok(!JSON.stringify(store.it_logs).includes("new-strong-pass"));
  assert.ok(!JSON.stringify(store.activity_log).includes("new-strong-pass"));
});
await ctx.close();
({ ctx, page } = await open(store));
await signIn(page, "correct-horse");
await check("the old password no longer signs in", async () =>
  page.getByText(/Login failed/).waitFor({ timeout: 5000 }));
await page.locator("input[type=password]").fill("new-strong-pass");
await page.getByRole("button", { name: /Access Dashboard/ }).click();
await check("the new password does", async () => page.locator(".adm-side").waitFor({ timeout: 8000 }));
await ctx.close();

// ── 3. An expired or used link ────────────────────────────────────────────────
store = freshStore();
({ ctx, page } = await open(store));
await page.goto(`${BASE}/s/test#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`);
await check("an expired link says so and opens the box to ask for a new one (it was silently ignored)", async () => {
  await page.getByText(/That email link has expired or was already used/).waitFor({ timeout: 8000 });
  assert.ok(await page.getByTestId("pw-reset").isVisible());
});
await check("…and the error is removed from the address (a refresh does not repeat it)", async () =>
  assert.ok(!page.url().includes("error"), page.url()));
await ctx.close();

// ── 4. Forgot your PIN? ───────────────────────────────────────────────────────
console.log("Forgot your PIN?");
store = freshStore();
({ ctx, page } = await open(store));
await signIn(page);
await page.locator(".adm-side").waitFor({ timeout: 10000 });
const pinCard = page.locator(".card", { hasText: "🔐 Admin PIN" });
const pinInputs = pinCard.locator("input[type=password]");
// The ordinary Change PIN (its rules moved into pinRuleProblem() — same messages, same order).
await pinInputs.nth(0).fill("1111"); await pinInputs.nth(1).fill("6284"); await pinInputs.nth(2).fill("6284");
await pinCard.getByRole("button", { name: "Update PIN" }).click();
await check("Change PIN still refuses a wrong current PIN", async () => {
  await pinCard.getByText(/Current PIN is incorrect/).waitFor({ timeout: 4000 });
  assert.equal((store.pinSets || []).length, 0);
});
await pinInputs.nth(0).fill("4821");
await pinCard.getByRole("button", { name: "Update PIN" }).click();
await check("…and changes it with the right one", async () => {
  await pinCard.getByText("Admin PIN updated.").waitFor({ timeout: 4000 });
  assert.equal(store.pin, "6284");
});

await pinCard.getByRole("button", { name: "Forgot your PIN?" }).click();
const pinPw = pinCard.getByTestId("pin-reset-password");
await check("Forgot your PIN? swaps 'Current PIN' for the account password", async () => {
  await pinPw.waitFor({ timeout: 3000 });
  assert.equal(await pinCard.getByText("Current PIN", { exact: true }).count(), 0);
});
const authKey = await page.evaluate(() => Object.keys(localStorage).find(k => /^sb-.*-auth-token$/.test(k)));
const sessionBefore = await page.evaluate(k => localStorage.getItem(k), authKey);
const setNew = pinCard.getByRole("button", { name: /Set new PIN|Checking/ });
const tokenCallsBefore = (store.tokenCalls || []).length;
await pinPw.fill("wrong-password");
await pinInputs.nth(1).fill("5739"); await pinInputs.nth(2).fill("5739");
await setNew.click();
await check("a wrong account password changes nothing", async () => {
  await pinCard.getByText(/That is not this account's password\. The PIN was NOT changed\./).waitFor({ timeout: 5000 });
  assert.equal(store.pin, "6284");
  assert.deepEqual(store.pinSets, ["6284"]);
  await until(() => itEvents(store, "PIN_RESET_REFUSED").length === 1);
});
await pinPw.fill("correct-horse");
await pinInputs.nth(1).fill("1234"); await pinInputs.nth(2).fill("1234");
await setNew.click();
await check("an easy PIN (1234) is refused before the password is even checked", async () => {
  await pinCard.getByText(/Choose a less predictable PIN/).waitFor({ timeout: 3000 });
  assert.equal(store.tokenCalls.length, tokenCallsBefore + 1);   // only the wrong-password try above
});
await pinInputs.nth(1).fill("5739"); await pinInputs.nth(2).fill("5739");
await setNew.click();
await check("the right password + a new PIN replaces the PIN", async () => {
  await pinCard.getByText("New Admin PIN saved. Use it from now on.").waitFor({ timeout: 5000 });
  assert.equal(store.pin, "5739");
});
await check("the password check's own session is revoked with scope=local — never every session", async () => {
  await until(() => (store.logoutCalls || []).includes("?scope=local"));
  assert.ok(!(store.logoutCalls || []).some(s => s.includes("global")), JSON.stringify(store.logoutCalls));
});
await check("this tab's own sign-in is untouched (the check did not sign in again here)", async () => {
  assert.equal(await page.evaluate(k => localStorage.getItem(k), authKey), sessionBefore);
  assert.ok(await page.locator(".adm-side").isVisible());
});
await check("the box goes back to Change PIN afterwards", async () =>
  assert.ok(await pinCard.getByText("Current PIN", { exact: true }).isVisible()));
await check("activity log + IT log record it — never the PIN or the password", async () => {
  await until(() => itEvents(store, "PIN_RESET").length === 1
    && store.activity_log.some(a => /forgotten Admin PIN/.test(a.message || "")));
  const logs = JSON.stringify([store.it_logs, store.activity_log]);
  assert.ok(!logs.includes("5739") && !logs.includes("correct-horse") && !logs.includes("wrong-password"));
});
// 5 wrong passwords → a 30 s pause, and the 6th try does not even reach Supabase.
await pinCard.getByRole("button", { name: "Forgot your PIN?" }).click();
await pinInputs.nth(1).fill("8462"); await pinInputs.nth(2).fill("8462");
const base = store.tokenCalls.length;
for (let i = 0; i < 5; i++) {
  await pinPw.fill(`wrong-${i}`);
  await setNew.click();   // Playwright waits while the button is disabled, i.e. until the previous try finished
  await until(() => store.tokenCalls.length >= base + i + 1);
}
await check("5 wrong passwords in a row pause the box for 30 seconds", async () =>
  pinCard.getByText(/Too many wrong tries — wait 30 seconds/).waitFor({ timeout: 5000 }));
const callsAfterFive = store.tokenCalls.length;
await pinPw.fill("correct-horse");
await setNew.click();
await check("…during the pause nothing is sent, even with the right password", async () => {
  await pinCard.getByText(/Too many wrong passwords\. Try again in \d+ s\./).waitFor({ timeout: 3000 });
  assert.equal(store.tokenCalls.length, callsAfterFive);
  assert.equal(store.pin, "5739");
});
await ctx.close();

await browser.close();
console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length) { console.log("FAILED:\n - " + failures.join("\n - ")); process.exit(1); }
