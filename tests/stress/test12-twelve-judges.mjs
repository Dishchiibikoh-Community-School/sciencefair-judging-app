// TEST 12 - TWELVE JUDGES, TWELVE BROWSERS, THE REAL DATABASE (added 2026-11-30).
//
//   node tests/stress/seed.mjs --shape=live12     (once: 12 judges, 16 rounds, 179 visits)
//   node tests/stress/previewserver.mjs           (other terminal: the PRODUCTION bundle on :5200)
//   node tests/stress/reset.mjs && node tests/stress/test12-twelve-judges.mjs
//
// The question the QA brief asks: can 12 judges on 12 separate devices submit at the same time
// without a score being lost, duplicated, overwritten or credited to the wrong judge, and does the
// organiser see them? Tests 1/2/9 answered it for the database alone (one process, the RPC);
// this answers it for the real app in 12 independent browser sessions against real Supabase.
//
//   A  the whole 16-round day: every judge with a visit presses Submit at the same instant;
//      a 6-judge simultaneous EDIT wave after round 8; then every stored row is compared with
//      what each judge actually tapped, and the results with an independent recomputation.
//   B  all 12 judges on the SAME project at the same instant (3 of them re-scoring), twice.
//   Timing: submit → ✓ on the device, and last ✓ → the organiser's counter (Realtime, no reload).
//
// Staging only: env.mjs refuses production and blocks it at the network layer.
import { writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { cfg, banner, rest } from "./env.mjs";
import { manifest } from "./loadlib.mjs";

const c = banner("TEST 12 - twelve judges, twelve browsers, real database");
const m = manifest();
if (m.shape !== "live12") { console.log("Seed with --shape=live12 first."); process.exit(1); }
const BASE = "http://localhost:5200";
const results = { checks: [], timings: {}, issues: [], startedAt: new Date().toISOString() };
const check = (name, ok, detail = "") => { results.checks.push({ name, ok, detail }); console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const getAll = async (path) => { const r = await rest(c, path, { admin: true }); if (!r.ok) throw new Error(`${path}: ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`); return r.data; };
const sid = m.schoolId;

// ── the fair as stored ──────────────────────────────────────────────────────────────
const projects = await getAll(`/projects?school_id=eq.${sid}&select=id,num,cat,department_id`);
const depts = await getAll(`/departments?school_id=eq.${sid}&select=id,name,code,rubric_id`);
const cats = await getAll(`/categories?school_id=eq.${sid}&select=name,code`);
const rubrics = await getAll(`/rubrics?school_id=eq.${sid}&select=id,name,criteria,is_active`);
const sched = await getAll(`/judge_schedule?school_id=eq.${sid}&select=judge_number,round_no,project_id`);
const P = Object.fromEntries(projects.map((p) => [p.id, p]));
const deptOf = (pid) => depts.find((d) => d.id === P[pid].department_id);
const rubricOf = (pid) => { const d = deptOf(pid); return rubrics.find((r) => r.id === d.rubric_id) || rubrics.find((r) => r.is_active); };
const isElem = (pid) => /Elementary/.test(rubricOf(pid).name);
const autoCode = (name) => name.split(/[^A-Za-z]+/).filter(Boolean).map((w) => w[0]).join("").toUpperCase();
const codeOf = (pid) => { const p = P[pid]; const cat = cats.find((x) => x.name === p.cat); return `${deptOf(pid).code}-${cat?.code || autoCode(p.cat)}-${p.num}`; };
const hash = (...xs) => { let h = 2166136261; for (const ch of xs.join("|")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const plannedTaps = (n, pid, edit) => rubricOf(pid).criteria.map((cr, i) =>
  Math.min(cr.steps.length - 1, Math.floor((hash(n, pid, edit, i) % 1000) / 1000 * cr.steps.length * 0.75 + cr.steps.length * 0.3)));
const toCriteria = (pid, taps) => Object.fromEntries(rubricOf(pid).criteria.map((cr, i) => [cr.id, cr.steps[taps[i]]]));
const stats = (ms) => { if (!ms.length) return { n: 0 }; const s = [...ms].sort((a, b) => a - b); const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, min: s[0], p50: q(0.5), p95: q(0.95), max: s[s.length - 1] }; };
// Postgres jsonb stores object keys sorted by length, so compare criteria key by key, never as JSON text.
const sameCrit = (a, b) => !!a && !!b && Object.keys(a).length === Object.keys(b).length && Object.entries(b).every(([k, v]) => Number(a[k]) === Number(v));
const fmt = (x) => x.n ? `n=${x.n} · p50 ${x.p50} · p95 ${x.p95} · max ${x.max} ms` : "n=0";

// ── devices ─────────────────────────────────────────────────────────────────────────
const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || "msedge", headless: true });
const newDevice = async (viewport) => {
  const ctx = await browser.newContext({ viewport }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(String(e.message)));
  const sends = []; page.on("request", (r) => { if (r.url().includes("/rpc/submit_score")) sends.push(Date.now()); });
  return { ctx, page, errs, sends };
};
const admin = await newDevice({ width: 1366, height: 768 });
await admin.page.goto(`${BASE}/s/${m.slug}`);
await admin.page.locator(".role-card.adm").click();
await admin.page.locator("input[type=email]").fill(m.admin.email);
await admin.page.locator("input[type=password]").fill(m.admin.password);
await admin.page.keyboard.press("Enter");
await admin.page.locator(".adm-side").waitFor({ timeout: 30000 });
const scoresIn = async () => Number((await admin.page.locator(".stat-card", { hasText: "Scores In" }).locator(".stat-v").innerText()).trim());

const J = {};
const t0 = Date.now();
await Promise.all(Array.from({ length: 12 }, (_, i) => i + 1).map(async (n) => {
  const vp = n % 3 === 0 ? { width: 768, height: 1024 } : n % 3 === 1 ? { width: 1024, height: 768 } : { width: 1366, height: 768 };
  J[n] = await newDevice(vp);
  await J[n].page.goto(`${BASE}/s/${m.slug}`);
  await J[n].page.locator(".role-card").first().click();
  await J[n].page.locator('input[placeholder="e.g. 7"]').fill(String(n));
  await J[n].page.locator('input[placeholder="Event invite code"]').fill(m.invite);
  await J[n].page.getByRole("button", { name: /Enter as Judge/ }).click();
  await J[n].page.locator(".proj-item").first().waitFor({ timeout: 30000 });
}));
results.timings.signIn12ms = Date.now() - t0;
const judges = await getAll(`/judges?school_id=eq.${sid}&select=id,alias,projects`);
const jid = (n) => judges.find((j) => j.alias === `Judge${n}`)?.id;
check("12 judges signed in at once on 12 browsers → 12 distinct judge rows", judges.length === 12 && new Set(judges.map((j) => j.id)).size === 12, `${results.timings.signIn12ms} ms`);

const rowStatus = async (page, code) => { const row = page.locator(".proj-item", { hasText: code }).first();
  if (await row.locator(".st-queued").count()) return "queued"; if (await row.locator(".st-done").count()) return "done"; return "none"; };
async function fill(page, code, taps, note, elem) {
  await page.locator(".proj-item", { hasText: code }).first().click();
  await page.locator(".rub-steps").first().waitFor({ timeout: 20000 });
  const items = page.locator(".rub-item"); const k = await items.count();
  if (k !== taps.length) throw new Error(`${code}: ${k} items on screen, ${taps.length} expected`);
  for (let i = 0; i < k; i++) await items.nth(i).locator(".rub-step-btn").nth(taps[i]).click();
  if (elem) { await page.locator("[data-testid=sc-safety]").getByRole("button", { name: /No/ }).click(); await page.locator("[data-testid=sc-feedback] textarea").nth(1).fill(note); }
  else await page.locator("textarea").last().fill(note);
}
const expected = new Map(); const submitMs = [], dashMs = []; const statuses = { done: 0, queued: 0, none: 0 }; const misleading = [];
async function wave(label, jobs) {
  if (!jobs.length) return;
  await Promise.all(jobs.map(async (j) => {
    const taps = plannedTaps(j.n, j.pid, j.edit); j.exp = { criteria: toCriteria(j.pid, taps), note: `ST12-J${j.n}-P${P[j.pid].num}-${label}-E${j.edit}` };
    await fill(J[j.n].page, codeOf(j.pid), taps, j.exp.note, isElem(j.pid));
  }));
  const outs = await Promise.all(jobs.map(async (j) => {
    const p = J[j.n].page; const t = Date.now();
    await p.getByRole("button", { name: /Submit Score/ }).click();
    await p.locator(".proj-item").first().waitFor({ timeout: 40000 });
    let st = "none"; const end = Date.now() + 30000;
    while (Date.now() < end && (st = await rowStatus(p, codeOf(j.pid))) === "none") await p.waitForTimeout(60);
    return { j, ms: Date.now() - t, st, at: Date.now() };
  }));
  for (const o of outs) { submitMs.push(o.ms); statuses[o.st]++; expected.set(`${o.j.n}|${o.j.pid}`, o.j.exp); }
  // a ✓ must mean the server already holds those exact values
  const rows = await getAll(`/scores?school_id=eq.${sid}&select=judge_id,project_id,criteria,notes,feedback`);
  for (const o of outs) if (o.st === "done") {
    const r = rows.find((x) => x.judge_id === jid(o.j.n) && x.project_id === o.j.pid);
    const note = r && (isElem(o.j.pid) ? r.feedback?.next_step : r.notes);
    if (!r || !sameCrit(r.criteria, o.j.exp.criteria) || note !== o.j.exp.note) misleading.push(`${label} J${o.j.n}`);
  }
  const want = new Set(expected.keys()).size; const last = Math.max(...outs.map((o) => o.at)); let seen = -1; const end = Date.now() + 30000;
  while (Date.now() < end && (seen = await scoresIn()) < want) await admin.page.waitForTimeout(50);
  dashMs.push(Date.now() - last);
  if (seen < want) results.issues.push(`${label}: dashboard ${seen}/${want} after 30 s`);
  console.log(`  ${label}: ${jobs.length} simultaneous submits · server rows ${rows.length} · dashboard ${seen}/${want} after ${Date.now() - last} ms`);
}

console.log("\n── A. The 16-round day, every judge with a visit submitting at the same instant");
for (let r = 1; r <= m.rounds; r++) {
  await wave(`R${r}`, sched.filter((v) => v.round_no === r).map((v) => ({ n: v.judge_number, pid: v.project_id, edit: 0 })));
  if (r === 8) await wave("EDIT", [1, 2, 3, 4, 5, 6].map((n) => ({ n, pid: sched.find((v) => v.judge_number === n && v.round_no === 2).project_id, edit: 1 })));
}
const rowsA = await getAll(`/scores?school_id=eq.${sid}&select=judge_id,project_id,criteria,notes,feedback`);
const dup = rowsA.length - new Set(rowsA.map((r) => `${r.judge_id}|${r.project_id}`)).size;
let wrong = 0, missing = 0, extra = 0;
for (const v of sched) { const e = expected.get(`${v.judge_number}|${v.project_id}`); const r = rowsA.find((x) => x.judge_id === jid(v.judge_number) && x.project_id === v.project_id);
  if (!r) { missing++; continue; } const note = isElem(v.project_id) ? r.feedback?.next_step : r.notes;
  if (!sameCrit(r.criteria, e.criteria) || note !== e.note) wrong++; }
for (const r of rowsA) { const n = Number(judges.find((j) => j.id === r.judge_id).alias.slice(5)); if (!sched.some((v) => v.judge_number === n && v.project_id === r.project_id)) extra++; }
check(`179 scheduled visits → ${rowsA.length} rows on the REAL database`, rowsA.length === 179);
check("no duplicate (judge, project) rows", dup === 0, String(dup));
check("none missing", missing === 0, String(missing));
check("none wrong — every row holds exactly what that judge tapped (incl. the 6 simultaneous edits)", wrong === 0, String(wrong));
check("no score for a project not on that judge's schedule (none misassigned)", extra === 0, String(extra));
check("no ✓ shown before the server held those exact values", misleading.length === 0, misleading.join(", "));
check("every submit confirmed ✓ on the device", statuses.queued === 0 && statuses.none === 0, JSON.stringify(statuses));

console.log("\n── Accuracy: the organiser's leaderboard vs an independent recomputation from the stored rows");
const oracle = {};
for (const p of projects) { const rub = rubricOf(p.id); const mine = rowsA.filter((r) => r.project_id === p.id);
  const t10 = mine.map((r) => rub.criteria.reduce((s, cr) => s + Math.round((r.criteria[cr.id] || 0) * 10), 0)); const sum = t10.reduce((a, b) => a + b, 0), n = t10.length;
  oracle[p.num] = { avg: n ? (Math.floor((2 * sum + n) / (2 * n)) / 10).toFixed(1) : null, revs: n }; }
await admin.page.locator(".nav-it", { hasText: "Overview" }).first().click(); await admin.page.waitForTimeout(800);
const lb = await admin.page.locator("table").evaluateAll((ts) => ts.map((t) => ({ h: [...t.querySelectorAll("thead th")].map((x) => x.innerText.trim().toLowerCase()),
  rows: [...t.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.innerText.trim())) })));
let lbSeen = 0, lbWrong = 0;
for (const t of lb) { const ai = t.h.indexOf("avg"), ri = t.h.indexOf("reviews"), pi = t.h.indexOf("project"); if (ai < 0) continue;
  for (const r of t.rows) { const mm = /Project (\d{3})/.exec(r[pi] || ""); if (!mm) continue; lbSeen++; const o = oracle[mm[1]];
    if ((/([\d.]+)/.exec(r[ai]) || [])[1] !== o.avg || Number(r[ri]) !== o.revs) { lbWrong++; if (lbWrong < 4) results.issues.push(`#${mm[1]} shows ${r[ai]} / ${r[ri]} vs ${o.avg} / ${o.revs}`); } } }
check("live leaderboard (Realtime only, never reloaded): all 63 averages + review counts = recomputation", lbSeen === 63 && lbWrong === 0, `${lbSeen} rows, ${lbWrong} wrong`);

console.log("\n── B. All 12 judges on the SAME project at the same instant");
const target = sched.find((v) => isElem(v.project_id) === false && deptOf(v.project_id).name === "6-8").project_id;
const already = sched.filter((v) => v.project_id === target).map((v) => v.judge_number);
for (const j of judges) if (!(j.projects || []).includes(target)) {
  const r = await rest(c, `/judges?id=eq.${j.id}`, { method: "PATCH", admin: true, body: { projects: [...(j.projects || []), target] } });
  if (!r.ok) throw new Error("could not add the shared project: " + r.status);
}
await Promise.all(Object.entries(J).map(async ([n, d]) => { if (!already.includes(Number(n))) { await d.page.reload(); await d.page.locator(".proj-item").first().waitFor({ timeout: 30000 }); } }));
for (const [label, edit] of [["SAME-1", 5], ["SAME-2", 6]]) {
  const before = Object.fromEntries(Object.entries(J).map(([n, d]) => [n, d.sends.length]));
  await wave(label, Array.from({ length: 12 }, (_, i) => ({ n: i + 1, pid: target, edit })));
  const rows = (await getAll(`/scores?school_id=eq.${sid}&project_id=eq.${target}&select=judge_id,criteria,notes`));
  const bad = Array.from({ length: 12 }, (_, i) => i + 1).filter((n) => { const r = rows.find((x) => x.judge_id === jid(n)); const e = expected.get(`${n}|${target}`);
    return !r || !sameCrit(r.criteria, e.criteria) || r.notes !== e.note; });
  const sends = Object.entries(J).map(([n, d]) => d.sends.length - before[n]);
  check(`${label}: 12 simultaneous submits on ${codeOf(target)} → exactly 12 rows, each under the judge who typed it, latest values`, rows.length === 12 && bad.length === 0, `rows ${rows.length}, wrong ${bad.join(",")}`);
  check(`${label}: each device sent exactly one save`, sends.every((s) => s === 1), sends.join(","));
}

results.timings.submit = stats(submitMs); results.timings.dashboard = stats(dashMs);
results.errors = Object.fromEntries(Object.entries({ admin, ...J }).map(([k, d]) => [k, d.errs]).filter(([, e]) => e.length));
console.log("\n── Timings (real network to Supabase from this PC)");
console.log("  submit → ✓ on the device:      " + fmt(results.timings.submit));
console.log("  last ✓ → organiser counter:     " + fmt(results.timings.dashboard));
console.log("  page errors:", JSON.stringify(results.errors).slice(0, 300), " issues:", results.issues);
writeFileSync(new URL("./out/test12-twelve-judges.json", import.meta.url), JSON.stringify(results, null, 1));
await browser.close();
const f = results.checks.filter((x) => !x.ok).length;
console.log(`\n${results.checks.length - f} passed, ${f} failed.  Production (evrupqnhgrfltfhafeyj) was not contacted.`);
process.exit(f ? 1 : 0);
