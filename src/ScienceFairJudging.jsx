import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import { supabase, checkAccountPassword } from "./supabaseClient";

function RolePortrait({ einstein = false }) {
  return (
    <svg className="role-portrait" viewBox="0 0 96 96" aria-hidden="true" focusable="false">
      <circle cx="48" cy="48" r="46" fill={einstein ? "#ede9fe" : "#dbeafe"} />
      {einstein ? (
        <path d="M25 51 13 44 23 39 12 30 27 30 21 17 36 22 43 10 50 20 63 12 65 24 79 21 74 34 85 39 74 46 76 54Z" fill="#fff" stroke="#cbd5e1" strokeWidth="2" strokeLinejoin="round" />
      ) : (
        <path d="M27 43V32c0-14 12-21 23-19 14-2 22 9 20 25l-5 11H31Z" fill="#1e3a5f" />
      )}
      <path d="M18 89V79c0-16 13-24 30-24s30 8 30 24v10Z" fill={einstein ? "#1e3a5f" : "#fff"} />
      <path d="M42 55h12v13H42Z" fill="#dba37d" />
      <ellipse cx="48" cy="40" rx="20" ry="24" fill="#f0c5a3" />
      {!einstein && <path d="M28 34c1-16 9-22 22-20 13-1 20 8 18 20-8-1-12-6-16-11-5 7-14 10-24 11Z" fill="#1e3a5f" />}
      {einstein ? <>
        <path d="M33 34h10m10 0h10" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
        <path d="M48 48c-6-4-13-1-15 5 6 1 11 0 15-2 4 2 9 3 15 2-2-6-9-9-15-5Z" fill="#fff" />
        <path d="m36 69 12 6-12 6Zm24 0-12 6 12 6Z" fill="#7c3aed" />
        <circle cx="48" cy="75" r="3" fill="#c4b5fd" />
      </> : <>
        <g fill="none" stroke="#2d5a8e" strokeWidth="2.5">
          <rect x="31" y="34" width="14" height="11" rx="4" />
          <rect x="51" y="34" width="14" height="11" rx="4" />
          <path d="M45 38h6" />
        </g>
        <path d="m39 65 9 12 9-12-2 24H41Z" fill="#059669" />
        <path d="m37 63-5 12 8 3-4 11m23-26 5 12-8 3 4 11" fill="none" stroke="#cbd5e1" strokeWidth="2" />
        <path d="M68 69v9l-5 8h13l-5-8v-9" fill="#d1fae5" stroke="#059669" strokeWidth="2" strokeLinejoin="round" />
        <path d="M67 69h5" stroke="#059669" strokeWidth="2" strokeLinecap="round" />
      </>}
      <g fill="#1e293b"><circle cx="38" cy="39" r="2" /><circle cx="58" cy="39" r="2" /></g>
      <path d="M44 55q4 3 8 0" fill="none" stroke="#9a583d" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

// ─────────────────────────────────────────────
// CONSTANTS & MOCK DATA
// ─────────────────────────────────────────────
const JUDGE_NAMES  = Array.from({ length: 100 }, (_, i) => `Judge${i + 1}`);

// ── INSTALLED APP (home-screen icon) — 2026-12-04 ──
// A school's page links its OWN manifest (index.html → /s/{slug}/manifest.webmanifest, served by
// vercel.json; start_url "./" resolves to /s/{slug}/), so an icon added from a school's page opens
// that school. An icon added before that, or from the homepage, opens "/" — and an installed app
// that starts on the platform homepage is no use to a judge. So: ONCE per app launch, an installed
// app opening "/" (no ?link, nothing else in the address) goes to the school this device last opened.
// Never in a browser tab. The slug rule is create_school()'s; anything else stored is ignored.
const SCHOOL_SLUG_RE  = /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/;
const LAST_SCHOOL_KEY = "sf_last_school_slug";
const LAUNCH_ROUTED_KEY = "sf_launch_routed";   // sessionStorage: this launch was routed already
if (typeof window !== "undefined") {
  try {
    if (window.location.pathname === "/" && !window.location.search && !window.location.hash
        && isStandaloneApp() && !window.sessionStorage.getItem(LAUNCH_ROUTED_KEY)) {
      window.sessionStorage.setItem(LAUNCH_ROUTED_KEY, "1");
      const last = window.localStorage.getItem(LAST_SCHOOL_KEY);
      if (last && SCHOOL_SLUG_RE.test(last)) window.history.replaceState(null, "", `/s/${last}`);
    }
  } catch { /* storage blocked → stay on the homepage */ }
}
// Remember / forget the school this device opened (only the slug — public, in the URL anyway).
function rememberSchool(slug) {
  try { if (SCHOOL_SLUG_RE.test(slug || "")) window.localStorage.setItem(LAST_SCHOOL_KEY, slug); } catch { /* best effort */ }
}
function forgetSchool(slug) {
  try { if (window.localStorage.getItem(LAST_SCHOOL_KEY) === slug) window.localStorage.removeItem(LAST_SCHOOL_KEY); } catch { /* best effort */ }
}

// School slug from URL path: qritiko.com/s/school-slug
const urlSchoolSlug = typeof window !== "undefined"
  ? (window.location.pathname.split("/s/")[1]?.split("/")[0] || null)
  : null;

// ── "📲 Install app" (top right of a school's landing page) — 2026-12-04 ──
// Chrome / Edge / Android / Chromebook fire `beforeinstallprompt` when the app can be installed.
// It is kept here (it can fire before React renders) and shown when the button is pressed — once:
// a prompt cannot be reused. iPhone / iPad have no such event; there the button explains Share →
// Add to Home Screen. Nothing shows when the page already runs as the installed app.
let installEvt = null;          // the deferred beforeinstallprompt event
let installedNow = false;       // `appinstalled` fired on this page
const installSubs = new Set();
const installNotify = () => installSubs.forEach((fn) => fn());
function installSubscribe(fn) { installSubs.add(fn); return () => { installSubs.delete(fn); }; }
function installSnapshot() { return installedNow ? "done" : installEvt ? "ready" : ""; }
function takeInstallEvent() { const e = installEvt; installEvt = null; installNotify(); return e; }
// iPadOS Safari asks for the desktop site, so an iPad says "Macintosh" — told apart by its touch screen.
const IS_IOS = typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent || "")
  || (/Macintosh/.test(navigator.userAgent || "") && navigator.maxTouchPoints > 1));
const RUNNING_AS_APP = typeof window !== "undefined" && isStandaloneApp();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; installNotify(); });
  window.addEventListener("appinstalled", () => { installEvt = null; installedNow = true; installNotify(); });
  // index.html pointed this school page at /s/{slug}/manifest.webmanifest. Only Vercel serves a
  // manifest there (vercel.json). Wherever that address answers with anything else (the dev server,
  // a broken rewrite) the page goes back to the root manifest: installing keeps working exactly as
  // before, the icon just opens "/" (and the launch rule above takes it to the school).
  try {
    const href = document.querySelector('link[rel="manifest"]')?.getAttribute("href") || "";
    if (/^\/s\/[a-z0-9-]+\/manifest\.webmanifest$/.test(href)) {
      fetch(href).then((r) => (r.ok ? r.text() : "")).then((text) => {
        let good = false;
        try { const m = JSON.parse(text); good = typeof m?.start_url === "string" && Array.isArray(m?.icons) && m.icons.length > 0; }
        catch { good = false; }
        if (!good) document.querySelectorAll('link[rel="manifest"]').forEach((l) => l.setAttribute("href", "/manifest.webmanifest"));
      }).catch(() => { /* offline: nothing to decide — and nothing can be installed offline anyway */ });
    }
  } catch { /* never let this stop the app */ }
}


const DEFAULT_RUBRIC = [
  { id:"presentation", label:"Presentation",          desc:"Display Board and Project Data Book: Elements are aesthetically pleasing, organized, and creative. Is the information easy to understand?",                                                                                      max:6, steps:[0,2,4,6] },
  { id:"testable_q",   label:"Testable Question",     desc:"References a cause and effect relationship and a measurable change.",                                                                                                                                                           max:3, steps:[0,1,2,3] },
  { id:"background",   label:"Background Research",   desc:"Is diverse; multiple sources are cited and are complete.",                                                                                                                                                                     max:3, steps:[0,1,2,3] },
  { id:"hypothesis",   label:"Hypothesis",            desc:"Is based on background research.",                                                                                                                                                                                             max:3, steps:[0,1,2,3] },
  { id:"variables",    label:"Variables",             desc:"Are clearly defined (independent, controlled, dependent); may be worded as \"what I changed\", \"what I kept the same\", and \"what I measured\".",                                                                            max:3, steps:[0,1,2,3] },
  { id:"materials",    label:"Materials & Procedure", desc:"Materials are appropriate and a detailed list is given. Procedure is sequential and describes the investigation clearly and was repeated a minimum of 3 times.",                                                                max:3, steps:[0,1,2,3] },
  { id:"data",         label:"Quantitative & Qualitative Data", desc:"Quantitative Data: numbers, standard metric units, scale made up by the student. Qualitative Data: words, descriptions of physical or behavioral changes.",                                                                    max:6, steps:[0,2,4,6] },
  { id:"analysis",     label:"Analysis",              desc:"Describes the trends or patterns found in the data; may have comments on reasons for trends or patterns.",                                                                                                                      max:6, steps:[0,2,4,6] },
  { id:"conclusion",   label:"Conclusion",            desc:"Based on the analysis of the data; acceptance or rejection of hypothesis or success of solution/invention; suggestions for further efforts.",                                                                                   max:3, steps:[0,1,2,3] },
  { id:"abstract",     label:"Abstract",              desc:"Required for projects 5th–High School. Concisely sums up the project explaining the test, the outcome, and the conclusion. Not to exceed 250 words.",                                                                          max:6, steps:[0,2,4,6] },
];
// Scoring guide: 0=not present, 1/2=partial, 2/4=complete, 3/6=exceptional
// DEFAULT_RUBRIC is used as the fallback if no custom rubric is defined for the school.

// ── RUBRIC PRESETS ───────────────────────────────────────────
// One-click starting points in the admin Rubric tab. A school can still edit any
// criterion afterwards — these are seeds, never a constraint (same idea as
// DEPT_PRESETS / DEFAULT_CATEGORIES).
//
// `stepLabels` is OPTIONAL and display-only: when it has exactly one entry per
// `steps` value the scoring buttons show the word instead of the raw number.
// It exists because a 1–5 rating scaled into differently-weighted sections gives
// a different number for the SAME rating in each section (a "Good" is 9 points
// in a 15-pt section but 15 in a 25-pt section) — judges would be doing mental
// arithmetic. Nothing in the scoring maths reads it; if it ever desyncs from
// `steps` the UI silently falls back to numbers.
// ── FEEDBACK-MODE DEPARTMENTS (departments.scoring_mode = 'feedback') ────────
// PreK and K-2 are not scored: a judge leaves a commendation and an optional
// comment, every project is a participant, and nothing is ranked. The judge picks
// one of these or types their own, so the list is a starting point, not a limit.
const COMMENDATIONS = [
  "Great Scientific Thinking",
  "Creative Idea",
  "Excellent Teamwork",
  "Wonderful Presentation",
  "Careful Observer",
  "Asked Great Questions",
  "Terrific Effort",
];
const PARTICIPATION_AWARD = "Participant";

const RATING_5 = ["Needs improvement", "Fair", "Good", "Very Good", "Excellent"];
const RUBRIC_PRESETS = [
  {
    id: "northeast-az",
    label: "Northeast AZ Regional — 42 points",
    desc: "10 criteria, 0–6 points each. Grades below 5 skip the Abstract criterion.",
    criteria: () => DEFAULT_RUBRIC,
  },
  {
    id: "cibecue-100",
    label: "Cibecue / ISEF-style — 100 points",
    desc: "5 sections rated 1–5 (Needs improvement → Excellent), weighted to 100 points. No zero: the lowest possible total is 20.",
    criteria: () => [
      { id:"title", label:"Project Title", max:15, steps:[3,6,9,12,15], stepLabels:RATING_5,
        desc:"Is meaningful · reflects the student's creativity · has a clear and focused purpose · relates to real-life experimentation · is appropriate for the student's grade level." },
      { id:"inquiry", label:"Scientific Inquiry", max:25, steps:[5,10,15,20,25], stepLabels:RATING_5,
        desc:"Proposes a scientific question · follows the correct order and steps of the scientific method · has a testable hypothesis · the experiment/investigation is well organized." },
      { id:"data_conclusion", label:"Data and Conclusion", max:20, steps:[4,8,12,16,20], stepLabels:RATING_5,
        desc:"Provides enough quantitative and qualitative data · data collected from the students' own experiment · data are accurate · the conclusion is reliable and answers the scientific question." },
      { id:"presentation", label:"Presentation", max:20, steps:[4,8,12,16,20], stepLabels:RATING_5,
        desc:"Information is well presented (verbally and written) · display/trifold is neat and organized · the project is clearly presented · students show strong understanding · students answer questions about their investigation." },
      { id:"further_research", label:"Further Research", max:20, steps:[4,8,12,16,20], stepLabels:RATING_5,
        desc:"The investigation and presentation reflect teamwork · students adhere to safety rules and restrictions." },
    ],
  },
  {
    // The detailed Dishchii'bikoh judging form: every one of its 20 items rated 1–5
    // (Project Title 25 · Scientific Inquiry 20 · Data and Conclusion 20 · Presentation 25 ·
    // Further Research 10 = 100). The Cibecue preset above folds the same items into five
    // weighted sections instead — the organiser confirmed that one is the fair's default;
    // this one is for departments that want item-by-item scoring.
    id: "dishchiibikoh-20",
    label: "Detailed form — 20 items, 100 points",
    desc: "Every item on the judging form rated 1–5 (Needs improvement → Excellent), grouped in five sections. No zero: the lowest possible total is 20.",
    criteria: () => [
      ["Project Title", [
        ["t_meaningful", "Is meaningful"],
        ["t_creative",   "Reflects the student's creativity"],
        ["t_purpose",    "Has a clear and focused purpose"],
        ["t_reallife",   "Relates to real-life experimentation"],
        ["t_grade",      "Is appropriate for the student's grade level"]]],
      ["Scientific Inquiry", [
        ["i_question",   "Proposes a scientific question"],
        ["i_method",     "Follows the correct order and steps of the scientific method"],
        ["i_hypothesis", "Has a testable hypothesis"],
        ["i_organized",  "The experiment / investigation is well organized"]]],
      ["Data and Conclusion", [
        ["d_enough",     "Provides enough quantitative and qualitative data"],
        ["d_own",        "Data were collected from the students' own experiment"],
        ["d_accurate",   "Data are accurate"],
        ["d_conclusion", "The conclusion is reliable and answers the scientific question"]]],
      ["Presentation", [
        ["p_presented",  "Information is well presented (verbally and written)"],
        ["p_display",    "Display / trifold is neat and organized"],
        ["p_clear",      "The project is clearly presented"],
        ["p_understand", "Students show strong understanding"],
        ["p_questions",  "Students answer questions about their investigation"]]],
      ["Further Research", [
        ["f_teamwork",   "The investigation and presentation reflect teamwork"],
        ["f_safety",     "Students adhere to safety rules and restrictions"]]],
    ].flatMap(([section, items]) => items.map(([id, label]) =>
      ({ id, label, section, desc: "", max: 5, steps: [1, 2, 3, 4, 5], stepLabels: RATING_5 }))),
  },
  {
    // 2026-27 evaluation form, middle + high school: 20 items rated 1–5 in five sections.
    // The section totals (15 / 25 / 20 / 20 / 20) are simply item count × 5, so the
    // item-by-item form and the summary weights finally agree. Numbers only (the committee
    // chose that, 2026-10-21); the scale words are in `settings.guide`. Ids are prefixed
    // `hs_` so they never collide with another rubric's columns in the CSV exports, and
    // "Research Background" (labelled "Abstract & Background" until 2026-11-24 — the id
    // `hs_abstract_bg` is kept so saved scores and the preset match survive the rename) is
    // deliberately NOT id "abstract" — that id carries the old grade-below-5 exemption
    // (requiresAbstract), which must not apply here.
    id: "isef-ms-hs-2627",
    label: "Middle & High School form (2026-27) — 20 items, 100 points",
    desc: "20 items rated 1–5 in five sections: Project Overview 15 · Scientific Inquiry 25 · Data & Conclusion 20 · Presentation & Defense 20 · Research & Compliance 20. No zero: the lowest possible total is 20.",
    settings: {
      guide: "Rate each item 1–5: 1 = Needs Improvement · 2 = Fair · 3 = Good · 4 = Very Good · 5 = Excellent. Scores are not shared with students during booth visits.",
      commentsLabel: "Judge Comments & Constructive Feedback",
      commentsHint: "Positive feedback and actionable suggestions for future work…",
    },
    criteria: () => [
      ["Project Overview & Purpose", [
        ["hs_creativity",   "Creativity",              "Reflects students' originality and creative thinking."],
        ["hs_clarity",      "Clarity & Focus",         "Has a clear, focused purpose and well-defined objective."],
        ["hs_reallife",     "Real-Life Connection",    "Topic relates to real-world context or practical experimentation."]]],
      ["Scientific Inquiry & Method", [
        ["hs_question",     "Question / Problem",      "Clearly defines a scientific question or engineering problem."],
        ["hs_abstract_bg",  "Research Background",     "Complete with clear background research/study."],
        ["hs_hypothesis",   "Hypothesis",              "Formulates a testable and logical hypothesis."],
        ["hs_organization", "Organization",            "Experiment or investigation is well-organized and systematic."],
        ["hs_method",       "Scientific Method",       "Follows the correct sequential steps of the scientific method or the engineering design process."]]],
      ["Data & Conclusion", [
        ["hs_data_enough",  "Data Sufficiency",        "Provides sufficient quantitative and/or qualitative data."],
        ["hs_data_own",     "Data Collection",         "Data is collected directly from the student's own experiment or investigation."],
        ["hs_data_accuracy","Data Accuracy",           "Collected data and measurements are accurate and reliable."],
        ["hs_conclusion",   "Conclusion",              "The conclusion is reliable, supported by evidence, and directly answers the question."]]],
      ["Presentation & Defense", [
        ["hs_communication","Communication",           "Information is clear and well presented both verbally and in writing."],
        ["hs_display",      "Display Board",           "The trifold display board is neat, visually clear, and well-organized."],
        ["hs_understanding","Scientific Understanding","Students demonstrate strong conceptual understanding behind their project."],
        ["hs_qa",           "Q&A Defense",             "Students confidently and accurately answer judge questions about their investigation."]]],
      ["Research, Collaboration & Compliance", [
        ["hs_teamwork",     "Originality / Teamwork",  "Reflects authentic teamwork or unique individual effort."],
        ["hs_sources",      "Source Diversity",        "Uses articles, journals, and other references for deeper investigation."],
        ["hs_citations",    "Citations",               "Clearly document and provide a variety of resources used in the research."],
        ["hs_safety",       "Safety Rules",            "Adheres strictly to all safety rules, protocols, and restrictions."]]],
    ].flatMap(([section, items]) => items.map(([id, label, desc]) =>
      ({ id, label, section, desc, max: 5, steps: [1, 2, 3, 4, 5] }))),
  },
  {
    // 2026-27 evaluation form, elementary: 8 items rated 1–5 = 40, and "committee use:
    // total × 2.5 = score out of 100". The ×2.5 is built into the STEPS (2.5 … 12.5) so every
    // total, average, ranking, the 60% minimum and the outlier check work on 100 points exactly
    // like the middle/high form — nothing downstream needs to know. The judge still taps the
    // rating 1–5 (`stepLabels`, numbers only), and `settings.factor` lets the scoring screen
    // show the paper arithmetic: "32 / 40 × 2.5 = 80 / 100".
    id: "elementary-2627",
    label: "Elementary form (2026-27) — 8 items, 40 × 2.5 = 100 points",
    desc: "8 items rated 1–5 (40 points), counted × 2.5 so results are out of 100. Strength / Next step comments and a safety-concern check. No zero: the lowest possible total is 20 of 100.",
    settings: {
      factor: 2.5,
      guide: "Judge age-appropriately: focus on the student's own work, thinking, evidence and understanding — not the cost or appearance of the project. Rate each item 1–5: 1 = just starting · 3 = getting there · 5 = shining.",
      feedback: "strength_next",
      safety: true,
    },
    criteria: () => [
      ["el_question",   "Research Question / Problem or Goal", "Clear and focused; explains what the student is trying to find out, test, solve, or improve."],
      ["el_background", "Background & Prediction / Idea",      "Shows background learning and gives a reasonable prediction, hypothesis, or design idea."],
      ["el_plan",       "Plan & Method",                       "Materials and steps are clear and logical; the test or design plan makes sense."],
      ["el_evidence",   "Evidence / Data / Testing",           "Uses observations or measurements from the student's own work and enough testing when appropriate."],
      ["el_analysis",   "Analysis & Conclusion",               "Explains results using evidence and answers the question or explains whether the design worked."],
      ["el_creativity", "Creativity & Real-World Connection",  "Shows student ideas/originality and connects the project to a useful real-world purpose."],
      ["el_display",    "Display & Organization",              "The project is neat, readable, and well organized; important information and visuals are easy to follow."],
      ["el_interview",  "Student Understanding & Interview",   "Explains the project in their own words, answers questions, and shows ownership of the work."],
    ].map(([id, label, desc]) =>
      ({ id, label, desc, max: 12.5, steps: [2.5, 5, 7.5, 10, 12.5], stepLabels: ["1", "2", "3", "4", "5"] })),
  },
  {
    // 2026-27 PreK & SPED Recognition Rubric (from the organiser, 2026-10-21): 4 criteria
    // rated 1–5 = 20. Replaces "Comments only" for those two departments. Two rules come
    // from the sheet and live in `settings`, so only this form behaves this way:
    //   ties: "share"  — tied totals share the place; places go to the three highest
    //                    DIFFERENT totals ("highest / second / third highest total score"),
    //                    so two 1sts are followed by a 2nd. No deliberation alert.
    //   ribbons        — every child gets one, from the total: 17–20 Gold, 13–16 Silver,
    //                    4–12 Bright Star. Derived on display, never stored.
    id: "prek-sped-2627",
    label: "PreK & SPED Recognition (2026-27) — 4 criteria, 20 points",
    desc: "4 criteria rated 1–5 (20 points): Curiosity · Hands-On Exploration · Sharing What They Learned · Effort and Teamwork. Every child gets a ribbon; ties share the place.",
    settings: {
      guide: "Rate each criterion 1–5 (5 = on their own · 3–4 = with a little help · 1–2 = with a lot of help). Help from an adult or a communication device never lowers a score. Score the child's effort and participation, not the materials — and never compare projects; the totals set the places.",
      commentsLabel: "Comments (optional)",
      commentsHint: "What the child noticed, tried or shared…",
      ties: "share",
      ribbons: [
        { min: 17, label: "Gold Star Scientist" },
        { min: 13, label: "Silver Star Scientist" },
        { min: 0,  label: "Bright Star Scientist" },
      ],
    },
    criteria: () => [
      ["ps_curiosity", "Curiosity",                  "5: Asks questions or points out what they noticed · 3–4: Notices something when asked · 1–2: Needs a lot of help to notice"],
      ["ps_hands_on",  "Hands-On Exploration",       "5: Tries, tests, or shows the project on their own · 3–4: Tries or shows it with a little help · 1–2: Joins in with a lot of help"],
      ["ps_sharing",   "Sharing What They Learned",  "5: Tells or shows what happened in their own way — words, gestures, pictures, or a device · 3–4: Shares one idea with some prompting · 1–2: Shares with a lot of help from an adult"],
      ["ps_effort",    "Effort and Teamwork",        "5: Works hard, takes turns, and is proud of the project · 3–4: Takes part and tries most of the time · 1–2: Takes part for a short time"],
    ].map(([id, label, desc]) => ({ id, label, desc, max: 5, steps: [1, 2, 3, 4, 5] })),
  },
];

// Rubric-level behaviour (scale guide, ×2.5 display, Strength/Next-step comments, the safety
// check) belongs to the PRESET a rubric came from, recognised by sameCriteria() — the same
// match the Setup dropdown already uses. No column stores it, so it needs no migration and a
// renamed or copied rubric keeps it. Editing the criteria' ids or maxima turns it off (the
// rubric is no longer that form); rewording labels/descriptions keeps it. → {} when none.
function rubricSettings(criteria) {
  return RUBRIC_PRESETS.find(p => p.settings && sameCriteria(p.criteria(), criteria))?.settings || {};
}
// A criterion value as the judge rated it: the 1–5 rating on a ×2.5 rubric, else the points.
function ratingOf(settings, v) {
  const f = Number(settings?.factor) || 1;
  return Math.round((Number(v) / f) * 100) / 100;
}
// The ribbon a project's average earns on a rubric with `settings.ribbons` (PreK & SPED form),
// else null. Bands are minimums, highest first, so an average of 16.5 is Silver (17 is Gold).
function ribbonFor(settings, avg) {
  if (!settings?.ribbons || avg === null || avg === undefined || avg === "") return null;
  return settings.ribbons.find(b => Number(avg) >= b.min)?.label || null;
}

// ── Unsubmitted scoring drafts (2026-10-21) ──
// Every tap on the scoring screen is kept on the device until Submit succeeds or is queued,
// so leaving the screen, a refresh or a dead battery never loses a half-scored project (a
// 7-minute round leaves no time to re-enter 20 items). Keyed `${judgeId}_${projectId}`, like
// scores. Not a score: it never syncs, never counts, and the judge can discard it.
const DRAFTS_KEY = "sf_score_drafts";
function readDrafts() {
  try { const d = JSON.parse(localStorage.getItem(DRAFTS_KEY) || "{}"); return d && typeof d === "object" ? d : {}; }
  catch { return {}; }
}
function writeDraft(key, draft) {
  try {
    const all = readDrafts();
    // Stamped here, at module level, so no Date.now() runs inside App (rule 37 purity baseline).
    if (draft) all[key] = { ...draft, ts: Date.now() }; else delete all[key];
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(all));
  } catch { /* storage full / private mode — the draft is a convenience, never the score */ }
}

// ── No-show projects (2026-11-22, rule 87) ──
// app_settings.no_show_projects = { [projectId]: markedAtISO }. Admin-written (RLS), read by
// every device and pushed live, so all judges' tablets skip the project at once. A MARK, never a
// score: nothing in scores changes, and a project that has any score is judged — the score wins.
function parseNoShows(raw) {
  try {
    const v = JSON.parse(raw || "{}");
    if (Array.isArray(v)) return Object.fromEntries(v.filter(x => typeof x === "string" && x).map(x => [x, ""]));
    if (!v || typeof v !== "object") return {};
    return Object.fromEntries(Object.entries(v).filter(([k]) => typeof k === "string" && k).map(([k, t]) => [k, typeof t === "string" ? t : ""]));
  } catch { return {}; }
}
// Module level so no Date runs inside App (rule 37 purity baseline).
function nowIso() { return new Date().toISOString(); }

// ── The offline score queue (sf_offline_queue) — 2026-11 (FIXES_2026-11.md F2) ──
// Every read and write goes through these two, so a corrupt value or a full / blocked storage
// can never THROW in the middle of a save: readQueue() treats anything unreadable as empty,
// writeQueue() reports failure instead of throwing, and the caller decides what to tell the
// judge. Before this, a storage error after the draft was deleted lost the score and left
// Submit stuck on "Saving…" for the rest of the session.
const QUEUE_KEY = "sf_offline_queue";
function readQueue() {
  try { const q = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]"); return Array.isArray(q) ? q : []; }
  catch { return []; }
}
function writeQueue(q) {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); return true; }
  catch { return false; }
}
// A score save that has not answered in this long counts as failed and is queued, so a judge is
// never left on "Saving…" by a request that hangs on weak venue Wi-Fi (supabase-js has no
// timeout of its own). The request may still land later — harmless: the queued copy upserts the
// same values. Resolves to the supabase-style { error } shape so callers need no special case.
const SAVE_TIMEOUT_MS = 15000;
function withTimeout(promise, ms) {
  let timer;
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => resolve({ error: { code: "TIMEOUT", message: `no answer from the server in ${Math.round(ms / 1000)} s` } }), ms);
  });
  return Promise.race([Promise.resolve(promise), deadline]).then(r => { clearTimeout(timer); return r; },
    e => { clearTimeout(timer); return { error: { code: "FETCH_FAILED", message: String(e?.message || e) } }; });
}
// Every queued score carries its own revision id (2026-11, F3). The flush used to acknowledge
// items by judge + project, so a re-score queued WHILE a flush was uploading the older copy was
// deleted without ever being sent. Items queued by an older build have no `rev`; they get a
// stable one from their key + time.
function newRev() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
// Order of DIRECT score saves on this page (a counter, not the clock — no Date.now() in App,
// rule 37). runOfflineFlush() compares it to tell whether a direct save finished while an older
// queued copy of the same score was still in flight.
let directSaveSeq = 0;
function nextDirectSaveSeq() { directSaveSeq += 1; return directSaveSeq; }
function lastDirectSaveSeq() { return directSaveSeq; }
// Time stamp for a score write, made at module level so no Date runs inside App (rule 37).
function isoNow() { return new Date().toISOString(); }
// A history entry for the scoring screen, so Android Back / an iOS swipe closes the form instead
// of leaving the app (F13 / U4). Module level: try/catch is not allowed inside App (rule 37).
function pushScoringState() {
  try { window.history.pushState({ sfScoring: true }, ""); } catch { /* older browsers: Back just leaves */ }
}
// Is this share_links row a live results link right now? (not revoked is checked by the query)
function shareRowLive(row) {
  if (!row) return false;
  const expiryMs = { "1h": 3600000, "24h": 86400000, "7d": 604800000, never: Infinity }[row.expiry] ?? 0;
  const createdMs = row.created_at ? new Date(row.created_at).getTime() : 0;
  return row.expiry === "never" || (Date.now() - createdMs) < expiryMs;
}
function queueRev(item) { return item?.rev || `${item?.data?.judge_id}_${item?.data?.project_id}@${item?.ts || 0}`; }
// While anything is queued, try again this often (and whenever the screen comes back). Before
// 2026-11 the only automatic retry was the browser's "online" event — a score queued because the
// SERVER failed (or a captive portal) waited for someone to press Sync Now.
const QUEUE_RETRY_MS = 20000;
// Scores that were still on a device when its judge was removed or the event was reset. They
// can no longer be sent (the judge row is gone), but they are never silently deleted (rule 57):
// they are kept here and their numbers are written to the IT log (UNSENT_SCORES_KEPT).
const UNSENT_KEY = "sf_unsent_scores";
function keepUnsentScores(items) {
  try {
    const prev = JSON.parse(localStorage.getItem(UNSENT_KEY) || "[]");
    localStorage.setItem(UNSENT_KEY, JSON.stringify([...(Array.isArray(prev) ? prev : []), ...items]));
    return true;
  } catch { return false; }
}
// ── Per-judge secret (migration 2026-11a — FIXES_2026-11.md F1) ──
// register_judge_secure() hands the device that signs in a random secret; every judge write
// (score, validation, revise, deliberation note) sends it, and the server checks it. Without it
// anyone holding the public anon key could write ANY judge's scores. Kept per judge id, so two
// judges who share a tablet never mix them up; a device transfer issues a new one and the old
// device's stops working. Nothing else is stored with it.
const SECRETS_KEY = "sf_judge_secrets";
function readSecrets() {
  try { const v = JSON.parse(localStorage.getItem(SECRETS_KEY) || "{}"); return v && typeof v === "object" ? v : {}; }
  catch { return {}; }
}
function judgeSecret(judgeId) { return judgeId ? readSecrets()[judgeId] || null : null; }
function setJudgeSecret(judgeId, secret) {
  try {
    const all = readSecrets();
    if (secret) all[judgeId] = secret; else delete all[judgeId];
    localStorage.setItem(SECRETS_KEY, JSON.stringify(all));
  } catch { /* storage blocked: the next write falls back and the server refuses it — visible */ }
}
// A random id for this device (sent with sign-in; migration 2026-11b counts wrong invite codes
// per device instead of per school).
const DEVICE_KEY = "sf_device_id";
function deviceId() {
  try {
    let d = localStorage.getItem(DEVICE_KEY);
    if (!d) { d = newRev() + newRev(); localStorage.setItem(DEVICE_KEY, d); }
    return d;
  } catch { return null; }
}
// Drafts of ONE judge (keys `${judgeId}_${projectId}`); other judges' drafts on the device stay.
function dropDraftsOf(judgeId) {
  try {
    const all = readDrafts();
    Object.keys(all).forEach(k => { if (k.startsWith(`${judgeId}_`)) delete all[k]; });
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(all));
  } catch { /* drafts are a convenience, never the score */ }
}

// A rubric row is usable only if every criterion has an id and at least one step.
// rubrics.criteria defaults to '[]' — an empty or malformed rubric would give judges a
// scoring form with nothing on it (or crash the app).
function validCriteria(c) {
  return Array.isArray(c) && c.length > 0 && c.every(x => x && x.id && Array.isArray(x.steps) && x.steps.length);
}
// Roster rows [{ number, department_id }] → { [number]: [deptId…] }. A loop, not a callback (rule 37).
function rosterToMap(list) {
  const out = {};
  for (const r of list || []) out[r.number] = [...(out[r.number] || []), r.department_id];
  return out;
}
// [1, 2, 3, 5, 8] → "1–3, 5, 8"
function compressNums(nums) {
  const sorted = [...new Set(nums)].sort((a, b) => a - b);
  const parts = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(j > i ? `${sorted[i]}–${sorted[j]}` : String(sorted[i]));
    i = j + 1;
  }
  return parts.join(", ");
}
// True when two criteria lists score the same way (same ids, order and maximums). Used to
// hide a preset from the department dropdown once the school already has it — even if
// they renamed it.
function sameCriteria(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length
    && a.every((c, i) => c.id === b[i].id && Number(c.max) === Number(b[i].max));
}
// Every criterion across several rubrics, first occurrence wins (CSV columns when
// departments use different rubrics). A loop, not a callback — rule 37.
function unionCriteria(lists) {
  const seen = new Set(); const out = [];
  for (const list of lists) for (const c of list || []) {
    if (seen.has(c.id)) continue;
    seen.add(c.id); out.push(c);
  }
  return out;
}

// True when a criterion's stepLabels can be trusted to line up with its steps.
// Anything else (an admin edited the steps, a hand-written rubric) falls back to
// showing the point value, which is always correct.
function stepLabel(r, v, i) {
  const ls = r?.stepLabels;
  return Array.isArray(ls) && ls.length === r.steps?.length ? ls[i] : null;
}

// (DEFAULT_PROJECTS seed array removed 2026-09 — unused dead code since projects
//  have been loaded exclusively from the per-school `projects` table.)

const MEDALS = ["🥇","🥈","🥉"];

const RECOMMENDATIONS = ["Recommend for Award","Strong Contender","Good Work","Needs Improvement"];
// Rough minutes a judge spends on one project, used only for the "about N hours" hints in
// Setup → Judges. It comes from the 2026-27 estimate that 31 projects is roughly a 3-hour
// session. It is a planning aid, never a limit, and nothing in the scoring maths reads it.
const MIN_PER_PROJECT = 6;
function judgeTimeText(nProjects) {
  const m = Math.round((Number(nProjects) || 0) * MIN_PER_PROJECT);
  if (m <= 0) return "—";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
const AWARD_OPTIONS   = ["1st Place","2nd Place","3rd Place","Honorable Mention","Best in Category","No Award","Pending"];
// The three the "minimum score to place" rule governs (rule 72). Honorable Mention and Best in
// Category are deliberately NOT here — they are the admin's to give at any score.
const PLACE_AWARDS    = ["1st Place","2nd Place","3rd Place"];

// ── DEPARTMENTS ──────────────────────────────────────────────
// Departments are per-school rows in the `departments` table, fully editable in
// the admin Setup tab (add / rename / reorder / delete / max judges). The lists
// below are only STARTING POINTS offered to a school that has not set its own —
// never treat them as the set of departments that exists (CLAUDE.md rule 11a).
// DEPT_PRESETS[0] is what a brand-new school is seeded with.
const DEPT_PRESETS = [
  { id: "levels", label: "Elementary / Middle / High",
    desc: "Three school levels. The classic setup and what new schools start with.",
    depts: [
      { name: "Elementary",    code: "Elem" },
      { name: "Middle School", code: "JHS"  },
      { name: "High School",   code: "SHS"  },
    ] },
  { id: "bands", label: "Grade bands (PreK–12)",
    desc: "Five grade bands. Each one is judged and awarded on its own.",
    depts: [
      { name: "PreK",  code: "PK"   },
      { name: "K-2",   code: "K2"   },
      { name: "3-5",   code: "G35"  },
      { name: "6-8",   code: "G68"  },
      { name: "9-12",  code: "G912" },
    ] },
  { id: "bands-sped", label: "Grade bands + SPED",
    desc: "The five grade bands plus a separate SPED division.",
    depts: [
      { name: "PreK",  code: "PK"   },
      { name: "K-2",   code: "K2"   },
      { name: "3-5",   code: "G35"  },
      { name: "6-8",   code: "G68"  },
      { name: "9-12",  code: "G912" },
      { name: "SPED",  code: "SPED" },
    ] },
  // K-5 as ONE elementary band (instead of K-2 + 3-5). Appended, never inserted at 0:
  // DEPT_PRESETS[0] seeds every new school. The label must not contain "Grade bands + SPED"
  // (that preset is found by name in Setup and in tests). Names it shares with the other
  // presets (PreK, 6-8, 9-12, SPED) keep the same codes, so applying it on top of them
  // adds only K-5.
  { id: "bands-k5-sped", label: "PreK · K-5 · 6-8 · 9-12 · SPED",
    desc: "Four grade bands with K-5 as one elementary band, plus a separate SPED division.",
    depts: [
      { name: "PreK",  code: "PK"   },
      { name: "K-5",   code: "K5"   },
      { name: "6-8",   code: "G68"  },
      { name: "9-12",  code: "G912" },
      { name: "SPED",  code: "SPED" },
    ] },
  { id: "single", label: "One department",
    desc: "A single pool — every judge sees every project.",
    depts: [{ name: "All Projects", code: "ALL" }] },
];
const DEFAULT_DEPARTMENTS = DEPT_PRESETS[0].depts.map((d, i) =>
  ({ id: null, name: d.name, code: d.code, max_judges: 5, ord: i }));

// ── PROJECT CATEGORIES ───────────────────────────────────────
// Categories are per-school rows in the `categories` table (migration 2026-10e),
// editable in the admin Setup tab. A robotics fair defines its own; nothing here
// is shared between schools.
// This list is ONLY the fallback: it is used before the table has loaded, and if
// migration 2026-10e has not been run yet (logged as CATEGORIES_TABLE_MISSING).
// It is also what "Reset to default" and ensureSeedData() seed.
// The six are the ones printed on the 2026-27 participation form. "Not sure yet"
// on the paper form is deliberately NOT a category — the admin must pick a real
// one before a scanned project can be saved. A project saved under a category
// that is later deleted keeps its text and still displays (there is no FK).
const DEFAULT_CATEGORIES = [
  { name: "Life Science",                       code: "LS"  },
  { name: "Earth & Environmental Science",      code: "EES" },
  { name: "Chemistry & Material Science",       code: "CMS" },
  { name: "Physics, Math & Astronomy",          code: "PMA" },
  { name: "Engineering, Robotics & Technology", code: "ERT" },
  { name: "Energy, Sustainability & Design",    code: "ESD" },
];

// ── PROJECT CODES ("PK-LS-001") ─────────────────────────────
// A project's code is DERIVED, never stored: format template + the department's code +
// the category's code + the project number. Renaming a code or changing the format
// updates every project everywhere at once, and nothing can drift out of date.
// The template is app_settings.project_code_format (anon-readable, admin-write).
const DEFAULT_CODE_FORMAT = "{DEPT}-{CAT}-{NUM}";
const CODE_TOKENS = ["DEPT", "CAT", "NUM", "GRADE"];
// "" when valid, else a message for the admin. {NUM} is required: it is the only part
// that is unique per project, so without it two projects could share a code.
function validateCodeFormat(fmt) {
  const f = String(fmt || "").trim();
  if (!f) return "Enter a format.";
  if (f.length > 40) return "Keep the format to 40 characters or fewer.";
  if (!f.includes("{NUM}")) return "The format must include {NUM} — it is what makes every code unique.";
  const bad = (f.match(/\{[^}]*\}/g) || []).find(t => !CODE_TOKENS.includes(t.slice(1, -1)));
  if (bad) return `Unknown part ${bad}. Use ${CODE_TOKENS.map(t => `{${t}}`).join(", ")}.`;
  if (/[{}]/.test(f.replace(/\{(DEPT|CAT|NUM|GRADE)\}/g, ""))) return "Every { needs a matching }.";
  if (!/^[A-Za-z0-9 {}._/#-]+$/.test(f)) return "Use letters, numbers, spaces and - _ . / # only.";
  return "";
}
// Fills the template. A missing part (a project with no department yet) leaves no gap:
// "PK--001" → "PK-001", "-LS-001" → "LS-001".
function formatProjectCode(fmt, parts) {
  return String(fmt || DEFAULT_CODE_FORMAT)
    .replace(/\{(DEPT|CAT|NUM|GRADE)\}/g, (_, k) => parts[k] || "")
    .replace(/([-_./ #])[-_./ #]+/g, "$1")
    .replace(/^[-_./ #]+|[-_./ #]+$/g, "");
}

// ── REGISTRATION FORM CONSTANTS ──────────────────────────────
// TODO (Phase 1, next change): DIVISIONS/DIV_CODES still duplicate what the
// `departments` table now holds, and `departments.code` exists for exactly this.
// Unifying them also lets submit_registration() set a project's department.
const DIVISIONS     = ["Elementary", "Junior High School", "Senior High School"];
const DIV_CODES     = { "Elementary": "Elem", "Junior High School": "JHS", "Senior High School": "SHS" };

// ── ADMIN HELP & FAQ (admin "Help & FAQ" tab) ───────────────────────────────
// ⚠️ KEEP THIS CURRENT. Any change that affects what admins or judges see or do must update
// this text, ADMIN_HELP_UPDATED, AdminInstructions.md and JudgeInstructions.md in the SAME
// commit (CLAUDE.md rule 56). Plain strings only — rendered as text, never as HTML.
const ADMIN_HELP_UPDATED = "2026-12-11";
const ADMIN_HELP = [
  { title: "How this system works", icon: "🧭", items: [
    "Your fair lives at qritiko.com/s/your-school. Share only that link — never another address (judges' unsynced scores are tied to the address they used).",
    "Everything is saved to a secure online database the moment you press Save or a judge presses Submit. App updates never erase your data.",
    "The flow: set up → add projects → judges sign in → judges score → judges validate → (deliberation if there is a tie) → you confirm the places on the Awards tab → you finalize → you share the results link and print the awards list.",
    "Each judge number covers one or more departments (Setup → Judges). A judge scores the projects of those departments only — all of them, or an even share when a department is set to 'N judges per project'.",
    "A department can be set to 'Comments only' (Setup tab) — judges there give a commendation instead of scores, nothing is ranked, and everyone is shown as a winner. Everything below about scores, ties and leaderboards applies only to scored departments.",
    "Totals are always calculated with the CURRENT form (rubric). The 2026-27 forms are out of 100 (K-5, 6-8, 9-12) and 20 (PreK & SPED); they rate 1–5 with no zero, so the lowest possible total is 20 of 100 (4 of 20). Only the older 42-point rubric has special rules (grades below 5 skip Abstract; grades 5 and up cannot get a 0).",
    "Step-by-step pictures: Help → 📘 Admin step-by-step for you, and 🧑‍⚖️ Judge guide — the same guide judges open with ❓ How to judge on their tablets (print it for the briefing).",
    "Score outliers in the Alerts tab are judges more than about a fifth of a project's total away from its average — so the alert means the same thing on a 42-point and a 100-point rubric.",
    "Rankings, ties and the public results are per department — projects in different departments never compete.",
    "Student names are visible only to signed-in admins of your school. Judges and the public results page never see them.",
  ]},
  { title: "Before the event — checklist", icon: "✅", items: [
    "Remember your Admin PIN (4–8 digits). It cannot be recovered, only changed (Overview → Admin PIN). 5 wrong tries lock PIN entry for 5 minutes, and after that each further wrong try locks it again until the right PIN is entered.",
    "Setup tab: set your departments first — add, rename or reorder them, or start from a preset (school levels, PreK–12 grade bands, grade bands + SPED, or PreK · K-5 · 6-8 · 9-12 · SPED).",
    "Setup tab → Judges: tick the departments each judge number covers (one judge can cover several departments; a department can use any numbers, e.g. 1, 2, 5, 8). Judges type only their number and the invite code. Add a private name per number if you like — only admins see it.",
    "Big department and no judging schedule? Under its column choose '3 judges per project' — each project is then scored by 3 judges and the app shares the projects out evenly, instead of every judge scoring every project. (With a schedule, the schedule decides.)",
    "Setup tab: check your project categories. They are yours alone — rename them, delete the ones you don't use, or add your own (a robotics fair can replace all six).",
    "Setup tab → School year: check it shows the right year (e.g. SY 2026-2027).",
    "Setup tab → Judges → Suggested setup: type how many judges are coming, press Apply, check the grid, Save judges. Watch the About column — nobody should be far above the others. (Skip this if you use a judging schedule — the schedule sets the grid.)",
    "Using a timed judging schedule? Setup → 📅 Judging schedule → ⬆ Import schedule (CSV) → check the review → Save schedule. Then import the booth numbers, print the judge sheets and the booth visit times, and do the dry run with it.",
    "Setup tab → Minimum score to place: decide whether a weak project may still take 1st/2nd/3rd. Leave it at 0 for no rule (the top three always place). Set it BEFORE judging and tell the judges.",
    "Setup tab → School branding: upload your school logo (and, if you like, your fair poster). Without a logo your pages show your school's initials.",
    "Setup → Departments: pick each department's form BEFORE the first judge scores — it locks once that department has scores. The 2026-27 forms are built in: Elementary form (K-5), Middle & High School form (6-8 and 9-12), PreK & SPED Recognition (PreK and SPED). Older presets are in the same list, and the Rubric tab edits any of them.",
    "A department that should get comments instead of scores can be set to 'Comments only' (Setup tab) — also only before it has scores.",
    "Projects tab: add every project (📷 Scan forms or + Add Project) and give each one a department — a project with no department is scored by nobody. With a judging schedule, add projects BEFORE you import it (a project missing from the schedule is visited by nobody).",
    "Lock (🔒) projects whose details are final, so they cannot be edited or deleted by accident.",
    "Once booths and codes are settled: Projects tab → 🏷️ Booth code cards → 🖨 Print, one card per booth. If a project changes afterwards the tab tells you which cards to reprint.",
    "The day before: ⬇ Download Projects CSV and 🖨 Export Project List PDF (print one), and print a few blank paper score sheets in case the app is unavailable. See Data safety → 'What is the event-day backup plan?'.",
    "Dry run: on a spare tablet sign in as judge number 1, score one project, check it on Overview, then remove that judge on the Judges tab (or Reset All Data).",
    "Put Qritiko on each tablet's home screen BEFORE judges sign in: open your school link and tap 📲 Install app (top right). Android tablets and Chromebooks show their own Install box; an iPad shows the steps (Share ⬆ → Add to Home Screen → Add). The icon opens your school's page and updates itself. On an iPad the Home Screen app keeps its own sign-in, separate from Safari — so install first, sign in from the icon, and use only the icon from then on. Then check each tablet's start page: the line under the Judge and Admin cards should say ✓ App up to date (if not, tap ⟳ Update now).",
    "Give each judge: the school link, the invite code and their judge number — all three are on the Overview tab. They do not choose a department; their number decides it. Have them sign in at the briefing, and show them ❓ How to judge (or hand out the printed judge guide).",
  ]},
  { title: "Do", icon: "👍", items: [
    "Back up halfway through judging and again right after you lock judging: Score Export → 💾 Save Score Backup, then ⬇ CSV on that backup's row, and ⬇ Download Judge Scores CSV. The saved backup alone lives in the same database — the downloaded files are your real copy.",
    "Check every scanned card against its photo — amber boxes are where the AI was unsure.",
    "Keep the paper participation forms as the original record.",
    "Lock judging (sidebar → Lock Judging) when scoring time is over.",
    "Ask judges to stay on Wi-Fi when possible and press Sync Now if they see an offline warning.",
    "Keep the Alerts tab open on event day: it shows scores stuck on a judge's tablet, projects nobody will score, departments with no judge, progress per department, idle judges and score outliers — all on one screen.",
  ]},
  { title: "Don't", icon: "⛔", items: [
    "Don't change the rubric after judging starts. Removing or adding a criterion, or changing its points, changes every total and ranking. (Renaming or rewording is safe.) The app asks you to confirm and offers a backup first.",
    "Don't delete a project that has scores — its scores are deleted with it. Lock it instead.",
    "Don't use Reset All Data during the event. It removes all judges, scores, validations, awards and the share link (projects, departments and the rubric stay).",
    "Don't post the invite code or the Admin PIN publicly. 5 wrong invite codes lock that tablet for 5 minutes, and 30 wrong codes across the school lock sign-in for everyone for 5 minutes.",
    "Don't share exports that contain student names (Projects CSV, Project List PDF, registrations) outside your staff.",
    "Don't open the app on any address other than qritiko.com.",
  ]},
  { title: "Departments & categories (Setup tab)", icon: "⚙️", faq: [
    ["What is a department?", "One judging pool. The judges whose numbers cover it score its projects (all of them, or an even share with 'N judges per project'). Results, ties and awards are worked out inside each department — projects in different departments never compete. Use whatever fits your fair: school levels, grade bands (PreK, K-2, 3-5, 6-8, 9-12), a SPED division, or a single pool."],
    ["How do I change my departments?", "Setup tab → Departments. Add one, ✏️ rename it, ↑↓ reorder, or 🗑 delete it. Or press a preset to add a whole set at once — a preset only ADDS what you don't have, it never deletes."],
    ["Why won't it let me delete a department?", "Because projects or judges are still in it. Deleting it would leave them unassigned, and an unassigned project is scored by nobody. Move them to another department first (Projects tab → edit → Department), then delete."],
    ["Can a department be judged without scores?", "Yes. Setup tab → set that department to 'Comments only'. Judges there give a commendation (from a list, or in their own words) and an optional comment instead of the rubric. Nothing is scored, ranked or compared, and on the results page every project in it is shown as a winner. (The 2026-27 fair scores PreK and SPED on the PreK & SPED Recognition form instead — see The rubric.)"],
    ["Can I change a department to Comments only after judging has started?", "No — the app blocks it. The scores already given would stop counting but stay in the database. Decide before the first judge signs in."],
    ["Is it safe to rename a department?", "Yes. Projects, judges and scores stay attached — only the label changes."],
    ["Can I use my own project categories?", "Yes. Setup tab → Project Categories. They belong to your school only; no other school sees your list. Add, rename, reorder or delete freely — a robotics fair can replace all six."],
    ["What happens to projects if I DELETE a category?", "Nothing is lost. A project keeps the category text it was saved with; only the choice disappears from the dropdowns. It shows as \"(old category)\" when you edit it, and you can pick a new one."],
    ["What happens to projects if I RENAME a category?", "⚠️ The projects already saved DO NOT follow it. The new name appears in every dropdown from then on, but existing projects keep the OLD text and show as \"(old category)\" when you edit them. If you only rename, you end up with one category under two names — and if that department awards by category, the old and new names become TWO award groups, each handing out its own 1st, 2nd and 3rd. After renaming, move the existing projects over: open each one (Projects tab → Edit) and pick the new category, or ask your technical contact to update them all in one go. Check Setup → Project Categories afterwards; a category whose count looks too low is the giveaway."],
    ["Does renaming a category change my project codes?", "Only if you also change the Code box. The code — not the name — builds each project code (G68-LS-014), so renaming \"Life Science\" to \"Life, Health & Behavior\" while leaving the code as LS keeps every code exactly the same, and printed judge sheets and booth lists stay valid. If you blank the Code box the app makes a new one from the new name (LHB), and every project code in that category changes — reprint everything."],
    ["What is the little Code for?", "It builds each project's code, like G68-LS-014 (department code · category code · number) — see Project codes. A category's code is also used in student registration numbers (JHS-LS-001). Leave it blank and the app makes one from the name."],
    ["I changed a category — do I need to tell the form scanner?", "No list to sync — 📷 Scan forms reads your current categories every time. But it only accepts an EXACT match: if your paper forms still print the old name, those scans come back with the category blank for you to choose. Either reprint the forms or expect to pick that category by hand."],
    ["I renamed a category — is my downloaded Projects CSV still good?", "Not as a restore. The file still holds the OLD category text, and ⬆ Import keeps a category it does not recognise exactly as written — so restoring that backup would put the old name back on those projects. Download a fresh ⬇ Projects CSV after any category rename, especially if you keep one as your event-day fallback."],
  ]},
  { title: "Project codes", icon: "🏷️", faq: [
    ["What is a project code?", "A label for each project built from its department code, category code and number — e.g. PK-LS-001 for PreK · Life, Health & Behavior (code LS) · project 001. Judges, results, printouts and every CSV show it."],
    ["Where do the codes come from?", "Setup → Departments and Project categories: each row's ✏️ edits its Code (e.g. PK, LS). Change a code and every project in it gets the new code straight away — nothing is stored per project."],
    ["Can we use our own format?", "Yes. Setup → Project codes. Combine {DEPT}, {CAT}, {NUM} and {GRADE} with your own text, e.g. SF26/{DEPT}/{NUM} → SF26/PK/001. The examples underneath update as you type. {NUM} is required so every code stays unique. Reset puts back {DEPT}-{CAT}-{NUM}."],
    ["It says some projects share a code.", "Two projects have the same number in the same department and category. Give one of them a new number on the Projects tab."],
    ["A project's code has no department part.", "The project has no department yet (e.g. a student registration). Give it one on the Projects tab and the code completes itself."],
    ["How do I print a code card for each booth?", "Projects tab → 🏷️ Booth code cards. Pick a department (or All departments), tick or untick 'Student & adviser names', and press 🖨 Print. Each card shows the school, the project code in large letters, the title, category and grade (plus the booth number when it has one), two cards per Letter page with a dashed cut line. Print at 100% scale, portrait. When they come out of the printer press '✓ Yes, they printed' — only then does the app count them as printed."],
    ["Will the cards stay right if a project changes?", "The cards are always made from the project list as it is at that moment, so a fresh print is never out of date. Paper cannot change itself, though, so the app remembers what you printed. If a project's code (its department, category or number — or a department/category Code or the code format in Setup), title, grade, booth or students change after printing, the Projects tab shows an amber 'printed code card no longer matches' note and lists each card with what changed, e.g. 'code K5-PMA-051 → K5-ERT-051'. Choose 'Only changed & new' and print just those, then throw the old cards away. A card for a removed project is listed too, to throw away."],
    ["I pressed Print but the cards did not come out.", "Press 'Not printed' — nothing is recorded, and the next print still includes those cards. If the print page never opened at all, the browser blocked the pop-up: allow pop-ups for this site and press Print again."],
    ["Do the cards show student names?", "Only if 'Student & adviser names' is ticked (it is by default, like the sample cards). Those cards are for the booths on the day — do not post them online. The app's record of what was printed holds codes, titles and dates only, never names."],
  ]},
  { title: "School year, logo & poster", icon: "🎨", faq: [
    ["Where do I add our school logo?", "Setup → School branding → ⬆ Upload logo. Pick a PNG, JPG or WebP (square works best; a transparent background is fine), check the preview, then press ✓ Save logo. It appears on your landing page, the student registration form, the public results, the public project list and the printed project list."],
    ["What is the fair poster for?", "Optional decoration for your fair. It shows below the Judge / Admin buttons on your landing page and on the registration and results pages — never on judges' scoring screens. It is never cropped or stretched. You must describe it in a few words: screen readers read that out instead of the picture."],
    ["We have no logo. What do visitors see?", "A circle with your school's initials. Never another school's logo."],
    ["How do I change or remove them?", "Replace logo / Replace poster picks a new image (the old one is deleted after the new one is saved). Remove asks first, then takes it off every page. Edit description changes only the poster's description. Removing cannot be undone — you would upload the image again."],
    ["Do I need to make the image small first?", "No. Big photos are shrunk in your browser before upload (logo to 512 px, poster to 1600 px). iPhone HEIC photos can't be used — take a screenshot or export as JPG first. SVG files are not accepted."],
    ["It says 'NOT saved'.", "Nothing changed — your old logo/poster is still showing. Usually the connection dropped or your sign-in expired: sign in again on your school's own address and press Save again. If it says a database update is needed, tell your technical contact (migration 2026-10l)."],
    ["How do I change the school year?", "Setup → School year → ✏️ Change, type e.g. 2026-2027, Save. It appears on the registration form, the students' confirmation email, the dashboard and the default title of your public results. Leave it empty to follow the calendar — a new school year starts in August. A results link you already created keeps the title it was made with; change the title on the Share tab and generate a new link."],
    ["Does it change the app icon on judges' tablets?", "No. The browser tab and installed-app icon are the Qritiko mark for every school — one address serves every school, so it can't be one school's logo."],
  ]},
  { title: "The rubric", icon: "📐", faq: [
    ["Can departments use different rubrics?", "Yes. Each department picks its own in Setup → Departments (the dropdown on each row): one of 'Your rubrics', a built-in preset under 'Add from a preset' (picking it adds it to your rubrics and assigns it in one step), or 'Comments only'. Judges automatically get the rubric of the department each project is in — e.g. K-5 on the Elementary form, 6-8 and 9-12 on the Middle & High School form, PreK and SPED on the PreK & SPED form."],
    ["Where are the 2026-27 evaluation forms?", "In each department's dropdown in Setup, under 'Add from a preset': 'Middle & High School form (2026-27)' (20 items, 100 points), 'Elementary form (2026-27)' (8 items, 40 × 2.5 = 100 points) and 'PreK & SPED Recognition (2026-27)' (4 criteria, 20 points). Picking one adds it to your rubrics and assigns it in one step; choose the same middle/high form for 6-8 and 9-12, and the PreK & SPED form for both PreK and SPED (switching a 'Comments only' department to it is allowed until it has scores). Set them BEFORE the first judge scores — a department's rubric locks once it has scores."],
    ["How does the elementary form get to 100?", "Exactly like the paper form: judges rate 8 items 1–5 (40 points) and the committee multiplies by 2.5. The app does the × 2.5 for you — each button shows the rating (1–5) with its points underneath (3 = 7.5 pts), and the total shows the working, e.g. 'Ratings 32 / 40 × 2.5 = 80 / 100'. Results, rankings and the minimum to place are all out of 100, like middle and high school. The judge-scores CSV has both the 'Total' (out of 100) and the 'Ratings' (out of 40)."],
    ["What are the elementary comment boxes and the safety question?", "The elementary form asks each judge for a Strength (what the student did well), a Next step (one helpful suggestion) and 'Safety / rule concern? No / Yes'. When a judge picks Yes, a red card appears at the top of Alerts straight away — project code, title, which judge and their comments — and the activity log records it. It clears when that judge re-submits the project with No. Comments are never shown to the public."],
    ["Where are the older 100-point rubrics?", "Still in the same dropdown: 'Cibecue / ISEF-style' (5 sections) and 'Detailed form — 20 items'. Once added they move to 'Your rubrics' and can be edited in the Rubric tab."],
    ["How do I add a rubric or write my own?", "Rubric tab → ＋ New rubric. Give it a name and start blank (write your own criteria), from a preset, or as a copy of the one on screen. Then choose it for a department in Setup."],
    ["Which rubrics are built in?", "Six presets: the three 2026-27 forms — 'PreK & SPED Recognition' (4 criteria rated 1–5 = 20), 'Middle & High School form' (20 items rated 1–5 in five sections: Project Overview 15 · Scientific Inquiry 25 · Data & Conclusion 20 · Presentation & Defense 20 · Research & Compliance 20) and 'Elementary form' (8 items rated 1–5, × 2.5 = 100) — plus 'Northeast AZ Regional' (10 criteria, 42 points), 'Cibecue / ISEF-style' (5 sections, 100 points) and 'Detailed form — 20 items' (100 points)."],
    ["What is the default rubric?", "The one every scored department uses until you pick another for it. Rubric tab → choose a rubric → ★ Make default. It is refused while a department that follows the default already has scores — pick that department's rubric explicitly first."],
    ["Can I change a department's rubric after judging started?", "No — once a department has scores its rubric (and comment-only setting) is locked, because those scores would suddenly count against a different rubric. Remove the scores first (Reset All Data, or remove the judges who gave them)."],
    ["Can I delete a rubric?", "Yes, if no department uses it and it is not the default. The Rubric tab shows 'Used by: …' for each one."],
    ["What do judges see on the scoring screen?", "The project code in large type (to match the booth sign), the scale for that form at the top (e.g. '1 = Needs Improvement … 5 = Excellent'), then one row of buttons per item. On the 2026-27 forms the buttons are the numbers 1–5, like circling on paper; the middle/high form shows its five section headings. The total adds itself up. Judges never do arithmetic."],
    ["A judge left the scoring screen before submitting — is it lost?", "No. Every tap is kept on that tablet until the score is submitted, even through a refresh or a restart. The project shows '✎ Draft — not submitted' in their list; opening it brings the answers back with a note, and 'Discard draft' starts over. A draft is never a score: it does not count and is not sent until the judge presses Submit."],
    ["Why is the lowest score 20 and not 0?", "The paper form's scale starts at 1 (Needs improvement), so there is no zero to give. On every 1–5 form the lowest possible total is 20 of 100 (4 of 20 on the PreK & SPED form). That is expected, not a bug."],
    ["What happens to scores already given if I edit a rubric?", "Totals are recalculated with the edited rubric for every department that uses it, so rankings change. The app shows exactly what changes and offers a backup before saving. Finish your rubrics before judging starts."],
  ]},
  { title: "Suggested judge setup", icon: "💡", faq: [
    ["What is the Suggested setup box?", "Setup → Judges, under the grid. Type how many judges are coming and how many scores you want on each project, and it works out how to split them: how many judges per department, how many projects each one reviews, and roughly how long that takes. Press 'Apply to the grid' to tick the boxes, check it, then press Save judges. Nothing is saved until you do."],
    ["Why does it give each judge only ONE scored department?", "Because 'N judges per project' shares the work inside a department but is blind across them. A judge ticked into three departments collects three separate shares — that is how one judge ends up with four times another's load. One department each also means nobody has to switch between two different rubrics halfway through."],
    ["How does it decide the numbers?", "Every scored department first gets the minimum it needs (one judge per score you asked for), then each spare judge goes to whichever department is busiest per judge. Comment-only departments are too small to split, so they ride along with the lightest group. It is plain arithmetic — projects x scores / judges — not a guess."],
    ["It says I need more judges.", "You asked for more scores per project than you have judges to give. Three scored departments at 3 scores each need at least 9 judges. Either lower the scores per project or bring more judges."],
    ["Where do I see how long judging will take?", "The grid's Projects and About columns show each judge's load and a rough time, and the blue summary line gives the range and the busiest judge. It assumes about 6 minutes a project — a planning guide, not a limit. Comment-only reviews are quicker; a 20-item rubric is slower."],
    ["Can I ignore the suggestion?", "Yes, completely. Tick the grid however you like — it is only a starting point. Apply never saves on its own."],
  ]},
  { title: "Awards (1st, 2nd, 3rd)", icon: "🏅", faq: [
    ["Who competes with whom?", "By default everyone in a DEPARTMENT competes for its 1st, 2nd and 3rd. Per category gives every category inside that department its own 1st–3rd (e.g. K-5 Life Science, K-5 Chemistry …). Choose it on the Awards tab under 'How winners are chosen' (one department, or All departments at once) or in Setup → Departments ('Places: per department / per category') — it is the same setting. A category with ONE project gets an uncontested 1st whatever its score, and one with two projects has no 3rd; the Awards tab marks those groups."],
    ["We want 3 winners in EACH category of a department. How?", "Awards tab → How winners are chosen → set that department to Per category. Every category in it then gets its own 1st, 2nd and 3rd, and Confirm all ready groups confirms them all in one go. Do it BEFORE you confirm any places: once a department has confirmed places the switch is refused (press Clear confirmed places on its groups first). Switching never changes a score. To go back, choose Per department the same way."],
    ["Do I have to type every award?", "No. The Awards tab shows every group with its top three already worked out from the scores. Check it and press '✓ Confirm these places', or '✓ Confirm all ready groups' to confirm every group that is fully scored and has no tie, in one go. Honorable Mention (and Best in Category, only in a department that awards per department) you give in the Validation tab: press Open Manually (or Open Deliberation on a tie alert), choose the award beside the project and Save, then Close Deliberation — Finalize needs deliberation closed. A project holds one award: once it has a saved Honorable Mention, Best in Category or No Award it is out of the running for 1st–3rd, and the place passes to the next project."],
    ["What do the coloured labels mean?", "Not confirmed — nothing saved yet. ✓ Confirmed — saved and still what the scores say. Tie for 1st/2nd/3rd — two projects are level where it decides a place; decide it in Validation → Deliberation. ✓ Decided by hand — you gave the places yourself (e.g. after a tie). A tie counts as decided once all but one of the tied projects have an award you saved after the last score changed (the last one takes the place that is left). Only some places confirmed — you saved some places; press Confirm the remaining places. Scores changed since you confirmed — a judge re-scored after you confirmed; press Re-confirm, or decide by hand. 'N not scored yet' — some projects in the group have no score. 'N still waiting for reviews' — some projects have fewer reviews than they should get (their scheduled visits); the group is not ready until they are in. Groups that need you are listed first, and the Awards menu item shows how many."],
    ["What do the public results show — my awards or the scores?", "Your confirmed awards, once a group has any; until then the places worked out from the scores. That is how a tie you broke in deliberation reaches the podium. If you clear a group ('Clear confirmed places') it goes back to the computed places."],
    ["Which ties raise the amber alert?", "Only ties that decide a place: two projects level for 1st, 2nd or 3rd, or level across 3rd and 4th, in the same award group. A tie lower down decides nothing and does not raise it. A tie you have already decided (all but one of the tied projects have an award saved after the last score change), and ties on the PreK & SPED form (they share the place), never do. Saving only some places does NOT decide a tie further down. Finalize stays unavailable while a tie still decides a place."],
    ["How do I get the list for the ceremony?", "Awards tab → '🖨 Print awards list' (or '⬇ Awards CSV'): every group with its places, any special award, every ribbon, the student names and the teacher. It includes names, so it is for you only — never post it. Groups you have not confirmed yet are marked 'computed, not confirmed yet'."],
    ["How do I open deliberation?", "It never opens by itself. A tie that decides a place shows an amber 'Tie detected' alert in the Validation tab with an Open Deliberation button; Open Manually works any time. While it is open, judges see a 💬 Deliberation Notes section under their list (a recommendation, a comment, a flag), you see their notes per project and can give any award. Press Close Deliberation when you are done — Finalize needs it closed."],
    ["Where do I choose places per department or per category?", "Two places, one setting: the Awards tab → How winners are chosen (per department, or All departments at once), or Setup → Departments → the 'Places: per department' dropdown beside the rubric dropdown. If you cannot see it, reload the page."],
    ["Why can't I switch a department to per category (or back)?", "It already has confirmed places, or (switching TO per category) a project with a saved Best in Category. Places belong to projects, so switching would carry them into the wrong groups: on the Awards tab press Clear confirmed places on that department's groups, switch, then confirm again. A Best in Category: change it in Validation (Pending or Honorable Mention) first. After Finalize the choice is read-only."],
    ["Where is Best in Category for a per-category department?", "There is none, on purpose. Per category every category already gets its own 1st, 2nd and 3rd, so the 1st place IS the best in that category — a separate Best in Category would only take that project out of its own 1st place. The Validation dropdown offers it only for departments that award per department, and saving it for a per-category project is refused."],
    ["Why does the leaderboard number restart?", "That department awards per category. The Overview leaderboard shows each category under its own heading and numbers its projects 1, 2, 3 … again, so the number matches the medal. Judges see their validation list the same way."],
    ["Can I change awards after I finalize?", "Not while results are finalized — the Awards tab becomes read-only. Reopen the results in the Validation tab, change them, and finalize again. While results are reopened, the public link shows \"Results are being updated\" (the same link works again once you finalize). To take a saved award back, choose Pending in its dropdown and press Save (remove award) — a dropdown change does nothing until it is saved."],
  ]},
  { title: "PreK & SPED: ribbons and shared places", icon: "🎀", faq: [
    ["How is PreK & SPED judged?", "On the 'PreK & SPED Recognition (2026-27)' form: Curiosity, Hands-On Exploration, Sharing What They Learned, and Effort and Teamwork, each 1–5, total out of 20. Each criterion's description on the scoring screen says what 5, 3–4 and 1–2 look like. Help from an adult or a communication device never lowers a score."],
    ["What are the ribbons?", "Every child gets one, worked out from the total: 17–20 Gold Star Scientist · 13–16 Silver Star Scientist · 4–12 Bright Star Scientist. They show on the leaderboard (Overview), the public results and the results CSV ('Ribbon' column). With more than one judge the AVERAGE decides — 16.5 is Silver, Gold starts at 17."],
    ["Who gets 1st, 2nd and 3rd?", "The three highest totals in each department — PreK and SPED place separately. With only two PreK projects PreK has a 1st and a 2nd and no 3rd."],
    ["What happens with a tie?", "On this form tied children SHARE the place, as the rubric sheet says: places go to the highest, second-highest and third-highest DIFFERENT totals, so 18, 18, 15 is 1st, 1st, 2nd. A tie here does not open deliberation. Other forms are unchanged — a tie there still raises the amber alert. If you would rather break a PreK/SPED tie yourself, the judge's comments are in the Validation tab and you can give the award there."],
  ]},
  { title: "Minimum score to place", icon: "🥉", faq: [
    ["What is it?", "Setup → Minimum score to place. A project must average at least this much of ITS OWN maximum to take 1st, 2nd or 3rd. Below it the project still appears in the results with its real score — it simply gets no medal and no spot on the podium. Set 0 to turn the rule off; that is how the app behaves if you never touch it."],
    ["Why a percentage and not points?", "Because \"60 points\" does not mean the same thing twice. Your departments use forms with different totals (100 points, and 20 on the PreK & SPED form), and on the older 42-point rubric a project below grade 5 is out of 36. A percentage means the same everywhere. The Setup card shows you what it works out to in points for each rubric you actually use."],
    ["Does the project disappear from the results?", "No. It keeps its position in the ranked list with its real average and its review count. Only the medal is withheld. Nothing is hidden from families."],
    ["Who gets the medal instead?", "The next project down that DOES clear the minimum. The medals always go to the top three qualifying projects in that department — they are not left empty."],
    ["What if a project is exactly on the line?", "It places. 60% means \"60% or more\", so on a 100-point rubric a project averaging exactly 60.0 still takes its medal."],
    ["Does it stop me awarding a project anyway?", "No. The Validation tab still lets you give any award to any project — if you pick 1st, 2nd or 3rd for a project below the minimum it shows a warning with the numbers, and saves if you go ahead. Honorable Mention and Best in Category are never affected by this rule."],
    ["What number should we use?", "Whatever your committee decides; 0% (off) means the top three always place. If you do use one, 60% is a natural choice: on a 100-point 1–5 form it is a straight \"Good\" (3 out of 5) on every item, and the exact middle of what a project can actually score (the lowest possible total is 20, so 60 sits halfway between 20 and 100)."],
    ["Where do I see which projects cannot place?", "Overview → the department leaderboard marks them \"no place\", and judges see \"below N%\" in their validation list so nobody reports it as a bug."],
    ["When should I set it?", "Before judging starts, and tell the judges. Changing it later does not alter a single score — it only changes who gets a medal — but changing it after you have announced winners is confusing."],
  ]},
  { title: "Data safety", icon: "🛡️", faq: [
    ["Will updates to the app erase my projects or scores?", "No. Updates replace the website, never your data. Database changes are tested on a copy first and only add or tighten things."],
    ["What does Reset All Data clear?", "Judges, scores, validations, deliberation notes, awards, the share link and the lock / finalize settings. It keeps projects, departments, the rubric, registrations and the activity log. Every judge's device is signed out the next time it opens the app, so judges sign in again afterwards."],
    ["How do I back up?", "Score Export → 💾 Save Score Backup (stores scores AND the rubric), then ⬇ CSV on that backup's row; ⬇ Download Judge Scores CSV; and Projects → ⬇ Download Projects CSV. The saved backup is kept in the same database, so only the downloaded files protect you if that database is unavailable."],
    ["What is the event-day backup plan?", "Day before: Projects CSV + Project List PDF (print one) and a few blank paper score sheets. Halfway through judging: Save Score Backup + its ⬇ CSV, and the Judge Scores CSV. Right after Lock Judging: the same again. After Finalize: Share → ⬇ Download Results CSV, and the Projects CSV once more. Keep the files on a school computer or drive only fair staff can open — they contain student names."],
    ["Can a deleted project or score be brought back?", "Not from the app — there is no undo and no automatic restore. Projects can be re-imported from a Projects CSV you downloaded. Scores cannot be imported back; your Judge Scores / backup CSV is the record you would decide awards from by hand. That is why the backup plan matters."],
    ["How do I restore projects, or copy them into a new school?", "Projects tab → ⬆ Import projects (CSV) and choose a file from ⬇ Download Projects CSV (you may edit it in Excel first — save it as \"CSV UTF-8\"). You see every row before anything is saved: duplicates start unticked, and any department name this school does not have gets a dropdown to pick the right one. Press Import. Numbers are kept unless already taken. Only projects are imported — not scores or judges."],
    ["How do I write grades in the import file?", "PreK, K, or 1–12 in the Grade column. For a group with different grades, leave Grade empty and write each student as Name (Gr 8), e.g. \"Ana (Gr 7), Ben (Gr 8)\" — the project then takes the highest grade."],
    ["Import says my file is a spreadsheet workbook.", "Import reads CSV, not .xlsx. In Excel: File → Save As → \"CSV UTF-8 (Comma delimited)\", then import that file."],
    ["Some imported rows say NOT saved.", "Nothing was half-saved — those projects simply were not created. Check the internet (or sign out and in), then press Import again: only the rows not yet imported are tried."],
    ["What happens to scores if I change the rubric?", "The raw scores are kept, but totals use the current rubric: a removed criterion stops counting, a new one counts 0 until re-scored, changed points keep the old values. Finish the rubric before judging."],
    ["Who can see student names?", "Only signed-in admins of your school. Never judges, never the public results page."],
  ]},
  { title: "Form scanning", icon: "📷", faq: [
    ["Where do the photos go?", "They are sent to Google Gemini to be read and are not stored anywhere. Only what you press Save on becomes a project."],
    ["What if a form cannot be read?", "Press ↻ Retry, or ✍️ Enter manually to type it beside the photo. You can also add a ✍️ Blank card, or use + Add Project."],
    ["A student ticked \"Not sure yet\" for the category.", "The card cannot be saved until you choose one of the six categories."],
    ["It says \"possible duplicate\".", "A project with the same title or the same students already exists. Save only if it really is a different project (\"Save anyway\")."],
    ["It says scanning is not set up / the API key was rejected.", "That is a setup problem, not your photo — tell your technical contact. Use + Add Project meanwhile."],
  ]},
  { title: "Judging schedule (rounds & times)", icon: "📅", faq: [
    ["Why is the judge grid greyed out?", "Because a judging schedule is in use, and the schedule decides who judges what. The ticks were filled in from it — they show which departments each judge visits — and each department column says '📅 Set by the schedule'. They are locked so a click cannot hand judges different projects from your printed schedule. The Projects column is each judge's number of visits. The Name boxes stay editable. To change who judges what, edit the schedule file and import it again; Remove schedule unlocks the grid."],
    ["What does the judging schedule do?", "It makes your timed schedule the plan the app follows. Each judge's tablet lists their projects in round order with the times (e.g. 'R3 · 8:46–8:53 · G68-ERT-015 · Booth 14'), shows the breaks, and puts a NEXT card at the top that moves on after every submit. The schedule decides who judges what: the judge grid, 'judges per project', Rebalance and the Suggested setup are switched off until you remove it."],
    ["Is there a template for the schedule?", "Yes. Setup → 📅 Judging schedule → 📄 Make a blank schedule template. Type when the first round starts, the minutes per visit and between visits, how many rounds, after which rounds there is a break (e.g. 4, 8), the break length and the wrap-up length — the times appear underneath — then ⬇ Download template. You get the grid in exactly the layout the import reads: one row per judge (Judge 1 up to your Maximum judges), one column per round with its time, the breaks, and every project code listed under the grid to copy from. Fill each round cell with a code ('—' or empty = free), save as CSV and import it. The review then checks every code, every project's visits and every booth before anything is saved."],
    ["How do I import it?", "Make the grid in Excel (or start from the template above): one row per judge (Judge 1, Judge 2, …), one column per round with its time in the heading (R1 8:30–8:37), BREAK / WRAP-UP columns if you like, and a project CODE in each cell exactly as the app shows it (e.g. G68-ERT-015). '—' means the judge is free. Save it as CSV (File → Save As → CSV UTF-8), then Setup → 📅 Judging schedule → ⬆ Import schedule (CSV)."],
    ["What does the review check?", "Before anything is saved it shows the judges, rounds, breaks, the number of visits and how many visits each project gets. A code that matches no project, a judge visiting the same project twice, or a judge number above Maximum judges blocks saving (fix the file and import again). A project nobody visits, and two judges at the same booth in the same round, are shown as warnings."],
    ["How do booth numbers get onto the tablets?", "Press ⬇ Booth template (Setup → 📅 Judging schedule): it lists every project code with its department and title. Fill in the 'Booth #' column, save it as CSV, and press ⬆ Import booth numbers (CSV) in the same box. Each project's booth is saved as its Room / booth and shown to judges next to the code. Locked projects are skipped (unlock them first)."],
    ["What can I print?", "🖨 Judge sheets — one page per judge: round, time, code, booth and title, with the breaks, and a box to tick each project. 🖨 Booth visit times — every booth with the times and judge numbers of its visits, so students know when to be there. No student names and no scores are printed."],
    ["A judge did not come.", "Give a stand-in that judge's number and the invite code — they get exactly the same projects in the same rounds. The Judges tab lists which scheduled judges have not signed in yet. Rebalance is off while a schedule is in use (it knows nothing about rounds and could give a judge two projects at once)."],
    ["Can I change the schedule after judging starts?", "Yes — edit the file and import it again (Replace the schedule). It is refused if it takes away a visit a judge has already scored; keep those visits in the file. Moving a visit to another round is fine."],
    ["The Alerts tab says a project is not in the judging schedule.", "It was added after the schedule was imported, so nobody will visit it. Add it to a judge's row in the file and import it again."],
    ["How do I stop using the schedule?", "Setup → 📅 Judging schedule → Remove schedule. Lists go back to the judge grid (every judge scores every project of their departments, or 'judges per project'). No score is lost."],
  ]},
  { title: "Judges", icon: "🧑‍⚖️", faq: [
    ["What does 'Judges signed in 0/15' on the Overview mean?", "Judges who have signed in so far / judge numbers in use (the numbers ticked in Setup → Judges). A judge ticked into several departments counts once. It goes up as judges sign in at the briefing."],
    ["How do judges learn the app?", "On their tablet: ❓ How to judge, on the sign-in screen and above their project list — 9 steps with pictures of the real screens, plus quick answers for when something goes wrong. It works offline. Help → 🧑‍⚖️ Judge guide shows you the same and prints it for the briefing."],
    ["Can judges put the app on the tablet's home screen?", "Yes. On your school's page tap 📲 Install app (top right). Android tablets, Chromebooks and Chrome / Edge on a computer show their own Install box; an iPad or iPhone shows the steps (Share ⬆ → Add to Home Screen → Add). The icon opens your school's page, works offline like the website, and updates itself — there is nothing to re-install when the app changes (an open app picks up a new version the next time it is opened). Do it BEFORE the judge signs in: on an iPad the Home Screen app has its own sign-in, separate from Safari, so a judge already signed in in Safari would have to sign in again from the icon — which needs Allow Transfer — and scores still waiting to send stay in Safari. On Android and Chromebooks the browser and the icon share the sign-in."],
    ["I don't see 📲 Install app.", "It appears only on your school's start page, and only when that device can install the app right now — not when Qritiko is already installed there, not inside the installed app, and not in a browser that cannot install apps. Android / Chromebook: use the browser menu ⋮ → Install app (or Add to Home screen). iPad / iPhone: open the page in Safari, then Share ⬆ → Add to Home Screen."],
    ["The home-screen icon opens the Qritiko homepage, not our school.", "That icon was added from the homepage or before 2026-12-04. It now goes to the school that device opened last. If it still shows the homepage, delete the icon and add it again from your school's page with 📲 Install app."],
    ["How do I know a tablet has the newest version of the app?", "Open your school's start page on it. Under the Judge and Admin cards a line says ✓ App up to date · version … — every up-to-date tablet shows the same version. An amber box 'A newer version of the app is available' means that tablet still runs an older copy: tap ⟳ Update now. The app restarts in a few seconds; sign-ins, drafts and scores not sent yet are kept. Still old? Close the app completely (swipe it away) and open it again while connected to the internet. 'Could not check for updates' means no internet right now — the app still works offline. An icon installed last year does not need to be removed: it updates itself, and this line shows you that it has."],
    ["The installed app says it 'stopped working' or will not open.", "That message comes from the tablet itself (Android), before Qritiko's page even loads — your school's data is not affected. Try in this order: 1) restart the tablet; 2) Play Store → update Google Chrome and Android System WebView, then open the icon again; 3) remove the icon (long-press → Uninstall) and install again from your school's page with 📲 Install app — do this before a judge signs in on that tablet. If it still fails, skip the icon: open your school link in Chrome and judge there (or Chrome menu ⋮ → Add to Home screen → Create shortcut, if offered — that icon opens in Chrome). Judging works exactly the same in Chrome, offline included; on Android the icon and Chrome share the sign-in."],
    ["A judge's tablet says the server has not accepted a score after several tries (Alerts: 'server refusing').", "The scores are safe on that tablet — tell the judge NOT to sign out or clear the browser. The usual cause: that judge number was signed in on another tablet since then. Each tablet that signs in gets its own key, and the server accepts a judge's scores only from the tablet that signed in last. Carry on judging on that tablet (or press Allow Transfer and sign in again), and send the IT Logs report (OFFLINE_SYNC_FAILED) to your technical contact so the stuck scores can be checked."],
    ["A judge's tablet died.", "Judges tab → Allow Transfer on that judge (Admin PIN). Within 10 minutes the judge signs in on the new device with the same judge number and invite code. Their scores are kept. From then on only the NEW tablet can save that judge's scores — the old one is switched off. If the box says \"The transfer was NOT approved\", nothing was saved — check the internet and press Approve transfer again."],
    ["Finalize is greyed out and says a judge raised a concern.", "A judge's concern blocks Finalize until it is resolved. Talk to that judge: they press Revise my validation and approve. If they have left, press Clear concern next to their name on the Validation tab — they go back to Pending (it is logged). A judge who simply has not validated yet does not block Finalize."],
    ["A judge lost internet.", "Scores are kept on the device and sync automatically: when it reconnects, every 20 seconds while anything is waiting, and when the tablet wakes up (Sync Now still works too). The app will not let a judge sign out while scores are still only on the device. A score waiting to sync shows '⏳ … — not sent yet' and still counts as scored, even after a refresh — the judge should NOT score it again."],
    ["A tablet says \"Can't reach the server\" or \"The scoring form could not be loaded\".", "\"Can't reach the server\" means the tablet is offline (or the server is not answering) and has never loaded your school before — it is NOT \"School Not Found\", and it retries on its own. A tablet that has loaded the school once opens normally even with no connection, showing the projects and scoring forms as it last saw them. \"The scoring form could not be loaded\" on a project means that department's rubric could not be fetched: check the Wi-Fi and press Try again. The app never swaps in a different form, because scores entered on the wrong form would be saved under the wrong criteria."],
    ["A judge says Submit is slow, or the screen says \"Your score was NOT saved\".", "On weak Wi-Fi Submit waits at most about 15 seconds; then the score is kept on the tablet and sent later, and the judge goes back to their list as normal. \"NOT saved\" appears only when neither the server nor the tablet could keep it (for example the tablet's storage is full). The answers are still on that screen — the judge should stay there, check the Wi-Fi and press Submit again. The IT log records it as SCORE_NOT_SAVED."],
    ["Can a judge change a score?", "Yes — open the project again and resubmit, until they validate their results or you lock judging."],
    ["A judge validated too early.", "They can press Revise my validation until you finalize the results. If a project is added to a judge AFTER they validated, their screen says so and shows Revise my validation, so they can score it and validate again."],
    ["What does Finalize do to judging?", "Finalize also LOCKS judging, so no score can change after the results are final (reopening the results does not unlock it — unlock by hand if you need to). A score a tablet scored offline still reaches the server afterwards, and the IT log then shows SCORE_SYNCED_AFTER_FINALIZE so you can re-check that group's awards."],
    ["A judge cannot see a project you just added.", "Make sure the project has their department. It appears automatically; if not, ask them to refresh the page. With a judging schedule a new project reaches nobody until you add it to the schedule file and import it again (Alerts lists it as not in the schedule)."],
    ["A judge registered in the wrong department.", "With one judge list for the whole school (the default) this cannot happen — the number decides the department. If someone used the wrong NUMBER: Judges tab → Remove on that judge (Admin PIN), then they sign in with the right number. Removing deletes that judge's scores, so do it before they score. If that tablet still had scores it had not sent, they cannot be sent any more: the tablet keeps them, says so on its start page, and the IT log gets an UNSENT_SCORES_KEPT entry with the project ids and ratings."],
    ["Someone signed in who is not a judge / a test sign-in is in the list.", "Judges tab → Remove (Admin PIN). Their number is freed. No Reset needed."],
    ["How many judge numbers can we have?", "Setup → Judges → Maximum judges: 15 by default, up to 90. The grid only shows numbers up to it. To lower it, first untick the higher numbers."],
    ["I signed in as a new judge number but still see the old judge's projects.", "That device is still signed in as the earlier judge — the app remembers each device so judges never lose their place. The top of the project list shows who it is (e.g. 'Judge15 · PreK'). Press Sign Out, then sign in with the new number. Use one device per judge on event day."],
    ["How do judge numbers work?", "Setup → Judges is a grid: one row per judge number, one column per department. Tick where each judge judges and press Save judges. A judge types only their number; the sign-in screen shows their department(s). Each number is one person."],
    ["Can I see exactly which projects a judge will judge?", "Yes. Setup → Judges: click the number in that judge's Projects column. It lists their projects — with a judging schedule, every round in order with its time, the project code, booth and title, the breaks and any free round, exactly as the judge's tablet and printed sheet will show it; without one, the projects of their departments (only their own share where a department has 'N judges per project'). Use it to check a judge's list before the event, or to answer 'where do I go next?' on the day. It shows 'Estimate' until unsaved grid changes are saved."],
    ["What is the Name box in the judge grid?", "An optional private note of who has each number (e.g. 'Ms. Rabah'). Only your school's admins can see it — never judges, never the public."],
    ["Can I change the judge grid after judges signed in?", "You can tick MORE departments for a signed-in judge — their project list updates. You cannot untick one: Save is refused and names the judge, because they were told where to judge. Remove that judge on the Judges tab first if needed."],
    ["We have fewer judges than departments need. Can one judge cover several departments?", "Yes — tick that judge number in each department they cover. Their sign-in shows e.g. 'Judge 2 · PreK + K-5' and their list has a heading per department."],
    ["A department has too many projects for every judge to score them all.", "Setup → Judges → under that department choose e.g. '3 judges per project'. Each project is then scored by 3 judges and the projects are shared out evenly (the Projects column shows each judge's load). A project added later gets its judges automatically. This cannot be changed once the department has scores, and it is switched off while a judging schedule is in use (the schedule decides)."],
    ["A judge cannot press Approve Results — the button is greyed out.", "That tablet is still holding a score that has not reached the server. The judge should join the Wi-Fi and press Sync Now; once the list says \"All local scores synced\" the button works. This is deliberate: once a judge validates, the server refuses any further score from them, so validating with a score still on the tablet would stop that score ever being sent."],
    ["A team did not come (a no-show project).", "Projects tab → 🚫 No-show on that project. Every judge's tablet skips it at once: the visit reads '🚫 No-show — skip', cannot be opened, NEXT moves on, and it no longer counts as work, so those judges can still reach 100 % and approve. It has no score, so it cannot place; the Awards tab shows '🚫 1 no-show' instead of 'not scored yet', so Confirm all ready groups includes its group. Alerts lists it. Nothing is deleted. If the team turns up, press ↩ Undo no-show and it is back on every list."],
    ["The team left after some judges had already scored it.", "Mark it as a no-show anyway. The scores already given stay and count — the project is ranked on them — and only the visits nobody has made yet are skipped. The card reads 'No-show — partly judged (1 score)' and Alerts lists it. A judge who scored it still sees their score and can edit it. A score that arrives later (a tablet that was offline) counts too and never pulls the other judges back below 100 %. Marks cannot be changed after Finalize (reopen results first), and Reset All Data clears them. Two admins marking different projects at the very same moment can lose one mark — check the Projects tab afterwards."],
    ["A judge did not come — their projects are missing reviews.", "With a judging schedule: give a stand-in that judge's number and the invite code (see Judging schedule). Without one: Judges tab → the department's Panels card shows who has not signed in; press Rebalance and their unscored projects move to the judges who are there. Scored work never moves."],
    ["Is '3 judges per project' fair if different projects get different judges?", "The app spreads the projects evenly so each judge sees a similar mix, and the Alerts tab still flags a judge far from a project's average. Every project in a department is still ranked on the same rubric."],
    ["Judges keep getting \"Invalid invite code\".", "Check the code on the Overview tab and read it out — capitals do not matter. 5 wrong codes on one tablet lock that tablet for 5 minutes (it says 'Too many attempts. Try again in N seconds'); other tablets keep working. 30 wrong codes across the school lock sign-in for everyone for 5 minutes. So tell judges to ask for the code rather than guess. A double tap on Enter as Judge counts once (the button says Checking… meanwhile)."],
    ["A judge gets \"…is already signed in. Ask the admin to approve a device transfer.\"", "That number is already signed in — on another tablet, or on this one earlier. If it really is that judge: Judges tab → Allow Transfer (Admin PIN), then they sign in again within 10 minutes. If someone typed the wrong number, have them use their own."],
    ["Can numbers restart in each department instead?", "Yes: Setup → Judges → 'Numbers restart in each department'. Each department then has its own Judge1, Judge2… and judges pick their department when signing in. Not recommended — the same name then means several people, and 'judges per project' does not apply."],
  ]},
  { title: "Troubleshooting", icon: "🛠️", faq: [
    ["Nothing happens when I press Edit on a project.", "The form opens at the TOP of the Projects tab, above the list, and the page scrolls to it — its heading names the project, e.g. \"Edit Project #046 — Local Cactus BioScaffold\". If the page does not move, reload the page (or close and reopen the installed app) and press Edit again — or simply scroll up: the form is open."],
    ["Where is the judge invite code?", "Overview tab, at the top. Before any judge signs in it is inside the \"Get started\" card; after that the card becomes \"Judge sign-in details\" and still shows the school address and invite code with Copy buttons."],
    ["\"Email not confirmed\" when signing in.", "Click the link in the confirmation email (check spam / junk), then sign in again."],
    ["I forgot my admin password.", "On the Admin sign-in page press Forgot your password?, type the email you sign in with and press Send reset link. Open that email (it can take a few minutes — check spam / junk) and click its link: it opens your school's page and asks for a new password (at least 8 characters), then opens the dashboard. The link works once; if the page says it has expired or was already used, ask for a new one there. No email? Make sure it is the address you registered the school with."],
    ["I forgot the Admin PIN.", "Overview → 🔐 Admin PIN → Forgot your PIN? → type the password you sign in with, then a new 4–8 digit PIN twice → Set new PIN. Only someone who knows the account password can do it, and it is written in the activity log. Five wrong passwords in a row pause the box for 30 seconds."],
    ["PIN entry is locked.", "5 wrong PINs lock PIN entry for 5 minutes. Wait, then type it carefully: until the right PIN is entered, each further wrong try locks it for another 5 minutes."],
    ["The lock button says \"Lock failed — retry\".", "The change did not reach the database (often an expired sign-in). Sign out and in, then try again — judges are NOT locked until it succeeds."],
    ["\"Rubric NOT saved\".", "Nothing was changed. Your edits are still on screen — sign in again if needed and press Save Rubric again."],
    ["A red message says something was \"NOT saved\" / \"NOT finalized\".", "The change did not reach the database, so nothing changed — the screen shows the real state. Check the internet (or sign out and in), then press the same button again. Applies to validations, awards, deliberation, Finalize, Reopen, device transfers, Clear concern, share links, and removing or locking a project (shown at the top of the tab)."],
    ["Live updates seem frozen (judges' scores are not appearing).", "Alerts → Connection shows Live / Connecting… / Disconnected for this screen. If it is not Live, refresh the page. IT Logs records REALTIME_DOWN only when the connection stayed down for over 30 seconds while the screen was in use (a phone locking its screen is not logged), and REALTIME_RECONNECTED with how long it was down. When the connection comes back — or a tablet wakes after a minute or more asleep — the screen reloads its data on its own, so changes made meanwhile (scores, the lock, awards) show up without a refresh."],
    ["Alerts shows a judge under \"Scores stuck on a device\".", "That tablet has scores it has not managed to send. Ask the judge to connect to Wi-Fi and press Sync Now. If it says \"server refusing\", the scores reach the server but are rejected — tell the judge NOT to sign out or clear the browser, and send the IT Logs report to your technical contact. A tablet that is offline cannot report at all; it appears here once it is back online but still cannot sync."],
    ["Alerts lists a judge as idle.", "They are signed in, still have projects to score, and have not scored anything for 20 minutes. Check on them — a dead tablet, a wrong room, or simply a long conversation with a student."],
    ["IT Logs shows LOAD_FAILED.", "One kind of data (named in the entry) could not be loaded on that device, so its screen may be out of date. Usually an expired sign-in or a dropped connection: refresh the page, or sign out and in."],
    ["A judge says their scores will not sync.", "IT Logs → look for OFFLINE_SYNC_FAILED with their alias. It shows how many scores are stuck and how long they have waited. The scores stay safe on their device; do NOT let them clear the browser. Send the report to your technical contact."],
    ["I cannot move a project to another department.", "If the project already has scores and the other department is judged differently — a different rubric, or one of them is comments-only — the move is refused, because those scores would be counted out of the wrong total or hidden from the results. Moving between departments judged the same way still works. To move it anyway, delete that project's scores first."],
    ["A project edit says \"Not saved\".", "Nothing was written and the list now shows what the database really holds. Your typing is still in the form — check the internet (or sign out and in) and press Save Changes again. IT Logs records it as PROJECT_UPDATE_FAILED."],
    ["\"Project number … is already used by another project\".", "Every project number is unique in your school — another admin probably just used it. Type a different number, or clear the box to use the next free one, and save again. Nothing was saved. (If you left the number the form filled in, the app picks the next free one by itself.)"],
    ["Reset says some steps failed.", "Nothing is guaranteed cleared — the old judges and scores may still be live. Check the internet and press Reset everything again; it is safe to repeat. Only the green \"Reset Complete\" means it finished. IT Logs records FULL_RESET_FAILED."],
    ["Judges did not get a project I just added or moved.", "If IT Logs shows JUDGE_ASSIGNMENTS_SYNC_FAILED the server could not update their lists, so nothing was changed — your panels are untouched. Once the connection is back, re-save the judge grid (Setup → Judges) or, without a judging schedule, press Rebalance on the Judges tab."],
    ["IT Logs shows SCORE_FEEDBACK_COLS_MISSING.", "The database update for the elementary comments and safety question (migration 2026-10o) has not been run. Nothing is lost — the app saves the Strength / Next step and any safety concern inside the judge's notes instead — but the Alerts board cannot show safety concerns until it is run. Tell your technical contact."],
    ["Something looks wrong.", "IT Logs tab (Admin PIN) → pick \"last 2 hours\" → 📋 Copy Full Report, and send it to your technical contact. Every entry says which app version (build) and which device (admin, judge number or visitor) it came from. App crashes on any device are recorded automatically as CLIENT_ERROR."],
    ["Can I clear the IT logs?", "No — the IT log is permanent, like the activity log. Use the level and time filters to see only what matters."],
  ]},
];

// ── ILLUSTRATED GUIDES (2026-11) ─────────────────────────────────────────────
// Step-by-step pictures for judges (the "How to judge" screen on the judge's tablet, and the
// admin's Help tab + printout) and for admins (Help tab). The pictures are real screenshots of a
// made-up school, made by scripts/e2e/help-shots.mjs into public/help/<img>.webp; each red
// numbered marker in a picture matches the same-numbered line in `points`. Change a screen that
// appears here → re-run `npm run help:shots` and check the numbers still match (CLAUDE.md rule 84).
// Plain strings only, like ADMIN_HELP. Judge pictures are precached for offline use (vite.config.js).
const JUDGE_GUIDE = [
  { img: "judge-1-open", title: "Open the fair",
    intro: "On the tablet, open the link your coordinator gave you (qritiko.com/s/…).",
    points: ["Tap I'm a Judge."],
    tip: "Use only that link — never another address. The tablet remembers your sign-in for that address only. 📲 Install app (top right, when shown) puts Qritiko on the home screen — do it before you sign in." },
  { img: "judge-2-signin", title: "Sign in",
    points: [
      "Type your judge number — just the number, e.g. 3.",
      "Check the green line: your number and your department(s). If it looks wrong, ask the coordinator before you go on.",
      "Type the invite code the coordinator gave you.",
      "Tap Enter as Judge →.",
    ],
    tip: "Sign in at the briefing, not when round 1 starts. 5 wrong codes lock this tablet for 5 minutes — ask for the code instead of guessing. You stay signed in, even if you close the browser." },
  { img: "judge-3-schedule", title: "Your judging schedule",
    points: [
      "Who this tablet is signed in as. If it is not you, tell the coordinator.",
      "NEXT: the project to visit now — its code, title and booth. Tap Open → to score it.",
      "All your rounds in order, with the start time, the project code and the booth.",
      "Breaks (and any free round) are shown too.",
    ],
    tip: "Find the booth by the project code on its sign. The times are the plan: NEXT moves on when you submit a score, not by the clock. No schedule at your fair? You simply see your list of projects — tap one to start." },
  { img: "judge-4-score", title: "Score the project",
    points: [
      "Check that this code matches the booth sign.",
      "The rating scale for this form (e.g. 1 = Needs Improvement … 5 = Excellent).",
      "Tap one number for each item — the chosen one turns dark blue. Tap another number to change it.",
    ],
    tip: "Keep the screen to yourself: scores are not shared with students during the visit. Your taps are kept on the tablet as you go, so a wrong tap on Back loses nothing." },
  { img: "judge-5-submit", title: "Add a comment and submit",
    points: [
      "A comment for the students (optional, but it helps them most).",
      "The total adds itself up.",
      "Tap Submit Score →. It stays grey until every item has a rating; the line under it says how many are left — tap that line to jump to them.",
    ],
    tip: "On weak Wi-Fi Submit waits at most about 15 seconds; then the score is kept on the tablet and sent later." },
  { img: "judge-5b-elementary", title: "K-5 only: comments and the safety question",
    points: [
      "Strength — what the student did well.",
      "Next step — one helpful suggestion.",
      "Safety / rule concern? Leave No. Tap Yes only if something is unsafe or against the rules — the organiser sees it at once. Please tell a committee member too.",
      "You rate 1–5; the app counts × 2.5 like the paper form, so the total is out of 100.",
    ] },
  { img: "judge-6-progress", title: "Back on your list",
    points: [
      "✓ and the points: scored and saved.",
      "✎ Draft — not submitted: you started this one but did not submit. Your taps are kept on this tablet — open it to finish. A draft does not count until you submit it.",
      "Your progress.",
    ],
    tip: "To change a score, tap the project again and submit again — until you validate your results or the coordinator locks judging." },
  { img: "judge-7-offline", title: "No internet? Keep scoring",
    points: [
      "The yellow bar means this tablet is offline. Keep going — your scores are kept on the tablet.",
      "⏳ … not sent yet: saved on this tablet and sent by itself when the connection is back.",
    ],
    tip: "Do NOT sign out, clear the browser, or score the project again. When you are back online press Sync Now at the bottom of your list if anything is still waiting." },
  { img: "judge-8-validate", title: "When everything is scored: validate",
    points: [
      "Approve Results if the ranking of your projects looks right.",
      "Flag a Concern if something looks wrong — write a short note, then tap Submit Concern.",
    ],
    tip: "After you validate you can no longer change scores. Changed your mind? Revise my validation works until the results are finalized." },
];
const JUDGE_FAQ = [
  ["A project on my list says 🚫 No-show — skip.", "The coordinator marked that team as absent. There is nothing to score — go to your next project (NEXT already points there). It does not count against you: your progress reads e.g. '2/2 scored · 1 no-show' and you can still validate. If the team arrives later, the coordinator un-marks it and you score it as usual."],
  ["The team is not at the booth.", "Skip it, go to your next project, and tell the coordinator — they can mark it as a no-show so it leaves your list."],
  ["The tablet shows another judge's number.", "It is still signed in as an earlier judge. Tell the coordinator — do not use it as is. They can sign it out, or move your sign-in to it with Allow Transfer."],
  ["My tablet died, or I have to use another tablet.", "Tell the coordinator. They press Allow Transfer for your number; within 10 minutes sign in on the other tablet with the same number and invite code. Scores already sent are kept. Scores that were only on the old tablet are not — get it online first if you can."],
  ["Can I put Qritiko on the tablet's home screen?", "Yes — on the school's start page tap 📲 Install app (top right) and follow it (on an iPad: Share ⬆ → Add to Home Screen → Add), then open Qritiko from its icon. On an iPad do it BEFORE you sign in: the icon has its own sign-in, separate from Safari. Already signed in? Keep using what you signed in with, or ask the coordinator."],
  ["The start page says a newer version of the app is available.", "Tap ⟳ Update now in that box. The app restarts in a few seconds; your sign-in, drafts and scores not sent yet are kept. If it still says so, close the app completely and open it again, or tell the coordinator."],
  ["\"…is already signed in. Ask the admin to approve a device transfer.\"", "Your number is signed in on another tablet (or this one, earlier). Ask the coordinator to press Allow Transfer, then sign in again."],
  ["\"Too many attempts. Try again in N seconds.\"", "5 wrong invite codes lock this tablet for 5 minutes. Wait, then type the code carefully — capitals do not matter. Ask the coordinator if unsure."],
  ["I left the scoring screen before submitting.", "Nothing is lost. The project shows ✎ Draft — not submitted; open it and your answers come back (Discard draft starts over)."],
  ["Submit Score is greyed out.", "Some items have no rating yet. The line under the button says how many — tap it to jump to the first one."],
  ["A red message says \"Your score was NOT saved\".", "Stay on that screen — your answers are still there. Check the Wi-Fi and press Submit again. If it keeps happening, tell the coordinator."],
  ["Approve Results is greyed out.", "One of your scores is still on this tablet and has not reached the server. Press Sync Now and wait until it says \"All local scores synced\", then approve. The app stops you on purpose: once you approve, the server will not accept any more scores from you, so approving now would leave that score stuck here for good."],
  ["My results list has category headings and starts again at 1.", "Your department gives a 1st, 2nd and 3rd in every category, so each category is ranked on its own. Check the order inside each category, then approve."],
  ["The list says a score is \"not sent yet\" for a long time.", "The tablet is still waiting for a connection. Join the Wi-Fi and press Sync Now. If a message says the server has not accepted a score after several tries, do not sign out — tell the coordinator."],
  ["\"Can't reach the server.\"", "The tablet is offline and has never opened the fair before. Connect to Wi-Fi — it tries again by itself."],
  ["\"The scoring form could not be loaded.\"", "That form could not be fetched. Check the Wi-Fi and press Try again. The app never shows you a different form instead."],
  ["\"Judging is currently locked by the administrator.\"", "Scoring time is over (or paused). Projects cannot be opened until the coordinator unlocks judging."],
  ["\"This project is no longer on your list.\"", "The coordinator moved or removed it. Go back to your list and carry on."],
  ["A \"Deliberation Notes\" section appeared under my list.", "The coordinator opened deliberation, usually to break a tie. For any project you can pick a recommendation, add a comment, flag it for discussion, and press Submit Note. It is optional unless the coordinator asks."],
  ["\"Something went wrong on this screen.\"", "Tap Reload. Saved scores and unsent work stay on the tablet. Tell the coordinator if it happens again."],
  ["Who sees my scores and comments?", "The organisers. The public results never show judge names or student names."],
];
const ADMIN_GUIDE = [
  { phase: "Before the event", img: "admin-2-departments", title: "Give each department its form",
    points: [
      "Pick how each department is judged: Elementary form for K-5, Middle & High School form for 6-8 and 9-12, PreK & SPED Recognition for PreK and SPED.",
      "Places: per department (everyone in the department competes), or per category.",
    ],
    tip: "Setup tab. Do it before any judge scores — a department's form locks once it has scores." },
  { img: "admin-3-schedule", title: "Import the schedule and the booth numbers, then print",
    points: [
      "⬆ Import schedule (CSV) — your Excel grid saved as CSV (start from 📄 Make a blank schedule template if you have none). Check the review, then press Save schedule.",
      "⬆ Import booth numbers (CSV) — ⬇ Booth template, with its Booth # column filled in.",
      "🖨 Judge sheets — one page per judge, for the clipboards.",
      "🖨 Booth visit times — so students know when to be at their booth.",
      "📄 Make a blank schedule template — no schedule yet? Type your start time, visit length, rounds and breaks, and download a grid with the times and every project code ready to fill in.",
    ],
    tip: "Setup → 📅 Judging schedule. Settle project codes and booths BEFORE you print — paper does not update itself." },
  { img: "admin-4-projects", title: "Check the projects",
    points: [
      "📷 Scan forms — photograph paper participation forms; you check each card before it is saved.",
      "+ Add Project — type one in.",
      "🔒 Lock a project once its details are final, so nobody edits or deletes it by accident.",
    ],
    tip: "Every project needs a department and a place in the schedule — a project in neither is scored by nobody (the Alerts tab lists them)." },
  { img: "admin-1-signin", title: "Give judges their sign-in details",
    points: [
      "The school link — the only address judges should use.",
      "The invite code — read it out at the briefing.",
      "Which judge numbers cover which department.",
    ],
    tip: "Overview tab. Have judges sign in at the briefing and do one dry run on a spare tablet the week before. 5 wrong codes lock that one tablet for 5 minutes; 30 wrong codes across the school lock sign-in for everyone for 5 minutes." },
  { phase: "Judging day", img: "admin-5-alerts", title: "Keep the Alerts tab open",
    points: [
      "Connection — this screen is live and online.",
      "Scores stuck on a device — a tablet that has scores it could not send.",
      "Scoring progress for each department.",
    ],
    tip: "Also listed here: safety concerns from K-5 judges (a red card at the top), projects nobody will score, idle judges and score outliers." },
  { img: "admin-6-judges", title: "Help a judge",
    points: [
      "Allow Transfer — a judge's tablet died or they switch tablets: press it (Admin PIN); within 10 minutes they sign in on the new tablet with the same number and code.",
      "Remove — someone signed in with the wrong number. It deletes that judge's scores, so do it before they score.",
    ],
    tip: "A judge who did not come: give a stand-in that judge's number and the invite code — they get the same projects in the same rounds." },
  { img: "admin-7-lock", title: "Lock judging when time is up",
    points: ["Lock Judging (bottom of the sidebar): judges can no longer change scores. Press it again to unlock."],
    tip: "Finalize locks judging too. Back up right after locking (next step)." },
  { img: "admin-11-export", title: "Back up",
    points: ["💾 Save Score Backup, then ⬇ CSV on that backup's row, and ⬇ Download Judge Scores CSV. Keep the files on a school computer."],
    tip: "Do it halfway through judging and again right after you lock. The saved backup lives in the same database — the downloaded files are your real copy." },
  { phase: "After judging", img: "admin-8-awards", title: "Confirm the places",
    points: [
      "✓ Confirm all ready groups — confirms every group that is fully scored and has no tie, in one go.",
      "🖨 Print awards list for the ceremony. It has student names — staff only.",
      "How winners are chosen — per department (one 1st–3rd) or per category (a 1st–3rd in every category). Decide before you confirm.",
    ],
    tip: "Awards tab. Groups that need you (a tie, missing reviews, changed scores) are listed first. Decide a tie in Validation → Open Deliberation." },
  { img: "admin-9-validation", title: "Validate and finalize",
    points: [
      "Each judge's validation: Approved, Concern or Pending.",
      "Your own validation — press Approve Results.",
      "🏁 Finalize Results. It also locks judging. If it is grey, the line above it says why (your approval, an open concern, open deliberation or an undecided tie).",
    ],
    tip: "Validation tab. A judge who has not validated does not block Finalize; an open concern does — talk to the judge, or press Clear concern." },
  { img: "admin-10-share", title: "Share the results",
    points: [
      "Copy the public results link and share it.",
      "👁 Preview Page — what families see: no judge names, no student names.",
      "⬇ Download Results CSV for your records.",
    ],
    tip: "Share tab — it opens once results are finalized. Reopening the results (Validation tab) shows \"Results are being updated\" on the link until you finalize again." },
];

// One illustrated guide: numbered steps, each a screenshot with its numbered points.
// Module-level (not inside App) so it never affects the React Compiler's view of App (rule 37).
function GuideSteps({ steps, idPrefix }) {
  return steps.map((s, i) => (
    <section key={s.img} className="guide-step" id={idPrefix ? `${idPrefix}-${i + 1}` : undefined}>
      {s.phase && <div className="guide-phase">{s.phase}</div>}
      <h3 className="guide-h"><span className="guide-no">{i + 1}</span>{s.title}</h3>
      {s.intro && <p className="guide-intro">{s.intro}</p>}
      <img className="guide-img" src={`/help/${s.img}.webp`} alt={`${s.title} — screenshot`} loading="lazy" decoding="async" />
      <ol className="guide-pts">{s.points.map((p, k) => <li key={k}><span className="guide-mk">{k + 1}</span><span>{p}</span></li>)}</ol>
      {s.tip && <p className="guide-tip">💡 {s.tip}</p>}
    </section>
  ));
}
// The same guide as a printable page (a new window, like the judge sheets). Images need absolute
// URLs there; every text goes through escHtml.
function guidePrintHtml(title, sub, steps, faq, origin) {
  const step = (s, i) => `<section class="st">${s.phase ? `<div class="ph">${escHtml(s.phase)}</div>` : ""}
    <h2><span class="no">${i + 1}</span>${escHtml(s.title)}</h2>${s.intro ? `<p>${escHtml(s.intro)}</p>` : ""}
    <img src="${escHtml(origin)}/help/${escHtml(s.img)}.webp" alt="">
    <ol>${s.points.map((p, k) => `<li><span class="mk">${k + 1}</span>${escHtml(p)}</li>`).join("")}</ol>
    ${s.tip ? `<p class="tip">💡 ${escHtml(s.tip)}</p>` : ""}</section>`;
  const qa = faq?.length ? `<section class="faq"><h2>If something goes wrong</h2>${faq.map(([q, a]) =>
    `<p><b>${escHtml(q)}</b><br>${escHtml(a)}</p>`).join("")}</section>` : "";
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escHtml(title)}</title><style>
    body{font-family:"Segoe UI",Arial,sans-serif;color:#1e293b;margin:0 auto;padding:1.2rem 1.6rem;max-width:760px;font-size:.92rem;line-height:1.45}
    h1{font-size:1.4rem;color:#1e3a5f;margin:.2rem 0} .sub{color:#64748b;margin-bottom:1rem}
    .st{break-inside:avoid;page-break-inside:avoid;margin:0 0 1.2rem;padding-bottom:1rem;border-bottom:1px solid #e2e8f0}
    .ph{font-size:.72rem;letter-spacing:.08em;text-transform:uppercase;color:#64748b;margin-bottom:.2rem}
    h2{font-size:1.08rem;color:#1e3a5f;margin:.2rem 0 .5rem;display:flex;align-items:center;gap:.5rem}
    .no{display:inline-flex;width:1.6rem;height:1.6rem;border-radius:50%;background:#1e3a5f;color:#fff;align-items:center;justify-content:center;font-size:.85rem;flex:none}
    img{display:block;max-width:100%;max-height:520px;margin:.3rem auto .6rem;border:1px solid #e2e8f0;border-radius:8px}
    ol{list-style:none;margin:0;padding:0} li{display:flex;gap:.5rem;margin:.3rem 0}
    .mk{flex:none;width:1.35rem;height:1.35rem;border-radius:50%;background:#e11d48;color:#fff;font-weight:700;font-size:.75rem;display:inline-flex;align-items:center;justify-content:center;margin-top:.05rem}
    .tip{background:#f1f5f9;border-radius:6px;padding:.45rem .65rem;font-size:.85rem;margin:.5rem 0 0}
    .faq p{margin:.45rem 0;break-inside:avoid} @media print{body{padding:0} button{display:none!important}}
  </style></head><body><h1>${escHtml(title)}</h1><div class="sub">${escHtml(sub)}</div>
  ${steps.map(step).join("")}${qa}
  <div style="text-align:center;margin-top:1rem"><button onclick="window.print()" style="padding:.5rem 1.5rem;background:#1e3a5f;color:#fff;border:none;border-radius:6px;cursor:pointer">🖨 Print / Save as PDF</button></div>
  </body></html>`;
}

// ── PROJECT MEMBER HELPERS ───────────────────────────────────
// group_members comes in three shapes and every reader must accept all of them:
//   projects.group_members (2026-10+)   JSONB [{ name, grade }]
//   projects.group_members (2026-09)    JSONB ["name", ...]
//   registration_submissions.group_members  TEXT "Juan, Maria"
function normGrade(g) {
  const s = String(g ?? "").trim();
  if (!s) return "";
  // "PreK" / "Pre-K" / "pre k" — until 2026-10-06 this fell through to the digit match and
  // came back "", so every PreK project and student silently lost its grade.
  if (/^pre[-\s]?k(inder.*)?$/i.test(s)) return "PreK";
  if (/^k(inder.*)?$/i.test(s)) return "K";
  const m = s.match(/\d+/);
  return m ? String(parseInt(m[0], 10)) : "";
}
function normMembers(raw) {
  if (Array.isArray(raw)) {
    return raw.map(m => typeof m === "string"
      ? { name: m.trim(), grade: "" }
      : { name: String(m?.name ?? "").trim(), grade: normGrade(m?.grade) })
      .filter(m => m.name);
  }
  if (typeof raw === "string") {
    return raw.split(",").map(s => ({ name: s.trim(), grade: "" })).filter(m => m.name);
  }
  return [];
}
function membersText(raw) {
  return normMembers(raw).map(m => m.grade ? `${m.name} (Gr ${m.grade})` : m.name).join(", ");
}
// Highest numeric grade in the group — the project grade drives the grade<5 abstract
// rule, so a mixed group is judged at its oldest member's level.
function highestGrade(members) {
  const nums = normMembers(members)
    .map(m => m.grade === "PreK" ? -1 : m.grade === "K" ? 0 : parseInt(m.grade, 10)).filter(n => !isNaN(n));
  if (!nums.length) return "";
  const max = Math.max(...nums);
  return max === -1 ? "PreK" : max === 0 ? "K" : String(max);
}
// defaultCat comes from the school's own category list (catNames()[0]); it is a
// parameter rather than a constant because categories are per-school now.
function blankProjForm(num = "", defaultCat = "") {
  return { title:"", cat:defaultCat, grade:"", num, department_id:"", advisor_name:"",
    members:[{ name:"", grade:"" }], room:"", description:"", motivation:"" };
}
// Escape text placed into hand-built HTML (print windows). Scanned/handwritten text is
// untrusted input — a stray "<" must never become markup.
function escHtml(v) {
  return String(v ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}

// ── School year ("SY 2026-2027") ──
// Each school sets its own in Setup (app_settings.school_year — "" or missing = automatic).
// Automatic follows the calendar: a new school year starts in August.
// api/send-registration-email.js has a copy of this rule and of the cleaning below — keep them in step.
function schoolYearFor(d) {
  const y = d.getFullYear();
  return d.getMonth() >= 7 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}
const AUTO_SCHOOL_YEAR = schoolYearFor(new Date());
// "SY 2026-2027" / " 2026-2027 " → "2026-2027". Returns the cleaned text.
function cleanSchoolYear(v) {
  return String(v ?? "").trim().replace(/^SY\s*/i, "").replace(/\s+/g, " ");
}
// "" when fine (empty = automatic), else a sentence for the admin.
function validateSchoolYear(v) {
  const t = cleanSchoolYear(v);
  if (!t) return "";
  if (t.length > 20) return "Keep it short — 20 characters at most (e.g. 2026-2027).";
  if (!/^[\p{L}\p{N} ./–-]+$/u.test(t)) return "Use only letters, numbers, spaces, - and / (e.g. 2026-2027).";
  if (!/\d{2}/.test(t)) return "Include the year (e.g. 2026-2027).";
  return "";
}

// ── School branding (migration 2026-10l) ──
// Each school's logo / poster lives in the public Storage bucket under "<school id>/…" with a
// NEW name per upload (so caches never go stale); school_branding holds the paths.
const BRANDING_BUCKET = "school-branding";
// The one logo bundled with the app — Dishchii'bikoh's wildcat, which used to be shown for
// EVERY school. Kept for that school only: id and slug verified on the live project 2026-10-06.
const LEGACY_LOGOS = {
  "5667eba1-2f45-4830-96b7-6a6467113dfc": {
    slug: "dishchiibikoh-community-school", path: "builtin:dishchiibikoh", src: "/branding/dishchiibikoh-logo.png",
  },
};
const BRAND_SPECS = {
  logo:   { max: 512,  minSide: 48,  quality: 0.9  },   // shown at ≤ 96 px; 512 covers 3× screens
  poster: { max: 1600, minSide: 300, quality: 0.82 },
};
const BRAND_INPUT_TYPES = ["image/png", "image/jpeg", "image/webp"];
const BRAND_MAX_INPUT   = 20 * 1024 * 1024;    // what the admin may pick (shrunk before upload)
const BRAND_MAX_OUTPUT  = 1.5 * 1024 * 1024;   // what is uploaded (the bucket allows 2 MB)
const BRAND_EXT = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg" };

function schoolInitials(name) {
  const words = String(name || "").replace(/['’]/g, "").split(/[^\p{L}\p{N}]+/u)
    .filter(w => w && !/^(of|the|and|for|at)$/i.test(w));
  const s = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || "S").slice(0, 2);
  return s.toUpperCase();
}

// A school's logo — or, when it has none or the file will not load, a neutral monogram of the
// school's initials. Never another school's image: callers pass a URL from brandingUrl().
// `pending` keeps the space (no monogram flash) while the branding row is still loading.
function SchoolLogo({ src, name, size = 88, pending = false, className = "" }) {
  const [broken, setBroken] = useState(null);   // the src that failed to load
  if (pending) return <div className={`school-logo-box ${className}`} style={{ width: size, height: size }} aria-hidden="true" />;
  if (src && broken !== src) return (
    <img className={`school-logo ${className}`} src={src} alt={name ? `${name} logo` : "School logo"}
      width={size} height={size} style={{ width: size, height: size }} decoding="async" onError={() => setBroken(src)} />
  );
  return (
    <div className={`school-mono ${className}`} aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}>
      {schoolInitials(name)}
    </div>
  );
}

// The optional fair poster: always proportional (max-width + max-height, never stretched or
// cropped), lazy-loaded, and gone without a trace if the file cannot load.
function BrandPoster({ src, alt, maxH = "60vh", className = "" }) {
  const [broken, setBroken] = useState(null);
  if (!src || broken === src) return null;
  return (
    <figure className={`brand-poster ${className}`}>
      <img src={src} alt={alt || "Science fair poster"} loading="lazy" decoding="async"
        style={{ maxHeight: maxH }} onError={() => setBroken(src)} />
    </figure>
  );
}

// Decode an uploaded image (EXIF orientation applied) → { src, width, height, close }.
async function decodeBrandImage(file) {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { src: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close?.() };
    } catch { /* some browsers reject the options or the format — try an <img> */ }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  const ok = await new Promise(res => { img.onload = () => res(true); img.onerror = () => res(false); img.src = url; });
  if (!ok || !img.naturalWidth) { URL.revokeObjectURL(url); return null; }
  return { src: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
}
const canvasBlob = (canvas, type, q) => new Promise(res => canvas.toBlob(res, type, q));

// Shrink + re-encode a picked image in the browser before it is uploaded. Re-drawing through a
// canvas also guarantees the upload is a plain image (no SVG, no scripts, no metadata/GPS).
// Returns { blob, width, height, type } or { error } (a sentence for the admin).
async function prepareBrandImage(file, kind) {
  const spec = BRAND_SPECS[kind];
  if (!file) return { error: "No file was chosen." };
  if (/heic|heif/i.test(`${file.type} ${file.name}`))
    return { error: "iPhone HEIC photos can't be used. Take a screenshot of it, or export it as JPG, and pick that." };
  if (!BRAND_INPUT_TYPES.includes(file.type)) return { error: "Use a PNG, JPG or WebP image." };
  if (file.size > BRAND_MAX_INPUT) return { error: "That image is larger than 20 MB. Pick a smaller one." };
  const pic = await decodeBrandImage(file);
  if (!pic) return { error: "That file could not be read as an image." };
  if (Math.min(pic.width, pic.height) < spec.minSide) {
    pic.close();
    return { error: `That image is too small (${pic.width}×${pic.height}). Use one at least ${spec.minSide} px on each side.` };
  }
  let scale = Math.min(1, spec.max / Math.max(pic.width, pic.height));
  for (let attempt = 0; attempt < 4; attempt++) {
    const w = Math.max(1, Math.round(pic.width * scale)), h = Math.max(1, Math.round(pic.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(pic.src, 0, 0, w, h);
    let blob = await canvasBlob(canvas, "image/webp", spec.quality);
    if (!blob || blob.type !== "image/webp") {
      // This browser cannot write WebP (older Safari): PNG keeps a logo's transparency,
      // JPEG (on white) keeps a poster small.
      if (kind === "logo") blob = await canvasBlob(canvas, "image/png");
      else {
        ctx.globalCompositeOperation = "destination-over";
        ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, h);
        blob = await canvasBlob(canvas, "image/jpeg", spec.quality);
      }
    }
    if (blob && BRAND_EXT[blob.type] && blob.size <= BRAND_MAX_OUTPUT) {
      pic.close();
      return { blob, width: w, height: h, type: blob.type };
    }
    scale *= 0.75;
  }
  pic.close();
  return { error: "That image could not be made small enough to upload. Try a simpler image." };
}

function uid()      { return Math.random().toString(36).slice(2, 10); }
function genToken() { return Array.from({length:4}, () => Math.random().toString(36).slice(2,6).toUpperCase()).join("-"); }
function fmt(ts)    { return new Date(ts).toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" }); }
function fmtFull(ts){ return new Date(ts).toLocaleString([], { month:"short", day:"numeric", hour:"2-digit", minute:"2-digit" }); }
function fmtISO(ts) { return new Date(ts).toISOString(); }
function itId()     { return "EVT-" + Math.random().toString(36).slice(2,8).toUpperCase(); }

// ── DIAGNOSTIC CONTEXT (stamped on every IT-log entry) ──
// The build this page runs: "<commit>·<build time>" from vite.config.js (`__APP_BUILD__`).
// Installed apps keep a cached copy, so a judge's tablet can run an OLDER build than the one
// deployed — without this nothing said which code produced a log entry ("App Version: 1.0.0").
const APP_BUILD = typeof __APP_BUILD__ !== "undefined" ? __APP_BUILD__ : "unknown";
// One id per page load, so one device's events can be followed in order across the log.
const SESSION_ID = Math.random().toString(36).slice(2, 8).toUpperCase();
function isStandaloneApp() {
  try { return !!(window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true); }
  catch { return false; }
}
// ── "Is this app up to date?" (school landing page) — 2026-12-09 ──
// /version.json (written by vite.config.js at every build, never precached) names the NEWEST build;
// APP_BUILD is the one this page runs. An installed app on a tablet from last year keeps a cached copy
// and updates itself in the background (vite-plugin-pwa autoUpdate) — this line lets the organiser SEE
// that it did, and offers "Update now" when it has not. Read-only: it never touches any data.
//   status: idle | checking | current | outdated | unknown (offline / no answer) | updating
const UPDATE_TRIED_KEY = "sf_update_tried";   // sessionStorage: "Update now" was pressed in this app session
let verState = { status: "idle", latest: "" };
const verSubs = new Set();
function verSet(patch) { verState = { ...verState, ...patch }; verSubs.forEach((fn) => fn()); }
function verSubscribe(fn) { verSubs.add(fn); return () => { verSubs.delete(fn); }; }
function verSnapshot() { return verState; }
function checkAppVersion(force) {
  if (verState.status === "checking" || verState.status === "updating") return;
  if (!force && verState.status !== "idle") return;   // once per page load unless "Check again"
  verSet({ status: "checking" });
  fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((v) => {
      const latest = typeof v?.build === "string" ? v.build.slice(0, 80) : "";
      verSet(latest ? { status: latest === APP_BUILD ? "current" : "outdated", latest } : { status: "unknown", latest: "" });
    })
    .catch(() => verSet({ status: "unknown", latest: "" }));
}
// Read once at load: "Update now" was pressed before this restart (then a still-old version gets the
// "close the app completely" advice). At module level so nothing reads storage during render.
const UPDATE_TRIED_AT_LOAD = (() => {
  try { return typeof window !== "undefined" && window.sessionStorage.getItem(UPDATE_TRIED_KEY) === "1"; } catch { return false; }
})();
// "Update now": ask the service worker for the new version, then restart the page on it. The new
// worker takes over by itself (autoUpdate = skipWaiting), which restarts the page; the timer is the
// fallback when nothing new arrives. Only from a tap on the landing page — nothing is being typed there,
// and drafts / unsent scores live in localStorage, which a restart keeps.
function updateAppNow() {
  if (verState.status === "updating") return;
  verSet({ status: "updating" });
  try { window.sessionStorage.setItem(UPDATE_TRIED_KEY, "1"); } catch { /* best effort */ }
  let restarted = false;
  const restart = () => { if (!restarted) { restarted = true; window.location.reload(); } };
  const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : null;
  if (!sw) { restart(); return; }
  sw.addEventListener("controllerchange", restart);
  setTimeout(restart, 15000);
  sw.getRegistration()
    .then((reg) => (reg ? reg.update().then(() => reg) : null))
    .then((reg) => {
      if (reg?.waiting) reg.waiting.postMessage({ type: "SKIP_WAITING" });   // a worker parked by an older setup
      if (!reg || (!reg.installing && !reg.waiting)) restart();              // nothing new on its way: restart now
    })
    .catch(restart);
}
// IT-log entries a device could not write (offline, or the request failed). Kept on the device
// and sent with their original time once it is back online — before this, everything a judge's
// tablet logged while offline (SCORE_QUEUED included) was lost, so nobody could see it later.
// IT Logs loads the newest N entries (PostgREST caps a read at 1,000 rows anyway) and says so.
const IT_LOG_LOAD_MAX = 1000;
const IT_RANGES = [
  { id: "1h",  label: "last hour",     hours: 1 },
  { id: "2h",  label: "last 2 hours",  hours: 2 },
  { id: "24h", label: "last 24 hours", hours: 24 },
  { id: "all", label: "everything loaded", hours: 0 },
];
const IT_OUTBOX_KEY = "sf_it_outbox";
const IT_OUTBOX_MAX = 50;
function readItOutbox() {
  try { const q = JSON.parse(localStorage.getItem(IT_OUTBOX_KEY) || "[]"); return Array.isArray(q) ? q : []; }
  catch { return []; }
}
function writeItOutbox(rows) {
  try { localStorage.setItem(IT_OUTBOX_KEY, JSON.stringify(rows.slice(-IT_OUTBOX_MAX))); } catch { /* storage full / private mode */ }
}
function requiresAbstract(proj) { return (parseInt(proj?.grade) || 0) >= 5; }

// An unrun migration: the column / table does not exist yet. Module level because loaders
// (noteLoadError) use them too and those are declared earlier in App.
const MISSING_COL = (err) =>
  err && (err.code === "42703" || err.code === "PGRST204" || /column .* does not exist/i.test(err.message || ""));
const MISSING_TABLE = (err) =>
  err && (err.code === "42P01" || err.code === "PGRST205" || /could not find the table|relation .* does not exist/i.test(err.message || ""));

// "This RPC does not exist on this database" — as opposed to any other failure. Used to decide
// whether a compatibility fallback is allowed to run: a fallback that changes behaviour must
// never fire on a transient error (see syncJudgeAssignments, rule 68).
// PostgREST answers an unknown function with PGRST202 / 404; Postgres itself with 42883.
function MISSING_FN(err) {
  return !!err && (err.code === "PGRST202" || err.code === "42883" || err.code === "404" ||
    /could not find the function|function .* does not exist/i.test(err.message || ""));
}

// ── Last good copy of a school's PUBLIC data, per device (2026-11, FIXES_2026-11.md F4) ──
// A judge's tablet that is restarted with no connection used to show "School Not Found" (the
// school lookup failed and nothing was kept), and a failed rubric read silently gave judges the
// 42-point default form. Every successful read of the tables a judge needs is now kept here
// and stands in when the server cannot be reached. Only anon-readable tables, and project rows
// without any name columns — nothing that is not already public.
const CACHE_PREFIX = "sf_cache_";
function cacheSet(name, value) {
  try { localStorage.setItem(CACHE_PREFIX + name, JSON.stringify(value)); } catch { /* best effort */ }
}
function cacheGet(name) {
  try { const v = localStorage.getItem(CACHE_PREFIX + name); return v ? JSON.parse(v) : null; } catch { return null; }
}
// Wraps one read's { data, error }: a success is saved; a failure that is NOT an unrun migration
// returns the saved copy (with fromCache: true). An unrun migration passes through untouched, so
// the "migration needed" paths keep working.
// A project row as it may be kept on a device: never the pre-2026-10b name columns.
function publicProjectRow(r) {
  const out = { ...r };
  delete out.advisor_name;
  delete out.group_members;
  return out;
}
function cachedRead(name, res) {
  if (!res.error && res.data) { cacheSet(name, res.data); return res; }
  if (res.error && !MISSING_TABLE(res.error) && !MISSING_COL(res.error)) {
    const c = cacheGet(name);
    if (c) return { data: c, error: null, fromCache: true };
  }
  return res;
}

// CSV cell escaper. Always quotes, doubles inner quotes, and neutralises
// spreadsheet formula injection by prefixing a leading = + - @ with an apostrophe.
function csvCell(v) {
  if (v === null || v === undefined) return '""';
  const s = Array.isArray(v) ? v.join("; ") : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

// ── Projects CSV import (the file ⬇ Download Projects CSV produces) ─────────
// RFC 4180 reader: quoted cells, "" escapes, line breaks inside quotes, CRLF, a BOM, and
// the ';' delimiter Excel uses in comma-decimal locales. Returns an array of rows.
function parseCsv(text) {
  const src = String(text || "").replace(/^\uFEFF/, "");
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const delim = (firstLine.split(";").length > firstLine.split(",").length) ? ";" : ",";
  const rows = []; let row = []; let cell = ""; let q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(v => String(v).trim() !== ""));
}
// csvCell() prefixes a leading = + - @ with an apostrophe; take it back off.
function uncsvCell(v) {
  const s = String(v ?? "").trim();
  return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
}
// "Juan (Gr 8), Maria" (membersText format) → [{ name, grade }]
function parseMembersText(s) {
  return String(s || "").split(/[,;]/).map(x => x.trim()).filter(Boolean).map(x => {
    const m = x.match(/^(.*?)\s*\((?:gr(?:ade)?\.?\s*)?([^)]*)\)\s*$/i);
    return m ? { name: m[1].trim(), grade: normGrade(m[2]) } : { name: x, grade: "" };
  }).filter(m => m.name);
}
// Header → field. Matched case-insensitively on the start of the header text, so the
// exported headings and reasonable hand-made ones ("Number", "Teacher") both work.
const IMPORT_COLS = [
  ["num",         /^(project\s*#|project\s*n(o|um|umber)|#|n(o|um|umber)\b)/],
  ["title",       /^(title|project\s*title|project\s*name)/],
  ["dept",        /^(department|dept|division)/],
  ["cat",         /^(category|categor)/],
  ["grade",       /^grade/],
  ["room",        /^room/],
  ["advisor",     /^(teacher|adviser|advisor)/],
  ["members",     /^(students|student|members|team)/],
  ["description", /^(what they plan|description|investigat)/],
  ["motivation",  /^(why they chose|motivation|why)/],
];
// → { rows: [{ line, num, title, dept, cat, grade, room, advisor, members, description, motivation }], error }
function projectsFromCsv(text) {
  const all = parseCsv(text);
  if (all.length < 2) return { rows: [], error: "The file has no project rows." };
  const head = all[0].map(h => String(h).trim().toLowerCase());
  const at = {};
  IMPORT_COLS.forEach(([key, re]) => { const i = head.findIndex(h => re.test(h)); if (i >= 0 && !(key in at)) at[key] = i; });
  if (!("title" in at)) return { rows: [], error: "No \"Title\" column found. Use the file from ⬇ Download Projects CSV as a template." };
  if (all.length - 1 > 1000) return { rows: [], error: "Too many rows (over 1000). Split the file." };
  const get = (r, k) => (k in at ? uncsvCell(r[at[k]]) : "");
  const rows = all.slice(1).map((r, i) => ({
    line: i + 2, num: get(r, "num"), title: get(r, "title"), dept: get(r, "dept"), cat: get(r, "cat"),
    grade: get(r, "grade"), room: get(r, "room"), advisor: get(r, "advisor"),
    members: parseMembersText(get(r, "members")), description: get(r, "description"), motivation: get(r, "motivation"),
  }));
  return { rows, error: "" };
}

// ── Judging schedule CSV (2026-10p) ─────────────────────────────────────────
// The organiser's grid, saved from Excel as CSV: title rows, then a header row
//   Judge | Judge Name | Interviews | R1 8:30–8:37 | … | BREAK 9:02–9:07 | … | WRAP-UP 10:16–10:30
// then one row per judge ("Judge 7") with a project CODE per round ("—" = free). Header cells
// carry a line break inside the quotes ("R1\n8:30–8:37"); any dash between the times works.
// → { slots: [{ kind: "round"|"break", no?, label, start, end, col }], rows: [{ number, line, cells:
//     [{ round, code }] }], error }. Codes are matched to projects by the caller (projectCode()).
const SCHED_FREE = /^(?:[—–-]+|free|none)?$/i;
function parseScheduleCsv(text) {
  const all = parseCsv(String(text || ""));
  const norm = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
  const headAt = all.findIndex(r => /^judge$/i.test(norm(r[0])) && r.some(c => /^R\s*\d+\b/i.test(norm(c))));
  if (headAt < 0) return { slots: [], rows: [], error: "No header row found. The file needs a row starting with \"Judge\" and round columns like \"R1 8:30–8:37\"." };
  const slots = [];
  all[headAt].forEach((raw, col) => {
    const h = norm(raw);
    const t = h.match(/(\d{1,2}:\d{2})\s*[–—-]\s*(\d{1,2}:\d{2})/);
    const r = h.match(/^R\s*(\d{1,2})\b/i);
    if (r) slots.push({ kind: "round", no: parseInt(r[1], 10), label: `R${parseInt(r[1], 10)}`, start: t?.[1] || "", end: t?.[2] || "", col });
    else if (/^(break|lunch|wrap|recess|debrief)/i.test(h))
      slots.push({ kind: "break", label: h.replace(/\s*\d{1,2}:\d{2}.*$/, "") || "Break", start: t?.[1] || "", end: t?.[2] || "", col });
  });
  const rounds = slots.filter(s => s.kind === "round");
  if (!rounds.length) return { slots: [], rows: [], error: "No round columns (R1, R2, …) found in the header row." };
  if (new Set(rounds.map(s => s.no)).size !== rounds.length) return { slots: [], rows: [], error: "Two columns have the same round number." };
  const rows = [];
  for (let i = headAt + 1; i < all.length; i++) {
    const m = norm(all[i][0]).match(/^judge\s*0*(\d{1,3})$/i);
    if (!m) continue;   // notes, blank lines, the legend under the grid
    const cells = [];
    for (const s of rounds) {
      const code = norm(all[i][s.col]).toUpperCase();
      if (!SCHED_FREE.test(code)) cells.push({ round: s.no, code });
    }
    rows.push({ number: parseInt(m[1], 10), line: i + 1, cells });
  }
  if (!rows.length) return { slots: [], rows: [], error: "No judge rows found (rows starting with \"Judge 1\", \"Judge 2\", …)." };
  return { slots, rows, error: "" };
}

// ── Schedule TEMPLATE (2026-11) — a blank grid in exactly the layout parseScheduleCsv() reads ──
// Times are worked out from a few numbers so a school never types "R7 9:23–9:30" by hand:
// visit length, the gap between visits, which rounds are followed by a break, the wrap-up.
// A break starts one gap after the round before it and the next round starts when it ends;
// the defaults reproduce the 2026-27 Dishchii'bikoh day exactly (8:30, 7 + 1 min, 12 rounds,
// breaks after R4 and R8 of 5 min, a 14-min wrap-up → 8:30–8:37 … BREAK 9:02–9:07 … 10:16–10:30).
const SCHED_TPL_DEFAULT = { start: "8:30", visit: "7", gap: "1", rounds: "12", breaksAfter: "4, 8", breakMin: "5", wrapMin: "14" };
function schedTemplateSlots(o) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(o.start || "").trim());
  const visit = parseInt(o.visit, 10), gap = parseInt(o.gap, 10), rounds = parseInt(o.rounds, 10);
  const breakMin = parseInt(o.breakMin, 10), wrapMin = parseInt(o.wrapMin, 10);
  const after = String(o.breaksAfter || "").split(/[\s,;]+/).filter(Boolean).map(Number);
  if (!m || +m[1] > 23 || +m[2] > 59) return { error: "Start time must look like 8:30." };
  if (!(visit >= 1 && visit <= 60)) return { error: "Minutes per visit must be 1–60." };
  if (!(gap >= 0 && gap <= 30)) return { error: "Minutes between visits must be 0–30." };
  if (!(rounds >= 1 && rounds <= 40)) return { error: "Rounds must be 1–40." };
  if (after.some(n => !(Number.isInteger(n) && n >= 1 && n < rounds))) return { error: `Breaks go after a round from 1 to ${rounds - 1} (e.g. "4, 8").` };
  if (after.length && !(breakMin >= 1 && breakMin <= 120)) return { error: "Break length must be 1–120 minutes." };
  if (!(wrapMin >= 0 && wrapMin <= 120)) return { error: "Wrap-up must be 0–120 minutes (0 = none)." };
  const fmt = (t) => `${Math.floor(t / 60) % 24}:${String(t % 60).padStart(2, "0")}`;
  const slots = []; let t = +m[1] * 60 + +m[2];
  for (let r = 1; r <= rounds; r++) {
    slots.push({ kind: "round", label: `R${r}`, start: fmt(t), end: fmt(t + visit) });
    t += visit;
    if (after.includes(r)) { slots.push({ kind: "break", label: "BREAK", start: fmt(t + gap), end: fmt(t + gap + breakMin) }); t += gap + breakMin; }
    else if (r < rounds) t += gap;
  }
  if (wrapMin > 0) slots.push({ kind: "break", label: "WRAP-UP", start: fmt(t + gap), end: fmt(t + gap + wrapMin) });
  return { slots, error: "" };
}
// judges: [{ number, label }], projects: [{ code, dept, title, booth }] — no student names, ever.
function schedTemplateCsv({ schoolName, slots, judges, projects }) {
  const rows = [
    [`${schoolName || "Science fair"} — JUDGING SCHEDULE`],
    ["Put a project CODE (from the list under the grid) in each round cell. \"—\" or empty = the judge is free. Do not change the header row. Save as CSV (File → Save As → CSV UTF-8), then Setup → 📅 Judging schedule → ⬆ Import schedule (CSV)."],
    [],
    ["Judge", "Judge Name\n(optional)", "Interviews", ...slots.map(s => `${s.label}\n${s.start}–${s.end}`)],
    ...judges.map(j => [`Judge ${j.number}`, j.label || "", "", ...slots.map(s => s.kind === "round" ? "" : s.label === "BREAK" ? "COMMON BREAK" : "WRAP-UP & DEBRIEF")]),
    [],
    ["PROJECT CODES — copy these into the grid (this list is ignored on import)"],
    ["Code", "Department", "Title", "Booth"],
    ...projects.map(p => [p.code, p.dept, p.title, p.booth || ""]),
  ];
  return String.fromCharCode(0xFEFF) + rows.map(r => r.map(csvCell).join(",")).join("\r\n");
}

// Read a criterion value from a score row. v2 stores { criteria: {...} };
// legacy v1 rows / backups stored the criterion ids as flat top-level fields.
function critVal(scoreOrEntry, rid) {
  const src = scoreOrEntry?.criteria || scoreOrEntry || {};
  const v = src[rid];
  return v === undefined || v === null ? "" : v;
}

// IT log levels + modules
const IT_LEVELS  = ["ERROR","WARN","INFO","DEBUG"];
const IT_MODULES = { AUTH:"AUTH", JUDGE:"JUDGE", SCORE:"SCORE", ADMIN:"ADMIN", SHARE:"SHARE", SYSTEM:"SYSTEM", DB:"DB" };

// ─────────────────────────────────────────────
// SEED DEMO DATA
// ─────────────────────────────────────────────
const SEED_JUDGES = [
  { id:"j_a", alias:"Bold Falcon",  projects:["p1","p2","p3","p4"], joinedAt: Date.now()-3600000 },
  { id:"j_b", alias:"Wise Owl",     projects:["p3","p4","p5","p6"], joinedAt: Date.now()-2400000 },
  { id:"j_c", alias:"Swift Eagle",  projects:["p5","p6","p7","p8"], joinedAt: Date.now()-1800000 },
];
const SEED_SCORES = {
  "j_a_p1":{ presentation:4,testable_q:3,background:2,hypothesis:2,variables:3,materials:3,data:4,analysis:4,conclusion:3,abstract:4, notes:"Excellent methodology.", time:Date.now()-3000000 },
  "j_a_p2":{ presentation:4,testable_q:2,background:2,hypothesis:2,variables:2,materials:2,data:4,analysis:4,conclusion:2,abstract:2, notes:"Good work.",             time:Date.now()-2700000 },
  "j_b_p3":{ presentation:6,testable_q:3,background:3,hypothesis:3,variables:3,materials:3,data:6,analysis:6,conclusion:3,abstract:6, notes:"Impressive ML work.",    time:Date.now()-2000000 },
  "j_b_p4":{ presentation:4,testable_q:2,background:2,hypothesis:2,variables:2,materials:2,data:4,analysis:4,conclusion:2,abstract:4, notes:"Creative concept.",      time:Date.now()-1700000 },
  "j_c_p5":{ presentation:4,testable_q:2,background:2,hypothesis:2,variables:3,materials:3,data:4,analysis:4,conclusion:2,abstract:4, notes:"Solid research.",        time:Date.now()-1200000 },
  "j_c_p6":{ presentation:6,testable_q:3,background:3,hypothesis:3,variables:3,materials:3,data:6,analysis:6,conclusion:3,abstract:6, notes:"Outstanding project.",   time:Date.now()-900000  },
};
const SEED_LOG = [
  { time:Date.now()-900000,  msg:"Swift Eagle submitted score for Project #006" },
  { time:Date.now()-1200000, msg:"Swift Eagle submitted score for Project #005" },
  { time:Date.now()-1700000, msg:"Wise Owl submitted score for Project #004"   },
  { time:Date.now()-2000000, msg:"Wise Owl submitted score for Project #003"   },
  { time:Date.now()-2700000, msg:"Bold Falcon submitted score for Project #002" },
  { time:Date.now()-3000000, msg:"Bold Falcon submitted score for Project #001" },
];

const SEED_IT = [
  { id:"EVT-A1B2C3", ts:Date.now()-3610000, level:"INFO",  module:"SYSTEM", event:"APP_BOOT",           detail:"Application initialized successfully",                          payload:{ env:"production", version:"1.0.0", judges:0, projects:8 } },
  { id:"EVT-D4E5F6", ts:Date.now()-3605000, level:"DEBUG", module:"DB",     event:"DB_CONNECT",         detail:"Database connection established",                               payload:{ host:"supabase.co", latency_ms:42, pool:5 } },
  { id:"EVT-G7H8I9", ts:Date.now()-3600000, level:"INFO",  module:"AUTH",   event:"JUDGE_REGISTERED",   detail:"New judge registered with valid invite code",                   payload:{ judgeId:"j_a", alias:"Bold Falcon", assignedProjects:["p1","p2","p3","p4"] } },
  { id:"EVT-J0K1L2", ts:Date.now()-2410000, level:"WARN",  module:"AUTH",   event:"INVALID_INVITE_CODE",detail:"Failed registration attempt with wrong invite code",            payload:{ attemptedCode:"TEST123", ip:"192.168.1.44", timestamp: fmtISO(Date.now()-2410000) } },
  { id:"EVT-M3N4O5", ts:Date.now()-2400000, level:"INFO",  module:"AUTH",   event:"JUDGE_REGISTERED",   detail:"New judge registered with valid invite code",                   payload:{ judgeId:"j_b", alias:"Wise Owl", assignedProjects:["p3","p4","p5","p6"] } },
  { id:"EVT-P6Q7R8", ts:Date.now()-1800000, level:"INFO",  module:"AUTH",   event:"JUDGE_REGISTERED",   detail:"New judge registered with valid invite code",                   payload:{ judgeId:"j_c", alias:"Swift Eagle", assignedProjects:["p5","p6","p7","p8"] } },
  { id:"EVT-S9T0U1", ts:Date.now()-3000000, level:"INFO",  module:"SCORE",  event:"SCORE_SUBMITTED",    detail:"Judge submitted score for assigned project",                    payload:{ judgeId:"j_a", projectId:"p1", total:83, rubric:{method:17,research:13,data:16,results:17,display:12,creativity:8} } },
  { id:"EVT-V2W3X4", ts:Date.now()-2700000, level:"INFO",  module:"SCORE",  event:"SCORE_SUBMITTED",    detail:"Judge submitted score for assigned project",                    payload:{ judgeId:"j_a", projectId:"p2", total:73, rubric:{method:15,research:11,data:14,results:15,display:11,creativity:7} } },
  { id:"EVT-Y5Z6A7", ts:Date.now()-2000000, level:"INFO",  module:"SCORE",  event:"SCORE_SUBMITTED",    detail:"Judge submitted score for assigned project",                    payload:{ judgeId:"j_b", projectId:"p3", total:89, rubric:{method:18,research:14,data:18,results:17,display:13,creativity:9} } },
  { id:"EVT-B8C9D0", ts:Date.now()-1700000, level:"INFO",  module:"SCORE",  event:"SCORE_SUBMITTED",    detail:"Judge submitted score for assigned project",                    payload:{ judgeId:"j_b", projectId:"p4", total:73, rubric:{method:14,research:12,data:13,results:14,display:12,creativity:8} } },
  { id:"EVT-E1F2G3", ts:Date.now()-1200000, level:"INFO",  module:"SCORE",  event:"SCORE_SUBMITTED",    detail:"Judge submitted score for assigned project",                    payload:{ judgeId:"j_c", projectId:"p5", total:81, rubric:{method:16,research:13,data:15,results:16,display:14,creativity:7} } },
  { id:"EVT-H4I5J6", ts:Date.now()-900000,  level:"INFO",  module:"SCORE",  event:"SCORE_SUBMITTED",    detail:"Judge submitted score for assigned project",                    payload:{ judgeId:"j_c", projectId:"p6", total:92, rubric:{method:19,research:14,data:17,results:18,display:14,creativity:10} } },
  { id:"EVT-K7L8M9", ts:Date.now()-500000,  level:"WARN",  module:"AUTH",   event:"ADMIN_LOGIN_FAILED", detail:"Admin login attempted with incorrect password",                 payload:{ ip:"10.0.0.12", attempt:1 } },
  { id:"EVT-N0O1P2", ts:Date.now()-490000,  level:"INFO",  module:"AUTH",   event:"ADMIN_LOGIN_SUCCESS",detail:"Admin authenticated successfully",                              payload:{ ip:"10.0.0.12", sessionToken:"adm_***masked***" } },
  { id:"EVT-Q3R4S5", ts:Date.now()-200000,  level:"DEBUG", module:"DB",     event:"DB_QUERY",           detail:"Score read query executed",                                    payload:{ table:"scores", rows:6, latency_ms:8 } },
  { id:"EVT-T6U7V8", ts:Date.now()-100000,  level:"WARN",  module:"SCORE",  event:"ANOMALY_DETECTED",   detail:"Score deviation exceeds threshold between judges for project",  payload:{ projectId:"p1", scores:[83,92], avg:87.5, deviation:8.5, threshold:20 } },
];

// ─────────────────────────────────────────────
// CSS
// ─────────────────────────────────────────────
const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Merriweather:wght@400;700;900&family=Source+Sans+3:wght@300;400;500;600;700&family=DM+Mono:wght@400;500&display=swap');
  *{box-sizing:border-box;margin:0;padding:0;}
  :root{
    --bg:#ffffff;--s1:#f8fafc;--s2:#f1f5f9;--bd:#e2e8f0;
    --navy:#1e3a5f;--navy-l:#2d5a8e;
    --text:#1e293b;--dim:#64748b;
    --green:#059669;--green-l:#d1fae5;--red:#dc2626;--red-l:#fee2e2;--amber:#d97706;--amber-l:#fef3c7;
    --blue:#2563eb;--blue-l:#dbeafe;--purple:#7c3aed;--purple-l:#ede9fe;
    --r:12px;
    --ff-d:'Merriweather',Georgia,serif;
    --ff-b:'Source Sans 3','Source Sans Pro',sans-serif;
    --ff-m:'DM Mono',monospace;
    --shadow:0 1px 3px rgba(0,0,0,.06),0 1px 2px rgba(0,0,0,.04);
    --shadow-md:0 4px 12px rgba(0,0,0,.07),0 2px 4px rgba(0,0,0,.04);
    --shadow-lg:0 10px 30px rgba(0,0,0,.08),0 4px 8px rgba(0,0,0,.04);
  }
  body{background:var(--bg);color:var(--text);font-family:var(--ff-b);font-size:16px;line-height:1.6;overflow-x:hidden;}
  #root{min-height:100vh;position:relative;isolation:isolate;}
  #root::before{
    content:"";
    position:fixed;
    inset:0;
    z-index:-3;
    pointer-events:none;
    background:
      radial-gradient(1200px 800px at 8% -18%, #bfdbfe 0%, transparent 62%),
      radial-gradient(1000px 680px at 96% 8%, #bae6fd 0%, transparent 60%),
      linear-gradient(135deg, #edf7ff 0%, #e6f1ff 42%, #f8fbff 100%);
    animation:bgShift 18s ease-in-out infinite alternate;
  }
  .app{min-height:100vh;position:relative;z-index:1;isolation:isolate;}
  @keyframes bgShift {
    0% {
      transform: translate3d(0,0,0) scale(1);
      filter: saturate(1);
    }
    100% {
      transform: translate3d(0,-14px,0) scale(1.025);
      filter: saturate(1.08);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    #root::before{animation:none;}
  }
  .center{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;padding:1.5rem;}
  .inner{width:100%;max-width:580px;}

  /* LANDING */
  .glow{position:fixed;top:-200px;left:50%;transform:translateX(-50%);width:700px;height:500px;
    background:radial-gradient(ellipse at 50% 0%,#1e3a5f10 0%,transparent 70%);pointer-events:none;}
  .glow.purple{background:radial-gradient(ellipse at 50% 0%,#1e3a5f08 0%,transparent 70%);}
  .school-banner{display:flex;flex-direction:column;align-items:center;gap:.6rem;margin-bottom:2rem;}
  .school-banner img{width:88px;height:88px;object-fit:contain;filter:drop-shadow(0 4px 12px rgba(30,58,95,.15));}

  /* SCHOOL BRANDING (2026-10l) — logo, monogram fallback, poster. Images keep their proportions:
     logos are contained in a square box, posters get max-width + max-height, never a fixed size. */
  .school-logo{display:block;object-fit:contain;flex:none;max-width:100%;}
  .school-logo-box{flex:none;}
  .school-mono{display:flex;align-items:center;justify-content:center;flex:none;border-radius:50%;
    background:linear-gradient(135deg,var(--navy),var(--navy-l));color:#fff;font-family:var(--ff-d);font-weight:700;
    letter-spacing:.02em;line-height:1;box-shadow:0 4px 12px rgba(30,58,95,.18);user-select:none;}
  .reg-logo,.pub-logo{margin:0 auto .75rem;}
  .brand-poster{margin:0 auto 1.5rem;width:100%;display:flex;justify-content:center;}
  .brand-poster img{display:block;width:auto;height:auto;max-width:100%;object-fit:contain;border-radius:12px;
    border:1px solid var(--bd);box-shadow:var(--shadow);background:var(--s1);}
  .land-poster{width:100%;max-width:760px;margin-top:2.25rem;}
  .land-poster .brand-poster{margin-bottom:0;}
  .brand-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:1rem;}
  .brand-item{border:1px solid var(--bd);border-radius:10px;padding:1rem;background:var(--s1);min-width:0;}
  .brand-item-h{font-weight:700;color:var(--navy);margin-bottom:.6rem;}
  .brand-item-h span{font-weight:400;color:var(--dim);font-size:.85rem;}
  .brand-preview{display:flex;align-items:center;justify-content:center;border:1px dashed var(--bd);border-radius:8px;
    background:#fff;padding:.75rem;margin-bottom:.7rem;overflow:hidden;}
  .brand-preview.logo{height:124px;}
  .brand-preview.logo img{width:96px;height:96px;object-fit:contain;}
  .brand-preview.poster{min-height:124px;}
  .brand-preview.poster img{display:block;max-width:100%;max-height:220px;width:auto;height:auto;object-fit:contain;border-radius:6px;}
  .brand-empty{color:var(--dim);font-size:.85rem;}
  .brand-meta{font-size:.8rem;color:var(--text);margin-bottom:.5rem;overflow-wrap:anywhere;}
  .brand-meta span{color:var(--dim);}
  .brand-acts{display:flex;flex-wrap:wrap;gap:.45rem;align-items:center;margin-bottom:.5rem;}
  .brand-confirm{display:flex;flex-wrap:wrap;align-items:center;gap:.45rem;font-size:.82rem;color:var(--red);}
  .brand-hint{font-size:.76rem;color:var(--dim);line-height:1.45;}
  .brand-ok{margin-top:.5rem;font-size:.82rem;color:var(--green);background:var(--green-l);border-radius:8px;padding:.45rem .65rem;}
  .brand-err{margin-top:.5rem;font-size:.82rem;color:var(--red);background:var(--red-l);border-radius:8px;padding:.45rem .65rem;}
  .brand-file{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;}
  .school-name{font-family:var(--ff-d);font-size:clamp(1rem,3.5vw,1.25rem);font-weight:700;
    color:var(--navy);text-align:center;letter-spacing:.01em;line-height:1.25;}
  .school-name span{color:var(--navy-l);}
  .school-div{width:48px;height:2px;background:linear-gradient(90deg,transparent,var(--navy),transparent);margin:.2rem 0;}
  .land-badge{font-family:var(--ff-m);font-size:.75rem;letter-spacing:.15em;color:var(--navy);
    border:1px solid var(--bd);border-radius:100px;padding:.35rem 1.1rem;margin-bottom:2rem;display:inline-block;
    background:var(--s1);}
  .land-h1{font-family:var(--ff-d);font-size:clamp(2rem,6vw,3.2rem);font-weight:900;text-align:center;
    line-height:1.15;margin-bottom:.9rem;color:var(--navy);}
  .land-h1 span{color:var(--green);}
  .land-p{color:var(--dim);text-align:center;max-width:420px;line-height:1.7;margin-bottom:3rem;font-size:1.05rem;}
  .role-grid{display:grid;grid-template-columns:1fr 1fr;gap:1rem;width:100%;max-width:500px;}
  .role-grid.three{grid-template-columns:1fr 1fr;}
  @media(max-width:440px){.role-grid{grid-template-columns:1fr;}}
  .role-card{background:var(--bg);border:1px solid var(--bd);border-radius:var(--r);padding:1.75rem 1.5rem;
    cursor:pointer;transition:all .2s;text-align:center;box-shadow:var(--shadow);}
  .role-card:hover{border-color:var(--navy);transform:translateY(-2px);box-shadow:var(--shadow-lg);}
  .role-card.adm:hover{border-color:var(--navy);}
  .role-card.pub{grid-column:span 2;display:flex;align-items:center;gap:1.5rem;text-align:left;
    background:linear-gradient(135deg,#f0fdf4 0%,#ffffff 60%);border-color:var(--green);}
  .role-card.pub:hover{border-color:var(--green);box-shadow:var(--shadow-lg);}
  .role-card.pub .ico{font-size:3rem;flex-shrink:0;}
  .role-card .ico{font-size:2.4rem;margin-bottom:.65rem;}
  .role-card .role-portrait{display:block;width:76px;height:76px;margin:0 auto .65rem;}
  .role-card h3{font-size:1.1rem;font-weight:700;margin-bottom:.25rem;color:var(--navy);}
  .role-card p{font-size:.9rem;color:var(--dim);}
  .pub-pill{display:inline-flex;align-items:center;gap:.35rem;background:var(--green-l);border:1px solid #05966930;
    color:var(--green);font-size:.75rem;font-family:var(--ff-m);padding:.25rem .7rem;border-radius:100px;margin-bottom:.3rem;}
  .demo-hint{margin-top:2rem;font-size:.8rem;color:var(--dim);text-align:center;}
  .demo-hint strong{color:var(--navy);font-family:var(--ff-m);}

  /* SHARED */
  .back{background:none;border:none;color:var(--dim);cursor:pointer;font-family:var(--ff-b);
    font-size:.95rem;margin-bottom:1.5rem;padding:.55rem .25rem .55rem 0;min-height:44px;display:flex;align-items:center;gap:.3rem;}
  .back:hover{color:var(--text);}
  .pw-forgot{display:block;margin:.35rem auto 0;min-height:44px;padding:.5rem .25rem;background:none;border:none;
    color:var(--navy-l);font-family:var(--ff-b);font-size:.88rem;text-decoration:underline;cursor:pointer;}
  .pw-forgot:hover{color:var(--navy);}
  .pw-forgot:disabled{opacity:.5;cursor:default;}
  .pw-reset{border-top:1px solid var(--bd);margin-top:.5rem;padding-top:.9rem;}
  .pw-note{font-size:.82rem;color:var(--dim);line-height:1.45;margin:.45rem 0 .2rem;}
  .pw-ok{color:var(--green);font-size:.88rem;line-height:1.45;margin-top:.5rem;}
  .card{background:var(--bg);border:1px solid var(--bd);border-radius:var(--r);padding:1.5rem;
    margin-bottom:.85rem;box-shadow:var(--shadow);}
  .lbl{font-size:.8rem;font-family:var(--ff-m);letter-spacing:.08em;color:var(--dim);text-transform:uppercase;margin-bottom:.5rem;}
  input[type=text],input[type=password],input[type=email]{width:100%;background:var(--bg);border:1.5px solid var(--bd);
    border-radius:8px;padding:.85rem 1rem;color:var(--text);font-family:var(--ff-b);font-size:1.05rem;outline:none;transition:border-color .2s;}
  input[type=text]:read-only{color:var(--navy);font-family:var(--ff-m);font-size:.9rem;letter-spacing:.03em;cursor:default;background:var(--s1);}
  input:focus{border-color:var(--navy);}
  .err{color:var(--red);font-size:.9rem;margin-top:.4rem;}
  .judge-num-hit{margin-top:.45rem;padding:.5rem .75rem;border-radius:8px;background:var(--green-l);color:var(--green);font-size:.92rem;text-align:center;}
  .judge-num-miss{margin-top:.45rem;padding:.5rem .75rem;border-radius:8px;background:var(--amber-l);color:var(--amber);font-size:.88rem;text-align:center;}
  .imp-panel{margin-top:1rem;}
  .imp-map{margin-top:.8rem;padding:.65rem .75rem;border:1px solid var(--amber);background:var(--amber-l);border-radius:8px;}
  .imp-map-row{display:flex;align-items:center;gap:.6rem;flex-wrap:wrap;margin-top:.35rem;font-size:.86rem;}
  .imp-map-row select{width:auto;min-width:180px;}
  .imp-tbl td{vertical-align:top;}
  .imp-tbl tr.imp-saved td{opacity:.6;}
  .imp-tbl tr.imp-err td{background:var(--red-l);}
  .code-fmt{display:flex;gap:.4rem;flex-wrap:wrap;align-items:center;margin-bottom:.45rem;}
  .code-fmt input[type=text]{flex:1 1 220px;max-width:340px;font-family:var(--ff-m);}
  .code-token{font-family:var(--ff-m);font-size:.76rem;padding:.3rem .5rem;border:1px solid var(--bd);border-radius:6px;background:var(--s1);color:var(--navy);cursor:pointer;}
  .code-token:hover{border-color:var(--navy);}
  .code-legend{display:flex;flex-wrap:wrap;gap:.35rem 1rem;font-size:.76rem;color:var(--dim);margin-bottom:.55rem;}
  .code-examples{display:flex;flex-direction:column;gap:.2rem;font-size:.82rem;margin:.3rem 0 .2rem;}
  .code-ex{font-family:var(--ff-m);font-weight:600;color:var(--navy);}
  .rub-section-head{font-family:var(--ff-d);font-size:1rem;color:var(--navy);margin:1.1rem 0 .45rem;padding-bottom:.25rem;border-bottom:2px solid var(--bd);}
  .rub-lib{display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;margin-bottom:.9rem;}
  .rub-lib select{width:auto;min-width:220px;}
  .rub-lib-meta{font-size:.8rem;color:var(--dim);margin-bottom:1rem;line-height:1.5;}
  .jh-dept-head{font-family:var(--ff-m);font-size:.74rem;letter-spacing:.06em;text-transform:uppercase;color:var(--navy);
    background:var(--s2);padding:.35rem .75rem;border-radius:6px;margin:.6rem 0 .3rem;}
  .jn-max{display:flex;align-items:center;gap:.5rem;flex-wrap:wrap;margin-bottom:.7rem;font-size:.86rem;}
  .jn-max input[type=number]{width:72px;text-align:center;}
  .jn-max-hint{font-size:.76rem;color:var(--dim);}
  .jn-modes{display:flex;flex-direction:column;gap:.4rem;margin-bottom:.75rem;}
  .jn-mode{display:flex;gap:.55rem;align-items:flex-start;padding:.55rem .7rem;border:1.5px solid var(--bd);border-radius:8px;cursor:pointer;font-size:.84rem;line-height:1.45;}
  .jn-mode.on{border-color:var(--navy);background:var(--s1);}
  .jn-mode input{margin-top:.2rem;width:auto;}
  .jn-ft{display:flex;align-items:center;gap:.3rem;font-size:.82rem;color:var(--dim);}
  .jn-ft input[type=number]{width:64px;text-align:center;}
  .jn-cover{margin-top:.4rem;padding:.6rem .75rem;border:1px solid var(--bd);border-radius:8px;background:var(--s1);}
  .jn-cover-row{display:flex;gap:.75rem;align-items:baseline;font-size:.83rem;padding:.15rem 0;}
  .jn-cover-row.unused{color:var(--amber);}
  .jn-cover-num{min-width:100px;font-family:var(--ff-m);color:var(--navy);}
  .jn-cover-depts{flex:1;min-width:0;}
  .jn-cover-load{color:var(--dim);font-size:.78rem;white-space:nowrap;}
  @media (max-width:520px){ .jn-cover-row{flex-wrap:wrap;} .jn-cover-num{min-width:0;} .jn-ft{flex-basis:100%;} }
  .setup-jlink{text-decoration:none;color:var(--dim);}
  .setup-jlink:hover{color:var(--navy);text-decoration:underline;}
  .setup-jshare{font-size:.72rem;color:var(--dim);}
  /* Setup → Judges "Suggested setup" card (rule 73) */
  .sug-card{margin-top:.8rem;padding:.85rem;border:1px solid var(--bd);border-radius:var(--r);background:var(--s1);}
  .sug-head{display:flex;align-items:center;gap:.9rem;flex-wrap:wrap;margin-bottom:.6rem;}
  .sug-head input[type=text],.sug-head select{display:inline-block;width:auto;margin-right:.3rem;}
  .sug-lab{font-size:.74rem;color:var(--dim);}
  .sug-tbl{width:100%;border-collapse:collapse;font-size:.82rem;}
  .sug-tbl th,.sug-tbl td{text-align:left;padding:.35rem .5rem;border-bottom:1px solid var(--bd);}
  .sug-tbl th{font-size:.7rem;text-transform:uppercase;letter-spacing:.04em;color:var(--dim);font-weight:600;}
  .sug-sum{margin-top:.55rem;padding:.5rem .65rem;border-radius:8px;background:var(--blue-l);color:var(--navy);font-size:.82rem;line-height:1.6;}
  .sug-note{font-size:.76rem;color:var(--dim);margin-top:.55rem;line-height:1.65;}
  .roster-tbl th, .roster-tbl td{text-align:center;padding:.3rem .4rem;font-size:.8rem;}
  .roster-tbl th:first-child, .roster-tbl td:first-child{text-align:left;white-space:nowrap;font-family:var(--ff-m);color:var(--navy);}
  .roster-tbl td input[type=checkbox]{width:18px;height:18px;cursor:pointer;}
  .roster-tbl td input[type=text]{min-width:120px;font-size:.78rem;padding:.25rem .4rem;}
  .roster-tbl th select{margin-top:.3rem;font-size:.7rem;min-width:0;max-width:150px;}
  .roster-sub{font-weight:400;font-size:.7rem;color:var(--dim);}
  .roster-tbl tr.roster-empty td:first-child{color:var(--dim);}
  .panel-card .panel-head{display:flex;justify-content:space-between;align-items:flex-start;gap:.6rem;flex-wrap:wrap;margin-bottom:.4rem;}
  .jn-rows{display:flex;flex-direction:column;gap:.4rem;margin:.6rem 0 .85rem;}
  .jn-row{display:flex;align-items:center;gap:.75rem;padding:.45rem .65rem;border:1px solid var(--bd);border-radius:8px;background:var(--bg);}
  .jn-row .jn-name{flex:1;min-width:0;font-weight:600;color:var(--navy);}
  .jn-row input[type=number]{width:72px;text-align:center;}
  .jn-row .jn-range{min-width:118px;text-align:right;font-family:var(--ff-m);font-size:.82rem;color:var(--dim);}
  .jn-row .jn-range.none{color:var(--amber);}
  @media (max-width:520px){ .jn-row{flex-wrap:wrap;} .jn-row .jn-name{flex-basis:100%;} .jn-row .jn-range{min-width:0;flex:1;} }
  textarea{width:100%;background:var(--bg);border:1.5px solid var(--bd);border-radius:8px;
    padding:.85rem 1rem;color:var(--text);font-family:var(--ff-b);font-size:1rem;
    outline:none;resize:vertical;min-height:90px;transition:border-color .2s;}
  textarea:focus{border-color:var(--navy);}
  .btn{display:inline-flex;align-items:center;justify-content:center;gap:.5rem;background:var(--navy);
    color:#fff;border:none;border-radius:8px;padding:.9rem 1.5rem;font-family:var(--ff-b);
    font-size:1rem;font-weight:600;cursor:pointer;transition:all .2s;width:100%;box-shadow:var(--shadow);}
  .btn:hover{background:var(--navy-l);box-shadow:var(--shadow-md);}
  .btn:disabled{opacity:.4;cursor:not-allowed;}
  .btn.sec{background:var(--bg);color:var(--text);border:1.5px solid var(--bd);box-shadow:none;}
  .btn.sec:hover{border-color:var(--dim);background:var(--s1);}
  .btn.purple{background:var(--purple);color:#fff;}
  .btn.purple:hover{background:#6d28d9;}
  .btn.danger{background:var(--red);color:#fff;}
  .btn.danger:hover{background:#b91c1c;}
  .btn.sm{width:auto;padding:.5rem 1rem;font-size:.9rem;min-height:44px;}
  .btn-row{display:flex;gap:.6rem;flex-wrap:wrap;}
  .pbar{background:var(--bd);border-radius:100px;overflow:hidden;}
  .pfill{background:linear-gradient(90deg,var(--green),#34d399);border-radius:100px;transition:width .5s ease;}
  .badge{display:inline-block;font-size:.75rem;font-family:var(--ff-m);padding:.25rem .7rem;border-radius:100px;font-weight:500;}
  .bg{background:var(--green-l);color:var(--green);}
  .ba{background:var(--amber-l);color:var(--amber);}
  .br{background:var(--red-l);color:var(--red);}
  .bb{background:var(--blue-l);color:var(--blue);}
  .bp{background:var(--purple-l);color:var(--purple);}

  /* TOGGLE */
  .toggle-wrap{display:flex;align-items:center;justify-content:space-between;padding:.65rem 0;}
  .toggle{position:relative;width:48px;height:26px;flex-shrink:0;}
  .toggle input{opacity:0;width:0;height:0;}
  .toggle-slider{position:absolute;inset:0;background:var(--bd);border-radius:100px;cursor:pointer;transition:.2s;}
  .toggle-slider:before{content:"";position:absolute;width:20px;height:20px;left:3px;top:3px;
    background:#fff;border-radius:50%;transition:.2s;box-shadow:0 1px 3px rgba(0,0,0,.15);}
  .toggle input:checked + .toggle-slider{background:var(--green);}
  .toggle input:checked + .toggle-slider:before{transform:translateX(22px);}

  /* JUDGE */
  .jh-top{display:flex;align-items:center;justify-content:space-between;margin-bottom:1.5rem;}
  .alias-tag{font-family:var(--ff-m);font-size:.82rem;background:var(--s1);border:1px solid var(--bd);
    color:var(--navy);padding:.35rem .9rem;border-radius:100px;font-weight:500;}
  .proj-list{padding:.25rem;}
  .proj-item{display:flex;align-items:center;gap:1rem;padding:1rem .85rem;border-radius:10px;
    cursor:pointer;transition:all .15s;border:1px solid transparent;}
  .proj-item:hover{background:var(--s1);border-color:var(--bd);}
  /* The project code is how a judge finds the booth (2026-10-21: "more emphasized"). */
  .proj-num{font-family:var(--ff-m);font-size:.95rem;color:var(--navy);min-width:38px;font-weight:700;
    background:var(--blue-l);padding:.2rem .5rem;border-radius:6px;white-space:nowrap;letter-spacing:.02em;}
  .proj-info{flex:1;}
  .proj-title{font-size:1rem;font-weight:600;margin-bottom:.2rem;line-height:1.35;color:var(--text);}
  .proj-meta{font-size:.85rem;color:var(--dim);}
  .proj-st{font-size:.8rem;font-family:var(--ff-m);padding:.25rem .65rem;border-radius:100px;white-space:nowrap;}
  .st-done{background:var(--green-l);color:#065f46;}
  .st-pend{background:var(--s2);color:#475569;}
  .st-draft{background:var(--amber-l);color:#92400e;font-weight:600;}
  .st-queued{background:var(--amber-l);color:#92400e;font-weight:600;}
  .st-noshow{background:var(--s2);color:#475569;font-weight:600;}
  .proj-act-btn.noshow{color:#475569;border-color:#47556930;}
  .proj-act-btn.noshow:hover{background:var(--s2);}
  .items-left{display:block;width:100%;margin-top:.6rem;padding:.65rem .8rem;min-height:44px;background:var(--amber-l);
    color:#92400e;border:1px solid #d9770640;border-radius:10px;font-family:var(--ff-b);font-size:.86rem;font-weight:600;cursor:pointer;}
  /* Judging schedule (2026-10p): the judge's rounds in order, the Next card, admin review. */
  .js-next{background:var(--navy);color:#fff;border-radius:var(--r);padding:.9rem 1.1rem;margin-bottom:.85rem;cursor:pointer;
    display:grid;grid-template-columns:1fr auto;gap:.15rem .8rem;align-items:center;box-shadow:0 4px 14px rgba(30,58,95,.25);}
  .js-next-lab{grid-column:1/-1;font-family:var(--ff-m);font-size:.74rem;letter-spacing:.06em;opacity:.85;}
  .js-next-code{font-family:var(--ff-m);font-size:1.5rem;font-weight:700;letter-spacing:.03em;}
  .js-next-title{grid-column:1;font-size:.86rem;opacity:.92;line-height:1.35;}
  .js-next-go{grid-column:2;grid-row:2/4;font-weight:700;background:#fff;color:var(--navy);border-radius:8px;padding:.45rem .8rem;}
  .js-round{font-family:var(--ff-m);font-size:.78rem;font-weight:700;color:var(--navy);min-width:3.2rem;display:flex;flex-direction:column;line-height:1.2;}
  .js-round span{font-weight:400;color:var(--dim);font-size:.7rem;}
  .js-break{background:var(--amber-l);color:#92400e;font-size:.8rem;font-weight:600;padding:.4rem .9rem;margin:.25rem 0;border-radius:6px;}
  .js-free{display:flex;align-items:center;gap:.8rem;padding:.55rem .9rem;color:var(--dim);font-size:.82rem;font-style:italic;}
  .roster-sched{font-size:.72rem;font-weight:600;color:var(--navy);background:var(--blue-l);border-radius:6px;
    padding:.2rem .45rem;margin-top:.2rem;white-space:nowrap;font-family:var(--ff-b);letter-spacing:0;text-transform:none;}
  .sched-lock{background:var(--blue-l);border:1px solid #2563eb30;border-radius:8px;padding:.6rem .8rem;font-size:.82rem;margin-bottom:.6rem;color:var(--navy);}
  .sched-sum,.sched-review{background:var(--s1);border:1px solid var(--bd);border-radius:8px;padding:.75rem .9rem;margin-top:.4rem;}
  .sched-bad{color:var(--red);font-size:.83rem;margin-top:.4rem;}
  .sched-warn{color:#92400e;background:var(--amber-l);border-radius:6px;padding:.35rem .55rem;font-size:.82rem;margin-top:.4rem;}
  .sched-ask{display:inline-flex;gap:.4rem;align-items:center;flex-wrap:wrap;font-size:.82rem;}
  /* Scoring screen (2026-10-21): the rubric's own scale guide, the restored-draft note,
     the ×2.5 working, the elementary comment boxes and the safety check. */
  .sc-guide{background:var(--blue-l);border:1px solid #2563eb30;border-radius:var(--r);padding:.75rem 1rem;
    margin-bottom:1rem;font-size:.86rem;color:var(--navy);line-height:1.5;}
  .sc-draft-note{background:var(--amber-l);border:1px solid #d9770640;border-radius:var(--r);padding:.6rem .9rem;
    margin-bottom:1rem;font-size:.84rem;color:var(--text);display:flex;gap:.6rem;align-items:center;justify-content:space-between;flex-wrap:wrap;}
  .sc-working{font-family:var(--ff-m);font-size:.8rem;color:var(--dim);margin-top:.15rem;}
  .sc-safety{display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.4rem;}
  .sc-safety button{flex:1;min-width:8rem;padding:.6rem .8rem;border:2px solid var(--bd);border-radius:8px;
    background:var(--s1);font:inherit;font-size:.86rem;cursor:pointer;color:var(--text);}
  .sc-safety button.on-no{border-color:var(--green);background:var(--green-l);color:var(--green);font-weight:600;}
  .sc-safety button.on-yes{border-color:var(--red);background:var(--red-l);color:var(--red);font-weight:700;}
  .locked-banner{background:var(--red-l);border:1px solid #dc262630;border-radius:10px;padding:.8rem 1.1rem;
    text-align:center;font-size:.95rem;color:var(--red);margin-bottom:1rem;font-weight:500;}
  .offline-banner{background:var(--amber-l);border:1px solid #d9770630;border-radius:10px;padding:.7rem 1.1rem;
    display:flex;align-items:center;gap:.5rem;font-size:.88rem;color:#92400e;margin-bottom:.85rem;font-weight:500;flex-wrap:wrap;}
  .offline-banner .sync-ct{font-family:var(--ff-m);font-size:.75rem;margin-left:.25rem;opacity:.8;}
  .sync-banner{background:#fff7ed;border:1px solid #fb923c55;border-radius:10px;padding:.7rem 1.1rem;
    display:flex;align-items:center;justify-content:space-between;gap:.7rem;font-size:.86rem;color:#9a3412;margin-bottom:.85rem;flex-wrap:wrap;}
  .sync-meta{font-size:.78rem;color:var(--dim);font-family:var(--ff-m);}
  .all-done{background:var(--green-l);border:1px solid #05966920;border-radius:var(--r);padding:1.5rem;text-align:center;}

  /* SCORING */
  .sc-header{background:var(--bg);border:1px solid var(--bd);border-radius:var(--r);padding:1.35rem 1.5rem;
    margin-bottom:1rem;box-shadow:var(--shadow);}
  .sc-code{display:inline-block;font-family:var(--ff-m);font-size:1.35rem;font-weight:700;color:var(--navy);
    background:var(--blue-l);border:2px solid #2563eb40;border-radius:8px;padding:.2rem .65rem;margin-bottom:.55rem;letter-spacing:.03em;}
  .sc-header h2{font-family:var(--ff-d);font-size:1.35rem;margin-bottom:.4rem;line-height:1.25;color:var(--navy);}
  .rub-item{background:var(--bg);border:1px solid var(--bd);border-radius:var(--r);padding:1.3rem 1.5rem;
    margin-bottom:.75rem;box-shadow:var(--shadow);}
  .rub-top{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:.3rem;}
  .rub-lbl{font-weight:700;font-size:1rem;color:var(--text);}
  .rub-val{font-family:var(--ff-m);font-size:1.1rem;color:var(--navy);white-space:nowrap;font-weight:500;}
  .rub-desc{font-size:.88rem;color:var(--dim);margin-bottom:.85rem;line-height:1.5;}
  /* wrap: labelled steps ("Very Good") are far wider than "4", and 5 of them
     overflow a phone card otherwise — the last option ended up off-screen. */
  .rub-steps{display:flex;flex-wrap:wrap;gap:.6rem;margin-top:.5rem;}
  .rub-step-btn{flex:1;padding:.65rem 0;border:2px solid var(--bd);border-radius:8px;background:var(--s1);
    color:var(--dim);font-family:var(--ff-m);font-size:1.1rem;font-weight:600;cursor:pointer;transition:.15s;}
  .rub-step-btn:hover{border-color:var(--navy);color:var(--text);}
  .rub-step-btn.selected{background:var(--navy);border-color:var(--navy);color:#fff;box-shadow:0 2px 8px rgba(30,58,95,.35);}
  .rub-step-btn.selected:hover{background:var(--navy-l);}
  .sc-total{display:flex;align-items:center;justify-content:space-between;
    background:var(--s1);border:1px solid var(--bd);border-radius:var(--r);padding:1.1rem 1.5rem;
    margin-bottom:.85rem;box-shadow:var(--shadow);}
  .sc-total-num{font-family:var(--ff-d);font-size:2.4rem;font-weight:900;color:var(--navy);}

  /* ADMIN */
  .admin-wrap{display:grid;grid-template-columns:220px 1fr;min-height:100vh;}
  @media(max-width:740px){.admin-wrap{grid-template-columns:1fr;}}
  .adm-side{background:var(--navy);border-right:none;padding:1.5rem 1rem;
    position:sticky;top:0;height:100vh;display:flex;flex-direction:column;gap:.25rem;overflow-y:auto;}
  @media(max-width:740px){.adm-side{height:auto;position:static;flex-direction:row;flex-wrap:wrap;align-items:center;padding:1rem;gap:.4rem;}}
  .adm-brand{font-family:var(--ff-d);font-size:1.15rem;color:#fff;margin-bottom:1.5rem;font-weight:700;}
  @media(max-width:740px){.adm-brand{margin:0;flex:1;}}
  .nav-it{display:flex;align-items:center;gap:.6rem;padding:.65rem .9rem;border-radius:8px;
    cursor:pointer;font-size:.92rem;color:rgba(255,255,255,.65);transition:all .15s;border:1px solid transparent;}
  .nav-it:hover{background:rgba(255,255,255,.1);color:#fff;}
  .nav-it.act{background:rgba(255,255,255,.15);color:#fff;border-color:rgba(255,255,255,.1);}
  .adm-main{padding:2rem;overflow-y:auto;background:var(--s1);}
  @media(max-width:480px){.adm-main{padding:1rem;}}
  .adm-h1{font-family:var(--ff-d);font-size:1.6rem;margin-bottom:.25rem;color:var(--navy);}
  .adm-sub{color:var(--dim);font-size:.92rem;margin-bottom:1.75rem;}
  .stat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:.85rem;margin-bottom:1.75rem;}
  .stat-card{background:var(--bg);border:1px solid var(--bd);border-radius:var(--r);padding:1.3rem;box-shadow:var(--shadow);}
  .stat-v{font-family:var(--ff-d);font-size:2rem;font-weight:900;line-height:1;margin-bottom:.25rem;}
  .stat-l{font-size:.78rem;color:var(--dim);font-family:var(--ff-m);}
  .sec-title{font-family:var(--ff-d);font-size:1.15rem;margin-bottom:1rem;color:var(--navy);}
  .tbl-wrap{overflow-x:auto;}
  table{width:100%;border-collapse:collapse;font-size:.95rem;}
  th{font-family:var(--ff-m);font-size:.75rem;color:var(--dim);text-transform:uppercase;letter-spacing:.08em;
    padding:.6rem 1rem;border-bottom:2px solid var(--bd);text-align:left;white-space:nowrap;}
  td{padding:.75rem 1rem;border-bottom:1px solid var(--bd);vertical-align:middle;}
  tr:last-child td{border-bottom:none;}
  tr:hover td{background:var(--s1);}
  .log-row{display:flex;align-items:flex-start;gap:.9rem;padding:.7rem 0;border-bottom:1px solid var(--bd);font-size:.95rem;}
  .log-t{font-family:var(--ff-m);color:var(--dim);font-size:.8rem;white-space:nowrap;min-width:60px;}
  .alert-box{display:flex;align-items:flex-start;gap:.85rem;background:var(--amber-l);border:1px solid #d9770630;
    border-radius:10px;padding:1.1rem 1.3rem;margin-bottom:.7rem;}
  .alert-ico{font-size:1.3rem;flex-shrink:0;margin-top:.1rem;}
  .alert-msg strong{display:block;margin-bottom:.25rem;font-size:.95rem;color:var(--text);}
  .alert-msg span{font-size:.9rem;color:var(--dim);}
  .sys-row{display:flex;align-items:center;justify-content:space-between;padding:.7rem 0;border-bottom:1px solid var(--bd);font-size:.95rem;}
  .sys-row:last-child{border:none;}
  .hb-summary{border-radius:var(--r);padding:.8rem 1.1rem;font-weight:600;margin-bottom:1rem;}
  .hb-summary.good{background:var(--green-l);color:var(--green);}
  .hb-summary.bad{background:var(--amber-l);color:#92400e;}
  .hb-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:1rem;}
  .hb-card{margin-bottom:1rem;}
  .hb-ok{color:var(--green);font-size:.9rem;}
  .hb-bad{color:var(--red);font-weight:700;margin-bottom:.3rem;}
  .hb-note{display:block;font-size:.8rem;color:var(--dim);margin-top:.2rem;}
  .hb-dim{font-weight:400;font-size:.78rem;color:var(--dim);}
  .hb-list{margin:.3rem 0 0;padding-left:1.1rem;font-size:.9rem;line-height:1.6;}
  .hb-item{padding:.45rem 0;border-bottom:1px solid var(--bd);font-size:.9rem;overflow-wrap:anywhere;}
  .hb-item:last-child{border:none;}
  .hb-act{width:auto !important;margin-left:.5rem;padding:.15rem .6rem !important;}
  .hb-prog{margin-bottom:.7rem;}
  .hb-prog-head{display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;font-size:.88rem;margin-bottom:.25rem;}
  .hb-totals{display:flex;flex-wrap:wrap;gap:.35rem .8rem;font-family:var(--ff-m);font-size:.8rem;margin-top:.25rem;}
  .hb-flag{color:var(--red);font-weight:700;}
  .it-range{background:#0d1b30;color:#e2e8f5;border:1px solid #1c2e4a;border-radius:8px;padding:.35rem .6rem;font-size:.8rem;}

  /* SHARE */
  .share-status{display:flex;align-items:center;gap:.65rem;padding:1.1rem 1.3rem;border-radius:10px;margin-bottom:1.2rem;}
  .share-status.on{background:var(--green-l);border:1px solid #05966930;color:var(--green);}
  .share-status.off{background:var(--s1);border:1px solid var(--bd);color:var(--dim);}
  .link-box{display:flex;gap:.5rem;align-items:stretch;}
  .link-box input{flex:1;}
  .copy-btn{background:var(--s1);border:1.5px solid var(--bd);border-radius:8px;padding:.75rem 1rem;
    color:var(--text);cursor:pointer;font-size:.9rem;white-space:nowrap;transition:all .15s;font-family:var(--ff-b);}
  .copy-btn:hover{border-color:var(--navy);color:var(--navy);}
  .copy-btn.copied{border-color:var(--green);color:var(--green);}
  .token-pill{display:inline-flex;align-items:center;gap:.35rem;background:var(--purple-l);border:1px solid #7c3aed30;
    color:var(--purple);font-family:var(--ff-m);font-size:.82rem;padding:.35rem .85rem;border-radius:100px;}
  .expiry-row{display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.5rem;}
  .expiry-opt{padding:.5rem 1rem;border-radius:8px;border:1.5px solid var(--bd);background:var(--bg);
    color:var(--dim);font-size:.9rem;cursor:pointer;transition:all .15s;}
  .expiry-opt:hover{border-color:var(--navy);color:var(--text);}
  .expiry-opt.sel{border-color:var(--navy);color:var(--navy);background:#1e3a5f08;font-weight:600;}
  .sec-notes div{font-size:.9rem;color:var(--dim);line-height:1.8;}
  .sec-notes strong{color:var(--text);}

  /* PUBLIC RESULTS */
  .pub-wrap{min-height:100vh;padding:2rem 1rem 3rem;background:linear-gradient(180deg,var(--s1) 0%,var(--bg) 30%);}
  .pub-inner{max-width:780px;margin:0 auto;}
  .pub-hero{text-align:center;padding:2.5rem 1rem 1.5rem;position:relative;}
  .pub-hero h1{font-family:var(--ff-d);font-size:clamp(1.8rem,5vw,2.8rem);margin-bottom:.5rem;line-height:1.2;color:var(--navy);}
  .pub-hero p{color:var(--dim);font-size:.95rem;margin-top:.3rem;}
  .live-chip{display:inline-flex;align-items:center;gap:.4rem;background:var(--green-l);border:1px solid #05966920;
    color:var(--green);font-size:.78rem;font-family:var(--ff-m);padding:.35rem .9rem;border-radius:100px;margin-top:.75rem;}
  .podium-wrap{display:flex;align-items:flex-end;justify-content:center;gap:.85rem;margin:2rem 0 2.5rem;flex-wrap:wrap;}
  .podium-card{background:var(--bg);border:1px solid var(--bd);border-radius:16px;padding:1.5rem 1.25rem;text-align:center;
    transition:transform .2s,box-shadow .2s;cursor:default;box-shadow:var(--shadow-md);}
  .podium-card:hover{transform:translateY(-4px);box-shadow:var(--shadow-lg);}
  .podium-card.p1{border-color:#d97706;background:linear-gradient(160deg,#fffbeb,#ffffff);
    box-shadow:0 8px 30px rgba(217,119,6,.12);}
  .podium-card.p2{border-color:#94a3b8;background:linear-gradient(160deg,#f8fafc,#ffffff);}
  .podium-card.p3{border-color:#b45309;background:linear-gradient(160deg,#fffbeb,#ffffff);}
  .p-medal{font-size:2.5rem;margin-bottom:.4rem;}
  .p-score{font-family:var(--ff-d);font-size:2.4rem;font-weight:900;}
  .p-title{font-size:.85rem;color:var(--dim);margin-top:.4rem;line-height:1.4;max-width:150px;margin-inline:auto;}
  .p-cat{margin-top:.5rem;}
  .p-revs{font-size:.78rem;color:var(--dim);margin-top:.25rem;}
  .results-table{background:var(--bg);border:1px solid var(--bd);border-radius:var(--r);overflow:hidden;
    margin-bottom:1.5rem;box-shadow:var(--shadow);}
  .res-row{display:grid;grid-template-columns:50px 1fr auto;align-items:center;gap:1rem;padding:1.1rem 1.35rem;
    border-bottom:1px solid var(--bd);transition:background .15s;}
  .res-row:last-child{border:none;}
  .res-row:hover{background:var(--s1);}
  .res-rank{font-family:var(--ff-m);font-size:.88rem;color:var(--dim);text-align:center;font-weight:500;}
  .res-title{font-size:1rem;font-weight:600;margin-bottom:.2rem;line-height:1.35;color:var(--text);}
  .res-meta{font-size:.82rem;color:var(--dim);margin-bottom:.4rem;}
  .rub-chips{display:flex;gap:.35rem;flex-wrap:wrap;}
  .rub-chip{font-size:.72rem;font-family:var(--ff-m);background:var(--s2);border:1px solid var(--bd);
    padding:.2rem .55rem;border-radius:100px;color:var(--dim);}
  .res-score{text-align:right;flex-shrink:0;}
  .res-score-big{font-family:var(--ff-d);font-size:1.8rem;color:var(--navy);font-weight:900;}
  .res-score-sub{font-size:.78rem;color:var(--dim);}
  .pub-footer{text-align:center;padding:1.5rem 1rem;font-size:.82rem;color:var(--dim);line-height:1.8;
    border-top:1px solid var(--bd);margin-top:1rem;}

  /* IT LOGS — STAYS DARK THEMED */
  .it-toolbar{display:flex;align-items:center;gap:.5rem;flex-wrap:wrap;margin-bottom:1.1rem;}
  .lvl-btn{padding:.4rem .9rem;border-radius:8px;border:1px solid #1c2e4a;background:#0d1b30;
    font-family:var(--ff-m);font-size:.78rem;cursor:pointer;transition:all .15s;color:#6b7fa3;}
  .lvl-btn:hover{border-color:#a37010;color:#e2e8f5;}
  .lvl-btn.f-ALL{border-color:#e2e8f5;color:#e2e8f5;}
  .lvl-btn.f-ERROR{border-color:#ef4444;color:#ef4444;background:#3a1010;}
  .lvl-btn.f-WARN{border-color:#f59e0b;color:#f59e0b;background:#382a0a;}
  .lvl-btn.f-INFO{border-color:#60a5fa;color:#60a5fa;background:#102040;}
  .lvl-btn.f-DEBUG{border-color:#a78bfa;color:#a78bfa;background:#2d1b69;}
  .it-term{background:#020c16;border:1px solid #0e2235;border-radius:var(--r);overflow:hidden;font-family:var(--ff-m);}
  .it-term-head{display:flex;align-items:center;justify-content:space-between;padding:.6rem 1rem;
    background:#040f1c;border-bottom:1px solid #0e2235;gap:.75rem;flex-wrap:wrap;}
  .it-term-dots{display:flex;gap:.4rem;}
  .it-term-dots span{width:10px;height:10px;border-radius:50%;display:inline-block;}
  .it-body{max-height:520px;overflow-y:auto;padding:.5rem 0;}
  .it-row{display:grid;grid-template-columns:200px 54px 70px 1fr;gap:.5rem 1rem;
    padding:.5rem 1rem;border-bottom:1px solid #0e2235;font-size:.8rem;align-items:start;cursor:pointer;transition:background .1s;}
  .it-row:last-child{border:none;}
  .it-row:hover{background:#0a1a2a;}
  .it-row.expanded{background:#0a1a2a;}
  .it-ts{color:#3a6080;white-space:nowrap;font-size:.74rem;}
  .it-lvl{font-weight:500;text-align:center;}
  .it-lvl.ERROR{color:#ef4444;}
  .it-lvl.WARN{color:#f59e0b;}
  .it-lvl.INFO{color:#60a5fa;}
  .it-lvl.DEBUG{color:#a78bfa;}
  .it-mod{color:#3a8060;font-size:.74rem;}
  .it-msg{color:#9ab8cc;}
  .it-msg strong{color:#cde;font-weight:500;}
  .it-payload{grid-column:1/-1;background:#030d18;border:1px solid #0e2235;border-radius:8px;
    padding:.7rem 1rem;margin:.2rem 0 .3rem;font-size:.78rem;color:#7aa0b8;white-space:pre-wrap;
    word-break:break-all;line-height:1.65;}
  .it-empty{text-align:center;padding:3rem 1rem;color:#3a6080;font-size:.88rem;}
  .copy-report-btn{display:flex;align-items:center;gap:.4rem;background:#0a1a2a;border:1px solid #0e2235;
    border-radius:8px;padding:.5rem 1rem;color:#60a5fa;font-family:var(--ff-m);font-size:.78rem;
    cursor:pointer;transition:all .15s;white-space:nowrap;}
  .copy-report-btn:hover{border-color:#3b82f6;background:#0d2035;}
  .copy-report-btn.done{border-color:#22c55e;color:#22c55e;}
  .it-count{font-family:var(--ff-m);font-size:.78rem;color:#6b7fa3;}
  .snap-box{background:#020c16;border:1px solid #0e2235;border-radius:var(--r);padding:1.1rem 1.25rem;
    margin-bottom:1rem;font-family:var(--ff-m);font-size:.78rem;color:#7aa0b8;white-space:pre-wrap;
    line-height:1.7;max-height:240px;overflow-y:auto;}
  /* IT logs section dark wrapper */
  .it-dark-wrap{background:#07101f;color:#e2e8f5;border-radius:var(--r);padding:2rem;margin:-2rem;min-height:calc(100vh - 4rem);}
  @media(max-width:480px){.it-dark-wrap{padding:1rem;margin:-1rem;}}

  /* IT PIN GATE */
  .pin-gate{display:flex;flex-direction:column;align-items:center;justify-content:center;
    min-height:340px;text-align:center;padding:2rem;}
  .pin-gate .ico{font-size:3rem;margin-bottom:1rem;}
  .pin-gate h2{font-family:var(--ff-d);font-size:1.5rem;margin-bottom:.4rem;color:var(--navy);}
  .pin-gate p{color:var(--dim);font-size:.92rem;margin-bottom:1.75rem;max-width:340px;}
  .pin-dots{display:flex;gap:.7rem;justify-content:center;margin-bottom:1.25rem;}
  .pin-dot{width:16px;height:16px;border-radius:50%;border:2px solid var(--bd);
    background:var(--bg);transition:all .2s;}
  .pin-dot.filled{background:var(--navy);border-color:var(--navy);box-shadow:0 0 8px rgba(30,58,95,.3);}
  .pin-input-wrap{position:relative;width:200px;}
  .pin-input-wrap input[type=password]{
    text-align:center;letter-spacing:.5em;font-family:var(--ff-m);font-size:1.4rem;
    border-color:var(--bd);padding:1rem 1rem;}
  .pin-input-wrap input[type=password]:focus{border-color:var(--navy);}
  .pin-err{color:var(--red);font-size:.88rem;margin-top:.5rem;min-height:1.2em;}
  .pin-shake{animation:shake .35s ease;}
  @keyframes shake{0%,100%{transform:translateX(0)}25%{transform:translateX(-6px)}75%{transform:translateX(6px)}}
  .it-lock-badge{display:flex;align-items:center;gap:.4rem;font-family:var(--ff-m);font-size:.75rem;
    color:#6b7fa3;background:#0d1b30;border:1px solid #1c2e4a;padding:.3rem .8rem;border-radius:100px;cursor:pointer;}
  .it-lock-badge:hover{border-color:#ef4444;color:#ef4444;}

  /* RESET MODAL */
  .modal-overlay{position:fixed;inset:0;background:rgba(0,0,0,.45);backdrop-filter:blur(4px);
    display:flex;align-items:center;justify-content:center;z-index:999;padding:1.5rem;}
  .modal-box{background:var(--bg);border:1px solid #dc262640;border-radius:16px;
    padding:2.25rem 2rem;width:100%;max-width:440px;text-align:center;
    box-shadow:0 24px 80px rgba(220,38,38,.1);}
  .modal-box .ico{font-size:3rem;margin-bottom:.75rem;}
  .modal-box h2{font-family:var(--ff-d);font-size:1.5rem;margin-bottom:.4rem;color:var(--red);}
  .modal-box p{color:var(--dim);font-size:.92rem;line-height:1.6;margin-bottom:1.5rem;}
  .modal-box .warn-list{background:var(--red-l);border:1px solid #dc262620;border-radius:10px;
    padding:.9rem 1.1rem;margin-bottom:1.5rem;text-align:left;}
  .modal-box .warn-list div{font-size:.88rem;color:var(--red);line-height:1.8;display:flex;gap:.4rem;}
  .modal-box .warn-list div::before{content:"\\2717";color:var(--red);flex-shrink:0;}
  .modal-pin-label{font-family:var(--ff-m);font-size:.78rem;letter-spacing:.1em;color:var(--dim);
    text-transform:uppercase;margin-bottom:.6rem;}
  .modal-pin-dots{display:flex;gap:.65rem;justify-content:center;margin-bottom:.85rem;}
  .modal-pin-dot{width:14px;height:14px;border-radius:50%;border:2px solid #dc262640;
    background:var(--bg);transition:all .2s;}
  .modal-pin-dot.filled{background:var(--red);border-color:var(--red);box-shadow:0 0 8px rgba(220,38,38,.3);}
  .modal-btn-row{display:flex;gap:.65rem;margin-top:1rem;}
  .nav-it.reset{color:#fca5a5;border-color:transparent;}
  .nav-it.reset:hover{background:rgba(220,38,38,.15);border-color:rgba(220,38,38,.3);color:#fca5a5;}

  /* DELIBERATION */
  .delib-section{background:var(--s1);border:1px solid var(--bd);border-radius:var(--r);padding:1.5rem;margin-top:1rem;}
  .delib-proj{background:var(--bg);border:1px solid var(--bd);border-radius:var(--r);padding:1.25rem;margin-bottom:.75rem;box-shadow:var(--shadow);}
  .delib-proj-head{display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;margin-bottom:.75rem;flex-wrap:wrap;}
  .delib-rec-select{width:100%;background:var(--bg);border:1.5px solid var(--bd);border-radius:8px;
    padding:.75rem 1rem;color:var(--text);font-family:var(--ff-b);font-size:.95rem;outline:none;cursor:pointer;}
  .delib-rec-select:focus{border-color:var(--navy);}
  .delib-flag-wrap{display:flex;align-items:center;gap:.6rem;margin-top:.75rem;padding:.6rem .8rem;
    background:var(--s1);border:1px solid var(--bd);border-radius:8px;cursor:pointer;transition:background .15s;}
  .delib-flag-wrap:hover{background:var(--s2);}
  .delib-flag-wrap input[type=checkbox]{width:18px;height:18px;accent-color:var(--amber);cursor:pointer;}
  .delib-submitted{display:flex;align-items:center;gap:.5rem;color:var(--green);font-size:.88rem;font-weight:500;
    padding:.6rem .8rem;background:var(--green-l);border:1px solid #05966920;border-radius:8px;}
  .delib-comment-card{background:var(--s1);border:1px solid var(--bd);border-radius:10px;padding:1rem;margin-bottom:.6rem;}
  .delib-comment-alias{font-family:var(--ff-m);font-size:.78rem;color:var(--navy);margin-bottom:.3rem;}
  .delib-comment-text{font-size:.9rem;color:var(--text);line-height:1.6;margin-bottom:.4rem;}
  .delib-comment-meta{display:flex;gap:.5rem;flex-wrap:wrap;align-items:center;}
  .delib-rec-pill{display:inline-block;font-size:.72rem;font-family:var(--ff-m);padding:.2rem .6rem;border-radius:100px;}
  .delib-rec-pill.award{background:var(--green-l);color:var(--green);}
  .delib-rec-pill.strong{background:var(--blue-l);color:var(--blue);}
  .delib-rec-pill.good{background:var(--amber-l);color:var(--amber);}
  .delib-rec-pill.needs{background:var(--red-l);color:var(--red);}
  .delib-flag-badge{display:inline-flex;align-items:center;gap:.25rem;font-size:.72rem;font-family:var(--ff-m);
    background:var(--amber-l);border:1px solid #d9770630;color:var(--amber);padding:.2rem .6rem;border-radius:100px;}
  .delib-discuss{display:inline-flex;align-items:center;gap:.3rem;font-size:.75rem;font-family:var(--ff-m);
    background:var(--red-l);border:1px solid #dc262620;color:var(--red);padding:.3rem .7rem;border-radius:100px;}
  .delib-phase-toggle{display:flex;align-items:center;gap:1rem;padding:1rem 1.3rem;
    background:var(--bg);border:1px solid var(--bd);border-radius:var(--r);margin-bottom:1rem;box-shadow:var(--shadow);}
  /* VALIDATION */
  .val-status-pill{display:inline-block;font-size:.75rem;font-family:var(--ff-m);font-weight:600;padding:.25rem .7rem;border-radius:100px;}
  .val-status-pill.approved{background:var(--green-l);color:var(--green);}
  .val-status-pill.concern{background:var(--amber-l);color:var(--amber);}
  .val-status-pill.pending{background:var(--s2);color:var(--dim);}
  .val-stat-pill{display:inline-flex;align-items:center;gap:.35rem;font-size:.78rem;font-family:var(--ff-m);font-weight:600;padding:.3rem .8rem;border-radius:100px;}
  .val-stat-pill.green{background:var(--green-l);color:var(--green);}
  .val-stat-pill.red{background:var(--red-l);color:var(--red);}
  .val-stat-pill.dim{background:var(--s2);color:var(--dim);}
  .val-consensus-card{padding:1rem 1.25rem;border-radius:var(--r);border:1px solid var(--bd);background:var(--s1);margin-bottom:1rem;}
  .val-consensus-card.reached{background:var(--green-l);border-color:#05966930;}
  .val-tie-alert{display:flex;align-items:center;gap:.75rem;padding:.9rem 1.1rem;background:var(--amber-l);border:1px solid #d9770630;border-radius:var(--r);margin-bottom:1rem;color:var(--amber);}
  .val-finalized-banner{display:flex;align-items:center;gap:.85rem;padding:1rem 1.25rem;background:var(--green-l);border:1px solid #05966930;border-radius:var(--r);margin-bottom:1.25rem;}
  .btn.amber{background:var(--amber);color:#fff;}
  .delib-finalized{background:var(--green-l);border:1px solid #05966920;border-radius:10px;
    padding:.6rem 1rem;display:flex;align-items:center;justify-content:space-between;gap:.5rem;flex-wrap:wrap;}
  .award-badge{display:inline-flex;align-items:center;gap:.35rem;font-family:var(--ff-m);font-size:.82rem;
    padding:.35rem .85rem;border-radius:100px;font-weight:600;}
  .award-badge.gold{background:var(--amber-l);color:var(--amber);border:1px solid #d9770630;}
  .award-badge.silver{background:var(--s2);color:var(--dim);border:1px solid var(--bd);}
  .award-badge.bronze{background:#fef3c7;color:#92400e;border:1px solid #92400e30;}
  .award-badge.hm{background:var(--purple-l);color:var(--purple);border:1px solid #7c3aed30;}
  .award-badge.best{background:var(--blue-l);color:var(--blue);border:1px solid #2563eb30;}
  .award-badge.none{background:var(--s2);color:var(--dim);border:1px solid var(--bd);}
  .award-badge.sm{font-size:.7rem;padding:.2rem .6rem;}

  /* PROJECT MANAGEMENT */
  .proj-mgmt-card{background:var(--bg);border:1px solid var(--bd);border-radius:var(--r);padding:1.1rem 1.25rem;
    margin-bottom:.6rem;box-shadow:var(--shadow);transition:border-color .15s;}
  .proj-mgmt-card.is-locked{border-color:var(--amber);background:#fef3c705;}
  .proj-mgmt-head{display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;flex-wrap:wrap;}
  .proj-mgmt-actions{display:flex;gap:.35rem;flex-shrink:0;align-items:center;}
  .proj-act-btn{padding:.35rem .65rem;border-radius:6px;border:1px solid var(--bd);background:var(--bg);
    font-family:var(--ff-m);font-size:.72rem;cursor:pointer;transition:all .15s;color:var(--dim);}
  .proj-act-btn:hover{border-color:var(--navy);color:var(--navy);}
  .proj-act-btn.lock{color:var(--amber);border-color:var(--amber)30;}
  .proj-act-btn.lock:hover{background:var(--amber-l);}
  .proj-act-btn.unlock{color:var(--green);border-color:var(--green)30;}
  .proj-act-btn.unlock:hover{background:var(--green-l);}
  .proj-act-btn.edit{color:var(--blue);border-color:var(--blue)30;}
  .proj-act-btn.edit:hover{background:var(--blue-l);}
  .proj-act-btn.del{color:var(--red);border-color:var(--red)30;}
  .proj-act-btn.del:hover{background:var(--red-l);}
  .proj-act-btn:disabled{opacity:.3;cursor:not-allowed;}
  .proj-act-btn:disabled:hover{border-color:var(--bd);color:var(--dim);background:var(--bg);}

  /* Scoring buttons that carry a rating word (rubric stepLabels), e.g. the
     Cibecue 100-pt preset where the same rating is a different number per section. */
  /* flex-basis (not min-width) so they shrink to fit and wrap to a second row on a
     phone instead of overflowing the card. */
  .rub-step-btn.labelled{display:flex;flex-direction:column;align-items:center;gap:.1rem;
    line-height:1.15;padding:.5rem .3rem;flex:1 1 84px;}
  .rub-step-lab{font-size:.74rem;font-weight:600;font-family:var(--ff-b);}
  .rub-step-pts{font-size:.68rem;opacity:.65;font-family:var(--ff-m);}
  /* × 2.5 form: the RATING (1–5) is what the judge reads; the points are the small print. */
  .rub-step-btn.rated .rub-step-lab{font-size:1.05rem;font-weight:700;font-family:var(--ff-m);}

  /* Comment-only (feedback) departments — PreK / K-2 */
  .fb-banner{background:var(--purple-l);border:1px solid #7c3aed30;border-radius:var(--r);
    padding:.85rem 1rem;margin-bottom:.9rem;font-size:.88rem;color:var(--purple);line-height:1.5;}
  .fb-chips{display:flex;flex-wrap:wrap;gap:.45rem;}
  .fb-chip{padding:.5rem .8rem;border:2px solid var(--bd);border-radius:999px;background:var(--s1);
    color:var(--text);font-family:var(--ff-b);font-size:.84rem;cursor:pointer;transition:.15s;}
  .fb-chip:hover{border-color:var(--purple);color:var(--purple);}
  .fb-chip.selected{background:var(--purple);border-color:var(--purple);color:#fff;}
  .setup-mode{padding:.28rem .4rem;border:1px solid var(--bd);border-radius:6px;background:var(--bg);
    font-family:var(--ff-b);font-size:.76rem;color:var(--text);cursor:pointer;min-width:200px;max-width:280px;}

  /* ── Setup tab: departments + project categories ── */
  .setup-rows{display:flex;flex-direction:column;gap:.4rem;margin-bottom:1rem;}
  .setup-row{display:flex;align-items:center;gap:.6rem;padding:.55rem .7rem;background:var(--s1);
    border:1px solid var(--bd);border-radius:10px;}
  .setup-ord{display:flex;flex-direction:column;gap:.15rem;flex-shrink:0;}
  /* Tablets are the primary device: 17px-tall arrows were close to untappable.
     Keep them compact but give each a real touch target. */
  .setup-ord .proj-act-btn{padding:0 .45rem;font-size:.75rem;line-height:1;min-height:26px;}
  @media(max-width:640px){ .setup-ord .proj-act-btn{min-height:32px;padding:0 .6rem;} }
  .setup-main{flex:1;min-width:0;}
  .setup-name{font-weight:600;font-size:.92rem;color:var(--text);word-break:break-word;}
  .setup-meta{font-size:.76rem;color:var(--dim);font-family:var(--ff-m);margin-top:.15rem;}
  .setup-acts{display:flex;align-items:center;gap:.4rem;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end;}
  .setup-maxj{font-size:.76rem;color:var(--dim);display:flex;align-items:center;gap:.35rem;white-space:nowrap;}
  .setup-maxj input[type=number]{width:58px;padding:.25rem .4rem;border:1px solid var(--bd);
    border-radius:6px;font-family:var(--ff-m);font-size:.82rem;}
  .setup-edit{display:flex;gap:.4rem;flex-wrap:wrap;align-items:center;}
  .setup-edit input[type=text]{flex:1;min-width:140px;margin:0;}
  .setup-code-in{max-width:88px;flex:0 0 88px !important;text-transform:uppercase;font-family:var(--ff-m);}
  .setup-add{display:flex;gap:.4rem;flex-wrap:wrap;align-items:center;padding-top:.3rem;}
  .setup-add input[type=text]{flex:1;min-width:150px;margin:0;}
  .setup-presets{margin-top:1.25rem;padding-top:1rem;border-top:1px solid var(--bd);}
  .setup-preset-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:.5rem;}
  .setup-preset{text-align:left;padding:.7rem .85rem;border:1px solid var(--bd);border-radius:10px;
    background:var(--bg);cursor:pointer;transition:all .15s;display:flex;flex-direction:column;gap:.2rem;}
  .setup-preset:hover{border-color:var(--navy);background:var(--s1);}
  .setup-preset strong{font-size:.86rem;color:var(--navy);}
  .setup-preset span{font-size:.76rem;color:var(--dim);line-height:1.4;}
  .setup-preset em{font-size:.72rem;color:var(--dim);font-family:var(--ff-m);font-style:normal;opacity:.8;margin-top:.15rem;}
  /* 900px, not 640: a department row carries max-judges + the scoring-mode select +
     rename + delete. On a tablet that cluster squeezed the name column to ~110px and
     "K-2 · 10 projects · 2/8 judges" wrapped onto three lines. Below this width the
     controls get their own full line instead. */
  @media(max-width:900px){
    .setup-row{flex-wrap:wrap;}
    /* Only DEPARTMENT rows need the full-width control bar — they carry max-judges
       and the mode select. A category row has just two buttons, so giving it the
       same treatment left a band of dead space under every category. */
    .setup-row.dept .setup-acts{width:100%;justify-content:flex-end;}
    .setup-acts{justify-content:flex-end;}
    .setup-maxj{margin-right:auto;}
    /* Give the name its own full-width line; code + Add share the next one. */
    .setup-add input[type=text]:not(.setup-code-in){flex:1 0 100%;}
  }
  .proj-form{background:var(--s1);border:1px solid var(--bd);border-radius:var(--r);padding:1.25rem;margin-bottom:.75rem;}
  .proj-form-grid{display:grid;grid-template-columns:1fr 1fr;gap:.65rem;}
  .proj-form-grid.full{grid-template-columns:1fr;}
  .member-row{display:flex;gap:.4rem;align-items:center;margin-bottom:.35rem;}
  .member-row input{flex:1;min-width:0;}
  .member-row input.member-grade{flex:0 0 72px;}
  /* Admin Help & FAQ */
  .help-card{margin-bottom:.85rem;}
  .help-title{font-family:var(--ff-d);font-size:1.02rem;color:var(--navy);margin-bottom:.55rem;}
  .help-list{margin:0 0 0 1.1rem;padding:0;font-size:.88rem;line-height:1.55;}
  .help-list li{margin-bottom:.35rem;}
  .help-faq{border-top:1px solid var(--bd);padding:.55rem 0;font-size:.88rem;}
  .help-faq summary{cursor:pointer;font-weight:600;color:var(--text);}
  .help-faq div{margin-top:.4rem;color:var(--dim);line-height:1.55;}
  /* Judge grid → one judge's project list (judgeProjectList) */
  .roster-load-btn{background:none;border:1px solid var(--bd);border-radius:8px;padding:.15rem .55rem;min-width:2.4rem;min-height:30px;
    font:inherit;color:inherit;cursor:pointer;text-decoration:underline dotted;}
  .roster-load-btn:hover{background:var(--s2);border-color:var(--navy);color:var(--navy);}
  .jl-box{background:var(--bg);border-radius:16px;padding:1.25rem 1.4rem;width:100%;max-width:820px;max-height:85vh;overflow-y:auto;
    text-align:left;box-shadow:0 24px 80px rgba(0,0,0,.18);}
  .jl-head{display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;margin-bottom:.7rem;}
  .jl-head h3{font-family:var(--ff-d);font-size:1.2rem;color:var(--navy);margin:0 0 .2rem;}
  .jl-sub{font-size:.85rem;color:var(--dim);}
  .jl-note{font-size:.8rem;color:var(--dim);margin:0 0 .5rem;}
  .jl-table{width:100%;border-collapse:collapse;font-size:.85rem;}
  .jl-table th{text-align:left;font-family:var(--ff-m);font-size:.7rem;text-transform:uppercase;letter-spacing:.06em;color:var(--dim);
    padding:.35rem .5rem;border-bottom:1px solid var(--bd);}
  .jl-table td{padding:.42rem .5rem;border-bottom:1px solid var(--bd);vertical-align:top;}
  .jl-code{font-family:var(--ff-m);font-weight:600;color:var(--navy);white-space:nowrap;}
  .jl-break td{background:var(--amber-l);color:#92400e;font-weight:600;}
  .jl-free td{color:var(--dim);font-style:italic;}
  /* Judging-schedule template maker (Setup → 📅 Judging schedule) */
  .sched-tpl{margin-top:.8rem;border:1px dashed var(--bd);border-radius:10px;padding:.55rem .8rem;background:var(--s1);}
  .sched-tpl summary{cursor:pointer;font-weight:600;font-size:.88rem;color:var(--navy);}
  .tpl-grid{display:flex;flex-wrap:wrap;gap:.5rem .9rem;}
  .tpl-field{display:flex;flex-direction:column;gap:.2rem;font-size:.74rem;color:var(--dim);}
  .tpl-field input{padding:.4rem .5rem;font-size:.88rem;}
  .tpl-preview{margin-top:.6rem;font-family:var(--ff-m);font-size:.74rem;color:var(--text);line-height:1.6;background:var(--bg);border:1px solid var(--bd);border-radius:8px;padding:.45rem .6rem;}
  /* Illustrated guides (JUDGE_GUIDE / ADMIN_GUIDE). The red markers match help-shots.mjs. */
  .help-tabs{display:flex;gap:.4rem;flex-wrap:wrap;margin:0 0 1rem;}
  .help-tabs button{border:1.5px solid var(--bd);background:var(--bg);color:var(--text);border-radius:999px;padding:.5rem 1rem;
    font-family:var(--ff-b);font-size:.88rem;cursor:pointer;min-height:40px;}
  .help-tabs button.on{background:var(--navy);border-color:var(--navy);color:#fff;font-weight:600;}
  .help-tools{display:flex;gap:.5rem;flex-wrap:wrap;align-items:center;margin-bottom:.9rem;}
  .help-search{flex:1;min-width:220px;}
  .help-count{font-size:.8rem;color:var(--dim);}
  .guide-step{background:var(--bg);border:1px solid var(--bd);border-radius:var(--r);padding:1rem 1.1rem 1.1rem;margin-bottom:1rem;}
  .guide-phase{font-family:var(--ff-m);font-size:.7rem;letter-spacing:.08em;text-transform:uppercase;color:var(--dim);margin-bottom:.35rem;}
  .guide-h{font-family:var(--ff-d);font-size:1.08rem;color:var(--navy);display:flex;align-items:center;gap:.55rem;margin:0 0 .5rem;}
  .guide-no{flex:none;width:1.75rem;height:1.75rem;border-radius:50%;background:var(--navy);color:#fff;font-family:var(--ff-b);
    font-size:.9rem;font-weight:700;display:inline-flex;align-items:center;justify-content:center;}
  .guide-intro{font-size:.9rem;margin:0 0 .5rem;line-height:1.5;}
  .guide-img{display:block;width:auto;max-width:100%;max-height:640px;height:auto;margin:.4rem auto .7rem;border:1px solid var(--bd);border-radius:10px;background:var(--s1);}
  .guide-pts{list-style:none;margin:0;padding:0;}
  .guide-pts li{display:flex;gap:.55rem;align-items:flex-start;font-size:.92rem;line-height:1.5;margin:.35rem 0;}
  .guide-mk{flex:none;width:1.45rem;height:1.45rem;border-radius:50%;background:#e11d48;color:#fff;font-weight:700;font-size:.78rem;
    display:inline-flex;align-items:center;justify-content:center;margin-top:.08rem;}
  .guide-tip{background:var(--s2);border-radius:8px;padding:.55rem .75rem;font-size:.85rem;line-height:1.5;margin:.6rem 0 0;color:var(--text);}
  .guide-faq{margin-top:1.2rem;}
  .guide-faq h3{font-family:var(--ff-d);font-size:1.08rem;color:var(--navy);margin:0 0 .4rem;}
  /* The judge's "How to judge" screen covers the sign-in / project list (which stay mounted, so
     what was typed survives). Never shown on the scoring screen. */
  .guide-overlay{position:fixed;inset:0;z-index:900;background:var(--s1);overflow-y:auto;-webkit-overflow-scrolling:touch;}
  .guide-overlay .inner{max-width:680px;margin:0 auto;padding:1rem 1rem 3rem;}
  .guide-bar{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:.75rem;
    background:var(--s1);padding:.6rem 0;margin-bottom:.4rem;border-bottom:1px solid var(--bd);}
  .guide-bar h2{font-family:var(--ff-d);font-size:1.25rem;color:var(--navy);margin:0;}
  .help-link{display:inline-flex;align-items:center;gap:.35rem;background:none;border:1.5px solid var(--bd);border-radius:999px;
    padding:.45rem .9rem;min-height:40px;color:var(--navy);font-family:var(--ff-b);font-size:.88rem;font-weight:600;cursor:pointer;}
  .help-link:hover{background:var(--s2);}
  /* "Is this app up to date?" — under the landing page's cards (2026-12-09). Quiet when up to date. */
  .app-version{margin:1.1rem auto 0;max-width:560px;text-align:center;font-size:.8rem;line-height:1.5;color:var(--dim);overflow-wrap:anywhere;}
  .app-version code{font-family:var(--ff-m);font-size:.74rem;}
  .app-version.current{color:var(--green);}
  .app-version.outdated{background:var(--amber-l);color:#92400e;border:1px solid #fcd34d;border-radius:var(--r);padding:.8rem 1rem;font-size:.88rem;}
  .app-version.outdated .btn{width:auto;margin-top:.6rem;min-height:44px;padding-left:1.2rem;padding-right:1.2rem;}
  .app-version-builds{margin-top:.2rem;font-size:.78rem;}
  .app-version-hint{margin-top:.45rem;font-weight:600;}
  .app-version-link{background:none;border:0;padding:.2rem .25rem;min-height:32px;color:var(--navy-l);text-decoration:underline;cursor:pointer;font:inherit;}
  /* "📲 Install app" — top right of a school's landing page (2026-12-04). Scrolls with the page. On a
     narrow phone the page starts lower (.has-install) so the button never covers the school's logo. */
  .install-bar{position:absolute;top:.75rem;right:.75rem;top:max(.75rem, env(safe-area-inset-top));right:max(.75rem, env(safe-area-inset-right));z-index:5;
    display:flex;justify-content:flex-end;max-width:calc(100% - 1.5rem);}
  .install-btn{display:inline-flex;align-items:center;gap:.4rem;background:var(--bg);border:1.5px solid var(--navy);border-radius:999px;
    padding:.5rem 1rem;min-height:44px;color:var(--navy);font-family:var(--ff-b);font-size:.92rem;font-weight:700;cursor:pointer;
    box-shadow:0 2px 10px rgba(30,58,95,.12);white-space:nowrap;}
  .install-btn:hover{background:var(--s2);}
  .install-done{display:inline-block;background:var(--green-l);border:1px solid #05966940;border-radius:12px;padding:.5rem .85rem;
    color:var(--green);font-family:var(--ff-b);font-size:.88rem;font-weight:600;line-height:1.35;text-align:right;}
  @media(max-width:520px){ .center.has-install{padding-top:4.75rem;} }
  .modal-box.info{border-color:var(--bd);box-shadow:0 24px 80px rgba(30,58,95,.14);}
  .modal-box.info h2{color:var(--navy);}
  .install-steps{text-align:left;margin:0 0 1rem 1.25rem;padding:0;color:var(--text);font-size:.95rem;line-height:1.55;}
  .install-steps li{margin-bottom:.5rem;}
  .modal-box p.install-note{text-align:left;font-size:.88rem;margin-bottom:.75rem;}
  .modal-box p.install-note:last-of-type{margin-bottom:1.25rem;}
  /* Participation-form scanner */
  .scan-panel{background:var(--s1);border:1px solid var(--bd);border-radius:var(--r);padding:1rem 1.1rem;margin-bottom:.75rem;}
  .scan-actions{display:flex;gap:.4rem;flex-wrap:wrap;align-items:center;margin-top:.65rem;}
  .scan-summary{display:flex;gap:.9rem;flex-wrap:wrap;align-items:center;font-size:.78rem;color:var(--dim);
    margin-top:.75rem;padding:.55rem .7rem;background:var(--bg);border:1px solid var(--bd);border-radius:8px;}
  .scan-card{display:flex;gap:.9rem;background:var(--bg);border:1px solid var(--bd);border-radius:10px;padding:.8rem;margin-top:.65rem;}
  .scan-card.error{border-color:var(--red);}
  .scan-card.saved{opacity:.7;}
  /* The photo stays in view while the admin checks the fields beside it. */
  .scan-thumb{flex:0 0 240px;align-self:flex-start;position:sticky;top:1rem;display:block;text-decoration:none;color:var(--dim);}
  .scan-thumb img{width:100%;border-radius:6px;border:1px solid var(--bd);display:block;}
  .scan-thumb.pdf{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.3rem;font-size:2rem;
    min-height:110px;background:var(--s2);border-radius:6px;}
  .scan-thumb.pdf span{font-size:.7rem;font-family:var(--ff-m);}
  .scan-body{flex:1;min-width:0;}
  .scan-file{font-family:var(--ff-m);font-size:.72rem;color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
  .scan-unsure{border-color:var(--amber)!important;background:var(--amber-l)!important;}
  .scan-msg{font-size:.78rem;line-height:1.4;padding:.45rem .65rem;border-radius:6px;margin-top:.45rem;}
  .scan-msg.err{background:var(--red-l);color:var(--red);}
  .scan-msg.warn{background:var(--amber-l);color:#92400e;}
  .scan-msg.info{background:var(--blue-l);color:var(--blue);}
  .scan-msg.ok{background:var(--green-l);color:var(--green);}
  @media(max-width:900px){ .scan-thumb{flex-basis:160px;} }
  @media(max-width:640px){
    .scan-card{flex-direction:column;}
    .scan-thumb{position:static;flex-basis:auto;width:100%;max-width:none;}
    .scan-thumb img{max-height:340px;object-fit:contain;background:var(--s2);}
    .scan-thumb.pdf{min-height:70px;flex-direction:row;}
    .scan-card .proj-form-grid, .proj-form .proj-form-grid{grid-template-columns:1fr;}
  }
  .proj-lock-badge{display:inline-flex;align-items:center;gap:.25rem;font-size:.68rem;font-family:var(--ff-m);
    color:var(--amber);background:var(--amber-l);padding:.15rem .5rem;border-radius:100px;}

  /* REGISTRATION FORM */
  .reg-wrap{min-height:100vh;padding:2rem 1rem 3rem;background:linear-gradient(180deg,var(--s1) 0%,var(--bg) 30%);}
  .reg-inner{max-width:680px;margin:0 auto;}
  .reg-hero{text-align:center;padding:2rem 1rem 1.5rem;}
  .reg-section{background:var(--bg);border:1px solid var(--bd);border-radius:var(--r);padding:1.5rem;margin-bottom:1rem;box-shadow:var(--shadow);}
  .reg-section-title{font-family:var(--ff-d);font-size:1.05rem;color:var(--navy);margin-bottom:1.1rem;padding-bottom:.6rem;border-bottom:1px solid var(--bd);}
  .reg-field{margin-bottom:1rem;}
  .reg-field:last-child{margin-bottom:0;}
  .reg-req{color:var(--red);margin-left:.15rem;}
  .reg-radio-group{display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.35rem;}
  .reg-radio-item{display:flex;align-items:center;gap:.4rem;padding:.5rem .85rem;border:1.5px solid var(--bd);border-radius:8px;cursor:pointer;transition:all .15s;font-size:.92rem;user-select:none;}
  .reg-radio-item:hover{border-color:var(--navy-l);}
  .reg-radio-item.sel{border-color:var(--navy);background:#1e3a5f08;color:var(--navy);font-weight:600;}
  .reg-radio-item input{display:none;}
  .reg-check-item{display:flex;align-items:flex-start;gap:.65rem;padding:.75rem;background:var(--s1);border:1px solid var(--bd);border-radius:8px;cursor:pointer;transition:background .15s;margin-top:.35rem;}
  .reg-check-item:hover{background:var(--s2);}
  .reg-check-item input[type=checkbox]{width:18px;height:18px;flex-shrink:0;margin-top:.1rem;accent-color:var(--navy);cursor:pointer;}
  .reg-check-label{font-size:.88rem;color:var(--text);line-height:1.5;}
  .reg-success{text-align:center;padding:2.5rem 1.5rem;}
  .reg-success .ico{font-size:3.5rem;margin-bottom:1rem;}
  .reg-success h2{font-family:var(--ff-d);font-size:1.5rem;color:var(--navy);margin-bottom:.4rem;}
  .reg-number-wrap{background:var(--green-l);border:1px solid #05966930;border-radius:var(--r);padding:1.5rem;margin:1.25rem 0;text-align:center;}
  .reg-number-display{font-family:var(--ff-m);font-size:2.2rem;font-weight:700;color:var(--navy);letter-spacing:.05em;margin:.35rem 0;}
  .reg-invalid-banner{background:var(--red-l);border:1px solid #dc262630;border-radius:var(--r);padding:2rem;text-align:center;margin:2rem auto;max-width:480px;}
  .reg-instructions{background:linear-gradient(135deg,#eef4ff,#f0fdf4);border:1.5px solid #2563eb30;border-radius:var(--r);padding:1.5rem;margin-bottom:1.25rem;}
  .reg-instructions-title{font-family:var(--ff-d);font-size:1rem;color:var(--navy);font-weight:700;margin-bottom:.85rem;display:flex;align-items:center;gap:.5rem;}
  .reg-instructions ol{margin:0;padding-left:1.4rem;}
  .reg-instructions li{font-size:.88rem;color:var(--text);line-height:1.65;margin-bottom:.4rem;}
  .reg-instructions li:last-child{margin-bottom:0;}
  .reg-instructions li strong{color:var(--navy);}
  .reg-instructions li em{color:var(--blue);font-style:normal;font-weight:600;}
  .reg-num-pill{font-family:var(--ff-m);font-size:.78rem;background:var(--blue-l);color:var(--blue);padding:.2rem .6rem;border-radius:100px;}
  select.reg-select{width:100%;background:var(--bg);border:1.5px solid var(--bd);border-radius:8px;padding:.85rem 1rem;color:var(--text);font-family:var(--ff-b);font-size:1rem;outline:none;cursor:pointer;transition:border-color .2s;}
  select.reg-select:focus{border-color:var(--navy);}

  /* RUBRIC EDITOR */
  .rub-editor-row{display:grid;grid-template-columns:1fr 1fr;gap:.6rem;margin-bottom:.6rem;}
  @media(max-width:640px){.rub-editor-row{grid-template-columns:1fr;}}
  .rub-editor-card{background:var(--bg);border:1.5px solid var(--bd);border-radius:var(--r);padding:1rem;margin-bottom:.6rem;transition:border-color .15s;}
  .rub-editor-card:focus-within{border-color:var(--navy);}
  .rub-editor-head{display:flex;align-items:center;gap:.5rem;margin-bottom:.75rem;}
  .rub-editor-num{font-family:var(--ff-m);font-size:.72rem;color:var(--dim);background:var(--s2);padding:.2rem .55rem;border-radius:100px;flex-shrink:0;}
  .rub-editor-actions{display:flex;gap:.3rem;margin-left:auto;flex-shrink:0;}
  .rub-move-btn{padding:.3rem .55rem;border-radius:6px;border:1px solid var(--bd);background:var(--bg);font-size:.78rem;cursor:pointer;color:var(--dim);}
  .rub-move-btn:hover:not(:disabled){border-color:var(--navy);color:var(--navy);}
  .rub-move-btn:disabled{opacity:.3;cursor:default;}
  .rub-del-btn{padding:.3rem .55rem;border-radius:6px;border:1px solid var(--red)30;background:var(--bg);font-size:.78rem;cursor:pointer;color:var(--red);}
  .rub-del-btn:hover{background:var(--red-l);}
  .rub-view-table{width:100%;border-collapse:collapse;font-size:.88rem;}
  .rub-view-table th{text-align:left;font-family:var(--ff-m);font-size:.72rem;color:var(--dim);padding:.5rem .75rem;border-bottom:1px solid var(--bd);font-weight:400;text-transform:uppercase;letter-spacing:.05em;}
  .rub-view-table td{padding:.65rem .75rem;border-bottom:1px solid var(--s2);vertical-align:top;}
  .rub-view-table tr:last-child td{border-bottom:none;}
  .rub-total-row{display:flex;align-items:center;justify-content:space-between;padding:.85rem 1rem;background:var(--s1);border:1px solid var(--bd);border-radius:var(--r);margin-top:.75rem;}
  .rub-total-pts{font-family:var(--ff-m);font-size:1.1rem;color:var(--navy);font-weight:700;}
  .rub-steps-pill{display:inline-block;font-family:var(--ff-m);font-size:.72rem;background:var(--s2);color:var(--dim);padding:.2rem .55rem;border-radius:100px;}

  /* ADMIN SETUP GUIDE */
  .setup-guide{background:linear-gradient(135deg,#f0f9ff 0%,#f8faff 100%);border:1.5px solid #2563eb20;border-radius:var(--r);padding:1.25rem 1.5rem;margin-bottom:.9rem;}
  .setup-guide-title{font-family:var(--ff-d);font-size:1rem;color:var(--navy);font-weight:700;margin-bottom:.25rem;}
  .setup-guide-sub{font-size:.85rem;color:var(--dim);margin-bottom:1.1rem;line-height:1.5;}
  .setup-checklist{display:flex;flex-direction:column;gap:.5rem;margin-bottom:1.1rem;}
  .setup-item{display:flex;align-items:center;gap:.65rem;}
  .setup-check{width:20px;height:20px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:.72rem;flex-shrink:0;font-weight:700;}
  .setup-check.done{background:var(--green-l);color:var(--green);}
  .setup-check.todo{background:var(--s2);border:1.5px solid var(--bd);}
  .setup-item-text{font-size:.9rem;color:var(--text);}
  .setup-item-text.done{color:var(--dim);text-decoration:line-through;}
  .setup-item-note{font-size:.8rem;color:var(--dim);margin-left:auto;font-family:var(--ff-m);}
  .setup-share{background:var(--bg);border:1px solid var(--bd);border-radius:10px;padding:1rem;}
  .setup-share-lbl{font-family:var(--ff-m);font-size:.72rem;text-transform:uppercase;letter-spacing:.08em;color:var(--dim);margin-bottom:.65rem;}
  .setup-share-row{display:flex;align-items:center;gap:.5rem;margin-bottom:.45rem;}
  .setup-share-row:last-child{margin-bottom:0;}
  .setup-share-key{font-size:.8rem;color:var(--dim);width:88px;flex-shrink:0;}
  .setup-share-val{flex:1;font-family:var(--ff-m);font-size:.82rem;color:var(--navy);background:var(--s1);padding:.32rem .65rem;border-radius:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;}
  .setup-copy-btn{font-family:var(--ff-m);font-size:.72rem;padding:.3rem .65rem;border-radius:6px;border:1px solid var(--bd);background:var(--bg);color:var(--dim);cursor:pointer;white-space:nowrap;transition:all .15s;flex-shrink:0;}
  .setup-copy-btn:hover{background:var(--navy);color:#fff;border-color:var(--navy);}
  .setup-copy-btn.copied{background:var(--green-l);color:var(--green);border-color:#05966930;}

  /* SCHOOL-SELECT MARKETING PAGE */
  .mkt-page{display:flex;flex-direction:column;}
  .mkt-nav{display:flex;align-items:center;justify-content:space-between;padding:1.1rem 2rem;max-width:1100px;margin:0 auto;width:100%;}
  .mkt-nav-brand{display:flex;align-items:center;gap:.6rem;font-family:var(--ff-d);font-size:1.05rem;font-weight:700;color:var(--navy);}
  .mkt-nav-brand .mkt-ico{font-size:1.35rem;}
  .mkt-nav-sub{font-family:var(--ff-b);font-size:.8rem;font-weight:600;color:var(--dim);margin-left:.15rem;}
  @media(max-width:480px){.mkt-nav-sub{display:none;}}
  .mkt-hero{text-align:center;padding:4rem 1.5rem 3rem;max-width:760px;margin:0 auto;width:100%;}
  .mkt-hero-badge{display:inline-block;font-family:var(--ff-m);font-size:.72rem;letter-spacing:.1em;text-transform:uppercase;color:var(--blue);background:var(--blue-l);border:1px solid #2563eb30;padding:.35rem .9rem;border-radius:100px;margin-bottom:1.5rem;}
  .mkt-h1{font-family:var(--ff-d);font-size:clamp(2rem,5vw,3rem);color:var(--navy);line-height:1.2;margin-bottom:1rem;font-weight:900;}
  .mkt-h1 span{color:var(--blue);}
  .mkt-hero-sub{font-size:1.05rem;color:var(--dim);max-width:540px;margin:0 auto 2rem;line-height:1.75;}
  .mkt-hero-ctas{display:flex;gap:.75rem;justify-content:center;flex-wrap:wrap;margin-bottom:2.5rem;}
  .mkt-hero-ctas .btn{width:auto;padding:.85rem 1.75rem;font-size:1rem;}
  .mkt-slug-wrap{text-align:center;}
  .mkt-slug-label{font-family:var(--ff-m);font-size:.72rem;text-transform:uppercase;letter-spacing:.09em;color:var(--dim);margin-bottom:.6rem;}
  .mkt-slug-row{display:inline-flex;max-width:420px;width:100%;border-radius:10px;overflow:hidden;border:1.5px solid var(--bd);box-shadow:var(--shadow);}
  .mkt-slug-row:focus-within{border-color:var(--navy);}
  .mkt-slug-pre{padding:.72rem .9rem;background:var(--s2);color:var(--dim);font-size:.82rem;white-space:nowrap;display:flex;align-items:center;flex-shrink:0;border-right:1px solid var(--bd);}
  .mkt-slug-field{flex:1;border:none !important;border-radius:0 !important;outline:none !important;box-shadow:none !important;padding:.72rem .75rem;font-family:var(--ff-b);font-size:.95rem;background:var(--bg);color:var(--text);min-width:0;}
  .mkt-slug-go{padding:.72rem 1.1rem;background:var(--navy);color:#fff;border:none;border-left:1px solid #1e3a5f30;cursor:pointer;font-family:var(--ff-b);font-size:.92rem;font-weight:600;white-space:nowrap;transition:background .15s;flex-shrink:0;}
  .mkt-slug-go:hover{background:var(--navy-l);}
  .mkt-divider{border:none;border-top:1px solid var(--bd);margin:0 2rem;}
  .mkt-section{padding:3rem 1.5rem;max-width:1000px;margin:0 auto;width:100%;}
  .mkt-section-title{font-family:var(--ff-d);font-size:1.35rem;color:var(--navy);font-weight:700;text-align:center;margin-bottom:.4rem;}
  .mkt-section-sub{text-align:center;color:var(--dim);font-size:.92rem;margin-bottom:2rem;}
  .mkt-steps{display:grid;grid-template-columns:repeat(3,1fr);gap:1.25rem;}
  @media(max-width:640px){.mkt-steps{grid-template-columns:1fr;}}
  .mkt-step{background:var(--bg);border:1.5px solid var(--bd);border-radius:var(--r);padding:1.5rem;text-align:center;box-shadow:var(--shadow);}
  .mkt-step-num{font-family:var(--ff-m);font-size:.7rem;color:var(--blue);background:var(--blue-l);padding:.22rem .65rem;border-radius:100px;display:inline-block;margin-bottom:1rem;letter-spacing:.05em;text-transform:uppercase;}
  .mkt-step-ico{font-size:2rem;margin-bottom:.65rem;}
  .mkt-step h3{font-family:var(--ff-d);font-size:.95rem;color:var(--navy);margin-bottom:.4rem;}
  .mkt-step p{font-size:.85rem;color:var(--dim);line-height:1.6;}
  .mkt-feats{display:grid;grid-template-columns:repeat(2,1fr);gap:1rem;}
  @media(max-width:640px){.mkt-feats{grid-template-columns:1fr;}}
  .mkt-feat{background:var(--bg);border:1.5px solid var(--bd);border-radius:var(--r);padding:1.25rem 1.5rem;box-shadow:var(--shadow);display:flex;gap:1rem;align-items:flex-start;}
  .mkt-feat-ico{font-size:1.5rem;flex-shrink:0;}
  .mkt-feat h4{font-family:var(--ff-d);font-size:.9rem;color:var(--navy);margin-bottom:.3rem;}
  .mkt-feat p{font-size:.83rem;color:var(--dim);line-height:1.55;}
  .mkt-bottom{background:linear-gradient(135deg,#1e3a5f 0%,#2d5a8e 100%);padding:3.5rem 1.5rem;text-align:center;}
  .mkt-bottom h2{font-family:var(--ff-d);font-size:1.5rem;color:#fff;margin-bottom:.5rem;}
  .mkt-bottom p{color:#93c5fd;font-size:.95rem;margin-bottom:1.5rem;line-height:1.6;}
  .mkt-bottom-btn{display:inline-flex;align-items:center;justify-content:center;gap:.5rem;background:#fff;color:var(--navy);border:none;border-radius:8px;padding:.9rem 2rem;font-family:var(--ff-b);font-size:1rem;font-weight:600;cursor:pointer;transition:all .2s;box-shadow:0 4px 12px rgba(0,0,0,.15);}
  .mkt-bottom-btn:hover{background:var(--s1);transform:translateY(-1px);}
`;

// ─────────────────────────────────────────────
// DB ↔ STATE MAPPERS
// ─────────────────────────────────────────────
function dbToJudge(row) {
  return { id: row.id, alias: row.alias, projects: row.projects, joinedAt: new Date(row.joined_at).getTime(), department_id: row.department_id || null,
           // Every department the judge covers (migration 2026-10h — departments can share judges).
           department_ids: Array.isArray(row.department_ids) && row.department_ids.length
             ? row.department_ids : (row.department_id ? [row.department_id] : []) };
}
// The departments a judge covers. Always use this, never judge.department_id alone:
// a shared judge (2026-10h) covers several, department_id is only their first one.
function judgeDeptIds(j) {
  if (Array.isArray(j?.department_ids) && j.department_ids.length) return j.department_ids;
  return j?.department_id ? [j.department_id] : [];
}
// The one place a departments row becomes app state. judge_from / judge_to are the
// department's judge numbers (migration 2026-10g); both arrive undefined before that
// migration, which the app reads as "numbers restart per department" (the old way).
function dbToDept(r) {
  return { id: r.id, name: r.name, code: r.code || "", max_judges: r.max_judges, ord: r.ord,
           scoring_mode: r.scoring_mode === "feedback" ? "feedback" : "scored",
           judge_from: Number.isInteger(r.judge_from) ? r.judge_from : null,
           judge_to:   Number.isInteger(r.judge_to)   ? r.judge_to   : null,
           rubric_id:  r.rubric_id || null,     // 2026-10j; null = the school's default rubric
           // 2026-10k: null = every judge scores every project; N = each project gets N judges
           judges_per_project: Number.isInteger(r.judges_per_project) ? r.judges_per_project : null,
           // 2026-10f column, read since Phase 3 (2026-10-21): who competes for 1st/2nd/3rd —
           // the whole department (default) or each category inside it.
           award_grouping: r.award_grouping === "category" ? "category" : "department" };
}
// "8", "judge 8", "JUDGE08", "Judge8" → "Judge8". Anything else is returned trimmed,
// so the server can reject it with its own message.
function normJudgeAlias(raw) {
  const m = String(raw || "").trim().match(/^(?:judge)?\s*0*(\d{1,3})$/i);
  return m ? `Judge${parseInt(m[1], 10)}` : String(raw || "").trim();
}
function judgeNumOf(alias) {
  const m = String(alias || "").match(/^Judge(\d+)$/);
  return m ? parseInt(m[1], 10) : null;
}
function dbToLog(row) {
  return { id: row.id, time: new Date(row.created_at).getTime(), msg: row.message };
}
// RFC 4122 v4 — activity_log.id is a UUID column.
function newUuid() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
function dbToItLog(row) {
  return { id: row.id, ts: new Date(row.created_at).getTime(), level: row.level, module: row.module, event: row.event, detail: row.detail, payload: row.payload || {} };
}
function scoresToMap(rows) {
  return rows.reduce((acc, row) => {
    // v2: scores stored as JSONB criteria object { [criterion_id]: value }
    acc[`${row.judge_id}_${row.project_id}`] = {
      criteria: row.criteria || {},
      notes: row.notes || "",
      // Feedback-mode departments only; '' everywhere else, and undefined until
      // migration 2026-10f has been run.
      commendation: row.commendation || "",
      // Strength / Next-step comments and the safety check (migration 2026-10o; the
      // elementary form). {} / false on every other rubric and before the migration.
      feedback: row.feedback && typeof row.feedback === "object" ? row.feedback : {},
      safety: row.safety_concern === true,
      time: new Date(row.submitted_at).getTime(),
    };
    return acc;
  }, {});
}
// Scores this device has saved but not yet synced (sf_offline_queue), as score-map entries
// for ONE school. Overlaid on every server load: loadScores() used to replace state with the
// server's rows, so after a refresh a judge saw "0 scored" and an empty form for work that
// was safe on the device — and redid it. The queued value always wins: the next flush
// upserts exactly that value, so it is what the server is about to hold.
function queuedScoresFor(schoolId) {
  return readQueue().reduce((acc, item) => {
    const d = item?.data;
    if (!d || d.school_id !== schoolId) return acc;
    acc[`${d.judge_id}_${d.project_id}`] = {
      criteria: d.criteria || {}, notes: d.notes || "", commendation: d.commendation || "",
      feedback: d.feedback && typeof d.feedback === "object" ? d.feedback : {}, safety: d.safety_concern === true,
      time: item.ts || 0,
    };
    return acc;
  }, {});
}
function delibNotesToMap(rows) {
  return rows.reduce((acc, row) => {
    acc[`${row.judge_id}_${row.project_id}`] = {
      comment: row.comment || "", recommendation: row.recommendation || "Pending",
      flagged: row.flagged || false, submittedAt: new Date(row.submitted_at).getTime(),
    };
    return acc;
  }, {});
}
function finalDecisionsToMap(rows) {
  return rows.reduce((acc, row) => {
    acc[row.project_id] = {
      award: row.award || "Pending", adminNotes: row.admin_notes || "",
      finalized: row.finalized || false,
      finalizedAt: row.finalized_at ? new Date(row.finalized_at).getTime() : null,
    };
    return acc;
  }, {});
}

// Registration link token from URL — computed once at module load
const urlRegToken = typeof window !== "undefined"
  ? new URLSearchParams(window.location.search).get("register")
  : null;

// Public results share token from URL (?token=…) — computed once at module load.
// Validated against the share_links table in init(); see shareUrl().
const urlShareToken = typeof window !== "undefined"
  ? new URLSearchParams(window.location.search).get("token")
  : null;

// Project list share token from URL — computed once at module load
const urlProjListToken = typeof window !== "undefined"
  ? new URLSearchParams(window.location.search).get("projects")
  : null;

// ── Admin password reset (2026-12-11) ──
// Supabase's reset email opens /s/{slug}#access_token=…&type=recovery (implicit flow — the
// supabase-js default). supabase-js turns that into a session and announces PASSWORD_RECOVERY, but
// it may announce it before App has subscribed, so the address is read HERE, at module load: the
// client clears it only after a network round trip, so it is always still there now.
// An expired or used link comes back as #error=…&error_code=otp_expired: supabase-js leaves that
// in the address and signs nobody in, so it is read here and removed, and the sign-in screen says
// what happened instead of the page silently ignoring the link.
const URL_AUTH = (() => {
  if (typeof window === "undefined") return { recovery: false, error: "" };
  const h = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const q = new URLSearchParams(window.location.search);
  const error = h.get("error_code") || h.get("error") || q.get("error_code") || "";
  if (error) {
    ["error", "error_code", "error_description"].forEach(k => q.delete(k));
    const rest = q.toString();
    try { window.history.replaceState(window.history.state, "", window.location.pathname + (rest ? `?${rest}` : "")); }
    catch { /* an old browser keeps the address — harmless */ }
  }
  return { recovery: !error && h.get("type") === "recovery" && !!h.get("access_token"), error };
})();

// The Admin PIN rule — the same as sign-up and create_school(): 4–8 digits, nothing trivially
// guessable. "" when fine, else the sentence to show. Change PIN and "Forgot your PIN?" share it.
function pinRuleProblem(next, confirm) {
  if (!/^\d{4,8}$/.test(next)) return "New PIN must be 4–8 digits.";
  if (/^(\d)\1+$/.test(next) || ["1234","12345","123456","1234567","12345678"].includes(next)) {
    return "Choose a less predictable PIN (not 0000, 1111, 1234, ...).";
  }
  if (next !== confirm) return "New PIN and confirmation do not match.";
  return "";
}
// "Forgot your PIN?" wrong-password pause: 5 wrong passwords in a row → 30 s. Kept at module level
// so no Date.now() runs inside App (rule 37); Supabase also rate-limits sign-ins on its side.
const pinPwGuard = { n: 0, until: 0 };
function pinPwWait() { const ms = pinPwGuard.until - Date.now(); return ms > 0 ? Math.ceil(ms / 1000) : 0; }
function pinPwWrong() {
  const attempt = pinPwGuard.n + 1, paused = attempt >= 5;
  pinPwGuard.n = paused ? 0 : attempt;
  pinPwGuard.until = paused ? Date.now() + 30000 : 0;
  return { attempt, paused };
}
function pinPwRight() { pinPwGuard.n = 0; pinPwGuard.until = 0; }
// A new account password — the same minimum as sign-up (8); Supabase Auth stops at 72 characters.
function newPasswordProblem(pw, again) {
  if (pw.length < 8) return "Password must be at least 8 characters.";
  if (pw.length > 72) return "Password must be at most 72 characters.";
  if (pw !== again) return "Passwords do not match.";
  return "";
}

// ─────────────────────────────────────────────
// APP
// ─────────────────────────────────────────────
export default function App() {
  // ── SCHOOL / AUTH STATE ───────────────────────────────────
  const [session,       setSession]       = useState(null);   // Supabase Auth session
  const [adminHere,     setAdminHere]     = useState(false);  // signed in as an admin of THIS school (URL slug)
  const [currentSchool, setCurrentSchool] = useState(null);   // { id, name, slug } — invite_code/admin_pin are NOT readable; use loadInviteCode() / verifyAdminPin()
  const [schoolLoading, setSchoolLoading] = useState(!!urlSchoolSlug); // true while resolving slug

  // ── RUBRIC STATE ─────────────────────────────────────────
  // The school's rubric LIBRARY (2026-10j): each department uses one of these
  // (departments.rubric_id; NULL = the default, rubrics.is_active). Never read a single
  // "the rubric" for scoring — use projRubric(proj) / rubricFor(deptId).
  const [rubrics,       setRubrics]       = useState([]);              // [{ id, name, criteria, is_active }]
  const [rubricsReady,  setRubricsReady]  = useState(false);           // the school's rubrics (or this device's copy) are in (F4)
  const [schoolUnreachable, setSchoolUnreachable] = useState(false);   // the school lookup FAILED — not "no such school" (F4)
  const [rubricId,      setRubricId]      = useState(null);            // rubric open in the Rubric tab (null = default)
  const [rubricNew,     setRubricNew]     = useState(null);            // { name, from } while creating one
  const [rubricRename,  setRubricRename]  = useState(null);            // draft name while renaming
  const [rubricDelAsk,  setRubricDelAsk]  = useState(false);
  const [editingRubric, setEditingRubric] = useState(false);           // rubric editor open
  const [rubricDraft,   setRubricDraft]   = useState([]);              // draft criteria during edit
  const [rubricSaving,  setRubricSaving]  = useState(false);
  const [rubricErr,     setRubricErr]     = useState("");     // save / validation error shown in the Rubric tab
  const [rubricConfirm, setRubricConfirm] = useState(null);   // { criteria, impact } awaiting "save anyway" when scores exist

  // ── SCHOOL REGISTRATION STATE ────────────────────────────
  const [schoolForm, setSchoolForm] = useState({ name:"", slug:"", email:"", password:"", confirmPass:"", adminPin:"", confirmPin:"" });
  const [schoolFormErr, setSchoolFormErr] = useState("");
  const [schoolRegistering, setSchoolRegistering] = useState(false);
  const [schoolCreatedNeedsConfirm, setSchoolCreatedNeedsConfirm] = useState(""); // slug, when email confirmation is pending
  // The auth account from a sign-up whose school step failed (e.g. URL taken). Retrying reuses
  // it — calling signUp() again would fail with "User already registered" and strand the user.
  const [pendingSignup, setPendingSignup] = useState(null);   // { email, userId, hasSession }

  // ── ADMIN EMAIL (for v2 Supabase Auth login) ─────────────
  const [adminEmail, setAdminEmail] = useState("");

  const [view,        setView]       = useState(
    urlRegToken      ? "public-register"  :
    urlProjListToken ? "public-projects"  :
    urlShareToken    ? "public-results"   :
    (URL_AUTH.recovery || URL_AUTH.error) ? "admin-login" :   // a password-reset email link (2026-12-11)
    urlSchoolSlug    ? "landing"          : "school-select"
  );
  const [departments, setDepartments] = useState(DEFAULT_DEPARTMENTS);
  // Per-school project categories (migration 2026-10e). Falls back to
  // DEFAULT_CATEGORIES until the table loads, or if the migration is missing.
  const [categories,  setCategories]  = useState(
    DEFAULT_CATEGORIES.map((c, i) => ({ id: null, name: c.name, code: c.code, ord: i })));
  const [projects,    setProjects]   = useState([]);
  const [judges,      setJudges]     = useState([]);
  const [scores,     setScores]  = useState({});
  const [log,        setLog]     = useState([]);
  const [locked,     setLocked]  = useState(false);
  const [loading,    setLoading] = useState(true);
  const [judge,      setJudge]   = useState(null);
  const [isOnline,   setIsOnline] = useState(typeof navigator !== "undefined" ? navigator.onLine : true);
  const [offlineQueue, setOfflineQueue] = useState(() => readQueue());
  const flushingRef = useRef(false); // guards against concurrent offline-queue flushes
  // The last score each judge+project saved DIRECTLY ({ payload, seq }) — so a flush whose older
  // queued copy was still in flight can put the newer one back on top (F3).
  const directSavesRef = useRef({});
  // Diagnostics. The mount effect and window error listeners close over the FIRST render,
  // where currentSchool is still null — they pass the school id to addItLog explicitly.
  // Live-updates connection of THIS device: "connecting" | "live" | "down" (Alerts → Event health).
  const [realtime, setRealtime] = useState({ status: "connecting", since: null });
  // Who this device is, for every IT-log entry (see addItLog). Kept current by an effect.
  const logCtxRef = useRef({ role: "visitor", judgeId: null, alias: null });
  // Clock for the Alerts health board ("idle 20 min", "errors in the last hour"). Ticks every
  // 30 s while an admin is signed in — reading Date.now() during render is impure (rule 37).
  const [nowTick, setNowTick] = useState(() => Date.now());
  const clientErrRef    = useRef({ count: 0, seen: new Set() }); // CLIENT_ERROR de-dupe + per-session cap
  const [lastSyncAt, setLastSyncAt] = useState(() => {
    try {
      const raw = localStorage.getItem("sf_last_sync_at");
      const n = raw ? parseInt(raw, 10) : NaN;
      return Number.isFinite(n) && n > 0 ? n : null;
    } catch {
      return null;
    }
  });
  const [scoringPid, setScoringPid]  = useState(null);
  const [draftSc,    setDraftSc]     = useState({});
  const [draftNotes, setDraftNotes]  = useState("");
  // Feedback-mode only: the commendation this judge is giving. Free text, seeded
  // from COMMENDATIONS but never limited to it.
  const [draftCommend, setDraftCommend] = useState("");
  // Elementary form (2026-27): Strength / Next step + the safety-concern check.
  const [draftFb,     setDraftFb]     = useState({ strength: "", next_step: "" });
  const [draftSafety, setDraftSafety] = useState(false);
  // When the form was refilled from an unsubmitted draft (shown so the judge knows why).
  const [draftRestoredAt, setDraftRestoredAt] = useState(null);
  const [regName,    setRegName]     = useState("");
  const [regCode,    setRegCode]     = useState("");
  const [regDept,    setRegDept]     = useState("");
  // Judge numbering (migration 2026-10g): "school" = one list for the whole school
  // (DEFAULT — the number decides the department), "department" = numbers restart
  // in every department (the pre-2026-10g behaviour).
  const [judgeNumbering,   setJudgeNumbering]   = useState("school");
  // Judge roster (2026-10k): which departments each judge NUMBER covers — replaces ranges.
  const [roster,           setRoster]           = useState([]);    // [{ number, department_id }]
  const [hasRoster,        setHasRoster]        = useState(false); // judge_roster table exists
  const [rosterDraft,      setRosterDraft]      = useState(null);  // { [number]: [deptId…] } while editing
  const [judgeLabels,      setJudgeLabels]      = useState({});    // { [number]: "Ms. Rabah" } — admins only
  const [labelDrafts,      setLabelDrafts]      = useState({});    // { [number]: "…" } unsaved edits
  // Setup → Judges "Suggested setup": how many judges are coming, and the target scores per
  // project. Planning inputs only — nothing is written until the admin presses Apply then Save.
  const [sugJudges,        setSugJudges]        = useState("");     // "" = use the numbers in use
  const [sugPanel,         setSugPanel]         = useState(3);
  const [projectJudges,    setProjectJudges]    = useState([]);    // panels: [{ project_id, judge_number }]
  // Judging schedule (2026-10p). While it has rows it decides who judges what, in which round.
  const [schedule,         setSchedule]         = useState([]);    // [{ judge_number, round_no, project_id }]
  const [scheduleSlots,    setScheduleSlots]    = useState([]);    // [{ kind, no?, label, start, end }]
  const [hasSchedule,      setHasSchedule]      = useState(true);  // false = migration 2026-10p not run
  const [schedDraft,       setSchedDraft]       = useState(null);  // an imported file under review
  const [schedTpl,         setSchedTpl]         = useState(SCHED_TPL_DEFAULT);  // template maker (times)
  const [judgeListFor,     setJudgeListFor]     = useState(null);  // judge grid: number whose project list is open
  const [schedMsg,         setSchedMsg]         = useState(null);  // { ok, text }
  const [schedBusy,        setSchedBusy]        = useState(false);
  const [schedClearAsk,    setSchedClearAsk]    = useState(false);
  const [panelBusy,        setPanelBusy]        = useState("");    // deptId while a panel action runs
  const [panelMsg,         setPanelMsg]         = useState("");
  const [panelOpen,        setPanelOpen]        = useState({});    // { [deptId]: true } assignment table shown
  // Highest judge number allowed (2026-10i): 15 by default, up to 90. null = not stored yet.
  const [judgeMaxSetting,  setJudgeMaxSetting]  = useState(null);
  const [judgeMaxDraft,    setJudgeMaxDraft]    = useState("");
  // Project code template (Setup → Project codes). Default {DEPT}-{CAT}-{NUM} → "PK-LS-001".
  const [codeFormat,       setCodeFormat]       = useState(DEFAULT_CODE_FORMAT);
  const [codeFormatDraft,  setCodeFormatDraft]  = useState(null);  // null = not editing
  // School year shown as "SY …" (Setup → School year). "" = automatic (AUTO_SCHOOL_YEAR).
  const [schoolYear,       setSchoolYear]       = useState("");
  const [schoolYearDraft,  setSchoolYearDraft]  = useState(null);  // null = not editing
  const [schoolYearMsg,    setSchoolYearMsg]    = useState(null);  // { ok, text }
  const syText              = schoolYear || AUTO_SCHOOL_YEAR;
  // Minimum score to place (Setup → Minimum score to place). 0 = off, nothing changes.
  // Stored as a PERCENT, never points: two rubrics are in use (42 and 100) and
  // projectMax() varies per project (grade < 5 drops abstract), so "50 points" would
  // mean "impossible" on one rubric and "half" on another. See rule 72.
  const [minPlacePct,      setMinPlacePct]      = useState(0);
  // No-show projects (rule 87): { [projectId]: markedAtISO } — app_settings.no_show_projects.
  const [noShows,          setNoShows]          = useState({});
  const [noShowBusy,       setNoShowBusy]       = useState(null);   // project id being saved
  const [minPlaceDraft,    setMinPlaceDraft]    = useState(null);  // null = not editing
  const [minPlaceMsg,      setMinPlaceMsg]      = useState(null);  // { ok, text }
  const defaultResultsTitle = `Science Fair SY ${syText} — Final Results`;
  // School branding (migration 2026-10l). schoolId says WHICH school these paths belong to —
  // brandingUrl() refuses to show them for any other school.
  const [branding,         setBranding]         = useState({ schoolId: null, logoPath: null, posterPath: null, posterAlt: "", missing: false });
  const [brandDraft,       setBrandDraft]       = useState(null);  // picked + shrunk, not yet saved: { kind, blob, url, width, height, type }
  const [posterAltDraft,   setPosterAltDraft]   = useState(null);  // null = not editing the description
  const [brandBusy,        setBrandBusy]        = useState("");    // "logo" | "poster" while saving
  const [brandMsg,         setBrandMsg]         = useState(null);  // { kind, ok, text }
  const [brandConfirm,     setBrandConfirm]     = useState("");    // kind waiting for "Remove?" confirmation
  const logoInputRef   = useRef(null);
  const posterInputRef = useRef(null);
  const brandUrlRef    = useRef(null);                             // preview object URL, revoked on unmount
  useEffect(() => () => { if (brandUrlRef.current) URL.revokeObjectURL(brandUrlRef.current); }, []);
  // Tab / window title: the school's name on its pages, the platform name on the homepage.
  useEffect(() => {
    document.title = currentSchool?.name ? `${currentSchool.name} · Science Fair` : "Qritiko — Science Fair Judging";
  }, [currentSchool?.name]);
  const [removeJudgeAsk,   setRemoveJudgeAsk]   = useState(null); // judge being removed (PIN modal)
  const [removeJudgePin,   setRemoveJudgePin]   = useState("");
  const [removeJudgeErr,   setRemoveJudgeErr]   = useState("");
  const [regErr,     setRegErr]      = useState("");
  const [regBusy,    setRegBusy]     = useState(false);   // a sign-in attempt is in flight (F6)
  const regBusyRef = useRef(false);
  const [adminPass,         setAdminPass]         = useState("");
  const [adminErr,          setAdminErr]          = useState("");
  const [adminLoginAttempts, setAdminLoginAttempts] = useState(0);
  const [adminLockoutUntil,  setAdminLockoutUntil]  = useState(null);
  // Admin password reset (2026-12-11) — see URL_AUTH. pwReset = the "Forgot your password?" box on
  // the sign-in screen; pwRecovery = this tab was opened from the reset email (a recovery session),
  // so it asks for the new password before anything else.
  const [pwReset,    setPwReset]    = useState(() => ({ open: !!URL_AUTH.error, email: "", busy: false,
    msg: URL_AUTH.error ? { ok: false, text: "That email link has expired or was already used. If you were resetting your password, ask for a new link below." } : null }));
  const [pwRecovery, setPwRecovery] = useState(URL_AUTH.recovery);
  const [pwNew,      setPwNew]      = useState({ pw: "", again: "", busy: false, msg: null });
  const [authReady,  setAuthReady]  = useState(false);   // the first auth event arrived: `session` is known
  const pwResetSendingRef = useRef(false);
  const pwNewSavingRef    = useRef(false);
  const [deptMaxDrafts, setDeptMaxDrafts] = useState({});  // { [deptId]: string }
  const [adminTab,   setAdminTab]    = useState("overview");
  // Help (2026-11): the judge's "How to judge" screen, and the admin Help tab's view + FAQ search.
  const [judgeHelp,  setJudgeHelp]   = useState(false);
  const [helpView,   setHelpView]    = useState("guide");   // guide | judges | faq
  const [helpQuery,  setHelpQuery]   = useState("");
  // "📲 Install app" (2026-12-04): "ready" = the browser offered to install, "done" = installed now.
  const installState = useSyncExternalStore(installSubscribe, installSnapshot, () => "");
  const [installHelp, setInstallHelp] = useState(false);   // iPhone / iPad: the Add to Home Screen steps
  // The browser's own install box (Chrome / Edge / Android / Chromebook), or the iPhone / iPad steps.
  // prompt() is called straight from the tap (it needs the tap) and only once per event.
  function installApp() {
    const e = takeInstallEvent();
    if (!e) { if (IS_IOS) setInstallHelp(true); return; }
    let shown;
    try { shown = e.prompt(); } catch (err) { shown = Promise.reject(err); }
    Promise.resolve(shown).then(() => e.userChoice).then((c) => {
      const outcome = c?.outcome === "accepted" || c?.outcome === "dismissed" ? c.outcome : "unknown";
      addItLog("INFO", "SYSTEM", "APP_INSTALL_PROMPT", `Install app: ${outcome}`, { outcome });
    }).catch(() => { /* the browser refused to show it — the menu's Install still works */ });
  }
  // "Is this app up to date?" (2026-12-09): checked once per page load when the landing page shows.
  const appVersion = useSyncExternalStore(verSubscribe, verSnapshot, verSnapshot);
  useEffect(() => { if (view === "landing") checkAppVersion(false); }, [view]);

  // Setup tab (departments + project categories)
  const [deptEdits,    setDeptEdits]    = useState({});  // { [deptId]: { name, code } } — only while editing
  const [catEdits,     setCatEdits]     = useState({});  // { [catId]:  { name, code } }
  const [newDept,      setNewDept]      = useState({ name: "", code: "" });
  const [newCat,       setNewCat]       = useState({ name: "", code: "" });
  const [setupErr,     setSetupErr]     = useState("");
  const [setupConfirm, setSetupConfirm] = useState(null); // { kind:"dept"|"cat", id, name, used? }

  // Share state
  const [shareToken,      setShareToken]      = useState("");
  const [shareEnabled,    setShareEnabled]    = useState(false);
  const [shareExpiry,     setShareExpiry]     = useState("never");
  const [shareCreated,    setShareCreated]    = useState(null);
  const [shareShowRubric, setShareShowRubric] = useState(true);
  const [shareTitle,      setShareTitle]      = useState("");   // "" = the default title below
  const [copied,          setCopied]          = useState(false);

  // Project list share state
  // The invite code is no longer readable from the schools row (anon must not
  // have it — it is verified server-side). Admins fetch their own via RPC.
  const [inviteCode,   setInviteCode]   = useState("");
  const [pinForm,      setPinForm]      = useState({ current:"", next:"", confirm:"" });
  const [pinFormMsg,   setPinFormMsg]   = useState(null); // { ok:boolean, text:string }
  const [pinSaving,    setPinSaving]    = useState(false);
  // "Forgot your PIN?" (2026-12-11): the account password stands in for the current PIN.
  const [pinReset,     setPinReset]     = useState(false);
  const [pinPw,        setPinPw]        = useState("");
  const [shareTokenValid,   setShareTokenValid]   = useState(false);
  const [shareErr,          setShareErr]          = useState("");   // a share-link change that did NOT save (F10)
  const [adminMsg,          setAdminMsg]          = useState(null); // { ok, text } — an admin action's outcome, top of every tab (F11)
  const [shareTokenChecked, setShareTokenChecked] = useState(!urlShareToken);
  const [projListToken,   setProjListToken]   = useState("");
  const [projListCopied,  setProjListCopied]  = useState(false);
  const [setupCopied,     setSetupCopied]     = useState(null); // null | "url" | "code"
  const [projListValid,   setProjListValid]   = useState(false);
  const [projListChecked, setProjListChecked] = useState(!urlProjListToken);

  // IT logs state
  const [activityFilter, setActivityFilter] = useState("");
  const [itLogs,       setItLogs]       = useState([]);
  const [itFilter,     setItFilter]     = useState("ALL");
  const [itRange,      setItRange]      = useState("all");   // IT_RANGES id
  const [itExpanded,   setItExpanded]   = useState({});
  const [reportCopied, setReportCopied] = useState(false);
  const [snapCopied,   setSnapCopied]   = useState(false);
  const [itUnlocked,   setItUnlocked]   = useState(false);
  const [itPin,        setItPin]        = useState("");
  const [itPinErr,     setItPinErr]     = useState("");

  // Reset modal state
  const [showReset,    setShowReset]    = useState(false);
  const [resetPin,     setResetPin]     = useState("");
  const [resetPinErr,  setResetPinErr]  = useState("");
  const [resetDone,    setResetDone]    = useState(false);

  // Deliberation state
  const [deliberationNotes,  setDeliberationNotes]  = useState({});
  const [finalDecisions,     setFinalDecisions]     = useState({});
  // The award a dropdown in Validation → Deliberation is set to but NOT saved yet ({ pid: award }).
  // Until 2026-11 the dropdown wrote straight into finalDecisions, so the screen (and the
  // admin's preview) changed before anything was saved, and "Pending" could never be saved (F7b).
  const [awardDrafts,        setAwardDrafts]        = useState({});
  const [deliberationOpen,   setDeliberationOpen]   = useState(false);
  const [delibDraftComment,  setDelibDraftComment]  = useState("");
  const [delibDraftRec,      setDelibDraftRec]      = useState("Pending");
  const [delibDraftFlagged,  setDelibDraftFlagged]  = useState(false);
  const [delibReportCopied,  setDelibReportCopied]  = useState(false);
  const [delibDrafts,        setDelibDrafts]        = useState({}); // { [pid]: { comment, rec, flagged } }
  const [deliberationReason, setDeliberationReason] = useState(null); // "tie"|"manual"|null

  // Score backup state
  const [scoreBackups,   setScoreBackups]   = useState([]);
  const [savingBackup,   setSavingBackup]   = useState(false);
  const [backupSaved,    setBackupSaved]    = useState(false);

  // Validation & finalization state
  const [judgeValidations,   setJudgeValidations]   = useState({});
  const [adminValidation,    setAdminValidation]     = useState(null);
  const [resultsFinalized,   setResultsFinalized]    = useState(false);
  const [valComment,         setValComment]          = useState("");
  const [showValForm,        setShowValForm]         = useState(false);
  const [valReviseErr,       setValReviseErr]        = useState("");
  const [lockErr,            setLockErr]             = useState("");
  const [valErr,             setValErr]              = useState("");  // judge/admin validation save failed
  const [delibErr,           setDelibErr]            = useState("");  // admin Deliberation tab save failed
  const [awardsMsg,          setAwardsMsg]           = useState(null); // Awards tab: { ok, text }
  const [awardsBusy,         setAwardsBusy]          = useState(false);
  const [delibNoteErr,       setDelibNoteErr]        = useState("");  // judge deliberation note save failed
  const [judgeSignOutAsk,    setJudgeSignOutAsk]     = useState(false);  // inline "sign out anyway?" step
  const [transferAllowances, setTransferAllowances]  = useState({}); // { [alias]: expiryTs }

  // Transfer PIN modal state
  const [showTransferPinModal,  setShowTransferPinModal]  = useState(false);
  const [transferPinAlias,      setTransferPinAlias]      = useState("");
  const [transferPin,           setTransferPin]           = useState("");
  const [transferPinErr,        setTransferPinErr]        = useState("");

  // Project management state
  const [showAddProject,     setShowAddProject]      = useState(false);
  // ── Participation-form scanner (admin Projects tab) ──
  // Cards live only in memory: the photos are never uploaded anywhere except /api/scan-form,
  // and nothing is written to the DB until the admin presses Save on a card.
  const [scanOpen,           setScanOpen]            = useState(false);
  const [scanCards,          setScanCards]           = useState([]);   // see newScanCard()
  // Projects CSV import — memory only until the admin presses Import (like the scanner).
  const [importRows,         setImportRows]          = useState(null); // null = closed; [{ key, line, …, include, status, error, savedNum }]
  const [importDeptMap,      setImportDeptMap]       = useState({});   // { fileDeptName(lowercase): deptId | "" }
  const [importFileName,     setImportFileName]      = useState("");
  const [importMsg,          setImportMsg]           = useState("");
  const [importBusy,         setImportBusy]          = useState(false);
  // Booth code cards (2026-11-19): what was last printed, so a changed project is caught.
  // app_settings.code_cards_printed = { at, cards: { [projectId]: { code, title, cat, grade, booth, pv, names } } }
  // — public columns + a timestamp only (app_settings is anon-readable: never names, rule 45).
  const [codeCardsPrinted,   setCodeCardsPrinted]    = useState({ at: "", cards: {} });
  const [cardDept,           setCardDept]            = useState("all");
  const [cardWhich,          setCardWhich]           = useState("all");    // all | changed
  const [cardNames,          setCardNames]           = useState(true);
  const [cardPending,        setCardPending]         = useState(null);     // cards sent to the print page, not yet confirmed
  const [cardMsg,            setCardMsg]             = useState("");
  const [scanSaving,         setScanSaving]          = useState(false);
  const [scanDiscardAsk,     setScanDiscardAsk]      = useState(false);
  const scanUrlsRef = useRef([]);   // object URLs for thumbnails — revoked when the scanner closes
  const [editingProject,     setEditingProject]      = useState(null); // project id being edited
  const [projSaveErr,        setProjSaveErr]         = useState("");   // "NOT saved" message in the project editor
  const [projSaving,         setProjSaving]          = useState(false); // a project save is in flight (disables the button)
  const projSavingRef = useRef(false);  // same flag, readable synchronously inside one click burst
  const projAutoNumRef = useRef("");    // the number Add Project pre-filled — still that value = "pick one for me"
  // The add/edit form renders at the TOP of the Projects tab, so on a 63-project list pressing
  // Edit opened it far above the viewport and looked like nothing had happened (reported
  // 2026-10-21). Bring it on screen instead of moving it — it is one form for both Add and Edit,
  // and the list below has to stay visible to check numbers against.
  const projFormRef = useRef(null);
  const [scoreSaving,        setScoreSaving]         = useState(false); // a score submit is in flight
  const [scoreErr,           setScoreErr]            = useState("");    // why the last Submit did NOT save (F2)
  const [unsentNote,         setUnsentNote]          = useState("");    // landing note: this device kept unsent scores (F3)
  const scoreSavingRef = useRef(false);
  const judgesLoadedRef = useRef(false); // the judges list was READ from the server (empty ≠ unreachable)
  const [projForm,           setProjForm]            = useState(blankProjForm("", catNames()[0] || ""));
  const [showDeleteConfirm,  setShowDeleteConfirm]   = useState(false);
  const [deleteProjectId,    setDeleteProjectId]     = useState(null);

  // Registration feature state
  const [regLinks,        setRegLinks]       = useState([]);
  const [regSubmissions,  setRegSubmissions]  = useState([]);
  const [deleteRegSub,    setDeleteRegSub]    = useState(null); // submission pending delete
  const [regTokenData,    setRegTokenData]    = useState(null);
  const [regTokenChecked, setRegTokenChecked] = useState(!urlRegToken);
  const [regSubmitting,   setRegSubmitting]   = useState(false);
  const [regSuccess,      setRegSuccess]      = useState(null);
  const [regFormErr,      setRegFormErr]      = useState("");
  const [regLinkCopied,   setRegLinkCopied]   = useState(false);
  const [regForm,         setRegForm]         = useState({
    studentName: "", gradeLevel: "", division: "", schoolName: "",
    studentEmail: "", emailConfirm: "", contactNumber: "",
    projectTitle: "", category: "", projectType: "Individual", groupMembers: "",
    advisorName: "", advisorEmail: "", schoolDepartment: "",
    description: "", researchQuestion: "", hypothesis: "",
    needsElectricity: false, specialEquipment: "", hasTrifold: true,
    isOriginalWork: false, agreesToRules: false, guardianName: "", guardianSignature: "",
  });

  const EXPIRY_MS = { "1h":3600000, "24h":86400000, "7d":604800000, "never":Infinity };
  const EXPIRY_OPTS = [{ val:"1h",label:"1 Hour" },{ val:"24h",label:"24 Hours" },{ val:"7d",label:"7 Days" },{ val:"never",label:"Never" }];
  const backdrop = null;

  // ── SUPABASE LOADERS ──────────────────────────────────────
  // Loaders never seed. Seeding is ensureSeedData()'s job (it runs once the admin
  // is authenticated — RLS blocks anonymous inserts anyway, so an inline seed here
  // silently failed for judges and the public). If the table is empty we keep the
  // DEFAULT_* fallback so the UI still renders.
  // Loaders used to drop error responses on the floor: an expired session, a permission
  // problem or a failed request left the screen on old or empty data and nothing was logged.
  // One LOAD_FAILED per table + error per page load (realtime re-runs loaders constantly).
  const loadErrSeenRef = useRef(null);
  function noteLoadError(table, error, sid) {
    if (!error) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;   // offline: expected, the banner says so
    if (MISSING_TABLE(error) || MISSING_COL(error)) return;              // an unrun migration: those paths log their own
    // Admin-only tables (no privileges for anyone else) refuse every judge and visitor — expected.
    if (error.code === "42501" && ["project_private", "judge_labels"].includes(table)
        && logCtxRef.current.role !== "admin") return;
    const seen = loadErrSeenRef.current || (loadErrSeenRef.current = new Set());
    const key = `${table}:${error.code || error.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    addItLog("ERROR","DB","LOAD_FAILED",`Could not load ${table} — this screen may show old or missing data`,
      { table, code: error.code || null, error: String(error.message || "").slice(0, 200) }, sid);
  }

  async function loadDepartments(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const raw = await supabase.from("departments").select("*").eq("school_id", schoolId).order("ord");
    noteLoadError("departments", raw.error, schoolId);
    const { data } = cachedRead(`${schoolId}_departments`, raw);   // F4: last good copy when unreachable
    if (data && data.length > 0) {
      // scoring_mode arrives undefined if migration 2026-10f has not been run —
      // default to 'scored', which is exactly how the app behaved before it existed.
      setDepartments(data.map(dbToDept));
    }
  }

  async function loadCategories(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const raw = await supabase.from("categories")
      .select("*").eq("school_id", schoolId).order("ord");
    if (raw.error && !MISSING_TABLE(raw.error)) noteLoadError("categories", raw.error, schoolId);
    const { data, error } = cachedRead(`${schoolId}_categories`, raw);   // F4
    if (error) {
      // 42P01 / PGRST205 = migration 2026-10e has not been run on this project.
      // Keep the built-in list so every dropdown still works.
      if (error.code === "42P01" || error.code === "PGRST205") {
        addItLog("WARN","DB","CATEGORIES_TABLE_MISSING",
          "The categories table is missing — using the built-in list. Run migration 2026-10e.",
          { error: error.message });
      }
      noteLoadError("categories", error, schoolId);
      return;
    }
    if (data && data.length > 0) {
      setCategories(data.map(r => ({ id: r.id, name: r.name, code: r.code || "", ord: r.ord })));
    }
  }
  // School branding (migration 2026-10l). Public read, so judges and visitors get it too.
  async function loadBranding(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const { data, error } = await supabase.from("school_branding")
      .select("logo_path, poster_path, poster_alt").eq("school_id", schoolId).maybeSingle();
    if (error) {
      // 42P01 / PGRST205 = migration 2026-10l not run: the one school with a bundled logo keeps
      // it, everyone else gets the monogram. Any other error (offline…) keeps what is showing.
      const missing = error.code === "42P01" || error.code === "PGRST205";
      if (missing) addItLog("WARN", "DB", "BRANDING_TABLE_MISSING",
        "The school_branding table is missing — run migration 2026-10l.", { error: error.message }, schoolId);
      noteLoadError("school_branding", error, schoolId);
      setBranding(prev => (prev.schoolId === schoolId && !missing) ? prev
        : { schoolId, logoPath: LEGACY_LOGOS[schoolId]?.path || null, posterPath: null, posterAlt: "", missing });
      return;
    }
    setBranding({ schoolId, logoPath: data?.logo_path || null, posterPath: data?.poster_path || null,
      posterAlt: data?.poster_alt || "", missing: false });
  }
  async function loadProjects(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    // Student/adviser names live in project_private (admin-only RLS, migration 2026-10b).
    // For judges and the public that query returns nothing, so names are simply absent.
    // Before 2026-10b the names were still columns on `projects` — fall back to those.
    const [{ data, error }, { data: priv, error: privErr }] = await Promise.all([
      supabase.from("projects").select("*").eq("school_id", schoolId).order("created_at"),
      supabase.from("project_private").select("project_id, advisor_name, group_members, updated_at").eq("school_id", schoolId),
    ]);
    noteLoadError("projects", error, schoolId);
    noteLoadError("project_private", privErr, schoolId);
    // F4: this device's last good copy of the PUBLIC rows (name columns stripped) stands in when
    // the server cannot be reached, so an offline restart still shows the judge their projects.
    const pub = cachedRead(`${schoolId}_projects`, { data: data ? data.map(publicProjectRow) : null, error });
    const rows = data || pub.data;
    if (rows) {
      const privById = new Map((priv || []).map(x => [x.project_id, x]));
      setProjects(rows.map(r => {
        const pv = privById.get(r.id);
        return {
          id: r.id, num: r.num, title: r.title, cat: r.cat, grade: r.grade,
          locked: r.locked || false, department_id: r.department_id || null,
          advisor_name: pv?.advisor_name ?? r.advisor_name ?? "",
          // Normalised to [{ name, grade }] whichever shape the row was written in.
          group_members: normMembers(pv ? pv.group_members : r.group_members),
          // Present only after migration-2026-10-project-details.sql has been applied.
          room: r.room || "", description: r.description || "", motivation: r.motivation || "",
          // When the names were last saved — how a printed code card notices a student change
          // without the names ever leaving the admin-only table.
          privAt: pv?.updated_at || "",
        };
      }));
    }
  }
  async function loadJudges(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const { data, error } = await supabase.from("judges").select("*").eq("school_id", schoolId).order("joined_at");
    noteLoadError("judges", error, schoolId);
    if (data) { setJudges(data.map(dbToJudge)); judgesLoadedRef.current = true; }
  }
  async function loadScores(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const { data, error } = await supabase.from("scores").select("*").eq("school_id", schoolId);
    noteLoadError("scores", error, schoolId);
    // Never let the server's copy hide a score that is still waiting to sync on this device.
    if (data) setScores({ ...scoresToMap(data), ...queuedScoresFor(schoolId) });
  }
  async function loadLog(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const { data, error } = await supabase.from("activity_log").select("*").eq("school_id", schoolId).order("created_at", { ascending: false });
    noteLoadError("activity_log", error, schoolId);
    if (data) setLog(data.map(dbToLog));
  }
  async function loadItLogs(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const { data, error } = await supabase.from("it_logs").select("*").eq("school_id", schoolId)
      .order("created_at", { ascending: false }).limit(IT_LOG_LOAD_MAX);
    noteLoadError("it_logs", error, schoolId);
    if (data) setItLogs(data.map(dbToItLog));
  }
  // F10 (SF-42): an OPEN public results page re-checks its own link when links change (realtime,
  // or a reconnect) — it used to keep showing results after the link was revoked or expired.
  async function revalidateShareToken(sid) {
    if (!urlShareToken || !sid) return;
    const { data, error } = await supabase.from("share_links").select("*")
      .eq("school_id", sid).eq("token", urlShareToken).is("revoked_at", null);
    if (error) return;   // a failed check is not a revocation
    setShareTokenValid(shareRowLive(data?.[0]));
  }
  async function loadShare(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const { data, error } = await supabase
      .from("share_links").select("*").eq("school_id", schoolId).is("revoked_at", null)
      .order("created_at", { ascending: false }).limit(1);
    noteLoadError("share_links", error, schoolId);
    if (error) return;   // keep what is showing — a failed read is not "no link"
    if (data?.length) {
      const link = data[0];
      setShareToken(link.token); setShareEnabled(true);
      setShareExpiry(link.expiry); setShareCreated(new Date(link.created_at).getTime());
      setShareShowRubric(link.show_rubric); setShareTitle(link.title);
    } else {
      setShareToken(""); setShareEnabled(false); setShareCreated(null);
    }
  }
  async function loadSettings(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const raw = await supabase.from("app_settings").select("*").eq("school_id", schoolId);
    noteLoadError("app_settings", raw.error, schoolId);
    const { data } = cachedRead(`${schoolId}_settings`, raw);   // F4
    if (data) {
      const map = Object.fromEntries(data.map(r => [r.key, r.value]));
      setLocked(map.locked === "true");
      setDeliberationOpen(map.deliberation_open === "true");
      setDeliberationReason(map.deliberation_reason || null);
      setResultsFinalized(map.results_finalized === "true");
      try {
        const raw = map.judge_transfer_allowances || "{}";
        const parsed = JSON.parse(raw);
        setTransferAllowances(parsed && typeof parsed === "object" ? parsed : {});
      } catch {
        setTransferAllowances({});
      }
      setProjListToken(map.project_list_token || "");
      setJudgeNumbering(map.judge_numbering === "department" ? "department" : "school");
      // An invalid stored format (hand-edited row) falls back rather than printing garbage.
      setCodeFormat(map.project_code_format && !validateCodeFormat(map.project_code_format)
        ? map.project_code_format.trim() : DEFAULT_CODE_FORMAT);
      setJudgeMaxSetting(/^\d{1,3}$/.test(map.judge_max || "") ? Math.min(90, Math.max(1, parseInt(map.judge_max, 10))) : null);
      // A hand-edited / invalid value falls back to automatic rather than printing garbage.
      setSchoolYear(validateSchoolYear(map.school_year) ? "" : cleanSchoolYear(map.school_year));
      // Minimum score to place. Absent / invalid / out of range → 0 (off), so a bad row can
      // never silently strip every medal.
      setMinPlacePct(/^\d{1,2}$/.test(map.min_place_pct || "") ? parseInt(map.min_place_pct, 10) : 0);
      // No-show projects (rule 87). A bad value reads as "none" — never hides a project by accident.
      setNoShows(parseNoShows(map.no_show_projects));
      // The schedule's rounds + breaks (2026-10p), written by set_judge_schedule().
      try {
        const sl = JSON.parse(map.judging_schedule || "[]");
        setScheduleSlots(Array.isArray(sl) ? sl.filter(s => s && (s.kind === "round" || s.kind === "break")) : []);
      } catch { setScheduleSlots([]); }
      // Booth code cards printed so far. A hand-edited / broken row reads as "never printed".
      try {
        const cc = JSON.parse(map.code_cards_printed || "{}");
        setCodeCardsPrinted(cc && typeof cc === "object" && cc.cards && typeof cc.cards === "object"
          ? { at: String(cc.at || ""), cards: cc.cards } : { at: "", cards: {} });
      } catch { setCodeCardsPrinted({ at: "", cards: {} }); }
      // Note: judge/admin validations are loaded separately by loadValidations()
      // from the validations table — not from app_settings.
    }
  }

  // Returns the save's error (null on success); the screen changes only once it is saved (rule 55).
  async function saveTransferAllowances(next) {
    const { error } = await supabase.from("app_settings").upsert({ school_id: currentSchool.id, key: "judge_transfer_allowances", value: JSON.stringify(next) });
    if (!error) setTransferAllowances(next);
    return error;
  }

  // Admin-only: read this school's invite code back so it can be shown on the
  // "Get started" card. Anonymous clients never receive it.
  async function loadInviteCode(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const { data, error } = await supabase.rpc("school_invite_code", { p_school_id: schoolId });
    if (!error && data) setInviteCode(data);
  }

  // Admin changes the PIN. The current PIN must be verified first, then
  // set_school_pin() re-hashes the new one server-side.
  async function changeAdminPin() {
    setPinFormMsg(null);
    const { current, next, confirm } = pinForm;
    // Same rule as sign-up / create_school(): 4-8 digits, nothing trivially guessable.
    const problem = pinRuleProblem(next, confirm);
    if (problem) { setPinFormMsg({ ok:false, text: problem }); return; }
    setPinSaving(true);
    const check = await verifyAdminPin(current);
    if (!check.valid) {
      setPinSaving(false);
      setPinFormMsg({ ok:false, text: check.message || "Current PIN is incorrect." });
      return;
    }
    const { error } = await supabase.rpc("set_school_pin", {
      p_school_id: currentSchool.id,
      p_new_pin: next,
    });
    setPinSaving(false);
    if (error) {
      setPinFormMsg({ ok:false, text: error.message || "Could not update PIN." });
      addItLog("ERROR","ADMIN","PIN_CHANGE_FAILED","set_school_pin failed",{ error: error.message });
      return;
    }
    setPinForm({ current:"", next:"", confirm:"" });
    setPinFormMsg({ ok:true, text:"Admin PIN updated." });
    addLog("Admin changed the admin PIN");
    addItLog("WARN","ADMIN","PIN_CHANGED","Admin PIN was changed",{ timestamp: fmtISO(Date.now()) });
  }

  // "Forgot your PIN?" (2026-12-11): the ACCOUNT password stands in for the current PIN, so only
  // someone who could sign in anyway can replace it. checkAccountPassword() asks Supabase without
  // touching this tab's session; set_school_pin() is admin-only on the server, as for Change PIN.
  // 5 wrong passwords pause the box for 30 s (Supabase also rate-limits on its side).
  async function resetPinWithPassword() {
    setPinFormMsg(null);
    const problem = pinRuleProblem(pinForm.next, pinForm.confirm);
    if (problem) { setPinFormMsg({ ok:false, text: problem }); return; }
    const wait = pinPwWait();
    if (wait) { setPinFormMsg({ ok:false, text:`Too many wrong passwords. Try again in ${wait} s.` }); return; }
    const email = session?.user?.email;
    if (!email || !currentSchool?.id) {
      setPinFormMsg({ ok:false, text:"Your sign-in could not be read. Sign out and in again, then try once more." });
      return;
    }
    setPinSaving(true);
    const check = await checkAccountPassword(email, pinPw);
    if (check !== "ok") {
      setPinSaving(false);
      if (check === "wrong") {
        const { attempt, paused } = pinPwWrong();
        addItLog("WARN","ADMIN","PIN_RESET_REFUSED","Forgot your PIN: the account password was wrong",{ attempt });
        setPinFormMsg({ ok:false, text: paused
          ? "That is not this account's password. Too many wrong tries — wait 30 seconds. The PIN was NOT changed."
          : "That is not this account's password. The PIN was NOT changed." });
        return;
      }
      setPinFormMsg({ ok:false, text: check === "limited"
        ? "Too many tries — wait a few minutes, then try again. The PIN was NOT changed."
        : "The password could not be checked (no internet?). The PIN was NOT changed." });
      return;
    }
    pinPwRight();
    const { error } = await supabase.rpc("set_school_pin", {
      p_school_id: currentSchool.id,
      p_new_pin: pinForm.next,
    });
    setPinSaving(false);
    if (error) {
      setPinFormMsg({ ok:false, text:`The PIN was NOT changed: ${error.message || "it could not be saved"}` });
      addItLog("ERROR","ADMIN","PIN_CHANGE_FAILED","set_school_pin failed",{ error: error.message, via: "forgot_pin" });
      return;
    }
    setPinForm({ current:"", next:"", confirm:"" });
    setPinPw("");
    setPinReset(false);
    setPinFormMsg({ ok:true, text:"New Admin PIN saved. Use it from now on." });
    addLog("Admin replaced a forgotten Admin PIN (confirmed with the account password)");
    addItLog("WARN","ADMIN","PIN_RESET","Admin PIN replaced with the account password (Forgot your PIN?)",{ via: "password" });
  }

  // The admin PIN is a bcrypt hash in the database and is never sent to the
  // browser — verification happens in the verify_school_pin() SQL function,
  // which also rate-limits (5 failures → 5 minute lockout for this school).
  async function verifyAdminPin(pin) {
    if (!currentSchool?.id) return { valid: false, message: "School not loaded." };
    const { data, error } = await supabase.rpc("verify_school_pin", {
      p_school_id: currentSchool.id,
      p_pin: pin,
    });
    if (error) {
      // P0001 is our own RAISE — currently only the lockout message.
      addItLog("WARN","AUTH","PIN_VERIFY_ERROR","verify_school_pin returned an error",{ error: error.message });
      return { valid: false, message: error.message || "Could not verify PIN." };
    }
    return { valid: data === true };
  }

  function allowJudgeTransfer(alias) {
    setTransferPinAlias(alias);
    setTransferPin("");
    setTransferPinErr("");
    setShowTransferPinModal(true);
  }

  async function confirmTransfer() {
    const ok = await verifyAdminPin(transferPin);
    if (!ok.valid) {
      setTransferPinErr(ok.message || "Incorrect PIN. Transfer approval denied.");
      addItLog("WARN","AUTH","JUDGE_TRANSFER_PIN_FAILED","Transfer approval denied due to incorrect PIN",{ alias: transferPinAlias, timestamp: fmtISO(Date.now()) });
      setTimeout(() => setTransferPin(""), 600);
      return;
    }
    const expiry = Date.now() + 10 * 60 * 1000;
    const next = { ...transferAllowances, [transferPinAlias]: expiry };
    // Until 2026-10-07 a failed save still showed "Approved (active)" and logged the approval,
    // so the admin sent the judge to the new device and the server refused them.
    const saveErr = await saveTransferAllowances(next);
    if (saveErr) {
      setTransferPinErr("The transfer was NOT approved — it could not be saved. Check your connection and try again.");
      addItLog("ERROR","ADMIN","JUDGE_TRANSFER_SAVE_FAILED","Could not save a judge device-transfer approval",
        { alias: transferPinAlias, error: saveErr.code || saveErr.message || "unknown" });
      return;
    }
    addLog(`Admin approved device transfer for ${transferPinAlias} (expires in 10 minutes)`);
    addItLog("WARN","ADMIN","JUDGE_TRANSFER_APPROVED","Admin approved judge device transfer",{ alias: transferPinAlias, expiresAt: fmtISO(expiry) });
    setShowTransferPinModal(false);
    setTransferPin("");
    setTransferPinErr("");
  }
  async function loadValidations(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const { data, error } = await supabase.from("validations").select("*").eq("school_id", schoolId);
    noteLoadError("validations", error, schoolId);
    if (data) {
      const jv = {};
      let av = null;
      data.forEach(row => {
        const entry = { approved: row.approved, comment: row.comment, validatedAt: new Date(row.validated_at).getTime() };
        if (row.judge_id === "admin") av = entry;
        else jv[row.judge_id] = entry;
      });
      setJudgeValidations(jv);
      if (av) setAdminValidation(av);
    }
  }
  async function loadDelibNotes(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const { data, error } = await supabase.from("deliberation_notes").select("*").eq("school_id", schoolId);
    noteLoadError("deliberation_notes", error, schoolId);
    if (data) setDeliberationNotes(delibNotesToMap(data));
  }
  async function loadFinalDecisions(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const { data, error } = await supabase.from("final_decisions").select("*").eq("school_id", schoolId);
    noteLoadError("final_decisions", error, schoolId);
    if (data) setFinalDecisions(finalDecisionsToMap(data));
  }
  // ── Judge roster + panels (2026-10k) ──
  async function loadRoster(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const { data, error } = await supabase.from("judge_roster").select("judge_number, department_id").eq("school_id", schoolId);
    if (error) { noteLoadError("judge_roster", error, schoolId); setHasRoster(false); return; }   // migration 2026-10k not run: ranges stay in charge
    setHasRoster(true);
    setRoster(data.map(r => ({ number: r.judge_number, department_id: r.department_id })));
  }
  async function loadProjectJudges(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const { data, error } = await supabase.from("project_judges").select("project_id, judge_number").eq("school_id", schoolId);
    noteLoadError("project_judges", error, schoolId);
    if (!error && data) setProjectJudges(data);
  }
  async function loadSchedule(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const raw = await supabase.from("judge_schedule")
      .select("judge_number, round_no, project_id").eq("school_id", schoolId).order("judge_number").order("round_no");
    if (raw.error) noteLoadError("judge_schedule", raw.error, schoolId);
    const { data, error } = cachedRead(`${schoolId}_schedule`, raw);   // F4
    if (error) { if (MISSING_TABLE(error)) setHasSchedule(false); return; }
    setHasSchedule(true);
    setSchedule(data || []);
  }
  // Admin-only names behind judge numbers (RLS: nobody else can read them).
  async function loadJudgeLabels(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const { data, error } = await supabase.from("judge_labels").select("judge_number, label").eq("school_id", schoolId);
    noteLoadError("judge_labels", error, schoolId);
    if (!error && data) setJudgeLabels(Object.fromEntries(data.map(r => [r.judge_number, r.label])));
  }

  // Loads EVERY rubric of the school (the library). A malformed one falls back to the
  // built-in criteria so a judge never gets an empty or crashing scoring form.
  async function loadRubrics(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const raw = await supabase.from("rubrics")
      .select("id, name, criteria, is_active, created_at").eq("school_id", schoolId).order("created_at");
    noteLoadError("rubrics", raw.error, schoolId);
    const { data, error } = cachedRead(`${schoolId}_rubrics`, raw);   // F4
    // Not loaded AND no copy on this device: rubricsReady stays false, and judges see "the scoring
    // form could not be loaded — Try again" instead of the built-in 42-point form (F4 / SF-09).
    // (An EMPTY rubrics table is a successful read — the DEFAULT_RUBRIC fallback still applies.)
    if (error || !data) return;
    setRubrics(data.map(r => ({ id: r.id, name: r.name || "Rubric", is_active: !!r.is_active,
      criteria: validCriteria(r.criteria) ? r.criteria : DEFAULT_RUBRIC })));
    setRubricsReady(true);
  }
  // ── Which rubric judges what (2026-10j) ──
  function defaultRubricRow() { return rubrics.find(r => r.is_active) || rubrics[0] || null; }
  function rubricRowFor(deptId) {
    const d = departments.find(x => x.id === deptId);
    return (d?.rubric_id && rubrics.find(r => r.id === d.rubric_id)) || defaultRubricRow();
  }
  function rubricFor(deptId) { return rubricRowFor(deptId)?.criteria || DEFAULT_RUBRIC; }
  // THE rubric for scoring/maths on one project: its department's rubric.
  function projRubric(proj) { return rubricFor(proj?.department_id); }
  function deptsUsingRubric(rubId) {
    return departments.filter(d => d.id && d.scoring_mode !== "feedback" && rubricRowFor(d.id)?.id === rubId);
  }

  // The school-registration flow fires its seed inserts immediately after signUp(),
  // but when email confirmation is enabled Supabase returns a user with NO session —
  // so the RLS-protected departments/rubrics inserts are rejected and silently lost,
  // leaving a school with no departments (which blocks judge sign-in entirely).
  // Re-seed here once a genuine admin session exists so such a school self-repairs.
  async function ensureSeedData(schoolId) {
    const sid = schoolId || currentSchool?.id;
    if (!sid) return;

    const { data: depts } = await supabase.from("departments")
      .select("id").eq("school_id", sid).limit(1);
    if (!depts || depts.length === 0) {
      const { data: seeded, error } = await supabase.from("departments")
        .insert(DEPT_PRESETS[0].depts.map((d, i) =>
          ({ school_id: sid, name: d.name, code: d.code, max_judges: 5, ord: i })))
        .select();
      if (!error && seeded) {
        setDepartments(seeded.map(dbToDept));
        addItLog("WARN","SYSTEM","DEPARTMENTS_RESEEDED",
          "Departments were missing for this school and have been re-seeded", { schoolId: sid });
      }
    }

    // Categories (migration 2026-10e). A school created by create_school() has
    // none — the RPC predates the table — so this is the normal seeding path for
    // every new school, not just a repair.
    const { data: cats, error: catErr } = await supabase.from("categories")
      .select("id").eq("school_id", sid).limit(1);
    if (!catErr && (!cats || cats.length === 0)) {
      const { data: seeded, error } = await supabase.from("categories")
        .insert(DEFAULT_CATEGORIES.map((c, i) =>
          ({ school_id: sid, name: c.name, code: c.code, ord: i })))
        .select();
      if (!error && seeded) {
        setCategories(seeded.map(r => ({ id: r.id, name: r.name, code: r.code || "", ord: r.ord })));
        addItLog("INFO","SYSTEM","CATEGORIES_SEEDED",
          "Project categories were missing for this school and have been seeded", { schoolId: sid });
      }
    }

    // app_settings became admin-write in the security migration, so a school
    // created without a session has none. Seed the baseline keys if missing.
    const { data: settings } = await supabase.from("app_settings")
      .select("key").eq("school_id", sid);
    const haveKeys = new Set((settings || []).map(r => r.key));
    const baseline = [
      { key: "locked",            value: "false" },
      { key: "deliberation_open", value: "false" },
      { key: "results_finalized", value: "false" },
    ].filter(r => !haveKeys.has(r.key)).map(r => ({ school_id: sid, ...r }));
    if (baseline.length) {
      const { error } = await supabase.from("app_settings").insert(baseline);
      if (!error) {
        addItLog("WARN","SYSTEM","APP_SETTINGS_RESEEDED",
          "Baseline app_settings were missing for this school and have been re-seeded",
          { schoolId: sid, keys: baseline.map(r => r.key) });
      }
    }

    // Any rubric at all — a school with rubrics but no default is repaired by 2026-10j.
    const { data: rubs } = await supabase.from("rubrics")
      .select("id").eq("school_id", sid).limit(1);
    if (!rubs || rubs.length === 0) {
      const { data: r, error } = await supabase.from("rubrics").insert({
        school_id: sid, name: "Default (Northeast AZ Regional)",
        criteria: DEFAULT_RUBRIC, is_active: true,
      }).select("id").single();
      if (!error && r) {
        await loadRubrics(sid);
        addItLog("WARN","SYSTEM","RUBRIC_RESEEDED",
          "Active rubric was missing for this school and has been re-seeded", { schoolId: sid });
      }
    }
  }

  // What a rubric change does to scores already entered. Totals are ALWAYS computed with the
  // current rubric (getTotal), so removing/adding criteria or changing a max changes them.
  function viewRubricRow() { return rubrics.find(r => r.id === rubricId) || defaultRubricRow(); }
  // Scores given under one rubric: every score on a project whose department uses it.
  function scoresUnderRubric(rubId) {
    const deptIds = new Set(deptsUsingRubric(rubId).map(d => d.id));
    return Object.keys(scores).filter(k =>
      projects.some(p => deptIds.has(p.department_id) && k.endsWith(`_${p.id}`))).length;
  }
  // Score keys are `${judgeId}_${projectId}` and BOTH ids contain underscores ("j_ab12",
  // "p_cd34"), so never cut a key at an underscore — match the project id at the end.
  // (Until 2026-10-06 two checks did k.slice(lastIndexOf("_")+1) → "cd34", which matched
  // no project, so "this department already has scores" never fired on screen.)
  function deptHasScores(deptId) {
    return Object.keys(scores).some(k =>
      projects.some(p => p.department_id === deptId && k.endsWith(`_${p.id}`)));
  }
  function rubricImpact(next) {
    const row = viewRubricRow();
    const curList = row?.criteria || DEFAULT_RUBRIC;
    const cur = new Map(curList.map(c => [c.id, c]));
    const nxt = new Map(next.map(c => [c.id, c]));
    return {
      scoreCount: row ? scoresUnderRubric(row.id) : Object.keys(scores).length,
      removed: curList.filter(c => !nxt.has(c.id)).map(c => c.label),
      added:   next.filter(c => !cur.has(c.id)).map(c => c.label),
      changed: next.filter(c => cur.has(c.id) && (Number(cur.get(c.id).max) !== Number(c.max)
                 || JSON.stringify(cur.get(c.id).steps) !== JSON.stringify(c.steps))).map(c => c.label),
    };
  }
  // Validate → if scores exist and scoring changes, ask first (inline, no window.confirm —
  // it is blocked in installed/standalone mode) → save.
  function requestSaveRubric(criteria) {
    setRubricErr("");
    for (const c of criteria) {
      if (!String(c.label || "").trim()) { setRubricErr("Every criterion needs a label."); return; }
      if (!Array.isArray(c.steps) || c.steps.length < 2) { setRubricErr(`"${c.label}" needs at least 2 score steps.`); return; }
    }
    const impact = rubricImpact(criteria);
    if (impact.scoreCount > 0 && (impact.removed.length || impact.added.length || impact.changed.length)) {
      setRubricConfirm({ criteria, impact });
      return;
    }
    saveRubric(criteria);
  }

  async function saveRubric(criteria) {
    if (!currentSchool?.id) return false;
    setRubricSaving(true);
    setRubricErr("");
    let error = null;
    const row = viewRubricRow();
    if (row) {
      // .select() so an RLS-filtered update (0 rows, no error) is caught as a failure.
      const res = await supabase.from("rubrics").update({ criteria })
        .eq("school_id", currentSchool.id).eq("id", row.id).select("id");
      error = res.error || (!res.data?.length ? { message: "nothing was saved (are you still signed in?)" } : null);
    } else {
      const res = await supabase.from("rubrics")
        .insert({ school_id: currentSchool.id, name: "Custom Rubric", criteria, is_active: true })
        .select("id").single();
      error = res.error;
      if (res.data) setRubricId(res.data.id);
    }
    setRubricSaving(false);
    if (error) {
      // Keep the editor open with the draft so nothing typed is lost.
      setRubricErr(`Rubric NOT saved: ${error.message}. Your changes are still here — try again.`);
      addItLog("ERROR","ADMIN","RUBRIC_SAVE_FAILED","Rubric could not be saved",{ error: error.message });
      return false;
    }
    setRubrics(prev => prev.map(r => r.id === row?.id ? { ...r, criteria } : r));
    await loadRubrics(currentSchool.id);
    setRubricConfirm(null);
    setEditingRubric(false);
    addLog(`Admin updated the rubric "${row?.name || "Custom Rubric"}"`);
    addItLog("INFO","ADMIN","RUBRIC_UPDATED","Admin saved updated scoring rubric",
      { rubric: row?.name || null, criteriaCount: criteria.length, totalMax: criteria.reduce((s,c) => s + c.max, 0) });
    return true;
  }

  // ── Rubric library (2026-10j) ──
  async function createRubric() {
    const name = String(rubricNew?.name || "").trim();
    if (!name) { setRubricErr("Give the new rubric a name."); return; }
    if (rubrics.some(r => r.name.toLowerCase() === name.toLowerCase())) { setRubricErr(`"${name}" already exists.`); return; }
    const from = rubricNew?.from || "blank";
    const preset = RUBRIC_PRESETS.find(p => p.id === from);
    const criteria = preset ? preset.criteria()
      : from === "copy" ? (viewRubricRow()?.criteria || DEFAULT_RUBRIC).map(c => ({ ...c }))
      : [{ id: "c_" + uid(), label: "Criterion 1", desc: "", max: 5, steps: [1, 2, 3, 4, 5] }];
    setRubricErr("");
    const { data, error } = await supabase.from("rubrics")
      .insert({ school_id: currentSchool.id, name, criteria, is_active: rubrics.length === 0 })
      .select("id").single();
    if (error) {
      setRubricErr(`Rubric NOT created: ${error.message}`);
      addItLog("ERROR","ADMIN","RUBRIC_CREATE_FAILED","A rubric could not be created",{ error: error.code || error.message });
      return;
    }
    await loadRubrics(currentSchool.id);
    setRubricId(data.id); setRubricNew(null);
    addLog(`Admin created the rubric "${name}"`);
    addItLog("INFO","ADMIN","RUBRIC_CREATED","Admin created a rubric",{ name, from });
    // A blank rubric is useless until it has criteria — open the editor straight away.
    if (from === "blank") { setRubricDraft(criteria.map(c => ({ ...c }))); setEditingRubric(true); }
  }
  async function renameRubric() {
    const row = viewRubricRow();
    const name = String(rubricRename || "").trim();
    if (!row || !name) return;
    if (rubrics.some(r => r.id !== row.id && r.name.toLowerCase() === name.toLowerCase())) { setRubricErr(`"${name}" already exists.`); return; }
    const { error } = await supabase.from("rubrics").update({ name }).eq("school_id", currentSchool.id).eq("id", row.id).select("id");
    if (error) { setRubricErr(`Rubric NOT renamed: ${error.message}`); return; }
    await loadRubrics(currentSchool.id); setRubricRename(null); setRubricErr("");
    addLog(`Admin renamed the rubric "${row.name}" to "${name}"`);
  }
  async function deleteRubric() {
    const row = viewRubricRow();
    setRubricDelAsk(false);
    if (!row) return;
    // The server refuses the default and any rubric a department uses (2026-10j);
    // its message names the department.
    const { data, error } = await supabase.from("rubrics").delete()
      .eq("school_id", currentSchool.id).eq("id", row.id).select("id");
    if (error || !data?.length) {
      setRubricErr(`Rubric NOT deleted: ${error?.message || "nothing was deleted (are you still signed in?)"}`);
      addItLog("WARN","ADMIN","RUBRIC_DELETE_FAILED","A rubric could not be deleted",{ rubric: row.name, error: error?.message || "0 rows" });
      return;
    }
    setRubricId(null); setRubricErr("");
    await loadRubrics(currentSchool.id);
    addLog(`Admin deleted the rubric "${row.name}"`);
    addItLog("WARN","ADMIN","RUBRIC_DELETED","Admin deleted a rubric",{ rubric: row.name });
  }
  async function makeDefaultRubric() {
    const row = viewRubricRow();
    if (!row || row.is_active) return;
    const { error } = await supabase.rpc("set_default_rubric", { p_school_id: currentSchool.id, p_rubric_id: row.id });
    if (error) {
      const missing = /set_default_rubric/.test(error.message || "") && /function|not find/i.test(error.message || "");
      setRubricErr(missing ? "This needs a database update that has not been run yet (migration 2026-10j)." : `Default NOT changed: ${error.message}`);
      addItLog("ERROR","ADMIN","RUBRIC_DEFAULT_FAILED","Could not change the default rubric",{ rubric: row.name, error: error.code || error.message });
      return;
    }
    await loadRubrics(currentSchool.id); setRubricErr("");
    addLog(`Admin made "${row.name}" the default rubric`);
    addItLog("INFO","ADMIN","RUBRIC_DEFAULT_CHANGED","Admin changed the default rubric",{ rubric: row.name });
  }

  function rubricDraftMove(idx, dir) {
    setRubricDraft(prev => {
      const next = [...prev];
      const swap = idx + dir;
      if (swap < 0 || swap >= next.length) return prev;
      [next[idx], next[swap]] = [next[swap], next[idx]];
      return next;
    });
  }

  function rubricDraftUpdate(idx, field, value) {
    setRubricDraft(prev => prev.map((c, i) => i === idx ? { ...c, [field]: value } : c));
  }

  function rubricDraftDelete(idx) {
    setRubricDraft(prev => prev.filter((_, i) => i !== idx));
  }

  function rubricDraftAdd() {
    setRubricDraft(prev => [...prev, { id: "c_" + uid(), label: "", desc: "", max: 3, steps: [0,1,2,3] }]);
  }

  function parseSteps(raw, max) {
    // parseFloat, not parseInt: the elementary form counts × 2.5 (steps 2.5 … 12.5) and
    // parseInt silently turned 7.5 into 7 the moment an admin touched the field (2026-10-21).
    const nums = raw.split(",").map(s => Math.round(parseFloat(s.trim()) * 100) / 100).filter(n => !isNaN(n) && n >= 0 && n <= max);
    const sorted = [...new Set(nums)].sort((a,b) => a-b);
    return sorted.length >= 2 ? sorted : null;
  }

  // ── INITIAL LOAD + REALTIME SUBSCRIPTIONS ─────────────────
  useEffect(() => {
    // ── Step 1: Resolve school from URL slug ─────────────────
    async function resolveSchool() {
      if (!urlSchoolSlug) { setSchoolLoading(false); return; }
      const { data, error } = await supabase.from("schools")
        .select("id, name, slug")
        .eq("slug", urlSchoolSlug).single();
      // F4: "no such school" (PGRST116 = zero rows) is different from "the server could not be
      // reached". The latter used the same screen, so a judge whose tablet restarted offline saw
      // "School Not Found" — now the device's last good copy of the school is used, and with no
      // copy the page says it cannot reach the server and keeps retrying.
      let school = data || null;
      if (school) { cacheSet(`school_${urlSchoolSlug}`, school); rememberSchool(school.slug); }
      else if (error && error.code !== "PGRST116") {
        school = cacheGet(`school_${urlSchoolSlug}`);
        if (!school) setSchoolUnreachable(true);
      }
      else forgetSchool(urlSchoolSlug);   // no such school: an installed app must not keep opening it
      if (school) setCurrentSchool(school);
      setSchoolLoading(false);
      return school;
    }

    // ── Step 2: Auth state listener ──────────────────────────
    // ⚠️ NEVER await a Supabase call inside this callback. supabase-js notifies listeners
    // while holding its auth lock, and every query needs that lock to read the token —
    // so an awaited query here deadlocks. Until 2026-10-05 that made Sign Out hang forever
    // (signOut() never resolved, the admin stayed on the dashboard and every later query in
    // the tab stalled). The work is deferred with setTimeout, as Supabase recommends.
    const { data: { subscription: authSub } } = supabase.auth.onAuthStateChange((event, sess) => {
      setSession(sess);
      setAuthReady(true);
      // Backs up URL_AUTH.recovery (read at module load): the reset link opened this tab.
      if (event === "PASSWORD_RECOVERY") { setPwRecovery(true); setView("admin-login"); }
      setTimeout(() => { onAuthChanged(sess); }, 0);
    });
    async function onAuthChanged(sess) {
      if (sess) {
        // Resolve the admin's school (public columns only — the PIN is never readable)
        const { data: sa } = await supabase.from("school_admins")
          .select("school_id").eq("user_id", sess.user.id).single();
        if (sa) {
          const { data: school } = await supabase.from("schools")
            .select("id, name, slug").eq("id", sa.school_id).single();
          // Only adopt the admin's school when it IS the school in the URL.
          // Otherwise the page would read school B's data while writing to school A.
          if (school && (!urlSchoolSlug || school.slug === urlSchoolSlug)) {
            setCurrentSchool(school);
            setAdminHere(true);
            // Seed anything the signup flow could not create without a session.
            ensureSeedData(school.id);
            // These tables are admin-read only, so the anonymous load during init()
            // returned nothing. Refetch now that we have a session — otherwise the
            // Activity, IT Logs and Score Export tabs stay empty for the admin.
            loadLog(school.id);
            loadItLogs(school.id);
            loadScoreBackups(school.id);
            loadInviteCode(school.id);
            loadJudgeLabels(school.id);
            // Student names (project_private) are admin-only — refetch now we can read them.
            loadProjects(school.id);
          }
        }
      } else {
        // Signed out: drop admin-only data from memory so the next person on this
        // device cannot see it, then reload the public view of the school.
        setInviteCode("");
        setJudgeLabels({}); setLabelDrafts({});
        setAdminHere(false);
        setRegSubmissions([]);
        setScoreBackups([]);
        setItUnlocked(false);
        if (urlSchoolSlug) {
          const { data } = await supabase.from("schools")
            .select("id, name, slug").eq("slug", urlSchoolSlug).single();
          if (data) {
            setCurrentSchool(data);
            loadProjects(data.id);   // without a session project_private returns nothing → no names
          }
        }
      }
    }

    // ── Step 3: Load all school data ─────────────────────────
    async function init(school) {
      const sid = school?.id;
      if (!sid) {
        // No school resolved (e.g. a legacy bare-origin ?token=… link with no /s/ slug).
        // Mark the token checks done so the UI shows "Link Unavailable" instead of
        // spinning on a loading screen forever.
        if (urlShareToken)    setShareTokenChecked(true);
        if (urlProjListToken) setProjListChecked(true);
        if (urlRegToken)      setRegTokenChecked(true);
        setLoading(false);
        return;
      }
      const timeout = setTimeout(() => {
        setLoading(false);
        addItLog("WARN","SYSTEM","INIT_TIMEOUT","School data did not finish loading within 8 s — showing what is available",
          { online: navigator.onLine, page: urlRegToken ? "register" : urlShareToken ? "results" : urlProjListToken ? "projects" : "school" }, sid);
      }, 8000);
      // Validate registration link token if present in URL
      if (urlRegToken) {
        try {
          const { data } = await supabase.from("registration_links")
            .select("*").eq("token", urlRegToken).eq("school_id", sid).single();
          const isValid = data?.active && (!data.expires_at || new Date(data.expires_at) > new Date());
          setRegTokenData(isValid ? data : null);
        } catch {
          setRegTokenData(null);
        }
        setRegTokenChecked(true);
      }
      // Validate project list token if present in URL.
      // The stored token must MATCH the one in the URL — previously any non-empty
      // value granted access, so ?projects=anything opened the list.
      if (urlProjListToken) {
        try {
          const { data } = await supabase.from("app_settings")
            .select("value").eq("school_id", sid).eq("key", "project_list_token").single();
          setProjListValid(!!data?.value && data.value === urlProjListToken);
        } catch {
          setProjListValid(false);
        }
        setProjListChecked(true);
      }
      // Validate the public results token if present in URL. Must match a
      // share_links row for this school that is neither revoked nor expired.
      if (urlShareToken) {
        try {
          const { data } = await supabase.from("share_links")
            .select("*").eq("school_id", sid).eq("token", urlShareToken)
            .is("revoked_at", null).single();
          const expiryMs = { "1h":3600000, "24h":86400000, "7d":604800000, "never":Infinity }[data?.expiry] ?? 0;
          const createdMs = data?.created_at ? new Date(data.created_at).getTime() : 0;
          const live = !!data && (data.expiry === "never" || (Date.now() - createdMs) < expiryMs);
          setShareTokenValid(live);
          // The view is already "public-results" from the initial state; the render
          // gate below decides between the results page and "Link Unavailable".
        } catch {
          setShareTokenValid(false);
        }
        setShareTokenChecked(true);
      }
      await Promise.all([
        loadDepartments(sid), loadCategories(sid), loadProjects(sid), loadJudges(sid), loadScores(sid),
        loadLog(sid), loadItLogs(sid), loadShare(sid), loadSettings(sid),
        loadDelibNotes(sid), loadFinalDecisions(sid), loadValidations(sid),
        loadScoreBackups(sid), loadRubrics(sid), loadRoster(sid), loadProjectJudges(sid), loadBranding(sid),
        loadSchedule(sid),
      ]).catch(err => {
        // A loader threw (network drop mid-load, unexpected response). Previously an
        // unhandled rejection: the screen waited for the 8 s timeout and nothing was logged.
        addItLog("ERROR","DB","LOAD_FAILED","Loading school data failed",
          { error: String(err?.message || err).slice(0, 300), online: navigator.onLine }, sid);
      });
      clearTimeout(timeout);
      setLoading(false);
    }

    // ── Step 4: School-scoped realtime ───────────────────────
    let channel;
    let unmounting = false;
    // A drop is logged only once the connection has been down for RT_GRACE_MS while the page
    // was VISIBLE. Every phone and tablet drops its connection when the screen locks; logging
    // each of those (as until 2026-10-07) put dozens of REALTIME_DOWN warnings a day in the log
    // and would have buried real problems on event day.
    const RT_GRACE_MS = 30000;
    let rtDownAt = 0, rtDownStatus = "", rtDownErr = null, rtLogged = false, rtTimer = null;
    let visibleSince = 0;   // set in setupChannel (a Date.now() here reads as render-time impurity)
    const rtCheck = (sid) => {
      rtTimer = null;
      if (!rtDownAt || rtLogged || document.visibilityState !== "visible") return;
      const waitDown = rtDownAt + RT_GRACE_MS - Date.now();
      const waitVisible = visibleSince + RT_GRACE_MS - Date.now();
      const wait = Math.max(waitDown, waitVisible);
      if (wait > 0) { rtTimer = setTimeout(() => rtCheck(sid), wait); return; }
      rtLogged = true;
      setRealtime({ status: "down", since: rtDownAt });   // "Connecting…" that never connected is down too
      addItLog("WARN","SYSTEM","REALTIME_DOWN","Live updates disconnected for over 30 seconds — screens may be stale until it reconnects",
        { status: rtDownStatus, error: rtDownErr, downForSec: Math.round((Date.now() - rtDownAt) / 1000) }, sid);
    };
    let rtSid = null;
    // F5 (2026-11): Postgres Changes are NOT replayed. Anything that changed while this screen's
    // live connection was down — a sleeping tablet, a Wi-Fi drop — never arrives, so the screen
    // said "live" again while showing stale scores, locks and assignments until a manual refresh.
    // Reload what those events would have changed when the channel comes back after a drop, and
    // when the screen returns after a minute or more hidden. At most once every 10 s.
    let lastRefresh = 0, hiddenAt = 0, curSid = null, everLive = false, refreshTimer = null;
    const refreshAfterGap = (sid) => {
      if (!sid || unmounting) return;
      // Inside the 10 s window the refresh is DELAYED to the end of it, never dropped — a drop
      // right after the previous refresh would otherwise leave the screen stale.
      const wait = lastRefresh + 10000 - Date.now();
      if (wait > 0) {
        if (!refreshTimer) refreshTimer = setTimeout(() => { refreshTimer = null; refreshAfterGap(sid); }, wait);
        return;
      }
      lastRefresh = Date.now();
      Promise.all([
        loadSettings(sid), loadProjects(sid), loadJudges(sid), loadScores(sid), loadValidations(sid),
        loadDelibNotes(sid), loadFinalDecisions(sid), loadDepartments(sid), loadCategories(sid),
        loadRubrics(sid), loadRoster(sid), loadProjectJudges(sid), loadSchedule(sid), loadShare(sid),
        revalidateShareToken(sid), loadLog(sid), loadItLogs(sid),
      ]).catch(() => { /* each loader reports its own failure (noteLoadError) */ });
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        visibleSince = Date.now();
        if (hiddenAt && visibleSince - hiddenAt > 60000) refreshAfterGap(curSid);
        hiddenAt = 0;
        if (rtDownAt && !rtLogged && !rtTimer && rtSid) rtTimer = setTimeout(() => rtCheck(rtSid), RT_GRACE_MS);
      } else {
        hiddenAt = Date.now();
        if (rtTimer) { clearTimeout(rtTimer); rtTimer = null; }
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    const setupChannel = (sid) => {
      if (!sid) return;
      // resolveSchool() can resolve AFTER this effect was cleaned up (React Strict Mode mounts twice
      // in development; a fast navigation can too) — a channel opened then would never be closed.
      if (unmounting) return;
      curSid = sid;   // for refreshAfterGap() on a long-hidden screen (F5)
      visibleSince = document.visibilityState === "visible" ? Date.now() : 0;
      // The grace starts NOW, not at the first error: when the socket can never connect at all
      // (blocked Wi-Fi, a firewall) supabase-js just keeps retrying and the subscribe callback
      // never reports anything — such a device used to sit on "connecting" forever, unlogged.
      rtDownAt = Date.now(); rtDownStatus = "NEVER_CONNECTED"; rtSid = sid;
      if (document.visibilityState === "visible") rtTimer = setTimeout(() => rtCheck(sid), RT_GRACE_MS);
      const f = (table) => `school_id=eq.${sid}`;
      channel = supabase.channel(`school-${sid}`)
        // Wrap the loaders: passing them directly hands the realtime payload in as `sid`,
        // so they queried school_id = "[object Object]" and never refreshed (bug until 2026-10-05).
        .on("postgres_changes", { event: "*", schema: "public", table: "departments", filter: f("departments") }, () => loadDepartments(sid))
        // Judges' screens follow rubric edits live (before 2026-10j nothing listened, so an
        // open scoring form kept the old rubric until the page was reloaded).
        .on("postgres_changes", { event: "*", schema: "public", table: "rubrics",     filter: f("rubrics")     }, () => loadRubrics(sid))
        .on("postgres_changes", { event: "*", schema: "public", table: "judge_roster", filter: f("judge_roster") }, () => loadRoster(sid))
        .on("postgres_changes", { event: "*", schema: "public", table: "project_judges", filter: f("project_judges") }, () => loadProjectJudges(sid))
        .on("postgres_changes", { event: "*", schema: "public", table: "judge_schedule", filter: f("judge_schedule") }, () => loadSchedule(sid))
        // Admin-only by RLS (realtime enforces it): nobody else ever receives a judge's name.
        .on("postgres_changes", { event: "*", schema: "public", table: "judge_labels", filter: f("judge_labels") }, () => loadJudgeLabels(sid))
        .on("postgres_changes", { event: "*", schema: "public", table: "categories",  filter: f("categories")  }, () => loadCategories(sid))
        // A new logo / poster appears on open landing and results pages without a reload.
        .on("postgres_changes", { event: "*", schema: "public", table: "school_branding", filter: f("school_branding") }, () => loadBranding(sid))
        .on("postgres_changes", { event: "*", schema: "public", table: "projects",    filter: f("projects")    }, () => loadProjects(sid))
        // Admin-only by RLS (realtime enforces it): judges/public never receive these events.
        .on("postgres_changes", { event: "*", schema: "public", table: "project_private", filter: f("project_private") }, () => loadProjects(sid))
        .on("postgres_changes", { event: "*", schema: "public", table: "judges",      filter: f("judges") }, ({ eventType, new: row }) => {
          if (eventType === "INSERT") setJudges(prev => [...prev, dbToJudge(row)].sort((a,b) => a.joinedAt - b.joinedAt));
          else if (eventType === "UPDATE") setJudges(prev => prev.map(j => j.id === row.id ? dbToJudge(row) : j));
          else loadJudges(sid);
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "scores", filter: f("scores") }, ({ eventType, new: row }) => {
          if (eventType === "INSERT" || eventType === "UPDATE") {
            // ONE mapper shared with the initial load (scoresToMap). Spelling the object out
            // here a second time is how `commendation` went missing: a realtime echo replaced
            // the whole entry and comment-only reviews vanished until a reload.
            setScores(prev => ({ ...prev, ...scoresToMap([row]) }));
          } else {
            loadScores(sid);
          }
        })
        // The writer already added its own entry locally — skip the echo of it.
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "activity_log",  filter: f("activity_log") }, ({ new: row }) => {
          setLog(prev => prev.some(x => x.id === row.id) ? prev : [dbToLog(row), ...prev]);
        })
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "it_logs", filter: f("it_logs") }, ({ new: row }) => {
          setItLogs(prev => prev.some(x => x.id === row.id) ? prev : [dbToItLog(row), ...prev]);
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "share_links",   filter: f("share_links")   }, () => { loadShare(sid); revalidateShareToken(sid); })
        .on("postgres_changes", { event: "*", schema: "public", table: "app_settings",  filter: f("app_settings")  }, () => loadSettings(sid))
        .on("postgres_changes", { event: "*", schema: "public", table: "deliberation_notes", filter: f("deliberation_notes") }, ({ eventType, new: row }) => {
          if (eventType === "INSERT" || eventType === "UPDATE") {
            const key = `${row.judge_id}_${row.project_id}`;
            setDeliberationNotes(prev => ({ ...prev, [key]: { comment:row.comment, recommendation:row.recommendation, flagged:row.flagged, submittedAt:new Date(row.submitted_at).getTime() } }));
          } else {
            loadDelibNotes(sid);
          }
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "final_decisions", filter: f("final_decisions") }, ({ eventType, new: row }) => {
          if (eventType === "INSERT" || eventType === "UPDATE") {
            setFinalDecisions(prev => ({ ...prev, [row.project_id]: { award:row.award, adminNotes:row.admin_notes||"", finalized:row.finalized, finalizedAt:row.finalized_at ? new Date(row.finalized_at).getTime() : null } }));
          } else {
            loadFinalDecisions(sid);
          }
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "validations", filter: f("validations") }, ({ eventType, new: row }) => {
          if (eventType === "INSERT" || eventType === "UPDATE") {
            const entry = { approved:row.approved, comment:row.comment, validatedAt:new Date(row.validated_at).getTime() };
            if (row.judge_id === "admin") setAdminValidation(entry);
            else setJudgeValidations(prev => ({ ...prev, [row.judge_id]: entry }));
          } else {
            loadValidations(sid);
          }
        })
        .subscribe((status, err) => {
          // Without this a dropped channel was invisible: the admin dashboard simply stopped
          // updating. CLOSED during unmount is expected. The Alerts tab shows the live state;
          // the IT log gets a drop only after RT_GRACE_MS of visible downtime (see rtCheck).
          if (unmounting) return;
          if (status === "SUBSCRIBED") {
            if (rtTimer) { clearTimeout(rtTimer); rtTimer = null; }
            if (rtLogged) {
              addItLog("INFO","SYSTEM","REALTIME_RECONNECTED","Live updates reconnected",
                { downForSec: Math.round((Date.now() - rtDownAt) / 1000) }, sid);
            }
            // A RE-connect after having been live: changes may have been missed (F5). The first
            // join is not one — init() has just loaded everything (rtDownAt starts at setup).
            const wasDown = everLive && rtDownAt > 0;
            everLive = true;
            rtDownAt = 0; rtLogged = false;
            setRealtime({ status: "live", since: Date.now() });
            if (wasDown) refreshAfterGap(sid);
          } else {
            if (!rtDownAt) rtDownAt = Date.now();
            rtDownStatus = status; rtDownErr = err?.message || null; rtSid = sid;
            setRealtime({ status: "down", since: rtDownAt });
            if (!rtLogged && !rtTimer && document.visibilityState === "visible") rtTimer = setTimeout(() => rtCheck(sid), RT_GRACE_MS);
          }
        });
    };

    // Resolve school once, then init data + realtime together
    resolveSchool().then(school => {
      init(school);
      if (school?.id) setupChannel(school.id);
    });

    return () => {
      unmounting = true;
      authSub.unsubscribe();
      document.removeEventListener("visibilitychange", onVisibility);
      if (rtTimer) clearTimeout(rtTimer);
      if (refreshTimer) clearTimeout(refreshTimer);
      if (channel) supabase.removeChannel(channel);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── CLIENT ERRORS → IT log ────────────────────────────────
  // A crash on a judge's tablet used to leave no trace. Same message logged once per
  // session, at most 20 per session, so a render loop cannot flood it_logs.
  const errSchoolId = currentSchool?.id;
  useEffect(() => {
    if (!errSchoolId) return;
    const report = (kind, message, extra) => {
      const msg = String(message || "Unknown error").slice(0, 300);
      const st = clientErrRef.current;
      if (st.count >= 20 || st.seen.has(msg)) return;
      st.seen.add(msg); st.count += 1;
      addItLog("ERROR","SYSTEM","CLIENT_ERROR", `${kind}: ${msg}`,
        { kind, ...extra, online: navigator.onLine, standalone: window.matchMedia?.("(display-mode: standalone)").matches || false,
          width: window.innerWidth, ua: navigator.userAgent.slice(0, 160) }, errSchoolId);
    };
    const onError = e => report("error", e.message,
      { source: (e.filename || "").split("/").pop(), line: e.lineno, col: e.colno, stack: String(e.error?.stack || "").slice(0, 600) });
    const onRejection = e => report("unhandledrejection", e.reason?.message || e.reason,
      { stack: String(e.reason?.stack || "").slice(0, 600) });
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, [errSchoolId]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── INSTANT CACHE RESTORE (runs before Supabase loads) ────
  useEffect(() => {
    if (urlRegToken) return; // Don't restore judge session when visiting a registration link
    if (urlProjListToken) return; // Don't restore judge session when visiting a project list link
    if (urlShareToken) return; // Don't restore judge session when visiting a results link
    const savedId   = localStorage.getItem("sf_judge_id");
    const savedData = localStorage.getItem("sf_judge_data");
    // localStorage is per-origin and every school shares one origin, so a session
    // saved at school A must not be restored while visiting school B.
    const savedSlug = localStorage.getItem("sf_judge_slug");
    if (savedSlug && savedSlug !== urlSchoolSlug) return;
    if (savedId && savedData) {
      try {
        const cachedJudge  = JSON.parse(savedData);
        const cachedScores = localStorage.getItem("sf_scores_cache");
        setJudge(cachedJudge);
        if (cachedScores) setScores(JSON.parse(cachedScores));
        setView("judge-home");
      } catch {
        localStorage.removeItem("sf_judge_id");
        localStorage.removeItem("sf_judge_data");
        localStorage.removeItem("sf_scores_cache");
        localStorage.removeItem("sf_judge_slug");
      }
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── DIAGNOSTIC CONTEXT ────────────────────────────────────
  useEffect(() => {
    logCtxRef.current = adminHere ? { role: "admin", judgeId: null, alias: null }
      : judge ? { role: "judge", judgeId: judge.id, alias: judge.alias }
      : { role: "visitor", judgeId: null, alias: null };
  }, [adminHere, judge]);

  useEffect(() => {
    if (!adminHere) return;
    const first = setTimeout(() => setNowTick(Date.now()), 0);   // the page may have been open for hours
    const t = setInterval(() => setNowTick(Date.now()), 30000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [adminHere]);

  // Opening Add/Edit Project scrolls the form on screen. Without this, an admin scrolled down to
  // project #46 pressed Edit and nothing visibly happened — the form had opened above the list,
  // off the top of the viewport. `block: "center"` rather than "start" so Save Changes is visible
  // too; the admin area is its own scroll container (.adm-main) and scrollIntoView handles that.
  useEffect(() => {
    if (!showAddProject && !editingProject) return;
    projFormRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [showAddProject, editingProject]);

  // The judge this device is signed in as is not in the judges list (Reset All Data, or Remove
  // judge) — end the session. Two changes in 2026-11 (F3):
  //  1. The list in state can be a stale EMPTY list (the 8 s load timeout racing the response),
  //     so the row is looked up again, directly; the session ends only when that lookup
  //     SUCCEEDS and finds nothing. A failed lookup keeps the session.
  //  2. Unsent scores are never deleted silently (rule 57). Until 2026-11 the whole queue went —
  //     every judge's and every school's entries on the device. Now this judge's entries move to
  //     UNSENT_KEY, their numbers go to the IT log (UNSENT_SCORES_KEPT, no comment text — rule
  //     69), the landing page says so, and everything else stays queued.
  async function endRemovedJudgeSession(judgeId, sid) {
    if (!sid) return;
    const { data, error } = await supabase.from("judges").select("id").eq("school_id", sid).eq("id", judgeId);
    if (error || !Array.isArray(data) || data.length) return;   // unreachable, or the judge does exist
    const q = readQueue();
    const mine = q.filter(i => i?.data?.judge_id === judgeId);
    if (mine.length) {
      keepUnsentScores(mine);
      writeQueue(q.filter(i => i?.data?.judge_id !== judgeId));
      setOfflineQueue(readQueue());
      addItLog("WARN","SCORE","UNSENT_SCORES_KEPT",
        `${mine.length} score(s) had not been sent when this device's judge was removed — kept on the device`,
        { judgeId, count: mine.length,
          scores: mine.slice(0, 40).map(i => ({ projectId: i.data.project_id, criteria: i.data.criteria, ts: i.ts || null })) }, sid);
      setUnsentNote(`This tablet was signed out because the organiser removed this judge number or reset the event. ${mine.length} score${mine.length !== 1 ? "s" : ""} that had not been sent ${mine.length !== 1 ? "are" : "is"} kept on this tablet — please tell the coordinator.`);
    }
    dropDraftsOf(judgeId);
    setJudgeSecret(judgeId, null);   // the row is gone; so is its secret on the server (F1)
    ["sf_judge_id", "sf_judge_data", "sf_scores_cache", "sf_judge_slug"].forEach(k => localStorage.removeItem(k));
    setJudge(null); setView("landing");
  }

  // ── SESSION SYNC (after Supabase loads) ───────────────────
  // Refresh judge from DB, or clear if admin has reset all data.
  useEffect(() => {
    if (loading) return;
    if (urlRegToken) return; // Skip session sync on registration link
    if (urlProjListToken) return; // Skip session sync on project list link
    if (urlShareToken) return; // Skip session sync on results link
    const savedId = localStorage.getItem("sf_judge_id");
    if (!savedId) return;
    // Never reconcile a session that belongs to a different school (see restore above).
    const savedSlug = localStorage.getItem("sf_judge_slug");
    if (savedSlug && savedSlug !== urlSchoolSlug) return;
    // An empty list only means "unreachable" when the read itself failed. After Reset All Data
    // the read SUCCEEDS with zero judges, and every tablet used to stay signed in as a judge
    // that no longer exists — its new scores refused by the server and stuck on the device.
    if (judges.length > 0 || judgesLoadedRef.current) {
      const found = judges.find(j => j.id === savedId);
      if (found) {
        setJudge(found);
        localStorage.setItem("sf_judge_data", JSON.stringify(found));
        // A judge who already opened a project while the first load was still running is NOT
        // sent back to the list (2026-11: it happened to anyone fast enough after opening the app).
        setView(v => (v === "judge-scoring" ? v : "judge-home"));
      } else {
        endRemovedJudgeSession(savedId, currentSchool?.id);
      }
    }
    // Otherwise the judges read failed (offline / timeout) — keep the cached session
  }, [loading]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the signed-in judge's own record in step with the live judges list. The effect
  // above runs once after loading, so a project added later, or a department the admin
  // shares with this judge (2026-10h), only appeared after a page refresh. Never changes
  // the screen — only the project list behind it.
  useEffect(() => {
    if (!judge) return;
    const live = judges.find(j => j.id === judge.id);
    if (!live) return;
    const same = JSON.stringify(live.projects || []) === JSON.stringify(judge.projects || [])
      && JSON.stringify(judgeDeptIds(live)) === JSON.stringify(judgeDeptIds(judge));
    if (same) return;
    setJudge(live);
    try { localStorage.setItem("sf_judge_data", JSON.stringify(live)); } catch { /* storage full / private mode */ }
  }, [judges]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── SCORE CACHE ───────────────────────────────────────────
  // Persist this judge's own scores to localStorage after every change.
  useEffect(() => {
    if (loading || !judge) return;
    const myScores = {};
    judge.projects.forEach(pid => {
      const key = `${judge.id}_${pid}`;
      if (scores[key]) myScores[key] = scores[key];
    });
    localStorage.setItem("sf_scores_cache", JSON.stringify(myScores));
  }, [scores, judge, loading]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── ONLINE / OFFLINE EVENTS ───────────────────────────────
  useEffect(() => {
    const goOnline  = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener("online",  goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online",  goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (isOnline) flushOfflineQueue();
  }, [isOnline]); // eslint-disable-line react-hooks/exhaustive-deps

  // While scores wait on this device, keep trying on our own (F3): every QUEUE_RETRY_MS, and as
  // soon as the screen is visible again (a tablet waking up). The browser's "online" event alone
  // never fires for a server error or a captive portal — those scores waited for Sync Now.
  const queuedCount = offlineQueue.length;
  useEffect(() => {
    if (!queuedCount) return undefined;
    const retry = () => { if (navigator.onLine && document.visibilityState === "visible") flushOfflineQueue(); };
    const t = setInterval(retry, QUEUE_RETRY_MS);
    document.addEventListener("visibilitychange", retry);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", retry); };
  }, [queuedCount]); // eslint-disable-line react-hooks/exhaustive-deps

  // F13 (U1): a judge's screen change starts at the top — the scoring form used to open part-way
  // down (booth code off screen) and the NEXT card could be off screen after Submit.
  useEffect(() => {
    if (view === "judge-scoring" || view === "judge-home") window.scrollTo(0, 0);
  }, [view, scoringPid]);
  // F13 (U4): system Back on the scoring screen goes back to the list (startScoring pushes a
  // history entry). viewRef is kept in an effect, never written during render (rule 37).
  const viewRef = useRef(view);
  useEffect(() => { viewRef.current = view; }, [view]);
  useEffect(() => {
    const onPop = () => { if (viewRef.current === "judge-scoring") setView("judge-home"); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // F4: the school could not be looked up and this device has no copy of it — try again on our
  // own. A reload is safe here: nothing is on screen, and queued scores live in localStorage.
  useEffect(() => {
    if (!schoolUnreachable) return undefined;
    const retry = () => window.location.reload();
    window.addEventListener("online", retry);
    const t = setInterval(() => { if (navigator.onLine) retry(); }, 20000);
    return () => { window.removeEventListener("online", retry); clearInterval(t); };
  }, [schoolUnreachable]);

  // ── REGISTRATION TAB LAZY LOAD ───────────────────────────
  useEffect(() => {
    if (adminTab === "registration") {
      loadRegLinks();
      loadRegSubmissions();
    }
    if (adminTab === "projects") {
      loadRegSubmissions();
    }
  }, [adminTab]); // eslint-disable-line react-hooks/exhaustive-deps

  async function flushOfflineQueue() {
    // Guard against overlapping flushes (rapid online/offline flapping, or a manual
    // "Sync Now" landing on top of the automatic flush) — two concurrent passes
    // would race on the same localStorage key.
    flushItOutbox();   // "Sync Now" also sends log entries written while offline
    if (flushingRef.current) return;
    const queue = readQueue();
    if (!queue.length) return;
    flushingRef.current = true;
    // NOTE: .finally() rather than a try/finally block on purpose — a try/finally
    // anywhere in this component makes the React Compiler bail out, which silently
    // disables the react-hooks/purity and /immutability lint rules for the whole file.
    await runOfflineFlush(queue).finally(() => { flushingRef.current = false; });
  }

  async function runOfflineFlush(queue) {
    const done   = new Set();   // revisions the server accepted
    const failed = new Map();   // revision → error code
    for (const item of queue) {
      const key = `${item.data.judge_id}_${item.data.project_id}`;
      const rev = queueRev(item);
      // Superseded while this flush ran (a newer submit replaced or retired this copy) — sending
      // it now could put an OLDER score over a newer one (F3).
      if (!readQueue().some(i => queueRev(i) === rev)) continue;
      const seqAtStart = lastDirectSaveSeq();
      // Same deadline as a direct submit (F2): one request that never answers used to hold
      // flushingRef forever, so no later flush — automatic or Sync Now — ever ran again.
      const { error } = await withTimeout(upsertScore(item.data), SAVE_TIMEOUT_MS);
      if (error) { failed.set(rev, error.code || error.message || "unknown"); continue; }
      done.add(rev);
      // A direct submit of the same score that finished WHILE this older copy was in flight may
      // have landed first — write the newer one again so it is what the server keeps (F3).
      const newer = directSavesRef.current[key];
      if (newer && newer.seq > seqAtStart) await withTimeout(upsertScore(newer.payload), SAVE_TIMEOUT_MS);
    }
    // Remove exactly the revisions the server accepted. A re-score queued during this flush is a
    // new revision and stays queued — it was deleted unsent until 2026-11 (F3).
    const next = readQueue().filter(i => !done.has(queueRev(i)))
      .map(i => failed.has(queueRev(i)) ? { ...i, attempts: (i.attempts || 0) + 1, lastError: failed.get(queueRev(i)) } : i);
    writeQueue(next);
    setOfflineQueue(next);
    const queueJudgeId = judge?.id || queue[0]?.data?.judge_id || null;
    // Before this, a score the server kept REJECTING (e.g. the judge row was removed by a
    // reset) retried forever with nothing in the log — only successes were recorded.
    // Automatic retries run every QUEUE_RETRY_MS, so log the FIRST failure of an item and then
    // about every 5 minutes, not every attempt (rule 70).
    const failedNow = next.filter(i => failed.has(queueRev(i)));
    if (failedNow.some(i => i.attempts === 1 || i.attempts % 15 === 0)) {
      const oldest = Math.min(...queue.map(i => i.ts || Date.now()));
      addItLog("WARN","DB","OFFLINE_SYNC_FAILED",`${failed.size} queued score(s) could not be synced — still on the device`,
        { failed: failed.size, attempted: queue.length, errors: [...new Set(failed.values())].slice(0, 5),
          attempts: Math.max(...failedNow.map(i => i.attempts)),
          oldestWaitMin: Math.round((Date.now() - oldest) / 60000), online: navigator.onLine,
          judgeId: queueJudgeId, alias: judge?.alias || null, queueLength: next.length });
    }
    const syncedCount = done.size;
    // F8 (I2): scores scored offline still sync after Lock (rule 30) — but if the results are
    // already FINALIZED they may change what was published, so the admin must hear about it.
    // Asked of the SERVER: a tablet reopened after Finalize flushes at start-up, before its own
    // settings have loaded, so the state alone would say "not finalized".
    const flushSid = queue[0]?.data?.school_id;
    const finalizedNow = syncedCount > 0 && flushSid && (resultsFinalized ||
      (await supabase.from("app_settings").select("value").eq("school_id", flushSid).eq("key", "results_finalized")).data?.[0]?.value === "true");
    if (finalizedNow) {
      addItLog("WARN","SCORE","SCORE_SYNCED_AFTER_FINALIZE",
        `${syncedCount} score(s) scored offline reached the server after results were finalized — check the awards`,
        { synced: syncedCount, judgeId: queueJudgeId, alias: judge?.alias || null }, flushSid);
    }
    if (syncedCount > 0) {
      const syncedAt = Date.now();
      setLastSyncAt(syncedAt);
      localStorage.setItem("sf_last_sync_at", String(syncedAt));
      addItLog("INFO","DB","OFFLINE_QUEUE_FLUSHED",`Synced ${syncedCount} queued score(s) to server`,
        { synced: syncedCount, judgeId: queueJudgeId, queueLength: next.length });
    }
  }

  // Judges snapshot their project list at registration, so any project added,
  // removed, or moved between departments afterwards must be pushed out to the
  // judges of the affected departments — otherwise a late-added project is
  // invisible to everyone who already signed in.
  async function syncJudgeAssignments(deptIds, projectList) {
    if (!currentSchool?.id) return;
    const targets = [...new Set((Array.isArray(deptIds) ? deptIds : [deptIds]).filter(Boolean))];
    if (!targets.length) return;
    // 2026-10k: the server owns judges' lists (roster + panels). It fills panels for the new
    // project without reshuffling anyone and re-syncs every judge. Without that migration
    // the RPC is missing and the client-side sync below still runs.
    if (hasRoster) {
      const { error } = await supabase.rpc("sync_judge_projects", { p_school_id: currentSchool.id, p_department_ids: targets });
      if (!error) {
        await Promise.all([loadJudges(currentSchool.id), loadProjectJudges(currentSchool.id)]);
        addItLog("INFO","ADMIN","JUDGE_ASSIGNMENTS_SYNCED","Judge project lists re-synced on the server after a project change",{ departments: targets.length });
        return;
      }
      // Fall through ONLY when the function genuinely is not there (a database still on
      // pre-10k). The browser sync below gives every judge every project in the department,
      // which silently destroys a "N judges per project" panel — so a transient 503 must not
      // reach it. Stop instead and say so: a judge missing one late project is a far smaller
      // problem than every judge being handed the whole department (review, 2026-10-06).
      if (!MISSING_FN(error)) {
        addItLog("ERROR","ADMIN","JUDGE_ASSIGNMENTS_SYNC_FAILED",
          "Server re-sync failed — judge lists were NOT updated. Panels left untouched; press Rebalance or re-save the judge grid once the connection is back.",
          { error: error.code || error.message, departments: targets.length });
        return;
      }
      addItLog("WARN","ADMIN","JUDGE_ASSIGNMENTS_SYNC_LEGACY",
        "sync_judge_projects() is missing (migration 2026-10k not run) — using the browser sync",
        { error: error.code || error.message });
    }
    const list = projectList || projects;
    const updates = [];
    for (const j of judges) {   // a loop, not forEach: pushing inside a callback bails the compiler (rule 37)
      const mine = judgeDeptIds(j);
      // A shared judge (2026-10h) covers several departments — they get all of them.
      if (!mine.some(d => targets.includes(d))) continue;
      const next = list.filter(p => p.department_id && mine.includes(p.department_id)).map(p => p.id);
      const cur  = j.projects || [];
      const same = next.length === cur.length && next.every(pid => cur.includes(pid));
      if (!same) updates.push({ id: j.id, alias: j.alias, projects: next });
    }
    if (!updates.length) return;
    setJudges(prev => prev.map(j => {
      const u = updates.find(x => x.id === j.id);
      return u ? { ...j, projects: u.projects } : j;
    }));
    const failed = [];
    for (const u of updates) {
      const { error } = await supabase.from("judges").update({ projects: u.projects })
        .eq("school_id", currentSchool.id).eq("id", u.id);
      if (error) failed.push({ alias: u.alias, error: error.code || error.message });
    }
    if (failed.length) {
      // Judges would not see the new project — say so instead of reporting success.
      addItLog("ERROR","ADMIN","JUDGE_ASSIGNMENTS_SYNC_FAILED",
        "Some judges' project lists could not be updated — they may not see a changed project",
        { failed });
    }
    addItLog("INFO","ADMIN","JUDGE_ASSIGNMENTS_SYNCED",
      "Judge project assignments re-synced after a project change",
      { judgesUpdated: updates.length - failed.length, aliases: updates.map(u => u.alias) });
  }

  function isLinkLive() {
    if (!shareEnabled || !shareToken) return false;
    if (shareExpiry === "never") return true;
    return shareCreated && (Date.now() - shareCreated) < EXPIRY_MS[shareExpiry];
  }

  // Must include the school path — a bare origin lands on the platform homepage,
  // not this school's results.
  function shareUrl() {
    const base = currentSchool?.slug
      ? `${window.location.origin}/s/${currentSchool.slug}`
      : window.location.origin;
    return `${base}?token=${shareToken}`;
  }

  async function generateLink() {
    setShareErr("");
    // F10 (N4): Regenerate used to only INSERT a new link — the old one stayed valid forever, though
    // the screen said "Regenerating invalidates the current link immediately". Revoke every live
    // link first; if that fails, create nothing.
    const { error: revErr } = await supabase.from("share_links").update({ revoked_at: isoNow() })
      .eq("school_id", currentSchool.id).is("revoked_at", null);
    if (revErr) {
      setShareErr("The old link could NOT be switched off, so no new link was made. Check your connection and try again.");
      addItLog("ERROR","SHARE","LINK_REVOKE_FAILED","Could not revoke the previous results link",{ error: errInfo(revErr) });
      return;
    }
    const t = genToken();
    const { error } = await supabase.from("share_links").insert({
      school_id: currentSchool.id, token: t, expiry: shareExpiry, show_rubric: shareShowRubric, title: shareTitle.trim() || defaultResultsTitle,
    });
    if (!error) {
      setShareToken(t); setShareEnabled(true); setShareCreated(Date.now());
      addLog(`Admin generated public results link — token: ${t}`);
      addItLog("INFO","SHARE","LINK_GENERATED","Admin generated public results link",{ token:t, expiry:shareExpiry, showRubric:shareShowRubric });
    } else {
      setShareErr("The new link was NOT created. Check your connection and try again.");
      setShareEnabled(false); setShareToken("");
      addItLog("ERROR","SHARE","LINK_GENERATE_FAILED","Could not create a results link",{ error: errInfo(error) });
    }
  }

  async function revokeLink() {
    setShareErr("");
    // F10 (N4): revoke EVERY live link of the school. Revoking only the newest let an older,
    // still-valid link come back as "LIVE" (loadShare picks the newest unrevoked one), and the
    // result of the update was never checked (rules 54/55).
    const { data, error } = await supabase.from("share_links").update({ revoked_at: isoNow() })
      .eq("school_id", currentSchool.id).is("revoked_at", null).select("id");
    if (error || !data?.length) {
      setShareErr("The link was NOT revoked. Check your connection and try again.");
      addItLog("ERROR","SHARE","LINK_REVOKE_FAILED","Could not revoke the results link",{ error: error ? errInfo(error) : "0 rows" });
      return;
    }
    addItLog("WARN","SHARE","LINK_REVOKED","Admin revoked public results link",{ token:shareToken, wasExpiry:shareExpiry, links: data.length });
    setShareEnabled(false); setShareToken(""); setShareCreated(null);
    addLog("Admin revoked public results link");
  }

  // School-scoped, same as shareUrl() — a bare origin would hit the platform homepage.
  function projListUrl() {
    const base = currentSchool?.slug
      ? `${window.location.origin}/s/${currentSchool.slug}`
      : window.location.origin;
    return `${base}?projects=${projListToken}`;
  }

  async function generateProjListLink() {
    const t = genToken();
    await supabase.from("app_settings").upsert({ school_id: currentSchool.id, key: "project_list_token", value: t });
    setProjListToken(t);
    addLog(`Admin generated project list share link — token: ${t}`);
    addItLog("INFO","SHARE","PROJ_LIST_LINK_GENERATED","Admin generated project list share link", { token: t });
  }

  async function revokeProjListLink() {
    await supabase.from("app_settings").upsert({ school_id: currentSchool.id, key: "project_list_token", value: "" });
    setProjListToken("");
    addLog("Admin revoked project list share link");
    addItLog("WARN","SHARE","PROJ_LIST_LINK_REVOKED","Admin revoked project list share link", {});
  }

  // Full project roster as CSV — the admin's own off-database copy of every team (adviser,
  // students + grades, room, answers). Student names are included: admin-only, keep it private.
  function exportProjectsCSV() {
    const deptName = (id) => departments.find(d => d.id === id)?.name || "Unassigned";
    const rows = [[
      "Code","Project #","Title","Department","Category","Grade","Room","Teacher / Adviser",
      "Students (grade)","What they plan to investigate","Why they chose it","Locked","Reviews","Avg Score","Out of","Rubric",
    ].map(csvCell)];
    [...projects].sort((a, b) => String(a.num).localeCompare(String(b.num))).forEach(p => {
      const sub = regSubmissions.find(s => s.project_id === p.id);
      const reviews = Object.keys(scores).filter(k => k.endsWith(`_${p.id}`)).length;
      rows.push([
        projectCode(p), p.num, p.title, deptName(p.department_id), p.cat, p.grade, p.room || "",
        p.advisor_name || sub?.advisor_name || "",
        membersText(p.group_members?.length ? p.group_members : sub?.group_members),
        p.description || "", p.motivation || "", p.locked ? "yes" : "no", reviews, projAvg(p.id) ?? "",
        isFeedbackProject(p) ? "" : projectMax(p), isFeedbackProject(p) ? "Comments only" : (rubricRowFor(p.department_id)?.name || ""),
      ].map(csvCell));
    });
    // BOM so Excel opens accented names (Navajo, Spanish…) correctly.
    const blob = new Blob([String.fromCharCode(0xFEFF) + rows.map(r => r.join(",")).join(String.fromCharCode(10))], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `projects_${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    URL.revokeObjectURL(url);
    addItLog("INFO","ADMIN","PROJECTS_CSV_EXPORTED","Admin downloaded the projects CSV",{ count: projects.length });
  }

  // ── Projects CSV import — restore a backup, or copy projects into a new school ──
  // Reads the file ⬇ Download Projects CSV makes (or one edited in Excel). Rows live
  // only in memory until the admin presses Import; each goes through createProject(),
  // the same path as + Add Project (names → project_private, judges re-synced), with
  // the project list threaded through the loop (rule 43). Nothing is saved automatically.
  const importKey = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  function importDeptId(row) {
    const k = String(row.dept || "").trim().toLowerCase();
    if (!k || k === "unassigned") return "";
    if (k in importDeptMap) return importDeptMap[k];
    return departments.find(d => d.name.toLowerCase() === k)?.id || "";
  }
  // Department names in the file that this school does not have (to map once, not per row).
  function importUnknownDepts() {
    // Plain loop, not forEach: mutating inside a callback bails the React Compiler (rule 37).
    const out = new Map();
    for (const r of importRows || []) {
      const k = String(r.dept || "").trim().toLowerCase();
      if (k && k !== "unassigned" && !departments.some(d => d.name.toLowerCase() === k) && !out.has(k)) out.set(k, r.dept.trim());
    }
    return [...out.entries()];
  }
  function importIssues(row) {
    const block = [], warn = [], info = [];
    if (!row.title.trim()) block.push("No title");
    const t = importKey(row.title);
    if (t && projects.some(p => importKey(p.title) === t)) warn.push("A project with this title already exists");
    else if (t && (importRows || []).some(r => r.key < row.key && importKey(r.title) === t)) warn.push("Same title as an earlier row");
    if (!importDeptId(row)) warn.push("No department — nobody judges it until you set one");
    if (!row.cat) info.push("No category");
    else if (!catNames().includes(row.cat)) info.push(`"${row.cat}" is not one of your categories — kept as written`);
    if (row.num && projects.some(p => String(p.num) === String(row.num))) info.push(`#${row.num} is taken — gets the next free number`);
    return { block, warn, info };
  }
  function patchImportRow(key, patch) {
    setImportRows(prev => (prev || []).map(r => r.key === key ? { ...r, ...patch } : r));
  }
  function closeImport() {
    setImportRows(null); setImportMsg(""); setImportFileName(""); setImportDeptMap({});
  }

  async function importFile(file) {
    setImportMsg("");
    if (!file) return;
    if (/\.(xlsx|xls|xlsm|numbers)$/i.test(file.name)) {
      setImportMsg("That is a spreadsheet workbook, not a CSV. In Excel choose File → Save As → \"CSV UTF-8 (Comma delimited) (*.csv)\", then import the .csv file.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) { setImportMsg("That file is over 2 MB — it does not look like a projects CSV."); return; }
    // Excel's plain "CSV" is Windows-1252, its "CSV UTF-8" is UTF-8 — accept both so
    // accented names (Navajo, Spanish…) survive either way.
    const buf = await file.arrayBuffer();
    let text;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); }
    catch { text = new TextDecoder("windows-1252").decode(buf); }
    const { rows, error } = projectsFromCsv(text);
    if (error) {
      setImportMsg(error);
      addItLog("WARN","ADMIN","PROJECTS_IMPORT_UNREADABLE","A projects CSV could not be read",{ error });
      return;
    }
    if (!rows.length) { setImportMsg("The file has no project rows."); return; }
    const seen = new Set(projects.map(p => importKey(p.title)));
    const prepared = [];
    for (const [i, r] of rows.entries()) {   // a loop, not .map — see rule 37
      const t = importKey(r.title);
      const dup = !!t && seen.has(t);
      if (t) seen.add(t);
      // Duplicates and blank titles start unticked; everything else starts ticked.
      prepared.push({ ...r, key: i, include: !!t && !dup, status: "ready", error: "", savedNum: "" });
    }
    setImportDeptMap({});
    setImportFileName(file.name);
    setImportRows(prepared);
    addItLog("INFO","ADMIN","PROJECTS_IMPORT_OPENED","Admin opened a projects CSV for import",{ rows: prepared.length });
  }

  async function runImport() {
    if (importBusy || !importRows) return;
    const todo = importRows.filter(r => r.include && r.status !== "saved" && !importIssues(r).block.length);
    if (!todo.length) { setImportMsg("Nothing to import — tick at least one row."); return; }
    setImportBusy(true); setImportMsg("");
    let base = projects, imported = 0, failed = 0;
    for (const r of todo) {
      patchImportRow(r.key, { status: "saving", error: "" });
      // Keep the file's number unless it is taken (by an existing or just-imported project).
      const num = r.num && !base.some(p => String(p.num) === String(r.num)) ? r.num : "";
      const { error, nextProjects, proj } = await createProject({
        title: r.title, cat: r.cat, grade: r.grade, num, department_id: importDeptId(r),
        advisor_name: r.advisor, members: r.members, room: r.room,
        description: r.description, motivation: r.motivation, source: "CSV import", skipSync: true,
      }, base);
      base = nextProjects;
      if (error) { failed += 1; patchImportRow(r.key, { status: "error", error: error.message }); }
      else { imported += 1; patchImportRow(r.key, { status: "saved", savedNum: proj.num, include: false }); }
    }
    // One judge sync for every department that received projects (see createProject skipSync).
    const touched = [...new Set(base.filter(p => !projects.some(q => q.id === p.id)).map(p => p.department_id).filter(Boolean))];
    if (touched.length) await syncJudgeAssignments(touched, base);
    setImportBusy(false);
    setImportMsg(failed
      ? `Imported ${imported} project${imported!==1?"s":""}. ${failed} could NOT be saved — see the red rows, then press Import again to retry them.`
      : `Imported ${imported} project${imported!==1?"s":""}.`);
    addLog(`Admin imported ${imported} project${imported!==1?"s":""} from a CSV${failed ? ` (${failed} failed)` : ""}`);
    addItLog(failed ? "WARN" : "INFO","ADMIN","PROJECTS_IMPORTED","Admin imported projects from a CSV",
      { imported, failed, rowsInFile: importRows.length });
  }

  function exportProjListPDF() {
    const deptColor = (name) => {
      const n = (name||"").toLowerCase();
      return n.includes("elem") ? "#059669" : n.includes("middle") ? "#d97706" : n.includes("high") ? "#2563eb" : "#7c3aed";
    };
    const grouped = departments.filter(d => d.id).map(d => ({
      dept: d,
      projs: projects.filter(p => p.department_id === d.id).sort((a,b) => a.num.localeCompare(b.num)),
    })).filter(g => g.projs.length > 0);
    const unassigned = projects.filter(p => !p.department_id).sort((a,b) => a.num.localeCompare(b.num));
    const dateStr = new Date().toLocaleDateString([], { year:"numeric", month:"long", day:"numeric" });

    const rows = (projs) => projs.map(p => {
      const sub = regSubmissions.find(s => s.project_id === p.id);
      // Project-level values win; registration submission is the legacy fallback.
      const adviser = p.advisor_name || sub?.advisor_name || "";
      const members = membersText(p.group_members?.length ? p.group_members : sub?.group_members);
      const meta = [
        adviser ? `<span style="color:#1e293b;font-weight:500">Adviser:</span> ${escHtml(adviser)}` : "",
        members ? `<span style="color:#1e293b;font-weight:500">Members:</span> ${escHtml(members)}` : "",
        p.room  ? `<span style="color:#1e293b;font-weight:500">Room:</span> ${escHtml(p.room)}` : "",
      ].filter(Boolean).join(" &nbsp;·&nbsp; ");
      return `
      <tr>
        <td style="font-family:monospace;color:#1e3a5f;white-space:nowrap;vertical-align:top">${escHtml(projectCode(p))}</td>
        <td>
          <div style="font-weight:600">${escHtml(p.title)}</div>
          ${meta ? `<div style="font-size:.8rem;color:#64748b;margin-top:.2rem">${meta}</div>` : ""}
        </td>
        <td style="color:#64748b;vertical-align:top">${escHtml(p.cat)}</td>
        <td style="color:#64748b;text-align:center;vertical-align:top">${escHtml(p.grade||"—")}</td>
      </tr>`;
    }).join("");

    const sections = grouped.map(({ dept, projs }) => `
      <div style="margin-bottom:1.5rem">
        <div style="display:inline-block;background:${deptColor(dept.name)}18;color:${deptColor(dept.name)};
          border:1px solid ${deptColor(dept.name)}40;border-radius:6px;padding:.25rem .75rem;
          font-size:.8rem;font-weight:600;margin-bottom:.6rem">${dept.name}</div>
        <table style="width:100%;border-collapse:collapse;font-size:.88rem">
          <thead>
            <tr style="border-bottom:2px solid #e2e8f0;color:#64748b;font-size:.75rem;text-transform:uppercase;letter-spacing:.05em">
              <th style="text-align:left;padding:.4rem .5rem;width:60px">#</th>
              <th style="text-align:left;padding:.4rem .5rem">Project Title</th>
              <th style="text-align:left;padding:.4rem .5rem;width:160px">Category</th>
              <th style="text-align:center;padding:.4rem .5rem;width:60px">Grade</th>
            </tr>
          </thead>
          <tbody>${rows(projs)}</tbody>
        </table>
      </div>`).join("");

    const unassignedSection = unassigned.length ? `
      <div style="margin-bottom:1.5rem">
        <div style="display:inline-block;background:#fee2e218;color:#dc2626;
          border:1px solid #dc262640;border-radius:6px;padding:.25rem .75rem;
          font-size:.8rem;font-weight:600;margin-bottom:.6rem">Unassigned</div>
        <table style="width:100%;border-collapse:collapse;font-size:.88rem">
          <thead>
            <tr style="border-bottom:2px solid #e2e8f0;color:#64748b;font-size:.75rem;text-transform:uppercase;letter-spacing:.05em">
              <th style="text-align:left;padding:.4rem .5rem;width:60px">#</th>
              <th style="text-align:left;padding:.4rem .5rem">Project Title</th>
              <th style="text-align:left;padding:.4rem .5rem;width:160px">Category</th>
              <th style="text-align:center;padding:.4rem .5rem;width:60px">Grade</th>
            </tr>
          </thead>
          <tbody>${rows(unassigned)}</tbody>
        </table>
      </div>` : "";

    // This school's logo (absolute URL: the print window is about:blank) — or none at all.
    const logoRel   = brandingUrl(branding.logoPath);
    const logoAbs   = logoRel ? new URL(logoRel, window.location.origin).href : "";
    const schoolNm  = currentSchool?.name || "";
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
      <title>${escHtml(schoolNm ? `${schoolNm} — Project List` : "Science Fair — Project List")}</title>
      <style>
        body{font-family:"Segoe UI",Arial,sans-serif;color:#1e293b;margin:0;padding:2rem 2.5rem;font-size:.9rem}
        table td{padding:.45rem .5rem;border-bottom:1px solid #f1f5f9;vertical-align:top}
        @media print{body{padding:1rem 1.5rem}button{display:none!important}}
      </style>
    </head><body>
      <div style="display:flex;align-items:center;gap:1rem;margin-bottom:.25rem">
        ${logoAbs ? `<img src="${escHtml(logoAbs)}" alt="" style="height:56px;width:56px;object-fit:contain" onerror="this.remove()">` : ""}
        <div>
          ${schoolNm ? `<div style="font-size:.85rem;font-weight:700;color:#2d5a8e">${escHtml(schoolNm)}</div>` : ""}
          <div style="font-size:1.3rem;font-weight:800;color:#1e3a5f">Science Fair — Project List</div>
          <div style="color:#64748b;font-size:.8rem">Generated ${dateStr} · ${projects.length} project${projects.length!==1?"s":""}</div>
        </div>
      </div>
      <hr style="border:none;border-top:2px solid #e2e8f0;margin:1rem 0 1.5rem">
      ${sections}${unassignedSection}
      <div style="text-align:center;margin-top:2rem">
        <button onclick="window.print()" style="padding:.5rem 1.5rem;background:#1e3a5f;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:.88rem">🖨 Print / Save as PDF</button>
      </div>
    </body></html>`;

    const w = window.open("", "_blank");
    if (w) { w.document.write(html); w.document.close(); }
  }

  // (updateMaxJudges removed 2026-09 — the global app_settings.max_judges cap was
  //  never enforced; per-department departments.max_judges is the only limit.
  //  See updateDeptMaxJudges below.)

  // ── Judge numbers (2026-10g) → roster (2026-10k) ───────────────────────────
  // Each judge NUMBER is ticked into the departments it covers (judge_roster). Before
  // migration 2026-10k (or for a roster nobody has saved yet) the department ranges
  // (judge_from/judge_to) still answer — the 10k migration keeps them in step.
  // Only when numbers actually exist (a saved roster, or the pre-10k ranges). The roster
  // TABLE merely existing is not enough: a school with no numbers yet keeps the department
  // picker at sign-in instead of a number box nobody can use.
  function rosterInUse() { return hasRoster && roster.length > 0; }
  // How many judges the fair expects — the Overview "Judges 3/15" card. One per judge NUMBER in
  // school mode: a judge ticked into three departments is still one person. It used to add up every
  // department's max_judges (one per tick), so 15 judges read "0/47" (fixed 2026-10-21). Legacy
  // per-department numbering repeats numbers, so there the sum is right.
  function judgeSeats() {
    if (!schoolNumbering()) return departments.reduce((s, d) => s + (Number(d.max_judges) || 0), 0);
    return new Set(rosterInUse() ? roster.map(r => r.number) : departments.flatMap(d => deptNumbers(d))).size;
  }
  function schoolNumbering() {
    return judgeNumbering === "school" && (rosterInUse() || departments.some(d => d.judge_from != null));
  }
  function deptNumbers(d) {
    if (!d) return [];
    if (rosterInUse()) return roster.filter(r => r.department_id === d.id).map(r => r.number).sort((a, b) => a - b);
    if (d.judge_from == null) return [];
    return Array.from({ length: d.judge_to - d.judge_from + 1 }, (_, i) => d.judge_from + i);
  }
  // Every department this number covers (several when departments share judges).
  function deptsForJudgeNum(n) {
    if (!n) return [];
    const sorted = [...departments].sort((a, b) => a.ord - b.ord);
    if (rosterInUse()) return sorted.filter(d => roster.some(r => r.number === n && r.department_id === d.id));
    return sorted.filter(d => d.judge_from != null && n >= d.judge_from && n <= d.judge_to);
  }
  function deptForJudgeNum(n) { return deptsForJudgeNum(n)[0] || null; }
  function deptNames(ids) {
    return (ids || []).map(id => departments.find(d => d.id === id)?.name).filter(Boolean).join(" + ") || "Unassigned";
  }
  // "Judges 1–3, 5" / "Judge 4" / "no judges"
  function judgeRangeText(d) {
    const nums = deptNumbers(d);
    if (!nums.length) return "no judges";
    return `${nums.length === 1 ? "Judge" : "Judges"} ${compressNums(nums)}`;
  }
  function deptJudgeCount(d) { return deptNumbers(d).length; }
  // Other departments that share at least one judge number with d.
  function sharedWith(d) {
    const mine = new Set(deptNumbers(d));
    return departments.filter(o => o.id !== d.id && deptNumbers(o).some(n => mine.has(n))).map(o => o.name);
  }
  function topJudgeNumber() {
    return rosterInUse() ? roster.reduce((m, r) => Math.max(m, r.number), 0)
                       : departments.reduce((m, d) => Math.max(m, d.judge_to || 0), 0);
  }

  // The highest judge number this school allows. Before migration 2026-10i stores it,
  // fall back exactly as the migration's backfill would: the numbers already in use, at
  // least 15, at most 90 — so an existing school is never suddenly over its maximum.
  function judgeMax() {
    if (judgeMaxSetting != null) return judgeMaxSetting;
    return Math.min(90, Math.max(15, topJudgeNumber()));
  }
  async function saveJudgeMax() {
    setSetupErr("");
    const n = parseInt(judgeMaxDraft, 10);
    if (!(n >= 1 && n <= 90)) { setSetupErr("The maximum must be a number from 1 to 90."); return; }
    const top = topJudgeNumber();
    if (n < top) { setSetupErr(`Judge numbers already go up to ${top}. Untick the higher numbers first, then lower the maximum.`); return; }
    const { error } = await supabase.rpc("set_judge_max", { p_school_id: currentSchool.id, p_max: n });
    if (error) {
      const missing = /set_judge_max/.test(error.message || "") && /function|not find/i.test(error.message || "");
      setSetupErr(missing ? "This needs a database update that has not been run yet (migration 2026-10i)."
                          : `Maximum NOT saved: ${error.message}`);
      addItLog("ERROR","ADMIN","JUDGE_MAX_SAVE_FAILED","Could not save the maximum judge number",{ max: n, error: error.code || error.message });
      return;
    }
    setJudgeMaxSetting(n); setJudgeMaxDraft("");
    addLog(`Admin set the maximum judge number to ${n}`);
    addItLog("INFO","ADMIN","JUDGE_MAX_SAVED","Admin changed the maximum judge number",{ max: n });
  }

  // ── Roster grid ──
  function rosterView() { return rosterDraft ?? rosterToMap(rosterInUse() ? roster
    : departments.flatMap(d => deptNumbers(d).map(n => ({ number: n, department_id: d.id })))); }
  function toggleRosterCell(n, deptId) {
    setSetupErr("");
    const base = rosterView();
    const list = base[n] || [];
    setRosterDraft({ ...base, [n]: list.includes(deptId) ? list.filter(x => x !== deptId) : [...list, deptId] });
  }
  // ── Suggested judge setup (Setup → Judges) ──────────────────────────────
  // Pure arithmetic on purpose — no AI call. "projects × scores ÷ judges" is exact, so a
  // computed suggestion is instant, free, works offline and can never invent a number the
  // organiser would then act on. See rule 73.
  //
  // Why the roster and not just judges_per_project: that setting balances WITHIN a department
  // and is blind ACROSS them, so a judge ticked into three departments collects three separate
  // shares. Giving each judge ONE scored department is what actually levels the load — and it
  // also stops anyone having to switch between two different rubrics mid-session.
  function suggestRoster(nJudges, panel) {
    const nProj = (d) => projects.filter(p => p.department_id === d.id).length;
    const withWork = departments.filter(d => d.id && nProj(d) > 0);
    const scored = withWork.filter(d => d.scoring_mode !== "feedback");
    const feedback = withWork.filter(d => d.scoring_mode === "feedback");
    if (!scored.length || nJudges < 1) return null;

    // Each scored department needs at least `panel` judges or it cannot reach `panel` scores.
    const floor = Math.min(panel, nJudges);
    if (floor * scored.length > nJudges) {
      return { short: floor * scored.length, nJudges, panel, scored: scored.length };
    }
    // Everyone starts at the floor, then every spare judge goes to whichever department is
    // currently the BUSIEST per judge. Splitting the spare in proportion to project count
    // instead looks fairer but is measurably worse: on 8 / 31 / 19 projects with 15 judges it
    // gives 4 / 6 / 5 (loads 6 … 15.5) where this gives 3 / 7 / 5 (loads 8 … 13.3).
    // A plain for-loop on a local array, never mutation inside a callback (rule 37).
    const perJudge = (d, n) => (n <= panel ? nProj(d) : nProj(d) * panel / n);
    const alloc = scored.map(d => ({ d, n: floor }));
    for (let left = nJudges - floor * scored.length; left > 0; left--) {
      let worst = 0;
      for (let i = 1; i < alloc.length; i++)
        if (perJudge(alloc[i].d, alloc[i].n) > perJudge(alloc[worst].d, alloc[worst].n)) worst = i;
      alloc[worst] = { ...alloc[worst], n: alloc[worst].n + 1 };
    }

    // Hand out seat numbers 1..nJudges in department order.
    const starts = alloc.reduce((acc, x) => [...acc, acc[acc.length - 1] + x.n], [1]);
    const blocks = alloc.map((x, i) => {
      const seats = Array.from({ length: x.n }, (_, k) => starts[i] + k);
      // seats === panel means "everyone scores all" already gives exactly `panel` scores —
      // same outcome, one less thing to manage (and nothing to Rebalance).
      const mode = x.n <= panel ? "all" : "panel";
      const each = mode === "all" ? nProj(x.d) : Math.round(nProj(x.d) * panel / x.n * 10) / 10;
      return { dept: x.d, projects: nProj(x.d), seats, mode, each, scores: mode === "all" ? x.n : panel };
    });
    // Comment-only departments are tiny — give them to the lightest block rather than
    // spending judges on them.
    const lightest = blocks.reduce((a, b) => (b.each < a.each ? b : a), blocks[0]);
    const extras = feedback.map(d => ({ dept: d, projects: nProj(d), seats: lightest.seats, each: nProj(d), scores: lightest.seats.length }));

    const perSeat = {};
    for (const b of [...blocks, ...extras])
      for (const s of b.seats) perSeat[s] = { n: (perSeat[s]?.n || 0) + b.each, depts: [...(perSeat[s]?.depts || []), b.dept.name] };
    const loads = Object.values(perSeat).map(x => x.n);
    return {
      nJudges, panel, blocks, extras, perSeat,
      min: Math.min(...loads), max: Math.max(...loads),
      total: Math.round([...blocks, ...extras].reduce((s, b) => s + b.each * b.seats.length, 0)),
    };
  }
  // Put a suggestion into the grid WITHOUT saving, so the admin reviews it first. A judge who
  // has already signed in may gain a department but never lose one (set_judge_roster refuses),
  // so their current departments are kept as a floor.
  function applySuggestion(sug) {
    if (!sug?.blocks) return;
    const next = {};
    for (const b of [...sug.blocks, ...sug.extras])
      for (const s of b.seats) next[s] = [...new Set([...(next[s] || []), b.dept.id])];
    for (const j of judges) {
      const n = judgeNumOf(j.alias);
      if (n) next[n] = [...new Set([...(next[n] || []), ...judgeDeptIds(j)])];
    }
    setSetupErr("");
    setRosterDraft(next);
  }

  // About how many projects judge number n would score with the roster on screen.
  function rosterLoad(n, map) {
    // With a judging schedule (2026-10p) a judge's load IS their visits. The grid's ticks then only
    // say which departments those visits touch — counting "every project of every ticked department"
    // showed Judge 1 at 60 projects / 6 h for a 12-visit morning (found live, 2026-10-21).
    if (scheduleActive()) return { total: scheduleFor(n).length, approx: false };
    let total = 0, approx = false;
    for (const deptId of map[n] || []) {
      const d = departments.find(x => x.id === deptId);
      const nProj = projects.filter(p => p.department_id === deptId).length;
      if (!d?.judges_per_project) { total += nProj; continue; }
      const seats = Object.values(map).filter(ds => ds.includes(deptId)).length || 1;
      const assigned = rosterDraft === null ? projectJudges.filter(x => x.judge_number === n
        && projects.some(p => p.id === x.project_id && p.department_id === deptId)).length : null;
      if (assigned !== null && projectJudges.length) total += assigned;
      else { total += Math.ceil(nProj * d.judges_per_project / seats); approx = true; }
    }
    return { total, approx };
  }
  // The projects one judge NUMBER will judge (Setup → Judges, click the Projects count). Same sources as
  // rosterLoad(): with a schedule, the visits in round order with the breaks and free rounds (rule 77);
  // otherwise every project of the ticked departments, or only the stored panel assignments in a
  // department with "N judges per project". Unsaved grid changes / panels not filled yet → estimate.
  // → { rows: [{ kind: "visit"|"break"|"free", round?, time?, label?, proj?, dept? }], estimate }
  function judgeProjectList(n) {
    const deptName = (id) => departments.find(d => d.id === id)?.name || "";
    if (scheduleActive()) {
      const mine = scheduleFor(n);
      const rows = scheduleSlots.map(s => {
        if (s.kind === "break") return { kind: "break", label: s.label, time: s.start ? `${s.start}–${s.end}` : "" };
        const v = mine.find(x => x.round_no === s.no);
        const p = v && projects.find(x => x.id === v.project_id);
        return p ? { kind: "visit", round: s.no, time: roundTime(s.no), proj: p, dept: deptName(p.department_id) } : { kind: "free", round: s.no, time: roundTime(s.no) };
      });
      // A visit in a round the slots do not list (should not happen) is never hidden.
      mine.filter(v => !scheduleSlots.some(s => s.kind === "round" && s.no === v.round_no)).forEach(v => {
        const p = projects.find(x => x.id === v.project_id);
        if (p) rows.push({ kind: "visit", round: v.round_no, time: "", proj: p, dept: deptName(p.department_id) });
      });
      return { rows, estimate: false };
    }
    const map = rosterView();
    const ordOf = (id) => departments.find(d => d.id === id)?.ord ?? 999;
    let estimate = rosterDraft !== null;
    const list = [];
    for (const deptId of [...(map[n] || [])].sort((a, b) => ordOf(a) - ordOf(b))) {
      const d = departments.find(x => x.id === deptId);
      const inDept = projects.filter(p => p.department_id === deptId).sort((a, b) => String(a.num).localeCompare(String(b.num)));
      if (!d?.judges_per_project) { list.push(...inDept); continue; }
      const mine = inDept.filter(p => projectJudges.some(x => x.project_id === p.id && x.judge_number === n));
      if (!projectJudges.some(x => inDept.some(p => p.id === x.project_id))) estimate = true;
      list.push(...mine);
    }
    return { rows: list.map(p => ({ kind: "visit", proj: p, dept: deptName(p.department_id) })), estimate };
  }
  async function saveRoster() {
    setSetupErr("");
    const sid = currentSchool.id;
    const map = rosterView();
    const payload = Object.entries(map).filter(([, ds]) => ds.length).map(([n, ds]) => ({ number: Number(n), department_ids: ds }));
    if (rosterDraft !== null) {
      const { error } = await supabase.rpc("set_judge_roster", { p_school_id: sid, p_roster: payload });
      if (error) {
        const missing = /set_judge_roster/.test(error.message || "") && /function|not find/i.test(error.message || "");
        setSetupErr(missing ? "This needs a database update that has not been run yet (migration 2026-10k). Nothing was changed."
                            : `Judges NOT saved: ${error.message}`);
        addItLog("ERROR","ADMIN","JUDGE_ROSTER_SAVE_FAILED","Could not save the judge roster",{ error: error.code || error.message });
        return;
      }
    }
    const failed = [];
    for (const [n, text] of Object.entries(labelDrafts)) {
      const label = String(text || "").trim().slice(0, 80);
      const { error } = label
        ? await supabase.from("judge_labels").upsert({ school_id: sid, judge_number: Number(n), label, updated_at: new Date().toISOString() },
            { onConflict: "school_id,judge_number" })
        : await supabase.from("judge_labels").delete().eq("school_id", sid).eq("judge_number", Number(n));
      if (error) failed.push(n);
    }
    if (failed.length) setSetupErr(`Judge list saved, but the names for judge ${failed.join(", ")} were NOT saved. Try again.`);
    const rosterChanged = rosterDraft !== null;
    setRosterDraft(null); setLabelDrafts(Object.fromEntries(Object.entries(labelDrafts).filter(([n]) => failed.includes(n))));
    await Promise.all([loadRoster(sid), loadDepartments(sid), loadJudges(sid), loadProjectJudges(sid), loadJudgeLabels(sid)]);
    if (rosterChanged) {
      addLog(`Admin saved the judge list (${payload.length} judge number${payload.length !== 1 ? "s" : ""})`);
      addItLog("INFO","ADMIN","JUDGE_ROSTER_SAVED","Admin saved the judge roster",
        { judges: payload.length, assignments: payload.reduce((t, x) => t + x.department_ids.length, 0) });
    }
  }

  // ── Panels: N judges per project (2026-10k) ──
  async function setDeptJudgesPerProject(deptId, raw) {
    const dept = departments.find(d => d.id === deptId);
    const n = raw === "" ? null : parseInt(raw, 10);
    if (!dept || (n ?? null) === (dept.judges_per_project ?? null)) return;
    if (deptHasScores(deptId)) {
      setSetupErr(`"${dept.name}" already has scores. How many judges score each project cannot change now. ` +
        `Remove those scores first (Reset All Data, or remove the judges who gave them).`);
      return;
    }
    setSetupErr(""); setPanelBusy(deptId);
    const { data, error } = await supabase.rpc("set_judges_per_project", { p_school_id: currentSchool.id, p_department_id: deptId, p_n: n });
    setPanelBusy("");
    if (error) {
      const missing = /set_judges_per_project/.test(error.message || "") && /function|not find/i.test(error.message || "");
      setSetupErr(missing ? "This needs a database update that has not been run yet (migration 2026-10k). Nothing was changed."
                          : `Not changed: ${error.message}`);
      addItLog("ERROR","ADMIN","PANEL_SIZE_FAILED","Could not change judges per project",{ dept: dept.name, n, error: error.code || error.message });
      return;
    }
    const sid = currentSchool.id;
    await Promise.all([loadDepartments(sid), loadProjectJudges(sid), loadJudges(sid)]);
    if (data?.short) setSetupErr(`${dept.name}: ${data.short} project${data.short !== 1 ? "s have" : " has"} fewer than ${n} judges — tick more judges for ${dept.name}.`);
    addLog(`Admin set ${dept.name} to ${n ? `${n} judges per project` : "every judge scores every project"}`);
    addItLog("INFO","ADMIN","PANEL_SIZE_CHANGED","Admin changed judges per project",{ dept: dept.name, n });
  }
  async function runPanels(deptId, mode) {
    const dept = departments.find(d => d.id === deptId);
    if (!dept) return;
    setPanelMsg(""); setPanelBusy(deptId);
    const { data, error } = await supabase.rpc("assign_panels", { p_school_id: currentSchool.id, p_department_id: deptId, p_mode: mode });
    setPanelBusy("");
    if (error) {
      setPanelMsg(`${dept.name}: NOT done — ${error.message}`);
      addItLog("ERROR","ADMIN","PANEL_ASSIGN_FAILED","Panel assignment failed",{ dept: dept.name, mode, error: error.code || error.message });
      return;
    }
    const sid = currentSchool.id;
    await Promise.all([loadProjectJudges(sid), loadJudges(sid)]);
    setPanelMsg(`${dept.name}: ${mode === "rebalance" ? "rebalanced onto the judges who signed in" : "assignments rebuilt"}` +
      (data?.short ? ` — ${data.short} project${data.short !== 1 ? "s" : ""} still short of ${data.judges_per_project} judges.` : " — every project is covered."));
    addLog(`Admin ${mode === "rebalance" ? "rebalanced" : "rebuilt"} the judge panels for ${dept.name}`);
    addItLog(mode === "rebalance" ? "WARN" : "INFO","ADMIN","PANELS_" + mode.toUpperCase(),"Admin changed panel assignments",
      { dept: dept.name, short: data?.short ?? null });
  }
  // Coverage of one panel department, for the Judges tab.
  function panelInfo(d) {
    const n = d.judges_per_project;
    if (!n) return null;
    const seats = deptNumbers(d);
    const present = seats.filter(s => judges.some(j => j.alias === `Judge${s}`));
    const judgeIdOf = (s) => judges.find(j => j.alias === `Judge${s}`)?.id;
    const rows = projects.filter(p => p.department_id === d.id)
      .sort((a, b) => String(a.num).localeCompare(String(b.num), undefined, { numeric: true }))
      .map(p => {
        const nums = projectJudges.filter(x => x.project_id === p.id).map(x => x.judge_number).sort((a, b) => a - b);
        return { p, nums, scored: nums.filter(s => judgeIdOf(s) && scores[`${judgeIdOf(s)}_${p.id}`]) };
      });
    const absentUnscored = rows.reduce((t, r) => t + r.nums.filter(s => !present.includes(s) && !r.scored.includes(s)).length, 0);
    return { n, seats, present, rows, short: rows.filter(r => r.nums.length < n).length, absentUnscored };
  }

  // ── Judging schedule (2026-10p) ─────────────────────────────────────────────
  // While the schedule has rows it is the ONLY source of who judges what (the server fills each
  // judge's list from it, in round order — _judge_projects). The grid, panels, Rebalance and the
  // Suggested setup are read-only meanwhile, so nothing can silently reshuffle a printed schedule.
  function scheduleActive() { return schedule.length > 0; }
  function scheduleFor(n) { return schedule.filter(s => s.judge_number === n).sort((a, b) => a.round_no - b.round_no); }
  function scheduleRounds() { return scheduleSlots.filter(s => s.kind === "round"); }
  function roundTime(no) { const s = scheduleSlots.find(x => x.kind === "round" && x.no === no); return s?.start ? `${s.start}–${s.end}` : ""; }
  // Projects nobody visits (e.g. added after the import) — scored by NOBODY while the schedule rules.
  function unscheduledProjects() {
    const inSched = new Set(schedule.map(s => s.project_id));
    return projects.filter(p => p.department_id && !inSched.has(p.id));
  }
  async function readCsvFile(file) {
    const buf = await file.arrayBuffer();
    try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); }
    catch { return new TextDecoder("windows-1252").decode(buf); }   // Excel's plain "CSV"
  }
  async function importScheduleFile(file) {
    setSchedMsg(null); setSchedClearAsk(false);
    if (!file) return;
    if (/\.(xlsx|xls|xlsm|numbers)$/i.test(file.name)) {
      setSchedMsg({ ok: false, text: "That is a spreadsheet workbook, not a CSV. In Excel choose File → Save As → \"CSV UTF-8 (Comma delimited)\", then import that file." });
      return;
    }
    if (file.size > 2 * 1024 * 1024) { setSchedMsg({ ok: false, text: "That file is over 2 MB — it does not look like a schedule." }); return; }
    const { slots, rows, error } = parseScheduleCsv(await readCsvFile(file));
    if (error) {
      setSchedMsg({ ok: false, text: error });
      addItLog("WARN","ADMIN","SCHEDULE_IMPORT_UNREADABLE","A judging schedule CSV could not be read",{ error });
      return;
    }
    // Codes → projects, through the SAME projectCode() the judges and printouts show.
    const byCode = new Map(projects.map(p => [projectCode(p).toUpperCase(), p]));
    const entries = [], unknown = [], twice = [], overMax = new Set();
    for (const r of rows) {
      if (r.number > judgeMax()) overMax.add(r.number);
      const seen = new Set();
      for (const c of r.cells) {
        const p = byCode.get(c.code);
        if (!p) { unknown.push({ number: r.number, round: c.round, code: c.code }); continue; }
        if (seen.has(p.id)) twice.push({ number: r.number, code: c.code });
        seen.add(p.id);
        entries.push({ number: r.number, round: c.round, project: p });
      }
    }
    if (new Set(rows.map(r => r.number)).size !== rows.length) {
      setSchedMsg({ ok: false, text: "The same judge number appears on two rows. Each judge needs exactly one row." });
      return;
    }
    // Warnings (do not block): two judges at one booth in the same round, projects nobody visits,
    // and how many visits each project gets.
    const atBooth = new Map();
    for (const e of entries) {
      const k = `${e.round}|${e.project.id}`;
      atBooth.set(k, [...(atBooth.get(k) || []), e.number]);
    }
    const clash = [...atBooth.entries()].filter(([, ns]) => ns.length > 1)
      .map(([k, ns]) => ({ round: parseInt(k.split("|")[0], 10), code: projectCode(projects.find(p => p.id === k.split("|")[1])), judges: ns }));
    const visits = new Map();
    for (const e of entries) visits.set(e.project.id, (visits.get(e.project.id) || 0) + 1);
    const missing = projects.filter(p => p.department_id && !visits.has(p.id));
    const spread = {};
    for (const n of visits.values()) spread[n] = (spread[n] || 0) + 1;
    setSchedDraft({ fileName: file.name, slots: slots.map(s => ({ kind: s.kind, no: s.no, label: s.label, start: s.start, end: s.end })), entries, judges: rows.length,
      unknown, twice, overMax: [...overMax].sort((a, b) => a - b), clash, missing, spread });
    addItLog("INFO","ADMIN","SCHEDULE_IMPORT_OPENED","Admin opened a judging schedule for review",
      { judges: rows.length, visits: entries.length, unknown: unknown.length });
  }
  function schedDraftBlocked(d) { return !d || d.unknown.length > 0 || d.twice.length > 0 || d.overMax.length > 0 || !d.entries.length; }
  async function saveSchedule() {
    const d = schedDraft;
    if (schedDraftBlocked(d) || schedBusy) return;
    setSchedBusy(true); setSchedMsg(null);
    const sid = currentSchool.id;
    const { data, error } = await supabase.rpc("set_judge_schedule", {
      p_school_id: sid, p_slots: d.slots,
      p_entries: d.entries.map(e => ({ number: e.number, round: e.round, project_id: e.project.id })),
    });
    setSchedBusy(false);
    if (error) {
      const missingFn = MISSING_FN(error);
      setSchedMsg({ ok: false, text: missingFn
        ? "The schedule needs a database update that has not been run yet (migration 2026-10p). Nothing was saved."
        : `Schedule NOT saved: ${error.message}` });
      addItLog("ERROR","ADMIN","SCHEDULE_SAVE_FAILED","The judging schedule could not be saved",{ error: error.code || error.message });
      return;
    }
    setSchedDraft(null);
    await Promise.all([loadSchedule(sid), loadSettings(sid), loadRoster(sid), loadDepartments(sid), loadJudges(sid)]);
    setSchedMsg({ ok: true, text: `Saved — ${data?.judges ?? d.judges} judges, ${data?.visits ?? d.entries.length} visits, ${data?.projects ?? "?"} projects. Judges' lists now follow the schedule.` });
    addLog(`Admin imported the judging schedule (${data?.judges ?? d.judges} judges, ${data?.visits ?? d.entries.length} visits)`);
    addItLog("INFO","ADMIN","SCHEDULE_IMPORTED","Admin saved the judging schedule",
      { judges: data?.judges ?? d.judges, visits: data?.visits ?? d.entries.length, projects: data?.projects ?? null });
  }
  async function clearSchedule() {
    setSchedClearAsk(false); setSchedMsg(null); setSchedBusy(true);
    const sid = currentSchool.id;
    const { error } = await supabase.rpc("clear_judge_schedule", { p_school_id: sid });
    setSchedBusy(false);
    if (error) {
      setSchedMsg({ ok: false, text: `Schedule NOT removed: ${error.message}` });
      addItLog("ERROR","ADMIN","SCHEDULE_CLEAR_FAILED","The judging schedule could not be removed",{ error: error.code || error.message });
      return;
    }
    await Promise.all([loadSchedule(sid), loadSettings(sid), loadJudges(sid)]);
    setSchedMsg({ ok: true, text: "Schedule removed — judges' lists follow the judge grid again." });
    addLog("Admin removed the judging schedule");
    addItLog("WARN","ADMIN","SCHEDULE_CLEARED","Admin removed the judging schedule",{});
  }
  // Booth numbers from the booth template (columns "Booth #" + "Project code") → projects.room.
  async function importBoothFile(file) {
    setSchedMsg(null);
    if (!file) return;
    if (/\.(xlsx|xls|xlsm|numbers)$/i.test(file.name)) {
      setSchedMsg({ ok: false, text: "That is a spreadsheet workbook, not a CSV. Save it as \"CSV UTF-8 (Comma delimited)\" first." });
      return;
    }
    const all = parseCsv((await readCsvFile(file)));
    const norm = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
    const headAt = all.findIndex(r => r.some(c => /booth|room/i.test(norm(c))) && r.some(c => /code/i.test(norm(c))));
    if (headAt < 0) { setSchedMsg({ ok: false, text: "No \"Booth\" and \"Project code\" columns found. Use the booth template." }); return; }
    const head = all[headAt].map(norm);
    const bi = head.findIndex(h => /booth|room/i.test(h)), ci = head.findIndex(h => /code/i.test(h));
    const byCode = new Map(projects.map(p => [projectCode(p).toUpperCase(), p]));
    const sid = currentSchool.id;
    let updated = 0, unchanged = 0;
    const unknown = [], locked = [], failed = [];
    for (const r of all.slice(headAt + 1)) {
      const code = norm(r[ci]).toUpperCase(), booth = uncsvCell(norm(r[bi])).slice(0, 40);
      if (!code || !booth) continue;
      const p = byCode.get(code);
      if (!p) { unknown.push(code); continue; }
      if (p.locked) { locked.push(code); continue; }     // rule 12: a locked project is not edited
      if ((p.room || "") === booth) { unchanged += 1; continue; }
      const { data, error } = await supabase.from("projects").update({ room: booth })
        .eq("school_id", sid).eq("id", p.id).select("id");
      if (error || !data?.length) failed.push(code); else updated += 1;
    }
    await loadProjects(sid);
    const bits = [`${updated} booth number${updated !== 1 ? "s" : ""} saved`];
    if (unchanged) bits.push(`${unchanged} already right`);
    if (locked.length) bits.push(`${locked.length} skipped because the project is locked (${locked.slice(0, 5).join(", ")})`);
    if (unknown.length) bits.push(`${unknown.length} code${unknown.length !== 1 ? "s" : ""} not found (${unknown.slice(0, 5).join(", ")})`);
    if (failed.length) bits.push(`${failed.length} NOT saved — check the connection and import again (${failed.slice(0, 5).join(", ")})`);
    setSchedMsg({ ok: !failed.length, text: bits.join(" · ") + "." });
    addLog(`Admin imported booth numbers (${updated} updated)`);
    addItLog(failed.length ? "WARN" : "INFO","ADMIN","BOOTHS_IMPORTED","Admin imported booth numbers",
      { updated, unchanged, unknown: unknown.length, locked: locked.length, failed: failed.length });
  }
  // Printouts — no student names, no scores. One page per judge, and one list of booths.
  function schedPrintWindow(title, body) {
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escHtml(title)}</title>
      <style>
        body{font-family:"Segoe UI",Arial,sans-serif;color:#1e293b;margin:0;padding:1.5rem 2rem;font-size:.9rem}
        h1{font-size:1.3rem;color:#1e3a5f;margin:.1rem 0 .2rem} .sub{color:#64748b;font-size:.8rem;margin-bottom:.8rem}
        table{width:100%;border-collapse:collapse} th{background:#1e3a5f;color:#fff;text-align:left;padding:.35rem .5rem;font-size:.78rem}
        td{padding:.42rem .5rem;border-bottom:1px solid #e2e8f0;vertical-align:top} .code{font-family:Consolas,monospace;font-weight:700;font-size:1.02rem;color:#1e3a5f;white-space:nowrap}
        tr.brk td{background:#fef3c7;color:#92400e;font-weight:600} .pg{page-break-after:always;margin-bottom:1.5rem}
        @media print{body{padding:.6rem 1rem}button{display:none!important}}
      </style></head><body>${body}
      <div style="text-align:center;margin-top:1.5rem"><button onclick="window.print()" style="padding:.5rem 1.5rem;background:#1e3a5f;color:#fff;border:none;border-radius:6px;cursor:pointer">🖨 Print / Save as PDF</button></div>
      </body></html>`;
    const w = window.open("", "_blank");
    if (w) { w.document.write(html); w.document.close(); }
  }
  function printGuide(kind) {
    const forJudges = kind === "judge";
    const link = currentSchool?.slug ? `${window.location.origin}/s/${currentSchool.slug}` : window.location.origin;
    const html = guidePrintHtml(forJudges ? "How to judge — step by step" : "Admin guide — the event, step by step",
      `${currentSchool?.name || ""} · ${link}`, forJudges ? JUDGE_GUIDE : ADMIN_GUIDE, forJudges ? JUDGE_FAQ : null, window.location.origin);
    const w = window.open("", "_blank");
    if (w) { w.document.write(html); w.document.close(); }
  }
  // Templates (2026-11): a blank schedule grid in the import layout, and the booth template.
  // Neither holds student names — codes, departments, titles, booths and judge numbers only.
  function templateProjects() {
    const ordOf = (id) => departments.find(d => d.id === id)?.ord ?? 999;
    return projects.filter(p => p.department_id)
      .sort((a, b) => ordOf(a.department_id) - ordOf(b.department_id) || String(a.num).localeCompare(String(b.num)))
      .map(p => ({ code: projectCode(p), dept: departments.find(d => d.id === p.department_id)?.name || "", title: p.title || "", booth: p.room || "" }));
  }
  function downloadText(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = name; a.click();
    URL.revokeObjectURL(url);
  }
  function downloadScheduleTemplate() {
    const t = schedTemplateSlots(schedTpl);
    if (t.error) return;
    const n = judgeMax();
    const judges = Array.from({ length: n }, (_, i) => ({ number: i + 1, label: judgeLabels[i + 1] || "" }));
    const csv = schedTemplateCsv({ schoolName: currentSchool?.name, slots: t.slots, judges, projects: templateProjects() });
    downloadText(`judging-schedule-template-${currentSchool?.slug || "school"}.csv`, csv);
    addItLog("INFO", "ADMIN", "SCHEDULE_TEMPLATE_DOWNLOADED", "Admin downloaded a judging schedule template",
      { judges: n, rounds: t.slots.filter(s => s.kind === "round").length, projects: templateProjects().length });
  }
  function downloadBoothTemplate() {
    const rows = [["Booth # (fill in)", "Project code", "Department", "Title"], ...templateProjects().map(p => [p.booth, p.code, p.dept, p.title])];
    downloadText(`booth-template-${currentSchool?.slug || "school"}.csv`, String.fromCharCode(0xFEFF) + rows.map(r => r.map(csvCell).join(",")).join("\r\n"));
    addItLog("INFO", "ADMIN", "BOOTH_TEMPLATE_DOWNLOADED", "Admin downloaded the booth template", { projects: rows.length - 1 });
  }
  function printJudgeSheets() {
    const nums = [...new Set(schedule.map(s => s.judge_number))].sort((a, b) => a - b);
    const school = escHtml(currentSchool?.name || "");
    const pages = nums.map(n => {
      const mine = scheduleFor(n);
      const rows = scheduleSlots.map(slot => {
        if (slot.kind === "break") return `<tr class="brk"><td colspan="4">${escHtml(slot.label)} · ${escHtml(slot.start)}–${escHtml(slot.end)}</td></tr>`;
        const e = mine.find(m => m.round_no === slot.no);
        const p = e && projects.find(x => x.id === e.project_id);
        return `<tr><td style="white-space:nowrap"><b>R${slot.no}</b> ${escHtml(slot.start)}–${escHtml(slot.end)}</td>
          <td class="code">${p ? escHtml(projectCode(p)) : "—"}</td><td>${p ? escHtml(p.room || "") : ""}</td>
          <td>${p ? escHtml(p.title) : "<i>free</i>"}</td></tr>`;
      }).join("");
      return `<div class="pg"><div class="sub">${school}</div><h1>Judge ${n} — judging schedule</h1>
        <div class="sub">${mine.length} project${mine.length !== 1 ? "s" : ""} · ☐ tick each one when you have submitted it in the app</div>
        <table><thead><tr><th style="width:9rem">Round</th><th style="width:9rem">Code</th><th style="width:6rem">Booth</th><th>Project</th></tr></thead>
        <tbody>${rows}</tbody></table></div>`;
    }).join("");
    schedPrintWindow("Judge schedules", pages);
    addItLog("INFO","ADMIN","SCHEDULE_PRINTED","Admin printed the judge schedule sheets",{ judges: nums.length });
  }
  function printBoothSheet() {
    const deptOrd = (id) => departments.find(d => d.id === id)?.ord ?? 999;
    const list = [...projects].filter(p => schedule.some(s => s.project_id === p.id))
      .sort((a, b) => deptOrd(a.department_id) - deptOrd(b.department_id) || String(a.num).localeCompare(String(b.num), undefined, { numeric: true }));
    const rows = list.map(p => {
      const v = schedule.filter(s => s.project_id === p.id).sort((a, b) => a.round_no - b.round_no)
        .map(s => `R${s.round_no} ${escHtml(roundTime(s.round_no))} · Judge ${s.judge_number}`).join("<br>");
      return `<tr><td class="code">${escHtml(projectCode(p))}</td><td>${escHtml(p.room || "")}</td><td>${escHtml(p.title)}</td><td style="white-space:nowrap">${v}</td></tr>`;
    }).join("");
    schedPrintWindow("Booth visit times", `<div class="sub">${escHtml(currentSchool?.name || "")}</div>
      <h1>When judges come to each booth</h1><div class="sub">${list.length} projects · students should be at their booth from their first visit</div>
      <table><thead><tr><th style="width:9rem">Code</th><th style="width:6rem">Booth</th><th>Project</th><th style="width:15rem">Judge visits</th></tr></thead>
      <tbody>${rows}</tbody></table>`);
    addItLog("INFO","ADMIN","SCHEDULE_PRINTED","Admin printed the booth visit sheet",{ projects: list.length });
  }
  // ── Booth code cards (2026-11-19) ─────────────────────────────────────────────────────────
  // A ready-to-print card per project (school, CODE, title, category · grade, students, adviser),
  // two per Letter page with a cut line. Always built from the LIVE project list at the moment
  // of printing — codes are derived (projectCode), never stored, so a card can never be printed
  // with an outdated code. What WAS printed is recorded (app_settings.code_cards_printed) so a
  // project that changes afterwards is flagged for a reprint. Names are never recorded there:
  // a names change is noticed through project_private.updated_at (privAt) alone.
  function cardFingerprint(p) {
    return { code: projectCode(p), title: p.title || "", cat: p.cat || "", grade: String(p.grade || ""),
      booth: p.room || "", pv: p.privAt || "" };
  }
  // "new" (never printed) · "changed" (+ what changed) · "ok" (the printed card is still right).
  function cardStatus(p) {
    const was = codeCardsPrinted.cards[p.id];
    if (!was) return { state: "new", reasons: [] };
    const now = cardFingerprint(p);
    const reasons = [
      was.code !== now.code ? `code ${was.code || "—"} → ${now.code || "—"}` : "",
      was.title !== now.title ? "title changed" : "",
      was.cat !== now.cat ? `category → ${now.cat || "none"}` : "",
      was.grade !== now.grade ? `grade ${was.grade || "—"} → ${now.grade || "—"}` : "",
      (was.booth || "") !== now.booth ? `booth ${was.booth || "—"} → ${now.booth || "—"}` : "",
      // Only when the card carried names, and only when the names were actually read (a failed
      // read leaves privAt empty — that must not flag every card).
      was.names && now.pv && (was.pv || "") !== now.pv ? "students or adviser edited" : "",
    ].filter(Boolean);
    return { state: reasons.length ? "changed" : "ok", reasons };
  }
  function cardScope() {
    const ordOf = (id) => departments.find(d => d.id === id)?.ord ?? 999;
    return projects.filter(p => cardDept === "all" || (cardDept === "none" ? !p.department_id : p.department_id === cardDept))
      .sort((a, b) => ordOf(a.department_id) - ordOf(b.department_id)
        || String(a.num).localeCompare(String(b.num), undefined, { numeric: true }));
  }
  // Printed cards whose project no longer exists — that paper card should be thrown away.
  function removedCards() {
    if (!projects.length) return [];
    return Object.entries(codeCardsPrinted.cards).filter(([id]) => !projects.some(p => p.id === id))
      .map(([id, c]) => ({ id, code: c?.code || "" }));
  }
  function codeCardsHtml(list, withNames) {
    const logoRel = brandingUrl(branding.logoPath);
    const logoAbs = logoRel ? new URL(logoRel, window.location.origin).href : "";
    const school  = escHtml((currentSchool?.name || "").toUpperCase());
    const card = (p) => {
      const code  = projectCode(p) || String(p.num || "");
      const size  = Math.min(66, Math.floor(800 / Math.max(code.length, 1)));
      const grade = p.grade ? (/^pre-?k$/i.test(String(p.grade)) ? "PreK" : `Grade ${p.grade}`) : "";
      const meta  = [p.cat, grade].filter(Boolean).map(escHtml).join(" &bull; ");
      const names = withNames ? normMembers(p.group_members).map(m => m.name).filter(Boolean) : [];
      const adv   = withNames ? (p.advisor_name || "").trim() : "";
      return `<div class="card">
        <div class="top">
          ${logoAbs ? `<img src="${escHtml(logoAbs)}" alt="" onerror="this.remove()">` : ""}
          <div class="sch"><div class="sn">${school}</div><div class="sf">SCIENCE FAIR</div></div>
          ${p.room ? `<div class="booth">BOOTH<b>${escHtml(p.room)}</b></div>` : ""}
        </div>
        <div class="mid">
        <div class="lbl">PROJECT CODE</div>
        <div class="code" style="font-size:${size}pt">${escHtml(code)}</div>
        <div class="title">${escHtml(p.title || "")}</div>
        ${meta ? `<div class="meta">${meta}</div>` : ""}
        ${names.length ? `<div class="names">${names.map(escHtml).join(" &bull; ")}</div>` : ""}
        ${adv ? `<div class="adv">Adviser &middot; ${escHtml(adv)}</div>` : ""}
        </div>
      </div>`;
    };
    const pages = Array.from({ length: Math.ceil(list.length / 2) }, (_, i) => list.slice(i * 2, i * 2 + 2))
      .map(pair => `<div class="page">${card(pair[0])}${pair[1] ? `<div class="cut">&#9986; &nbsp;cut here</div>${card(pair[1])}` : ""}</div>`)
      .join("");
    return `<!DOCTYPE html><html><head><meta charset="utf-8">
      <title>${escHtml(currentSchool?.name ? `${currentSchool.name} — Project code cards` : "Project code cards")}</title>
      <style>
        @page{size:letter portrait;margin:.4in}
        *{box-sizing:border-box} body{font-family:"Segoe UI",Arial,sans-serif;color:#1e293b;margin:0;background:#f1f5f9}
        .bar{background:#1e3a5f;color:#fff;padding:.7rem 1rem;font-size:.9rem;display:flex;gap:1rem;align-items:center;justify-content:space-between;flex-wrap:wrap}
        .bar button{padding:.5rem 1.4rem;background:#fff;color:#1e3a5f;border:none;border-radius:6px;font-weight:700;cursor:pointer}
        .page{width:7.7in;height:10.2in;margin:.3in auto;display:flex;flex-direction:column;background:#fff;page-break-after:always;break-after:page}
        .page:last-child{page-break-after:auto;break-after:auto}
        .card{height:4.9in;border:3px solid #1e3a5f;border-radius:14px;padding:.3in .35in;display:flex;flex-direction:column;align-items:center;text-align:center;overflow:hidden}
        .top{display:flex;align-items:center;gap:.6rem;width:100%;border-bottom:2px solid #e2e8f0;padding-bottom:.12in}
        .top img{height:.6in;width:.6in;object-fit:contain}
        .sch{flex:1;text-align:left} .sn{font-weight:800;color:#1e3a5f;letter-spacing:.06em;font-size:12pt}
        .sf{color:#2d5a8e;letter-spacing:.2em;font-size:9.5pt;font-weight:700}
        .booth{font-size:8pt;letter-spacing:.12em;color:#64748b;font-weight:700;text-align:center;line-height:1.1}
        .booth b{display:block;font-size:20pt;color:#1e3a5f;letter-spacing:0}
        .mid{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%;padding-bottom:.1in}
        .lbl{font-size:10pt;letter-spacing:.3em;color:#64748b;font-weight:700}
        .code{font-family:Consolas,"DM Mono",monospace;font-weight:800;color:#1e3a5f;white-space:nowrap;line-height:1.05;margin:.04in 0 .12in}
        .title{font-size:17pt;font-weight:700;line-height:1.2;max-height:2.5em;overflow:hidden}
        .meta{margin-top:.08in;color:#475569;font-size:11.5pt}
        .names{margin-top:.1in;font-size:11.5pt;color:#1e293b}
        .adv{margin-top:.05in;font-size:10.5pt;color:#64748b}
        .cut{height:.4in;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:9pt;border-top:2px dashed #94a3b8;margin-top:.2in}
        @media print{body{background:#fff}.bar{display:none!important}.page{margin:0;width:auto;height:10.2in}}
      </style></head><body>
      <div class="bar"><span>${list.length} card${list.length !== 1 ? "s" : ""} · print on Letter paper, portrait, scale 100% · cut along the dashed line</span>
        <button onclick="window.print()">🖨 Print</button></div>
      ${pages}</body></html>`;
  }
  function printCodeCards() {
    const scope = cardScope();
    const list = cardWhich === "changed" ? scope.filter(p => cardStatus(p).state !== "ok") : scope;
    if (!list.length) { setCardMsg(cardWhich === "changed" ? "Every printed card is still up to date — nothing to reprint." : "No projects to print."); return; }
    const w = window.open("", "_blank");
    if (!w) {
      setCardMsg("The print page was blocked by the browser. Allow pop-ups for this site and press Print again. Nothing was marked as printed.");
      return;
    }
    w.document.write(codeCardsHtml(list, cardNames));
    w.document.close();
    setCardMsg("");
    // Recorded only once the admin says the cards came out of the printer (rule 55): opening the
    // page is not printing, and a card wrongly marked printed would hide a real change.
    setCardPending({ count: list.length, names: cardNames, which: cardWhich,
      cards: Object.fromEntries(list.map(p => [p.id, { ...cardFingerprint(p), names: cardNames }])) });
  }
  async function saveCardRecord(extra) {
    const keep = Object.fromEntries(Object.entries({ ...codeCardsPrinted.cards, ...extra })
      .filter(([id]) => projects.some(p => p.id === id)));
    const next = { at: new Date().toISOString(), cards: keep };
    const { error } = await supabase.from("app_settings")
      .upsert({ school_id: currentSchool.id, key: "code_cards_printed", value: JSON.stringify(next) }, { onConflict: "school_id,key" });
    if (error) return error;
    setCodeCardsPrinted(next);
    return null;
  }
  async function confirmCardsPrinted() {
    const pend = cardPending;
    if (!pend) return;
    const error = await saveCardRecord(pend.cards);
    if (error) {
      setCardMsg(`NOT recorded — ${error.message}. The cards are printed; press "Yes, they printed" again.`);
      addItLog("ERROR","ADMIN","CODE_CARDS_RECORD_FAILED","Could not record which code cards were printed",
        { cards: pend.count, error: error.code || error.message });
      return;
    }
    setCardPending(null); setCardMsg("");
    addLog(`Admin printed ${pend.count} project code card${pend.count !== 1 ? "s" : ""}`);
    addItLog("INFO","ADMIN","CODE_CARDS_PRINTED","Admin printed project code cards",
      { cards: pend.count, names: pend.names, which: pend.which });
  }
  async function dismissRemovedCards() {
    const error = await saveCardRecord({});
    setCardMsg(error ? `NOT saved — ${error.message}` : "");
  }

  async function setJudgeNumberingMode(mode) {
    if (mode !== "school" && mode !== "department") return;
    setSetupErr("");
    const { error } = await supabase.from("app_settings")
      .upsert({ school_id: currentSchool.id, key: "judge_numbering", value: mode }, { onConflict: "school_id,key" });
    if (error) {
      setSetupErr(`Judge numbering NOT changed: ${error.message}`);
      addItLog("ERROR","ADMIN","JUDGE_NUMBERING_CHANGE_FAILED","Could not change the judge numbering",{ mode, error: error.code || error.message });
      return;
    }
    setJudgeNumbering(mode);
    addLog(mode === "school" ? "Admin switched to one judge list for the whole school"
                             : "Admin switched to judge numbers that restart in each department");
    addItLog("INFO","ADMIN","JUDGE_NUMBERING_CHANGED","Admin changed how judges are numbered",{ mode });
  }

  // Remove ONE judge (wrong department, a stranger, a test sign-in). Before 2026-10g the
  // only way was Reset All Data. PIN-gated because it deletes that judge's scores.
  async function confirmRemoveJudge() {
    const j = removeJudgeAsk;
    if (!j) return;
    const ok = await verifyAdminPin(removeJudgePin);
    if (!ok.valid) {
      setRemoveJudgeErr(ok.message || "Incorrect PIN.");
      addItLog("WARN","AUTH","JUDGE_REMOVE_PIN_FAILED","Judge removal denied — wrong PIN",{ alias: j.alias });
      setTimeout(() => setRemoveJudgePin(""), 600);
      return;
    }
    const { data, error } = await supabase.rpc("remove_judge", { p_school_id: currentSchool.id, p_judge_id: j.id });
    if (error) {
      const missing = /remove_judge/.test(error.message || "") && /function|not find/i.test(error.message || "");
      setRemoveJudgeErr(missing
        ? "This needs a database update that has not been run yet (migration 2026-10g)."
        : `${j.alias} was NOT removed: ${error.message}`);
      addItLog("ERROR","ADMIN","JUDGE_REMOVE_FAILED","Could not remove a judge",{ alias: j.alias, error: error.code || error.message });
      return;
    }
    const sid = currentSchool.id;
    setJudges(p => p.filter(x => x.id !== j.id));
    await Promise.all([loadScores(sid), loadValidations(sid), loadDelibNotes(sid)]);
    const dn = deptNames(judgeDeptIds(j));
    addLog(`Admin removed ${j.alias} (${dn}) and ${data?.scores ?? 0} of their score(s)`);
    addItLog("WARN","ADMIN","JUDGE_REMOVED","Admin removed a judge and their scores",
      { judgeId: j.id, alias: j.alias, dept: dn, scoresRemoved: data?.scores ?? 0 });
    setRemoveJudgeAsk(null); setRemoveJudgePin(""); setRemoveJudgeErr("");
  }

  async function updateDeptMaxJudges(deptId, newMax) {
    const num = parseInt(newMax);
    if (isNaN(num) || num < 1) return;
    const dept = departments.find(d => d.id === deptId);
    if (!dept) return;
    const currentCount = judges.filter(j => j.department_id === deptId).length;
    if (num < currentCount) {
      setDeptMaxDrafts(p => ({ ...p, [deptId]: String(dept.max_judges) }));
      return;
    }
    await supabase.from("departments").update({ max_judges: num }).eq("school_id", currentSchool.id).eq("id", deptId);
    setDepartments(prev => prev.map(d => d.id === deptId ? { ...d, max_judges: num } : d));
    addLog(`Admin set max judges for ${dept.name} to ${num}`);
    addItLog("INFO","ADMIN","MAX_JUDGES_UPDATED","Admin updated max judges for department",{ dept: dept.name, newMax: num, currentCount });
  }

  // ── SETUP TAB: departments + categories ───────────────────────────────────
  // Both are plain per-school rows. The guardrails below are the whole reason
  // these are functions and not raw queries:
  //   • a department is referenced by judges.department_id and projects.department_id
  //     (both ON DELETE SET NULL), so deleting a used one silently orphans judges
  //     and makes projects invisible to everyone — blocked outright.
  //   • a category is NOT referenced by anything (projects.cat is free text), so
  //     deleting one is safe; existing projects keep their label. We only warn.
  // Declared (not a const arrow) so it is hoisted — the projForm useState
  // initializer near the top of the component calls it.
  function catNames() { return categories.map(c => c.name); }

  // ── Scoring mode (migration 2026-10f) ─────────────────────────────────────
  // A 'feedback' department is never scored, ranked, tied or flagged as an
  // outlier. Everything that produces or compares numbers must skip it — that is
  // why these are helpers rather than inline checks (CLAUDE.md rule 59).
  function deptMode(deptId) {
    return departments.find(d => d.id === deptId)?.scoring_mode === "feedback" ? "feedback" : "scored";
  }
  function isFeedbackDept(deptId) { return deptMode(deptId) === "feedback"; }
  function isFeedbackProject(proj) { return !!proj && isFeedbackDept(proj.department_id); }
  // Projects that carry a score/ranking. Used by every leaderboard, tie check and
  // anomaly scan so a comment-only department can never appear in a ranking.
  function scoredProjects() { return projects.filter(p => !isFeedbackProject(p)); }

  // How a department is judged (2026-10j): one of the school's rubrics, or "feedback"
  // (comment-only). The server refuses either change once the department has scores —
  // checked here first so the message is immediate.
  function deptJudgingValue(dept) {
    if (!dept) return "";
    return dept.scoring_mode === "feedback" ? "feedback" : (rubricRowFor(dept.id)?.id || "default");
  }
  // Presets the school does not have in its library yet — offered straight in the
  // department dropdown (they used to be reachable only through Rubric tab → New rubric,
  // so a fresh school saw just one rubric there and the presets looked missing).
  function presetsNotInLibrary() {
    return RUBRIC_PRESETS.filter(pr => !rubrics.some(r => sameCriteria(r.criteria, pr.criteria())));
  }
  async function updateDeptJudging(deptId, rawValue) {
    const dept = departments.find(d => d.id === deptId);
    let value = rawValue;
    if (!dept || !value || value === deptJudgingValue(dept)) return;
    // Checked BEFORE a preset is added, so a refused change never leaves a stray rubric.
    if (deptHasScores(deptId)) {
      setSetupErr(`"${dept.name}" already has scores. Changing how it is judged now would make them ` +
        `count against a different rubric. Remove those scores first (Reset All Data, or remove the judges who gave them).`);
      return;
    }
    setSetupErr("");
    if (value.startsWith("preset:")) {
      const pr = RUBRIC_PRESETS.find(x => x.id === value.slice(7));
      if (!pr) return;
      const criteria = pr.criteria();
      // Already in the library (e.g. added for another department a moment ago)? Reuse it.
      const have = rubrics.find(r => sameCriteria(r.criteria, criteria));
      if (have) value = have.id;
      else {
        const taken = new Set(rubrics.map(r => r.name.toLowerCase()));
        let name = pr.label;
        for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${pr.label} (${n})`;
        const { data, error } = await supabase.from("rubrics")
          .insert({ school_id: currentSchool.id, name, criteria, is_active: rubrics.length === 0 })
          .select("id").single();
        if (error || !data) {
          setSetupErr(`Could not add the rubric "${pr.label}": ${error?.message || "nothing was saved"}. Nothing was changed.`);
          addItLog("ERROR","ADMIN","RUBRIC_CREATE_FAILED","A preset rubric could not be added from Setup",{ preset: pr.id, error: error?.code || error?.message });
          return;
        }
        // Into state now, so the assignment below can name it and the dropdown can show it.
        setRubrics(prev => [...prev, { id: data.id, name, criteria, is_active: rubrics.length === 0 }]);
        addLog(`Admin added the rubric "${name}" (from a preset) for ${dept.name}`);
        addItLog("INFO","ADMIN","RUBRIC_CREATED","Admin created a rubric",{ name, from: pr.id, via: "setup" });
        value = data.id;
      }
    }
    const feedback = value === "feedback";
    const patch = feedback ? { scoring_mode: "feedback" }
      : { scoring_mode: "scored", ...(value !== "default" ? { rubric_id: value } : {}) };
    const { error } = await supabase.from("departments")
      .update(patch).eq("school_id", currentSchool.id).eq("id", deptId);
    if (error) {
      // 42703 / PGRST204 = a column from 2026-10f (scoring_mode) or 2026-10j (rubric_id) is missing.
      const missing = error.code === "42703" || error.code === "PGRST204";
      setSetupErr(missing
        ? "This needs a database update that has not been run yet (migrations 2026-10f / 2026-10j). Nothing was changed."
        : `Could not change how "${dept.name}" is judged: ${error.message}`);
      addItLog(missing ? "WARN" : "ERROR","DB",
        missing ? "DEPT_JUDGING_COLS_MISSING" : "DEPT_JUDGING_UPDATE_FAILED",
        "A department's rubric / comment-only setting could not be written", { dept: dept.name, value, error: error.message });
      return;
    }
    setDepartments(prev => prev.map(d => d.id === deptId ? { ...d, ...patch } : d));
    if (rawValue.startsWith("preset:")) loadRubrics(currentSchool.id);   // pick up the server row
    const label = feedback ? "comments only (not scored)" : `the rubric "${rubrics.find(r => r.id === value)?.name || RUBRIC_PRESETS.find(x => `preset:${x.id}` === rawValue)?.label || "default"}"`;
    addLog(`Admin set ${dept.name} to ${label}`);
    addItLog("INFO","ADMIN","DEPT_JUDGING_CHANGED","Admin changed how a department is judged",
      { dept: dept.name, mode: feedback ? "feedback" : "scored", rubric: feedback ? null : (rubrics.find(r => r.id === value)?.name || null) });
  }
  // A project's display code, e.g. "PK-LS-001" — see formatProjectCode(). Codes come from
  // the department's and category's Code fields (Setup); a missing one is derived from
  // the name. Use this wherever a project is identified to people; keep p.num for sorting.
  function projectCode(p, fmt = codeFormat) {
    if (!p) return "";
    const dept = departments.find(d => d.id === p.department_id);
    const cat  = categories.find(c => c.name === p.cat);
    return formatProjectCode(fmt, {
      DEPT:  dept ? (dept.code || autoCode(dept.name)) : "",
      CAT:   p.cat ? (cat?.code || autoCode(p.cat)) : "",
      NUM:   String(p.num ?? "").trim(),
      GRADE: p.grade ? String(p.grade) : "",
    });
  }
  async function saveCodeFormat(fmt) {
    const f = String(fmt || "").trim();
    const problem = validateCodeFormat(f);
    if (problem) { setSetupErr(problem); return; }
    setSetupErr("");
    const { error } = await supabase.from("app_settings")
      .upsert({ school_id: currentSchool.id, key: "project_code_format", value: f }, { onConflict: "school_id,key" });
    if (error) {
      setSetupErr(`Project code format NOT saved: ${error.message}`);
      addItLog("ERROR","ADMIN","PROJECT_CODE_FORMAT_FAILED","Could not save the project code format",{ format: f, error: error.code || error.message });
      return;
    }
    setCodeFormat(f); setCodeFormatDraft(null);
    addLog(`Admin set the project code format to ${f}`);
    addItLog("INFO","ADMIN","PROJECT_CODE_FORMAT_CHANGED","Admin changed the project code format",{ format: f });
  }

  // Short code used for registration numbers; derived from the name if unset.
  function autoCode(name) {
    const words = String(name || "").trim().split(/[\s/&-]+/).filter(Boolean);
    const raw = words.length > 1
      ? words.map(w => w[0]).join("")
      : String(name || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 4);
    return raw.toUpperCase().slice(0, 5);
  }

  async function addDepartment(name, code) {
    const nm = String(name || "").trim();
    if (!nm) { setSetupErr("Give the department a name."); return; }
    if (departments.some(d => d.name.toLowerCase() === nm.toLowerCase())) {
      setSetupErr(`"${nm}" already exists.`); return;
    }
    setSetupErr("");
    const ord = departments.reduce((m, d) => Math.max(m, d.ord), -1) + 1;
    const { data, error } = await supabase.from("departments")
      .insert({ school_id: currentSchool.id, name: nm, code: (code || autoCode(nm)).trim(), max_judges: 5, ord })
      .select().single();
    if (error) {
      setSetupErr(`Could not add "${nm}": ${error.message}`);
      addItLog("ERROR","ADMIN","DEPARTMENT_ADD_FAILED","Department could not be added",{ name: nm, error: error.message });
      return;
    }
    // The row comes back with its judge numbers (assigned by a DB trigger, 2026-10g).
    setDepartments(prev => [...prev, dbToDept(data)]);
    setNewDept({ name: "", code: "" });
    addLog(`Admin added the department "${nm}"`);
    addItLog("INFO","ADMIN","DEPARTMENT_ADDED","Admin added a department",{ name: nm });
  }

  async function saveDepartment(deptId) {
    const dept = departments.find(d => d.id === deptId);
    const draft = deptEdits[deptId];
    if (!dept || !draft) return;
    const nm = String(draft.name || "").trim();
    if (!nm) { setSetupErr("A department needs a name."); return; }
    if (departments.some(d => d.id !== deptId && d.name.toLowerCase() === nm.toLowerCase())) {
      setSetupErr(`"${nm}" already exists.`); return;
    }
    setSetupErr("");
    const code = String(draft.code || "").trim();
    const { error } = await supabase.from("departments")
      .update({ name: nm, code }).eq("school_id", currentSchool.id).eq("id", deptId);
    if (error) {
      setSetupErr(`Could not rename "${dept.name}": ${error.message}`);
      addItLog("ERROR","ADMIN","DEPARTMENT_SAVE_FAILED","Department could not be saved",{ id: deptId, error: error.message });
      return;
    }
    setDepartments(prev => prev.map(d => d.id === deptId ? { ...d, name: nm, code } : d));
    setDeptEdits(p => { const n = { ...p }; delete n[deptId]; return n; });
    if (nm !== dept.name) addLog(`Admin renamed the department "${dept.name}" to "${nm}"`);
    addItLog("INFO","ADMIN","DEPARTMENT_SAVED","Admin saved a department",{ from: dept.name, to: nm, code });
  }

  // Reordering swaps `ord` with the neighbour. Order is cosmetic (it drives the
  // display order of leaderboards and dropdowns), so a half-applied swap is
  // harmless — but both writes are awaited so state and DB cannot diverge.
  async function moveDepartment(deptId, dir) {
    const sorted = [...departments].sort((a, b) => a.ord - b.ord);
    const i = sorted.findIndex(d => d.id === deptId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= sorted.length) return;
    const a = sorted[i], b = sorted[j];
    const [{ error: e1 }, { error: e2 }] = await Promise.all([
      supabase.from("departments").update({ ord: b.ord }).eq("school_id", currentSchool.id).eq("id", a.id),
      supabase.from("departments").update({ ord: a.ord }).eq("school_id", currentSchool.id).eq("id", b.id),
    ]);
    if (e1 || e2) { setSetupErr("Could not reorder — try again."); return; }
    setDepartments(prev => prev.map(d =>
      d.id === a.id ? { ...d, ord: b.ord } : d.id === b.id ? { ...d, ord: a.ord } : d));
  }

  // Blocked whenever anything points at the department. ON DELETE SET NULL means
  // Postgres would happily accept this and quietly unassign every judge and
  // project instead of refusing — so the check has to live here.
  function requestDeleteDepartment(deptId) {
    const dept = departments.find(d => d.id === deptId);
    if (!dept) return;
    const nJudges = judges.filter(j => judgeDeptIds(j).includes(deptId)).length;
    const nProjects = projects.filter(p => p.department_id === deptId).length;
    if (nJudges || nProjects) {
      setSetupErr(`"${dept.name}" still has ${nProjects} project${nProjects !== 1 ? "s" : ""} and ` +
        `${nJudges} judge${nJudges !== 1 ? "s" : ""}. Move them to another department first — ` +
        `deleting it now would leave them unassigned and invisible to judges.`);
      return;
    }
    setSetupErr("");
    setSetupConfirm({ kind: "dept", id: deptId, name: dept.name });
  }

  async function deleteDepartment(deptId) {
    const dept = departments.find(d => d.id === deptId);
    if (!dept) return;
    const { error } = await supabase.from("departments")
      .delete().eq("school_id", currentSchool.id).eq("id", deptId);
    if (error) {
      setSetupErr(`Could not delete "${dept.name}": ${error.message}`);
      addItLog("ERROR","ADMIN","DEPARTMENT_DELETE_FAILED","Department could not be deleted",{ name: dept.name, error: error.message });
      return;
    }
    setDepartments(prev => prev.filter(d => d.id !== deptId));
    addLog(`Admin deleted the department "${dept.name}"`);
    addItLog("WARN","ADMIN","DEPARTMENT_DELETED","Admin deleted a department",{ name: dept.name });
  }

  // Presets only ADD the departments a school does not have yet — they never
  // delete, so applying one can't destroy anything. Unwanted leftovers are
  // removed one at a time through the guarded delete above.
  async function applyDeptPreset(presetId) {
    const preset = DEPT_PRESETS.find(p => p.id === presetId);
    if (!preset) return;
    const have = new Set(departments.map(d => d.name.toLowerCase()));
    const missing = preset.depts.filter(d => !have.has(d.name.toLowerCase()));
    if (!missing.length) { setSetupErr(`You already have every department in "${preset.label}".`); return; }
    setSetupErr("");
    const base = departments.reduce((m, d) => Math.max(m, d.ord), -1) + 1;
    const rows = missing.map((d, i) =>
      ({ school_id: currentSchool.id, name: d.name, code: d.code, max_judges: 5, ord: base + i }));
    const { data, error } = await supabase.from("departments").insert(rows).select();
    if (error) {
      setSetupErr(`Could not apply "${preset.label}": ${error.message}`);
      addItLog("ERROR","ADMIN","DEPT_PRESET_FAILED","Department preset could not be applied",{ preset: preset.id, error: error.message });
      return;
    }
    setDepartments(prev => [...prev, ...data.map(dbToDept)]);
    addLog(`Admin added ${missing.length} department${missing.length !== 1 ? "s" : ""} from "${preset.label}"`);
    addItLog("INFO","ADMIN","DEPT_PRESET_APPLIED","Admin applied a department preset",
      { preset: preset.id, added: missing.map(d => d.name) });
  }

  async function addCategory(name, code) {
    const nm = String(name || "").trim();
    if (!nm) { setSetupErr("Give the category a name."); return; }
    if (categories.some(c => c.name.toLowerCase() === nm.toLowerCase())) {
      setSetupErr(`"${nm}" already exists.`); return;
    }
    setSetupErr("");
    const ord = categories.reduce((m, c) => Math.max(m, c.ord), -1) + 1;
    const { data, error } = await supabase.from("categories")
      .insert({ school_id: currentSchool.id, name: nm, code: (code || autoCode(nm)).trim(), ord })
      .select().single();
    if (error) {
      setSetupErr(`Could not add "${nm}": ${error.message}`);
      addItLog("ERROR","ADMIN","CATEGORY_ADD_FAILED","Category could not be added",{ name: nm, error: error.message });
      return;
    }
    setCategories(prev => [...prev, { id: data.id, name: data.name, code: data.code || "", ord: data.ord }]);
    setNewCat({ name: "", code: "" });
    addLog(`Admin added the project category "${nm}"`);
    addItLog("INFO","ADMIN","CATEGORY_ADDED","Admin added a project category",{ name: nm });
  }

  // Renaming a category does NOT rewrite the projects already saved under the old
  // name — projects.cat is a text snapshot with no foreign key. Those projects keep
  // the old label and the edit form shows it as "(old category)". The UI says so.
  async function saveCategory(catId) {
    const cat = categories.find(c => c.id === catId);
    const draft = catEdits[catId];
    if (!cat || !draft) return;
    const nm = String(draft.name || "").trim();
    if (!nm) { setSetupErr("A category needs a name."); return; }
    if (categories.some(c => c.id !== catId && c.name.toLowerCase() === nm.toLowerCase())) {
      setSetupErr(`"${nm}" already exists.`); return;
    }
    setSetupErr("");
    const code = String(draft.code || "").trim();
    const { error } = await supabase.from("categories")
      .update({ name: nm, code }).eq("school_id", currentSchool.id).eq("id", catId);
    if (error) {
      setSetupErr(`Could not save "${cat.name}": ${error.message}`);
      addItLog("ERROR","ADMIN","CATEGORY_SAVE_FAILED","Category could not be saved",{ id: catId, error: error.message });
      return;
    }
    setCategories(prev => prev.map(c => c.id === catId ? { ...c, name: nm, code } : c));
    setCatEdits(p => { const n = { ...p }; delete n[catId]; return n; });
    if (nm !== cat.name) addLog(`Admin renamed the category "${cat.name}" to "${nm}"`);
    addItLog("INFO","ADMIN","CATEGORY_SAVED","Admin saved a project category",{ from: cat.name, to: nm, code });
  }

  async function moveCategory(catId, dir) {
    const sorted = [...categories].sort((a, b) => a.ord - b.ord);
    const i = sorted.findIndex(c => c.id === catId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= sorted.length) return;
    const a = sorted[i], b = sorted[j];
    const [{ error: e1 }, { error: e2 }] = await Promise.all([
      supabase.from("categories").update({ ord: b.ord }).eq("school_id", currentSchool.id).eq("id", a.id),
      supabase.from("categories").update({ ord: a.ord }).eq("school_id", currentSchool.id).eq("id", b.id),
    ]);
    if (e1 || e2) { setSetupErr("Could not reorder — try again."); return; }
    setCategories(prev => prev.map(c =>
      c.id === a.id ? { ...c, ord: b.ord } : c.id === b.id ? { ...c, ord: a.ord } : c));
  }

  function requestDeleteCategory(catId) {
    const cat = categories.find(c => c.id === catId);
    if (!cat) return;
    setSetupErr("");
    const used = projects.filter(p => p.cat === cat.name).length;
    setSetupConfirm({ kind: "cat", id: catId, name: cat.name, used });
  }

  async function deleteCategory(catId) {
    const cat = categories.find(c => c.id === catId);
    if (!cat) return;
    const { error } = await supabase.from("categories")
      .delete().eq("school_id", currentSchool.id).eq("id", catId);
    if (error) {
      setSetupErr(`Could not delete "${cat.name}": ${error.message}`);
      addItLog("ERROR","ADMIN","CATEGORY_DELETE_FAILED","Category could not be deleted",{ name: cat.name, error: error.message });
      return;
    }
    setCategories(prev => prev.filter(c => c.id !== catId));
    addLog(`Admin deleted the project category "${cat.name}"`);
    addItLog("WARN","ADMIN","CATEGORY_DELETED","Admin deleted a project category",{ name: cat.name });
  }

  // Adds back any of the six built-in categories that are missing. Like the
  // department presets it never deletes, so a school's own categories survive.
  async function restoreDefaultCategories() {
    const have = new Set(categories.map(c => c.name.toLowerCase()));
    const missing = DEFAULT_CATEGORIES.filter(c => !have.has(c.name.toLowerCase()));
    if (!missing.length) { setSetupErr("All of the built-in categories are already in your list."); return; }
    setSetupErr("");
    const base = categories.reduce((m, c) => Math.max(m, c.ord), -1) + 1;
    const { data, error } = await supabase.from("categories")
      .insert(missing.map((c, i) => ({ school_id: currentSchool.id, name: c.name, code: c.code, ord: base + i })))
      .select();
    if (error) { setSetupErr(`Could not restore the built-in categories: ${error.message}`); return; }
    setCategories(prev => [...prev, ...data.map(r => ({ id: r.id, name: r.name, code: r.code || "", ord: r.ord }))]);
    addLog(`Admin restored ${missing.length} built-in project categor${missing.length !== 1 ? "ies" : "y"}`);
    addItLog("INFO","ADMIN","CATEGORIES_RESTORED","Admin restored built-in categories",{ added: missing.map(c => c.name) });
  }

  // ── School year (Setup → School year) — app_settings.school_year, admin-write by RLS ──
  async function saveSchoolYear() {
    const sid = currentSchool?.id;
    if (!sid) return;
    const value = cleanSchoolYear(schoolYearDraft);
    const problem = validateSchoolYear(value);
    if (problem) { setSchoolYearMsg({ ok: false, text: problem }); return; }
    const { error } = await supabase.from("app_settings").upsert({ school_id: sid, key: "school_year", value });
    if (error) {
      setSchoolYearMsg({ ok: false, text: `NOT saved — ${error.message}` });
      addItLog("ERROR","ADMIN","SCHOOL_YEAR_SAVE_FAILED","The school year could not be saved",{ error: error.message });
      return;
    }
    setSchoolYear(value);
    setSchoolYearDraft(null);
    setSchoolYearMsg({ ok: true, text: value
      ? `Saved — your pages now show SY ${value}.`
      : `Saved — the school year now follows the calendar (SY ${AUTO_SCHOOL_YEAR}).` });
    addLog(`Admin set the school year to ${value ? `SY ${value}` : `automatic (SY ${AUTO_SCHOOL_YEAR})`}`);
    addItLog("INFO","ADMIN","SCHOOL_YEAR_SET","School year changed",{ value: value || "auto" });
  }

  // ── Minimum score to place (Setup) — app_settings.min_place_pct, admin-write by RLS ──
  // The threshold is a PERCENT of THIS project's maximum, so it means the same thing on a
  // 42-point rubric, a 100-point one, and a grade-4 project that skips Abstract (rule 72).
  function minPlacePts(proj) { return projectMax(proj) * minPlacePct / 100; }
  // Does this project qualify for 1st / 2nd / 3rd? Off (0) → everything qualifies, exactly
  // as before. A project with no score never qualifies (it has nothing to compare).
  function placesEligible(proj) {
    if (minPlacePct <= 0) return true;
    const avg = proj?.avg !== undefined ? proj.avg : projAvg(proj?.id);
    return avg !== null && avg !== undefined && Number(avg) >= minPlacePts(proj);
  }
  // project id → place index (0 = 1st) for one ranked, same-department list — the ONLY place
  // medals are decided (it replaced placeWinners(), 2026-10-21). Normally the top three that
  // QUALIFY, one each; everyone else keeps their position number. On a rubric whose
  // settings say `ties: "share"` (PreK & SPED form) tied averages share a place and the places
  // go to the three highest DIFFERENT averages — 20, 20, 18 → 1st, 1st, 2nd.
  function placesOf(rankedList) {
    const eligible = rankedList.filter(p => p.avg !== null && p.avg !== undefined && placesEligible(p) && !heldOutOfPlaces(p));
    const shared = eligible.length > 0 && tiesShare(eligible[0]);
    const levels = shared ? [...new Set(eligible.map(p => Number(p.avg)))] : null;
    return new Map(eligible
      .map((p, i) => [p.id, shared ? levels.indexOf(Number(p.avg)) : i])
      .filter(([, place]) => place < 3));
  }
  function tiesShare(proj) {
    return !isFeedbackProject(proj) && rubricSettings(projRubric(proj)).ties === "share";
  }
  // A project the admin has given a NON-place award (Honorable Mention, Best in Category or No
  // Award, saved) is out of the running for 1st–3rd: a project holds one award, and the medal
  // passes to the next project. Until 2026-11 a saved "No Award" winner kept its computed 🥇
  // on the podium (SF-20), and "Confirm" overwrote these awards with a place (N2). F7a.
  function heldOutOfPlaces(p) {
    const d = finalDecisions[p?.id];
    return !!d?.finalized && !!d.award && d.award !== "Pending" && !PLACE_AWARDS.includes(d.award);
  }
  function ribbonOf(proj) {
    if (isFeedbackProject(proj)) return null;
    return ribbonFor(rubricSettings(projRubric(proj)), proj?.avg !== undefined ? proj.avg : projAvg(proj?.id));
  }

  // ── Award groups (Phase 3, 2026-10-21) ──
  // Who competes with whom for 1st / 2nd / 3rd. A department awards as ONE group (default) or,
  // with departments.award_grouping = "category", one group per category inside it. Every medal
  // shown anywhere (podium, ranked table, leaderboard, CSV, awards list) and every tie check comes
  // from these groups (rule 79). Comment-only departments have no places, so no groups.
  function awardGroups() {
    const out = [];
    const list = [...departments.filter(d => d.id && d.scoring_mode !== "feedback"), { id: null, name: "Unassigned" }];
    for (const d of list) {
      const ranked = rankedProjectsIn(d.id);
      if (!ranked.length) continue;   // a department with no projects has nothing to award
      if (d.id && d.award_grouping === "category") {
        const order = catNames();
        const cats = [...new Set(ranked.map(p => p.cat || ""))].sort((a, b) =>
          (order.indexOf(a) < 0 ? 999 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 999 : order.indexOf(b)) || a.localeCompare(b));
        cats.forEach(c => out.push({ key: `${d.id}|${c}`, deptId: d.id, deptName: d.name, cat: c,
          label: `${d.name} · ${c || "No category"}`, projects: ranked.filter(p => (p.cat || "") === c) }));
      } else {
        out.push({ key: `${d.id || "none"}|`, deptId: d.id, deptName: d.name, cat: null, label: d.name, projects: ranked });
      }
    }
    return out;
  }
  // Places the admin CONFIRMED (final_decisions with 1st/2nd/3rd Place) for one group's projects.
  function confirmedPlaces(projs) {
    const m = new Map();
    projs.forEach(p => {
      const d = finalDecisions[p.id];
      const i = d?.finalized ? PLACE_AWARDS.indexOf(d.award) : -1;
      if (i >= 0) m.set(p.id, i);
    });
    return m;
  }
  // The places to SHOW for one group: what the admin confirmed, once they have confirmed any —
  // that is how a tie broken in deliberation reaches the podium — otherwise the computed ones.
  function groupPlaces(projs) {
    const c = confirmedPlaces(projs);
    if (!c.size) return placesOf(projs);
    // F7c (SF-13): confirmed places win, but a place nobody has confirmed still goes to the next
    // project that has no saved award, in ranking order — saving only 1st used to blank 2nd and
    // 3rd on the podium. (Leave a place empty on purpose by saving "No Award" for that project.)
    const undecided = projs.filter(p => !finalDecisions[p.id]?.finalized);
    if (projs.length && tiesShare(projs[0])) {
      const computed = placesOf(projs);
      return new Map([...c, ...undecided.filter(p => computed.has(p.id)).map(p => [p.id, computed.get(p.id)])]);
    }
    const taken = new Set(c.values());
    const free = [0, 1, 2].filter(pl => !taken.has(pl));
    const rest = undecided.filter(p => p.avg !== null && p.avg !== undefined && placesEligible(p) && !heldOutOfPlaces(p));
    return new Map([...c, ...free.slice(0, rest.length).map((pl, i) => [rest[i].id, pl])]);
  }
  // How many reviews a project SHOULD get: its visits in the judging schedule while one is active,
  // otherwise the judges whose project list holds it. A group is "ready" only when every project
  // has them all — one review out of three is not (F7c / M27 / SF-05).
  function expectedReviews(p) {
    if (scheduleActive()) return schedule.filter(r => r.project_id === p.id).length;
    return judges.filter(j => (j.projects || []).includes(p.id)).length;
  }
  // Where one group stands on the Awards tab.
  //   open      — nothing confirmed yet         confirmed — confirmed and still what the scores say
  //   tie       — a medal-deciding tie, undecided   decided — a tie the admin decided (any place awards)
  //   changed   — confirmed, but the scores now say something else (re-confirm or decide by hand)
  //   partial   — some places confirmed (in line with the scores), the rest not yet   (F7c)
  function groupStatus(g) {
    const computed = placesOf(g.projects), confirmed = confirmedPlaces(g.projects);
    const ties = groupTies(g);
    const tie = ties.find(t => !tieDecided(t, g.projects)) || null;   // a medal tie NOT decided yet
    const same = confirmed.size === computed.size && [...computed].every(([k, v]) => confirmed.get(k) === v);
    // A no-show (rule 87) is not "waiting for scores" — it is settled, so it does not hold the
    // group back from Confirm all. It has no average, so it can never take a place either.
    const unscored = g.projects.filter(p => p.avg === null && !isNoShow(p.id)).length;
    const noShow = g.projects.filter(p => isNoShow(p.id)).length;
    // F7c: projects with SOME reviews but fewer than they should get (see expectedReviews).
    // A project marked no-show after some judges scored it (rule 87) is not "waiting" for the visits
    // that were skipped — its group is ranked on the scores it got.
    const missing = g.projects.filter(p => p.avg !== null && !noShowMarked(p.id) && (p.revs || 0) < expectedReviews(p)).length;
    const partial = confirmed.size > 0 && confirmed.size < computed.size
      && [...confirmed].every(([k, v]) => computed.get(k) === v);
    // Until 2026-11 ANY confirmed place made a tied group "decided": saving only 1st hid a tie for
    // 2nd (SF-13), and a tie that appeared after confirming read "Decided by hand" (N7).
    const state = tie ? "tie"
      : !confirmed.size ? "open"
      : ties.length ? "decided"
      : same ? "confirmed"
      : partial ? "partial"
      : "changed";
    return { state, computed, confirmed, tie, unscored, missing, noShow,
      attention: state === "tie" || state === "changed" || state === "partial" || ((unscored > 0 || missing > 0) && state === "open"),
      clean: state === "open" && !unscored && !missing && computed.size > 0 };
  }
  // Confirm the computed places of one or more groups in ONE batched write (Phase 3: ~70 awards
  // one by one is not usable on event day). A project that held a 1st/2nd/3rd it no longer earns
  // goes back to Pending; Honorable Mention / Best in Category are never touched.
  async function confirmAwardGroups(groups, mode = "confirm") {
    const sid = currentSchool?.id;
    if (!sid || !groups.length || awardsBusy) return;
    if (resultsFinalized) { setAwardsMsg({ ok: false, text: "Results are finalized — reopen them in the Validation tab to change awards." }); return; }
    const now = new Date().toISOString();
    const rows = [];
    groups.forEach(g => {
      const computed = mode === "confirm" ? placesOf(g.projects) : new Map();
      g.projects.forEach(p => {
        const cur = finalDecisions[p.id];
        if (computed.has(p.id)) {
          rows.push({ school_id: sid, project_id: p.id, award: PLACE_AWARDS[computed.get(p.id)],
            admin_notes: cur?.adminNotes || "", finalized: true, finalized_at: now });
        } else if (PLACE_AWARDS.includes(cur?.award)) {
          rows.push({ school_id: sid, project_id: p.id, award: "Pending",
            admin_notes: cur?.adminNotes || "", finalized: false, finalized_at: null });
        }
      });
    });
    if (!rows.length) { setAwardsMsg({ ok: true, text: "Nothing to change." }); return; }
    setAwardsBusy(true); setAwardsMsg(null);
    const { error } = await supabase.from("final_decisions").upsert(rows, { onConflict: "school_id,project_id" });
    setAwardsBusy(false);
    if (error) {
      setAwardsMsg({ ok: false, text: `The awards were NOT saved — ${error.message}. Nothing changed; check your connection and try again.` });
      addItLog("ERROR","ADMIN","AWARDS_CONFIRM_FAILED","Could not save confirmed awards",{ groups: groups.length, rows: rows.length, mode, error: errInfo(error) });
      return;
    }
    setFinalDecisions(prev => {
      const next = { ...prev };
      rows.forEach(r => { next[r.project_id] = { award: r.award, adminNotes: r.admin_notes, finalized: r.finalized, finalizedAt: r.finalized ? Date.now() : null }; });
      return next;
    });
    const placed = rows.filter(r => r.finalized).length;
    const names = groups.map(g => g.label).join(", ");
    setAwardsMsg({ ok: true, text: mode === "confirm"
      ? `Confirmed ${placed} place award${placed !== 1 ? "s" : ""} in ${groups.length} group${groups.length !== 1 ? "s" : ""}.`
      : `Cleared the place awards of ${names}.` });
    addLog(mode === "confirm" ? `Admin confirmed the places for ${names}` : `Admin cleared the confirmed places for ${names}`);
    addItLog("INFO","ADMIN", mode === "confirm" ? "AWARDS_CONFIRMED" : "AWARDS_CLEARED",
      mode === "confirm" ? "Admin confirmed computed places" : "Admin cleared confirmed places",
      { groups: groups.length, awards: placed, cleared: rows.length - placed });
  }
  // `report` shows a refusal where the admin pressed the control (Setup, or the Awards tab —
  // 2026-11-16). Returns "" on success (or nothing to change), else the message shown.
  async function updateDeptAwardGrouping(deptId, value, report = setSetupErr) {
    const dept = departments.find(d => d.id === deptId);
    if (!dept || (value !== "category" && value !== "department") || dept.award_grouping === value) return "";
    report("");
    // F7d (N6): confirmed places belong to projects, not to groups. Regrouping with places saved
    // carried them into the new groups — per category → per department gave one department six
    // 1sts on the public podium. Clear them first; never after results are finalized.
    if (resultsFinalized) {
      const msg = `Results are finalized — reopen them (Validation tab) before changing how "${dept.name}" awards places.`;
      report(msg);
      return msg;
    }
    const placedHere = projects.filter(p => (p.department_id || null) === deptId
      && finalDecisions[p.id]?.finalized && PLACE_AWARDS.includes(finalDecisions[p.id].award));
    if (placedHere.length) {
      const msg = `"${dept.name}" already has ${placedHere.length} confirmed place${placedHere.length !== 1 ? "s" : ""}. Clear them on the Awards tab first, then change how it awards places — otherwise they would land in the wrong groups.`;
      report(msg);
      return msg;
    }
    // Per category has no "Best in Category" (the category's 1st is that). A saved one would keep
    // the project out of 1st–3rd in its own category, so it must be changed first.
    const bestHere = value === "category" ? projects.filter(p => (p.department_id || null) === deptId
      && finalDecisions[p.id]?.finalized && finalDecisions[p.id].award === "Best in Category") : [];
    if (bestHere.length) {
      const msg = `"${dept.name}" has ${bestHere.length} project${bestHere.length !== 1 ? "s" : ""} with a saved "Best in Category" (#${bestHere.map(p => p.num).join(", #")}). Per category has no such award — its 1st place is the best in the category. Change ${bestHere.length !== 1 ? "those awards" : "that award"} in Validation first (Pending or Honorable Mention), then switch.`;
      report(msg);
      return msg;
    }
    const { data, error } = await supabase.from("departments").update({ award_grouping: value })
      .eq("school_id", currentSchool.id).eq("id", deptId).select("id");
    if (error || !data?.length) {
      const missing = MISSING_COL(error);
      const msg = missing
        ? "Awarding by category needs database update 2026-10f, which has not been run. Nothing was changed."
        : `Could not change how "${dept.name}" awards places: ${error?.message || "nothing was saved"}`;
      report(msg);
      addItLog(missing ? "WARN" : "ERROR","DB", missing ? "AWARD_GROUPING_COL_MISSING" : "AWARD_GROUPING_FAILED",
        "A department's award grouping could not be written", { dept: dept.name, value, error: error?.message || "0 rows" });
      return msg;
    }
    setDepartments(prev => prev.map(d => d.id === deptId ? { ...d, award_grouping: value } : d));
    addLog(`Admin set ${dept.name} to award places ${value === "category" ? "per category" : "per department"}`);
    addItLog("INFO","ADMIN","AWARD_GROUPING_SET","Admin changed how a department awards places",{ dept: dept.name, value });
    return "";
  }
  // Awards tab (2026-11-16): change one department, or every scored department at once. One
  // write per department, in order; a refused department (confirmed places, finalized) is named
  // and the others still change. Nothing here touches a score or an award.
  async function setAwardGroupingFromAwards(deptIds, value) {
    if (awardsBusy) return;
    setAwardsMsg(null);
    const targets = departments.filter(d => d.id && deptIds.includes(d.id) && d.scoring_mode !== "feedback" && (d.award_grouping || "department") !== value);
    if (!targets.length) { setAwardsMsg({ ok: true, text: "Nothing to change." }); return; }
    setAwardsBusy(true);
    const refused = [];
    for (const d of targets) {
      const msg = await updateDeptAwardGrouping(d.id, value, () => {});
      if (msg) refused.push(msg);
    }
    setAwardsBusy(false);
    const changed = targets.length - refused.length;
    const how = value === "category" ? "per category" : "per department";
    setAwardsMsg(refused.length
      ? { ok: false, text: `${changed ? `${changed} department${changed !== 1 ? "s" : ""} changed to places ${how}. ` : ""}Not changed: ${refused.join(" ")}` }
      : { ok: true, text: `${targets.map(d => d.name).join(", ")} now award${targets.length === 1 ? "s" : ""} places ${how}.` });
  }
  // Every place in one department, across its groups (leaderboard).
  function deptPlaces(deptId) {
    const m = new Map();
    awardGroups().filter(g => g.deptId === (deptId || null)).forEach(g => groupPlaces(g.projects).forEach((v, k) => m.set(k, v)));
    return m;
  }
  function minPlaceText() {
    const maxima = [...new Set(scoredProjects().map(p => projectMax(p)))].sort((a, b) => b - a);
    if (!maxima.length) return `${minPlacePct}%`;
    return `${minPlacePct}% (${maxima.map(m => `${+(m * minPlacePct / 100).toFixed(1)} of ${m}`).join(" · ")})`;
  }

  async function saveMinPlacePct() {
    const sid = currentSchool?.id;
    if (!sid) return;
    const raw = String(minPlaceDraft ?? "").trim();
    if (!/^\d{1,2}$/.test(raw || "0")) {
      setMinPlaceMsg({ ok: false, text: "Enter a whole number from 0 to 99." });
      return;
    }
    const value = Math.max(0, Math.min(99, parseInt(raw || "0", 10)));
    const { error } = await supabase.from("app_settings").upsert({ school_id: sid, key: "min_place_pct", value: String(value) });
    if (error) {
      setMinPlaceMsg({ ok: false, text: `NOT saved — ${error.message}` });
      addItLog("ERROR","ADMIN","MIN_PLACE_SAVE_FAILED","The minimum score to place could not be saved",{ error: error.message });
      return;
    }
    setMinPlacePct(value);
    setMinPlaceDraft(null);
    setMinPlaceMsg({ ok: true, text: value > 0
      ? `Saved — a project must average at least ${value}% of its own maximum to take 1st, 2nd or 3rd.`
      : "Saved — every project can place again, however low its score." });
    addLog(`Admin set the minimum score to place to ${value > 0 ? `${value}%` : "off"}`);
    addItLog("INFO","ADMIN","MIN_PLACE_SET","Minimum score to place changed",{ pct: value });
  }

  // ── School branding (Setup → School branding, migration 2026-10l) ──
  // Public URL of a branding path — ONLY for the school on screen. "builtin:" paths resolve to
  // the bundled file for the one school they were made for; storage paths must sit in this
  // school's own folder. Anything else → null → the neutral monogram.
  function brandingUrl(path) {
    const school = currentSchool;
    if (!path || !school || branding.schoolId !== school.id) return null;
    if (path.startsWith("builtin:")) {
      const l = LEGACY_LOGOS[school.id];
      return l && l.slug === school.slug && l.path === path ? l.src : null;
    }
    if (!path.startsWith(`${school.id}/`)) return null;
    return supabase.storage.from(BRANDING_BUCKET).getPublicUrl(path).data.publicUrl;
  }
  function brandErrText(err) {
    const m = `${err?.code || ""} ${err?.statusCode || ""} ${err?.error || ""} ${err?.message || err || ""}`;
    if (err?.code === "P0001" && !/Not authorised/i.test(m)) return err.message;   // written for the admin
    if (/bucket not found|set_school_branding|PGRST202|42883|school_branding/i.test(m))
      return "Branding is not set up on the server yet — run migration 2026-10l in Supabase.";
    if (/row-level security|unauthori[sz]ed|Not authorised|\b403\b|JWT/i.test(m))
      return "Not allowed — sign in again as this school's admin, on this school's own address.";
    if (/too large|\b413\b|maximum allowed size|exceeded/i.test(m)) return "The image is too large for the server (2 MB). Pick a smaller image.";
    if (/mime|\b415\b/i.test(m)) return "That image type is not accepted. Use PNG, JPG or WebP.";
    if (/failed to fetch|networkerror|network|load failed/i.test(m)) return "No connection to the server.";
    return String(err?.message || err || "Unknown error").slice(0, 160);
  }
  function applyBrandRow(sid, row) {
    setBranding({ schoolId: sid, logoPath: row?.logo_path || null, posterPath: row?.poster_path || null,
      posterAlt: row?.poster_alt || "", missing: false });
  }
  function dropBrandDraft() {
    if (brandUrlRef.current) URL.revokeObjectURL(brandUrlRef.current);
    brandUrlRef.current = null;
    setBrandDraft(null);
    setPosterAltDraft(null);
  }
  // Delete a file the school no longer uses. Best effort: if it fails the file is merely
  // orphaned (never shown — the row no longer points at it), so it is logged, not shown.
  async function removeBrandFile(sid, path, kind) {
    if (!path || !path.startsWith(`${sid}/`)) return;   // "builtin:…" files ship with the app
    const { error } = await supabase.storage.from(BRANDING_BUCKET).remove([path]);
    if (error) addItLog("WARN","ADMIN","BRANDING_OLD_FILE_NOT_REMOVED",
      "A replaced branding image could not be deleted from storage (it is no longer shown).",
      { kind, error: String(error.message || error).slice(0, 200) });
  }
  async function pickBrandFile(kind, file) {
    setBrandMsg(null); setBrandConfirm("");
    if (!file) return;
    const prepared = await prepareBrandImage(file, kind);
    if (prepared.error) { setBrandMsg({ kind, ok: false, text: prepared.error }); return; }
    const altBefore = kind === "poster" ? (branding.posterAlt || "") : null;
    dropBrandDraft();
    const url = URL.createObjectURL(prepared.blob);
    brandUrlRef.current = url;
    setBrandDraft({ kind, ...prepared, url, inBytes: file.size });
    if (kind === "poster") setPosterAltDraft(altBefore);
  }
  function brandFail(kind, stage, err) {
    setBrandBusy("");
    setBrandMsg({ kind, ok: false, text: `NOT saved — ${brandErrText(err)}` });
    addItLog("ERROR","ADMIN","BRANDING_SAVE_FAILED", `School ${kind} could not be saved (${stage})`,
      { kind, stage, error: String(err?.message || err).slice(0, 200), online: navigator.onLine });
  }
  // Upload the new file under a NEW name, point the school at it, then delete the old one.
  // If pointing at it fails, the upload is deleted again — no orphan, nothing changes on screen.
  async function saveBrandDraft() {
    const d = brandDraft, sid = currentSchool?.id;
    if (!d || !sid || brandBusy) return;
    const alt = (posterAltDraft ?? "").trim();
    if (d.kind === "poster" && alt.length < 3) {
      setBrandMsg({ kind: "poster", ok: false, text: "Describe the poster in a few words first — screen readers read it out." });
      return;
    }
    setBrandBusy(d.kind); setBrandMsg(null);
    const path = `${sid}/${d.kind}-${newUuid().replace(/-/g, "").slice(0, 20)}.${BRAND_EXT[d.type]}`;
    const bucket = supabase.storage.from(BRANDING_BUCKET);
    try {
      const up = await bucket.upload(path, d.blob, { cacheControl: "31536000", upsert: false, contentType: d.type });
      if (up.error) { brandFail(d.kind, "upload", up.error); return; }
      const { data: row, error } = await supabase.rpc("set_school_branding",
        { p_school_id: sid, p_kind: d.kind, p_path: path, p_alt: d.kind === "poster" ? alt : null });
      if (error) {
        await bucket.remove([path]);
        brandFail(d.kind, "save", error);
        return;
      }
      applyBrandRow(sid, row);
      dropBrandDraft();
      setBrandBusy("");
      setBrandMsg({ kind: d.kind, ok: true, text: d.kind === "logo" ? "Logo saved." : "Poster saved." });
      addLog(`🎨 Admin ${row?.old_path ? "replaced" : "added"} the school ${d.kind}`);
      addItLog("INFO","ADMIN","BRANDING_UPDATED", `School ${d.kind} saved`,
        { kind: d.kind, bytes: d.blob.size, width: d.width, height: d.height, type: d.type, replaced: !!row?.old_path });
      await removeBrandFile(sid, row?.old_path, d.kind);
    } catch (e) {
      brandFail(d.kind, "network", e);
    }
  }
  async function removeBrand(kind) {
    const sid = currentSchool?.id;
    if (!sid || brandBusy) return;
    setBrandBusy(kind); setBrandMsg(null); setBrandConfirm("");
    try {
      const { data: row, error } = await supabase.rpc("set_school_branding", { p_school_id: sid, p_kind: kind, p_path: null, p_alt: null });
      if (error) { brandFail(kind, "remove", error); return; }
      applyBrandRow(sid, row);
      setBrandBusy("");
      setBrandMsg({ kind, ok: true, text: kind === "logo"
        ? "Logo removed — your pages now show your school's initials." : "Poster removed." });
      addLog(`🎨 Admin removed the school ${kind}`);
      addItLog("INFO","ADMIN","BRANDING_REMOVED", `School ${kind} removed`, { kind });
      await removeBrandFile(sid, row?.old_path, kind);
    } catch (e) {
      brandFail(kind, "network", e);
    }
  }
  async function savePosterAlt() {
    const sid = currentSchool?.id;
    const alt = (posterAltDraft ?? "").trim();
    if (!sid || brandBusy) return;
    if (alt.length < 3) { setBrandMsg({ kind: "poster", ok: false, text: "Describe the poster in a few words." }); return; }
    setBrandBusy("poster"); setBrandMsg(null);
    try {
      const { data: row, error } = await supabase.rpc("set_school_branding", { p_school_id: sid, p_kind: "poster_alt", p_path: null, p_alt: alt });
      if (error) { brandFail("poster", "description", error); return; }
      applyBrandRow(sid, row);
      setPosterAltDraft(null);
      setBrandBusy("");
      setBrandMsg({ kind: "poster", ok: true, text: "Description saved." });
      addItLog("INFO","ADMIN","BRANDING_UPDATED", "Poster description saved", { kind: "poster_alt", length: alt.length });
    } catch (e) {
      brandFail("poster", "network", e);
    }
  }

  function handleCopy() {
    navigator.clipboard.writeText(shareUrl()).catch(()=>{});
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  }

  async function loadScoreBackups(sid) {
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    const { data, error } = await supabase.from("score_backups").select("id, label, created_at").eq("school_id", schoolId).order("created_at", { ascending: false });
    noteLoadError("score_backups", error, schoolId);
    if (data) setScoreBackups(data);
  }

  async function saveScoreBackup() {
    setSavingBackup(true);
    setBackupSaved(false);
    const entries = [];
    for (const judge of judges) {
      for (const pid of judge.projects) {
        const sc = scores[`${judge.id}_${pid}`];
        if (!sc) continue;
        const proj = projects.find(p => p.id === pid);
        entries.push({
          judgeId:   judge.id,
          judgeAlias: judge.alias,
          department: departments.find(d => d.id === proj?.department_id)?.name || "Unassigned",
          projectId:  pid,
          projectNum: proj?.num ?? "",
          projectTitle: proj?.title ?? "",
          category:   proj?.cat ?? "",
          grade:      proj?.grade ?? "",
          // v2 stores every criterion under `criteria` — copy the whole object so the
          // snapshot survives rubric changes and can be restored criterion-by-criterion.
          criteria:   { ...(sc.criteria || {}) },
          total:        getTotal(sc, proj),
          rubricName:   rubricRowFor(proj?.department_id)?.name || "",
          notes:        sc.notes || "",
          feedback:     { ...(sc.feedback || {}) },
          safetyConcern: sc.safety === true,
          submittedAt:  sc.time ? new Date(sc.time).toISOString() : "",
        });
      }
    }
    const snapshot = {
      generatedAt:   new Date().toISOString(),
      judgeCount:    judges.length,
      projectCount:  projects.length,
      scoreCount:    entries.length,
      // Snapshot the rubrics too, so an old backup can still be rendered correctly after
      // the school edits them. `rubric` (the default) keeps pre-2026-10j readers working.
      rubric:   defaultRubricRow()?.criteria || DEFAULT_RUBRIC,
      rubrics:  rubrics.map(r => ({ id: r.id, name: r.name, criteria: r.criteria, is_active: r.is_active })),
      deptRubrics: Object.fromEntries(departments.filter(d => d.id).map(d => [d.id, rubricRowFor(d.id)?.id || null])),
      entries,
    };
    const label = `Backup — ${new Date().toLocaleString()}`;
    const { data, error } = await supabase.from("score_backups").insert({ school_id: currentSchool.id, label, snapshot }).select("id, label, created_at").single();
    if (!error && data) {
      setScoreBackups(prev => [data, ...prev]);
      addLog(`Admin saved score backup (${entries.length} entries)`);
      addItLog("INFO","ADMIN","SCORE_BACKUP_SAVED","Admin saved score backup to database",{ entryCount: entries.length, label });
      setBackupSaved(true);
      setTimeout(() => setBackupSaved(false), 3000);
    }
    setSavingBackup(false);
  }

  async function loadRegLinks() {
    if (!currentSchool?.id) return;
    const { data } = await supabase.from("registration_links").select("*").eq("school_id", currentSchool.id).order("created_at", { ascending: false });
    if (data) setRegLinks(data);
  }
  async function loadRegSubmissions() {
    if (!currentSchool?.id) return;
    const { data } = await supabase.from("registration_submissions")
      .select("id, reg_number, student_name, project_title, category, division, submitted_at, project_id, group_members, advisor_name")
      .eq("school_id", currentSchool.id)
      .order("submitted_at", { ascending: false });
    if (data) setRegSubmissions(data);
  }

  async function exportRegCSV() {
    if (!currentSchool?.id) return;
    const { data } = await supabase.from("registration_submissions")
      .select("*").eq("school_id", currentSchool.id).order("submitted_at", { ascending: true });
    if (!data || data.length === 0) return;
    const esc = csvCell;
    const headers = [
      "Reg #","Student Name","Grade Level","Division","School Name",
      "Student Email","Contact Number","Project Title","Category","Project Type",
      "Group Members","Advisor Name","Advisor Email","School Department",
      "Description","Research Question","Hypothesis",
      "Needs Electricity","Special Equipment","Has Trifold",
      "Is Original Work","Agrees to Rules","Guardian Name","Guardian Signature",
      "Submitted At"
    ];
    const rows = data.map(s => [
      s.reg_number, s.student_name, s.grade_level, s.division, s.school_name,
      s.student_email, s.contact_number, s.project_title, s.category, s.project_type,
      Array.isArray(s.group_members) ? s.group_members.join("; ") : (s.group_members || ""),
      s.advisor_name, s.advisor_email, s.school_department,
      s.description, s.research_question, s.hypothesis,
      s.needs_electricity ? "Yes" : "No",
      s.special_equipment, s.has_trifold ? "Yes" : "No",
      s.is_original_work ? "Yes" : "No", s.agrees_to_rules ? "Yes" : "No",
      s.guardian_name, s.guardian_signature,
      s.submitted_at ? new Date(s.submitted_at).toLocaleString() : ""
    ].map(esc).join(","));
    const csv = [headers.map(csvCell).join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `registrations_${new Date().toISOString().slice(0,10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    addLog("Admin exported registration submissions as CSV.");
  }

  function exportJudgeScoresCSV() {
    // Columns are every criterion of every rubric a scored department uses (2026-10j:
    // departments can use different rubrics). A row leaves other rubrics' columns empty.
    const cols = unionCriteria(departments.filter(d => d.id && d.scoring_mode !== "feedback").map(d => rubricFor(d.id)));
    const header = [
      "Judge","Department","Code","Project #","Project Title","Category","Grade","Rubric",
      ...cols.map(r => `${r.label} (${r.max})`),
      // "Ratings" = the paper form's own total on a ×2.5 rubric (elementary: Total = Ratings × 2.5).
      "Total","Out of","Ratings","Ratings out of","Notes","Strength","Next step","Safety concern","Submitted"
    ];
    const rows = [header.map(csvCell)];
    for (const judge of [...judges].sort((a,b) => a.alias.localeCompare(b.alias))) {
      for (const proj of [...projects].sort((a,b) => (a.num||"").localeCompare(b.num||""))) {
        // The project's department — a shared judge (2026-10h) scores in several.
        const deptName = departments.find(d => d.id === proj.department_id)?.name || "Unassigned";
        const sc = scores[`${judge.id}_${proj.id}`];
        if (!sc) continue;
        rows.push([
          judge.alias,
          deptName,
          projectCode(proj),
          proj.num,
          proj.title || "",
          proj.cat,
          proj.grade,
          isFeedbackProject(proj) ? "Comments only" : (rubricRowFor(proj.department_id)?.name || ""),
          ...cols.map(r => projRubric(proj).some(c => c.id === r.id) ? critVal(sc, r.id) : ""),
          isFeedbackProject(proj) ? "" : getTotal(sc, proj),
          isFeedbackProject(proj) ? "" : projectMax(proj),
          ...(() => {
            const f = isFeedbackProject(proj) ? 0 : Number(rubricSettings(projRubric(proj)).factor) || 0;
            return f ? [ratingOf({ factor: f }, getTotal(sc, proj)), ratingOf({ factor: f }, projectMax(proj))] : ["", ""];
          })(),
          sc.notes || "",
          sc.feedback?.strength || "",
          sc.feedback?.next_step || "",
          sc.safety ? "YES" : "",
          sc.time ? new Date(sc.time).toISOString() : "",
        ].map(csvCell));
      }
    }
    const csv = rows.map(r => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `judge-scores-${Date.now()}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  function downloadBackupCSV(backup) {
    const entries = backup?.snapshot?.entries;
    if (!entries?.length) return;
    // Prefer the rubrics captured inside the backup (all of them since 2026-10j, the one
    // default before that); fall back to the live default for the oldest snapshots.
    const snapRubric = backup?.snapshot?.rubrics?.length
      ? unionCriteria(backup.snapshot.rubrics.map(r => r.criteria))
      : backup?.snapshot?.rubric?.length ? backup.snapshot.rubric : (defaultRubricRow()?.criteria || DEFAULT_RUBRIC);
    const header = [
      "Judge","Department","Project #","Project Title","Category","Grade","Rubric",
      ...snapRubric.map(r => `${r.label} (${r.max})`),
      "Total","Notes","Strength","Next step","Safety concern","Submitted"
    ];
    const rows = [header.map(csvCell), ...entries.map(e => [
      e.judgeAlias,
      e.department || "",
      e.projectNum,
      e.projectTitle || "",
      e.category, e.grade,
      e.rubricName || "",
      // critVal handles both v2 ({criteria:{...}}) and legacy flat-field entries.
      ...snapRubric.map(r => critVal(e, r.id) ?? ""),
      e.total,
      e.notes || "",
      e.feedback?.strength || "",       // absent in backups taken before 2026-10-21
      e.feedback?.next_step || "",
      e.safetyConcern ? "YES" : "",
      e.submittedAt,
    ].map(csvCell))];
    const csv = rows.map(r => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `score-backup-${backup.id?.slice(0,8)}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  // ── Awards list (Phase 3) — for the ceremony. ADMIN ONLY: it carries student and teacher names
  // (from project_private), so it is built in the admin's browser and never published.
  // One block per award group: everyone with a place, a special award or a ribbon, place order first.
  function awardsListRows() {
    return awardGroups().map(g => {
      const places = groupPlaces(g.projects);
      const confirmed = confirmedPlaces(g.projects).size > 0;
      const rows = g.projects
        .filter(p => p.avg !== null && (places.has(p.id) || ribbonOf(p) ||
          (finalDecisions[p.id]?.finalized && !["No Award", "Pending"].includes(finalDecisions[p.id].award))))
        .map(p => {
          const d = finalDecisions[p.id];
          const other = d?.finalized && !PLACE_AWARDS.includes(d.award) && !["No Award", "Pending"].includes(d.award) ? d.award : "";
          return { p, place: places.has(p.id) ? places.get(p.id) : null, ribbon: ribbonOf(p) || "", other };
        })
        .sort((a, b) => (a.place ?? 9) - (b.place ?? 9));
      return { g, confirmed, rows };
    }).filter(x => x.rows.length);
  }
  function printAwardsList() {
    const school = escHtml(currentSchool?.name || "");
    const body = awardsListRows().map(({ g, confirmed, rows }) => `
      <h2 style="font-size:1.05rem;color:#1e3a5f;margin:1.2rem 0 .3rem">${escHtml(g.label)}${confirmed ? "" : ' <span style="color:#b45309;font-size:.75rem">— computed, not confirmed yet</span>'}</h2>
      <table><tr><th>Place</th><th>Code</th><th>Project</th><th>Students</th><th>Teacher</th><th>Score</th><th>Ribbon / award</th></tr>
      ${rows.map(r => `<tr><td style="white-space:nowrap"><b>${r.place !== null ? `${MEDALS[r.place]} ${PLACE_AWARDS[r.place]}` : ""}</b></td>
        <td class="code">${escHtml(projectCode(r.p))}</td><td>${escHtml(r.p.title)}</td>
        <td>${escHtml(membersText(r.p.group_members))}</td><td>${escHtml(r.p.advisor_name || "")}</td>
        <td style="white-space:nowrap">${escHtml(r.p.avg)} / ${projectMax(r.p)}</td>
        <td>${escHtml([r.ribbon, r.other].filter(Boolean).join(" · "))}</td></tr>`).join("")}
      </table>`).join("");
    schedPrintWindow(`Awards — ${currentSchool?.name || ""}`,
      `<h1>${school} — Awards</h1><div class="sub">SY ${escHtml(syText)} · ${escHtml(fmtFull(nowTick))}</div>${body || "<p>No scored projects yet.</p>"}`);
    addItLog("INFO","ADMIN","AWARDS_LIST_PRINTED","Admin opened the awards list printout",{ groups: awardGroups().length });
  }
  function exportAwardsCSV() {
    const rows = [["Department","Award group","Place","Code","Project #","Title","Category","Students","Teacher","Avg Score","Out of","Ribbon","Other award","Confirmed"].map(csvCell)];
    awardsListRows().forEach(({ g, confirmed, rows: list }) => list.forEach(r => rows.push([
      g.deptName, g.cat === null ? "Whole department" : (g.cat || "No category"),
      r.place !== null ? PLACE_AWARDS[r.place] : "", projectCode(r.p), r.p.num, r.p.title, r.p.cat,
      membersText(r.p.group_members), r.p.advisor_name || "", r.p.avg, projectMax(r.p), r.ribbon, r.other,
      confirmed ? "Yes" : "No — computed",
    ].map(csvCell))));
    const blob = new Blob([rows.map(r => r.join(",")).join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "awards-list.csv"; a.click();
    URL.revokeObjectURL(url);
    addItLog("INFO","ADMIN","AWARDS_CSV_EXPORTED","Admin downloaded the awards list CSV",{ rows: rows.length - 1 });
  }

  function exportResultsCSV() {
    // Rank within each department — projects are only comparable inside their own dept.
    const rows = [
      ["Department","Award group","Rank","Code","Project #","Title","Category","Grade","Avg Score","Out of","Reviews","Place","Ribbon","Award"].map(csvCell),
    ];
    // One block per award group (Phase 3): Rank is the position inside the group, Place the medal.
    awardGroups().forEach(g => {
      const places = groupPlaces(g.projects);
      g.projects.forEach((p, i) => {
        const decision = finalDecisions[p.id];
        rows.push([
          g.deptName, g.cat === null ? "Whole department" : (g.cat || "No category"),
          i + 1, projectCode(p), p.num,
          p.title || "",
          p.cat, p.grade,
          p.avg ?? "",
          projectMax(p),
          p.revs,
          places.has(p.id) ? PLACE_AWARDS[places.get(p.id)] : isNoShow(p.id) ? "No-show" : "",
          ribbonOf(p) || "",
          decision?.finalized ? decision.award : "Pending"
        ].map(csvCell));
      });
    });
    const csv = rows.map(r => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "science-fair-results.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  // Helpers — optimistic local update + fire-and-forget DB write.
  // Realtime subscriptions handle cross-client sync.
  // ⚠️ A supabase-js query only runs when it is awaited or .then()-ed. Until 2026-10-05 these
  // two inserts had neither, so NO activity or IT log row was ever written in v2 — the audit
  // trail existed only in each browser's memory. Keep the .then().
  // The entry id is generated here so the realtime INSERT echo can be de-duplicated.
  function addLog(msg) {
    const id = newUuid();
    setLog(p => [{ id, time: Date.now(), msg }, ...p]);
    if (!currentSchool?.id) return;
    supabase.from("activity_log").insert({ id, school_id: currentSchool.id, message: msg })
      .then(({ error }) => { if (error) console.warn("[activity_log] not saved:", error.message); });
  }

  // `sid` is only needed by callers that run outside a render with currentSchool set
  // (the mount effect, realtime status, window error listeners).
  function addItLog(level, module, event, detail, payload = {}, sid) {
    // Who / which build / which page load — so an entry explains itself in a pasted report.
    // logCtxRef is kept current by an effect: the mount effect and window listeners call this
    // from the FIRST render's closure, where judge / adminHere would still read as empty.
    const ctx = { build: APP_BUILD, session: SESSION_ID, ...logCtxRef.current,
      online: typeof navigator !== "undefined" ? navigator.onLine : null, app: isStandaloneApp() };
    const fullPayload = { ...payload, ctx };
    const entry = { id: itId(), ts: Date.now(), level, module, event, detail, payload: fullPayload };
    setItLogs(p => [entry, ...p]);
    const schoolId = sid || currentSchool?.id;
    if (!schoolId) return;
    // created_at is left to the server (a tablet's clock can be wrong) — except for an entry that
    // has to wait in the outbox, which keeps the device's time and says so (ctx.delayed).
    const row = { school_id: schoolId, id: entry.id, level, module, event, detail, payload: fullPayload };
    // Never call addItLog from this callback — a failing insert would loop. A failed write goes
    // to the device outbox instead and is sent by flushItOutbox() once the device is online.
    supabase.from("it_logs").insert(row)
      .then(({ error }) => {
        if (!error) return;
        console.warn("[it_logs] not saved:", error.message);
        if (error.code === "23505") return;   // it did arrive; only the reply was lost
        writeItOutbox([...readItOutbox(), { ...row, created_at: new Date(entry.ts).toISOString(),
          payload: { ...fullPayload, ctx: { ...ctx, delayed: true } } }]);
      });
  }

  // Sends IT-log entries this device could not write earlier, with their original times.
  function flushItOutbox() {
    const rows = readItOutbox();
    if (!rows.length || (typeof navigator !== "undefined" && !navigator.onLine)) return;
    writeItOutbox([]);
    supabase.from("it_logs").insert(rows)
      .then(({ error }) => {
        // 23505 = some were already written (the earlier reply was lost) — drop the batch rather
        // than resend it forever. Anything else: keep them for the next attempt.
        if (error && error.code !== "23505") writeItOutbox([...rows, ...readItOutbox()]);
      });
  }
  // Log entries this device could not send earlier go out once it is online again.
  useEffect(() => {
    if (isOnline && !loading) flushItOutbox();
  }, [isOnline, loading]);

  function buildReport(logs) {
    const now = new Date().toISOString();
    const header = [
      "╔══════════════════════════════════════════════════════════════╗",
      "║        QRITIKO — IT DIAGNOSTIC REPORT                        ║",
      "╚══════════════════════════════════════════════════════════════╝",
      `Generated  : ${now}`,
      `School     : ${currentSchool?.name || "?"} — ${window.location.origin}/s/${currentSchool?.slug || "?"}`,
      `App build  : ${APP_BUILD}   (this admin screen; each entry's ctx.build says what THAT device ran)`,
      `Session    : ${SESSION_ID}   (this page load)`,
      `Filter     : level ${itFilter} · ${IT_RANGES.find(r => r.id === itRange)?.label || "all"}`,
      `Loaded     : newest ${itLogs.length} entr${itLogs.length === 1 ? "y" : "ies"}${itLogs.length >= IT_LOG_LOAD_MAX ? " (limit reached — older ones are in the database)" : ""}`,
      `Live conn. : ${realtime.status}   Online: ${navigator.onLine}`,
      "",
      "── SYSTEM STATE ──────────────────────────────────────────────",
      `Judges Registered : ${judges.length}`,
      `Projects          : ${projects.length}`,
      `Scores Submitted  : ${totalScored()} / ${possible()}`,
      `Completion        : ${Math.round((totalScored()/possible())*100)||0}%`,
      `Judging Locked    : ${locked}`,
      `Results Link Live : ${isLinkLive()}`,
      // The token IS the public results link — never put it in a report that gets pasted around.
      `Share Token       : ${shareToken ? "(set — hidden)" : "(none)"}`,
      `Deliberation      : ${deliberationOpen ? "Open" : "Closed"}`,
      `Delib Notes       : ${Object.keys(deliberationNotes).length}`,
      `Decisions         : ${Object.values(finalDecisions).filter(d => d.finalized).length} finalized / ${projects.length} total`,
      "",
      "── IT LOG ENTRIES ────────────────────────────────────────────",
    ].join("\n");

    const rows = logs.map(e =>
      `[${fmtISO(e.ts)}] [${e.level.padEnd(5)}] [${e.module.padEnd(6)}] ${e.event}\n` +
      `  → ${e.detail}\n` +
      `  PAYLOAD: ${JSON.stringify(e.payload)}`
    ).join("\n\n");

    const footer = [
      "",
      "── END OF REPORT ─────────────────────────────────────────────",
      `Total entries: ${logs.length}`,
    ].join("\n");

    return header + "\n\n" + rows + footer;
  }

  function buildSnapshot() {
    return [
      `SNAPSHOT @ ${new Date().toISOString()}`,
      `school       = "${currentSchool?.slug || "?"}"  build = "${APP_BUILD}"  session = "${SESSION_ID}"`,
      `realtime     = ${realtime.status}  online = ${isOnline}  this_device_queue = ${offlineQueue.length}`,
      `judges       = ${JSON.stringify(judges.map(j=>({id:j.id,alias:j.alias,projects:j.projects})))}`,
      `scores_count = ${totalScored()}`,
      `locked       = ${locked}`,
      `share_live   = ${isLinkLive()}`,
      `share_token  = ${shareToken ? "(set — hidden)" : "none"}`,
      `share_expiry = "${shareExpiry}"`,
      `anomalies    = ${JSON.stringify(getAnomalies())}`,
      `delib_open   = ${deliberationOpen}`,
      `delib_notes  = ${Object.keys(deliberationNotes).length}`,
      `decisions    = ${Object.keys(finalDecisions).length}`,
      `finalized    = ${Object.values(finalDecisions).filter(d => d.finalized).length}`,
    ].join("\n");
  }

  // The entries IT Logs shows: by level and by time window ("last 2 hours" is what a report
  // about something that just happened needs — not 1,000 entries going back days).
  function itLogsInView() {
    const hours = IT_RANGES.find(r => r.id === itRange)?.hours || 0;
    const since = hours ? nowTick - hours * 3600000 : 0;
    return itLogs.filter(e => (itFilter === "ALL" || e.level === itFilter) && e.ts >= since);
  }

  function handleCopyReport() {
    const logs = itLogsInView();
    navigator.clipboard.writeText(buildReport(logs)).catch(()=>{});
    setReportCopied(true); setTimeout(() => setReportCopied(false), 2500);
  }

  function handleCopySnapshot() {
    navigator.clipboard.writeText(buildSnapshot()).catch(()=>{});
    setSnapCopied(true); setTimeout(() => setSnapCopied(false), 2500);
  }

  function toggleItRow(id) {
    setItExpanded(p => ({ ...p, [id]: !p[id] }));
  }

  async function executeReset() {
    addItLog("WARN","ADMIN","FULL_RESET","Admin performed a full data reset of the application",{ judgesCleared:judges.length, scoresCleared:Object.keys(scores).length, delibNotesCleared:Object.keys(deliberationNotes).length, decisionsCleared:Object.keys(finalDecisions).length, timestamp:fmtISO(Date.now()) });
    // Delete all transient data. activity_log is intentionally excluded (security audit trail).
    const sid = currentSchool.id;
    const results = await Promise.all([
      supabase.from("scores").delete().eq("school_id", sid),
      supabase.from("judges").delete().eq("school_id", sid),
      supabase.from("share_links").delete().eq("school_id", sid),
      supabase.from("deliberation_notes").delete().eq("school_id", sid),
      supabase.from("final_decisions").delete().eq("school_id", sid),
      supabase.from("validations").delete().eq("school_id", sid),
      supabase.from("app_settings").update({ value: "false" }).eq("school_id", sid).eq("key", "locked"),
      supabase.from("app_settings").update({ value: "false" }).eq("school_id", sid).eq("key", "deliberation_open"),
      supabase.from("app_settings").upsert({ school_id: sid, key: "judge_transfer_allowances", value: "{}" }),
      supabase.from("app_settings").upsert({ school_id: sid, key: "results_finalized",         value: "false" }),
      supabase.from("app_settings").upsert({ school_id: sid, key: "deliberation_reason",       value: "" }),
      // Revoke the project-list share link too — it previously survived a reset
      // and kept serving the old roster.
      supabase.from("app_settings").upsert({ school_id: sid, key: "project_list_token",        value: "" }),
      // No-show marks are event-day state like the scores (rule 87) — a test run must not leave
      // a project hidden from the real judges.
      supabase.from("app_settings").upsert({ school_id: sid, key: "no_show_projects",          value: "{}" }),
    ]);
    // Rule 55. Until 2026-10-06 every one of those twelve results was discarded and the modal
    // said "All data has been cleared" regardless — an admin could believe the old judges and
    // scores were gone while they were still live. Deletes are idempotent, so a retry is safe.
    const failed = results.filter(r => r?.error);
    if (failed.length) {
      setResetPinErr(`${failed.length} of ${results.length} steps failed — NOTHING is guaranteed cleared. Check your connection and press Reset everything again.`);
      addItLog("ERROR","ADMIN","FULL_RESET_FAILED","Reset did NOT complete — some data may still be live",
        { failedSteps: failed.length, totalSteps: results.length,
          errors: [...new Set(failed.map(r => r.error.code || r.error.message))].slice(0, 5) });
      await Promise.all([loadJudges(sid), loadScores(sid), loadSettings(sid)]);
      return;
    }
    setJudges([]);
    setScores({});
    addLog("Admin performed a full data reset — activity log preserved for security review");
    setLocked(false);
    setShareEnabled(false);
    setShareToken("");
    setShareCreated(null);
    setShareExpiry("never");
    setShareTitle("");
    setProjListToken("");
    setNoShows({});
    setDeliberationNotes({});
    setFinalDecisions({});
    setDeliberationOpen(false);
    setDeliberationReason(null);
    setJudgeValidations({});
    setAdminValidation(null);
    setResultsFinalized(false);
    setTransferAllowances({});
    setAdminTab("overview");
    setResetDone(true);
    setTimeout(() => { setShowReset(false); setResetDone(false); setResetPin(""); setResetPinErr(""); }, 1800);
  }

  // PINs are 4–8 digits, so these check on Enter / button, never automatically at 4 digits
  // (until 2026-10-05 the boxes kept only 4 digits — a 5–8 digit PIN could never unlock).
  async function submitResetPin() {
    if (resetPin.length < 4) { setResetPinErr("Enter your 4–8 digit PIN."); return; }
    const ok = await verifyAdminPin(resetPin);
    if (ok.valid) { executeReset(); return; }
    setResetPinErr(ok.message || "Incorrect PIN.");
    addItLog("WARN","AUTH","RESET_PIN_FAILED","Reset attempted with wrong PIN",{});   // row has created_at
    setTimeout(() => setResetPin(""), 600);
  }
  async function submitItPin() {
    if (itPin.length < 4) { setItPinErr("Enter your 4–8 digit PIN."); return; }
    const ok = await verifyAdminPin(itPin);
    if (ok.valid) {
      setItUnlocked(true); setItPin("");
      addItLog("INFO","AUTH","IT_ACCESS_GRANTED","IT diagnostic logs accessed with correct PIN",{});
      return;
    }
    setItPinErr(ok.message || "Incorrect PIN. Try again.");
    addItLog("WARN","AUTH","IT_ACCESS_DENIED","IT diagnostic logs access attempt with wrong PIN",{});
    setTimeout(() => setItPin(""), 600);
  }

  async function handleToggleLock() {
    const next = !locked;
    setLockErr("");
    // Upsert (the row may be missing on an older school) and only flip the switch once the
    // database has it — otherwise the admin could see "Locked" while judges can still submit.
    const { error } = await supabase.from("app_settings")
      .upsert({ school_id: currentSchool.id, key: "locked", value: String(next) }, { onConflict: "school_id,key" });
    if (error) {
      setLockErr(next ? "Lock failed — retry" : "Unlock failed — retry");
      addItLog("ERROR","ADMIN","JUDGING_LOCK_FAILED","Could not change the judging lock",{ wanted: next, error: error.message });
      return;
    }
    setLocked(next);
    addLog(next ? "Admin locked judging" : "Admin unlocked judging");
    addItLog(next?"WARN":"INFO","ADMIN", next?"JUDGING_LOCKED":"JUDGING_UNLOCKED",
      next?"Admin locked judging — no more score submissions allowed":"Admin unlocked judging — submissions re-enabled",
      { lockedBy:"admin", timestamp:fmtISO(Date.now()) });
  }

  // Total of one score under ITS project's rubric (2026-10j: departments differ). Pass the
  // project (or its id); without one the default rubric is used.
  function getTotal(s, p) {
    const proj = typeof p === "string" ? projects.find(x => x.id === p) : p;
    const crit = s?.criteria || s || {};
    // Skip a criterion this project is exempt from — the SAME test projectMax() uses. Without
    // it the two disagree: score a grade-6 project out of 42, then correct its grade to 4, and
    // projectMax() drops to 36 while the stored `abstract` value keeps counting, so the project
    // shows 42.0 / 36 and ranks on a number it cannot reach (found in review, 2026-10-06).
    // The scoring form never collects `abstract` below grade 5, so this only ever affects a
    // project whose grade changed after it was scored.
    return projRubric(proj).reduce((t, r) => {
      if (r.id === "abstract" && proj && !requiresAbstract(proj)) return t;
      return t + (Number(crit[r.id]) || 0);
    }, 0);
  }

  function projAvg(pid) {
    const hits = Object.entries(scores).filter(([k]) => k.endsWith(`_${pid}`));
    if (!hits.length) return null;
    return (hits.reduce((s,[,v]) => s + getTotal(v, pid), 0) / hits.length).toFixed(1);
  }

  function rubAvg(pid, rid) {
    const hits = Object.entries(scores).filter(([k]) => k.endsWith(`_${pid}`));
    if (!hits.length) return null;
    return (hits.reduce((s,[,v]) => s + (v.criteria?.[rid] || 0), 0) / hits.length).toFixed(1);
  }

  // Points available for one project under its department's rubric — grades below 5
  // are exempt from the abstract (a no-op on rubrics that have none).
  function projectMax(proj) {
    return projRubric(proj).reduce((s, r) => {
      if (r.id === "abstract" && proj && !requiresAbstract(proj)) return s;
      return s + (Number(r.max) || 0);
    }, 0);
  }

  // Comment-only departments are excluded: they have no totals, so including them
  // would rank every one of their projects at 0 and bury the scored ones.
  function rankedProjects() {
    return scoredProjects()
      .map(p => ({ ...p, avg: projAvg(p.id), revs: Object.keys(scores).filter(k => k.endsWith(`_${p.id}`)).length }))
      .sort((a,b) => (Number(b.avg)||0) - (Number(a.avg)||0));
  }
  // Projects in a comment-only department, with the commendations they were given.
  // Order is by project number — there is no ranking and must never appear to be one.
  function participantsIn(deptId) {
    return projects
      .filter(p => (p.department_id || null) === (deptId || null))
      .sort((a,b) => String(a.num).localeCompare(String(b.num), undefined, { numeric: true }))
      .map(p => ({
        ...p,
        commendations: Object.entries(scores)
          .filter(([k]) => k.endsWith(`_${p.id}`))
          .map(([,s]) => s.commendation).filter(Boolean),
        reviews: Object.keys(scores).filter(k => k.endsWith(`_${p.id}`)).length,
      }));
  }

  // Ranked projects within a single department. Pass null for unassigned projects.
  // Projects are only comparable inside their own department — never rank across depts.
  function rankedProjectsIn(deptId) {
    return rankedProjects().filter(p => (p.department_id || null) === (deptId || null));
  }

  // ── No-show projects (rule 87) ──
  // The mark says "the team is not here": it skips every VISIT that has not been scored yet and
  // never touches a score. A judge who already scored the project keeps that score (and it counts
  // for that judge's progress); the project is ranked on whatever scores it got. Each judge's
  // skip depends only on THEIR OWN score, so an offline score arriving late, or a team that left
  // after one judge, can never drag the other judges back below 100 %.
  function projectReviewed(pid) { return Object.keys(scores).some(k => k.endsWith(`_${pid}`)); }
  function noShowMarked(pid) { return !!pid && Object.prototype.hasOwnProperty.call(noShows, pid); }
  function visitSkipped(judgeId, pid) { return noShowMarked(pid) && !scores[`${judgeId}_${pid}`]; }
  // The whole project: marked and nobody scored it — no average, labelled "No-show" in results.
  function isNoShow(pid) { return noShowMarked(pid) && !projectReviewed(pid); }

  function judgeComp(j) {
    // A skipped visit is not work left to do (rule 87) — it leaves the total, so the judge can
    // still reach 100 % and validate. A skipped visit has no score of this judge, so done is unchanged.
    const list = (j.projects || []).filter(pid => !visitSkipped(j.id, pid));
    const total = list.length;
    const done = list.filter(pid => scores[`${j.id}_${pid}`]).length;
    // Guard against 0 assigned projects (judge registered before projects were
    // added to their department) — 0/0 previously produced NaN%.
    return { done, total, pct: total === 0 ? 0 : Math.round((done/total)*100) };
  }

  function hasScored(pid) { return !!scores[`${judge?.id}_${pid}`]; }
  function totalScored()  { return Object.keys(scores).length; }
  function possible()     { return judges.reduce((s,j) => s + judgeComp(j).total, 0); }   // no-shows excluded (rule 87)
  function draftTotal() {
    const proj = projects.find(p => p.id === scoringPid);
    return projRubric(proj).reduce((s,r) => {
      if (r.id === "abstract" && proj && !requiresAbstract(proj)) return s;
      return s + (Number(draftSc[r.id])||0);
    }, 0);
  }
  function maxDraftScore() {
    const proj = projects.find(p => p.id === scoringPid);
    return projRubric(proj).reduce((s,r) => {
      if (r.id === "abstract" && proj && !requiresAbstract(proj)) return s;
      return s + r.max;
    }, 0);
  }
  // The criteria of the open project that have no rating yet (F13 / U2), in form order.
  function missingItems() {
    const proj = projects.find(p => p.id === scoringPid);
    if (!proj || isFeedbackProject(proj)) return [];
    return projRubric(proj).filter(r => !(r.id === "abstract" && !requiresAbstract(proj)) && draftSc[r.id] === undefined);
  }
  function allMoved() {
    const proj = projects.find(p => p.id === scoringPid);
    // Comment-only: there are no criteria to move. A commendation is what makes
    // the review complete (the comment itself stays optional).
    if (isFeedbackProject(proj)) return draftCommend.trim().length > 0;
    return projRubric(proj).every(r => {
      if (r.id === "abstract" && proj && !requiresAbstract(proj)) return true;
      return draftSc[r.id] !== undefined;
    });
  }
  function hasZeroScore() {
    const proj = projects.find(p => p.id === scoringPid);
    if (!proj || !requiresAbstract(proj)) return false;
    return projRubric(proj).some(r => draftSc[r.id] === 0);
  }

  // An outlier is a judge whose total sits more than ANOMALY_PCT of the project's
  // available points away from the project average.
  // This was a hardcoded "> 8 points" until 2026-10-06, which only made sense on the
  // 42-point default rubric (≈19%). On a 100-point rubric 8 points is 8% — ordinary
  // disagreement — so the Alerts tab would have flagged almost every judge. Rule 22:
  // never hardcode anything derived from the max score.
  const ANOMALY_PCT = 0.19;
  // One entry per project with an outlier: EVERY judge's total, so the admin sees the whole
  // spread rather than one name. With exactly two judges both are always equally far from the
  // average, so both get flagged — onlyTwo lets the screen say so instead of blaming either.
  function getOutlierGroups() {
    const out = [];
    // Comment-only departments have no totals to deviate from.
    scoredProjects().forEach(p => {
      const hits = Object.entries(scores).filter(([k]) => k.endsWith(`_${p.id}`));
      if (hits.length < 2) return;
      const max = projectMax(p);
      if (!max) return;
      const limit = max * ANOMALY_PCT;
      const rows = hits.map(([key, sc]) => {
        // Exact id match — startsWith() could pick the wrong judge if one id
        // happened to be a prefix of another.
        const judgeId = key.slice(0, key.lastIndexOf(`_${p.id}`));
        return { judgeId, alias: judges.find(j => j.id === judgeId)?.alias || "Unknown", total: getTotal(sc, p) };
      });
      const avg = rows.reduce((a, r) => a + r.total, 0) / rows.length;
      const marked = rows.map(r => ({ ...r, flagged: Math.abs(r.total - avg) > limit }))
        .sort((a, b) => b.total - a.total);
      if (!marked.some(r => r.flagged)) return;
      out.push({ p, code: projectCode(p), dept: departments.find(d => d.id === p.department_id)?.name || "No department",
        max, limit, avg, rows: marked, onlyTwo: rows.length === 2 });
    });
    return out;
  }
  // Flat list (one entry per flagged judge) — the nav badge and the IT snapshot use this.
  function getAnomalies() {
    return getOutlierGroups().flatMap(g => g.rows.filter(r => r.flagged).map(r =>
      ({ project: g.p.title, judge: r.alias, score: r.total, avg: g.avg.toFixed(1), max: g.max })));
  }

  // ── EVENT HEALTH (Alerts tab) ──
  // Everything an organiser needs to spot on event day, computed from data the admin screen
  // already holds. Time comes from nowTick (refreshed every 30 s), never Date.now() in render.
  const IDLE_MIN = 20;              // a signed-in judge with work left and no score for this long
  const STUCK_WINDOW_H = 12;        // device-queue reports older than this are ignored
  function eventHealth() {
    const now = nowTick;
    const deptIds = new Set(departments.map(d => d.id).filter(Boolean));
    const projIn = (id) => projects.filter(p => p.department_id === id);
    const reviewed = (pid) => Object.keys(scores).some(k => k.endsWith(`_${pid}`));

    // Coverage — projects nobody will score, departments nobody is judging, short panels.
    const noDept = projects.filter(p => !p.department_id || !deptIds.has(p.department_id));
    const deptsNoJudge = departments.filter(d => d.id && projIn(d.id).length
      && !judges.some(j => judgeDeptIds(j).includes(d.id)));
    // Panels do not apply while a judging schedule decides the visits (2026-10p).
    const panelShort = scheduleActive() ? [] : departments.map(d => {
      const pi = d.id ? panelInfo(d) : null;
      return pi && pi.short ? { d, short: pi.short, n: pi.n } : null;
    }).filter(Boolean);

    // Progress per department: reviews done out of reviews assigned.
    const progress = departments.filter(d => d.id && projIn(d.id).length).map(d => {
      const pids = new Set(projIn(d.id).map(p => p.id));
      let total = 0, done = 0;
      judges.forEach(j => (j.projects || []).forEach(pid => {
        if (!pids.has(pid) || visitSkipped(j.id, pid)) return;   // a skipped visit is no work left (rule 87)
        total += 1;
        if (scores[`${j.id}_${pid}`]) done += 1;
      }));
      return { d, total, done, pct: total ? Math.round(done / total * 100) : 0,
        projects: pids.size, unreviewed: [...pids].filter(pid => !reviewed(pid) && !isNoShow(pid)).length };
    });
    // No-show projects (rule 87). A marked project that HAS scores is "partly judged": its scores
    // count and the visits nobody made are skipped. Shown for information (Undo if the team is back).
    const noShowList = projects.filter(p => noShowMarked(p.id));
    const noShowScored = noShowList.filter(p => reviewed(p.id));

    // Idle judges: signed in, work left, not validated, nothing scored for IDLE_MIN minutes.
    const idle = locked ? [] : judges.map(j => {
      const { done, total } = judgeComp(j);
      if (!total || done >= total || judgeValidations[j.id]) return null;
      const times = (j.projects || []).map(pid => scores[`${j.id}_${pid}`]?.time || 0);
      const last = Math.max(j.joinedAt || 0, ...times);
      const mins = Math.floor((now - last) / 60000);
      return mins >= IDLE_MIN ? { j, done, total, mins, startedScoring: times.some(Boolean) } : null;
    }).filter(Boolean).sort((a, b) => b.mins - a.mins);

    // Scores stuck on a device, as the devices themselves report it: every queue-related event
    // carries the device's queueLength afterwards, so the LATEST one per judge is the current
    // state. A device that is offline cannot report — it appears here once it is back online
    // but still cannot sync (its outbox sends the entries it wrote while offline).
    const QUEUE_EVENTS = new Set(["SCORE_QUEUED", "SCORE_SUBMITTED", "OFFLINE_SYNC_FAILED", "OFFLINE_QUEUE_FLUSHED"]);
    const byJudge = new Map();
    itLogs.filter(e => QUEUE_EVENTS.has(e.event) && now - e.ts < STUCK_WINDOW_H * 3600000)
      .sort((a, b) => a.ts - b.ts)
      .forEach(e => {
        const jid = e.payload?.judgeId || e.payload?.ctx?.judgeId;
        const q = e.payload?.queueLength;
        if (!jid || !Number.isInteger(q)) return;   // entries from builds before 2026-10-07 lack it
        const prev = byJudge.get(jid);
        const waiting = q > 0;
        byJudge.set(jid, { q, since: waiting ? (prev?.q > 0 ? prev.since : e.ts) : null,
          rejected: waiting && (e.event === "OFFLINE_SYNC_FAILED" || !!prev?.rejected), lastTs: e.ts });
      });
    const stuck = [...byJudge.entries()].filter(([, v]) => v.q > 0)
      .map(([jid, v]) => ({ ...v, alias: judges.find(j => j.id === jid)?.alias || null, mins: Math.floor((now - v.since) / 60000) }))
      .filter(x => x.alias).sort((a, b) => b.mins - a.mins);

    const recentErrors = itLogs.filter(e => e.level === "ERROR" && now - e.ts < 3600000);
    // Safety / rule concerns ticked by judges (the elementary form, 2026-10-21). Straight from
    // the scores, so they arrive live (realtime) and stay until that judge re-submits with "No".
    const safety = [];
    for (const [key, sc] of Object.entries(scores)) {
      if (!sc?.safety) continue;
      const p = projects.find(x => key.endsWith(`_${x.id}`));
      if (!p) continue;
      const judgeId = key.slice(0, key.lastIndexOf(`_${p.id}`));
      safety.push({ p, alias: judges.find(j => j.id === judgeId)?.alias || "A judge", time: sc.time || 0, fb: sc.feedback || {} });
    }
    safety.sort((a, b) => b.time - a.time);
    // With a judging schedule, a project nobody visits is scored by nobody (e.g. added after import).
    const notScheduled = scheduleActive() ? unscheduledProjects() : [];
    const problems = noDept.length + deptsNoJudge.length + panelShort.length + stuck.length + safety.length + notScheduled.length
      + (realtime.status === "down" ? 1 : 0) + (isOnline ? 0 : 1);
    return { noDept, deptsNoJudge, panelShort, progress, idle, stuck, recentErrors, safety, notScheduled, noShowList, noShowScored, problems };
  }

  // Deliberation helpers
  function getDelibNotesForProject(pid) {
    return Object.entries(deliberationNotes)
      .filter(([k]) => k.endsWith(`_${pid}`))
      .map(([k, v]) => {
        const judgeId = k.slice(0, k.lastIndexOf(`_${pid}`));
        const j = judges.find(jj => jj.id === judgeId);
        return { ...v, judgeAlias: j?.alias || "Unknown" };
      });
  }
  function getRecBreakdown(pid) {
    const notes = getDelibNotesForProject(pid);
    const counts = {};
    RECOMMENDATIONS.forEach(r => counts[r] = 0);
    notes.forEach(n => { if (counts[n.recommendation] !== undefined) counts[n.recommendation]++; });
    return counts;
  }
  function getFlagCount(pid) {
    return getDelibNotesForProject(pid).filter(n => n.flagged).length;
  }

  // Validation helpers
  function completedJudges() {
    // A judge with zero assigned projects has nothing to complete and must not
    // count as "done" — otherwise consensus could pass without any real scoring.
    return judges.filter(j => judgeComp(j).total > 0 && judgeComp(j).pct === 100);
  }
  // Ties only matter inside a department — two projects in different departments
  // sharing an average are not competing with each other.
  // Ties that can decide a medal, one entry per award group (Phase 3, 2026-10-21): a tie among
  // the projects at places 1–3 or across the 3rd/4th boundary. A tie further down decides nothing,
  // and before this it kept the amber deliberation alert on for no reason. Groups whose ties SHARE
  // the place (PreK & SPED form, rule 78) and groups the admin has already decided are skipped.
  // F7c: a group counts here while it has a medal tie that is NOT decided — before, any one
  // confirmed place took the whole group off this list (SF-13).
  function tieGroups() {
    return awardGroups().map(g => ({ ...g, tie: groupTie(g) })).filter(g => g.tie);
  }
  // EVERY medal-deciding tie in one group (F7c — it used to find only the first) → [{ place, tied }].
  function groupTies(g) {
    // Only a tie that decides a MEDAL is worth stopping the event for. Two projects level
    // below the minimum to place cannot take 1st/2nd/3rd from each other (rule 72).
    const el = g.projects.filter(p => p.avg !== null && placesEligible(p) && !heldOutOfPlaces(p));
    if (!el.length || tiesShare(el[0])) return [];
    // Callbacks only, no loop counters: a callback closing over a counter the loop reassigns
    // makes the React Compiler bail out of App (rule 37) — it did, in the first groupTie().
    const top = el.slice(0, 4);
    const levels = [...new Set(top.filter((p, i) => top.some((q, j) => j !== i && q.avg === p.avg)).map(p => p.avg))];
    return levels.map(level => ({ place: el.findIndex(p => p.avg === level), tied: el.filter(p => p.avg === level) }))
      .filter(t => t.place < 3);
  }
  // The latest time any score in these projects was submitted (ms). Score keys end with
  // `_${projectId}` — never split a key on "_" (rule 60).
  function lastScoreAt(projs) {
    return Math.max(0, ...projs.flatMap(p => Object.keys(scores).filter(k => k.endsWith(`_${p.id}`)).map(k => scores[k]?.time || 0)));
  }
  // A tie is DECIDED only when its projects (all but one — see below) have a saved award made AFTER
  // the group's scores last changed. Until 2026-11 any confirmed place made the whole group "decided": saving only
  // 1st hid a tie for 2nd (SF-13), and a tie that appeared after confirming read "Decided by
  // hand" (N7). Needs scores.submitted_at to move on every re-score (sent since F7c).
  // F7d refinement: ALL BUT ONE of the tied projects is enough — giving Alpha 1st out of an
  // Alpha/Beta tie for 1st decides it (Beta takes the next place, which groupPlaces() fills).
  function tieDecided(t, projs) {
    const since = lastScoreAt(projs);
    const fresh = t.tied.filter(p => { const d = finalDecisions[p.id]; return !!d?.finalized && (d.finalizedAt || 0) >= since; });
    return fresh.length >= t.tied.length - 1;
  }
  // The first medal-deciding tie in a group that is NOT decided yet → { place, tied } | null.
  function groupTie(g) {
    return groupTies(g).find(t => !tieDecided(t, g.projects)) || null;
  }
  function hasTie() { return tieGroups().length > 0; }
  function consensusReached() {
    const done = completedJudges();
    if (!done.length || !adminValidation?.approved) return false;
    return done.every(j => judgeValidations[j.id]?.approved === true);
  }
  // Judges whose validation is a CONCERN. Each one blocks Finalize until they revise it
  // (2026-10-07; it used to be advisory although the screen said judges "must approve").
  // A judge who has not validated at all does NOT block — a volunteer who leaves early must
  // never be able to stop the results being finalized.
  function openConcerns() {
    return judges.filter(j => judgeValidations[j.id]?.approved === false);
  }
  // Judges listed under "judge validations": everyone who finished, PLUS anyone with an open
  // concern who has not (F8 / N5) — that concern blocks Finalize, and its Clear concern button
  // used to be shown only for judges at 100%, so it could not be cleared at all.
  function valListJudges() {
    const done = completedJudges();
    return [...done, ...openConcerns().filter(j => !done.some(c => c.id === j.id))];
  }
  // Why Finalize is unavailable, or "" when it is allowed. Used by the button AND the handler.
  function finalizeBlocker() {
    if (!adminValidation?.approved) return "You must approve the results before finalizing.";
    if (deliberationOpen) return "Close deliberation before finalizing.";
    const c = openConcerns();
    if (c.length) return `${c.map(j => j.alias).join(", ")} raised a concern. Discuss it first — the judge can press Revise my validation and approve, or you can press Clear concern above.`;
    // F7d (N3): a tie that still decides a place used to be finalizable — the public podium then
    // ordered the tied projects by creation date, with nothing to show it was a tie.
    const ties = tieGroups();
    if (ties.length) return `A tie still decides a place in ${ties.map(g => `${g.label} (${PLACE_AWARDS[g.tie.place]})`).join(", ")}. Decide it first: open Deliberation and save an award for each tied project.`;
    return "";
  }
  // The admin's way out when the judge who raised a concern is no longer there: the
  // validation row is deleted (admins may, RLS 2026-10d), so the judge is back to Pending.
  async function clearJudgeConcern(j) {
    setDelibErr("");
    const { data, error } = await supabase.from("validations").delete()
      .eq("school_id", currentSchool.id).eq("judge_id", j.id).select("judge_id");
    if (error || !data?.length) {   // 0 rows is not success (rule 54)
      setDelibErr(`The concern from ${j.alias} was NOT cleared — the change could not be saved. Check your connection and try again.`);
      addItLog("ERROR","ADMIN","JUDGE_CONCERN_CLEAR_FAILED","Could not clear a judge's concern",
        { judgeId: j.id, alias: j.alias, error: error ? (error.code || error.message) : "0 rows deleted" });
      return;
    }
    setJudgeValidations(p => { const n = { ...p }; delete n[j.id]; return n; });
    addLog(`Admin cleared ${j.alias}'s concern (judge back to pending)`);
    addItLog("WARN","ADMIN","JUDGE_CONCERN_CLEARED","Admin cleared a judge's concern so results can be finalized",
      { judgeId: j.id, alias: j.alias });
  }
  function valProgress() {
    const done = completedJudges();
    const approved = done.filter(j => judgeValidations[j.id]?.approved === true).length;
    const flagged  = done.filter(j => judgeValidations[j.id]?.approved === false).length;
    return { total: done.length, approved, flagged, pending: done.length - approved - flagged };
  }

  function recPillClass(rec) {
    return rec === "Recommend for Award" ? "award" : rec === "Strong Contender" ? "strong" : rec === "Good Work" ? "good" : "needs";
  }
  function awardBadgeClass(award) {
    return award === "1st Place" ? "gold" : award === "2nd Place" ? "silver" : award === "3rd Place" ? "bronze"
      : award === "Honorable Mention" ? "hm" : award === "Best in Category" ? "best" : "none";
  }
  function awardEmoji(award) {
    return award === "1st Place" ? "🥇" : award === "2nd Place" ? "🥈" : award === "3rd Place" ? "🥉"
      : award === "Honorable Mention" ? "🏅" : award === "Best in Category" ? "⭐" : "";
  }
  function buildDelibReport() {
    const now = new Date().toISOString();
    const ranked = rankedProjects();
    const lines = [
      "╔══════════════════════════════════════════════════════════════╗",
      "║     SCIENCE FAIR APP — DELIBERATION SUMMARY REPORT          ║",
      "╚══════════════════════════════════════════════════════════════╝",
      `School: ${currentSchool?.name || "—"}`,
      `Generated: ${now}`,
      "",
      "── PROJECTS (RANKED BY SCORE) ─────────────────────────────────",
      "",
    ];
    ranked.forEach((p, i) => {
      const decision = finalDecisions[p.id];
      const notes = getDelibNotesForProject(p.id);
      const breakdown = getRecBreakdown(p.id);
      const flags = getFlagCount(p.id);
      lines.push(`#${i+1} — ${p.title} (${p.cat}, Grade ${p.grade})`);
      lines.push(`  Avg Score: ${p.avg ?? "N/A"} / ${projectMax(p)}  |  Reviews: ${p.revs}`);
      lines.push(`  Award Decision: ${decision?.award || "Pending"}${decision?.finalized ? " [FINALIZED]" : ""}`);
      if (decision?.adminNotes) lines.push(`  Admin Notes: ${decision.adminNotes}`);
      lines.push(`  Recommendations: ${RECOMMENDATIONS.map(r => `${r}: ${breakdown[r]}`).join(", ")}`);
      lines.push(`  Flags for Discussion: ${flags}`);
      if (notes.length > 0) {
        lines.push("  Judge Comments:");
        notes.forEach(n => {
          lines.push(`    [${n.judgeAlias}] Rec: ${n.recommendation}${n.flagged ? " [FLAGGED]" : ""}`);
          if (n.comment) lines.push(`      "${n.comment}"`);
        });
      }
      lines.push("");
    });
    lines.push("── END OF REPORT ─────────────────────────────────────────────");
    return lines.join("\n");
  }

  // Actions
  // One sign-in attempt at a time (F6 / N8). A double-tap, or Enter pressed twice, used to send two
  // register_judge calls — with a mistyped code, two failures toward the school-wide lockout of 5.
  async function handleRegister() {
    if (regBusyRef.current) return;
    regBusyRef.current = true; setRegBusy(true);
    await handleRegisterNow().finally(() => { regBusyRef.current = false; setRegBusy(false); });
  }
  async function handleRegisterNow() {
    const name = normJudgeAlias(regName);
    // One list for the whole school (default): the NUMBER decides the department —
    // the judge no longer picks one. The server does the same lookup and is the
    // authority; this is only so the screen can name the department up front.
    const dept0 = schoolNumbering()
      ? deptForJudgeNum(judgeNumOf(name))
      : departments.find(d => d.id === regDept);
    if (!dept0) {
      setRegErr(schoolNumbering()
        ? (judgeNumOf(name) ? `Judge ${judgeNumOf(name)} is not on this school's judge list. Check your number with the coordinator.`
                            : "Enter your judge number.")
        : "Please select your department.");
      return;
    }

    // All validation now happens inside the register_judge() SQL function:
    // the invite code is checked server-side (rate-limited, 5 failures = 5 min
    // lockout), along with the alias range, the department cap and the admin
    // transfer allowance. The browser can no longer read the invite code, and
    // direct INSERTs into `judges` are blocked by RLS — this RPC is the only
    // way a judge row can be created.
    const regArgs = {
      p_school_id:     currentSchool.id,
      p_department_id: dept0.id,
      p_alias:         name,
      p_invite_code:   regCode.trim(),
    };
    // F1: the secure sign-in also hands this device the judge's secret (migration 2026-11a). The
    // plain register_judge() is used only on a database without it (rule 68: missing function only).
    let { data, error } = await supabase.rpc("register_judge_secure", { ...regArgs, p_device: deviceId() });
    if (error && MISSING_FN(error)) ({ data, error } = await supabase.rpc("register_judge", regArgs));
    if (!error && data?.judge_secret && data.id) {
      setJudgeSecret(data.id, data.judge_secret);
      delete data.judge_secret;   // never copied into the judge object / sf_judge_data
    }

    // Two shapes of rejection, one path. Our RAISE messages are already written for the judge
    // to read; a WRONG INVITE CODE instead comes back as a RESULT (`data.error`, migration
    // 2026-10m) because raising would roll back the failure counter in the same transaction
    // and the 5-attempt lockout then counted nothing. A real judges row has no `error` key.
    const rejected = error ? (error.message || "Registration failed. Please try again.")
                           : (data?.error || "");
    if (rejected) {
      setRegErr(rejected);
      addItLog("WARN","AUTH","JUDGE_REGISTER_REJECTED","register_judge rejected a sign-in attempt",
        { attemptedName: name, dept: dept0.name, error: rejected, timestamp: fmtISO(Date.now()) });
      return;
    }

    const j = dbToJudge(data);
    const isTransfer = judges.some(x => x.id === j.id);
    // Name the department(s) the server actually used (an older row may sit elsewhere).
    const dept = { name: deptNames(judgeDeptIds(j)) || dept0.name };
    setJudges(p => (isTransfer ? p.map(x => x.id === j.id ? j : x) : [...p, j]));
    setJudge(j);
    localStorage.setItem("sf_judge_id",   j.id);
    localStorage.setItem("sf_judge_data", JSON.stringify(j));
    localStorage.setItem("sf_judge_slug", currentSchool.slug);

    if (isTransfer) {
      addLog(`${j.alias} (${dept.name}) session transferred to a new device`);
      addItLog("WARN","AUTH","JUDGE_SESSION_TRANSFERRED","Existing judge session transferred to another device (admin-approved)",
        { judgeId: j.id, alias: j.alias, dept: dept.name, timestamp: fmtISO(Date.now()) });
    } else {
      addLog(`${j.alias} joined as a judge (${dept.name})`);
      addItLog("INFO","AUTH","JUDGE_REGISTERED","Judge registered with valid credentials",
        { judgeId: j.id, alias: j.alias, dept: dept.name, assignedProjects: j.projects });
    }
    setRegName(""); setRegCode(""); setRegDept(""); setRegErr(""); setView("judge-home");
  }

  async function handleAdminLogin() {
    if (adminLockoutUntil && Date.now() < adminLockoutUntil) {
      const secs = Math.ceil((adminLockoutUntil - Date.now()) / 1000);
      setAdminErr(`Too many failed attempts. Try again in ${secs}s.`);
      return;
    }
    const { error } = await supabase.auth.signInWithPassword({ email: adminEmail.trim(), password: adminPass });
    if (!error) {
      setAdminLoginAttempts(0);
      setAdminLockoutUntil(null);
      addItLog("INFO","AUTH","ADMIN_LOGIN_SUCCESS","Admin authenticated via Supabase Auth",{});   // no email address in it_logs (rule 69)
      setView("admin-home"); setAdminPass(""); setAdminEmail(""); setAdminErr("");
    } else {
      const next = adminLoginAttempts + 1;
      setAdminLoginAttempts(next);
      addItLog("WARN","AUTH","ADMIN_LOGIN_FAILED","Admin login failed",{ attempt: next, error: error.message });
      if (next >= 5) {
        const until = Date.now() + 30000;
        setAdminLockoutUntil(until);
        setAdminLoginAttempts(0);
        setAdminErr("Too many failed attempts. Locked for 30 seconds.");
      } else {
        setAdminErr(`Login failed: ${error.message}`);
      }
    }
  }

  async function handleAdminLogout() {
    await supabase.auth.signOut();
    setSession(null);
    setView("landing");
    addItLog("INFO","AUTH","ADMIN_LOGOUT","Admin signed out",{});
  }

  // "Forgot your password?" (2026-12-11): Supabase emails a one-time link back to THIS school's
  // page (the address must be in Supabase → Authentication → URL Configuration → Redirect URLs).
  // The answer never says whether the address has an account, and the log never holds the address.
  async function sendPasswordReset() {
    const email = pwReset.email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setPwReset(r => ({ ...r, msg: { ok: false, text: "Type the email address you sign in with." } }));
      return;
    }
    if (pwResetSendingRef.current) return;   // a double tap would ask twice, and Supabase refuses the 2nd as "too many"
    pwResetSendingRef.current = true;
    setPwReset(r => ({ ...r, busy: true, msg: null }));
    const redirectTo = `${window.location.origin}${currentSchool?.slug ? `/s/${currentSchool.slug}` : "/"}`;
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
    pwResetSendingRef.current = false;
    if (error) {
      const limited = error.status === 429 || /rate limit|security purposes/i.test(error.message || "");
      setPwReset(r => ({ ...r, busy: false, msg: { ok: false, text: limited
        ? "Too many reset emails were asked for. Wait a few minutes, then try again."
        : `The email could not be sent (${error.message || "unknown error"}). Check the internet and try again.` } }));
      addItLog("WARN","AUTH","ADMIN_PASSWORD_RESET_FAILED","A password-reset email could not be requested",
        { status: error.status || null, code: error.code || null });
      return;
    }
    setPwReset(r => ({ ...r, busy: false, msg: { ok: true, text: `If ${email} belongs to an admin account, an email with a reset link is on its way. It can take a few minutes — check the spam / junk folder too. The link works once.` } }));
    addItLog("INFO","AUTH","ADMIN_PASSWORD_RESET_REQUESTED","An admin asked for a password-reset email",{});
  }

  // The reset link signed this tab in with a recovery session: save the new password, then open
  // the dashboard exactly as a normal sign-in does.
  async function saveNewPassword() {
    const problem = newPasswordProblem(pwNew.pw, pwNew.again);
    if (problem) { setPwNew(f => ({ ...f, msg: { ok: false, text: problem } })); return; }
    if (pwNewSavingRef.current) return;
    pwNewSavingRef.current = true;
    setPwNew(f => ({ ...f, busy: true, msg: null }));
    const { error } = await supabase.auth.updateUser({ password: pwNew.pw });
    pwNewSavingRef.current = false;
    if (error) {
      const expired = error.status === 401 || error.status === 403 || /session/i.test(error.message || "");
      setPwNew(f => ({ ...f, busy: false, msg: { ok: false, text: expired
        ? "This reset link has expired, so the password was NOT changed. Press ← Back, then Admin → Forgot your password? for a new link."
        : `The new password was NOT saved: ${error.message || "unknown error"}` } }));
      addItLog("WARN","AUTH","ADMIN_PASSWORD_CHANGE_FAILED","Setting a new password from a reset link failed",
        { status: error.status || null, code: error.code || null });
      return;
    }
    setPwNew({ pw: "", again: "", busy: false, msg: null });
    setPwRecovery(false);
    addLog("Admin set a new account password (reset link)");
    addItLog("WARN","AUTH","ADMIN_PASSWORD_CHANGED","Admin set a new account password from a reset link",{});
    setView("admin-home");
  }

  function startScoring(pid) {
    // Rule 87, in the handler as well as on the list (rule 18): a skipped visit has nothing to score.
    // The admin undoes the mark if the team turns up, and the project opens again. A judge who
    // already scored it can still open it to edit their own score.
    if (judge?.id && visitSkipped(judge.id, pid)) return;
    setScoringPid(pid);
    setScoreErr("");
    pushScoringState();   // F13 (U4): system Back returns to the list instead of leaving the app
    const key = `${judge.id}_${pid}`;
    // An unsubmitted draft wins over the saved score: it holds the judge's LATEST taps (it is
    // deleted the moment a submit succeeds or is queued, so it can never be older).
    const dr = readDrafts()[key];
    const src = dr || scores[key];
    setDraftSc({ ...(src?.criteria || {}) });
    setDraftNotes(src?.notes || "");
    setDraftCommend(src?.commendation || "");
    setDraftFb({ strength: src?.feedback?.strength || "", next_step: src?.feedback?.next_step || "" });
    setDraftSafety(src?.safety === true);
    setDraftRestoredAt(dr ? (dr.ts || 1) : null);   // ts is stamped by writeDraft()
    setView("judge-scoring");
  }
  // Every edit on the scoring screen goes through here: update the screen AND keep a copy on
  // the device. Called from event handlers only (never during render — rule 37).
  function editDraft(patch) {
    const next = {
      criteria: patch.criteria ?? draftSc, notes: patch.notes ?? draftNotes,
      commendation: patch.commendation ?? draftCommend, feedback: patch.feedback ?? draftFb,
      safety: patch.safety ?? draftSafety,
    };
    if (patch.criteria !== undefined) setDraftSc(next.criteria);
    if (patch.notes !== undefined) setDraftNotes(next.notes);
    if (patch.commendation !== undefined) setDraftCommend(next.commendation);
    if (patch.feedback !== undefined) setDraftFb(next.feedback);
    if (patch.safety !== undefined) setDraftSafety(next.safety);
    if (judge && scoringPid) writeDraft(`${judge.id}_${scoringPid}`, next);
  }
  function discardDraft() {
    if (!judge || !scoringPid) return;
    writeDraft(`${judge.id}_${scoringPid}`, null);
    const ex = scores[`${judge.id}_${scoringPid}`];
    setDraftSc({ ...(ex?.criteria || {}) }); setDraftNotes(ex?.notes || ""); setDraftCommend(ex?.commendation || "");
    setDraftFb({ strength: ex?.feedback?.strength || "", next_step: ex?.feedback?.next_step || "" });
    setDraftSafety(ex?.safety === true); setDraftRestoredAt(null);
    addItLog("INFO","SCORE","SCORE_DRAFT_DISCARDED","Judge discarded an unsubmitted scoring draft",
      { judgeId: judge.id, projectId: scoringPid });
  }

  // Write one score. The feedback / safety_concern columns arrive with migration 2026-10o; on
  // a database without them PostgREST refuses the whole row (PGRST204), which would leave the
  // score stuck in the offline queue forever. So retry WITHOUT them, folding the comments and
  // the safety flag into `notes` so nothing the judge wrote is lost (rule 68: only on a
  // genuinely missing column, never on any other error).
  // F1: a judge's write goes through the checked server function when this device holds the
  // judge's secret. The old direct write runs ONLY when there is no secret yet or the function is
  // missing (a database before migration 2026-11a) — rule 68: never on any other error.
  async function judgeWrite(fn, args, direct) {
    const secret = judgeSecret(args.p_judge_id);
    if (secret) {
      const res = await supabase.rpc(fn, { ...args, p_secret: secret });
      if (!res.error || !MISSING_FN(res.error)) return res;
    }
    return direct();
  }
  async function upsertScore(payload) {
    // Only the fields this score has — the server fills the rest with its defaults, so a score on
    // a form without Strength / Next step / safety keeps its old shape (rubrics-2627 checks it).
    return judgeWrite("submit_score", {
      p_school_id: payload.school_id, p_judge_id: payload.judge_id, p_project_id: payload.project_id,
      p_criteria: payload.criteria || {}, p_notes: payload.notes || "",
      ...(payload.commendation !== undefined ? { p_commendation: payload.commendation } : {}),
      ...(payload.feedback !== undefined ? { p_feedback: payload.feedback } : {}),
      ...(payload.safety_concern !== undefined ? { p_safety_concern: payload.safety_concern } : {}),
    }, () => upsertScoreDirect(payload));
  }
  async function upsertScoreDirect(payload) {
    const res = await supabase.from("scores").upsert(payload, { onConflict: "judge_id,project_id" });
    const extra = payload.feedback !== undefined || payload.safety_concern !== undefined;
    if (!res.error || !extra || !MISSING_COL(res.error)) return res;
    const { feedback, safety_concern, ...rest } = payload;
    const parts = [
      safety_concern ? "⚠ SAFETY / RULE CONCERN — notify the Science Fair Committee." : "",
      feedback?.strength ? `Strength: ${feedback.strength}` : "",
      feedback?.next_step ? `Next step: ${feedback.next_step}` : "",
      rest.notes || "",
    ].filter(Boolean);
    addItLog("WARN","DB","SCORE_FEEDBACK_COLS_MISSING",
      "Scores table has no feedback / safety_concern columns (migration 2026-10o not run) — saved them inside notes",
      { judgeId: payload.judge_id, projectId: payload.project_id });
    return supabase.from("scores").upsert({ ...rest, notes: parts.join("\n") }, { onConflict: "judge_id,project_id" });
  }

  async function submitScore() {
    // One submit at a time. Two taps on a slow connection used to send two upserts and write
    // two SCORE_SUBMITTED audit entries; the unique (judge_id, project_id) constraint kept the
    // score itself correct, so only the log was wrong (review, 2026-10-06).
    if (scoreSavingRef.current) return;
    // Lock is enforced here, not just on the project tile — a judge already inside
    // the scoring form when the admin locks must not be able to submit.
    if (locked) {
      addItLog("WARN","SCORE","SCORE_BLOCKED_LOCKED","Score submission rejected — judging is locked",
        { judgeId: judge?.id, alias: judge?.alias, projectId: scoringPid });
      setView("judge-home");
      return;
    }
    // F8 (SF-04): results already finalized — a score changed now would change published results.
    if (resultsFinalized) {
      addItLog("WARN","SCORE","SCORE_BLOCKED_FINALIZED","Score submission rejected — results are finalized",
        { judgeId: judge?.id, alias: judge?.alias, projectId: scoringPid });
      setView("judge-home");
      return;
    }
    if (judgeValidations[judge?.id]) {
      addItLog("WARN","SCORE","SCORE_BLOCKED_VALIDATED","Score submission rejected — judge already validated results",
        { judgeId: judge?.id, alias: judge?.alias, projectId: scoringPid });
      setView("judge-home");
      return;
    }
    scoreSavingRef.current = true; setScoreSaving(true); setScoreErr("");
    // The guard is released on EVERY path, including an unexpected throw — until 2026-11 a throw
    // (e.g. storage full) left Submit on "Saving…" for the rest of the session. .finally(), never
    // a try/finally block in App (rule 37).
    await saveScoreNow().catch(err => {
      setScoreErr(`Your score was NOT saved — ${err?.message || "unexpected error"}. Your answers are still on this screen; press Submit again.`);
      addItLog("ERROR","SCORE","SCORE_SUBMIT_ERROR","Submitting a score failed with an unexpected error",
        { judgeId: judge?.id, projectId: scoringPid, error: String(err?.message || err).slice(0, 200) });
    }).finally(() => { scoreSavingRef.current = false; setScoreSaving(false); });
  }
  // The body of submitScore(). Every expected outcome (saved, queued, NOT saved) returns normally;
  // only a bug throws, and submitScore() reports that too.
  async function saveScoreNow() {
    const proj = projects.find(p => p.id === scoringPid);
    if (!proj) {   // the organiser removed this project while the screen was open
      setScoreErr("This project was removed by the organiser, so this score cannot be saved. Press ← Back to return to your list.");
      return;
    }
    if (!rubricsReady && !isFeedbackProject(proj)) {   // F4: never save against a fallback form
      setScoreErr("The scoring form is not loaded, so this score cannot be saved. Press ← Back and open the project again.");
      return;
    }
    const key = `${judge.id}_${scoringPid}`;
    const total = draftTotal();
    // A comment-only department writes no criteria at all — the commendation and
    // the comment ARE the review. getTotal() then sums an empty object to 0, which
    // is why such departments are excluded from every ranking (rule 59).
    const feedback = isFeedbackProject(proj);
    const criteria = feedback ? {} : { ...draftSc };
    const commendation = feedback ? draftCommend.trim() : "";
    // The elementary form's Strength / Next step / safety check. Sent only for a rubric that
    // has them, so every other score keeps exactly its pre-2026-10o shape.
    const rs = feedback ? {} : rubricSettings(projRubric(proj));
    const fb = rs.feedback ? { strength: draftFb.strength.trim(), next_step: draftFb.next_step.trim() } : null;
    const safety = rs.safety ? draftSafety === true : null;
    // Log a concern when it is RAISED, not again on every re-submit of the same review.
    const safetyIsNew = safety === true && scores[key]?.safety !== true;
    const payload = {
      school_id: currentSchool.id,
      judge_id: judge.id, project_id: scoringPid,
      criteria,
      notes: draftNotes,
      // Sent on EVERY write: the column only defaulted on insert, so a re-score kept its first time
      // (I6) — and "was this tie decided after the scores changed?" (tieDecided) needs it.
      submitted_at: isoNow(),
      ...(feedback ? { commendation } : {}),
      ...(fb ? { feedback: fb } : {}),
      ...(safety !== null ? { safety_concern: safety } : {}),
    };
    // A save that has not answered in SAVE_TIMEOUT_MS counts as failed and is queued (F2).
    const { error } = await withTimeout(upsertScore(payload), SAVE_TIMEOUT_MS);
    // How many scores wait on this device after this submit — reported with the events below so
    // the admin's Alerts tab can show devices with scores stuck on them (eventHealth).
    let queueAfter = 0;
    if (error || !navigator.onLine) {
      const filtered = readQueue().filter(x => !(x.data.judge_id === judge.id && x.data.project_id === scoringPid));
      filtered.push({ data: payload, ts: Date.now(), rev: newRev() });
      if (!writeQueue(filtered)) {
        // Neither the server nor this device has the score. The draft and the screen keep every
        // answer, so nothing is lost as long as the judge stays here — say exactly that (F2).
        setScoreErr("Your score was NOT saved — the server did not answer and this device could not store it (storage full or blocked). Do not leave this screen: check the Wi-Fi and press Submit again, or tell the coordinator.");
        addItLog("ERROR","SCORE","SCORE_NOT_SAVED","Score could not be saved to the server or queued on the device",
          { judgeId: judge.id, projectId: scoringPid, error: error ? (error.code || error.message) : "offline" });
        return;
      }
      setOfflineQueue(filtered);
      queueAfter = filtered.length;
      addItLog("WARN","DB","SCORE_QUEUED","Score saved locally — will sync when online",
        { judgeId:judge.id, projectId:scoringPid, queueLength: queueAfter,
          // "offline" vs a timeout vs a server rejection need different fixes — record which it was.
          reason: !error ? "offline" : error.code === "TIMEOUT" ? "timeout" : "server_error",
          error: error ? (error.code || error.message) : null });
    } else {
      const syncedAt = Date.now();
      setLastSyncAt(syncedAt);
      localStorage.setItem("sf_last_sync_at", String(syncedAt));
      directSavesRef.current[key] = { payload, seq: nextDirectSaveSeq() };   // see runOfflineFlush (F3)
      // An OLDER queued copy of this score (from a submit that failed earlier) is now stale.
      // Left in the queue it would be shown over this newer score after a refresh
      // (queuedScoresFor) and could be uploaded over it by the next flush.
      const q = readQueue();
      const rest = q.filter(x => !(x.data.judge_id === judge.id && x.data.project_id === scoringPid));
      queueAfter = rest.length;
      if (rest.length !== q.length) {
        writeQueue(rest);   // best effort: the score itself is already on the server
        setOfflineQueue(rest);
      }
    }
    // Saved, or queued — either way the score is safe now, so the draft is spent (rule 75).
    // Only now: a draft deleted before the queue write lost the score when that write failed.
    writeDraft(key, null);
    setDraftRestoredAt(null);
    setScores(p => ({ ...p, [key]:
      { criteria, notes: draftNotes, commendation, feedback: fb || {}, safety: safety === true, time: Date.now() } }));
    addLog(`${judge.alias} submitted ${feedback ? "a review" : "score"} for Project #${proj.num}`);
    addItLog("INFO","SCORE","SCORE_SUBMITTED","Judge submitted a review for an assigned project",
      { judgeId:judge.id, alias:judge.alias, projectId:scoringPid, projectNum:proj.num,
        mode: feedback ? "feedback" : "scored", queueLength: queueAfter,
        ...(feedback ? { commendation } : { total, rubric: draftSc }),
        // A flag only, never the comment text (rule 69: no free text in it_logs).
        ...(safety ? { safetyConcern: true } : {}) });
    if (safetyIsNew) {
      addLog(`⚠ ${judge.alias} raised a SAFETY / RULE CONCERN on Project #${proj.num}`);
      addItLog("WARN","SCORE","SAFETY_CONCERN_RAISED","A judge ticked the safety / rule concern on a project",
        { judgeId: judge.id, alias: judge.alias, projectId: scoringPid, projectNum: proj.num });
    }
    setView("judge-home");
  }

  // Every handler below saves FIRST and only changes the screen once the database has it
  // (rule 55). Until 2026-10-06 they updated the screen, ignored the save's error and logged
  // success anyway, so the IT log could say "finalized" for a save that never happened.
  const firstErr = results => results.find(r => r?.error)?.error || null;
  const errInfo  = e => e?.code || e?.message || "unknown";

  async function submitDelibNote(pid) {
    if (!deliberationOpen) return;
    setDelibNoteErr("");
    const proj = projects.find(p => p.id === pid);
    const { error } = await supabase.from("deliberation_notes").upsert({
      school_id: currentSchool.id, judge_id: judge.id, project_id: pid,
      comment: delibDraftComment, recommendation: delibDraftRec, flagged: delibDraftFlagged,
    }, { onConflict: "judge_id,project_id" });
    if (error) {
      setDelibNoteErr(`Your note for Project #${proj?.num} was NOT saved. Check your connection and try again.`);
      addItLog("ERROR","JUDGE","DELIB_NOTE_FAILED","Could not save a deliberation note",
        { judgeId:judge.id, alias:judge.alias, projectId:pid, error: errInfo(error) });
      return;
    }
    const entry = { comment: delibDraftComment, recommendation: delibDraftRec, flagged: delibDraftFlagged, submittedAt: Date.now() };
    setDeliberationNotes(p => ({ ...p, [`${judge.id}_${pid}`]: entry }));
    addLog(`${judge.alias} submitted deliberation note for Project #${proj.num}`);
    addItLog("INFO","JUDGE","DELIB_NOTE_SUBMITTED","Judge submitted deliberation note",
      { judgeId:judge.id, alias:judge.alias, projectId:pid, projectNum:proj.num, recommendation:delibDraftRec, flagged:delibDraftFlagged });
    setDelibDraftComment(""); setDelibDraftRec("Pending"); setDelibDraftFlagged(false);
  }

  async function openDeliberation(reason) {
    setDelibErr("");
    const sid = currentSchool.id;
    const error = firstErr(await Promise.all([
      supabase.from("app_settings").upsert({ school_id: sid, key: "deliberation_open",  value: "true" }),
      supabase.from("app_settings").upsert({ school_id: sid, key: "deliberation_reason", value: reason }),
    ]));
    if (error) {
      setDelibErr("Deliberation was NOT opened — the change could not be saved. Check your connection and try again.");
      addItLog("ERROR","ADMIN","DELIBERATION_OPEN_FAILED","Could not open deliberation",{ reason, error: errInfo(error) });
      return;
    }
    setDeliberationOpen(true);
    setDeliberationReason(reason);
    const msg = reason === "tie" ? "Deliberation triggered due to tied scores" : "Admin manually opened deliberation";
    addLog(msg);
    addItLog("INFO","ADMIN","DELIBERATION_OPENED", msg, { reason, timestamp:fmtISO(Date.now()) });
  }
  async function closeDeliberation() {
    setDelibErr("");
    const sid = currentSchool.id;
    const error = firstErr(await Promise.all([
      supabase.from("app_settings").upsert({ school_id: sid, key: "deliberation_open",  value: "false" }),
      supabase.from("app_settings").upsert({ school_id: sid, key: "deliberation_reason", value: "" }),
    ]));
    if (error) {
      setDelibErr("Deliberation was NOT closed — the change could not be saved. Check your connection and try again.");
      addItLog("ERROR","ADMIN","DELIBERATION_CLOSE_FAILED","Could not close deliberation",{ error: errInfo(error) });
      return;
    }
    setDeliberationOpen(false);
    setDeliberationReason(null);
    addLog("Admin closed deliberation phase");
    addItLog("INFO","ADMIN","DELIBERATION_CLOSED","Admin closed deliberation phase",{ timestamp:fmtISO(Date.now()) });
  }
  // Scores of THIS judge that are still only on this device. A validation row makes
  // submit_score() refuse every later write by this judge (migration 2026-11a), so these are
  // exactly the scores that validating would strand.
  function queuedForJudge() {
    return judge ? offlineQueue.filter(i => i?.data?.judge_id === judge.id) : [];
  }

  async function submitJudgeValidation(approved) {
    setValErr("");
    // F04 (external audit, 2026-11-16). Completion counts queued scores, so a judge whose last
    // score is still waiting sees 100% and can validate. The server then refuses that score for
    // good: submit_score() raises while a validations row exists, so the offline flush is
    // rejected on every retry and only "Revise my validation" releases it. A concern does the
    // same damage as an approval — the RPC looks for the ROW, not its verdict — so both are
    // gated. In the handler as well as on the buttons (rule 18): the flush is asynchronous, so
    // a score can queue between the render and the tap.
    const pending = queuedForJudge();
    if (pending.length) {
      setValErr(`${pending.length} of your score${pending.length !== 1 ? "s have" : " has"} not reached the server yet. Press Sync Now and wait for “All local scores synced”, then validate — validating now would stop ${pending.length !== 1 ? "them" : "it"} from ever being sent.`);
      addItLog("WARN","JUDGE","VALIDATION_BLOCKED_UNSENT","Validation refused — this device still holds unsent scores",
        { judgeId: judge.id, alias: judge.alias, approved, queued: pending.length, online: navigator.onLine });
      return;
    }
    const { error } = await judgeWrite("submit_validation",
      { p_school_id: currentSchool.id, p_judge_id: judge.id, p_approved: approved, p_comment: valComment },
      () => supabase.from("validations").upsert(
        { school_id: currentSchool.id, judge_id: judge.id, approved, comment: valComment, validated_at: new Date().toISOString() },
        { onConflict: "school_id,judge_id" }));
    if (error) {
      setValErr("Your validation was NOT saved. Check your connection and try again.");
      addItLog("ERROR","JUDGE","VALIDATION_SAVE_FAILED","Could not save the judge's validation",
        { judgeId:judge.id, alias:judge.alias, approved, online: navigator.onLine, error: errInfo(error) });
      return;
    }
    setJudgeValidations(p => ({ ...p, [judge.id]: { approved, comment: valComment, validatedAt: Date.now() } }));
    addLog(`${judge.alias} ${approved ? "validated" : "raised a concern about"} the computed results`);
    addItLog(approved?"INFO":"WARN","JUDGE", approved?"RESULTS_VALIDATED":"RESULTS_CONCERN",
      approved ? "Judge validated computed results" : "Judge raised concern about results",
      // A flag, never the comment text (rule 69 — F15 / SF-22).
      { judgeId:judge.id, alias:judge.alias, hasComment: !!valComment.trim(), timestamp:fmtISO(Date.now()) });
    setValComment(""); setShowValForm(false);
  }
  async function submitAdminValidation(approved) {
    setValErr("");
    const { error } = await supabase.from("validations").upsert(
      { school_id: currentSchool.id, judge_id: "admin", approved, comment: valComment, validated_at: new Date().toISOString() },
      { onConflict: "school_id,judge_id" }
    );
    if (error) {
      setValErr("Your validation was NOT saved. Check your connection and try again.");
      addItLog("ERROR","ADMIN","ADMIN_VALIDATION_FAILED","Could not save the admin's validation",{ approved, error: errInfo(error) });
      return;
    }
    setAdminValidation({ approved, comment: valComment, validatedAt: Date.now() });
    addLog(`Admin ${approved ? "validated" : "flagged concerns with"} the computed results`);
    addItLog(approved?"INFO":"WARN","ADMIN", approved?"ADMIN_RESULTS_VALIDATED":"ADMIN_RESULTS_CONCERN",
      approved ? "Admin validated computed results" : "Admin flagged concerns with results",
      { approved, hasComment: !!valComment.trim(), timestamp:fmtISO(Date.now()) });
    setValComment(""); setShowValForm(false);
  }
  async function finalizeResults() {
    setDelibErr("");
    // The gate lives in the handler too, not only on the button (rule 18).
    const blocker = finalizeBlocker();
    if (blocker) { setDelibErr(`Results were NOT finalized — ${blocker}`); return; }
    const sid = currentSchool.id;
    const wasOpen = deliberationOpen;
    const wasLocked = locked;
    const error = firstErr(await Promise.all([
      supabase.from("app_settings").upsert({ school_id: sid, key: "results_finalized", value: "true" }),
      // F8 (SF-04): finalizing also locks judging — before, judges who had not validated could keep
      // submitting and change the published results. Reopening does NOT unlock (do that by hand).
      ...(wasLocked ? [] : [supabase.from("app_settings").upsert({ school_id: sid, key: "locked", value: "true" })]),
      ...(wasOpen ? [
        supabase.from("app_settings").upsert({ school_id: sid, key: "deliberation_open",  value: "false" }),
        supabase.from("app_settings").upsert({ school_id: sid, key: "deliberation_reason", value: "" }),
      ] : []),
    ]));
    if (error) {
      setDelibErr("Results were NOT finalized — the change could not be saved. Check your connection and try again.");
      addItLog("ERROR","ADMIN","FINALIZE_FAILED","Could not finalize results",{ error: errInfo(error) });
      return;
    }
    setResultsFinalized(true);
    if (!wasLocked) { setLocked(true); addLog("Judging locked (results finalized)"); }
    if (wasOpen) { setDeliberationOpen(false); setDeliberationReason(null); }
    addLog("Admin finalized results — public sharing now available");
    addItLog("INFO","ADMIN","RESULTS_FINALIZED","Admin finalized results for public sharing",{ timestamp:fmtISO(Date.now()) });
  }
  async function reopenResults() {
    setDelibErr("");
    const { error } = await supabase.from("app_settings")
      .upsert({ school_id: currentSchool?.id, key: "results_finalized", value: "false" }, { onConflict: "school_id,key" });
    if (error) {
      setDelibErr("Results were NOT reopened — the change could not be saved. Check your connection and try again.");
      addItLog("ERROR","ADMIN","REOPEN_FAILED","Could not reopen finalized results",{ error: errInfo(error) });
      return;
    }
    setResultsFinalized(false);
    addLog("Admin reopened results for revision");
    addItLog("WARN","ADMIN","RESULTS_REOPENED","Admin reopened finalized results for revision",{ timestamp:fmtISO(Date.now()) });
  }

  // Per category, 1st–3rd ARE the category's winners, so "Best in Category" would only take a
  // project out of its own 1st place (heldOutOfPlaces). It is offered only where a department
  // awards per department (organiser's decision, 2026-11-16).
  function perCategoryProject(p) {
    return !!p?.department_id && departments.find(d => d.id === p.department_id)?.award_grouping === "category";
  }
  function awardOptionsFor(p, current) {
    return AWARD_OPTIONS.filter(a => a !== "Best in Category" || !perCategoryProject(p) || current === a);
  }
  async function saveFinalDecision(pid, award, adminNotes) {
    setDelibErr("");
    const isFinalize = award !== "Pending";
    const proj = projects.find(p => p.id === pid);
    // In the handler as well as the dropdown (rule 18): the department can be switched to per
    // category while this dropdown is open.
    if (award === "Best in Category" && perCategoryProject(proj)) {
      setDelibErr(`Project #${proj?.num}: its department gives a 1st, 2nd and 3rd in every category, so there is no separate "Best in Category". Its place in the category is its award. Nothing was saved.`);
      addItLog("WARN","ADMIN","BEST_IN_CATEGORY_REFUSED","Best in Category refused — the department awards per category",{ projectId: pid, projectNum: proj?.num });
      return false;
    }
    const { error } = await supabase.from("final_decisions").upsert({
      school_id: currentSchool.id, project_id: pid, award, admin_notes: adminNotes,
      finalized: isFinalize, finalized_at: isFinalize ? new Date().toISOString() : null,
    }, { onConflict: "school_id,project_id" });
    if (error) {
      setDelibErr(`The award for Project #${proj?.num} was NOT saved. Check your connection and try again.`);
      addItLog("ERROR","ADMIN","DECISION_SAVE_FAILED","Could not save an award decision",
        { projectId:pid, projectNum:proj?.num, award, error: errInfo(error) });
      return false;
    }
    setFinalDecisions(p => ({ ...p, [pid]: { award, adminNotes, finalized: isFinalize, finalizedAt: isFinalize ? Date.now() : null } }));
    addLog(`Admin ${isFinalize ? "finalized" : "updated"} decision for Project #${proj.num}: ${award}`);
    addItLog("INFO","ADMIN", isFinalize?"DECISION_FINALIZED":"DECISION_UPDATED",
      `Admin ${isFinalize?"finalized":"updated"} award decision for project`,
      { projectId:pid, projectNum:proj.num, award, timestamp:fmtISO(Date.now()) });
    return true;
  }

  async function reviseDecision(pid) {
    setFinalDecisions(p => ({ ...p, [pid]: { ...p[pid], finalized: false, finalizedAt: null } }));
    await supabase.from("final_decisions").update({ finalized: false, finalized_at: null }).eq("school_id", currentSchool.id).eq("project_id", pid);
    const proj = projects.find(p => p.id === pid);
    addLog(`Admin reopened decision for Project #${proj.num} for revision`);
    addItLog("INFO","ADMIN","DECISION_REVISED","Admin reopened award decision for revision",
      { projectId:pid, projectNum:proj.num, timestamp:fmtISO(Date.now()) });
  }

  // ── PROJECT MANAGEMENT ──────────────────────────────────────
  // advisor_name / group_members were added to `projects` in the 2026-09 migration
  // (supabase/migration-2026-09-project-adviser.sql). If a deployment has not run
  // that migration yet, Postgres rejects the unknown columns — detect that and retry
  // without them so project management keeps working on the old schema.

  // Columns added by later migrations. On a missing-column error we drop them and retry.
  // (Names are NOT written here — they go to project_private via writeProjectPrivate().)
  const OPTIONAL_PROJECT_COLS = [
    { cols: ["room", "description", "motivation"], event: "PROJECT_DETAIL_COLS_MISSING",
      file: "migration-2026-10-project-details.sql" },
  ];
  // Two projects of one school with the same number (unique index, migration 2026-10n). Matched
  // on the index name so a primary-key or any other unique clash is never mistaken for it.
  const DUP_PROJECT_NUM = (err) =>
    !!err && err.code === "23505" && /projects_school_num_uniq/.test(err.message || "");

  // Adviser + student names live in project_private (admin-only RLS) since migration
  // 2026-10b, because `projects` is publicly readable. Before that migration the names
  // were columns on `projects`, so fall back to writing them there.
  // `stamp` = the names' saved-at time (project_private.updated_at). Pass null to leave it as it
  // is — an edit that did not touch the names must not make a printed code card look stale.
  // (No default parameter here: an impure default makes the React Compiler bail out of App — rule 37.)
  async function writeProjectPrivate(pid, advisor_name, group_members, stamp) {
    const at = stamp === undefined ? new Date().toISOString() : stamp;
    const { error } = await supabase.from("project_private").upsert(
      { school_id: currentSchool.id, project_id: pid, advisor_name, group_members, ...(at ? { updated_at: at } : {}) },
      { onConflict: "project_id,school_id" });
    if (!error) return null;
    if (MISSING_TABLE(error)) {
      const { error: legacyErr } = await supabase.from("projects")
        .update({ advisor_name, group_members }).eq("school_id", currentSchool.id).eq("id", pid);
      addItLog("WARN","DB","PROJECT_PRIVATE_TABLE_MISSING",
        "project_private missing — names saved on projects (PUBLIC). Run migration-2026-10b-private-members-and-registration.sql",
        { projectId: pid, legacyError: legacyErr?.message || null });
      // Neither migration run: nowhere to keep names. Save the project anyway (logged above).
      return MISSING_COL(legacyErr) ? null : legacyErr;
    }
    addItLog("ERROR","DB","PROJECT_PRIVATE_WRITE_FAILED","Could not save adviser/student names",
      { projectId: pid, error: error.message });
    return error;
  }

  async function writeProjectRow(mode, row, pid) {
    const attempt = (payload) => mode === "insert"
      ? supabase.from("projects").insert(payload)
      : supabase.from("projects").update(payload).eq("school_id", currentSchool.id).eq("id", pid);
    let payload = row;
    let { error } = await attempt(payload);
    for (const step of OPTIONAL_PROJECT_COLS) {
      if (!MISSING_COL(error)) break;
      payload = Object.fromEntries(Object.entries(payload).filter(([k]) => !step.cols.includes(k)));
      ({ error } = await attempt(payload));
      if (!error) {
        addItLog("WARN","DB",step.event,
          `projects.${step.cols.join("/")} missing — run ${step.file}`,
          { projectId: pid || row.id });
      }
    }
    return error;
  }

  function nextProjectNum(list = projects) {
    const nums = list.map(p => parseInt(p.num) || 0);
    return String(Math.max(0, ...nums) + 1).padStart(3, "0");
  }

  // Shared by the Add Project form and the form scanner. `baseProjects` is the list to
  // build on — the scanner saves several projects in a row before React state flushes,
  // so it threads the list through itself; otherwise every save would get the same number.
  // Returns { error, nextProjects }.
  async function createProject(data, baseProjects = projects) {
    const members = normMembers(data.members);
    const id = "p_" + uid();
    const typedNum = (data.num || "").trim();
    let finalNum = typedNum || nextProjectNum(baseProjects);
    // Public columns only — names go to project_private below.
    const rowWith = (num) => ({
      id, num, title: data.title.trim(), cat: data.cat,
      grade: normGrade(data.grade) || highestGrade(members),
      locked: false,
      department_id: data.department_id || null,
      room: (data.room || "").trim(),
      description: (data.description || "").trim(),
      motivation: (data.motivation || "").trim(),
      school_id: currentSchool.id,
    });
    const advisorName = (data.advisor_name || "").trim();
    const privStamp = new Date().toISOString();
    const localFor = (row) => ({ ...row, school_id: undefined, advisor_name: advisorName, group_members: members, privAt: privStamp });
    let proj = rowWith(finalNum);
    let localProj = localFor(proj);
    let nextProjects = [...baseProjects, localProj];
    setProjects(nextProjects);
    let error = await writeProjectRow("insert", proj);
    // Another admin took this number between our read and our insert (migration 2026-10n
    // makes the database refuse the clash; before it, both projects silently shared it).
    // A number we picked ourselves is re-picked from the SERVER's list and tried once more;
    // a number the admin typed is theirs to change, so say which one is taken.
    if (DUP_PROJECT_NUM(error) && (!typedNum || data.numAuto)) {
      const { data: serverRows } = await supabase.from("projects").select("num").eq("school_id", currentSchool.id);
      const retryNum = nextProjectNum([...baseProjects, ...(serverRows || [])]);
      addItLog("WARN","ADMIN","PROJECT_NUM_TAKEN","Project number was taken by another admin — retrying with the next free one",
        { projectId:id, taken:finalNum, retry:retryNum });
      finalNum = retryNum;
      proj = rowWith(finalNum);
      localProj = localFor(proj);
      nextProjects = [...baseProjects, localProj];
      setProjects(nextProjects);
      error = await writeProjectRow("insert", proj);
    }
    if (error) {
      // Roll back the optimistic insert so the UI never shows a project the DB rejected.
      setProjects(baseProjects);
      addItLog("ERROR","ADMIN","PROJECT_ADD_FAILED","Failed to insert project",{ projectId:id, error:error.message, code:error.code || null });
      if (DUP_PROJECT_NUM(error)) {
        // The project holding that number may be one this browser has not seen yet.
        loadProjects(currentSchool.id);
        return { error: { ...error, message: `Project number ${finalNum} is already used by another project. Type a different number, or leave it blank to use the next free one.` },
          nextProjects: baseProjects };
      }
      return { error, nextProjects: baseProjects };
    }
    const privErr = await writeProjectPrivate(id, advisorName, members, privStamp);
    if (privErr) {
      // A project without its students is worse than no project: undo it so the admin
      // can retry instead of ending up with an anonymous team.
      await supabase.from("projects").delete().eq("school_id", currentSchool.id).eq("id", id);
      setProjects(baseProjects);
      return { error: privErr, nextProjects: baseProjects };
    }
    const deptName = departments.find(d => d.id === proj.department_id)?.name || "Unassigned";
    addLog(`Admin added project: ${proj.title} (#${finalNum}) — ${deptName}${data.source ? ` [${data.source}]` : ""}`);
    addItLog("INFO","ADMIN","PROJECT_ADDED","Admin added a new project",
      { projectId:id, num:finalNum, title:proj.title, cat:proj.cat, grade:proj.grade, dept:deptName,
        source: data.source || "form", timestamp:fmtISO(Date.now()) });
    // Push the new project out to judges already registered in this department. A batch
    // (CSV import) passes skipSync and syncs ONCE at the end — 63 projects would otherwise
    // mean 63 server re-syncs + reloads (2026-10k).
    if (!data.skipSync) await syncJudgeAssignments(proj.department_id, nextProjects);
    return { error: null, nextProjects, proj: localProj };
  }

  async function addProject() {
    if (!projForm.title.trim()) return;
    // Two taps used to create TWO projects, and because nextProjectNum() reads the browser's
    // list both got the same number (review, 2026-10-06). The ref is checked synchronously —
    // a state flag would not have updated before the second click's handler ran.
    if (projSavingRef.current) return;
    projSavingRef.current = true;
    setProjSaving(true);
    setProjSaveErr("");
    // A number the form pre-filled and the admin left alone counts as "not chosen": if another
    // admin takes it first, createProject() may pick the next free one instead of refusing.
    const numAuto = !!projForm.num && projForm.num.trim() === projAutoNumRef.current;
    const { error } = await createProject({ ...projForm, numAuto })
      .finally(() => { projSavingRef.current = false; setProjSaving(false); });
    if (error) {
      // createProject() rolls the row back and logs; it used to return here in silence.
      setProjSaveErr(error.message || "Could not add this project. Check your connection and try again.");
      return;
    }
    setProjForm(blankProjForm("", catNames()[0] || ""));
    setShowAddProject(false);
  }

  async function updateProject(pid) {
    const existing = projects.find(p => p.id === pid);
    if (!existing || existing.locked) return;
    const { title, cat, grade, num, department_id, advisor_name } = projForm;
    if (!title.trim()) return;
    // F7d (N6): a project holding a confirmed 1st/2nd/3rd may not move to another award group —
    // the place belongs to the project and would follow it (two 1sts in the new group, none in
    // the old). Moving it within its group, or editing anything else, is fine.
    const dec = finalDecisions[pid];
    const newDeptId = department_id || null;
    const movesGroup = newDeptId !== (existing.department_id || null)
      || (cat !== existing.cat && departments.find(x => x.id === newDeptId)?.award_grouping === "category");
    if (dec?.finalized && PLACE_AWARDS.includes(dec.award) && movesGroup) {
      setProjSaveErr(`Project #${existing.num} holds a confirmed ${dec.award}. Moving it would carry that place into another award group. Clear its place first (Awards tab → Clear confirmed places, or Pending in Validation), then move it.`);
      return;
    }
    if (projSavingRef.current) return;      // same double-click guard as addProject()
    projSavingRef.current = true;
    setProjSaving(true);
    const membersArrProj = normMembers(projForm.members);
    const prevDept = existing.department_id || null;
    // Only a real change to the names moves their saved-at time (see writeProjectPrivate).
    const namesChanged = !existing.privAt
      || (advisor_name || "").trim() !== (existing.advisor_name || "")
      || JSON.stringify(membersArrProj) !== JSON.stringify(normMembers(existing.group_members));
    const privStamp = namesChanged ? new Date().toISOString() : null;
    const updated = {
      ...existing,
      title: title.trim(), cat,
      grade: normGrade(grade) || highestGrade(membersArrProj),
      num: num.trim() || existing.num,
      department_id: department_id || null,
      advisor_name: (advisor_name || "").trim(),
      group_members: membersArrProj,
      room: (projForm.room || "").trim(),
      description: (projForm.description || "").trim(),
      motivation: (projForm.motivation || "").trim(),
      privAt: privStamp || existing.privAt || "",
    };
    const nextProjects = projects.map(pp => pp.id === pid ? updated : pp);
    setProjSaveErr("");
    setProjects(nextProjects);
    // Names first: the projects UPDATE fires the realtime event other admin screens reload
    // on, so the private row must already be current when they do.
    const privErr = await writeProjectPrivate(pid, updated.advisor_name, updated.group_members, privStamp);
    const rowErr  = await writeProjectRow("update", {
      title: updated.title, cat: updated.cat, grade: updated.grade, num: updated.num,
      department_id: updated.department_id,
      room: updated.room, description: updated.description, motivation: updated.motivation,
    }, pid);
    // Rule 55: both writes have to land before the screen says the edit was saved. Until
    // 2026-10-06 both results were discarded, so a rejected save still logged PROJECT_UPDATED
    // and closed the editor — the admin's typing was gone with no warning. This is also where
    // the department-move guard (migration 2026-10m) surfaces its message.
    if (privErr || rowErr) {
      const e = rowErr || privErr;
      setProjSaveErr(DUP_PROJECT_NUM(rowErr)
        ? `Project number ${updated.num} is already used by another project. Pick a different number.`
        : e.message || "Could not save this project. Check your connection and try again.");
      addItLog("ERROR","ADMIN","PROJECT_UPDATE_FAILED","Project edit was NOT saved — the editor stayed open",
        { projectId: pid, num: updated.num, namesSaved: !privErr, detailsSaved: !rowErr,
          error: e.code || e.message });
      // Show what the database actually holds rather than the rejected edit.
      await loadProjects(currentSchool.id);
      projSavingRef.current = false; setProjSaving(false);
      return;
    }
    // A department change moves the project between judge pools — resync both sides.
    if (prevDept !== updated.department_id) {
      await syncJudgeAssignments([prevDept, updated.department_id], nextProjects);
    }
    // If project came from registration, keep the submission record in step too.
    const regSub = regSubmissions.find(s => s.project_id === pid);
    if (regSub) {
      // NOTE: registration_submissions.group_members is TEXT (projects.group_members
      // is JSONB) — write the joined string here, the array on the project.
      // Names only — the registration table has no per-member grade.
      const membersTextRegSub = membersArrProj.map(m => m.name).join(", ");
      const { error: regSubErr } = await supabase.from("registration_submissions")
        .update({ advisor_name: updated.advisor_name, group_members: membersTextRegSub })
        .eq("school_id", currentSchool.id).eq("id", regSub.id);
      if (regSubErr) {
        addItLog("ERROR","ADMIN","REG_SUB_UPDATE_FAILED","Failed to update registration submission adviser/members",
          { submissionId: regSub.id, projectId: pid, error: regSubErr.message });
      } else {
        setRegSubmissions(prev => prev.map(s => s.id === regSub.id
          ? { ...s, advisor_name: updated.advisor_name, group_members: membersTextRegSub }
          : s));
      }
    }
    addLog(`Admin updated project #${updated.num}: ${updated.title}`);
    addItLog("INFO","ADMIN","PROJECT_UPDATED","Admin updated project details",
      { projectId:pid, title:updated.title, num:updated.num, timestamp:fmtISO(Date.now()) });
    setEditingProject(null);
    setProjForm(blankProjForm("", catNames()[0] || ""));
    projSavingRef.current = false; setProjSaving(false);
  }

  // ── PARTICIPATION-FORM SCANNER ──────────────────────────────
  // Flow: admin picks photos/PDFs → each is shrunk in the browser → POST /api/scan-form
  // (Gemini) → one editable card per form → admin reviews/corrects → Save → createProject().
  // Nothing touches the database until Save. See CLAUDE.md "📷 Form scanning".
  const SCAN_MAX_BYTES   = 3.2 * 1024 * 1024;   // must match MAX_BYTES in api/scan-form.js
  const SCAN_CONCURRENCY = 3;
  const SCAN_MIME = ["application/pdf","image/heic","image/heif","image/png","image/webp","image/jpeg"];

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload  = () => resolve(String(r.result).split(",")[1] || "");
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }

  // Photos are re-encoded as ≤2000px JPEG so they fit Vercel's 4.5 MB request limit and
  // upload fast on school Wi-Fi. PDFs, and HEIC the browser cannot decode, go as-is.
  async function scanPayload(file) {
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    if (!isPdf) {
      let bmp = null;
      try { bmp = await createImageBitmap(file); } catch { bmp = null; }
      if (bmp) {
        const scale  = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
        const canvas = document.createElement("canvas");
        canvas.width  = Math.round(bmp.width * scale);
        canvas.height = Math.round(bmp.height * scale);
        canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
        if (bmp.close) bmp.close();
        const blob = await new Promise(res => canvas.toBlob(res, "image/jpeg", 0.85));
        if (blob) return { mimeType: "image/jpeg", data: await blobToBase64(blob) };
      }
    }
    const type = isPdf ? "application/pdf" : (file.type || (/\.hei[cf]$/i.test(file.name) ? "image/heic" : ""));
    if (!SCAN_MIME.includes(type)) throw new Error("This file type can't be read. Use a photo (JPEG, PNG, HEIC) or a PDF.");
    if (file.size > SCAN_MAX_BYTES) {
      throw new Error(isPdf ? "PDF is larger than 3 MB — split it into smaller files."
                            : "Photo is too large and this browser couldn't shrink it. Try a JPEG.");
    }
    return { mimeType: type, data: await blobToBase64(file) };
  }

  function emptyScanData() {
    return { title:"", department_id:"", cat:"", grade:"", advisor_name:"", room:"",
      description:"", motivation:"", members:[{ name:"", grade:"" }] };
  }
  function newScanCard(file, url) {
    return {
      key: "sc_" + uid(), file, url,
      fileName: file ? file.name : "Manual entry",
      isPdf: !!file && (file.type === "application/pdf" || /\.pdf$/i.test(file.name)),
      // Only real images get an <img>; HEIC the browser can't draw flips thumbBroken.
      isImage: !!file && (/^image\//.test(file.type) || /\.(jpe?g|png|webp|hei[cf])$/i.test(file.name)),
      thumbBroken: false,
      retryable: true,     // false for problems retrying can't fix (wrong type, too big)
      status: file ? "reading" : "ready",       // reading | ready | saving | saved | error
      error: "", data: emptyScanData(), conf: {},
      notSure: false, notForm: false, notes: "", workMode: "", deptRaw: "", savedNum: "",
    };
  }
  // One /api/scan-form result → one review card (a PDF or photo can hold several forms).
  function scanCardFromForm(base, f) {
    const members = (f.students || []).map(s => ({ name: s.name.value, grade: s.grade.value }));
    return {
      ...base, key: "sc_" + uid(), status: "ready", error: "",
      data: {
        title: f.title.value, department_id: f.department_id.value, cat: f.cat.value,
        grade: "", advisor_name: f.advisor_name.value, room: f.room.value,
        description: f.description.value, motivation: f.motivation.value,
        members: members.length ? members : [{ name:"", grade:"" }],
      },
      conf: {
        title: f.title.confidence, department_id: f.department_id.confidence, cat: f.cat.confidence,
        advisor_name: f.advisor_name.confidence, room: f.room.confidence,
        description: f.description.confidence, motivation: f.motivation.confidence,
        members: (f.students || []).map(s => ({ name: s.name.confidence, grade: s.grade.confidence })),
      },
      notSure: !!f.cat.notSure, notForm: !f.isForm, notes: f.notes || "",
      workMode: f.workMode || "", deptRaw: f.department_id.raw || "",
    };
  }

  function patchScanCard(key, patch) {
    setScanCards(cs => cs.map(c => c.key === key ? { ...c, ...(typeof patch === "function" ? patch(c) : patch) } : c));
  }
  // Any field the admin touches stops being highlighted as "AI unsure".
  function editScanField(key, field, value) {
    patchScanCard(key, c => ({
      data: { ...c.data, [field]: value },
      conf: { ...c.conf, [field]: "edited" },
      ...(field === "cat" ? { notSure: false } : {}),
    }));
  }
  function editScanMember(key, i, field, value) {
    patchScanCard(key, c => {
      const memConf = [...(c.conf.members || [])];
      memConf[i] = { ...(memConf[i] || {}), [field]: "edited" };
      return {
        data: { ...c.data, members: c.data.members.map((m, j) => j === i ? { ...m, [field]: value } : m) },
        conf: { ...c.conf, members: memConf },
      };
    });
  }
  function addScanMember(key) {
    patchScanCard(key, c => ({ data: { ...c.data, members: [...c.data.members, { name:"", grade:"" }] } }));
  }
  function removeScanMember(key, i) {
    patchScanCard(key, c => ({
      data: { ...c.data, members: c.data.members.filter((_, j) => j !== i) },
      conf: { ...c.conf, members: (c.conf.members || []).filter((_, j) => j !== i) },
    }));
  }
  function removeScanCard(key) {
    setScanCards(cs => cs.filter(c => c.key !== key));
  }

  async function scanOne(card) {
    patchScanCard(card.key, { status: "reading", error: "" });
    let payload;
    try { payload = await scanPayload(card.file); }
    catch (e) { patchScanCard(card.key, { status: "error", error: e.message, retryable: false }); return; }
    const { data: { session: s } } = await supabase.auth.getSession();
    const resp = await fetch("/api/scan-form", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${s?.access_token || ""}` },
      body: JSON.stringify({ schoolId: currentSchool.id, ...payload }),
    }).catch(() => null);
    const body = resp ? await resp.json().catch(() => ({})) : {};
    if (!resp || !resp.ok) {
      const msg = !resp ? "No connection — check the internet and retry."
        : resp.status === 413 ? "File is too large. Split the PDF or use a smaller photo."
        : (body.error || `Scan failed (error ${resp.status}).`);
      patchScanCard(card.key, { status: "error", error: msg });
      // Never log names or form content — status and code only.
      addItLog("WARN","ADMIN","FORM_SCAN_FAILED","Participation form could not be read",
        { status: resp?.status || 0, code: body.code || "NETWORK", mimeType: payload.mimeType });
      return;
    }
    const forms = Array.isArray(body.forms) ? body.forms : [];
    if (!forms.length) {
      patchScanCard(card.key, { status: "error", error: "No form was found in this file. Retry or enter it manually." });
      return;
    }
    setScanCards(cs => cs.flatMap(c => c.key === card.key ? forms.map(f => scanCardFromForm(c, f)) : [c]));
    addItLog("INFO","ADMIN","FORM_SCANNED","Participation form read by AI",
      { forms: forms.length, mimeType: payload.mimeType, model: body.model });
  }

  async function scanAddFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const cards = files.map(file => {
      const url = URL.createObjectURL(file);
      scanUrlsRef.current.push(url);
      return newScanCard(file, url);
    });
    setScanCards(cs => [...cs, ...cards]);
    // Small worker pool — a stack of 30 photos is read 3 at a time.
    const queue = [...cards];
    const worker = async () => { while (queue.length) await scanOne(queue.shift()); };
    await Promise.all(Array.from({ length: Math.min(SCAN_CONCURRENCY, queue.length) }, worker));
  }

  const scanKey = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  function scanProblems(card) {
    const p = [];
    if (!card.data.title.trim()) p.push("Project title is required.");
    if (!card.data.department_id) p.push(card.deptRaw && card.deptRaw !== "None"
      ? `Pick a department (form says “${card.deptRaw}”).` : "Pick a department.");
    if (!catNames().includes(card.data.cat)) p.push(card.notSure
      ? "The student ticked “Not sure yet” — pick a category." : "Pick a category.");
    if (!normMembers(card.data.members).length) p.push("Add at least one student.");
    return p;
  }
  // Same title, or the same team (2+ shared names, or the same single student).
  function scanDuplicate(card) {
    const t = scanKey(card.data.title);
    const names = new Set(normMembers(card.data.members).map(m => scanKey(m.name)));
    const sameTeam = (members) => {
      const other = normMembers(members).map(m => scanKey(m.name));
      const shared = other.filter(n => names.has(n)).length;
      return shared >= 2 || (shared === 1 && other.length === 1 && names.size === 1);
    };
    const hit = projects.find(p => (t && scanKey(p.title) === t) || sameTeam(p.group_members));
    if (hit) return `Possible duplicate of project #${hit.num} “${hit.title}”.`;
    const twin = scanCards.find(c => c.key !== card.key && (c.status === "ready" || c.status === "saving")
      && ((t && scanKey(c.data.title) === t) || sameTeam(c.data.members)));
    return twin ? `Looks the same as another card in this batch (${twin.fileName}).` : "";
  }

  async function saveScanCard(card, base) {
    if (scanProblems(card).length) return { ok: false, nextProjects: base };
    patchScanCard(card.key, { status: "saving", error: "" });
    const { error, nextProjects, proj } = await createProject({ ...card.data, source: "scanned form" }, base);
    if (error) {
      patchScanCard(card.key, { status: "ready", error: `Could not save: ${error.message}` });
      return { ok: false, nextProjects };
    }
    patchScanCard(card.key, { status: "saved", savedNum: proj.num });
    return { ok: true, nextProjects };
  }
  async function saveOneScanCard(card) {
    setScanSaving(true);
    await saveScanCard(card, projects);
    setScanSaving(false);
  }
  // Saves only cards with no problems, no duplicate warning and that are real forms;
  // the rest need an explicit per-card Save. Saves run one after another, threading the
  // project list so each gets the next number.
  async function saveAllScanCards() {
    setScanSaving(true);
    let base = projects;
    const ready = scanCards.filter(c => c.status === "ready" && !c.notForm && !scanProblems(c).length && !scanDuplicate(c));
    for (const c of ready) {
      const r = await saveScanCard(c, base);
      base = r.nextProjects;
    }
    setScanSaving(false);
  }
  function closeScanner(force) {
    if (!force && scanCards.some(c => c.status !== "saved")) { setScanDiscardAsk(true); return; }
    scanUrlsRef.current.forEach(u => URL.revokeObjectURL(u));
    scanUrlsRef.current = [];
    setScanCards([]);
    setScanDiscardAsk(false);
    setScanOpen(false);
  }

  function renderScanCard(card) {
    const cf = card.conf || {};
    const unsure = (lvl) => (lvl === "low" || lvl === "unreadable") ? "scan-unsure" : "";
    const editable = card.status === "ready" || card.status === "saving";
    const problems = card.status === "ready" ? scanProblems(card) : [];
    const dup = card.status === "ready" ? scanDuplicate(card) : "";
    const busy = card.status === "saving" || scanSaving;
    const named = normMembers(card.data.members).length;
    const expected = { "Individually": 1, "In pairs": 2, "In groups of three": 3 }[card.workMode];
    return (
      <div key={card.key} className={`scan-card ${card.status}`}>
        {card.url
          ? <a className={`scan-thumb ${card.isImage && !card.thumbBroken ? "" : "pdf"}`} href={card.url} target="_blank" rel="noreferrer" title="Open the original full size">
              {card.isImage && !card.thumbBroken
                ? <img src={card.url} alt="Scanned participation form" onError={() => patchScanCard(card.key, { thumbBroken: true })} />
                : <>{card.isPdf ? "📄" : "🗂️"}<span>{card.isPdf ? "Open PDF" : "Open file"}</span></>}
            </a>
          : <div className="scan-thumb pdf">✍️<span>Manual</span></div>}
        <div className="scan-body">
          <div className="scan-file">{card.fileName}</div>

          {card.status === "reading" && <div className="scan-msg info">⏳ Reading form…</div>}

          {card.status === "error" && <>
            <div className="scan-msg err">⚠ {card.error}</div>
            <div className="scan-actions">
              {card.file && card.retryable && <button className="btn sm" style={{width:"auto"}} disabled={scanSaving} onClick={() => scanOne(card)}>↻ Retry</button>}
              <button className="btn sec sm" style={{width:"auto"}} onClick={() => patchScanCard(card.key, { status:"ready", error:"" })}>✍️ Enter manually</button>
              <button className="proj-act-btn del" onClick={() => removeScanCard(card.key)}>Remove</button>
            </div>
          </>}

          {card.status === "saved" && <div className="scan-msg ok">✅ Saved as project #{card.savedNum} — {card.data.title}</div>}

          {editable && <>
            {card.notForm && <div className="scan-msg warn">This page doesn't look like a participation form. Remove it, or fill it in if it is one.</div>}
            {card.notes && <div className="scan-msg warn">🔎 AI note: {card.notes}</div>}

            <div className="lbl" style={{marginTop:".5rem"}}>Project title</div>
            <input type="text" className={unsure(cf.title)} value={card.data.title}
              onChange={e => editScanField(card.key, "title", e.target.value)} />

            <div className="proj-form-grid" style={{marginTop:".5rem"}}>
              <div>
                <div className="lbl">Department</div>
                <select className={`delib-rec-select ${unsure(cf.department_id)}`} value={card.data.department_id}
                  onChange={e => editScanField(card.key, "department_id", e.target.value)}>
                  <option value="">— Pick a department —</option>
                  {departments.filter(d => d.id).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div>
                <div className="lbl">Category</div>
                <select className={`delib-rec-select ${unsure(cf.cat)}`} value={card.data.cat}
                  onChange={e => editScanField(card.key, "cat", e.target.value)}>
                  <option value="">{card.notSure ? "— Student was not sure: pick one —" : "— Pick a category —"}</option>
                  {catNames().map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            </div>

            <div className="proj-form-grid" style={{marginTop:".5rem"}}>
              <div>
                <div className="lbl">Teacher / Adviser</div>
                <input type="text" className={unsure(cf.advisor_name)} value={card.data.advisor_name}
                  onChange={e => editScanField(card.key, "advisor_name", e.target.value)} />
              </div>
              <div>
                <div className="lbl">Room</div>
                <input type="text" className={unsure(cf.room)} value={card.data.room}
                  onChange={e => editScanField(card.key, "room", e.target.value)} />
              </div>
            </div>

            <div className="lbl" style={{marginTop:".5rem"}}>Students <span style={{fontWeight:400,textTransform:"none",letterSpacing:0}}>· name · grade</span></div>
            {card.data.members.map((m, i) => (
              <div key={i} className="member-row">
                <input type="text" placeholder={`Student ${i + 1}`} className={unsure(cf.members?.[i]?.name)} value={m.name}
                  onChange={e => editScanMember(card.key, i, "name", e.target.value)} />
                <input type="text" placeholder="Gr." className={`member-grade ${unsure(cf.members?.[i]?.grade)}`} value={m.grade}
                  onChange={e => editScanMember(card.key, i, "grade", e.target.value)} />
                {card.data.members.length > 1 &&
                  <button type="button" className="proj-act-btn del" title="Remove student" onClick={() => removeScanMember(card.key, i)}>✕</button>}
              </div>
            ))}
            {card.data.members.length < 6 &&
              <button type="button" className="btn sec sm" style={{width:"auto"}} onClick={() => addScanMember(card.key)}>+ Add student</button>}
            {expected && named !== expected &&
              <div className="scan-msg info">Form says “{card.workMode}” but {named} student{named !== 1 ? "s are" : " is"} listed — check the names.</div>}

            <div className="proj-form-grid" style={{marginTop:".5rem"}}>
              <div>
                <div className="lbl">Project grade</div>
                <input type="text" placeholder={highestGrade(card.data.members) ? `${highestGrade(card.data.members)} (highest student)` : "e.g. 8"}
                  value={card.data.grade} onChange={e => editScanField(card.key, "grade", e.target.value)} />
              </div>
              <div />
            </div>

            <div className="lbl" style={{marginTop:".5rem"}}>What they plan to investigate, test, design or build</div>
            <textarea rows={2} className={unsure(cf.description)} value={card.data.description}
              onChange={e => editScanField(card.key, "description", e.target.value)} />
            <div className="lbl" style={{marginTop:".5rem"}}>Why they chose this project</div>
            <textarea rows={2} className={unsure(cf.motivation)} value={card.data.motivation}
              onChange={e => editScanField(card.key, "motivation", e.target.value)} />

            {problems.length > 0 && <div className="scan-msg err">{problems.map(p => <div key={p}>• {p}</div>)}</div>}
            {dup && <div className="scan-msg warn">⚠ {dup} Save only if it really is a different project.</div>}
            {card.error && <div className="scan-msg err">{card.error}</div>}

            <div className="scan-actions">
              <button className="btn sm" style={{width:"auto"}} disabled={busy || problems.length > 0} onClick={() => saveOneScanCard(card)}>
                {card.status === "saving" ? "Saving…" : dup ? "Save anyway" : "✓ Save project"}
              </button>
              <button className="proj-act-btn del" disabled={busy} onClick={() => removeScanCard(card.key)}>Remove</button>
            </div>
          </>}
        </div>
      </div>
    );
  }

  async function removeProject(pid) {
    const proj = projects.find(p => p.id === pid);
    if (!proj || proj.locked) return;
    setAdminMsg(null);
    const relatedScoreKeys = Object.keys(scores).filter(k => k.endsWith(`_${pid}`));
    const relatedDelibKeys = Object.keys(deliberationNotes).filter(k => k.endsWith(`_${pid}`));
    const sid = currentSchool.id;
    // F11 (SF-14): the DATABASE first — related rows, then the project row LAST (a failure leaves
    // the project in place, never a half-deleted ghost) — and the screen only after it worked.
    // Until 2026-11 the screen changed first, every error was ignored and PROJECT_REMOVED was
    // logged even when nothing had been deleted.
    const depErr = firstErr(await Promise.all([
      supabase.from("scores").delete().eq("school_id", sid).eq("project_id", pid),
      supabase.from("deliberation_notes").delete().eq("school_id", sid).eq("project_id", pid),
      supabase.from("final_decisions").delete().eq("school_id", sid).eq("project_id", pid),
    ]));
    const del = depErr ? { data: null, error: depErr }
      : await supabase.from("projects").delete().eq("school_id", sid).eq("id", pid).select("id");
    if (del.error || !del.data?.length) {
      setAdminMsg({ ok: false, text: `Project #${proj.num} was NOT removed — ${del.error?.message || "nothing was deleted"}. Check your connection and try again.` });
      addItLog("ERROR","ADMIN","PROJECT_REMOVE_FAILED","Could not remove a project",
        { projectId: pid, num: proj.num, step: depErr ? "related rows" : "project row", error: del.error ? errInfo(del.error) : "0 rows" });
      loadScores(sid); loadDelibNotes(sid); loadFinalDecisions(sid); loadProjects(sid);   // show the real state
      return;
    }
    setProjects(p => p.filter(pp => pp.id !== pid));
    if (relatedScoreKeys.length) setScores(p => { const n = {...p}; relatedScoreKeys.forEach(k => delete n[k]); return n; });
    if (relatedDelibKeys.length) setDeliberationNotes(p => { const n = {...p}; relatedDelibKeys.forEach(k => delete n[k]); return n; });
    setFinalDecisions(p => { const n = {...p}; delete n[pid]; return n; });
    // Remove from judge assignments (clean orphaned refs) — a failure here is reported, not hidden.
    const syncErrs = (await Promise.all(judges.filter(j => j.projects.includes(pid)).map(j =>
      supabase.from("judges").update({ projects: j.projects.filter(id => id !== pid) }).eq("school_id", sid).eq("id", j.id)
    ))).filter(r => r.error);
    if (syncErrs.length) addItLog("WARN","ADMIN","JUDGE_ASSIGNMENTS_SYNC_FAILED","A removed project is still on some judges' lists",
      { projectId: pid, failed: syncErrs.length, error: errInfo(syncErrs[0].error) });
    addLog(`Admin removed project #${proj.num}: ${proj.title}`);
    addItLog("WARN","ADMIN","PROJECT_REMOVED","Admin removed a project and all related data",
      { projectId:pid, num:proj.num, title:proj.title, scoresCleared:relatedScoreKeys.length, delibCleared:relatedDelibKeys.length, timestamp:fmtISO(Date.now()) });
  }

  async function toggleProjectLock(pid) {
    const proj = projects.find(p => p.id === pid);
    if (!proj) return;
    const next = !proj.locked;
    setAdminMsg(null);
    // F11: save first; the padlock only changes once the database has it (rule 55).
    const { data, error } = await supabase.from("projects").update({ locked: next })
      .eq("school_id", currentSchool.id).eq("id", pid).select("id");
    if (error || !data?.length) {
      setAdminMsg({ ok: false, text: `Project #${proj.num} was NOT ${next ? "locked" : "unlocked"} — ${error?.message || "nothing was saved"}.` });
      addItLog("ERROR","ADMIN","PROJECT_LOCK_FAILED","Could not change a project's lock",{ projectId: pid, num: proj.num, error: error ? errInfo(error) : "0 rows" });
      return;
    }
    setProjects(p => p.map(pp => pp.id === pid ? { ...pp, locked: next } : pp));
    addLog(`Admin ${next ? "locked" : "unlocked"} project #${proj.num}`);
    addItLog("INFO","ADMIN", next ? "PROJECT_LOCKED" : "PROJECT_UNLOCKED",
      `Admin ${next ? "locked" : "unlocked"} project`,
      { projectId:pid, num:proj.num, title:proj.title, timestamp:fmtISO(Date.now()) });
  }

  // Rule 87: mark / unmark a project as a no-show (the team did not come, or left). Stored as ONE
  // app_settings row that every tablet reads live. Never touches scores: on a project some judges
  // already scored, those scores stay and count, and only the visits nobody made are skipped.
  // Refused once results are finalized.
  async function setProjectNoShow(pid, on) {
    const proj = projects.find(p => p.id === pid);
    const sid = currentSchool?.id;
    if (!proj || !sid || noShowBusy) return;
    setAdminMsg(null);
    if (resultsFinalized) {
      setAdminMsg({ ok: false, text: "Results are finalized — reopen them in the Validation tab before changing a no-show." });
      return;
    }
    const scoredN = Object.keys(scores).filter(k => k.endsWith(`_${pid}`)).length;
    setNoShowBusy(pid);
    // Re-read the stored list first. That narrows — it cannot fully close — the window in which two
    // admins marking different projects at the same instant overwrite each other (last write wins;
    // the realtime reload then shows the real list). Good enough for one or two admins.
    const cur = await withTimeout(supabase.from("app_settings").select("value")
      .eq("school_id", sid).eq("key", "no_show_projects").maybeSingle(), SAVE_TIMEOUT_MS);
    if (cur.error) {
      setNoShowBusy(null);
      setAdminMsg({ ok: false, text: `${projectCode(proj)} was NOT ${on ? "marked as a no-show" : "changed"} — ${cur.error.message || "could not read the current list"}.` });
      addItLog("ERROR","ADMIN","NO_SHOW_SAVE_FAILED","Could not read the no-show list",{ projectId: pid, num: proj.num, on, error: errInfo(cur.error) });
      return;
    }
    const base = parseNoShows(cur.data?.value);
    const next = on ? { ...base, [pid]: nowIso() } : Object.fromEntries(Object.entries(base).filter(([k]) => k !== pid));
    const { error } = await withTimeout(supabase.from("app_settings").upsert({ school_id: sid, key: "no_show_projects", value: JSON.stringify(next) }), SAVE_TIMEOUT_MS);
    setNoShowBusy(null);
    if (error) {
      // Rule 55: nothing changes on screen unless the database has it.
      setAdminMsg({ ok: false, text: `${projectCode(proj)} was NOT ${on ? "marked as a no-show" : "changed"} — ${error.message || "nothing was saved"}. Try again.` });
      addItLog("ERROR","ADMIN","NO_SHOW_SAVE_FAILED","Could not save the no-show list",{ projectId: pid, num: proj.num, on, error: errInfo(error) });
      return;
    }
    setNoShows(next);
    setAdminMsg({ ok: true, text: on
      ? (scoredN
        ? `${projectCode(proj)} is marked as a no-show. The ${scoredN} score${scoredN !== 1 ? "s" : ""} already given still count${scoredN !== 1 ? "" : "s"}; every visit not made yet is skipped. Press "Undo no-show" if the team is back.`
        : `${projectCode(proj)} is marked as a no-show — every judge's tablet now skips it. Press "Undo no-show" if the team arrives.`)
      : `${projectCode(proj)} is back on the judges' lists.` });
    addLog(`Admin ${on ? "marked" : "un-marked"} project #${proj.num} as a no-show`);
    addItLog("INFO","ADMIN", on ? "PROJECT_NO_SHOW" : "PROJECT_NO_SHOW_UNDONE",
      on ? "Project marked as a no-show" : "No-show mark removed",
      { projectId: pid, num: proj.num, code: projectCode(proj), scoresKept: on ? scoredN : undefined,
        noShows: Object.keys(next).filter(id => projects.some(p => p.id === id)).length });
  }

  // ── REGISTRATION ACTIONS ──────────────────────────────────
  // Registration numbers ("JHS-PMA-003") are built server-side by submit_registration();
  // the client only sends the "JHS-PMA" prefix (see handleRegSubmit).

  async function deleteRegSubmission(sub) {
    setAdminMsg(null);
    // F11: check the delete (0 rows is not success — rule 54).
    const { data, error } = await supabase.from("registration_submissions").delete()
      .eq("school_id", currentSchool.id).eq("id", sub.id).select("id");
    if (error || !data?.length) {
      setAdminMsg({ ok: false, text: `Registration ${sub.reg_number} was NOT deleted — ${error?.message || "nothing was deleted"}.` });
      return;
    }
    setRegSubmissions(prev => prev.filter(s => s.id !== sub.id));
    addLog(`Admin deleted registration submission: ${sub.reg_number} — ${sub.student_name}`);
    // N11: the registration also created a PROJECT, which is still judged and listed. It is not
    // removed automatically (it may have been edited or scored) — say where it is.
    const proj = projects.find(p => p.id === sub.project_id);
    if (proj) setAdminMsg({ ok: true, text: `Registration ${sub.reg_number} deleted. Its project #${proj.num} ("${proj.title}") is still on the Projects tab — remove it there if it was a duplicate.` });
  }

  async function generateRegLink() {
    const token = genToken();
    const { error } = await supabase.from("registration_links").insert({ school_id: currentSchool.id, token, active: true });
    if (!error) {
      await loadRegLinks();
      addLog("Admin generated a student registration link");
      addItLog("INFO", "ADMIN", "REG_LINK_GENERATED", "Admin generated student registration link", { token });
    }
  }

  async function deactivateRegLink(linkId) {
    await supabase.from("registration_links").update({ active: false }).eq("school_id", currentSchool.id).eq("id", linkId);
    await loadRegLinks();
    addLog("Admin deactivated student registration link");
    addItLog("INFO", "ADMIN", "REG_LINK_DEACTIVATED", "Admin deactivated student registration link", { linkId });
  }

  async function handleRegSubmit() {
    const f = regForm;
    if (!f.studentName.trim() || !f.gradeLevel.trim() || !f.schoolName.trim()
        || !f.studentEmail.trim() || !f.projectTitle.trim() || !f.category || !f.division
        || !f.isOriginalWork || !f.agreesToRules) {
      setRegFormErr("Please fill in all required fields (*) and check both consent boxes.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.studentEmail.trim())) {
      setRegFormErr("Please enter a valid email address.");
      return;
    }
    if (f.studentEmail.trim().toLowerCase() !== f.emailConfirm.trim().toLowerCase()) {
      setRegFormErr("Email addresses do not match. Please re-enter to confirm.");
      return;
    }
    setRegSubmitting(true);
    setRegFormErr("");
    try {
      // One SECURITY DEFINER call (migration 2026-10b) validates the registration token and
      // creates the project, its private names row and the submission in a single
      // transaction, numbering under a per-school lock. Anonymous visitors cannot write
      // `projects` or `registration_submissions` directly — that is why the old
      // three-step client insert always failed.
      const { data: res, error: rpcErr } = await supabase.rpc("submit_registration", {
        p_token: urlRegToken,
        p_form: {
          student_name:       f.studentName.trim(),
          grade_level:        f.gradeLevel.trim(),
          division:           f.division,
          school_name:        f.schoolName.trim(),
          student_email:      f.studentEmail.trim(),
          contact_number:     f.contactNumber.trim(),
          project_title:      f.projectTitle.trim(),
          category:           f.category,
          project_type:       f.projectType,
          group_members:      f.groupMembers ? f.groupMembers.split("\n").map(s => s.trim()).filter(Boolean) : [],
          advisor_name:       f.advisorName.trim(),
          advisor_email:      f.advisorEmail.trim(),
          school_department:  f.schoolDepartment.trim(),
          description:        f.description.trim(),
          research_question:  f.researchQuestion.trim(),
          hypothesis:         f.hypothesis.trim(),
          needs_electricity:  !!f.needsElectricity,
          special_equipment:  f.specialEquipment.trim(),
          has_trifold:        !!f.hasTrifold,
          is_original_work:   !!f.isOriginalWork,
          agrees_to_rules:    !!f.agreesToRules,
          guardian_name:      f.guardianName.trim(),
          guardian_signature: f.guardianSignature.trim(),
          // "JHS-PMA" — the server appends the next number. The division code is
          // still the hardcoded DIV_CODES map; the category code now comes from
          // the school's own category row.
          reg_prefix: `${DIV_CODES[f.division] || "UNK"}-${categories.find(c => c.name === f.category)?.code || "OTH"}`,
        },
      });
      if (rpcErr || !res?.reg_number) {
        // P0001 messages are written for the student ("link is not active", missing fields).
        setRegFormErr(rpcErr?.code === "P0001" ? rpcErr.message : "Submission failed — please try again or contact the organizer.");
        addItLog("ERROR","DB","REG_SUBMIT_FAILED","submit_registration failed — is migration-2026-10b applied?",
          { code: rpcErr?.code || null, error: rpcErr?.message || "no result" });
        setRegSubmitting(false);
        return;
      }
      const regNumber = res.reg_number;
      const projId    = res.project_id;

      addLog(`New project registered online: "${f.projectTitle.trim()}" — ${regNumber}`);
      addItLog("INFO", "ADMIN", "PROJECT_REGISTERED", "Project submitted via online registration form",
        { regNumber, projectId: projId, title: f.projectTitle.trim(), category: f.category, division: f.division });

      // Send confirmation email — non-critical, failure does not block submission
      try {
        await fetch("/api/send-registration-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            studentEmail: f.studentEmail.trim(),
            advisorEmail: f.advisorEmail.trim(),
            studentName:  f.studentName.trim(),
            regNumber,
            projectTitle: f.projectTitle.trim(),
            category:     f.category,
            division:     f.division,
            // The server looks the school's name + logo up itself (never trusts text from here).
            schoolId:     currentSchool?.id,
          }),
        });
      } catch {
        addItLog("WARN", "SYSTEM", "REG_EMAIL_FAILED", "Registration confirmation email could not be sent",
          { regNumber });   // never the student's email address (rule 69 — F15 / S18)
      }

      setRegSuccess({ regNumber, projectTitle: f.projectTitle.trim(), category: f.category });
    } catch (err) {
      setRegFormErr("An unexpected error occurred. Please try again.");
      addItLog("ERROR", "SYSTEM", "REG_SUBMIT_ERROR", "Registration form submission error", { error: err?.message });
    }
    setRegSubmitting(false);
  }

  // ─── VIEWS ───
  // This school's branding, resolved for the school on screen only (see brandingUrl()).
  const logoUrl      = brandingUrl(branding.logoPath);
  const posterUrl    = brandingUrl(branding.posterPath);
  const brandPending = !!currentSchool && branding.schoolId !== currentSchool.id;

  /* LOADING */
  if (loading && !judge) return (
    <div className="app"><style>{CSS}</style>{backdrop}
      <div className="center">
        <div style={{ textAlign:"center", color:"var(--dim)" }}>
          <div style={{ fontSize:"2.5rem", marginBottom:"1rem" }}>⏳</div>
          <div style={{ fontFamily:"var(--ff-m)", fontSize:".9rem", letterSpacing:".1em" }}>Connecting…</div>
        </div>
      </div>
    </div>
  );

  /* SCHOOL LOADING GATE */
  if (urlSchoolSlug && schoolLoading) return (
    <div className="app"><style>{CSS}</style>
      <div className="center"><div style={{ textAlign:"center", color:"var(--dim)" }}>Loading school…</div></div>
    </div>
  );

  /* SCHOOL UNREACHABLE (F4) — the lookup FAILED (offline / server down) and this device has no
     copy of the school. Not "School Not Found": that told judges whose tablet restarted offline
     that their school did not exist. Retries on its own (effect above). */
  if (urlSchoolSlug && !schoolLoading && !currentSchool && schoolUnreachable) return (
    <div className="app"><style>{CSS}</style>
      <div className="center"><div className="inner">
        <div className="card" data-testid="school-unreachable" style={{ textAlign:"center" }}>
          <div style={{ fontSize:"3rem", marginBottom:".75rem" }}>📡</div>
          <h2 style={{ fontFamily:"var(--ff-d)", color:"var(--navy)", marginBottom:".4rem" }}>Can't reach the server</h2>
          <p style={{ color:"var(--dim)", marginBottom:"1.25rem" }}>
            This device is offline or the server is not answering. Scores saved on this device are safe.
            The page tries again on its own as soon as the connection is back.
          </p>
          <button className="btn" onClick={() => window.location.reload()}>Try again</button>
        </div>
      </div></div>
    </div>
  );

  /* SCHOOL NOT FOUND */
  if (urlSchoolSlug && !schoolLoading && !currentSchool) return (
    <div className="app"><style>{CSS}</style>
      <div className="center"><div className="inner">
        <div className="card" style={{ textAlign:"center" }}>
          <div style={{ fontSize:"3rem", marginBottom:".75rem" }}>🏫</div>
          <h2 style={{ fontFamily:"var(--ff-d)", color:"var(--navy)", marginBottom:".4rem" }}>School Not Found</h2>
          <p style={{ color:"var(--dim)", marginBottom:"1.25rem" }}>No school is registered at <code>/s/{urlSchoolSlug}</code>.</p>
          <button className="btn" onClick={() => window.location.href = "/"}>← Back to Home</button>
        </div>
      </div></div>
    </div>
  );

  /* LANDING */
  // "📲 Install app" top right: when the browser offers to install, or on an iPhone / iPad (steps).
  // Never inside the installed app itself.
  const showInstall = !RUNNING_AS_APP && (installState !== "" || IS_IOS);
  if (view === "landing") return (
    <div className="app"><style>{CSS}</style>{backdrop}
      <div className="glow" />
      {showInstall && (
        <div className="install-bar">
          {installState === "done"
            ? <span className="install-done" role="status" data-testid="install-done">✓ Installed — open Qritiko from its icon</span>
            : <button type="button" className="install-btn" data-testid="install-app" onClick={installApp}>📲 Install app</button>}
        </div>
      )}
      {installHelp && (
        <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) setInstallHelp(false); }}>
          <div className="modal-box info" role="dialog" aria-modal="true" aria-label="Add Qritiko to your Home Screen" data-testid="install-help">
            <div className="ico">📲</div>
            <h2>Add to your Home Screen</h2>
            <ol className="install-steps">
              <li>Tap the <b>Share</b> button ⬆ (a square with an arrow) — at the top of Safari on an iPad, at the bottom on an iPhone.</li>
              <li>Scroll down and tap <b>Add to Home Screen</b>.</li>
              <li>Tap <b>Add</b>. From now on open <b>Qritiko</b> from its icon — it opens {currentSchool?.name || "this school"}.</li>
            </ol>
            <p className="install-note"><b>Do this before you sign in.</b> The Home Screen app keeps its own sign-in, separate from Safari. If you already signed in as a judge in Safari, keep using Safari today.</p>
            <p className="install-note">No “Add to Home Screen”? Open this page in Safari first.</p>
            <button type="button" className="btn" autoFocus onClick={() => setInstallHelp(false)}>Got it</button>
          </div>
        </div>
      )}
      <div className={showInstall ? "center has-install" : "center"} style={{ position:"relative" }}>
        <div className="school-banner">
          <SchoolLogo src={logoUrl} name={currentSchool?.name} size={88} pending={brandPending} />
          <div className="school-name">{currentSchool?.name || <span>Science Fair</span>}</div>
          <div className="school-div" />
        </div>
        <div className="land-badge">🔬 Digital Judging Platform</div>
        <h1 className="land-h1">Judging <span>Portal</span></h1>
        <p className="land-p">A secure, anonymous, and digital evaluation platform for fair and accurate scoring of student science projects.</p>
        {unsentNote && <div className="locked-banner" role="alert" data-testid="unsent-note" style={{ marginBottom:"1rem" }}>⚠ {unsentNote}</div>}
        <div className="role-grid">
          <div className="role-card" onClick={() => setView("judge-register")}>
            <div className="ico"><RolePortrait /></div><h3>I'm a Judge</h3><p>You'll need your judge number and the invite code from your coordinator</p>
          </div>
          {/* Already signed in as this school's admin (e.g. arriving from the email-confirmation
              link) → straight to the dashboard instead of asking for the password again. */}
          <div className="role-card adm" onClick={() => setView(adminHere && session ? "admin-home" : "admin-login")}>
            <div className="ico"><RolePortrait einstein /></div><h3>Admin</h3><p>Monitor progress and manage the event</p>
          </div>
          {isLinkLive() && (
            <div className="role-card pub" onClick={() => setView("public-results")}>
              <div className="ico">🏆</div>
              <div>
                <div className="pub-pill">● LIVE RESULTS</div>
                <h3 style={{ marginBottom:".2rem" }}>View Results Dashboard</h3>
                <p>{shareTitle || defaultResultsTitle}</p>
              </div>
            </div>
          )}
        </div>
        {/* "Is this app up to date?" (2026-12-09) — below the cards, so it never pushes them down. */}
        <div className={`app-version ${appVersion.status}`} data-testid="app-version" data-status={appVersion.status} role="status" aria-live="polite">
          {appVersion.status === "outdated" ? (<>
            <div><b>⚠ A newer version of the app is available.</b></div>
            <div className="app-version-builds">This device: <code>{APP_BUILD}</code> · newest: <code>{appVersion.latest}</code></div>
            {UPDATE_TRIED_AT_LOAD && (
              <div className="app-version-hint" data-testid="update-hint">Still the old version? Close the app completely (swipe it away), then open it again while connected to the internet.</div>
            )}
            <button type="button" className="btn sm" data-testid="update-now" onClick={updateAppNow}>⟳ Update now</button>
          </>) : appVersion.status === "updating" ? (
            <>⟳ Updating — the app restarts in a moment…</>
          ) : appVersion.status === "current" ? (
            <>✓ App up to date · version <code>{APP_BUILD}</code></>
          ) : appVersion.status === "unknown" ? (
            <>Version <code>{APP_BUILD}</code> · could not check for updates (no internet?){" "}
              <button type="button" className="app-version-link" data-testid="version-recheck" onClick={() => checkAppVersion(true)}>Check again</button></>
          ) : (
            <>Checking for updates…</>
          )}
        </div>
        {/* The fair poster goes BELOW the sign-in cards, so it never pushes them off a phone screen. */}
        {posterUrl && (
          <div className="land-poster">
            <BrandPoster src={posterUrl} alt={branding.posterAlt} maxH="min(75vh, 760px)" />
          </div>
        )}
      </div>
    </div>
  );

  // The judge's "How to judge" screen (JUDGE_GUIDE). Rendered by the sign-in and project-list
  // views only — never the scoring screen — on top of the view, which stays mounted.
  const judgeHelpEl = judgeHelp ? (
    <div className="guide-overlay" role="dialog" aria-modal="true" aria-label="How to judge" data-testid="judge-guide">
      <div className="inner">
        <div className="guide-bar">
          <h2>How to judge</h2>
          <button type="button" className="btn sm" style={{ width:"auto" }} onClick={() => setJudgeHelp(false)}>✕ Close</button>
        </div>
        <p className="guide-intro">Nine short steps, with pictures of the real screens. Ask the coordinator if anything looks different on your tablet.</p>
        <GuideSteps steps={JUDGE_GUIDE} />
        <div className="guide-faq card">
          <h3>If something goes wrong</h3>
          {JUDGE_FAQ.map(([q, a]) => (
            <details key={q} className="help-faq"><summary>{q}</summary><div>{a}</div></details>
          ))}
        </div>
        <button type="button" className="btn" onClick={() => setJudgeHelp(false)}>✕ Close — back to the app</button>
      </div>
    </div>
  ) : null;

  /* JUDGE REGISTER */
  if (view === "judge-register") return (
    <div className="app"><style>{CSS}</style>{backdrop}
      <div className="center"><div className="inner">
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:".5rem", marginBottom:".75rem" }}>
          <button className="back" style={{ marginBottom:0 }} onClick={() => { setView("landing"); setRegErr(""); setRegCode(""); setRegName(""); setRegDept(""); }}>← Back</button>
          <button type="button" className="help-link" data-testid="judge-help-open" onClick={() => setJudgeHelp(true)}>❓ How to judge</button>
        </div>
        <div className="card">
          <div style={{ textAlign:"center", marginBottom:"1.5rem" }}>
            <div style={{ fontSize:"2.5rem", marginBottom:".5rem" }}>🔐</div>
            <h2 style={{ fontFamily:"var(--ff-d)", fontSize:"1.5rem", marginBottom:".4rem", color:"var(--navy)" }}>Judge Sign In</h2>
            <p style={{ color:"var(--dim)", fontSize:".95rem" }}>{schoolNumbering()
              ? "Your coordinator gives you a judge number and the invite code before judging starts."
              : "Your coordinator gives you a judge name (like Judge1) and the invite code before judging starts."}</p>
          </div>
          {schoolNumbering() ? (() => {
            // One list for the whole school: the judge types only their number and the
            // department is shown back from it — they can no longer pick the wrong one.
            const num  = judgeNumOf(normJudgeAlias(regName));
            const dept = deptForJudgeNum(num);
            const all  = deptsForJudgeNum(num);
            const top  = topJudgeNumber();
            return (
              <div style={{ marginBottom:"1rem" }}>
                <div className="lbl">Judge Number</div>
                <input type="text" inputMode="numeric" placeholder="e.g. 7" value={regName}
                  onChange={e => { setRegName(e.target.value); setRegErr(""); }}
                  onKeyDown={e => e.key==="Enter" && handleRegister()}
                  style={{ textAlign:"center", fontFamily:"var(--ff-m)", fontSize:"1.1rem" }} />
                {num && dept ? (
                  <div className="judge-num-hit">✓ Judge {num} · <strong>{all.map(d => d.name).join(" + ")}</strong></div>
                ) : num ? (
                  <div className="judge-num-miss">Judge {num} is not on this school's judge list (1–{top}).</div>
                ) : (
                  <p style={{ fontSize:".78rem", color:"var(--dim)", marginTop:".35rem" }}>
                    Your coordinator gave you a judge number. Your department is filled in from it.
                  </p>
                )}
              </div>
            );
          })() : (<>
          <div style={{ marginBottom:"1rem" }}>
            <div className="lbl">Department</div>
            <div style={{ display:"flex", flexDirection:"column", gap:".45rem" }}>
              {departments.map(d => (
                <button key={d.id} type="button"
                  onClick={() => { setRegDept(d.id); setRegErr(""); }}
                  style={{
                    padding:".65rem 1rem", borderRadius:"var(--r)", cursor:"pointer", fontFamily:"var(--ff-b)",
                    fontSize:".95rem", fontWeight: regDept === d.id ? 600 : 400, textAlign:"left",
                    background: regDept === d.id ? "var(--navy)" : "var(--s1)",
                    color:       regDept === d.id ? "#fff"       : "var(--text)",
                    border:`1.5px solid ${regDept === d.id ? "var(--navy)" : "var(--bd)"}`,
                    transition:"all .15s",
                  }}>
                  {regDept === d.id ? "✓ " : ""}{d.name}
                  <span style={{ float:"right", fontSize:".78rem", opacity:.65, fontFamily:"var(--ff-m)" }}>
                    {judges.filter(j => j.department_id === d.id).length}/{d.max_judges} judges
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div style={{ marginBottom:"1rem" }}>
            <div className="lbl">Judge Name</div>
            <input type="text" placeholder="e.g. Judge1" value={regName}
              onChange={e => { setRegName(e.target.value.trim()); setRegErr(""); }}
              onKeyDown={e => e.key==="Enter" && handleRegister()}
              style={{ textAlign:"center", fontFamily:"var(--ff-m)", fontSize:"1.1rem" }} />
            <p style={{ fontSize:".78rem", color:"var(--dim)", marginTop:".35rem" }}>
              Your coordinator assigned you a name like <strong>Judge1</strong>, <strong>Judge2</strong>, etc.
            </p>
          </div>
          </>)}
          <div style={{ marginBottom:"1rem" }}>
            <div className="lbl">Invite Code</div>
            {/* F6 (U10): no autocorrect / spell-check — a corrected code counts as a wrong try. */}
            <input type="text" placeholder="Event invite code" value={regCode}
              autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false}
              onChange={e => { setRegCode(e.target.value.toUpperCase()); setRegErr(""); }}
              onKeyDown={e => e.key==="Enter" && handleRegister()}
              style={{ textAlign:"center", letterSpacing:".18em", fontFamily:"var(--ff-m)", fontSize:"1.1rem" }} />
            <p style={{ fontSize:".78rem", color:"var(--dim)", marginTop:".35rem" }}>
              Get this from your event coordinator or administrator.
            </p>
            {regErr && <div className="err">⚠ {regErr}</div>}
          </div>
          <button className="btn" onClick={handleRegister} disabled={regBusy}>{regBusy ? "Checking…" : "Enter as Judge →"}</button>
          <p style={{ textAlign:"center", fontSize:".72rem", color:"var(--dim)", marginTop:".9rem", lineHeight:1.5 }}>
            🔒 Your session is saved to this device — you can close and reopen the browser without losing your progress.
          </p>
        </div>
      </div></div>
      {judgeHelpEl}
    </div>
  );

  /* JUDGE HOME */
  if (view === "judge-home" && judge) {
    // Grouped by department (in department order) so a shared judge sees PreK, then K-2…
    const deptOrd = (id) => departments.find(d => d.id === id)?.ord ?? 999;
    const myProj = projects.filter(p => judge.projects.includes(p.id))
      .sort((a, b) => deptOrd(a.department_id) - deptOrd(b.department_id) || String(a.num).localeCompare(String(b.num)));
    // No-show projects (rule 87) stay on the list, marked, but are not work left to do — unless this
    // judge already scored it (then it is their scored project, shown with its score as usual).
    const active = myProj.filter(p => !visitSkipped(judge.id, p.id));
    const noShowN = myProj.length - active.length;
    const done   = active.filter(p => hasScored(p.id)).length;
    // 0 projects: 0 %, never NaN (B4). allDone needs at least one project — a judge with nothing
    // assigned used to see "All projects scored!" and the Approve buttons (F8).
    const pct    = active.length ? Math.round((done / active.length) * 100) : 0;
    const allDone = active.length > 0 && done === active.length;
    const drafts = readDrafts();   // unsubmitted work on this device (startScoring/editDraft)
    // Judging schedule (2026-10p): the judge's visits in round order, with the times.
    const myNum    = judgeNumOf(judge.alias);
    const mySched  = scheduleActive() && myNum ? scheduleFor(myNum).filter(s => projects.some(p => p.id === s.project_id)) : [];
    const useSched = mySched.length > 0;
    const nextVisit = useSched ? mySched.find(s => !hasScored(s.project_id) && !visitSkipped(judge.id, s.project_id)) : null;
    const canScore = !locked && !resultsFinalized && !judgeValidations[judge.id];
    const item = (proj, roundLabel) => {
      const scored = hasScored(proj.id);
      const ex = scores[`${judge.id}_${proj.id}`];
      // F13 (U3): a score still waiting on this tablet looks different from one the server has.
      const queued = offlineQueue.some(i => i?.data?.judge_id === judge.id && i?.data?.project_id === proj.id);
      // Rule 87: the admin marked the team absent — nothing to score, the judge moves on.
      if (visitSkipped(judge.id, proj.id)) return (
        <div className={"proj-item is-noshow" + (roundLabel ? " js-item" : "")} data-testid="js-noshow" style={{ cursor:"default", opacity:.6 }}>
          {roundLabel && <div className="js-round">{roundLabel}</div>}
          <div className="proj-num">{projectCode(proj)}</div>
          <div className="proj-info">
            <div className="proj-title">{proj.title}</div>
            <div className="proj-meta">{proj.room ? <><b>Booth {proj.room}</b> · </> : ""}The team is not here — skip this visit</div>
          </div>
          <span className="proj-st st-noshow" title="The coordinator marked this project as a no-show. Nothing to score.">🚫 No-show — skip</span>
        </div>
      );
      return (
        <div className={"proj-item" + (roundLabel ? " js-item" : "")}
          onClick={() => canScore && startScoring(proj.id)}
          style={{ cursor: canScore ? "pointer" : "not-allowed", opacity:scored?.75:1 }}>
          {roundLabel && <div className="js-round">{roundLabel}</div>}
          <div className="proj-num">{projectCode(proj)}</div>
          <div className="proj-info">
            <div className="proj-title">{proj.title}</div>
            <div className="proj-meta">{proj.room ? <><b>Booth {proj.room}</b> · </> : ""}{proj.cat} · Grade {proj.grade}</div>
          </div>
          {drafts[`${judge.id}_${proj.id}`]
            ? <span className="proj-st st-draft" title="Started on this device but not submitted yet">✎ Draft — not submitted</span>
            : scored && queued ? <span className="proj-st st-queued" data-testid="st-queued" title="Saved on this tablet — it is sent as soon as the connection allows">{isFeedbackProject(proj) ? "⏳ Reviewed" : `⏳ ${getTotal(ex, proj)}pts`} — not sent yet</span>
            : scored ? <span className="proj-st st-done">{isFeedbackProject(proj) ? "✓ Reviewed" : `✓ ${getTotal(ex, proj)}pts`}</span>
                  : <span className="proj-st st-pend">Pending →</span>}
        </div>
      );
    };
    return (
      <div className="app"><style>{CSS}</style>{backdrop}
        <div className="center"><div className="inner">
          <div className="jh-top">
            <div>
              <h2 style={{ fontFamily:"var(--ff-d)", fontSize:"1.5rem", marginBottom:".15rem", color:"var(--navy)" }}>My Projects</h2>
              <p style={{ color:"var(--dim)", fontSize:".9rem" }}>Score each project using the rubric</p>
            </div>
            {/* The device stays signed in (by design), so say exactly who and where. */}
            <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", gap:".45rem" }}>
              <div className="alias-tag">👤 {judge.alias} · {deptNames(judgeDeptIds(judge))}</div>
              <button type="button" className="help-link" data-testid="judge-help-open" onClick={() => setJudgeHelp(true)}>❓ How to judge</button>
            </div>
          </div>
          {!isOnline && (
            <div className="offline-banner">
              📵 You're offline — scores are saved locally and will sync when reconnected.
              {offlineQueue.length > 0 && <span className="sync-ct">({offlineQueue.length} pending sync)</span>}
            </div>
          )}
          {locked && <div className="locked-banner">🔒 Judging is currently locked by the administrator.</div>}
          {/* The scoring guide lives on the scoring screen now, per rubric (rubricSettings().guide).
              A fixed card here showed the 42-point sheet's "0 = not present · 3 or 6 = exceptional"
              to judges on every rubric, including the 1–5 forms that have no zero. */}
          <div className="card" style={{ padding:"1.1rem 1.4rem" }}>
            <div style={{ display:"flex", justifyContent:"space-between", marginBottom:".45rem" }}>
              <span style={{ fontSize:".83rem" }}>Your Progress</span>
              <span style={{ fontFamily:"var(--ff-m)", fontSize:".9rem", color:"var(--navy)" }} data-testid="js-progress">{done}/{active.length} scored{noShowN > 0 ? ` · ${noShowN} no-show` : ""}</span>
            </div>
            <div className="pbar" style={{ height:"7px" }}><div className="pfill" style={{ width:`${pct}%`, height:"7px" }} /></div>
          </div>
          {done === 0 && active.length > 0 && (
            <div style={{ background:"var(--blue-l)", border:"1px solid #2563eb20", borderRadius:"var(--r)", padding:".85rem 1.1rem", marginBottom:".85rem", display:"flex", alignItems:"center", gap:".75rem" }}>
              <span style={{ fontSize:"1.3rem" }}>👆</span>
              <div>
                <div style={{ fontWeight:600, fontSize:".9rem", color:"var(--navy)", marginBottom:".1rem" }}>Tap a project to start scoring</div>
                <div style={{ fontSize:".8rem", color:"var(--dim)" }}>Score each criterion using the button options, then submit when done.</div>
              </div>
            </div>
          )}
          {useSched && nextVisit && canScore && (() => {
            const p = projects.find(x => x.id === nextVisit.project_id);
            return p && (
              <div className="js-next" data-testid="js-next" onClick={() => startScoring(p.id)}>
                <div className="js-next-lab">NEXT · R{nextVisit.round_no}{roundTime(nextVisit.round_no) ? ` · ${roundTime(nextVisit.round_no)}` : ""}</div>
                <div className="js-next-code">{projectCode(p)}</div>
                <div className="js-next-title">{p.title}{p.room ? <> · <b>Booth {p.room}</b></> : ""}</div>
                <div className="js-next-go">Open →</div>
              </div>
            );
          })()}
          <div className="card proj-list" data-testid={useSched ? "js-list" : undefined}>
            {useSched ? <>
              {/* Every slot of the morning in order: rounds (with this judge's project, or "free")
                  and the breaks, so the list reads like the printed schedule. */}
              {scheduleSlots.map((slot, i) => {
                if (slot.kind === "break") return (
                  <div key={`b${i}`} className="js-break">☕ {slot.label}{slot.start ? ` · ${slot.start}–${slot.end}` : ""}</div>);
                const e = mySched.find(s => s.round_no === slot.no);
                const p = e && projects.find(x => x.id === e.project_id);
                const label = <>R{slot.no}{slot.start ? <span>{slot.start}</span> : null}</>;
                return p ? <div key={`r${slot.no}`}>{item(p, label)}</div>
                  : <div key={`r${slot.no}`} className="js-free"><span className="js-round">{label}</span> free</div>;
              })}
              {/* Anything assigned outside the schedule (should not happen) is never hidden. */}
              {myProj.filter(p => !mySched.some(s => s.project_id === p.id)).length > 0 && <>
                <div className="jh-dept-head">Other projects</div>
                {myProj.filter(p => !mySched.some(s => s.project_id === p.id)).map(p => <div key={p.id}>{item(p)}</div>)}
              </>}
            </> : myProj.map((proj, i) => {
              // A judge covering several departments (2026-10h) sees a heading per department.
              const showHead = judgeDeptIds(judge).length > 1 && (i === 0 || myProj[i - 1].department_id !== proj.department_id);
              return (
                <div key={proj.id}>
                {showHead && <div className="jh-dept-head">{departments.find(d => d.id === proj.department_id)?.name || "Unassigned"}</div>}
                {item(proj)}
                </div>
              );
            })}
          </div>
          {myProj.length === 0 && (
            <div className="scan-msg warn" data-testid="no-projects" style={{ marginTop:".85rem" }}>
              No projects are assigned to you yet. Tell the coordinator your judge number — your list fills in
              by itself once they assign you.
            </div>
          )}
          {allDone && (
            <div className="all-done">
              <div style={{ fontSize:"2rem", marginBottom:".4rem" }}>🎉</div>
              <div style={{ fontWeight:600, marginBottom:".2rem" }}>All projects scored!</div>
              <div style={{ fontSize:".82rem", color:"var(--dim)" }}>
                Please review and validate the computed results below.
              </div>
            </div>
          )}
          {/* F8 (SF-12): a judge who validated and THEN got a new project could neither score it
              (validated) nor reach Revise (it only showed at 100%). The validated block now shows
              whenever there is a validation. */}
          {(allDone || judgeValidations[judge.id]) && (() => {
            const myVal = judgeValidations[judge.id];
            if (myVal) return (
              <div className="delib-section">
                <div style={{fontFamily:"var(--ff-d)",fontSize:"1.1rem",color:"var(--navy)",marginBottom:".5rem"}}>
                  ✅ Results Validated
                </div>
                <div className={`val-status-pill ${myVal.approved ? "approved" : "concern"}`}>
                  {myVal.approved ? "✓ You approved the computed results" : "⚠ You flagged a concern"}
                </div>
                {myVal.comment && <div style={{fontSize:".82rem",color:"var(--dim)",marginTop:".5rem"}}>Your note: "{myVal.comment}"</div>}
                {done < active.length && !resultsFinalized && (
                  <div className="scan-msg warn" data-testid="new-after-validation" style={{marginTop:".75rem"}}>
                    You have {active.length - done} project{active.length - done !== 1 ? "s" : ""} to score that {active.length - done !== 1 ? "were" : "was"} added after you validated.
                    Press <b>Revise my validation</b> to score {active.length - done !== 1 ? "them" : "it"}, then validate again.
                  </div>
                )}
                {valReviseErr && <div className="err" style={{marginTop:".75rem"}}>⚠ {valReviseErr}</div>}
                <button className="btn sec sm" style={{marginTop:"1rem",width:"auto"}} onClick={async () => {
                  // Delete in the database FIRST and only unlock on screen if a row was really
                  // removed. Until 2026-10-05 this was a fire-and-forget delete that never ran,
                  // and then (RLS admin-only) silently matched 0 rows — the screen said
                  // "revised" while the DB still had the judge validated and locked out.
                  setValReviseErr("");
                  const { data, error } = await judgeWrite("revise_validation",
                    { p_school_id: currentSchool?.id, p_judge_id: judge.id },
                    () => supabase.from("validations").delete()
                      .eq("school_id", currentSchool?.id).eq("judge_id", judge.id).select("judge_id"));
                  // revise_validation() answers { deleted: n }; the direct delete answers the rows.
                  const removed = Array.isArray(data) ? data.length : (data?.deleted || 0);
                  if (error || !removed) {
                    setValReviseErr(resultsFinalized
                      ? "Results are already finalized — your validation can no longer be changed."
                      : "Could not reopen your validation. Check your connection, or ask the admin.");
                    addItLog("ERROR","JUDGE","VALIDATION_REVISE_FAILED","Could not clear validation",
                      { judgeId: judge.id, error: error?.message || "0 rows deleted (RLS / migration 2026-10d not run?)" });
                    return;
                  }
                  setJudgeValidations(p => { const n={...p}; delete n[judge.id]; return n; });
                  addLog(`${judge.alias} reopened their validation`);
                  setShowValForm(false); setValComment("");
                }}>Revise my validation</button>
              </div>
            );
            return (
              <div className="delib-section">
                <div style={{fontFamily:"var(--ff-d)",fontSize:"1.1rem",color:"var(--navy)",marginBottom:".3rem"}}>
                  📋 Validate Computed Results
                </div>
                <p style={{fontSize:".85rem",color:"var(--dim)",marginBottom:"1rem",lineHeight:1.6}}>
                  Review the system-computed rankings and confirm they look correct. If you have a concern, flag it for the admin to review.
                </p>
                <div style={{marginBottom:"1rem"}}>
                  {/* Ranked within each department — never across departments (rule 8). */}
                  {/* Per category (2026-11-16) the rank restarts in each category, under its name —
                      the same award groups that decide the medals (rule 79). */}
                  {judgeDeptIds(judge).filter(id => !isFeedbackDept(id)).flatMap(id =>
                    awardGroups().filter(g => g.deptId === id).flatMap(g =>
                      // A no-show (rule 87) has no average — it is not ranked here either.
                      g.projects.filter(p => myProj.some(mp => mp.id === p.id) && !isNoShow(p.id))
                        .map((p, i) => ({ ...p, _rank: i + 1, _dept: id, _cat: g.cat }))))
                    .map((p, i, arr) => (
                    <div key={p.id}>
                    {judgeDeptIds(judge).length > 1 && (i === 0 || arr[i - 1]._dept !== p._dept) &&
                      <div className="jh-dept-head">{departments.find(d => d.id === p._dept)?.name}</div>}
                    {p._cat !== null && (i === 0 || arr[i - 1]._dept !== p._dept || arr[i - 1]._cat !== p._cat) &&
                      <div data-testid="val-cat-head" style={{fontSize:".75rem",fontWeight:600,color:"var(--navy)",padding:".4rem .75rem .2rem"}}>{p._cat || "No category"}</div>}
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:".55rem .75rem",borderBottom:"1px solid var(--bd)",fontSize:".88rem"}}>
                      <span style={{color:"var(--dim)",fontFamily:"var(--ff-m)",marginRight:".5rem"}}>{p._rank}.</span>
                      <span style={{flex:1}}>
                        {p.title}
                        {minPlacePct > 0 && !placesEligible(p) &&
                          <span className="badge br" style={{marginLeft:".4rem",fontSize:".6rem"}}>below {minPlacePct}%</span>}
                      </span>
                      <span style={{fontFamily:"var(--ff-m)",color:"var(--navy)",fontWeight:600}}>{p.avg ?? "—"} pts</span>
                    </div>
                    </div>
                  ))}
                </div>
                {showValForm && (
                  <div style={{marginBottom:".75rem"}}>
                    <div className="lbl">Comment (optional)</div>
                    <textarea placeholder="Describe your concern or observation..." value={valComment} onChange={e => setValComment(e.target.value)} rows={3} />
                  </div>
                )}
                {valErr && <div className="err" style={{marginBottom:".75rem"}}>⚠ {valErr}</div>}
                {/* F04: say so BEFORE the tap. Validating with unsent scores stops them being
                    sent at all (see submitJudgeValidation), so the buttons wait for the queue. */}
                {queuedForJudge().length > 0 && (
                  <div className="err" style={{marginBottom:".75rem"}} data-testid="val-unsent">
                    ⚠ {queuedForJudge().length} of your score{queuedForJudge().length !== 1 ? "s are" : " is"} still on this device and
                    not sent yet. Press <b>Sync Now</b> above and wait for “All local scores synced” —
                    validating now would stop {queuedForJudge().length !== 1 ? "them" : "it"} from ever reaching the server.
                  </div>
                )}
                <div style={{display:"flex",gap:".65rem",flexWrap:"wrap"}}>
                  <button className="btn sm" style={{width:"auto",background:"var(--green)"}}
                    disabled={queuedForJudge().length > 0} data-testid="val-approve"
                    onClick={() => submitJudgeValidation(true)}>
                    ✓ Approve Results
                  </button>
                  {!showValForm
                    ? <button className="btn sec sm" style={{width:"auto"}} onClick={() => setShowValForm(true)}>⚠ Flag a Concern</button>
                    : <button className="btn danger sm" style={{width:"auto"}} disabled={queuedForJudge().length > 0}
                        onClick={() => submitJudgeValidation(false)}>Submit Concern</button>
                  }
                </div>
              </div>
            );
          })()}
          {deliberationOpen && (
            <div className="delib-section" style={{marginTop:"1rem"}}>
              <div style={{fontFamily:"var(--ff-d)",fontSize:"1.1rem",color:"var(--navy)",marginBottom:".3rem"}}>
                💬 Deliberation Notes
              </div>
              <p style={{fontSize:".85rem",color:"var(--dim)",marginBottom:"1rem",lineHeight:1.6}}>
                Admin has opened deliberation. Add a recommendation and optional comment for each project to help inform the final award decision.
              </p>
              {delibNoteErr && <div className="err" style={{marginBottom:".75rem"}}>⚠ {delibNoteErr}</div>}
              {myProj.map(proj => {
                const noteKey = `${judge.id}_${proj.id}`;
                const existing = deliberationNotes[noteKey];
                const draft = delibDrafts[proj.id] || { comment: existing?.comment || "", rec: existing?.recommendation || "Pending", flagged: existing?.flagged || false };
                return (
                  <div key={proj.id} className="delib-proj">
                    <div className="delib-proj-head">
                      <div>
                        <div style={{fontFamily:"var(--ff-m)",fontSize:".73rem",color:"var(--navy)"}}>{projectCode(proj)}</div>
                        <div style={{fontWeight:600,fontSize:".88rem"}}>{proj.title}</div>
                        <div style={{fontSize:".75rem",color:"var(--dim)"}}>{proj.cat} · Grade {proj.grade}</div>
                      </div>
                      {existing && <span className="delib-submitted">✓ Submitted</span>}
                    </div>
                    <div style={{marginBottom:".5rem"}}>
                      <div className="lbl">Recommendation</div>
                      <select className="delib-rec-select"
                        value={draft.rec}
                        onChange={e => setDelibDrafts(p => ({...p, [proj.id]: {...(delibDrafts[proj.id]||draft), rec: e.target.value}}))}>
                        <option value="Pending">Pending</option>
                        {RECOMMENDATIONS.map(r => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </div>
                    <div style={{marginBottom:".5rem"}}>
                      <div className="lbl">Comment (optional)</div>
                      <textarea rows={2} placeholder="Your observations about this project…"
                        value={draft.comment}
                        onChange={e => setDelibDrafts(p => ({...p, [proj.id]: {...(delibDrafts[proj.id]||draft), comment: e.target.value}}))} />
                    </div>
                    <label className="delib-flag-wrap">
                      <input type="checkbox" checked={draft.flagged || false}
                        onChange={e => setDelibDrafts(p => ({...p, [proj.id]: {...(delibDrafts[proj.id]||draft), flagged: e.target.checked}}))} />
                      <span style={{fontSize:".88rem"}}>🚩 Flag this project for discussion</span>
                    </label>
                    <button className="btn sm" style={{marginTop:".75rem",width:"auto"}}
                      onClick={async () => {
                        const d = delibDrafts[proj.id] || draft;
                        setDelibNoteErr("");
                        // Save first; only show it as submitted once the database has it.
                        const { error } = await judgeWrite("submit_delib_note",
                          { p_school_id: currentSchool?.id, p_judge_id: judge.id, p_project_id: proj.id,
                            p_comment: d.comment, p_recommendation: d.rec, p_flagged: d.flagged || false },
                          () => supabase.from("deliberation_notes").upsert({
                            school_id: currentSchool?.id, judge_id: judge.id, project_id: proj.id,
                            comment: d.comment, recommendation: d.rec, flagged: d.flagged||false,
                          }, { onConflict: "judge_id,project_id" }));
                        if (error) {
                          setDelibNoteErr(`Your note for Project #${proj.num} was NOT saved. Check your connection and try again.`);
                          addItLog("ERROR","JUDGE","DELIB_NOTE_FAILED","Could not save a deliberation note",
                            { judgeId: judge.id, alias: judge.alias, projectId: proj.id, online: navigator.onLine, error: error.code || error.message });
                          return;
                        }
                        const entry = { comment: d.comment, recommendation: d.rec, flagged: d.flagged||false, submittedAt: Date.now() };
                        setDeliberationNotes(p => ({...p, [noteKey]: entry}));
                        addLog(`${judge.alias} submitted deliberation note for Project #${proj.num}`);
                        addItLog("INFO","JUDGE","DELIB_NOTE_SUBMITTED","Judge submitted deliberation note",
                          { judgeId: judge.id, alias: judge.alias, projectId: proj.id, projectNum: proj.num, recommendation: d.rec, flagged: d.flagged||false });
                      }}>
                      {existing ? "Update Note" : "Submit Note"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {offlineQueue.length > 0 && (
            <div className="sync-banner" style={{ marginTop:".85rem" }}>
              <div>
                ⚠ {offlineQueue.length} score{offlineQueue.length!==1?"s":""} saved only on this device — not sent yet. The app keeps trying on its own.
                {/* F3: an item the server keeps refusing (e.g. this judge was removed) says so. */}
                {offlineQueue.some(i => (i.attempts || 0) >= 2) && (
                  <div style={{ marginTop:".3rem", fontWeight:600 }}>The server has not accepted {offlineQueue.filter(i => (i.attempts || 0) >= 2).length === 1 ? "one of them" : "some of them"} after several tries. Do not sign out — tell the coordinator.</div>
                )}
              </div>
              {isOnline && <button className="btn sec sm" style={{width:"auto"}} onClick={flushOfflineQueue}>Sync Now</button>}
            </div>
          )}
          <div className="sync-meta" style={{ marginTop:".3rem", marginBottom:".7rem" }}>
            Sync status: {offlineQueue.length > 0 ? "Pending local saves" : "All local scores synced"} · Last sync: {lastSyncAt ? fmtFull(lastSyncAt) : "Not yet"}
          </div>
          {/* Signing out wipes this device's copy of the session. It must NEVER wipe scores that
              have not reached the database yet (sf_offline_queue) — until 2026-10-05 it did, so an
              offline judge who signed out lost those scores for good. No window.confirm: it is
              blocked when the app is installed. */}
          {offlineQueue.length > 0 ? (
            <div className="locked-banner" style={{ marginTop:".85rem" }}>
              ⚠ {offlineQueue.length} score{offlineQueue.length!==1?"s are":" is"} only on this device. Connect to the internet and
              press <b>Sync Now</b> before signing out — signing out now would lose {offlineQueue.length!==1?"them":"it"}.
            </div>
          ) : judgeSignOutAsk ? (
            <div className="scan-msg warn" style={{ marginTop:".85rem" }}>
              <div style={{ marginBottom:".5rem" }}>You have scored {done} of {active.length} projects. Sign out anyway? Your saved scores stay in the system.</div>
              <div style={{ display:"flex", gap:".5rem", flexWrap:"wrap" }}>
                <button className="btn danger sm" style={{ width:"auto" }} onClick={() => {
                  if (judge?.id) setJudgeSecret(judge.id, null);   // F1: signing out gives up this device's secret
                  setJudgeSignOutAsk(false); setJudge(null);
                  ["sf_judge_id","sf_judge_data","sf_scores_cache"].forEach(k => localStorage.removeItem(k));
                  setView("landing");
                }}>Yes, sign out</button>
                <button className="btn sec sm" style={{ width:"auto" }} onClick={() => setJudgeSignOutAsk(false)}>Keep scoring</button>
              </div>
            </div>
          ) : (
          <button className="btn sec" style={{ marginTop:".85rem" }} onClick={() => {
            if (done < active.length) { setJudgeSignOutAsk(true); return; }
            setJudge(null);
            ["sf_judge_id","sf_judge_data","sf_scores_cache"].forEach(k => localStorage.removeItem(k));
            setView("landing");
          }}>Sign Out</button>
          )}
        </div></div>
        {judgeHelpEl}
      </div>
    );
  }

  /* JUDGE SCORING */
  if (view === "judge-scoring" && scoringPid) {
    const proj = projects.find(p => p.id === scoringPid);
    // F17 (B3 / SF-34): the organiser removed (or moved away) the project this judge has open — a
    // realtime reload dropped it and `proj.title` crashed the whole screen to white. The draft
    // stays on the device; say what happened and offer the way back.
    if (!proj) return (
      <div className="app"><style>{CSS}</style>
        <div className="center" style={{ justifyContent:"flex-start", paddingTop:"2rem" }}>
          <div className="inner">
            <button className="back" onClick={() => setView("judge-home")}>← Back to my projects</button>
            <div className="card" data-testid="project-gone" style={{ textAlign:"center" }}>
              <div style={{ fontSize:"2.2rem", marginBottom:".5rem" }}>📭</div>
              <h2 style={{ fontFamily:"var(--ff-d)", color:"var(--navy)", marginBottom:".4rem" }}>This project is no longer on your list</h2>
              <p style={{ color:"var(--dim)" }}>The organiser removed or moved it. Nothing you already submitted is affected. Go back to your list to continue.</p>
            </div>
          </div>
        </div>
      </div>
    );
    // F4 / SF-09: the school's rubrics could not be loaded and this device has no copy. Never
    // fall back to the built-in 42-point form here — the ratings would be saved under criterion
    // ids the project's real rubric does not have, and count as 0.
    if (proj && !rubricsReady && !isFeedbackProject(proj)) return (
      <div className="app"><style>{CSS}</style>
        <div className="center" style={{ justifyContent:"flex-start", paddingTop:"2rem" }}>
          <div className="inner">
            <button className="back" onClick={() => setView("judge-home")}>← Back to my projects</button>
            <div className="card" data-testid="rubric-unavailable" style={{ textAlign:"center" }}>
              <div style={{ fontSize:"2.2rem", marginBottom:".5rem" }}>📋</div>
              <h2 style={{ fontFamily:"var(--ff-d)", color:"var(--navy)", marginBottom:".4rem" }}>The scoring form could not be loaded</h2>
              <p style={{ color:"var(--dim)", marginBottom:"1.1rem" }}>
                This tablet could not get your department's scoring form from the server. Check the Wi-Fi and press
                Try again. Nothing you have already scored is affected.
              </p>
              <button className="btn" onClick={() => loadRubrics(currentSchool?.id)}>Try again</button>
            </div>
          </div>
        </div>
      </div>
    );
    const rs = isFeedbackProject(proj) ? {} : rubricSettings(projRubric(proj));
    const factor = Number(rs.factor) || 0;   // the elementary form: ratings × 2.5
    return (
      <div className="app"><style>{CSS}</style>{backdrop}
        <div className="center" style={{ justifyContent:"flex-start", paddingTop:"2rem" }}>
          <div className="inner">
            <button className="back" onClick={() => setView("judge-home")}>← Back to my projects</button>
            {!isOnline && (
              <div className="offline-banner">
                📵 Offline — score will be saved locally and synced when reconnected.
              </div>
            )}
            {offlineQueue.length > 0 && (
              <div className="sync-banner">
                ⚠ {offlineQueue.length} score{offlineQueue.length!==1?"s":""} waiting on this device to be sent — the app keeps trying on its own.
              </div>
            )}
            <div className="sc-header">
              {/* The code is what the judge matches against the booth sign and their schedule,
                  so it is the most prominent thing on the card (2026-10-21). */}
              <div className="sc-code">{projectCode(proj)}</div>
              <h2>{proj.title}</h2>
              <div style={{ fontSize:".78rem", color:"var(--dim)", marginTop:".35rem" }}>
                {proj.cat}{proj.grade ? ` · Grade ${proj.grade}` : ""}{departments.find(d => d.id === proj.department_id) ? ` · ${departments.find(d => d.id === proj.department_id).name}` : ""}{proj.room ? ` · Booth ${proj.room}` : ""}
              </div>
              {proj.description && (
                <div style={{ fontSize:".8rem", color:"var(--text)", marginTop:".5rem", lineHeight:1.45 }}>{proj.description}</div>
              )}
            </div>
            {draftRestoredAt && (
              <div className="sc-draft-note" data-testid="draft-restored">
                <span>✎ Your unsubmitted answers from {fmt(draftRestoredAt)} were kept on this device. Check them, then submit.</span>
                <button type="button" className="btn sec sm" style={{ width:"auto" }} onClick={discardDraft}>Discard draft</button>
              </div>
            )}
            {rs.guide && <div className="sc-guide" data-testid="sc-guide">{rs.guide}</div>}
            {/* Comment-only department (PreK / K-2): no rubric, no total, no ranking.
                The judge gives a commendation — from the list or in their own words. */}
            {isFeedbackProject(proj) ? (
              <>
                <div className="fb-banner">
                  🌟 <strong>This group is not scored.</strong> Every project here is a winner.
                  Choose a commendation that fits what you saw, and add a comment if you would like to.
                </div>
                <div className="card">
                  <div className="lbl" style={{ marginBottom:".5rem" }}>Commendation</div>
                  <div className="fb-chips">
                    {COMMENDATIONS.map(c => (
                      <button key={c} type="button"
                        className={"fb-chip" + (draftCommend === c ? " selected" : "")}
                        onClick={() => editDraft({ commendation: c })}>{c}</button>
                    ))}
                  </div>
                  <div className="lbl" style={{ margin:".9rem 0 .35rem" }}>…or write your own</div>
                  <input type="text" maxLength={60} placeholder="e.g. Best Volcano in the Whole School"
                    value={draftCommend}
                    onChange={e => editDraft({ commendation: e.target.value })} />
                </div>
              </>
            ) : projRubric(proj).map((r, ri, all) => {
              if (r.id === "abstract" && !requiresAbstract(proj)) return null;
              // Item-by-item rubrics (the 20-item form) group their criteria in sections.
              const head = r.section && (ri === 0 || all[ri - 1].section !== r.section) ? r.section : null;
              return (
                <div key={r.id}>
                {head && <div className="rub-section-head">{head}</div>}
                <div className="rub-item" id={`rub-${r.id}`}>
                  <div className="rub-top">
                    <span className="rub-lbl">{r.label}</span>
                    {/* On the ×2.5 form show the RATING the judge gave ("3 / 5"); the points are
                        under each button and in the total's working. */}
                    <span className="rub-val">{draftSc[r.id] !== undefined ? (factor ? ratingOf(rs, draftSc[r.id]) : draftSc[r.id]) : "—"} / {factor ? ratingOf(rs, r.max) : r.max}</span>
                  </div>
                  {r.desc && <div className="rub-desc">{r.desc}</div>}
                  <div className="rub-steps">
                    {r.steps.map((v, i) => {
                      const lab = stepLabel(r, v, i);
                      return (
                        <button key={v} type="button"
                          className={"rub-step-btn" + (draftSc[r.id] === v ? " selected" : "") + (lab ? " labelled" : "") + (lab && factor ? " rated" : "")}
                          onClick={() => editDraft({ criteria: { ...draftSc, [r.id]: v } })}>
                          {lab ? <><span className="rub-step-lab">{lab}</span><span className="rub-step-pts">{factor ? `${v} pts` : v}</span></> : v}
                        </button>
                      );
                    })}
                  </div>
                </div>
                </div>
              );
            })}
            {hasZeroScore() && (
              <div className="val-tie-alert" style={{ marginBottom:"1rem" }}>
                ⚠️ <strong>Grades 5 and up must have no zeroes.</strong> Please review your scores — at least one criterion is scored 0.
              </div>
            )}
            {rs.feedback === "strength_next" ? (
              // The elementary form's comment boxes: one strength + one helpful next step.
              <div className="card" data-testid="sc-feedback">
                <div className="lbl">Strength / What the student did well</div>
                <textarea rows={3} value={draftFb.strength} placeholder="Positive feedback…"
                  onChange={e => editDraft({ feedback: { ...draftFb, strength: e.target.value } })} />
                <div className="lbl" style={{ marginTop:".8rem" }}>Next step / Suggestion for improvement</div>
                <textarea rows={3} value={draftFb.next_step} placeholder="One helpful next step…"
                  onChange={e => editDraft({ feedback: { ...draftFb, next_step: e.target.value } })} />
              </div>
            ) : (
              <div className="card">
                <div className="lbl">{isFeedbackProject(proj) ? "Comment for the students (optional)" : (rs.commentsLabel || "Judge Notes (Optional)")}</div>
                <textarea placeholder={isFeedbackProject(proj)
                  ? "Something encouraging they can read later…"
                  : (rs.commentsHint || "Add observations about this project…")}
                  value={draftNotes} onChange={e => editDraft({ notes: e.target.value })} />
              </div>
            )}
            {rs.safety && (
              <div className="card" data-testid="sc-safety">
                <div className="lbl">Safety / rule concern?</div>
                <div className="sc-safety">
                  <button type="button" className={draftSafety ? "" : "on-no"} onClick={() => editDraft({ safety: false })}>No</button>
                  <button type="button" className={draftSafety ? "on-yes" : ""} onClick={() => editDraft({ safety: true })}>⚠ Yes — notify the Science Fair Committee</button>
                </div>
                {draftSafety && <div className="hb-note" style={{ marginTop:".45rem" }}>The organiser sees this on their Alerts screen as soon as you submit. Please also tell a committee member.</div>}
              </div>
            )}
            {!isFeedbackProject(proj) && (
              <div className="sc-total">
                <div><div className="lbl">Total Score</div>
                  <div style={{ fontSize:".76rem", color:"var(--dim)" }}>Out of {maxDraftScore()} points</div>
                  {/* The paper form's own arithmetic, so the /100 is never a mystery. */}
                  {factor > 0 && <div className="sc-working" data-testid="sc-working">
                    Ratings {+(draftTotal() / factor).toFixed(2)} / {+(maxDraftScore() / factor).toFixed(2)} × {factor} = {draftTotal()} / {maxDraftScore()}
                  </div>}
                </div>
                <div className="sc-total-num">{draftTotal()}</div>
              </div>
            )}
            <button className="btn" onClick={submitScore} disabled={!allMoved() || hasZeroScore() || scoreSaving}>
              {scoreSaving ? "Saving…" : isFeedbackProject(proj) ? "Submit Review →" : "Submit Score →"}
            </button>
            {scoreErr && <div className="err" role="alert" style={{ marginTop:".6rem" }}>⚠ {scoreErr}</div>}
            {/* F13 (U2): a greyed Submit used to give no hint — say how many are left and jump there. */}
            {!isFeedbackProject(proj) && missingItems().length > 0 && (
              <button type="button" className="items-left" data-testid="items-left"
                onClick={() => document.getElementById(`rub-${missingItems()[0].id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}>
                {missingItems().length} item{missingItems().length !== 1 ? "s" : ""} still to rate — show me the first one
              </button>
            )}
            {isFeedbackProject(proj) && !allMoved() && (
              <p style={{ textAlign:"center", fontSize:".72rem", color:"var(--dim)", marginTop:".4rem" }}>Choose or write a commendation to finish.</p>
            )}
            {hasZeroScore() && <p style={{ textAlign:"center", fontSize:".72rem", color:"var(--red)", marginTop:".4rem" }}>Remove all zero scores before submitting (Grades 5+ rule).</p>}
            <p style={{ textAlign:"center", fontSize:".72rem", color:"var(--dim)", marginTop:".7rem" }}>You may revise this before judging closes.</p>
          </div>
        </div>
      </div>
    );
  }

  /* PUBLIC REGISTRATION FORM */
  if (view === "public-register") {
    if (loading || !regTokenChecked) return (
      <div className="app"><style>{CSS}</style>
        <div className="center">
          <div style={{ textAlign:"center", color:"var(--dim)" }}>
            <div style={{ fontSize:"2.5rem", marginBottom:"1rem" }}>⏳</div>
            <div style={{ fontFamily:"var(--ff-m)", fontSize:".9rem", letterSpacing:".1em" }}>Loading…</div>
          </div>
        </div>
      </div>
    );

    if (!regTokenData) return (
      <div className="app"><style>{CSS}</style>
        <div className="reg-wrap">
          <div className="reg-inner">
            <div className="reg-hero">
              <SchoolLogo src={logoUrl} name={currentSchool?.name} size={64} pending={brandPending} className="reg-logo" />
              <div className="school-name">{currentSchool?.name || "Science Fair"}</div>
            </div>
            <div className="reg-invalid-banner">
              <div style={{ fontSize:"2rem", marginBottom:".75rem" }}>🔗</div>
              <h3 style={{ fontFamily:"var(--ff-d)", color:"var(--red)", marginBottom:".5rem" }}>Registration Link Invalid</h3>
              <p style={{ color:"var(--dim)", fontSize:".92rem" }}>
                This registration link is no longer active or does not exist. Please contact your event organizer for a new link.
              </p>
            </div>
          </div>
        </div>
      </div>
    );

    if (regSuccess) return (
      <div className="app"><style>{CSS}</style>
        <div className="reg-wrap">
          <div className="reg-inner">
            <div className="reg-hero">
              <SchoolLogo src={logoUrl} name={currentSchool?.name} size={64} pending={brandPending} className="reg-logo" />
              <div className="school-name">{currentSchool?.name || "Science Fair"}</div>
            </div>
            <div className="card reg-success">
              <div className="ico">🎉</div>
              <h2>Registration Successful!</h2>
              <p style={{ color:"var(--dim)", fontSize:".95rem", marginBottom:"1.25rem" }}>
                Your project has been registered for the Science Fair SY {syText}.
              </p>
              <div className="reg-number-wrap">
                <div className="lbl" style={{ marginBottom:".35rem" }}>Your Registration Number</div>
                <div className="reg-number-display">{regSuccess.regNumber}</div>
                <div style={{ fontSize:".82rem", color:"var(--dim)", marginTop:".35rem" }}>
                  Write this number on your project trifold board.
                </div>
              </div>
              <div style={{ background:"var(--s1)", border:"1px solid var(--bd)", borderRadius:10, padding:"1rem", marginBottom:"1rem", textAlign:"left" }}>
                <div className="lbl" style={{ marginBottom:".4rem" }}>Project Summary</div>
                <div style={{ fontWeight:600, marginBottom:".2rem" }}>{regSuccess.projectTitle}</div>
                <div style={{ fontSize:".88rem", color:"var(--dim)" }}>{regSuccess.category}</div>
              </div>
              <div className="val-tie-alert" style={{ marginBottom:"1rem" }}>
                <span style={{ fontSize:"1.1rem" }}>📧</span>
                <span style={{ fontSize:".9rem" }}>A confirmation email has been sent to your registered email address.</span>
              </div>
              <p style={{ fontSize:".82rem", color:"var(--dim)" }}>
                Bring your trifold board with registration number <strong style={{ fontFamily:"var(--ff-m)" }}>{regSuccess.regNumber}</strong> to the science fair venue on event day.
              </p>
            </div>
          </div>
        </div>
      </div>
    );

    return (
      <div className="app"><style>{CSS}</style>
        <div className="reg-wrap">
          <div className="reg-inner">
            <div className="reg-hero">
              <SchoolLogo src={logoUrl} name={currentSchool?.name} size={72} pending={brandPending} className="reg-logo" />
              <div className="school-name">{currentSchool?.name || "Science Fair"}</div>
              <h1 style={{ fontFamily:"var(--ff-d)", fontSize:"clamp(1.4rem,4vw,1.9rem)", color:"var(--navy)", margin:"1rem 0 .4rem" }}>Science Fair Registration</h1>
              <p style={{ color:"var(--dim)", fontSize:".9rem" }}>SY {syText} · Required fields are marked <span style={{ color:"var(--red)" }}>*</span></p>
            </div>
            <BrandPoster src={posterUrl} alt={branding.posterAlt} maxH="min(45vh, 420px)" />

            {/* Instructions */}
            <div className="reg-instructions">
              <div className="reg-instructions-title">📋 Online Registration Instructions</div>
              <ol>
                <li>Fill out the online registration form and provide all required details <strong>accurately</strong>.</li>
                <li>Complete all fields marked with an <strong style={{ color:"var(--red)" }}>asterisk (*)</strong> as they are required in order to proceed.</li>
                <li><strong>Review all information carefully</strong> before submitting the form.</li>
                <li>If a student does not have an email address, you may <em>use the teacher's email instead</em>.</li>
                <li>Ensure that the email address is <strong>written correctly</strong> to avoid any errors.</li>
                <li>After submitting, you will receive an <strong>automatic confirmation email</strong> containing the student's registration number and assigned category.</li>
                <li><strong>Save or keep the confirmation message</strong> for your records.</li>
                <li>If you have any questions or need assistance, please feel free to ask.</li>
              </ol>
            </div>

            {regFormErr && <div className="locked-banner" style={{ marginBottom:"1rem" }}>⚠ {regFormErr}</div>}

            {/* Section 1 — Student Information */}
            <div className="reg-section">
              <div className="reg-section-title">👤 Student Information</div>
              <div className="reg-field">
                <div className="lbl">Full Name <span className="reg-req">*</span></div>
                <input type="text" placeholder="e.g. Maria Santos" value={regForm.studentName}
                  onChange={e => setRegForm(p => ({...p, studentName: e.target.value}))} />
              </div>
              <div className="reg-field">
                <div className="lbl">Grade Level <span className="reg-req">*</span></div>
                <input type="text" placeholder="e.g. 7, 10, 12" value={regForm.gradeLevel}
                  onChange={e => setRegForm(p => ({...p, gradeLevel: e.target.value}))} />
              </div>
              <div className="reg-field">
                <div className="lbl">Division <span className="reg-req">*</span></div>
                <div className="reg-radio-group">
                  {DIVISIONS.map(d => (
                    <label key={d} className={`reg-radio-item${regForm.division === d ? " sel" : ""}`}>
                      <input type="radio" name="division" value={d} checked={regForm.division === d}
                        onChange={() => setRegForm(p => ({...p, division: d}))} />
                      {d}
                    </label>
                  ))}
                </div>
              </div>
              <div className="reg-field">
                <div className="lbl">School Name <span className="reg-req">*</span></div>
                <input type="text" placeholder={currentSchool?.name ? `e.g. ${currentSchool.name}` : "Your school's name"} value={regForm.schoolName}
                  onChange={e => setRegForm(p => ({...p, schoolName: e.target.value}))} />
              </div>
              <div className="reg-field">
                <div className="lbl">Student Email Address <span className="reg-req">*</span></div>
                <input type="email" placeholder="yourname@school.org" value={regForm.studentEmail}
                  onChange={e => setRegForm(p => ({...p, studentEmail: e.target.value}))} />
                <div style={{ fontSize:".78rem", color:"var(--dim)", marginTop:".3rem" }}>
                  Use your school email (e.g. yourname@school.org). If you don't have one, use your teacher's email address.
                </div>
              </div>
              <div className="reg-field">
                <div className="lbl">Confirm Email Address <span className="reg-req">*</span></div>
                <input type="email" placeholder="Re-enter email address" value={regForm.emailConfirm}
                  onChange={e => setRegForm(p => ({...p, emailConfirm: e.target.value}))}
                  onPaste={e => e.preventDefault()} />
                {regForm.emailConfirm && regForm.studentEmail && (
                  <div style={{ fontSize:".78rem", marginTop:".3rem",
                    color: regForm.studentEmail.trim().toLowerCase() === regForm.emailConfirm.trim().toLowerCase()
                      ? "var(--green)" : "var(--red)" }}>
                    {regForm.studentEmail.trim().toLowerCase() === regForm.emailConfirm.trim().toLowerCase()
                      ? "✓ Emails match" : "✗ Emails do not match"}
                  </div>
                )}
              </div>
              <div className="reg-field">
                <div className="lbl">Contact Number</div>
                <input type="text" placeholder="e.g. 09XX-XXX-XXXX" value={regForm.contactNumber}
                  onChange={e => setRegForm(p => ({...p, contactNumber: e.target.value}))} />
              </div>
            </div>

            {/* Section 2 — Project Information */}
            <div className="reg-section">
              <div className="reg-section-title">🔬 Project Information</div>
              <div className="reg-field">
                <div className="lbl">Project Title <span className="reg-req">*</span></div>
                <input type="text" placeholder="Enter your project title" value={regForm.projectTitle}
                  onChange={e => setRegForm(p => ({...p, projectTitle: e.target.value}))} />
              </div>
              <div className="reg-field">
                <div className="lbl">Category <span className="reg-req">*</span></div>
                <div className="reg-radio-group">
                  {catNames().map(c => (
                    <label key={c} className={`reg-radio-item${regForm.category === c ? " sel" : ""}`}>
                      <input type="radio" name="category" value={c} checked={regForm.category === c}
                        onChange={() => setRegForm(p => ({...p, category: c}))} />
                      {c}
                    </label>
                  ))}
                </div>
              </div>
              <div className="reg-field">
                <div className="lbl">Type of Project <span className="reg-req">*</span></div>
                <div className="reg-radio-group">
                  {["Individual","Group"].map(t => (
                    <label key={t} className={`reg-radio-item${regForm.projectType === t ? " sel" : ""}`}>
                      <input type="radio" name="projectType" value={t} checked={regForm.projectType === t}
                        onChange={() => setRegForm(p => ({...p, projectType: t}))} />
                      {t}
                    </label>
                  ))}
                </div>
              </div>
              {regForm.projectType === "Group" && (
                <div className="reg-field">
                  <div className="lbl">Group Members — one per line (name and grade)</div>
                  <textarea rows={4} placeholder={"Maria Santos, Grade 9\nJuan Dela Cruz, Grade 9"}
                    value={regForm.groupMembers}
                    onChange={e => setRegForm(p => ({...p, groupMembers: e.target.value}))} />
                </div>
              )}
            </div>

            {/* Section 3 — Teacher/Advisor */}
            <div className="reg-section">
              <div className="reg-section-title">👩‍🏫 Teacher / Advisor Information</div>
              <div className="reg-field">
                <div className="lbl">Teacher/Advisor Name</div>
                <input type="text" placeholder="e.g. Ms. Reyes" value={regForm.advisorName}
                  onChange={e => setRegForm(p => ({...p, advisorName: e.target.value}))} />
              </div>
              <div className="reg-field">
                <div className="lbl">Teacher/Advisor Email</div>
                <input type="email" placeholder="advisor@school.org" value={regForm.advisorEmail}
                  onChange={e => setRegForm(p => ({...p, advisorEmail: e.target.value}))} />
              </div>
              <div className="reg-field">
                <div className="lbl">School/Department</div>
                <input type="text" placeholder="e.g. Science Department" value={regForm.schoolDepartment}
                  onChange={e => setRegForm(p => ({...p, schoolDepartment: e.target.value}))} />
              </div>
            </div>

            {/* Section 4 — Project Details */}
            <div className="reg-section">
              <div className="reg-section-title">📄 Project Details</div>
              <div className="reg-field">
                <div className="lbl">Brief Project Description (2–3 sentences)</div>
                <textarea rows={3} placeholder="Describe your project briefly…"
                  value={regForm.description}
                  onChange={e => setRegForm(p => ({...p, description: e.target.value}))} />
              </div>
              <div className="reg-field">
                <div className="lbl">Research Question or Problem Statement</div>
                <textarea rows={2} placeholder="What question are you trying to answer?"
                  value={regForm.researchQuestion}
                  onChange={e => setRegForm(p => ({...p, researchQuestion: e.target.value}))} />
              </div>
              <div className="reg-field">
                <div className="lbl">Hypothesis (if applicable)</div>
                <textarea rows={2} placeholder="If [this], then [that] because [reason]…"
                  value={regForm.hypothesis}
                  onChange={e => setRegForm(p => ({...p, hypothesis: e.target.value}))} />
              </div>
            </div>

            {/* Section 5 — Logistics */}
            <div className="reg-section">
              <div className="reg-section-title">🏗️ Logistics & Submission</div>
              <div className="reg-field">
                <div className="lbl">Do you require electricity for your display?</div>
                <div className="reg-radio-group">
                  {[{v:true,l:"Yes"},{v:false,l:"No"}].map(opt => (
                    <label key={opt.l} className={`reg-radio-item${regForm.needsElectricity === opt.v ? " sel" : ""}`}>
                      <input type="radio" name="needsElectricity" checked={regForm.needsElectricity === opt.v}
                        onChange={() => setRegForm(p => ({...p, needsElectricity: opt.v}))} />
                      {opt.l}
                    </label>
                  ))}
                </div>
              </div>
              <div className="reg-field">
                <div className="lbl">Do you need special equipment or space?</div>
                <input type="text" placeholder="Describe any special requirements (leave blank if none)"
                  value={regForm.specialEquipment}
                  onChange={e => setRegForm(p => ({...p, specialEquipment: e.target.value}))} />
              </div>
              <div className="reg-field">
                <div className="lbl">Will you bring a trifold board?</div>
                <div className="reg-radio-group">
                  {[{v:true,l:"Yes"},{v:false,l:"No"}].map(opt => (
                    <label key={opt.l} className={`reg-radio-item${regForm.hasTrifold === opt.v ? " sel" : ""}`}>
                      <input type="radio" name="hasTrifold" checked={regForm.hasTrifold === opt.v}
                        onChange={() => setRegForm(p => ({...p, hasTrifold: opt.v}))} />
                      {opt.l}
                    </label>
                  ))}
                </div>
              </div>
            </div>

            {/* Section 6 — Consent */}
            <div className="reg-section">
              <div className="reg-section-title">✅ Consent & Agreement</div>
              <div className="reg-field">
                <label className="reg-check-item">
                  <input type="checkbox" checked={regForm.isOriginalWork}
                    onChange={e => setRegForm(p => ({...p, isOriginalWork: e.target.checked}))} />
                  <span className="reg-check-label">
                    I confirm that this project is my/our original work. <span className="reg-req">*</span>
                  </span>
                </label>
              </div>
              <div className="reg-field">
                <label className="reg-check-item">
                  <input type="checkbox" checked={regForm.agreesToRules}
                    onChange={e => setRegForm(p => ({...p, agreesToRules: e.target.checked}))} />
                  <span className="reg-check-label">
                    I agree to follow all science fair rules and guidelines. <span className="reg-req">*</span>
                  </span>
                </label>
              </div>
              <div className="reg-field">
                <div className="lbl">Parent/Guardian Name</div>
                <input type="text" placeholder="Full name of parent or guardian" value={regForm.guardianName}
                  onChange={e => setRegForm(p => ({...p, guardianName: e.target.value}))} />
              </div>
              <div className="reg-field">
                <div className="lbl">Parent/Guardian Signature (type full name)</div>
                <input type="text" placeholder="Type full name as digital signature" value={regForm.guardianSignature}
                  onChange={e => setRegForm(p => ({...p, guardianSignature: e.target.value}))} />
              </div>
            </div>

            {regFormErr && <div className="locked-banner" style={{ marginBottom:"1rem" }}>⚠ {regFormErr}</div>}
            <p style={{ fontSize:".82rem", color:"var(--dim)", textAlign:"center", marginBottom:".75rem" }}>
              Please review all information before submitting. You cannot edit your registration after submission.
            </p>
            <button className="btn" onClick={handleRegSubmit}
              disabled={regSubmitting || !regForm.isOriginalWork || !regForm.agreesToRules}>
              {regSubmitting ? "Submitting…" : "Submit Registration →"}
            </button>
            <p style={{ textAlign:"center", fontSize:".75rem", color:"var(--dim)", marginTop:".75rem", marginBottom:"2rem" }}>
              After submitting, you will receive a registration number and a confirmation email.
            </p>
          </div>
        </div>
      </div>
    );
  }

  /* SCHOOL SELECT — no slug in URL */
  if (view === "school-select") return (
    <div className="app mkt-page"><style>{CSS}</style>{backdrop}
      <div className="glow" />

      {/* NAV */}
      <nav className="mkt-nav">
        <div className="mkt-nav-brand">
          <span className="mkt-ico">⚗️</span> Qritiko <span className="mkt-nav-sub">Science Fair Judging</span>
        </div>
        <button className="btn sm" onClick={() => setView("school-register")}>Register Free →</button>
      </nav>

      {/* HERO */}
      <div className="mkt-hero">
        <div className="mkt-hero-badge">Free for schools</div>
        <h1 className="mkt-h1">Run your science fair,<br /><span>fully digital.</span></h1>
        <p className="mkt-hero-sub">
          From project scoring to final results — one platform built for judges on tablets.
          Works offline. Real-time sync. No spreadsheets.
        </p>
        <div className="mkt-hero-ctas">
          <button className="btn" style={{ width:"auto", padding:".85rem 1.75rem" }} onClick={() => setView("school-register")}>
            Register your school →
          </button>
        </div>
        <div className="mkt-slug-wrap">
          <div className="mkt-slug-label">Already registered? Go to your school</div>
          <div className="mkt-slug-row">
            <span className="mkt-slug-pre">{window.location.origin}/s/</span>
            <input
              type="text"
              className="mkt-slug-field"
              placeholder="your-school-slug"
              value={schoolForm.slug}
              onChange={e => setSchoolForm(f => ({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g,"") }))}
              onKeyDown={e => { if (e.key === "Enter" && schoolForm.slug.trim()) window.location.href = `/s/${schoolForm.slug.trim()}`; }}
            />
            <button className="mkt-slug-go" onClick={() => { if (schoolForm.slug.trim()) window.location.href = `/s/${schoolForm.slug.trim()}`; }}>Go →</button>
          </div>
        </div>
      </div>

      <hr className="mkt-divider" />

      {/* HOW IT WORKS */}
      <div className="mkt-section">
        <div className="mkt-section-title">How it works</div>
        <div className="mkt-section-sub">Set up your fair in minutes, run it with confidence.</div>
        <div className="mkt-steps">
          <div className="mkt-step">
            <div className="mkt-step-num">Step 1</div>
            <div className="mkt-step-ico">🏫</div>
            <h3>Register your school</h3>
            <p>Create a free account. Your school gets its own private URL and admin dashboard instantly.</p>
          </div>
          <div className="mkt-step">
            <div className="mkt-step-num">Step 2</div>
            <div className="mkt-step-ico">📋</div>
            <h3>Set up your event</h3>
            <p>Add projects, configure judge slots, and customize your scoring rubric — all from the admin panel.</p>
          </div>
          <div className="mkt-step">
            <div className="mkt-step-num">Step 3</div>
            <div className="mkt-step-ico">🏆</div>
            <h3>Score and share results</h3>
            <p>Judges score on any device. Averages calculate automatically. Share a live results link when done.</p>
          </div>
        </div>
      </div>

      <hr className="mkt-divider" />

      {/* FEATURES */}
      <div className="mkt-section">
        <div className="mkt-section-title">Everything you need</div>
        <div className="mkt-section-sub">Built for real science fairs, tested in the field.</div>
        <div className="mkt-feats">
          <div className="mkt-feat">
            <div className="mkt-feat-ico">📡</div>
            <div>
              <h4>Real-time sync</h4>
              <p>All judges see live score updates. The admin dashboard refreshes automatically — no manual refresh needed.</p>
            </div>
          </div>
          <div className="mkt-feat">
            <div className="mkt-feat-ico">📱</div>
            <div>
              <h4>Offline-ready PWA</h4>
              <p>Judges can score without internet. Scores queue locally and sync the moment connection returns.</p>
            </div>
          </div>
          <div className="mkt-feat">
            <div className="mkt-feat-ico">📊</div>
            <div>
              <h4>Smart results workflow</h4>
              <p>Automatic averages, tie detection, deliberation workflow, and award assignments — all built in.</p>
            </div>
          </div>
          <div className="mkt-feat">
            <div className="mkt-feat-ico">🔒</div>
            <div>
              <h4>Secure by design</h4>
              <p>PIN-gated admin access, per-judge validation, full audit logs, and isolated data per school.</p>
            </div>
          </div>
          <div className="mkt-feat">
            <div className="mkt-feat-ico">📐</div>
            <div>
              <h4>Custom rubrics</h4>
              <p>Start with the Northeast AZ Regional scoring sheet or build your own criteria from scratch.</p>
            </div>
          </div>
          <div className="mkt-feat">
            <div className="mkt-feat-ico">🎓</div>
            <div>
              <h4>Student registration</h4>
              <p>Share registration links with students. Submissions are linked to projects automatically.</p>
            </div>
          </div>
        </div>
      </div>

      {/* BOTTOM CTA */}
      <div className="mkt-bottom">
        <h2>Ready to go digital?</h2>
        <p>Free for schools. No credit card required. Set up in minutes.</p>
        <button className="mkt-bottom-btn" onClick={() => setView("school-register")}>
          Create school account →
        </button>
      </div>
    </div>
  );

  /* SCHOOL REGISTER */
  if (view === "school-register") return (
    <div className="app"><style>{CSS}</style>{backdrop}
      <div className="center"><div className="inner">
        <button className="back" onClick={() => setView("school-select")}>← Back</button>
        <div className="card">
          <div style={{ textAlign:"center", marginBottom:"1.5rem" }}>
            <div style={{ fontSize:"2.5rem", marginBottom:".5rem" }}>🏫</div>
            <h2 style={{ fontFamily:"var(--ff-d)", fontSize:"1.5rem", color:"var(--navy)", marginBottom:".4rem" }}>Register Your School</h2>
            <p style={{ color:"var(--dim)", fontSize:".92rem" }}>Set up a free science fair account for your school.</p>
          </div>
          <div style={{ marginBottom:"1rem" }}>
            <div className="lbl">School Name</div>
            <input type="text" placeholder="e.g. Lincoln Middle School" value={schoolForm.name}
              onChange={e => {
                const n = e.target.value;
                // ≤50 chars, no leading/trailing dash — create_school() enforces the same rule.
                const slug = n.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0, 50).replace(/-+$/,"");
                setSchoolForm(f => ({ ...f, name: n, slug }));
              }} />
          </div>
          <div style={{ marginBottom:"1rem" }}>
            <div className="lbl">School URL</div>
            {/* type="text" matters: the input styles are keyed on it. min-width:0 + the
                ellipsis keep the row inside the card on phones. */}
            <div style={{ display:"flex", minWidth:0 }}>
              <span style={{ padding:".75rem .6rem .75rem .9rem", background:"var(--s2)", border:"1.5px solid var(--bd)", borderRadius:"10px 0 0 10px", color:"var(--dim)", fontSize:".9rem", whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis", maxWidth:"55%", flexShrink:1 }}>
                {window.location.host}/s/
              </span>
              <input type="text" style={{ borderRadius:"0 10px 10px 0", borderLeft:"none", flex:1, minWidth:0 }}
                placeholder="my-school" maxLength={50}
                value={schoolForm.slug}
                onChange={e => setSchoolForm(f => ({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g,"") }))} />
            </div>
          </div>
          <div style={{ marginBottom:"1rem" }}>
            <div className="lbl">Admin Email</div>
            <input type="email" placeholder="admin@myschool.edu" value={schoolForm.email}
              onChange={e => setSchoolForm(f => ({ ...f, email: e.target.value }))} />
          </div>
          <div style={{ marginBottom:"1rem" }}>
            <div className="lbl">Password</div>
            <input type="password" placeholder="At least 8 characters" value={schoolForm.password}
              onChange={e => setSchoolForm(f => ({ ...f, password: e.target.value }))} />
          </div>
          <div style={{ marginBottom:"1rem" }}>
            <div className="lbl">Confirm Password</div>
            <input type="password" placeholder="Re-enter password" value={schoolForm.confirmPass}
              onChange={e => setSchoolForm(f => ({ ...f, confirmPass: e.target.value }))} />
          </div>
          <div style={{ marginBottom:"1rem" }}>
            <div className="lbl">Admin PIN</div>
            <input type="password" inputMode="numeric" placeholder="4-8 digits" value={schoolForm.adminPin}
              onChange={e => setSchoolForm(f => ({ ...f, adminPin: e.target.value.replace(/\D/g,"").slice(0,8) }))} />
            <div style={{ fontSize:".76rem", color:"var(--dim)", marginTop:".3rem", lineHeight:1.45 }}>
              Separate from your password. Guards <strong>Reset All Data</strong>, the IT Logs tab and
              judge device transfers. Stored encrypted (hashed) — nobody, including us, can read it back,
              so keep a note of it.
            </div>
          </div>
          <div style={{ marginBottom:"1.25rem" }}>
            <div className="lbl">Confirm Admin PIN</div>
            <input type="password" inputMode="numeric" placeholder="Re-enter PIN" value={schoolForm.confirmPin}
              onChange={e => setSchoolForm(f => ({ ...f, confirmPin: e.target.value.replace(/\D/g,"").slice(0,8) }))} />
          </div>
          {schoolFormErr && <div className="err" style={{ marginBottom:"1rem" }}>⚠ {schoolFormErr}</div>}
          {schoolCreatedNeedsConfirm ? (
            <div className="scan-msg ok" style={{ fontSize:".9rem", padding:"1rem" }}>
              <div style={{ fontWeight:700, marginBottom:".35rem" }}>✅ School created</div>
              <div>Check <b>{schoolForm.email}</b> and click the confirmation link. Then open your school&apos;s page and sign in as admin:</div>
              <div style={{ fontFamily:"var(--ff-m)", margin:".5rem 0", wordBreak:"break-all" }}>
                {window.location.origin}/s/{schoolCreatedNeedsConfirm}
              </div>
              <a className="btn sm" style={{ width:"auto", display:"inline-block", textDecoration:"none" }}
                href={`/s/${schoolCreatedNeedsConfirm}`}>Go to my school page →</a>
            </div>
          ) : (
          <button className="btn" disabled={schoolRegistering} onClick={async () => {
            const { name, slug, email, password, confirmPass, adminPin, confirmPin } = schoolForm;
            if (!name.trim() || !slug.trim() || !email.trim() || !password) {
              setSchoolFormErr("Please fill in all fields."); return;
            }
            if (password !== confirmPass) {
              setSchoolFormErr("Passwords do not match."); return;
            }
            if (password.length < 8) {
              setSchoolFormErr("Password must be at least 8 characters."); return;
            }
            // (Was /^d{4,8}$/ — missing backslash — which rejected every numeric PIN, so no
            // school could sign up from 2026-09-25 to 2026-10-05.)
            if (!/^\d{4,8}$/.test(adminPin)) {
              setSchoolFormErr("Admin PIN must be 4-8 digits."); return;
            }
            if (adminPin !== confirmPin) {
              setSchoolFormErr("Admin PIN and confirmation do not match."); return;
            }
            if (/^(\d)\1+$/.test(adminPin) || adminPin === "1234" || adminPin === "12345678") {
              setSchoolFormErr("Choose a less predictable PIN (not 0000, 1111, 1234, ...)."); return;
            }
            const cleanSlug = slug.trim().toLowerCase();
            if (!/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(cleanSlug)) {
              setSchoolFormErr("School URL: 3–50 lowercase letters, numbers or dashes (not starting/ending with a dash)."); return;
            }
            setSchoolRegistering(true); setSchoolFormErr("");
            // 0. Check the URL BEFORE creating an account, so a taken URL never leaves an
            //    orphan login behind.
            const { data: taken } = await supabase.from("schools").select("id").eq("slug", cleanSlug).limit(1);
            if (taken && taken.length) {
              setSchoolFormErr("That school URL is already taken. Choose another."); setSchoolRegistering(false); return;
            }
            // 1. Create the login (or reuse the one from a failed earlier attempt). With
            //    "Confirm email" on, signUp() returns a user but NO session; create_school()
            //    handles that case.
            let user, hasSession;
            if (pendingSignup && pendingSignup.email === email.trim().toLowerCase()) {
              user = { id: pendingSignup.userId }; hasSession = pendingSignup.hasSession;
            } else {
              // emailRedirectTo: the confirmation link lands on the new school's page (and signs
              // the admin in). Without it Supabase uses its "Site URL", which defaulted to
              // http://localhost:3000 — the first real school landed on a dead page. The URL must
              // be allowed in Supabase → Authentication → URL Configuration (https://qritiko.com/**).
              const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
                email: email.trim(), password,
                options: { emailRedirectTo: `${window.location.origin}/s/${cleanSlug}` },
              });
              if (signUpErr) { setSchoolFormErr(signUpErr.message); setSchoolRegistering(false); return; }
              user = signUpData?.user;
              hasSession = !!signUpData?.session;
              if (!user) { setSchoolFormErr("Sign-up did not return a user. Please try again."); setSchoolRegistering(false); return; }
              setPendingSignup({ email: email.trim().toLowerCase(), userId: user.id, hasSession });
            }
            // 2. Create the school, its owner link, settings, departments and rubric in ONE
            //    server-side transaction (migration 2026-10c). Direct inserts into
            //    schools / school_admins are closed: they let anyone make themselves admin
            //    of any school. Works with or without a session (email confirmation).
            const { data: school, error: schoolErr } = await supabase.rpc("create_school", {
              p_user_id:     user.id,
              p_name:        name.trim(),
              p_slug:        cleanSlug,
              p_invite_code: genToken().slice(0,8).toUpperCase(),
              p_admin_pin:   adminPin,
              p_rubric:      DEFAULT_RUBRIC,
            });
            setSchoolRegistering(false);
            if (schoolErr || !school?.slug) {
              // P0001 messages are written for the person signing up (slug taken, weak PIN…).
              setSchoolFormErr(schoolErr?.code === "P0001" ? schoolErr.message
                : `Could not create the school (${schoolErr?.message || "no result"}). Please try again.`);
              return;
            }
            setPendingSignup(null);
            if (!hasSession) {
              setSchoolFormErr("");
              setSchoolCreatedNeedsConfirm(school.slug);
              return;
            }
            window.location.href = `/s/${school.slug}`;
          }}>
            {schoolRegistering ? "Creating account…" : "Create School Account →"}
          </button>
          )}
        </div>
      </div></div>
    </div>
  );

  /* ADMIN LOGIN */
  if (view === "admin-login") return (
    <div className="app"><style>{CSS}</style>{backdrop}
      <div className="center"><div className="inner">
        <button className="back" onClick={() => { setView("landing"); setAdminErr(""); setAdminPass(""); setAdminEmail("");
          setPwRecovery(false); setPwReset(r => ({ ...r, open: false, msg: null })); }}>← Back</button>
        {pwRecovery ? (
          /* Opened from the reset email (2026-12-11): choose the new password first. */
          <div className="card" data-testid="pw-new">
            <div style={{ textAlign:"center", marginBottom:"1.25rem" }}>
              <div style={{ fontSize:"2.5rem", marginBottom:".5rem" }}>🔑</div>
              <h2 style={{ fontFamily:"var(--ff-d)", fontSize:"1.5rem", marginBottom:".4rem", color:"var(--navy)" }}>Choose a new password</h2>
              <p style={{ color:"var(--dim)", fontSize:".95rem" }}>{currentSchool ? currentSchool.name : ""}</p>
            </div>
            {!authReady ? (
              <p className="pw-note" style={{ textAlign:"center" }}>Checking your reset link…</p>
            ) : !session ? (
              <>
                <div className="err">⚠ This reset link did not work — it may have expired or been used already.</div>
                <button className="btn sec" style={{ marginTop:".9rem" }}
                  onClick={() => { setPwRecovery(false); setPwReset(r => ({ ...r, open: true, msg: null })); }}>
                  Ask for a new link
                </button>
              </>
            ) : (
              <>
                <div style={{ marginBottom:"1rem" }}>
                  <div className="lbl">New password</div>
                  <input type="password" autoComplete="new-password" placeholder="At least 8 characters" value={pwNew.pw}
                    onChange={e => setPwNew(f => ({ ...f, pw: e.target.value, msg: null }))} />
                </div>
                <div style={{ marginBottom:"1rem" }}>
                  <div className="lbl">Type it again</div>
                  <input type="password" autoComplete="new-password" placeholder="Same password" value={pwNew.again}
                    onChange={e => setPwNew(f => ({ ...f, again: e.target.value, msg: null }))}
                    onKeyDown={e => e.key === "Enter" && saveNewPassword()} />
                  {pwNew.msg && <div className="err">⚠ {pwNew.msg.text}</div>}
                </div>
                <button className="btn" onClick={saveNewPassword} disabled={pwNew.busy}>
                  {pwNew.busy ? "Saving…" : "Save new password →"}
                </button>
                <p className="pw-note" style={{ marginTop:".75rem" }}>
                  You are signed in by the link. The password you choose here is the one you use from now on.
                </p>
              </>
            )}
          </div>
        ) : (
        <div className="card">
          <div style={{ textAlign:"center", marginBottom:"1.5rem" }}>
            <div style={{ fontSize:"2.5rem", marginBottom:".5rem" }}>🛡️</div>
            <h2 style={{ fontFamily:"var(--ff-d)", fontSize:"1.5rem", marginBottom:".4rem", color:"var(--navy)" }}>Admin Access</h2>
            <p style={{ color:"var(--dim)", fontSize:".95rem" }}>
              {currentSchool ? currentSchool.name : "Restricted to authorized science fair coordinators."}
            </p>
          </div>
          <div style={{ marginBottom:"1rem" }}>
            <div className="lbl">Email</div>
            <input type="email" placeholder="admin@yourschool.edu" value={adminEmail}
              onChange={e => { setAdminEmail(e.target.value); setAdminErr(""); }}
              onKeyDown={e => e.key==="Enter" && handleAdminLogin()} />
          </div>
          <div style={{ marginBottom:"1rem" }}>
            <div className="lbl">Password</div>
            <input type="password" placeholder="Enter admin password" value={adminPass}
              onChange={e => { setAdminPass(e.target.value); setAdminErr(""); }}
              onKeyDown={e => e.key==="Enter" && handleAdminLogin()} />
            {adminErr && <div className="err">⚠ {adminErr}</div>}
          </div>
          <button className="btn" onClick={handleAdminLogin}
            disabled={!!(adminLockoutUntil && Date.now() < adminLockoutUntil)}>
            Access Dashboard →
          </button>
          <button type="button" className="pw-forgot" aria-expanded={pwReset.open}
            onClick={() => setPwReset(r => ({ ...r, open: !r.open, email: r.email || adminEmail.trim(), msg: null }))}>
            Forgot your password?
          </button>
          {pwReset.open && (
            <div className="pw-reset" data-testid="pw-reset">
              <div className="lbl">Email you sign in with</div>
              <input type="email" placeholder="admin@yourschool.edu" value={pwReset.email} autoComplete="email"
                onChange={e => setPwReset(r => ({ ...r, email: e.target.value, msg: null }))}
                onKeyDown={e => e.key === "Enter" && sendPasswordReset()} />
              <p className="pw-note">We email you a link. It opens this page and lets you choose a new password.</p>
              {pwReset.msg && (pwReset.msg.ok
                ? <div className="pw-ok" role="status">✓ {pwReset.msg.text}</div>
                : <div className="err" role="alert">⚠ {pwReset.msg.text}</div>)}
              <button className="btn sec" style={{ marginTop:".6rem" }} onClick={sendPasswordReset} disabled={pwReset.busy}>
                {pwReset.busy ? "Sending…" : "Send reset link"}
              </button>
            </div>
          )}
        </div>
        )}
      </div></div>
    </div>
  );

  /* ADMIN DASHBOARD */
  if (view === "admin-home") {
    const anomalies  = getAnomalies();
    const completion = Math.round((totalScored() / possible()) * 100) || 0;

    const awardsAttention = awardGroups().filter(g => groupStatus(g).attention && g.projects.some(p => p.avg !== null)).length;
    const navItems = [
      { id:"overview", ico:"📊", label:"Overview"     },
      { id:"setup",    ico:"⚙️", label:"Setup"        },
      { id:"judges",   ico:"👥", label:"Judges"       },
      { id:"projects", ico:"🔬", label:"Projects"     },
      { id:"activity", ico:"📋", label:"Activity Log" },
      { id:"alerts",   ico:"⚠️", label:`Alerts${anomalies.length?` (${anomalies.length})`:""}`},
      { id:"deliberation", ico:"🤝", label:`Validation${resultsFinalized ? " ✓" : consensusReached() ? " 🟢" : ""}` },
      { id:"awards",   ico:"🏅", label:`Awards${awardsAttention ? ` (${awardsAttention})` : ""}` },
      { id:"share",    ico:"🔗", label:`Share${resultsFinalized ? " 🔗" : ""}` },
      { id:"export",   ico:"📦", label:"Score Export"  },
      { id:"registration", ico:"📝", label:"Registration" },
      { id:"rubric",   ico:"📐", label:"Rubric"        },
      { id:"itlogs",   ico:"🖥️", label:"IT Logs"      },
      { id:"help",     ico:"❓", label:"Help & FAQ"   },
    ];

    return (
      <div className="app"><style>{CSS}</style>{backdrop}
        <div className="admin-wrap">
          <div className="adm-side">
            <div className="adm-brand">⚗️ Admin Panel</div>
            {currentSchool && (
              <div style={{ padding:".4rem 1rem .75rem", fontSize:".78rem", color:"#6b8ab5", fontFamily:"var(--ff-m)", borderBottom:"1px solid #1c2e4a", marginBottom:".25rem" }}>
                {currentSchool.name}
              </div>
            )}
            {navItems.map(n => (
              <div key={n.id} className={`nav-it ${adminTab===n.id?"act":""}`} onClick={() => setAdminTab(n.id)}>
                <span>{n.ico}</span><span>{n.label}</span>
                {n.id==="share" && isLinkLive() && (
                  <span className="badge bg" style={{ marginLeft:"auto", fontSize:".6rem", padding:".1rem .4rem" }}>LIVE</span>
                )}
              </div>
            ))}
            <div style={{ flex:1 }} />
            <div className="nav-it" style={{ color:locked?"#fca5a5":"#86efac" }}
              onClick={handleToggleLock}>
              <span>{locked?"🔒":"🔓"}</span><span>{lockErr ? `⚠ ${lockErr}` : `${locked?"Unlock":"Lock"} Judging`}</span>
            </div>
            <div className="nav-it" onClick={() => setView("landing")}><span>←</span><span>Exit</span></div>
            {session && (
              <div className="nav-it" style={{ color:"#fca5a5" }} onClick={handleAdminLogout}><span>🚪</span><span>Sign Out</span></div>
            )}
            <div className="nav-it reset" onClick={() => { setShowReset(true); setResetPin(""); setResetPinErr(""); setResetDone(false); }}>
              <span>⚠️</span><span>Reset All Data</span>
            </div>
          </div>

          {/* ── RESET MODAL ── */}
          {showReset && (
            <div className="modal-overlay" onClick={e => { if(e.target===e.currentTarget){ setShowReset(false); setResetPin(""); setResetPinErr(""); }}}>
              <div className="modal-box">
                {resetDone ? (
                  <>
                    <div className="ico">✅</div>
                    <h2 style={{color:"var(--green)"}}>Reset Complete</h2>
                    <p>All data has been cleared. Returning to dashboard…</p>
                  </>
                ) : (
                  <>
                    <div className="ico">⚠️</div>
                    <h2>Reset All Data?</h2>
                    <p>This will permanently erase all judging data for this session. This cannot be undone.</p>
                    <div className="warn-list">
                      <div>All registered judges removed</div>
                      <div>All submitted scores deleted</div>
                      <div>All deliberation notes removed</div>
                      <div>All final decisions cleared</div>
                      <div>Share link revoked</div>
                      <div>Judging lock reset to open</div>
                    </div>
                    <div style={{background:"var(--green-l)",border:"1px solid #05966920",borderRadius:"10px",
                      padding:".7rem 1.1rem",marginBottom:"1.5rem",textAlign:"left"}}>
                      <div style={{fontSize:".88rem",color:"var(--green)",display:"flex",gap:".4rem"}}>
                        <span>✓</span><span>Activity log is <strong>preserved</strong> for security &amp; review purposes</span>
                      </div>
                    </div>
                    <div className="modal-pin-label">Enter PIN to confirm</div>
                    <div className="modal-pin-dots">
                      {Array.from({ length: Math.max(4, resetPin.length) }, (_, i) => i).map(i => (
                        <div key={i} className={`modal-pin-dot ${resetPin.length > i ? "filled" : ""}`} />
                      ))}
                    </div>
                    <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:".25rem"}}>
                      <input
                        type="password"
                        maxLength={8} inputMode="numeric"
                        placeholder="••••"
                        value={resetPin}
                        autoFocus
                        style={{
                          width:"160px", textAlign:"center", letterSpacing:".5em",
                          fontFamily:"var(--ff-m)", fontSize:"1.3rem",
                          background:"var(--bg)", border:`1.5px solid ${resetPinErr?"var(--red)":"var(--bd)"}`,
                          borderRadius:"8px", padding:".8rem 1rem", color:"var(--text)", outline:"none"
                        }}
                        onChange={e => { setResetPin(e.target.value.replace(/\D/g,"").slice(0,8)); setResetPinErr(""); }}
                        onKeyDown={e => { if (e.key === "Enter") submitResetPin(); }}
                      />
                      {resetPinErr && <div style={{color:"var(--red)",fontSize:".8rem",marginTop:".25rem"}}>{resetPinErr}</div>}
                    </div>
                    <div className="modal-btn-row">
                      <button className="btn sec" onClick={() => { setShowReset(false); setResetPin(""); setResetPinErr(""); }}>
                        Cancel
                      </button>
                      <button className="btn danger" disabled={resetPin.length < 4} onClick={submitResetPin}>
                        Reset everything
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* ── TRANSFER PIN MODAL ── */}
          {removeJudgeAsk && (() => {
            const j = removeJudgeAsk;
            const dept = { name: deptNames(judgeDeptIds(j)) };
            const nScores = Object.keys(scores).filter(k => k.startsWith(`${j.id}_`)).length;
            const close = () => { setRemoveJudgeAsk(null); setRemoveJudgePin(""); setRemoveJudgeErr(""); };
            return (
              <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) close(); }}>
                <div className="modal-box">
                  <div className="ico">🗑</div>
                  <h2>Remove {j.alias}?</h2>
                  <p>{j.alias}{dept ? ` (${dept.name})` : ""} will be signed out and their number freed, so the right person can sign in with it.</p>
                  <p style={{marginTop:".5rem",color: nScores ? "var(--red)" : "var(--dim)",fontWeight: nScores ? 600 : 400}}>
                    {nScores
                      ? `This permanently deletes their ${nScores} score${nScores!==1?"s":""}, notes and validation. It cannot be undone.`
                      : "They have not scored anything yet."}
                  </p>
                  <div className="modal-pin-label" style={{marginTop:"1.1rem"}}>Admin PIN</div>
                  <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:".25rem"}}>
                    <input type="password" maxLength={8} inputMode="numeric" placeholder="••••" autoFocus
                      value={removeJudgePin}
                      style={{ width:"160px", textAlign:"center", letterSpacing:".5em", fontFamily:"var(--ff-m)", fontSize:"1.3rem",
                        background:"var(--bg)", border:`1.5px solid ${removeJudgeErr?"var(--red)":"var(--bd)"}`,
                        borderRadius:"8px", padding:".8rem 1rem", color:"var(--text)", outline:"none" }}
                      onChange={e => { setRemoveJudgePin(e.target.value.replace(/\D/g,"").slice(0,8)); setRemoveJudgeErr(""); }}
                      onKeyDown={e => { if (e.key === "Enter" && removeJudgePin.length >= 4) confirmRemoveJudge(); }} />
                    {removeJudgeErr && <div style={{color:"var(--red)",fontSize:".8rem",marginTop:".25rem",textAlign:"center"}}>{removeJudgeErr}</div>}
                  </div>
                  <div className="modal-btn-row">
                    <button className="btn sec" onClick={close}>Cancel</button>
                    <button className="btn danger" disabled={removeJudgePin.length < 4} onClick={confirmRemoveJudge}>
                      Remove {j.alias}
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

          {showTransferPinModal && (
            <div className="modal-overlay" onClick={e => { if(e.target===e.currentTarget){ setShowTransferPinModal(false); setTransferPin(""); setTransferPinErr(""); }}}>
              <div className="modal-box">
                <div className="ico">🔐</div>
                <h2>Approve Device Transfer</h2>
                <p>Enter the Admin PIN to approve a one-time device transfer for <strong>{transferPinAlias}</strong>.</p>
                <p style={{fontSize:".8rem",color:"var(--dim)",marginTop:".4rem"}}>Approval expires in 10 minutes.</p>
                <div className="modal-pin-label" style={{marginTop:"1.25rem"}}>Admin PIN</div>
                <div className="modal-pin-dots">
                  {Array.from({ length: Math.max(4, transferPin.length) }, (_, i) => i).map(i => (
                    <div key={i} className={`modal-pin-dot ${transferPin.length > i ? "filled" : ""}`} />
                  ))}
                </div>
                <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:".25rem"}}>
                  <input
                    type="password"
                    maxLength={8} inputMode="numeric"
                    placeholder="••••"
                    value={transferPin}
                    autoFocus
                    style={{
                      width:"160px", textAlign:"center", letterSpacing:".5em",
                      fontFamily:"var(--ff-m)", fontSize:"1.3rem",
                      background:"var(--bg)", border:`1.5px solid ${transferPinErr?"var(--red)":"var(--bd)"}`,
                      borderRadius:"8px", padding:".8rem 1rem", color:"var(--text)", outline:"none"
                    }}
                    onChange={e => { setTransferPin(e.target.value.replace(/\D/g,"").slice(0,8)); setTransferPinErr(""); }}
                    onKeyDown={e => { if (e.key === "Enter" && transferPin.length >= 4) confirmTransfer(); }}
                  />
                  {transferPinErr && <div style={{color:"var(--red)",fontSize:".8rem",marginTop:".25rem"}}>{transferPinErr}</div>}
                </div>
                <div className="modal-btn-row">
                  <button className="btn sec" onClick={() => { setShowTransferPinModal(false); setTransferPin(""); setTransferPinErr(""); }}>
                    Cancel
                  </button>
                  <button className="btn" disabled={transferPin.length < 4} onClick={confirmTransfer}>
                    Approve transfer
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ── DELETE REGISTRATION SUBMISSION MODAL ── */}
          {deleteRegSub && (
            <div className="modal-overlay" onClick={e => { if(e.target===e.currentTarget) setDeleteRegSub(null); }}>
              <div className="modal-box">
                <div className="ico">🗑️</div>
                <h2>Delete Registration?</h2>
                <p>Remove <strong>{deleteRegSub.reg_number}</strong> — <strong>{deleteRegSub.student_name}</strong> from the submissions log?</p>
                <p style={{ color:"var(--dim)", fontSize:".85rem", marginTop:".5rem" }}>This only removes the registration record. The project entry is not affected.</p>
                <p style={{ color:"var(--red)", fontSize:".85rem", marginTop:".25rem" }}>This cannot be undone.</p>
                <div className="modal-btn-row" style={{ marginTop:"1.5rem" }}>
                  <button className="btn sec" onClick={() => setDeleteRegSub(null)}>Cancel</button>
                  <button className="btn danger sm" style={{ width:"auto" }} onClick={() => { deleteRegSubmission(deleteRegSub); setDeleteRegSub(null); }}>Delete</button>
                </div>
              </div>
            </div>
          )}

          {/* ── DELETE PROJECT MODAL ── */}
          {showDeleteConfirm && deleteProjectId && (() => {
            const proj = projects.find(p => p.id === deleteProjectId);
            return (
              <div className="modal-overlay" onClick={e => { if(e.target===e.currentTarget){ setShowDeleteConfirm(false); setDeleteProjectId(null); }}}>
                <div className="modal-box">
                  <div className="ico">🗑️</div>
                  <h2>Remove Project?</h2>
                  <p>Remove <strong>"{proj?.title}"</strong> and all its scores, deliberation notes, and decisions?</p>
                  <p style={{color:"var(--red)",fontSize:".85rem",marginTop:".5rem"}}>This cannot be undone.</p>
                  <div className="modal-btn-row" style={{marginTop:"1.5rem"}}>
                    <button className="btn sec" onClick={() => { setShowDeleteConfirm(false); setDeleteProjectId(null); }}>Cancel</button>
                    <button className="btn danger sm" style={{width:"auto"}} onClick={() => { removeProject(deleteProjectId); setShowDeleteConfirm(false); setDeleteProjectId(null); }}>Remove</button>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Setup tab: delete a department / category. Never window.confirm (rule 36). */}
          {setupConfirm && (
            <div className="modal-overlay" onClick={e => { if(e.target===e.currentTarget) setSetupConfirm(null); }}>
              <div className="modal-box">
                <div className="ico">🗑️</div>
                <h2>Delete {setupConfirm.kind === "dept" ? "Department" : "Category"}?</h2>
                <p>Delete <strong>"{setupConfirm.name}"</strong>?</p>
                {setupConfirm.kind === "cat" && setupConfirm.used > 0 && (
                  <p style={{color:"var(--dim)",fontSize:".85rem",marginTop:".5rem"}}>
                    {setupConfirm.used} project{setupConfirm.used!==1?"s":""} already use this category.
                    They keep it as their label — only the choice is removed from the dropdowns.
                  </p>
                )}
                {setupConfirm.kind === "cat" && setupConfirm.used === 0 && (
                  <p style={{color:"var(--dim)",fontSize:".85rem",marginTop:".5rem"}}>No projects use it.</p>
                )}
                {setupConfirm.kind === "dept" && (
                  <p style={{color:"var(--dim)",fontSize:".85rem",marginTop:".5rem"}}>
                    It has no projects and no judges, so nothing is lost. You can add it back at any time.
                  </p>
                )}
                <div className="modal-btn-row" style={{marginTop:"1.5rem"}}>
                  <button className="btn sec" onClick={() => setSetupConfirm(null)}>Cancel</button>
                  <button className="btn danger sm" style={{width:"auto"}}
                    onClick={() => {
                      const c = setupConfirm;
                      setSetupConfirm(null);
                      if (c.kind === "dept") deleteDepartment(c.id); else deleteCategory(c.id);
                    }}>Delete</button>
                </div>
              </div>
            </div>
          )}

          <div className="adm-main">
            {adminMsg && (
              <div className={adminMsg.ok ? "scan-msg ok" : "err"} role="alert" data-testid="admin-msg" style={{ marginBottom:"1rem", display:"flex", gap:".75rem", alignItems:"flex-start" }}>
                <span style={{ flex:1 }}>{adminMsg.ok ? "" : "⚠ "}{adminMsg.text}</span>
                <button className="btn sec sm" style={{ width:"auto" }} onClick={() => setAdminMsg(null)}>OK</button>
              </div>
            )}

            {/* OVERVIEW */}
            {adminTab==="overview" && <>
              <div className="adm-h1">Dashboard Overview</div>
              <div className="adm-sub">Live judging progress · Science Fair SY {syText}</div>
              {locked && <div className="locked-banner">🔒 Judging LOCKED — judges cannot submit scores</div>}

              {/* SETUP GUIDE — the checklist shows only before the first judge registers; the
                  school URL + invite code stay visible always. Until 2026-10-06 the whole card
                  (the only place the invite code is shown) vanished with the first judge, so
                  the admin could no longer invite the rest. */}
              {(
                <div className="setup-guide">
                  <div className="setup-guide-title">{judges.length === 0 ? "🚀 Get started" : "🔑 Judge sign-in details"}</div>
                  <div className="setup-guide-sub">{judges.length === 0
                    ? "Complete these steps before inviting judges to your fair."
                    : "Give judges this address and invite code. Keep the code private — anyone holding it can sign in as a judge."}</div>
                  {judges.length === 0 && <div className="setup-checklist">
                    <div className="setup-item">
                      <div className={`setup-check ${projects.length > 0 ? "done" : "todo"}`}>
                        {projects.length > 0 ? "✓" : ""}
                      </div>
                      <span className={`setup-item-text ${projects.length > 0 ? "done" : ""}`}>
                        Add your projects
                      </span>
                      {projects.length > 0
                        ? <span className="setup-item-note">{projects.length} added</span>
                        : <button className="btn sm" style={{ marginLeft:"auto", width:"auto", padding:".3rem .8rem", fontSize:".8rem" }} onClick={() => setAdminTab("projects")}>
                            Go to Projects →
                          </button>
                      }
                    </div>
                    <div className="setup-item">
                      <div className="setup-check done">✓</div>
                      <span className="setup-item-text done">Admin account created</span>
                    </div>
                    <div className="setup-item">
                      <div className={`setup-check ${projects.length > 0 ? "done" : "todo"}`}>
                        {projects.length > 0 ? "✓" : ""}
                      </div>
                      <span className={`setup-item-text ${projects.length > 0 ? "done" : ""}`}>
                        Share school URL &amp; invite code with judges
                      </span>
                    </div>
                  </div>}
                  <div className="setup-share">
                    <div className="setup-share-lbl">Share with judges</div>
                    <div className="setup-share-row">
                      <span className="setup-share-key">School URL</span>
                      <span className="setup-share-val">{window.location.origin}/s/{currentSchool?.slug}</span>
                      <button
                        className={`setup-copy-btn ${setupCopied === "url" ? "copied" : ""}`}
                        onClick={() => {
                          navigator.clipboard.writeText(`${window.location.origin}/s/${currentSchool?.slug}`);
                          setSetupCopied("url");
                          setTimeout(() => setSetupCopied(null), 2000);
                        }}>
                        {setupCopied === "url" ? "Copied!" : "Copy"}
                      </button>
                    </div>
                    <div className="setup-share-row">
                      <span className="setup-share-key">Invite Code</span>
                      <span className="setup-share-val">{inviteCode}</span>
                      <button
                        className={`setup-copy-btn ${setupCopied === "code" ? "copied" : ""}`}
                        onClick={() => {
                          navigator.clipboard.writeText(inviteCode || "");
                          setSetupCopied("code");
                          setTimeout(() => setSetupCopied(null), 2000);
                        }}>
                        {setupCopied === "code" ? "Copied!" : "Copy"}
                      </button>
                    </div>
                    {schoolNumbering() && (
                      <div className="setup-share-row" style={{alignItems:"flex-start"}}>
                        <span className="setup-share-key">Judge numbers</span>
                        <span className="setup-share-val" style={{whiteSpace:"normal",fontSize:".82rem",lineHeight:1.5}}>
                          {[...departments].sort((a,b)=>a.ord-b.ord).filter(d => deptNumbers(d).length)
                            .map(d => `${d.name}: ${compressNums(deptNumbers(d))}`).join(" · ")}
                        </span>
                        <button className="setup-copy-btn" onClick={() => setAdminTab("setup")}>Edit</button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Security — change the admin PIN. The PIN is stored as a bcrypt hash
                  and verified server-side, so it can be changed but never read back. */}
              <div className="card" style={{ marginBottom:".9rem" }}>
                <div className="sec-title">🔐 Admin PIN</div>
                <div style={{ fontSize:".84rem", color:"var(--dim)", marginBottom:".85rem", lineHeight:1.5 }}>
                  {pinReset
                    ? <>Forgot the PIN? Type the <strong>password you sign in with</strong>, then a new PIN. Only someone who knows the account password can do this.</>
                    : <>Guards <strong>Reset All Data</strong>, the IT Logs tab and judge device transfers.
                      Separate from your login password. Change it before every event.</>}
                </div>
                <div className="proj-form-grid">
                  {pinReset ? (
                  <div>
                    <div className="lbl">Your sign-in password</div>
                    <input type="password" autoComplete="current-password" placeholder="Account password" value={pinPw}
                      data-testid="pin-reset-password"
                      onChange={e => { setPinPw(e.target.value); setPinFormMsg(null); }} />
                  </div>
                  ) : (
                  <div>
                    <div className="lbl">Current PIN</div>
                    <input type="password" inputMode="numeric" placeholder="••••" value={pinForm.current}
                      onChange={e => { setPinForm(f => ({...f, current:e.target.value.replace(/\D/g,"").slice(0,8)})); setPinFormMsg(null); }} />
                  </div>
                  )}
                  <div>
                    <div className="lbl">New PIN</div>
                    <input type="password" inputMode="numeric" placeholder="4-8 digits" value={pinForm.next}
                      onChange={e => { setPinForm(f => ({...f, next:e.target.value.replace(/\D/g,"").slice(0,8)})); setPinFormMsg(null); }} />
                  </div>
                  <div>
                    <div className="lbl">Confirm New PIN</div>
                    <input type="password" inputMode="numeric" placeholder="Re-enter" value={pinForm.confirm}
                      onChange={e => { setPinForm(f => ({...f, confirm:e.target.value.replace(/\D/g,"").slice(0,8)})); setPinFormMsg(null); }} />
                  </div>
                </div>
                {pinFormMsg && (
                  <div style={{ marginTop:".6rem", fontSize:".83rem", color: pinFormMsg.ok ? "var(--green)" : "var(--red)" }}>
                    {pinFormMsg.ok ? "✓ " : "⚠ "}{pinFormMsg.text}
                  </div>
                )}
                <div style={{ marginTop:".75rem", display:"flex", flexWrap:"wrap", alignItems:"center", gap:".25rem 1rem" }}>
                  {pinReset ? (
                    <button className="btn sm" style={{ width:"auto" }}
                      disabled={pinSaving || !pinPw || !pinForm.next || !pinForm.confirm}
                      onClick={resetPinWithPassword}>
                      {pinSaving ? "Checking…" : "Set new PIN"}
                    </button>
                  ) : (
                    <button className="btn sm" style={{ width:"auto" }}
                      disabled={pinSaving || !pinForm.current || !pinForm.next || !pinForm.confirm}
                      onClick={changeAdminPin}>
                      {pinSaving ? "Updating…" : "Update PIN"}
                    </button>
                  )}
                  <button type="button" className="pw-forgot" style={{ margin:0 }} disabled={pinSaving}
                    onClick={() => { setPinReset(v => !v); setPinPw(""); setPinFormMsg(null); setPinForm(f => ({ ...f, current:"" })); }}>
                    {pinReset ? "← I remember my PIN" : "Forgot your PIN?"}
                  </button>
                </div>
              </div>
              <div className="card" style={{ marginBottom:".9rem" }}>
                <div className="lbl">Sync Health (This Device)</div>
                <div style={{fontSize:".9rem", color: offlineQueue.length > 0 ? "var(--amber)" : "var(--green)", fontWeight:600, marginBottom:".2rem"}}>
                  {offlineQueue.length > 0
                    ? `${offlineQueue.length} local score${offlineQueue.length!==1?"s":""} waiting to sync`
                    : "All local scores synced to Supabase"}
                </div>
                <div className="sync-meta">Last successful sync: {lastSyncAt ? fmtFull(lastSyncAt) : "Not yet"}</div>
              </div>
              <div className="stat-grid">
                <div className="stat-card"><div className="stat-v" style={{color:"var(--navy)"}}>{judges.length}/{judgeSeats()}</div><div className="stat-l" title="Judges signed in / judge numbers in use">Judges signed in</div></div>
                <div className="stat-card"><div className="stat-v" style={{color:"var(--blue)"}}>{projects.length}</div><div className="stat-l">Projects</div></div>
                <div className="stat-card"><div className="stat-v" style={{color:"var(--green)"}}>{totalScored()}</div><div className="stat-l">Scores In</div></div>
                <div className="stat-card">
                  <div className="stat-v" style={{color:completion<50?"var(--red)":completion<80?"var(--amber)":"var(--green)"}}>{completion}%</div>
                  <div className="stat-l">Completion</div>
                </div>
              </div>

              {/* Departments + categories moved to the Setup tab (2026-10-05) */}
              <div className="card" style={{backgroundColor:"var(--s1)",border:"1px solid var(--bd)"}}>
                <div className="lbl" style={{marginBottom:".5rem"}}>Departments &amp; Categories</div>
                <p style={{fontSize:".82rem",color:"var(--dim)",marginBottom:".6rem"}}>
                  {departments.length} department{departments.length!==1?"s":""} · {categories.length} project categor{categories.length!==1?"ies":"y"}.
                  {" "}Add, rename, reorder or set judge slots in the Setup tab.
                </p>
                <button className="btn sec sm" style={{width:"auto"}} onClick={() => setAdminTab("setup")}>⚙️ Open Setup</button>
              </div>

              <div className="card">
                <div style={{display:"flex",justifyContent:"space-between",fontSize:".82rem",marginBottom:".4rem"}}>
                  <span style={{color:"var(--dim)"}}>Overall completion</span>
                  <span style={{fontFamily:"var(--ff-m)"}}>{totalScored()} / {possible()}</span>
                </div>
                <div className="pbar" style={{height:"10px"}}><div className="pfill" style={{width:`${completion}%`,height:"10px"}} /></div>
              </div>

              {/* Per-department leaderboards */}
              {departments.map(dept => {
                if (projects.filter(p => p.department_id === dept.id).length === 0) return null;
                // Comment-only: a participant list, never a ranking. rankedProjects()
                // already excludes these, so without this branch the card would be empty.
                if (dept.scoring_mode === "feedback") {
                  const parts = participantsIn(dept.id);
                  return (
                    <div className="card" key={dept.id}>
                      <div className="sec-title">{dept.name} — Participants <span className="badge bp">Not scored</span></div>
                      <div className="tbl-wrap">
                        <table>
                          <thead><tr><th>#</th><th>Project</th><th>Commendations</th><th>Reviews</th></tr></thead>
                          <tbody>
                            {parts.map(p => (
                              <tr key={p.id}>
                                <td style={{fontFamily:"var(--ff-m)",color:"var(--dim)",whiteSpace:"nowrap"}}>{projectCode(p)}</td>
                                <td style={{maxWidth:"200px"}}>{p.title}</td>
                                <td style={{fontSize:".82rem"}}>
                                  {p.commendations.length
                                    ? [...new Set(p.commendations)].map(c => <span key={c} className="badge bp" style={{marginRight:".25rem"}}>{c}</span>)
                                    : <span style={{color:"var(--dim)"}}>—</span>}
                                </td>
                                <td>{p.reviews}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                }
                const all = rankedProjects().filter(p => p.department_id === dept.id);
                const scored   = all.filter(p => p.avg !== null);
                const unscored = all.filter(p => p.avg === null);
                const places   = deptPlaces(dept.id);
                // 2026-11-16: per category the # restarts in every category, under a heading — a
                // department-wide rank beside per-category medals put a 🥇 next to "7".
                const sections = dept.award_grouping === "category"
                  ? awardGroups().filter(g => g.deptId === dept.id)
                      .map(g => ({ cat: g.cat, rows: g.projects.filter(p => p.avg !== null) })).filter(s => s.rows.length)
                  : [{ cat: null, rows: scored }];
                return (
                  <div className="card" key={dept.id}>
                    <div className="sec-title">
                      {dept.name} — Project Leaderboard
                      {dept.award_grouping === "category" &&
                        <span className="badge bp" style={{marginLeft:".5rem",fontSize:".65rem"}} data-testid="lb-per-category">places per category</span>}
                    </div>
                    <div className="tbl-wrap">
                      <table>
                        <thead><tr><th>#</th><th>Project</th><th>Category</th><th>Avg</th><th>Reviews</th></tr></thead>
                        <tbody>
                          {sections.flatMap(s => [
                            ...(s.cat !== null ? [
                              <tr key={`cat|${s.cat}`} data-testid="lb-cat-head">
                                <td colSpan={5} style={{fontSize:".75rem",fontWeight:600,color:"var(--navy)",background:"var(--s1)",padding:".35rem .75rem"}}>
                                  {s.cat || "No category"}
                                </td>
                              </tr>] : []),
                            ...s.rows.map((p,i) => (
                            <tr key={p.id}>
                              <td style={{fontFamily:"var(--ff-m)",color:"var(--dim)"}}>
                                {i+1}
                                {minPlacePct > 0 && !placesEligible(p) &&
                                  <span className="badge br" style={{marginLeft:".35rem",fontSize:".6rem"}}
                                    title={`Below the ${minPlacePct}% minimum to place`}>no place</span>}
                              </td>
                              <td style={{maxWidth:"200px"}}>
                                {places.has(p.id) && <span data-testid="lb-place" style={{marginRight:".3rem"}}>{MEDALS[places.get(p.id)]}</span>}
                                {p.title}
                                {ribbonOf(p) && <span className="badge ba" data-testid="lb-ribbon" style={{marginLeft:".35rem",fontSize:".6rem"}}>🎀 {ribbonOf(p)}</span>}
                              </td>
                              <td><span className="badge bb">{p.cat}</span></td>
                              <td style={{fontFamily:"var(--ff-m)",color:"var(--navy)"}}>{p.avg}</td>
                              <td>{p.revs}</td>
                            </tr>
                          ))])}
                          {unscored.length > 0 && (
                            <tr><td colSpan={5} style={{textAlign:"center",fontSize:".75rem",color:"var(--dim)",padding:".4rem .75rem",background:"var(--s1)",fontFamily:"var(--ff-m)",letterSpacing:".05em"}}>NOT YET SCORED</td></tr>
                          )}
                          {unscored.map(p => (
                            <tr key={p.id} style={{opacity:.5}}>
                              <td style={{fontFamily:"var(--ff-m)",color:"var(--dim)"}}>—</td>
                              <td style={{maxWidth:"200px"}}>{p.title}{isNoShow(p.id) && <span className="badge bb" data-testid="lb-noshow" style={{marginLeft:".35rem",fontSize:".6rem"}}>🚫 no-show</span>}</td>
                              <td><span className="badge bb">{p.cat}</span></td>
                              <td style={{fontFamily:"var(--ff-m)",color:"var(--dim)"}}>—</td>
                              <td>{p.revs}</td>
                            </tr>
                          ))}
                          {all.length === 0 && (
                            <tr><td colSpan={5} style={{textAlign:"center",fontSize:".8rem",color:"var(--dim)",padding:".75rem"}}>No projects yet</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
              {/* Unassigned projects leaderboard (safety net) */}
              {(() => {
                const unassigned = rankedProjects().filter(p => !p.department_id);
                if (!unassigned.length) return null;
                return (
                  <div className="card">
                    <div className="sec-title">Unassigned — Project Leaderboard</div>
                    <div className="tbl-wrap">
                      <table>
                        <thead><tr><th>#</th><th>Project</th><th>Category</th><th>Avg</th><th>Reviews</th></tr></thead>
                        <tbody>
                          {unassigned.map((p,i) => (
                            <tr key={p.id}>
                              <td style={{fontFamily:"var(--ff-m)",color:"var(--dim)"}}>{p.avg ? i+1 : "—"}</td>
                              <td style={{maxWidth:"200px"}}>{p.title}</td>
                              <td><span className="badge bb">{p.cat}</span></td>
                              <td style={{fontFamily:"var(--ff-m)",color:p.avg?"var(--navy)":"var(--dim)"}}>{p.avg ?? "—"}</td>
                              <td>{p.revs}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}
            </>}

            {/* SETUP — departments + project categories */}
            {adminTab==="setup" && <>
              <div className="adm-h1">Setup</div>
              <div className="adm-sub">Departments and project categories for your fair · set these before judging begins</div>

              {setupErr && (
                <div className="card" style={{borderColor:"var(--red)",background:"var(--red-l)",color:"var(--red)",fontSize:".85rem"}}>
                  ⚠ {setupErr}
                </div>
              )}

              {/* ── Departments ── */}
              <div className="card">
                <div className="lbl" style={{marginBottom:".4rem"}}>Departments</div>
                <p style={{fontSize:".82rem",color:"var(--dim)",marginBottom:".9rem"}}>
                  A department is one judging pool. Its judges score every project in it (or an even share, with
                  "judges per project"), and results, ties and awards are worked out inside each one — projects in different departments never compete.
                  {schoolNumbering() ? " Which judges each one gets is set in the Judges grid below."
                                     : " Max Judges locks once that department's first judge signs in."}
                </p>

                <div className="setup-rows">
                  {[...departments].sort((a,b)=>a.ord-b.ord).map((dept, i, arr) => {
                    const deptCount = judges.filter(j => judgeDeptIds(j).includes(dept.id)).length;
                    const projCount = projects.filter(p => p.department_id === dept.id).length;
                    const judgeLock = deptCount > 0;
                    const inUse     = deptCount > 0 || projCount > 0;
                    const edit      = deptEdits[dept.id];
                    const maxDraft  = deptMaxDrafts[dept.id] ?? String(dept.max_judges);
                    return (
                      <div key={dept.id || dept.name} className="setup-row dept">
                        <div className="setup-ord">
                          <button className="proj-act-btn" disabled={i===0} title="Move up"
                            onClick={() => moveDepartment(dept.id, -1)}>↑</button>
                          <button className="proj-act-btn" disabled={i===arr.length-1} title="Move down"
                            onClick={() => moveDepartment(dept.id, 1)}>↓</button>
                        </div>
                        <div className="setup-main">
                          {edit ? (
                            <div className="setup-edit">
                              <input type="text" value={edit.name} placeholder="Department name"
                                onChange={e => setDeptEdits(p => ({...p, [dept.id]: {...p[dept.id], name: e.target.value}}))} />
                              <input type="text" value={edit.code} placeholder="Code" maxLength={5} className="setup-code-in"
                                onChange={e => setDeptEdits(p => ({...p, [dept.id]: {...p[dept.id], code: e.target.value}}))} />
                              <button className="btn sm" style={{width:"auto"}} onClick={() => saveDepartment(dept.id)}>Save</button>
                              <button className="btn sec sm" style={{width:"auto"}}
                                onClick={() => { setSetupErr(""); setDeptEdits(p => { const n={...p}; delete n[dept.id]; return n; }); }}>Cancel</button>
                            </div>
                          ) : (
                            <>
                              <div className="setup-name">
                                {dept.name}
                                {dept.scoring_mode === "feedback" &&
                                  <span className="badge bp" style={{marginLeft:".4rem"}}>Comments only</span>}
                              </div>
                              <div className="setup-meta">
                                {dept.code && <span className="badge bb">{dept.code}</span>}
                                {" "}{projCount} project{projCount!==1?"s":""} · {deptCount}/{schoolNumbering() ? deptJudgeCount(dept) : dept.max_judges} judge{deptCount!==1?"s":""}
                              </div>
                            </>
                          )}
                        </div>
                        {!edit && (
                          <div className="setup-acts">
                            {schoolNumbering() ? (
                              <a href="#judges-grid" className="setup-maxj setup-jlink" title="Edit on the Judges card below"
                                onClick={e => { e.preventDefault(); document.getElementById("judges-grid")?.scrollIntoView({ behavior: "smooth" }); }}>
                                {judgeRangeText(dept)}
                                <span className="setup-jshare">{sharedWith(dept).length ? ` · shared with ${sharedWith(dept).join(", ")}` : deptJudgeCount(dept) ? " · own judges" : ""}</span>
                                {dept.judges_per_project ? <span className="setup-jshare"> · {dept.judges_per_project} per project</span> : null}
                              </a>
                            ) : <span className="setup-maxj">
                              Max judges:{" "}
                              {judgeLock
                                ? <><strong>{dept.max_judges}</strong> <span title="Locked — judges have signed in">🔒</span></>
                                : <>
                                    <input type="number" min="1" max="100" value={maxDraft}
                                      onChange={e => setDeptMaxDrafts(p => ({...p, [dept.id]: e.target.value}))}
                                      onBlur={e => updateDeptMaxJudges(dept.id, e.target.value)}
                                      onKeyDown={e => e.key==="Enter" && updateDeptMaxJudges(dept.id, maxDraft)} />
                                  </>}
                            </span>}
                            <select className="setup-mode" value={deptJudgingValue(dept)}
                              title="How this department is judged — which rubric, or comments only"
                              aria-label={`How ${dept.name} is judged`}
                              onChange={e => updateDeptJudging(dept.id, e.target.value)}>
                              {rubrics.length === 0 && <option value="default">Default rubric</option>}
                              <optgroup label="Your rubrics">
                                {rubrics.map(r => (
                                  <option key={r.id} value={r.id}>
                                    {r.name} · {r.criteria.reduce((t, c) => t + (Number(c.max) || 0), 0)} pts{r.is_active ? " (default)" : ""}
                                  </option>
                                ))}
                              </optgroup>
                              {presetsNotInLibrary().length > 0 && (
                                <optgroup label="Add from a preset">
                                  {presetsNotInLibrary().map(pr => (
                                    <option key={pr.id} value={`preset:${pr.id}`}>＋ {pr.label}</option>
                                  ))}
                                </optgroup>
                              )}
                              <optgroup label="Not scored">
                                <option value="feedback">Comments only (not scored)</option>
                              </optgroup>
                            </select>
                            {dept.scoring_mode !== "feedback" && (
                              <select className="setup-mode" value={dept.award_grouping || "department"}
                                title="Who competes for 1st, 2nd and 3rd — the whole department, or each category inside it"
                                aria-label={`Places for ${dept.name}`}
                                onChange={e => updateDeptAwardGrouping(dept.id, e.target.value)}>
                                <option value="department">Places: per department</option>
                                <option value="category">Places: per category</option>
                              </select>
                            )}
                            <button className="proj-act-btn" title="Rename"
                              onClick={() => { setSetupErr(""); setDeptEdits(p => ({...p, [dept.id]: { name: dept.name, code: dept.code || "" }})); }}>✏️</button>
                            <button className="proj-act-btn del" title={inUse ? "In use — move its projects and judges first" : "Delete"}
                              onClick={() => requestDeleteDepartment(dept.id)}>🗑</button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="setup-add">
                  <input type="text" placeholder="New department name" value={newDept.name}
                    onChange={e => setNewDept(p => ({...p, name: e.target.value}))}
                    onKeyDown={e => e.key==="Enter" && addDepartment(newDept.name, newDept.code)} />
                  <input type="text" placeholder="Code" maxLength={5} className="setup-code-in" value={newDept.code}
                    onChange={e => setNewDept(p => ({...p, code: e.target.value}))}
                    onKeyDown={e => e.key==="Enter" && addDepartment(newDept.name, newDept.code)} />
                  <button className="btn sm" style={{width:"auto"}} onClick={() => addDepartment(newDept.name, newDept.code)}>+ Add</button>
                </div>

                <div className="setup-presets">
                  <div className="lbl" style={{marginBottom:".35rem"}}>Or start from a preset</div>
                  <p style={{fontSize:".78rem",color:"var(--dim)",marginBottom:".5rem"}}>
                    A preset only adds the departments you don't have yet — it never deletes. Remove any you don't want afterwards.
                  </p>
                  <div className="setup-preset-grid">
                    {DEPT_PRESETS.map(p => (
                      <button key={p.id} className="setup-preset" onClick={() => applyDeptPreset(p.id)}>
                        <strong>{p.label}</strong>
                        <span>{p.desc}</span>
                        <em>{p.depts.map(d => d.name).join(" · ")}</em>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* ── Judges: roster grid (2026-10k) ── */}
              {(() => {
                const sorted  = [...departments].filter(d => d.id).sort((x, y) => x.ord - y.ord);
                const map     = rosterView();
                const top     = Math.max(judgeMax(), topJudgeNumber());
                const nums    = Array.from({ length: top }, (_, i) => i + 1);
                const dirty   = rosterDraft !== null || Object.keys(labelDrafts).length > 0;
                const seatsOf = (deptId) => nums.filter(n => (map[n] || []).includes(deptId));
                const noJudges = sorted.filter(d => projects.some(p => p.department_id === d.id) && seatsOf(d.id).length === 0);
                const tooFew  = sorted.filter(d => d.judges_per_project && seatsOf(d.id).length < d.judges_per_project);
                return (
                  <div className="card" id="judges-grid">
                    <div className="lbl" style={{marginBottom:".4rem"}}>Judges</div>
                    <select className="setup-mode" aria-label="Judge numbering" style={{marginBottom:".6rem"}} value={judgeNumbering}
                      onChange={e => setJudgeNumberingMode(e.target.value)}>
                      <option value="school">One list for the whole school (recommended)</option>
                      <option value="department">Numbers restart in each department</option>
                    </select>
                    {judgeNumbering !== "school" ? (
                      <p style={{fontSize:".82rem",color:"var(--dim)"}}>
                        Each department has its own Judge1, Judge2, … and judges pick their department when signing in.
                        Set the size of each department with Max judges above.
                      </p>
                    ) : !hasRoster ? (
                      <div className="judge-num-miss" style={{textAlign:"left"}}>
                        The judge grid needs a database update that has not been run yet (migration 2026-10k).
                        Until then judges keep their current numbers.
                      </div>
                    ) : (<>
                      {scheduleActive() && (
                        <div className="sched-lock" data-testid="grid-locked">
                          📅 <b>The judging schedule decides who judges what.</b> The ticks below were set from it and
                          cannot be changed here — edit the schedule file and import it again (see <i>Judging schedule</i>
                          below). Names can still be edited.
                        </div>
                      )}
                      <div className="jn-max">
                        <span><strong>Maximum judges:</strong> numbers 1–{judgeMax()}</span>
                        <input type="number" min="1" max="90" aria-label="Maximum judges"
                          value={judgeMaxDraft === "" ? String(judgeMax()) : judgeMaxDraft}
                          onChange={e => { setSetupErr(""); setJudgeMaxDraft(e.target.value); }} />
                        {judgeMaxDraft !== "" && String(judgeMax()) !== judgeMaxDraft && <>
                          <button className="btn sm" style={{width:"auto"}} onClick={saveJudgeMax}>Save maximum</button>
                          <button className="btn sec sm" style={{width:"auto"}} onClick={() => { setSetupErr(""); setJudgeMaxDraft(""); }}>Cancel</button>
                        </>}
                        <span className="jn-max-hint">15 by default, up to 90</span>
                      </div>
                      <p style={{fontSize:".82rem",color:"var(--dim)",marginBottom:".5rem"}}>
                        Tick the departments each judge number covers — one judge can cover several departments, and a
                        department can use any numbers (e.g. 1, 2, 5, 8). Judges type only their number and the invite code.
                        Under each department choose whether <b>every judge scores every project</b>, or each project gets
                        a set number of judges (the app shares the projects out evenly).
                      </p>
                      <div className="tbl-wrap">
                        <table className="roster-tbl">
                          <thead>
                            <tr>
                              <th>Judge</th>
                              <th>Name <span className="roster-sub">(private)</span></th>
                              {sorted.map(d => (
                                <th key={d.id}>
                                  {d.name}
                                  <div className="roster-sub">{seatsOf(d.id).length} judge{seatsOf(d.id).length !== 1 ? "s" : ""} · {projects.filter(p => p.department_id === d.id).length} proj.</div>
                                  {/* Under a schedule the department's stored setting does NOT apply — showing
                                      a greyed "Every judge scores all" read as if it did (organiser, 2026-10-21). */}
                                  {scheduleActive() ? (
                                    <div className="roster-sched" data-testid="dept-by-schedule"
                                      title="The judging schedule decides who visits each project">📅 Set by the schedule</div>
                                  ) : (
                                  <select aria-label={`Judges per project for ${d.name}`} value={d.judges_per_project ?? ""}
                                    disabled={dirty || panelBusy === d.id}
                                    title={dirty ? "Save the judge list first" : "How many judges score each project"}
                                    onChange={e => setDeptJudgesPerProject(d.id, e.target.value)}>
                                    <option value="">Every judge scores all</option>
                                    {[1, 2, 3, 4, 5].map(k => <option key={k} value={k}>{k} judge{k !== 1 ? "s" : ""} per project</option>)}
                                  </select>
                                  )}
                                </th>
                              ))}
                              <th>Projects</th>
                              <th>About</th>
                            </tr>
                          </thead>
                          <tbody>
                            {nums.map(n => {
                              const load = rosterLoad(n, map);
                              const labelVal = labelDrafts[n] ?? judgeLabels[n] ?? "";
                              return (
                                <tr key={n} className={(map[n] || []).length ? "" : "roster-empty"}>
                                  <td>Judge {n}</td>
                                  <td>
                                    <input type="text" maxLength={80} placeholder="optional" aria-label={`Name for judge ${n}`}
                                      value={labelVal} onChange={e => { setSetupErr(""); setLabelDrafts(ld => ({ ...ld, [n]: e.target.value })); }} />
                                  </td>
                                  {sorted.map(d => (
                                    <td key={d.id}>
                                      <input type="checkbox" aria-label={`Judge ${n} judges ${d.name}`} disabled={scheduleActive()}
                                        title={scheduleActive() ? "Set by the judging schedule — this judge visits at least one project here" : undefined}
                                        checked={(map[n] || []).includes(d.id)} onChange={() => toggleRosterCell(n, d.id)} />
                                    </td>
                                  ))}
                                  {/* Stable classes: adding the time column broke two tests that
                                      read this row by position. Never depend on column order. */}
                                  <td className="roster-load" style={{color: load.total > 20 ? "var(--amber)" : "var(--dim)"}}>
                                    {(map[n] || []).length
                                      ? <button type="button" className="roster-load-btn" aria-label={`Show the projects of Judge ${n}`}
                                          title="Show the projects this judge will judge" onClick={() => setJudgeListFor(n)}>
                                          {`${load.approx ? "≈" : ""}${load.total}`}</button>
                                      : "—"}
                                  </td>
                                  <td className="roster-time" style={{color: load.total > 20 ? "var(--amber)" : "var(--dim)", fontSize:".78rem", whiteSpace:"nowrap"}}>
                                    {(map[n] || []).length ? judgeTimeText(load.total) : "—"}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      {judgeListFor != null && (() => {
                        const n = judgeListFor;
                        const { rows, estimate } = judgeProjectList(n);
                        const visits = rows.filter(r => r.kind === "visit");
                        const label = labelDrafts[n] ?? judgeLabels[n] ?? "";
                        const close = () => setJudgeListFor(null);
                        return (
                          <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) close(); }}>
                            <div className="jl-box" role="dialog" aria-modal="true" aria-label={`Projects of Judge ${n}`} data-testid="judge-list">
                              <div className="jl-head">
                                <div>
                                  <h3>Judge {n}{label ? ` · ${label}` : ""}</h3>
                                  <div className="jl-sub">{deptNames([...(map[n] || [])].sort((a, b) => (departments.find(d => d.id === a)?.ord ?? 999) - (departments.find(d => d.id === b)?.ord ?? 999)))} · <b>{visits.length}</b> project{visits.length !== 1 ? "s" : ""} · about {judgeTimeText(visits.length)}</div>
                                </div>
                                <button type="button" className="btn sec sm" style={{width:"auto"}} onClick={close}>✕ Close</button>
                              </div>
                              {estimate && <div className="judge-num-miss" style={{textAlign:"left",marginBottom:".6rem"}}>
                                Estimate — press Save judges (and fill the panels) for the exact list.</div>}
                              {scheduleActive() && <div className="jl-note">In round order, exactly as this judge's tablet and printed sheet will show it.</div>}
                              {rows.length === 0 ? <p className="jl-note">No projects — this judge has nothing to judge yet.</p> : (
                                <div style={{overflowX:"auto"}}>
                                  <table className="jl-table">
                                    <thead><tr>{scheduleActive() && <><th>Round</th><th>Time</th></>}<th>Code</th><th>Booth</th><th>Project</th><th>Department</th></tr></thead>
                                    <tbody>
                                      {rows.map((r, i) => r.kind === "break"
                                        ? <tr key={i} className="jl-break"><td colSpan={6}>☕ {r.label}{r.time ? ` · ${r.time}` : ""}</td></tr>
                                        : r.kind === "free"
                                        ? <tr key={i} className="jl-free"><td>R{r.round}</td><td>{r.time}</td><td colSpan={4}>free</td></tr>
                                        : <tr key={i}>
                                            {scheduleActive() && <><td>R{r.round}</td><td style={{whiteSpace:"nowrap"}}>{r.time}</td></>}
                                            <td className="jl-code">{projectCode(r.proj)}</td>
                                            <td>{r.proj.room || "—"}</td>
                                            <td>{r.proj.title}</td>
                                            <td>{r.dept}</td>
                                          </tr>)}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                      {noJudges.map(d => <div key={d.id} className="judge-num-miss" style={{textAlign:"left"}}>⚠ Nobody judges {d.name} — it has projects but no judge is ticked.</div>)}
                      {tooFew.map(d => <div key={d.id} className="judge-num-miss" style={{textAlign:"left"}}>⚠ {d.name} needs {d.judges_per_project} judges per project but only {seatsOf(d.id).length} {seatsOf(d.id).length === 1 ? "is" : "are"} ticked.</div>)}

                      {/* ── Suggested setup (rule 73) — plain arithmetic, no AI, nothing saved ──
                          Hidden while a judging schedule is in charge: Apply would fight it. */}
                      {!scheduleActive() && (() => {
                        const inUse = nums.filter(n => (map[n] || []).length).length;
                        const want  = /^\d{1,2}$/.test(sugJudges) ? Math.min(90, Math.max(1, parseInt(sugJudges, 10))) : (inUse || 0);
                        const sug   = want > 0 ? suggestRoster(want, sugPanel) : null;
                        return (
                          <div className="sug-card">
                            <div className="sug-head">
                              <span className="lbl" style={{margin:0}}>💡 Suggested setup</span>
                              <span>
                                <input type="text" aria-label="How many judges are coming" maxLength={2}
                                  style={{width:"3.6rem"}} placeholder={String(inUse || 15)}
                                  value={sugJudges}
                                  onChange={e => setSugJudges(e.target.value.replace(/\D/g, "").slice(0, 2))} />
                                <span className="sug-lab">judges coming</span>
                              </span>
                              <span>
                                <select aria-label="Target scores per project" value={sugPanel}
                                  onChange={e => setSugPanel(parseInt(e.target.value, 10))}>
                                  {[1,2,3,4,5].map(k => <option key={k} value={k}>{k}</option>)}
                                </select>
                                <span className="sug-lab">scores per project</span>
                              </span>
                            </div>

                            {!sug ? (
                              <p className="sug-note">Add projects and departments first, then this will suggest how to split the judging.</p>
                            ) : sug.short ? (
                              <p className="sug-note">⚠ {sug.scored} scored department{sug.scored !== 1 ? "s" : ""} at {sug.panel} scores
                                per project need at least <b>{sug.short} judges</b>; you have entered {sug.nJudges}.
                                Lower the scores per project, or bring more judges.</p>
                            ) : (
                              <>
                                <div className="tbl-wrap">
                                  <table className="sug-tbl">
                                    <thead><tr><th>Department</th><th>Judges</th><th>Setting</th><th>Each judge</th><th>About</th></tr></thead>
                                    <tbody>
                                      {sug.blocks.map(b => (
                                        <tr key={b.dept.id}>
                                          <td>{b.dept.name} <span className="sug-lab">({b.projects} projects)</span></td>
                                          <td style={{fontFamily:"var(--ff-m)"}}>{b.seats.length} — Judge {b.seats[0]}–{b.seats[b.seats.length-1]}</td>
                                          <td>{b.mode === "all" ? "every judge scores all" : `${sug.panel} judges per project`}</td>
                                          <td style={{fontFamily:"var(--ff-m)"}}>{b.each}</td>
                                          <td className="sug-lab">{judgeTimeText(b.each)}</td>
                                        </tr>
                                      ))}
                                      {sug.extras.map(x => (
                                        <tr key={x.dept.id}>
                                          <td>{x.dept.name} <span className="sug-lab">({x.projects} projects · comments only)</span></td>
                                          <td style={{fontFamily:"var(--ff-m)"}}>shares Judge {x.seats[0]}–{x.seats[x.seats.length-1]}</td>
                                          <td>every judge scores all</td>
                                          <td style={{fontFamily:"var(--ff-m)"}}>+{x.each}</td>
                                          <td className="sug-lab">+{judgeTimeText(x.each)}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                                <div className="sug-sum">
                                  Every project gets <b>{sug.panel} score{sug.panel !== 1 ? "s" : ""}</b> ·
                                  each judge reviews <b>{Math.round(sug.min)}–{Math.round(sug.max)} projects</b> ·
                                  about <b>{judgeTimeText(Math.round(sug.max))}</b> for the busiest ·
                                  <b> {sug.total}</b> reviews in total
                                </div>
                                <div style={{display:"flex",gap:".5rem",alignItems:"center",flexWrap:"wrap",marginTop:".5rem"}}>
                                  <button className="btn sec sm" style={{width:"auto"}} onClick={() => applySuggestion(sug)}>
                                    Apply to the grid
                                  </button>
                                  <span className="sug-lab">ticks the boxes above — review it, then press Save judges</span>
                                </div>
                                <p className="sug-note">
                                  <b>Why this split.</b> Each judge gets <b>one scored department</b>, sized to its project count.
                                  “{sug.panel} judges per project” shares the work <i>inside</i> a department but is blind{" "}
                                  <i>across</i> them — a judge ticked into three departments collects three separate shares, which
                                  is how one judge ends up with four times another's load. One department each also means nobody
                                  switches between two different rubrics halfway through.
                                  {sug.extras.length > 0 && <> The comment-only department{sug.extras.length !== 1 ? "s" : ""} are
                                  too small to split, so they ride along with the lightest group.</>}
                                  {" "}Times assume about {MIN_PER_PROJECT} minutes a project — a planning guide, not a limit.
                                  {judges.length > 0 && <> <b>Note:</b> {judges.length} judge{judges.length !== 1 ? "s have" : " has"} already
                                  signed in and cannot lose a department, so Apply keeps what they already have.</>}
                                </p>
                              </>
                            )}
                          </div>
                        );
                      })()}
                      <div style={{display:"flex",gap:".5rem",alignItems:"center",flexWrap:"wrap",marginTop:".6rem"}}>
                        <button className="btn sm" style={{width:"auto"}} disabled={!dirty} onClick={saveRoster}>Save judges</button>
                        {dirty && <button className="btn sec sm" style={{width:"auto"}} onClick={() => { setSetupErr(""); setRosterDraft(null); setLabelDrafts({}); }}>Cancel</button>}
                        <span style={{fontSize:".78rem",color:"var(--dim)"}}>
                          {nums.filter(n => (map[n] || []).length).length} judge number{nums.filter(n => (map[n] || []).length).length !== 1 ? "s" : ""} in use
                        </span>
                      </div>
                      <p style={{fontSize:".76rem",color:"var(--dim)",marginTop:".6rem"}}>
                        After judges sign in you can tick more departments for them, but not untick one — remove that judge on
                        the Judges tab instead. Names are private: only your school's admins can see them. The Projects column is
                        how many projects that judge will score (≈ = estimate until saved).
                      </p>
                    </>)}
                  </div>
                );
              })()}

              {/* ── Judging schedule (2026-10p) ── */}
              <div className="card" id="schedule">
                <div className="lbl" style={{marginBottom:".4rem"}}>📅 Judging schedule</div>
                {!hasSchedule ? (
                  <div className="judge-num-miss" style={{textAlign:"left"}}>
                    The judging schedule needs a database update that has not been run yet (migration 2026-10p).
                  </div>
                ) : <>
                <p style={{fontSize:".82rem",color:"var(--dim)",marginBottom:".6rem"}}>
                  Import your schedule grid (one row per judge, one column per round, a project <b>code</b> in each
                  cell — save it from Excel as <b>CSV</b>). Once saved, each judge's tablet lists their projects
                  <b> in round order with the times</b>, and the schedule decides who judges what: the grid above,
                  "judges per project", Rebalance and the Suggested setup are switched off until you remove it.
                </p>
                {scheduleActive() && !schedDraft && (() => {
                  const nums = [...new Set(schedule.map(s => s.judge_number))];
                  const projs = new Set(schedule.map(s => s.project_id));
                  const missing = unscheduledProjects();
                  return (
                    <div className="sched-sum" data-testid="sched-active">
                      <div><span className="badge bg">● In use</span>{" "}
                        <b>{nums.length}</b> judges · <b>{scheduleRounds().length}</b> rounds
                        {scheduleRounds().length > 0 && <> ({scheduleRounds()[0].start}–{scheduleRounds()[scheduleRounds().length - 1].end})</>} ·
                        <b> {schedule.length}</b> visits · <b>{projs.size}</b> of {projects.filter(p => p.department_id).length} projects</div>
                      {missing.length > 0 && <div className="judge-num-miss" style={{textAlign:"left",marginTop:".5rem"}}>
                        ⚠ {missing.length} project{missing.length !== 1 ? "s are" : " is"} not in the schedule, so nobody will visit {missing.length !== 1 ? "them" : "it"}:{" "}
                        {missing.slice(0, 8).map(p => projectCode(p)).join(", ")}{missing.length > 8 ? "…" : ""}. Add {missing.length !== 1 ? "them" : "it"} to the file and import it again.
                      </div>}
                      <div style={{display:"flex",gap:".5rem",flexWrap:"wrap",marginTop:".6rem"}}>
                        <button className="btn sec sm" style={{width:"auto"}} onClick={printJudgeSheets}>🖨 Judge sheets</button>
                        <button className="btn sec sm" style={{width:"auto"}} onClick={printBoothSheet}>🖨 Booth visit times</button>
                        {!schedClearAsk
                          ? <button className="btn danger sm" style={{width:"auto"}} disabled={schedBusy} onClick={() => setSchedClearAsk(true)}>Remove schedule</button>
                          : <span className="sched-ask">Remove it? Lists go back to the judge grid. Scores are kept.
                              <button className="btn danger sm" style={{width:"auto"}} disabled={schedBusy} onClick={clearSchedule}>Yes, remove</button>
                              <button className="btn sec sm" style={{width:"auto"}} onClick={() => setSchedClearAsk(false)}>Cancel</button></span>}
                      </div>
                    </div>
                  );
                })()}

                {schedDraft ? (() => {
                  const d = schedDraft, blocked = schedDraftBlocked(d);
                  const rounds = d.slots.filter(s => s.kind === "round");
                  return (
                    <div className="sched-review" data-testid="sched-review">
                      <div style={{fontWeight:600,marginBottom:".35rem"}}>Check before saving — {d.fileName}</div>
                      <div style={{fontSize:".85rem"}}>
                        <b>{d.judges}</b> judges · <b>{rounds.length}</b> rounds
                        {rounds.length > 0 && <> ({rounds[0].start}–{rounds[rounds.length - 1].end})</>}
                        {d.slots.some(s => s.kind === "break") && <> · {d.slots.filter(s => s.kind === "break").map(s => `${s.label} ${s.start}–${s.end}`).join(" · ")}</>}
                        <br/><b>{d.entries.length}</b> visits · visits per project:{" "}
                        {Object.entries(d.spread).sort((a, b) => b[0] - a[0]).map(([v, n]) => `${n} project${n !== 1 ? "s" : ""} × ${v}`).join(" · ")}
                      </div>
                      {d.unknown.length > 0 && <div className="sched-bad" data-testid="sched-unknown">
                        ✗ {d.unknown.length} code{d.unknown.length !== 1 ? "s do" : " does"} not match any project:{" "}
                        {d.unknown.slice(0, 8).map(u => `${u.code} (Judge ${u.number}, R${u.round})`).join(", ")}{d.unknown.length > 8 ? "…" : ""}.
                        Codes must match exactly what the app shows (e.g. {projects[0] ? projectCode(projects[0]) : "PK-LS-001"}).</div>}
                      {d.twice.length > 0 && <div className="sched-bad">✗ A judge visits the same project twice: {d.twice.map(t => `Judge ${t.number} → ${t.code}`).join(", ")}.</div>}
                      {d.overMax.length > 0 && <div className="sched-bad">✗ Judge {d.overMax.join(", ")} {d.overMax.length !== 1 ? "are" : "is"} above Maximum judges ({judgeMax()}). Raise it in the Judges box above first.</div>}
                      {d.missing.length > 0 && <div className="sched-warn" data-testid="sched-missing">
                        ⚠ {d.missing.length} project{d.missing.length !== 1 ? "s are" : " is"} in no judge's row — nobody would visit {d.missing.length !== 1 ? "them" : "it"}:{" "}
                        {d.missing.slice(0, 8).map(p => projectCode(p)).join(", ")}{d.missing.length > 8 ? "…" : ""}.</div>}
                      {d.clash.length > 0 && <div className="sched-warn" data-testid="sched-clash">
                        ⚠ Two judges at the same booth in the same round: {d.clash.slice(0, 6).map(c => `${c.code} in R${c.round} (Judges ${c.judges.join(" + ")})`).join(", ")}.</div>}
                      {!blocked && d.missing.length === 0 && d.clash.length === 0 &&
                        <div className="brand-ok" style={{marginTop:".4rem"}}>✓ Every code matches a project, every project is visited, and no booth has two judges at once.</div>}
                      <div style={{display:"flex",gap:".5rem",flexWrap:"wrap",marginTop:".6rem"}}>
                        <button className="btn sm" style={{width:"auto"}} disabled={blocked || schedBusy} onClick={saveSchedule}>
                          {schedBusy ? "Saving…" : scheduleActive() ? "Replace the schedule" : "Save schedule"}</button>
                        <button className="btn sec sm" style={{width:"auto"}} onClick={() => { setSchedDraft(null); setSchedMsg(null); }}>Cancel</button>
                        {blocked && <span style={{fontSize:".78rem",color:"var(--red)"}}>Fix the ✗ items in the file and import it again.</span>}
                      </div>
                    </div>
                  );
                })() : (
                  <div style={{display:"flex",gap:".6rem",flexWrap:"wrap",alignItems:"center",marginTop:".4rem"}}>
                    <label className="btn sec sm" style={{width:"auto",cursor:"pointer"}}>
                      ⬆ {scheduleActive() ? "Import a new version" : "Import schedule (CSV)"}
                      <input type="file" accept=".csv,text/csv,.xlsx,.xls" style={{display:"none"}} aria-label="Import judging schedule"
                        onChange={e => { importScheduleFile(e.target.files?.[0]); e.target.value = ""; }} />
                    </label>
                    <label className="btn sec sm" style={{width:"auto",cursor:"pointer"}}>
                      ⬆ Import booth numbers (CSV)
                      <input type="file" accept=".csv,text/csv,.xlsx,.xls" style={{display:"none"}} aria-label="Import booth numbers"
                        onChange={e => { importBoothFile(e.target.files?.[0]); e.target.value = ""; }} />
                    </label>
                    <button type="button" className="btn sec sm" style={{width:"auto"}} onClick={downloadBoothTemplate} disabled={!projects.length}>⬇ Booth template</button>
                    <span style={{fontSize:".76rem",color:"var(--dim)"}}>Booth numbers: download the booth template, fill in its “Booth #” column, save as CSV and import it — saved as each project's Room / booth.</span>
                  </div>
                )}
                {!schedDraft && (() => {
                  // Template maker: the times are worked out from these numbers (schedTemplateSlots).
                  const t = schedTemplateSlots(schedTpl);
                  const set = (k) => (e) => setSchedTpl(s => ({ ...s, [k]: e.target.value }));
                  const field = (k, label, w = 70) => (
                    <label className="tpl-field" key={k}><span>{label}</span>
                      <input type="text" inputMode={k === "start" || k === "breaksAfter" ? "text" : "numeric"} value={schedTpl[k]} onChange={set(k)} aria-label={label} style={{ width: w }} /></label>);
                  return (
                    <details className="sched-tpl" data-testid="sched-tpl">
                      <summary>📄 Make a blank schedule template (CSV)</summary>
                      <p style={{fontSize:".8rem",color:"var(--dim)",margin:".5rem 0"}}>
                        Set your day, download, then fill the grid in Excel: one row per judge (Judge 1 … Judge {judgeMax()}), a project code in each
                        round. Every project code is listed under the grid to copy from. Save it as CSV and import it above — the review then checks
                        every code, every project's visits and every booth.
                      </p>
                      <div className="tpl-grid">
                        {field("start", "First round starts", 70)}
                        {field("visit", "Minutes per visit")}
                        {field("gap", "Minutes between visits")}
                        {field("rounds", "Rounds")}
                        {field("breaksAfter", "Break after rounds", 90)}
                        {field("breakMin", "Break minutes")}
                        {field("wrapMin", "Wrap-up minutes")}
                      </div>
                      {t.error
                        ? <div className="brand-err" role="alert">{t.error}</div>
                        : <div className="tpl-preview" data-testid="tpl-preview">{t.slots.map(s => `${s.label} ${s.start}–${s.end}`).join(" · ")}</div>}
                      <div style={{display:"flex",gap:".5rem",flexWrap:"wrap",marginTop:".5rem"}}>
                        <button type="button" className="btn sm" style={{width:"auto"}} disabled={!!t.error} onClick={downloadScheduleTemplate}>⬇ Download template</button>
                        <button type="button" className="btn sec sm" style={{width:"auto"}} onClick={() => setSchedTpl(SCHED_TPL_DEFAULT)}>Reset times</button>
                      </div>
                    </details>
                  );
                })()}
                {schedMsg && <div className={schedMsg.ok ? "brand-ok" : "brand-err"} role={schedMsg.ok ? "status" : "alert"} data-testid="sched-msg">{schedMsg.text}</div>}
                </>}
              </div>

              {/* ── Project codes ("PK-LS-001") ── */}
              {(() => {
                const editing = codeFormatDraft !== null;
                const draft   = editing ? codeFormatDraft : codeFormat;
                const problem = editing ? validateCodeFormat(draft) : "";
                const fmt     = problem ? codeFormat : draft.trim();   // preview the draft only when it is valid
                const sample  = [...projects].sort((a, b) => String(a.num).localeCompare(String(b.num), undefined, { numeric: true })).slice(0, 3);
                const d0 = [...departments].sort((a, b) => a.ord - b.ord)[0];
                const c0 = categories[0];
                const examples = sample.length
                  ? sample.map(p => ({ key: p.id, code: projectCode(p, fmt), what: `${p.title || "Untitled"}` }))
                  : [{ key: "sample", code: formatProjectCode(fmt, { DEPT: d0?.code || "PK", CAT: c0?.code || "LS", NUM: "001", GRADE: "5" }),
                       what: `example: ${d0?.name || "PreK"} · ${c0?.name || "Life Science"} · project 001` }];
                // Two projects with the same code (usually a duplicated project number).
                const codes = projects.map(p => projectCode(p, fmt));
                const dups  = [...new Set(codes.filter((c, i) => codes.indexOf(c) !== i))];
                return (
                  <div className="card">
                    <div className="lbl" style={{marginBottom:".4rem"}}>Project codes</div>
                    <p style={{fontSize:".82rem",color:"var(--dim)",marginBottom:".7rem"}}>
                      Every project gets a code built from its <b>department code</b>, <b>category code</b> and <b>number</b> —
                      e.g. <b style={{fontFamily:"var(--ff-m)"}}>PK-LS-001</b> for PreK · Life Science · project 001. Judges, results,
                      printouts and exports all show it. Change the codes themselves with ✏️ on the department and category rows.
                    </p>
                    <div className="code-fmt">
                      <input type="text" aria-label="Project code format" value={draft} maxLength={40}
                        onChange={e => { setSetupErr(""); setCodeFormatDraft(e.target.value); }} />
                      {CODE_TOKENS.map(t => (
                        <button key={t} type="button" className="code-token"
                          onClick={() => { setSetupErr(""); setCodeFormatDraft(`${draft}{${t}}`); }}>{`{${t}}`}</button>
                      ))}
                    </div>
                    <div className="code-legend">
                      <span><code>{"{DEPT}"}</code> department code</span>
                      <span><code>{"{CAT}"}</code> category code</span>
                      <span><code>{"{NUM}"}</code> project number <b>(required)</b></span>
                      <span><code>{"{GRADE}"}</code> grade</span>
                    </div>
                    {problem && <div className="err">⚠ {problem}</div>}
                    <div className="code-examples">
                      {examples.map(x => (
                        <div key={x.key}><span className="code-ex">{x.code || "—"}</span> <span style={{color:"var(--dim)"}}>{x.what}</span></div>
                      ))}
                    </div>
                    {dups.length > 0 && (
                      <div className="judge-num-miss" style={{textAlign:"left"}}>
                        ⚠ Some projects share a code ({dups.slice(0, 3).join(", ")}{dups.length > 3 ? "…" : ""}) — usually two projects with the
                        same number. Give one of them a new number on the Projects tab.
                      </div>
                    )}
                    <div style={{display:"flex",gap:".5rem",flexWrap:"wrap",marginTop:".7rem"}}>
                      <button className="btn sm" style={{width:"auto"}} disabled={!editing || !!problem || draft.trim() === codeFormat}
                        onClick={() => saveCodeFormat(draft)}>Save format</button>
                      {editing && <button className="btn sec sm" style={{width:"auto"}} onClick={() => { setSetupErr(""); setCodeFormatDraft(null); }}>Cancel</button>}
                      {codeFormat !== DEFAULT_CODE_FORMAT && !editing &&
                        <button className="btn sec sm" style={{width:"auto"}} onClick={() => saveCodeFormat(DEFAULT_CODE_FORMAT)}>Reset to {DEFAULT_CODE_FORMAT}</button>}
                    </div>
                  </div>
                );
              })()}

              {/* ── Project categories ── */}
              <div className="card">
                <div className="lbl" style={{marginBottom:".4rem"}}>Project Categories</div>
                <p style={{fontSize:".82rem",color:"var(--dim)",marginBottom:".9rem"}}>
                  The subject areas students pick from — yours alone, not shared with other schools.
                  A robotics fair can replace all of these. The code is used to build registration numbers (e.g. <code>JHS-LS-001</code>).
                  Renaming or deleting one never changes projects already saved under it: they keep their old label.
                </p>

                <div className="setup-rows">
                  {[...categories].sort((a,b)=>a.ord-b.ord).map((cat, i, arr) => {
                    const used = projects.filter(p => p.cat === cat.name).length;
                    const edit = catEdits[cat.id];
                    return (
                      <div key={cat.id || cat.name} className="setup-row">
                        <div className="setup-ord">
                          <button className="proj-act-btn" disabled={i===0} title="Move up"
                            onClick={() => moveCategory(cat.id, -1)}>↑</button>
                          <button className="proj-act-btn" disabled={i===arr.length-1} title="Move down"
                            onClick={() => moveCategory(cat.id, 1)}>↓</button>
                        </div>
                        <div className="setup-main">
                          {edit ? (
                            <div className="setup-edit">
                              <input type="text" value={edit.name} placeholder="Category name"
                                onChange={e => setCatEdits(p => ({...p, [cat.id]: {...p[cat.id], name: e.target.value}}))} />
                              <input type="text" value={edit.code} placeholder="Code" maxLength={5} className="setup-code-in"
                                onChange={e => setCatEdits(p => ({...p, [cat.id]: {...p[cat.id], code: e.target.value}}))} />
                              <button className="btn sm" style={{width:"auto"}} onClick={() => saveCategory(cat.id)}>Save</button>
                              <button className="btn sec sm" style={{width:"auto"}}
                                onClick={() => { setSetupErr(""); setCatEdits(p => { const n={...p}; delete n[cat.id]; return n; }); }}>Cancel</button>
                            </div>
                          ) : (
                            <>
                              <div className="setup-name">{cat.name}</div>
                              <div className="setup-meta">
                                {cat.code && <span className="badge bp">{cat.code}</span>}
                                {" "}{used} project{used!==1?"s":""}
                              </div>
                            </>
                          )}
                        </div>
                        {!edit && (
                          <div className="setup-acts">
                            <button className="proj-act-btn" title="Rename"
                              onClick={() => { setSetupErr(""); setCatEdits(p => ({...p, [cat.id]: { name: cat.name, code: cat.code || "" }})); }}>✏️</button>
                            <button className="proj-act-btn del" title="Delete"
                              onClick={() => requestDeleteCategory(cat.id)}>🗑</button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="setup-add">
                  <input type="text" placeholder="New category name" value={newCat.name}
                    onChange={e => setNewCat(p => ({...p, name: e.target.value}))}
                    onKeyDown={e => e.key==="Enter" && addCategory(newCat.name, newCat.code)} />
                  <input type="text" placeholder="Code" maxLength={5} className="setup-code-in" value={newCat.code}
                    onChange={e => setNewCat(p => ({...p, code: e.target.value}))}
                    onKeyDown={e => e.key==="Enter" && addCategory(newCat.name, newCat.code)} />
                  <button className="btn sm" style={{width:"auto"}} onClick={() => addCategory(newCat.name, newCat.code)}>+ Add</button>
                </div>
                <div style={{marginTop:".75rem"}}>
                  <button className="btn sec sm" style={{width:"auto"}} onClick={restoreDefaultCategories}>
                    ↺ Restore built-in categories
                  </button>
                </div>
              </div>

              {/* ── Minimum score to place (rule 72) ── */}
              <div className="card" id="min-place">
                <div className="lbl" style={{marginBottom:".4rem"}}>Minimum score to place</div>
                <p style={{fontSize:".82rem",color:"var(--dim)",marginBottom:".7rem"}}>
                  A project must average at least this much of <b>its own maximum</b> to take 1st, 2nd or 3rd.
                  Anything below still appears in the results with its real score — it just gets no medal.
                  Set <b>0</b> to turn the rule off. It is a percentage, not points, so it means the same on
                  every rubric you use{" "}
                  {minPlacePct > 0 && <>— currently <b>{minPlaceText()}</b></>}.
                </p>
                {minPlaceDraft === null ? (
                  <div style={{display:"flex",alignItems:"center",gap:".6rem",flexWrap:"wrap"}}>
                    <span className={`badge ${minPlacePct > 0 ? "ba" : "bg"}`} style={{fontFamily:"var(--ff-m)"}}>
                      {minPlacePct > 0 ? `${minPlacePct}% to place` : "Off — any score can place"}
                    </span>
                    <button className="btn sec sm" style={{width:"auto"}}
                      onClick={() => { setMinPlaceDraft(String(minPlacePct)); setMinPlaceMsg(null); }}>✏️ Change</button>
                  </div>
                ) : (
                  <div style={{display:"flex",alignItems:"center",gap:".5rem",flexWrap:"wrap"}}>
                    <input type="text" aria-label="Minimum score to place, percent" maxLength={2}
                      style={{width:"5rem"}} placeholder="0"
                      value={minPlaceDraft}
                      onChange={e => { setMinPlaceDraft(e.target.value.replace(/\D/g,"").slice(0,2)); setMinPlaceMsg(null); }}
                      onKeyDown={e => { if (e.key === "Enter") saveMinPlacePct(); }} />
                    <span style={{fontSize:".85rem",color:"var(--dim)"}}>% of each project's maximum</span>
                    <button className="btn sm" style={{width:"auto"}} onClick={saveMinPlacePct}>Save</button>
                    <button className="btn sec sm" style={{width:"auto"}}
                      onClick={() => { setMinPlaceDraft(null); setMinPlaceMsg(null); }}>Cancel</button>
                  </div>
                )}
                {minPlaceMsg && (
                  <div className={minPlaceMsg.ok ? "brand-ok" : "brand-err"} role={minPlaceMsg.ok ? "status" : "alert"}>{minPlaceMsg.text}</div>
                )}
              </div>

              {/* ── School year ("SY 2026-2027") ── */}
              <div className="card" id="school-year">
                <div className="lbl" style={{marginBottom:".4rem"}}>School year</div>
                <p style={{fontSize:".82rem",color:"var(--dim)",marginBottom:".7rem"}}>
                  Shown as <b>SY {syText}</b> on the student registration form, the dashboard and the default title of your
                  public results. Leave it empty to follow the calendar (a new school year starts in August).
                </p>
                {schoolYearDraft === null ? (
                  <div className="brand-acts">
                    <b style={{fontFamily:"var(--ff-m)"}}>SY {syText}</b>
                    {!schoolYear && <span style={{fontSize:".8rem",color:"var(--dim)"}}>(automatic)</span>}
                    <button className="btn sec sm" style={{width:"auto"}}
                      onClick={() => { setSchoolYearDraft(schoolYear); setSchoolYearMsg(null); }}>✏️ Change</button>
                  </div>
                ) : (
                  <div className="setup-add">
                    <input type="text" aria-label="School year" maxLength={24} placeholder={`${AUTO_SCHOOL_YEAR} (empty = automatic)`}
                      value={schoolYearDraft} onChange={e => { setSchoolYearDraft(e.target.value); setSchoolYearMsg(null); }}
                      onKeyDown={e => e.key === "Enter" && saveSchoolYear()} />
                    <button className="btn sm" style={{width:"auto"}} onClick={saveSchoolYear}>Save</button>
                    <button className="btn sec sm" style={{width:"auto"}}
                      onClick={() => { setSchoolYearDraft(null); setSchoolYearMsg(null); }}>Cancel</button>
                  </div>
                )}
                {schoolYearMsg && (
                  <div className={schoolYearMsg.ok ? "brand-ok" : "brand-err"} role={schoolYearMsg.ok ? "status" : "alert"}>{schoolYearMsg.text}</div>
                )}
              </div>

              {/* ── School branding (migration 2026-10l) ── */}
              {(() => {
                const kb = (n) => `${Math.max(1, Math.round(n / 1024))} KB`;
                const fmtName = (t) => ({ "image/webp": "WebP", "image/png": "PNG", "image/jpeg": "JPG" }[t] || t);
                const msgFor = (kind) => brandMsg?.kind === kind && (
                  <div className={brandMsg.ok ? "brand-ok" : "brand-err"} role={brandMsg.ok ? "status" : "alert"}>{brandMsg.text}</div>);
                const draftFor = (kind) => brandDraft?.kind === kind ? brandDraft : null;
                const picker = (kind, ref) => (
                  <input ref={ref} type="file" accept={BRAND_INPUT_TYPES.join(",")} className="brand-file"
                    aria-label={kind === "logo" ? "Choose a logo image" : "Choose a poster image"} tabIndex={-1}
                    onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; pickBrandFile(kind, f); }} />
                );
                const removeBtn = (kind, label) => brandConfirm === kind ? (
                  <span className="brand-confirm">
                    {kind === "logo" ? "Remove the logo? Your pages will show your initials until you upload one again." : "Remove the poster?"}
                    <button className="btn danger sm" style={{width:"auto"}} disabled={!!brandBusy} onClick={() => removeBrand(kind)}>Remove</button>
                    <button className="btn sec sm" style={{width:"auto"}} onClick={() => setBrandConfirm("")}>Keep</button>
                  </span>
                ) : (
                  <button className="btn sec sm" style={{width:"auto"}} disabled={!!brandBusy} onClick={() => { setBrandConfirm(kind); setBrandMsg(null); }}>{label}</button>
                );
                const ld = draftFor("logo"), pd = draftFor("poster");
                const altEditing = posterAltDraft !== null;
                return (
                  <div className="card" id="branding">
                    <div className="lbl" style={{marginBottom:".4rem"}}>School branding</div>
                    <p style={{fontSize:".82rem",color:"var(--dim)",marginBottom:".9rem"}}>
                      Your <b>logo</b> appears on your school's landing page, the student registration form, the public results,
                      the public project list and printouts. The <b>poster</b> (optional) appears below the sign-in buttons and on the
                      registration and results pages — never on judges' scoring screens. Images are shrunk in your browser before
                      upload (logo to 512 px, poster to 1600 px). Visitors see the change straight away.
                    </p>
                    {branding.missing && (
                      <div className="brand-err" style={{marginBottom:".8rem"}}>
                        Branding is not set up on the server yet — run <b>migration-2026-10l-school-branding.sql</b> in the Supabase
                        SQL editor. Until then your pages show {logoUrl ? "your current logo" : "your school's initials"}.
                      </div>
                    )}
                    <div className="brand-grid">
                      {/* Logo */}
                      <div className="brand-item">
                        <div className="brand-item-h">Logo</div>
                        <div className="brand-preview logo">
                          {ld ? <img src={ld.url} alt="New logo (not saved yet)" />
                              : <SchoolLogo src={logoUrl} name={currentSchool?.name} size={96} pending={brandPending} />}
                        </div>
                        {picker("logo", logoInputRef)}
                        {ld ? (<>
                          <div className="brand-meta">New logo · {ld.width}×{ld.height} · {kb(ld.blob.size)} {fmtName(ld.type)} <span>(not saved yet)</span></div>
                          <div className="brand-acts">
                            <button className="btn sm" style={{width:"auto"}} disabled={!!brandBusy} onClick={saveBrandDraft}>
                              {brandBusy === "logo" ? "Saving…" : "✓ Save logo"}</button>
                            <button className="btn sec sm" style={{width:"auto"}} disabled={!!brandBusy} onClick={dropBrandDraft}>Cancel</button>
                          </div>
                        </>) : (
                          <div className="brand-acts">
                            <button className="btn sec sm" style={{width:"auto"}} disabled={!!brandBusy || branding.missing}
                              onClick={() => logoInputRef.current?.click()}>{logoUrl ? "Replace logo" : "⬆ Upload logo"}</button>
                            {branding.logoPath && !branding.missing && removeBtn("logo", "Remove")}
                          </div>
                        )}
                        <div className="brand-hint">PNG, JPG or WebP. Square works best; a transparent background is fine.
                          Without a logo your pages show your school's initials.</div>
                        {msgFor("logo")}
                      </div>

                      {/* Poster */}
                      <div className="brand-item">
                        <div className="brand-item-h">Fair poster <span>(optional)</span></div>
                        <div className="brand-preview poster">
                          {pd ? <img src={pd.url} alt="New poster (not saved yet)" />
                              : posterUrl ? <img src={posterUrl} alt={branding.posterAlt || "Fair poster"} />
                              : <div className="brand-empty">No poster</div>}
                        </div>
                        {picker("poster", posterInputRef)}
                        {(pd || (posterUrl && altEditing)) && (
                          <div className="reg-field" style={{marginTop:".6rem"}}>
                            <label className="lbl" htmlFor="poster-alt">Describe the poster <span className="reg-req">*</span></label>
                            <input id="poster-alt" type="text" maxLength={250} value={posterAltDraft ?? ""}
                              placeholder="e.g. 2026 Science Fair poster: a rocket over the mesa, March 12, gym"
                              onChange={e => setPosterAltDraft(e.target.value)} />
                            <div className="brand-hint">Read aloud by screen readers instead of the picture. Include any date or place shown on it.</div>
                          </div>
                        )}
                        {pd ? (<>
                          <div className="brand-meta">New poster · {pd.width}×{pd.height} · {kb(pd.blob.size)} {fmtName(pd.type)} <span>(not saved yet)</span></div>
                          <div className="brand-acts">
                            <button className="btn sm" style={{width:"auto"}} disabled={!!brandBusy || (posterAltDraft ?? "").trim().length < 3}
                              onClick={saveBrandDraft}>{brandBusy === "poster" ? "Saving…" : "✓ Save poster"}</button>
                            <button className="btn sec sm" style={{width:"auto"}} disabled={!!brandBusy} onClick={dropBrandDraft}>Cancel</button>
                          </div>
                        </>) : altEditing && posterUrl ? (
                          <div className="brand-acts">
                            <button className="btn sm" style={{width:"auto"}} disabled={!!brandBusy || (posterAltDraft ?? "").trim().length < 3}
                              onClick={savePosterAlt}>{brandBusy === "poster" ? "Saving…" : "✓ Save description"}</button>
                            <button className="btn sec sm" style={{width:"auto"}} disabled={!!brandBusy} onClick={() => setPosterAltDraft(null)}>Cancel</button>
                          </div>
                        ) : (<>
                          {posterUrl && <div className="brand-meta">Description: <span>{branding.posterAlt || "—"}</span></div>}
                          <div className="brand-acts">
                            <button className="btn sec sm" style={{width:"auto"}} disabled={!!brandBusy || branding.missing}
                              onClick={() => posterInputRef.current?.click()}>{posterUrl ? "Replace poster" : "⬆ Upload poster"}</button>
                            {posterUrl && <button className="btn sec sm" style={{width:"auto"}} disabled={!!brandBusy}
                              onClick={() => { setPosterAltDraft(branding.posterAlt || ""); setBrandMsg(null); }}>Edit description</button>}
                            {branding.posterPath && removeBtn("poster", "Remove")}
                          </div>
                        </>)}
                        <div className="brand-hint">PNG, JPG or WebP, any shape — it is never cropped or stretched.</div>
                        {msgFor("poster")}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </>}

            {/* JUDGES */}
            {adminTab==="judges" && <>
              <div className="adm-h1">Judge Management</div>
              <div className="adm-sub">Monitor activity and completion per judge · approve device transfer only when needed</div>
              {/* With a judging schedule (2026-10p) the schedule decides the visits: no panels, no
                  Rebalance (it knows nothing about rounds and could double-book a judge). An absent
                  judge is covered by a STAND-IN signing in with that judge's number. */}
              {scheduleActive() && (() => {
                const nums = [...new Set(schedule.map(s => s.judge_number))].sort((a, b) => a - b);
                const absent = nums.filter(n => !judges.some(j => j.alias === `Judge${n}`));
                return (
                  <div className="card panel-card" data-testid="sched-judges">
                    <div style={{fontWeight:700,color:"var(--navy)"}}>📅 Judging schedule — {nums.length} judges, {scheduleRounds().length} rounds</div>
                    <div style={{fontSize:".84rem",marginTop:".3rem"}}>
                      {absent.length === 0
                        ? <span style={{color:"var(--green)"}}>✓ Every scheduled judge has signed in.</span>
                        : <>Not signed in yet: <b>{absent.map(n => `Judge ${n}`).join(", ")}</b>.</>}
                    </div>
                    <div className="hb-note" style={{marginTop:".35rem"}}>
                      A judge who does not come: give a stand-in that judge's <b>number</b> and the invite code — they get
                      the same projects in the same rounds. Rebalance is off while the schedule is in use.
                    </div>
                  </div>
                );
              })()}
              {/* Panels (2026-10k): departments where each project gets N judges. */}
              {!scheduleActive() && departments.filter(d => d.judges_per_project).map(d => {
                const info = panelInfo(d);
                return (
                  <div className="card panel-card" key={`panel-${d.id}`}>
                    <div className="panel-head">
                      <div>
                        <div style={{fontWeight:700,color:"var(--navy)"}}>{d.name} — {info.n} judges per project</div>
                        <div style={{fontSize:".8rem",color:"var(--dim)"}}>
                          {info.rows.length} project{info.rows.length!==1?"s":""} · judges {compressNums(info.seats) || "none"} ·
                          {" "}{info.present.length} of {info.seats.length} signed in
                        </div>
                      </div>
                      <div style={{display:"flex",gap:".4rem",flexWrap:"wrap"}}>
                        <button className="btn sec sm" style={{width:"auto"}} disabled={panelBusy === d.id}
                          onClick={() => setPanelOpen(o => ({ ...o, [d.id]: !o[d.id] }))}>{panelOpen[d.id] ? "Hide" : "Show"} assignments</button>
                        <button className="btn sm amber" style={{width:"auto"}} disabled={panelBusy === d.id || info.absentUnscored === 0 || info.present.length === 0}
                          title={info.present.length === 0 ? "Nobody has signed in to this department yet — nothing to move the work onto."
                            : "Moves unscored projects from judges who have not signed in to judges who have. Scored work never moves."}
                          onClick={() => runPanels(d.id, "rebalance")}>⚖ Rebalance</button>
                      </div>
                    </div>
                    {info.short > 0 && <div className="judge-num-miss" style={{textAlign:"left"}}>⚠ {info.short} project{info.short!==1?"s have":" has"} fewer than {info.n} judges. Tick more judges for {d.name} in Setup, or press Rebalance once judges have signed in.</div>}
                    {info.absentUnscored > 0 && info.present.length > 0 && (
                      <div className="judge-num-miss" style={{textAlign:"left"}}>
                        Judge{info.seats.filter(s => !info.present.includes(s)).length !== 1 ? "s" : ""} {compressNums(info.seats.filter(s => !info.present.includes(s)))} {info.seats.filter(s => !info.present.includes(s)).length !== 1 ? "have" : "has"} not signed in — {info.absentUnscored} unscored review{info.absentUnscored!==1?"s":""} waiting.
                        If they are not coming, press <b>Rebalance</b>.
                      </div>
                    )}
                    {panelOpen[d.id] && (
                      <div className="tbl-wrap" style={{marginTop:".6rem"}}>
                        <table>
                          <thead><tr><th>Project</th><th>Title</th><th>Judges (✓ = scored)</th></tr></thead>
                          <tbody>
                            {info.rows.map(r => (
                              <tr key={r.p.id}>
                                <td style={{fontFamily:"var(--ff-m)",whiteSpace:"nowrap"}}>{projectCode(r.p)}</td>
                                <td style={{maxWidth:"240px"}}>{r.p.title}</td>
                                <td style={{fontFamily:"var(--ff-m)"}}>
                                  {r.nums.length ? r.nums.map(s => `${s}${r.scored.includes(s) ? "✓" : ""}`).join(" · ") : "—"}
                                  {r.nums.length < info.n && <span style={{color:"var(--amber)"}}> (needs {info.n - r.nums.length} more)</span>}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
              {panelMsg && <div className="card" style={{fontSize:".85rem"}}>{panelMsg}</div>}
              <div className="card"><div className="tbl-wrap">
                <table>
                  <thead><tr><th>Alias</th><th>Department</th><th>Joined</th><th>Assigned</th><th>Progress</th><th>Status</th><th>Device / remove</th></tr></thead>
                  <tbody>
                    {judges.length === 0 && (
                      <tr><td colSpan={7} style={{textAlign:"center",color:"var(--dim)",padding:"1rem",fontSize:".85rem"}}>No judges registered yet.</td></tr>
                    )}
                    {departments.map(dept => {
                      // A shared judge (2026-10h) is listed under every department they cover.
                      const deptJudges = judges.filter(j => judgeDeptIds(j).includes(dept.id));
                      if (!deptJudges.length) return null;
                      return [
                        <tr key={`dept-hdr-${dept.id}`}>
                          <td colSpan={7} style={{background:"var(--s2)",fontWeight:600,fontSize:".78rem",color:"var(--navy)",fontFamily:"var(--ff-m)",letterSpacing:".05em",padding:".35rem .75rem"}}>
                            {dept.name.toUpperCase()} — {deptJudges.length}/{schoolNumbering() ? deptJudgeCount(dept) : dept.max_judges}
                            {schoolNumbering() && <span style={{fontWeight:400,opacity:.75}}> · {judgeRangeText(dept)}</span>}
                          </td>
                        </tr>,
                        ...deptJudges.map(j => {
                          const {done,total,pct} = judgeComp(j);
                          const transferKey = `${dept.id}:${j.alias}`;
                          const transferOpen = (!!transferAllowances[transferKey] && Date.now() <= transferAllowances[transferKey])
                                            || (!!transferAllowances[j.alias]     && Date.now() <= transferAllowances[j.alias]);
                          return (
                            <tr key={j.id}>
                              <td style={{fontFamily:"var(--ff-m)",color:"var(--navy)"}}>{j.alias}</td>
                              <td><span className="badge bp" style={{fontSize:".72rem"}}>{dept.name}</span>
                                {judgeDeptIds(j).length > 1 && <span style={{display:"block",fontSize:".7rem",color:"var(--dim)",marginTop:".15rem"}}>
                                  also {judgeDeptIds(j).filter(id => id !== dept.id).map(id => departments.find(d => d.id === id)?.name).filter(Boolean).join(", ")}
                                </span>}
                              </td>
                              <td style={{color:"var(--dim)",fontSize:".78rem"}}>{fmt(j.joinedAt)}</td>
                              <td>{total}</td>
                              <td>
                                <div style={{display:"flex",alignItems:"center",gap:".5rem"}}>
                                  <div className="pbar" style={{width:"60px",height:"4px"}}>
                                    <div className="pfill" style={{width:`${pct}%`,height:"4px"}} />
                                  </div>
                                  <span style={{fontFamily:"var(--ff-m)",fontSize:".76rem"}}>{done}/{total}</span>
                                </div>
                              </td>
                              <td><span className={`badge ${total===0?"bb":done===total?"bg":done>0?"ba":"br"}`}>
                                {total===0?"Nothing to score":done===total?"Complete":done>0?"In Progress":"Not Started"}
                              </span></td>
                              <td>
                                <button className="btn sec sm" style={{width:"auto"}} onClick={() => allowJudgeTransfer(j.alias)}>
                                  {transferOpen ? "Approved (active)" : "Allow Transfer"}
                                </button>
                                <button className="btn danger sm" style={{width:"auto",marginLeft:".35rem"}}
                                  onClick={() => { setRemoveJudgeAsk(j); setRemoveJudgePin(""); setRemoveJudgeErr(""); }}>Remove</button>
                              </td>
                            </tr>
                          );
                        })
                      ];
                    })}
                    {/* Judges without a department (legacy / migration) */}
                    {judges.filter(j => judgeDeptIds(j).length === 0).map(j => {
                      const {done,total,pct} = judgeComp(j);
                      const transferOpen = !!transferAllowances[j.alias] && Date.now() <= transferAllowances[j.alias];
                      return (
                        <tr key={j.id}>
                          <td style={{fontFamily:"var(--ff-m)",color:"var(--navy)"}}>{j.alias}</td>
                          <td><span className="badge br" style={{fontSize:".72rem"}}>Unassigned</span></td>
                          <td style={{color:"var(--dim)",fontSize:".78rem"}}>{fmt(j.joinedAt)}</td>
                          <td>{total}</td>
                          <td>
                            <div style={{display:"flex",alignItems:"center",gap:".5rem"}}>
                              <div className="pbar" style={{width:"60px",height:"4px"}}>
                                <div className="pfill" style={{width:`${pct}%`,height:"4px"}} />
                              </div>
                              <span style={{fontFamily:"var(--ff-m)",fontSize:".76rem"}}>{done}/{total}</span>
                            </div>
                          </td>
                          <td><span className={`badge ${total===0?"bb":done===total?"bg":done>0?"ba":"br"}`}>
                            {total===0?"Nothing to score":done===total?"Complete":done>0?"In Progress":"Not Started"}
                          </span></td>
                          <td>
                            <button className="btn sec sm" style={{width:"auto"}} onClick={() => allowJudgeTransfer(j.alias)}>
                              {transferOpen ? "Approved (active)" : "Allow Transfer"}
                            </button>
                            <button className="btn danger sm" style={{width:"auto",marginLeft:".35rem"}}
                              onClick={() => { setRemoveJudgeAsk(j); setRemoveJudgePin(""); setRemoveJudgeErr(""); }}>Remove</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div></div>
            </>}

            {/* PROJECTS */}
            {adminTab==="projects" && <>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:".5rem"}}>
                <div>
                  <div className="adm-h1">Projects Overview</div>
                  <div className="adm-sub">Manage projects, view rubric breakdown, and control project access</div>
                </div>
                <div style={{display:"flex",gap:".4rem",flexWrap:"wrap"}}>
                  <button className="btn sec sm" style={{width:"auto"}} onClick={() => setScanOpen(true)} disabled={scanOpen}>
                    📷 Scan forms
                  </button>
                  <button className="btn sm" style={{width:"auto"}} onClick={() => {
                    const autoNum = nextProjectNum();
                    projAutoNumRef.current = autoNum;
                    setProjForm(blankProjForm(autoNum, catNames()[0] || ""));
                    setShowAddProject(true); setEditingProject(null); setProjSaveErr("");
                  }}>
                    + Add Project
                  </button>
                </div>
              </div>

              {/* Printed code cards that no longer match their project — the whole list, any department. */}
              {(() => {
                if (!codeCardsPrinted.at) return null;
                const stale = projects.filter(p => cardStatus(p).state === "changed").length;
                const gone  = removedCards().length;
                if (!stale && !gone) return null;
                return (
                  <div className="card" data-testid="cc-banner" style={{margin:".75rem 0",borderColor:"var(--amber)",background:"var(--amber-l)",display:"flex",gap:".6rem",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap"}}>
                    <div style={{fontSize:".85rem",color:"#92400e",fontWeight:600}}>
                      🏷️ {stale ? `${stale} printed code card${stale !== 1 ? "s no longer match" : " no longer matches"} its project` : ""}
                      {stale && gone ? " · " : ""}{gone ? `${gone} card${gone !== 1 ? "s" : ""} for a removed project` : ""}
                    </div>
                    <button className="btn amber sm" style={{width:"auto"}} onClick={() => {
                      setCardDept("all"); setCardWhich("changed");
                      document.getElementById("code-cards")?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}>Review &amp; reprint</button>
                  </div>
                );
              })()}

              {/* Participation-form scanner — see CLAUDE.md "📷 Form scanning" */}
              {scanOpen && (() => {
                const count = (s) => scanCards.filter(c => c.status === s).length;
                const readyToSave = scanCards.filter(c => c.status === "ready" && !c.notForm && !scanProblems(c).length && !scanDuplicate(c)).length;
                const needsAttention = scanCards.filter(c => c.status === "error" || (c.status === "ready" && (c.notForm || scanProblems(c).length || scanDuplicate(c)))).length;
                return (
                  <div className="scan-panel">
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:".5rem",flexWrap:"wrap"}}>
                      <div>
                        <div style={{fontWeight:600,fontSize:".95rem"}}>📷 Scan participation forms</div>
                        <div style={{fontSize:".76rem",color:"var(--dim)",marginTop:".2rem",maxWidth:"560px"}}>
                          Photos are sent to Google Gemini to be read and are <b>not stored</b>. Fields the AI was unsure of are
                          <span className="scan-unsure" style={{padding:"0 .3rem",borderRadius:"4px",margin:"0 .25rem"}}>highlighted</span>.
                          Check every card against the photo before saving.
                        </div>
                      </div>
                      <button className="btn sec sm" style={{width:"auto"}} disabled={scanSaving} onClick={() => closeScanner(false)}>Done</button>
                    </div>

                    <div className="scan-actions">
                      <label className="btn sm" style={{width:"auto",cursor:"pointer"}}>
                        📁 Choose photos / PDFs
                        <input type="file" accept="image/*,application/pdf" multiple style={{display:"none"}}
                          onChange={e => { scanAddFiles(e.target.files); e.target.value = ""; }} />
                      </label>
                      <label className="btn sec sm" style={{width:"auto",cursor:"pointer"}}>
                        📸 Take photo
                        <input type="file" accept="image/*" capture="environment" style={{display:"none"}}
                          onChange={e => { scanAddFiles(e.target.files); e.target.value = ""; }} />
                      </label>
                      <button className="btn sec sm" style={{width:"auto"}} onClick={() => setScanCards(cs => [...cs, newScanCard(null, null)])}>
                        ✍️ Blank card
                      </button>
                    </div>

                    {scanCards.length > 0 && (
                      <div className="scan-summary">
                        <span>⏳ {count("reading")} reading</span>
                        <span>✓ {readyToSave} ready</span>
                        <span style={{color: needsAttention ? "var(--amber)" : undefined}}>⚠ {needsAttention} need attention</span>
                        <span>💾 {count("saved")} saved</span>
                        <button className="btn sm" style={{width:"auto",marginLeft:"auto"}}
                          disabled={scanSaving || readyToSave === 0} onClick={saveAllScanCards}>
                          {scanSaving ? "Saving…" : `Save all ready (${readyToSave})`}
                        </button>
                      </div>
                    )}

                    {scanDiscardAsk && (
                      <div className="scan-msg warn" style={{display:"flex",alignItems:"center",gap:".5rem",flexWrap:"wrap"}}>
                        <span>{scanCards.filter(c => c.status !== "saved").length} card(s) are not saved and will be discarded.</span>
                        <button className="btn danger sm" style={{width:"auto"}} onClick={() => closeScanner(true)}>Discard &amp; close</button>
                        <button className="btn sec sm" style={{width:"auto"}} onClick={() => setScanDiscardAsk(false)}>Keep reviewing</button>
                      </div>
                    )}

                    {scanCards.map(renderScanCard)}
                  </div>
                );
              })()}

              {/* Add / Edit project form */}
              {(showAddProject || editingProject) && (
                <div className="proj-form" ref={projFormRef}>
                  {/* Name the project being edited: "Edit Project" alone is ambiguous on a
                      63-project list, and the card it was opened from is now scrolled away. */}
                  <div style={{fontWeight:600,marginBottom:".75rem",fontSize:".95rem"}}>
                    {editingProject
                      ? `Edit Project${(() => { const ep = projects.find(p => p.id === editingProject);
                          return ep ? ` #${ep.num} — ${ep.title}` : ""; })()}`
                      : "Add New Project"}
                  </div>
                  <div className="proj-form-grid full">
                    <div>
                      <div className="lbl">Title</div>
                      <input type="text" placeholder="Project title..." value={projForm.title}
                        onChange={e => setProjForm(f => ({...f, title:e.target.value}))} />
                    </div>
                  </div>
                  <div className="proj-form-grid" style={{marginTop:".5rem"}}>
                    <div>
                      <div className="lbl">Department</div>
                      <select className="delib-rec-select" value={projForm.department_id}
                        onChange={e => setProjForm(f => ({...f, department_id:e.target.value}))}>
                        <option value="">— Unassigned —</option>
                        {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <div className="lbl">Category</div>
                      <select className="delib-rec-select" value={projForm.cat}
                        onChange={e => setProjForm(f => ({...f, cat:e.target.value}))}>
                        {/* A project saved under a pre-2026-10 category keeps it until changed */}
                        {projForm.cat && !catNames().includes(projForm.cat) &&
                          <option value={projForm.cat}>{projForm.cat} (old category)</option>}
                        {catNames().map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="proj-form-grid" style={{marginTop:".5rem"}}>
                    <div>
                      <div className="lbl">Grade <span style={{fontWeight:400,textTransform:"none",letterSpacing:0,fontSize:".7rem"}}>(blank = highest student grade)</span></div>
                      <input type="text" placeholder={highestGrade(projForm.members) || "e.g. 9"} value={projForm.grade}
                        onChange={e => setProjForm(f => ({...f, grade:e.target.value}))} />
                    </div>
                    <div>
                      <div className="lbl">Project Number</div>
                      <input type="text" placeholder="e.g. 001" value={projForm.num} style={{fontFamily:"var(--ff-m)"}}
                        onChange={e => setProjForm(f => ({...f, num:e.target.value}))} />
                    </div>
                  </div>
                  {/* Always available — admin-entered teams have no registration row
                      to carry the adviser/member names, so these must be editable here. */}
                  <div className="proj-form-grid" style={{marginTop:".5rem"}}>
                    <div>
                      <div className="lbl">Teacher / Adviser</div>
                      <input type="text" placeholder="Adviser name..." value={projForm.advisor_name}
                        onChange={e => setProjForm(f => ({...f, advisor_name:e.target.value}))} />
                    </div>
                    <div>
                      <div className="lbl">Room</div>
                      <input type="text" placeholder="e.g. T25" value={projForm.room}
                        onChange={e => setProjForm(f => ({...f, room:e.target.value}))} />
                    </div>
                  </div>
                  <div style={{marginTop:".5rem"}}>
                    <div className="lbl">Students</div>
                    {projForm.members.map((m, i) => (
                      <div key={i} className="member-row">
                        <input type="text" placeholder={`Student ${i + 1} name`} value={m.name}
                          onChange={e => setProjForm(f => ({...f, members: f.members.map((x, j) => j === i ? {...x, name:e.target.value} : x)}))} />
                        <input type="text" placeholder="Grade" value={m.grade} className="member-grade"
                          onChange={e => setProjForm(f => ({...f, members: f.members.map((x, j) => j === i ? {...x, grade:e.target.value} : x)}))} />
                        {projForm.members.length > 1 && (
                          <button type="button" className="proj-act-btn del" title="Remove student"
                            onClick={() => setProjForm(f => ({...f, members: f.members.filter((_, j) => j !== i)}))}>✕</button>
                        )}
                      </div>
                    ))}
                    {projForm.members.length < 6 && (
                      <button type="button" className="btn sec sm" style={{width:"auto",marginTop:".35rem"}}
                        onClick={() => setProjForm(f => ({...f, members: [...f.members, { name:"", grade:"" }]}))}>
                        + Add student
                      </button>
                    )}
                  </div>
                  <div style={{marginTop:".5rem"}}>
                    <div className="lbl">What they plan to investigate, test, design or build</div>
                    <textarea rows={2} value={projForm.description}
                      onChange={e => setProjForm(f => ({...f, description:e.target.value}))} />
                  </div>
                  <div style={{marginTop:".5rem"}}>
                    <div className="lbl">Why they chose this project</div>
                    <textarea rows={2} value={projForm.motivation}
                      onChange={e => setProjForm(f => ({...f, motivation:e.target.value}))} />
                  </div>
                  {projSaveErr && (
                    <div className="err" style={{marginTop:".6rem"}}>
                      ⚠ Not saved — {projSaveErr}
                    </div>
                  )}
                  <div style={{marginTop:".5rem",display:"flex",gap:".5rem"}}>
                    <button className="btn sm" style={{width:"auto"}}
                      disabled={!projForm.title.trim() || projSaving}
                      onClick={() => editingProject ? updateProject(editingProject) : addProject()}>
                      {projSaving ? "Saving…" : editingProject ? "Save Changes" : "Add Project"}
                    </button>
                    <button className="btn sec sm" style={{width:"auto"}}
                      onClick={() => { setShowAddProject(false); setEditingProject(null); setProjSaveErr(""); setProjForm(blankProjForm("", catNames()[0] || "")); }}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Project cards */}
              {projects.map(p => {
                const hits = Object.entries(scores).filter(([k]) => k.endsWith(`_${p.id}`));
                const avg  = projAvg(p.id);
                const assignedJudges = judges.filter(j => j.projects.includes(p.id));
                const regSub = regSubmissions.find(s => s.project_id === p.id);
                return (
                  <div className={`proj-mgmt-card ${p.locked?"is-locked":""}`} key={p.id}>
                    <div className="proj-mgmt-head">
                      <div style={{flex:1}}>
                        <div style={{display:"flex",alignItems:"center",gap:".5rem",marginBottom:".2rem",flexWrap:"wrap"}}>
                          <span style={{fontFamily:"var(--ff-m)",fontSize:".78rem",color:"var(--navy)"}}>{projectCode(p)} · {p.cat}</span>
                          {(() => { const d = departments.find(d => d.id === p.department_id); if (!d) return <span className="badge br" style={{fontSize:".68rem"}}>Unassigned</span>; const dc = d.name.toLowerCase().includes("elem") ? "bg" : d.name.toLowerCase().includes("middle") ? "ba" : d.name.toLowerCase().includes("high") ? "bb" : "bp"; return <span className={`badge ${dc}`} style={{fontSize:".68rem"}}>{d.name}</span>; })()}
                          {p.locked && <span className="proj-lock-badge">🔒 Locked</span>}
                          {noShowMarked(p.id) && (hits.length > 0
                            ? <span className="badge bb" style={{fontSize:".68rem"}} data-testid="noshow-badge-scored" title="Its scores count and it is ranked on them; the visits nobody made are skipped.">🚫 No-show — partly judged ({hits.length} score{hits.length !== 1 ? "s" : ""})</span>
                            : <span className="badge bb" style={{fontSize:".68rem"}} data-testid="noshow-badge">🚫 No-show</span>)}
                        </div>
                        <div style={{fontWeight:600,marginBottom:".2rem",lineHeight:1.3}}>{p.title}</div>
                        <div style={{fontSize:".76rem",color:"var(--dim)"}}>
                          Grade {p.grade} · {hits.length} review{hits.length!==1?"s":""}
                          {assignedJudges.length > 0 && ` · ${assignedJudges.length} judge${assignedJudges.length!==1?"s":""} assigned`}
                        </div>
                        {(() => {
                          // Prefer the values stored on the project itself (admin-entered);
                          // fall back to the registration submission for student-registered ones.
                          const adviser = p.advisor_name || regSub?.advisor_name || "";
                          const members = membersText(p.group_members?.length ? p.group_members : regSub?.group_members);
                          if (!adviser && !members && !p.room && !p.description) return null;
                          return (
                            <>
                              <div style={{fontSize:".74rem",color:"var(--dim)",marginTop:".3rem",display:"flex",flexWrap:"wrap",gap:".5rem 1rem"}}>
                                {adviser && <span><span style={{color:"var(--text)",fontWeight:500}}>Adviser:</span> {adviser}</span>}
                                {members && <span><span style={{color:"var(--text)",fontWeight:500}}>Members:</span> {members}</span>}
                                {p.room && <span><span style={{color:"var(--text)",fontWeight:500}}>Room:</span> {p.room}</span>}
                              </div>
                              {p.description && (
                                <div style={{fontSize:".74rem",color:"var(--dim)",marginTop:".25rem",fontStyle:"italic"}}>{p.description}</div>
                              )}
                            </>
                          );
                        })()}
                      </div>
                      <div style={{display:"flex",alignItems:"flex-start",gap:"1rem"}}>
                        <div className="proj-mgmt-actions">
                          <button className={`proj-act-btn ${p.locked?"unlock":"lock"}`}
                            onClick={() => toggleProjectLock(p.id)}
                            title={p.locked ? "Unlock project" : "Lock project"}>
                            {p.locked ? "🔓 Unlock" : "🔒 Lock"}
                          </button>
                          {/* Rule 87 — the team did not come. Allowed on a locked project: it changes
                              nobody's data, only who has to visit. */}
                          {noShowMarked(p.id)
                            ? <button className="proj-act-btn unlock" data-testid="noshow-undo"
                                disabled={!!noShowBusy || resultsFinalized}
                                onClick={() => setProjectNoShow(p.id, false)}
                                title="The team arrived — put the project back on the judges' lists">{noShowBusy === p.id ? "Saving…" : "↩ Undo no-show"}</button>
                            : <button className="proj-act-btn noshow" data-testid="noshow-mark"
                                disabled={!!noShowBusy || resultsFinalized}
                                onClick={() => setProjectNoShow(p.id, true)}
                                title={hits.length > 0
                                  ? "The team left — the scores already given stay and count; the visits not made yet are skipped"
                                  : "The team did not come — every judge skips it and it cannot place"}>{noShowBusy === p.id ? "Saving…" : "🚫 No-show"}</button>}
                          {!p.locked && (
                            <>
                              <button className="proj-act-btn edit"
                                onClick={() => {
                                  setEditingProject(p.id); setProjSaveErr("");
                                  const mem = normMembers(p.group_members?.length ? p.group_members : regSub?.group_members);
                                  setProjForm({
                                    title:p.title, cat:p.cat, grade:p.grade, num:p.num, department_id:p.department_id||"",
                                    advisor_name: p.advisor_name || regSub?.advisor_name || "",
                                    members: mem.length ? mem : [{ name:"", grade:"" }],
                                    room: p.room || "", description: p.description || "", motivation: p.motivation || "",
                                  });
                                  setShowAddProject(false);
                                }}
                                title="Edit project">
                                ✏️ Edit
                              </button>
                              <button className="proj-act-btn del"
                                onClick={() => { setDeleteProjectId(p.id); setShowDeleteConfirm(true); }}
                                title="Remove project">
                                🗑 Remove
                              </button>
                            </>
                          )}
                        </div>
                        <div style={{textAlign:"right",flexShrink:0}}>
                          <div style={{fontFamily:"var(--ff-d)",fontSize:"1.8rem",color:avg?"var(--navy)":"var(--dim)"}}>{avg??"—"}</div>
                          <div style={{fontSize:".7rem",color:"var(--dim)"}}>avg / {projectMax(p)}</div>
                        </div>
                      </div>
                    </div>
                    {hits.length > 0 && (
                      <div style={{marginTop:".75rem",borderTop:"1px solid var(--bd)",paddingTop:".75rem"}}>
                        {projRubric(p).map(r => {
                          const avgR = hits.reduce((s,[,sc]) => s+(sc.criteria?.[r.id]||0),0) / hits.length;
                          return (
                            <div key={r.id} style={{display:"flex",alignItems:"center",gap:".65rem",marginBottom:".35rem"}}>
                              <span style={{fontSize:".73rem",color:"var(--dim)",width:"125px",flexShrink:0}}>{r.label}</span>
                              <div className="pbar" style={{flex:1,height:"4px"}}>
                                <div className="pfill" style={{width:`${(avgR/r.max)*100}%`,height:"4px"}} />
                              </div>
                              <span style={{fontFamily:"var(--ff-m)",fontSize:".73rem",width:"38px",textAlign:"right"}}>{avgR.toFixed(1)}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
              {projects.length === 0 && (
                <div className="all-done">
                  <div style={{fontSize:"2rem",marginBottom:".4rem"}}>📋</div>
                  <div style={{fontWeight:600}}>No projects yet</div>
                  <div style={{fontSize:".82rem",color:"var(--dim)",marginTop:".25rem"}}>Click "Add Project" to get started.</div>
                </div>
              )}

              {/* Booth code cards — see printCodeCards(). Always printed from the live list. */}
              {(() => {
                const rows  = cardScope().map(p => ({ p, ...cardStatus(p) }));
                const stale = rows.filter(r => r.state === "changed");
                const fresh = rows.filter(r => r.state === "new");
                const gone  = removedCards();
                const printedAny = !!codeCardsPrinted.at;
                const n = cardWhich === "changed" ? stale.length + fresh.length : rows.length;
                return (
                  <div id="code-cards" data-testid="code-cards" style={{marginTop:"2rem",borderTop:"1px solid var(--bd)",paddingTop:"1.5rem"}}>
                    <div className="adm-h1" style={{marginBottom:".25rem"}}>🏷️ Booth code cards</div>
                    <div className="adm-sub" style={{marginBottom:"1rem"}}>
                      A ready-to-print card for every booth: the project code in large letters, the title, category and grade
                      (and the students and adviser, if ticked). Two cards per Letter page — cut along the dashed line.
                      Cards are always made from the project list as it is <strong>right now</strong>, and the app remembers what
                      you printed: if a project's code, title, category, grade, booth or students change afterwards, it is listed
                      here for a reprint.
                    </div>
                    <div style={{display:"flex",gap:".5rem",flexWrap:"wrap",alignItems:"center"}}>
                      <select className="setup-mode" aria-label="Which department" data-testid="cc-dept" style={{width:"auto"}}
                        value={cardDept} onChange={e => setCardDept(e.target.value)}>
                        <option value="all">All departments</option>
                        {departments.filter(d => d.id).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                        {projects.some(p => !p.department_id) && <option value="none">No department</option>}
                      </select>
                      <select className="setup-mode" aria-label="Which cards" data-testid="cc-which" style={{width:"auto"}}
                        value={cardWhich} onChange={e => setCardWhich(e.target.value)}>
                        <option value="all">Every card ({rows.length})</option>
                        <option value="changed">Only changed &amp; new ({stale.length + fresh.length})</option>
                      </select>
                      <label style={{display:"flex",gap:".35rem",alignItems:"center",fontSize:".85rem",cursor:"pointer"}}>
                        <input type="checkbox" data-testid="cc-names" checked={cardNames} onChange={e => setCardNames(e.target.checked)} />
                        Student &amp; adviser names
                      </label>
                      <button className="btn sm" style={{width:"auto"}} data-testid="cc-print" onClick={printCodeCards}
                        disabled={!n || !!cardPending}>
                        🖨 Print {n} card{n !== 1 ? "s" : ""}
                      </button>
                    </div>
                    {cardNames && <div style={{fontSize:".75rem",color:"var(--dim)",marginTop:".35rem"}}>
                      Cards with names are for the booths on the day — do not post them online.
                    </div>}

                    {cardPending && (
                      <div className="card" data-testid="cc-confirm" style={{marginTop:".75rem",borderColor:"var(--blue)",background:"var(--blue-l)"}}>
                        <div style={{fontWeight:700,color:"var(--navy)"}}>
                          Did the {cardPending.count} card{cardPending.count !== 1 ? "s" : ""} print?
                        </div>
                        <div style={{fontSize:".8rem",color:"var(--dim)",margin:".2rem 0 .6rem"}}>
                          Press Yes once they are out of the printer. The app then counts them as printed and tells you
                          if any of those projects change later. Not printed? Nothing is recorded.
                        </div>
                        <div style={{display:"flex",gap:".5rem",flexWrap:"wrap"}}>
                          <button className="btn sm" style={{width:"auto"}} data-testid="cc-yes" onClick={confirmCardsPrinted}>✓ Yes, they printed</button>
                          <button className="btn sec sm" style={{width:"auto"}} data-testid="cc-no" onClick={() => { setCardPending(null); setCardMsg(""); }}>Not printed</button>
                        </div>
                      </div>
                    )}
                    {cardMsg && <div className="err" data-testid="cc-msg" style={{marginTop:".6rem"}}>⚠ {cardMsg}</div>}

                    <div data-testid="cc-status" style={{marginTop:".75rem",fontSize:".85rem"}}>
                      {!printedAny
                        ? <span style={{color:"var(--dim)"}}>No cards printed yet.</span>
                        : <span style={{color:"var(--dim)"}}>Last printed {fmtFull(codeCardsPrinted.at)}.</span>}
                      {printedAny && !stale.length && !gone.length && !fresh.length && (
                        <span style={{color:"var(--green)",fontWeight:600}}> ✓ Every printed card in this list still matches its project.</span>
                      )}
                      {printedAny && fresh.length > 0 && (
                        <div style={{marginTop:".35rem"}} data-testid="cc-new">
                          🆕 {fresh.length} project{fresh.length !== 1 ? "s have" : " has"} no card yet: {fresh.map(r => projectCode(r.p)).join(", ")}
                        </div>
                      )}
                      {stale.length > 0 && (
                        <div className="card" data-testid="cc-stale" style={{marginTop:".5rem",borderColor:"var(--amber)",background:"var(--amber-l)"}}>
                          <div style={{fontWeight:700,color:"#92400e",marginBottom:".3rem"}}>
                            ⚠ {stale.length} printed card{stale.length !== 1 ? "s are" : " is"} out of date — reprint {stale.length !== 1 ? "them" : "it"} and throw the old one{stale.length !== 1 ? "s" : ""} away
                          </div>
                          {stale.map(r => (
                            <div key={r.p.id} style={{fontSize:".82rem"}}>
                              <span style={{fontFamily:"var(--ff-m)",fontWeight:700}}>{projectCode(r.p)}</span> — {r.reasons.join(" · ")}
                            </div>
                          ))}
                        </div>
                      )}
                      {gone.length > 0 && (
                        <div className="card" data-testid="cc-gone" style={{marginTop:".5rem",borderColor:"var(--red)",background:"var(--red-l)"}}>
                          <div style={{fontWeight:700,color:"var(--red)"}}>
                            🗑 {gone.length} printed card{gone.length !== 1 ? "s belong" : " belongs"} to a project that was removed — throw {gone.length !== 1 ? "them" : "it"} away:
                            <span style={{fontFamily:"var(--ff-m)"}}> {gone.map(g => g.code).join(", ")}</span>
                          </div>
                          <button className="btn sec sm" style={{width:"auto",marginTop:".4rem"}} onClick={dismissRemovedCards}>Done — thrown away</button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Export Project List */}
              <div style={{marginTop:"2rem",borderTop:"1px solid var(--bd)",paddingTop:"1.5rem"}}>
                <div className="adm-h1" style={{marginBottom:".25rem"}}>Back up &amp; restore projects</div>
                <div className="adm-sub" style={{marginBottom:"1rem"}}>
                  Printable PDF grouped by department, or a spreadsheet (CSV) with every detail — keep the CSV as your own backup.
                  <strong> ⬆ Import projects</strong> reads that same CSV back in: to restore projects, or to copy them into a new school.
                  Both files contain student names: share only with staff.
                </div>
                <div style={{display:"flex",gap:".5rem",flexWrap:"wrap"}}>
                  <button className="btn sm" style={{width:"auto"}} onClick={exportProjListPDF} disabled={projects.length === 0}>
                    🖨 Export Project List PDF
                  </button>
                  <button className="btn sec sm" style={{width:"auto"}} onClick={exportProjectsCSV} disabled={projects.length === 0}>
                    ⬇ Download Projects CSV
                  </button>
                  <label className={`btn sec sm ${importBusy ? "disabled" : ""}`} style={{width:"auto",cursor:"pointer"}}>
                    ⬆ Import projects (CSV)
                    <input type="file" accept=".csv,text/csv" style={{display:"none"}} disabled={importBusy}
                      onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; importFile(f); }} />
                  </label>
                </div>
                {importMsg && !importRows && <div className="err" style={{marginTop:".6rem"}}>⚠ {importMsg}</div>}

                {importRows && (() => {
                  const unknown  = importUnknownDepts();
                  const issues   = Object.fromEntries(importRows.map(r => [r.key, importIssues(r)]));
                  const ticked   = importRows.filter(r => r.include && r.status !== "saved" && !issues[r.key].block.length);
                  const saved    = importRows.filter(r => r.status === "saved").length;
                  const deptName = (r) => departments.find(d => d.id === importDeptId(r))?.name || "";
                  return (
                    <div className="card imp-panel">
                      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:".5rem",flexWrap:"wrap"}}>
                        <div>
                          <div style={{fontWeight:700,color:"var(--navy)"}}>Import from {importFileName}</div>
                          <div style={{fontSize:".8rem",color:"var(--dim)"}}>
                            {importRows.length} row{importRows.length!==1?"s":""} · {ticked.length} ticked{saved ? ` · ${saved} imported` : ""}.
                            Nothing is saved until you press Import. Duplicates start unticked.
                          </div>
                        </div>
                        <button className="btn sec sm" style={{width:"auto"}} disabled={importBusy} onClick={closeImport}>Close</button>
                      </div>

                      {unknown.length > 0 && (
                        <div className="imp-map">
                          <div className="lbl" style={{marginBottom:".35rem"}}>Departments in the file that this school does not have</div>
                          {unknown.map(([k, label]) => (
                            <div key={k} className="imp-map-row">
                              <span>“{label}” →</span>
                              <select value={importDeptMap[k] ?? ""} disabled={importBusy}
                                onChange={e => setImportDeptMap(m => ({ ...m, [k]: e.target.value }))}>
                                <option value="">Leave unassigned</option>
                                {[...departments].sort((a,b)=>a.ord-b.ord).filter(d => d.id).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                              </select>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="tbl-wrap" style={{marginTop:".75rem"}}>
                        <table className="imp-tbl">
                          <thead><tr>
                            <th>
                              <input type="checkbox" aria-label="Tick all" disabled={importBusy}
                                checked={importRows.every(r => r.status === "saved" || issues[r.key].block.length || r.include)}
                                onChange={e => setImportRows(prev => prev.map(r =>
                                  r.status === "saved" || issues[r.key].block.length ? r : { ...r, include: e.target.checked }))} />
                            </th>
                            <th>Row</th><th>#</th><th>Title</th><th>Department</th><th>Category</th><th>Students</th><th>Check</th>
                          </tr></thead>
                          <tbody>
                            {importRows.map(r => {
                              const is = issues[r.key];
                              return (
                                <tr key={r.key} className={r.status === "saved" ? "imp-saved" : r.status === "error" ? "imp-err" : ""}>
                                  <td>
                                    <input type="checkbox" aria-label={`Import row ${r.line}`}
                                      checked={r.include && !is.block.length && r.status !== "saved"}
                                      disabled={importBusy || r.status === "saved" || is.block.length > 0}
                                      onChange={e => patchImportRow(r.key, { include: e.target.checked })} />
                                  </td>
                                  <td style={{color:"var(--dim)",fontFamily:"var(--ff-m)",fontSize:".76rem"}}>{r.line}</td>
                                  <td style={{fontFamily:"var(--ff-m)"}}>{r.status === "saved" ? r.savedNum : (r.num || "—")}</td>
                                  <td style={{fontWeight:600,minWidth:"160px"}}>{r.title || <span style={{color:"var(--red)"}}>(no title)</span>}</td>
                                  <td>{deptName(r) || <span style={{color:"var(--amber)"}}>{r.dept ? `${r.dept} → unassigned` : "—"}</span>}</td>
                                  <td style={{fontSize:".8rem"}}>{r.cat || "—"}</td>
                                  <td style={{fontSize:".8rem",minWidth:"140px"}}>{membersText(r.members) || "—"}</td>
                                  <td style={{fontSize:".76rem",minWidth:"180px"}}>
                                    {r.status === "saved" ? <span className="badge bg">✓ Imported as #{r.savedNum}</span>
                                      : r.status === "saving" ? <span className="badge bb">Saving…</span>
                                      : <>
                                          {r.status === "error" && <div style={{color:"var(--red)"}}>✗ NOT saved: {r.error}</div>}
                                          {is.block.map(m => <div key={m} style={{color:"var(--red)"}}>✗ {m}</div>)}
                                          {is.warn.map(m => <div key={m} style={{color:"var(--amber)"}}>⚠ {m}</div>)}
                                          {is.info.map(m => <div key={m} style={{color:"var(--dim)"}}>ℹ {m}</div>)}
                                          {!is.block.length && !is.warn.length && !is.info.length && r.status !== "error" && <span style={{color:"var(--green)"}}>✓ Ready</span>}
                                        </>}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div style={{display:"flex",gap:".6rem",alignItems:"center",flexWrap:"wrap",marginTop:".85rem"}}>
                        <button className="btn sm" style={{width:"auto"}} disabled={importBusy || ticked.length === 0} onClick={runImport}>
                          {importBusy ? "Importing…" : `⬆ Import ${ticked.length} project${ticked.length!==1?"s":""}`}
                        </button>
                        {importMsg && <span style={{fontSize:".84rem",color: /NOT|Nothing/.test(importMsg) ? "var(--red)" : "var(--green)"}}>{importMsg}</span>}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </>}

            {/* ACTIVITY */}
            {adminTab==="activity" && <>
              <div className="adm-h1">Activity Log</div>
              <div className="adm-sub">Timestamped record of all actions</div>
              <div style={{marginBottom:".75rem"}}>
                <input type="text" placeholder="Filter by keyword…" value={activityFilter}
                  onChange={e => setActivityFilter(e.target.value)}
                  style={{width:"100%",padding:".6rem 1rem",border:"1.5px solid var(--bd)",borderRadius:"8px",fontFamily:"var(--ff-b)",fontSize:".9rem",outline:"none"}} />
              </div>
              <div className="card">
                {log
                  .filter(e => !activityFilter || e.msg.toLowerCase().includes(activityFilter.toLowerCase()))
                  .map((e,i) => (
                    <div className="log-row" key={i}>
                      <div className="log-t">{fmtFull(e.time)}</div>
                      <div>{e.msg}</div>
                    </div>
                  ))}
                {log.filter(e => !activityFilter || e.msg.toLowerCase().includes(activityFilter.toLowerCase())).length === 0 && (
                  <div style={{color:"var(--dim)",textAlign:"center",padding:"1rem",fontSize:".88rem"}}>No matching entries.</div>
                )}
              </div>
            </>}

            {/* ALERTS */}
            {adminTab==="alerts" && (() => {
              const h = eventHealth();
              const groups = getOutlierGroups();
              const ago = (mins) => mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`;
              const ok = (text) => <div className="hb-ok">✓ {text}</div>;
              return <>
              <div className="adm-h1">Alerts &amp; Event Health</div>
              <div className="adm-sub">What needs attention right now. Updates live; times refresh every 30 seconds.</div>

              <div className={`hb-summary ${h.problems ? "bad" : "good"}`} data-testid="hb-summary">
                {h.problems
                  ? <>⚠ {h.problems} thing{h.problems !== 1 ? "s" : ""} need{h.problems === 1 ? "s" : ""} attention below</>
                  : <>✅ No problems found</>}
              </div>

              <div className="hb-grid">
                <div className="card hb-card">
                  <div className="sec-title">Connection (this screen)</div>
                  <div className="sys-row"><span style={{color:"var(--dim)"}}>Internet</span>
                    <span className={`badge ${isOnline ? "bg" : "br"}`}>{isOnline ? "● Online" : "● Offline"}</span></div>
                  <div className="sys-row"><span style={{color:"var(--dim)"}}>Live updates</span>
                    <span className={`badge ${realtime.status === "live" ? "bg" : realtime.status === "down" ? "br" : "ba"}`} data-testid="hb-realtime">
                      {realtime.status === "live" ? "● Live" : realtime.status === "down" ? "● Disconnected" : "● Connecting…"}</span></div>
                  {realtime.status === "down" && <div className="hb-note">Scores from judges may not appear until it reconnects. Refresh this page if it stays disconnected.</div>}
                  <div className="sys-row"><span style={{color:"var(--dim)"}}>Judging</span><span className={`badge ${locked?"br":"bg"}`}>{locked?"🔒 Locked":"🔓 Open"}</span></div>
                  <div className="sys-row"><span style={{color:"var(--dim)"}}>Results Link</span><span className={`badge ${isLinkLive()?"bg":"ba"}`}>{isLinkLive()?"Live":"Not shared"}</span></div>
                </div>

                <div className="card hb-card">
                  <div className="sec-title">Errors in the last hour</div>
                  {h.recentErrors.length === 0
                    ? ok("None")
                    : <>
                        <div className="hb-bad" data-testid="hb-errors">{h.recentErrors.length} error{h.recentErrors.length !== 1 ? "s" : ""}</div>
                        <ul className="hb-list">
                          {[...new Set(h.recentErrors.map(e => e.event))].slice(0, 4).map(ev => <li key={ev}><code>{ev}</code> × {h.recentErrors.filter(e => e.event === ev).length}</li>)}
                        </ul>
                      </>}
                  <button className="btn sec sm" style={{width:"auto",marginTop:".6rem"}} onClick={() => setAdminTab("itlogs")}>Open IT Logs →</button>
                </div>
              </div>

              {h.safety.length > 0 && (
                <div className="card hb-card" style={{ borderColor:"var(--red)" }} data-testid="hb-safety">
                  <div className="sec-title" style={{ color:"var(--red)" }}>⚠ Safety / rule concerns — notify the Science Fair Committee</div>
                  <ul className="hb-list">
                    {h.safety.map(x => <li key={`${x.alias}_${x.p.id}`}>
                      <strong>{projectCode(x.p)}</strong> — {x.p.title} <span style={{ color:"var(--dim)" }}>· raised by {x.alias}{x.time ? ` at ${fmt(x.time)}` : ""}</span>
                      {(x.fb.strength || x.fb.next_step) &&
                        <div className="hb-note">{x.alias}'s comments: {[x.fb.strength, x.fb.next_step].filter(Boolean).join(" · ")}</div>}
                    </li>)}
                  </ul>
                  <div className="hb-note">It clears when that judge re-submits the project with "No".</div>
                </div>
              )}

              <div className="card hb-card">
                <div className="sec-title">Scores stuck on a device</div>
                {h.stuck.length === 0
                  ? ok("No device has reported scores waiting to sync. (A device that is offline cannot report — it shows here once it is back online but still cannot sync.)")
                  : <ul className="hb-list" data-testid="hb-stuck">
                      {h.stuck.map(x => <li key={x.alias}><strong>{x.alias}</strong> — {x.q} score{x.q !== 1 ? "s" : ""} waiting for {ago(x.mins)}
                        {x.rejected ? <span className="badge br" style={{marginLeft:".4rem"}}>server refusing</span> : null}
                        <div className="hb-note">{x.rejected ? "The server is rejecting them — open IT Logs (OFFLINE_SYNC_FAILED) and send the report to your technical contact. Tell the judge NOT to sign out or clear the browser." : "Ask the judge to connect to Wi-Fi and press Sync Now."}</div></li>)}
                    </ul>}
              </div>

              <div className="card hb-card">
                <div className="sec-title">Coverage</div>
                {h.noDept.length === 0 && h.deptsNoJudge.length === 0 && h.panelShort.length === 0 && h.notScheduled.length === 0 && ok("Every project has a department, every department has a judge, every panel is full.")}
                {h.notScheduled.length > 0 && <div className="hb-item" data-testid="hb-notscheduled">
                  <span className="badge br">{h.notScheduled.length}</span> project{h.notScheduled.length !== 1 ? "s are" : " is"} <strong>not in the judging schedule</strong> — nobody will visit {h.notScheduled.length !== 1 ? "them" : "it"}:
                  {" "}{h.notScheduled.slice(0, 6).map(p => projectCode(p)).join(", ")}{h.notScheduled.length > 6 ? "…" : ""}. Add {h.notScheduled.length !== 1 ? "them" : "it"} to the schedule file and import it again.
                  <button className="btn sec sm hb-act" onClick={() => setAdminTab("setup")}>Schedule →</button></div>}
                {h.noShowList.length > h.noShowScored.length && <div className="hb-item" data-testid="hb-noshow">
                  <span className="badge bb">{h.noShowList.length - h.noShowScored.length}</span> project{h.noShowList.length - h.noShowScored.length !== 1 ? "s are" : " is"} marked <strong>no-show</strong> — judges skip {h.noShowList.length - h.noShowScored.length !== 1 ? "them" : "it"} and {h.noShowList.length - h.noShowScored.length !== 1 ? "they" : "it"} cannot place:
                  {" "}{h.noShowList.filter(p => !h.noShowScored.includes(p)).slice(0, 8).map(p => projectCode(p) || `#${p.num}`).join(", ")}{h.noShowList.length - h.noShowScored.length > 8 ? "…" : ""}.
                  <button className="btn sec sm hb-act" onClick={() => setAdminTab("projects")}>Projects →</button></div>}
                {h.noShowScored.length > 0 && <div className="hb-item" data-testid="hb-noshow-scored">
                  <span className="badge bb">{h.noShowScored.length}</span> project{h.noShowScored.length !== 1 ? "s are" : " is"} marked no-show <strong>after some judges scored {h.noShowScored.length !== 1 ? "them" : "it"}</strong> — those scores count and the ranking uses them; the visits nobody made are skipped. If the team is back, press Undo in Projects:
                  {" "}{h.noShowScored.slice(0, 8).map(p => projectCode(p) || `#${p.num}`).join(", ")}{h.noShowScored.length > 8 ? "…" : ""}.
                  <button className="btn sec sm hb-act" onClick={() => setAdminTab("projects")}>Projects →</button></div>}
                {h.noDept.length > 0 && <div className="hb-item" data-testid="hb-nodept">
                  <span className="badge br">{h.noDept.length}</span> project{h.noDept.length !== 1 ? "s have" : " has"} <strong>no department</strong> — nobody will score {h.noDept.length !== 1 ? "them" : "it"}:
                  {" "}{h.noDept.slice(0, 6).map(p => projectCode(p) || `#${p.num}`).join(", ")}{h.noDept.length > 6 ? "…" : ""}.
                  <button className="btn sec sm hb-act" onClick={() => setAdminTab("projects")}>Projects →</button></div>}
                {h.deptsNoJudge.map(d => <div className="hb-item" key={d.id} data-testid="hb-nojudge">
                  <span className="badge ba">!</span> <strong>{d.name}</strong> has projects but no judge has signed in for it yet.</div>)}
                {h.panelShort.map(x => <div className="hb-item" key={x.d.id}>
                  <span className="badge ba">{x.short}</span> project{x.short !== 1 ? "s" : ""} in <strong>{x.d.name}</strong> {x.short !== 1 ? "have" : "has"} fewer than {x.n} judges assigned.
                  <button className="btn sec sm hb-act" onClick={() => setAdminTab("judges")}>Panels →</button></div>)}
              </div>

              <div className="card hb-card">
                <div className="sec-title">Scoring progress by department</div>
                {h.progress.length === 0 ? <div className="hb-note">No projects yet.</div> : h.progress.map(x => (
                  <div className="hb-prog" key={x.d.id} data-testid="hb-prog">
                    <div className="hb-prog-head"><strong>{x.d.name}</strong>
                      <span>{x.done}/{x.total} {isFeedbackDept(x.d.id) ? "reviews" : "scores"}{x.unreviewed ? ` · ${x.unreviewed} project${x.unreviewed !== 1 ? "s" : ""} not reviewed yet` : ""}</span></div>
                    <div className="pbar" style={{height:"8px"}}><div className="pfill" style={{width:`${x.pct}%`,height:"8px"}} /></div>
                  </div>))}
              </div>

              <div className="card hb-card">
                <div className="sec-title">Idle judges <span className="hb-dim">(signed in, work left, nothing scored for {IDLE_MIN}+ min)</span></div>
                {locked ? <div className="hb-note">Judging is locked.</div>
                  : h.idle.length === 0 ? ok("Nobody is idle.")
                  : <ul className="hb-list" data-testid="hb-idle">
                      {h.idle.map(x => <li key={x.j.id}><strong>{x.j.alias}</strong> — {x.done}/{x.total} done, {x.startedScoring ? "last score" : "signed in"} {ago(x.mins)} ago</li>)}
                    </ul>}
              </div>

              <div className="card hb-card">
                <div className="sec-title">Score outliers <span className="hb-dim">(a judge more than {Math.round(ANOMALY_PCT*100)}% of the project&apos;s total away from its average)</span></div>
                {groups.length === 0
                  ? ok("All scores are within the expected range.")
                  : groups.map(g => (
                    <div className="alert-box" key={g.p.id} data-testid="hb-outlier">
                      <div className="alert-ico">⚠️</div>
                      <div className="alert-msg">
                        <strong>{g.code ? `${g.code} · ` : ""}{g.p.title}</strong>
                        <span>{g.dept} · average <strong>{g.avg.toFixed(1)}</strong> / {g.max} · outlier = more than {Math.round(g.limit)} pts away</span>
                        <span className="hb-totals">{g.rows.map(r => <span key={r.judgeId} className={r.flagged ? "hb-flag" : ""}>{r.alias}: {r.total}</span>)}</span>
                        {g.onlyTwo && <span className="hb-note">Only two judges scored this project, so both are equally far from the average — the scores disagree; neither judge is necessarily wrong.</span>}
                      </div>
                    </div>))}
              </div>
              </>;
            })()}

            {/* DELIBERATION */}
            {adminTab==="deliberation" && (() => {
              const vp = valProgress();
              const tie = hasTie();
              const consensus = consensusReached();
              const finBlock = finalizeBlocker();
              const canFinalize = !finBlock;
              return <>
                <div className="adm-h1">Validation &amp; Deliberation</div>
                <div className="adm-sub">Review computed results, reach consensus, and finalize before sharing</div>

                {/* Finalized banner */}
                {resultsFinalized && (
                  <div className="val-finalized-banner">
                    <span style={{fontSize:"1.5rem"}}>✅</span>
                    <div>
                      <div style={{fontWeight:700,fontSize:".95rem"}}>Results are finalized</div>
                      <div style={{fontSize:".78rem",opacity:.8}}>Public sharing is now available from the Share tab.</div>
                    </div>
                    <button className="btn danger sm" style={{width:"auto",marginLeft:"auto"}} onClick={reopenResults}>Reopen</button>
                  </div>
                )}

                {delibErr && <div className="err" style={{marginBottom:"1rem"}}>⚠ {delibErr}</div>}

                {/* Tie alert */}
                {tie && !resultsFinalized && (
                  <div className="val-tie-alert">
                    <span style={{fontSize:"1.2rem"}}>⚠️</span>
                    <div style={{flex:1}}>
                      <div style={{fontWeight:600,fontSize:".88rem"}}>Tie detected in rankings</div>
                      <div style={{fontSize:".76rem",opacity:.85}}>Two or more projects share the same average score where it decides a place. Deliberation is recommended.</div>
                      {tieGroups().map(g => (
                        <div key={g.key} data-testid="tie-group" style={{fontSize:".76rem",marginTop:".25rem"}}>
                          <b>Tie for {PLACE_AWARDS[g.tie.place]}</b> in {g.label}: {g.tie.tied.map(p => `${projectCode(p)} (${p.avg})`).join(" · ")}
                        </div>
                      ))}
                    </div>
                    {!deliberationOpen && <button className="btn amber sm" style={{width:"auto"}} onClick={() => openDeliberation("tie")}>Open Deliberation</button>}
                  </div>
                )}

                {/* Consensus status */}
                {!resultsFinalized && (
                  <div className={`val-consensus-card ${consensus ? "reached" : ""}`}>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:".5rem"}}>
                      <div>
                        <div style={{fontWeight:600,fontSize:".92rem"}}>{consensus ? "✅ Consensus reached" : "⏳ Awaiting consensus"}</div>
                        <div style={{fontSize:".76rem",color:"var(--dim)",marginTop:".15rem"}}>
                          {consensus ? "All reviewers approved the computed results. You can finalize and share." : "Consensus means every judge who finished scoring, and you, approved. To finalize you must approve, deliberation must be closed, and no judge may have an open concern (a judge who has not validated yet does not block it)."}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Judge validation status */}
                <div className="card" style={{marginBottom:"1rem"}}>
                  <div className="sec-title">Judge Validations</div>
                  <div style={{display:"flex",gap:".75rem",marginBottom:"1rem",flexWrap:"wrap"}}>
                    <div className="val-stat-pill green">{vp.approved} Approved</div>
                    <div className="val-stat-pill red">{vp.flagged} Concerned</div>
                    <div className="val-stat-pill dim">{vp.pending} Pending</div>
                  </div>
                  {valListJudges().length === 0
                    ? <div style={{fontSize:".82rem",color:"var(--dim)"}}>No judges have completed scoring yet.</div>
                    : valListJudges().map(j => {
                        const v = judgeValidations[j.id];
                        return (
                          <div key={j.id} style={{display:"flex",alignItems:"center",gap:".75rem",padding:".5rem 0",borderBottom:"1px solid var(--bd)"}}>
                            <div style={{flex:1,fontSize:".88rem",fontWeight:500}}>{j.alias}</div>
                            {v
                              ? <>
                                  <span className={`val-status-pill ${v.approved ? "approved" : "concern"}`}>{v.approved ? "✓ Approved" : "⚠ Concern"}</span>
                                  {v.comment && <span style={{fontSize:".72rem",color:"var(--dim)",maxWidth:"160px",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>"{v.comment}"</span>}
                                  {!v.approved && !resultsFinalized && (
                                    <button className="btn sec sm" style={{width:"auto"}} onClick={() => clearJudgeConcern(j)}>Clear concern</button>
                                  )}
                                </>
                              : <span className="val-status-pill pending">Pending</span>
                            }
                          </div>
                        );
                      })
                  }
                </div>

                {/* Admin validation */}
                <div className="card" style={{marginBottom:"1rem"}}>
                  <div className="sec-title">Your Validation (Admin)</div>
                  {adminValidation ? (
                    <div>
                      <div className={`val-status-pill ${adminValidation.approved ? "approved" : "concern"}`} style={{marginBottom:".5rem"}}>
                        {adminValidation.approved ? "✓ You approved the computed results" : "⚠ You flagged a concern"}
                      </div>
                      {adminValidation.comment && <div style={{fontSize:".8rem",color:"var(--dim)",marginBottom:".75rem"}}>Note: "{adminValidation.comment}"</div>}
                      <button className="btn sec sm" style={{width:"auto"}} onClick={() => { setAdminValidation(null); setValComment(""); setShowValForm(false); }}>Revise</button>
                    </div>
                  ) : (
                    <div>
                      <p style={{fontSize:".83rem",color:"var(--dim)",marginBottom:".85rem",lineHeight:1.5}}>Review the auto-computed rankings and confirm they look correct before finalizing.</p>
                      {showValForm && (
                        <div style={{marginBottom:".75rem"}}>
                          <div className="lbl">Comment (optional)</div>
                          <textarea placeholder="Describe your concern..." value={valComment} onChange={e => setValComment(e.target.value)} rows={2} />
                        </div>
                      )}
                      {valErr && <div className="err" style={{marginBottom:".75rem"}}>⚠ {valErr}</div>}
                      <div style={{display:"flex",gap:".65rem",flexWrap:"wrap"}}>
                        <button className="btn sm" style={{width:"auto",background:"var(--green)"}} onClick={() => submitAdminValidation(true)}>✓ Approve Results</button>
                        {!showValForm
                          ? <button className="btn sec sm" style={{width:"auto"}} onClick={() => setShowValForm(true)}>⚠ Flag a Concern</button>
                          : <button className="btn danger sm" style={{width:"auto"}} onClick={() => submitAdminValidation(false)}>Submit Concern</button>
                        }
                      </div>
                    </div>
                  )}
                </div>

                {/* Deliberation section */}
                {!resultsFinalized && (
                  <div className="card" style={{marginBottom:"1rem"}}>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:".5rem",marginBottom:".75rem"}}>
                      <div>
                        <div className="sec-title" style={{marginBottom:".1rem"}}>Deliberation</div>
                        <div style={{fontSize:".76rem",color:"var(--dim)"}}>
                          {deliberationOpen
                            ? `Open · Reason: ${deliberationReason === "tie" ? "Tied scores" : "Admin initiated"}`
                            : "Not active · Open it from the tie alert above, or any time with Open Manually"}
                        </div>
                      </div>
                      {deliberationOpen
                        ? <button className="btn sec sm" style={{width:"auto"}} onClick={closeDeliberation}>Close Deliberation</button>
                        : <button className="btn sec sm" style={{width:"auto"}} onClick={() => openDeliberation("manual")}>Open Manually</button>
                      }
                    </div>
                    {/* Ranked inside each AWARD GROUP (Phase 3) — "Rank 4" across departments meant nothing. */}
                    {deliberationOpen && awardGroups().flatMap(g => g.projects.map((p, i) => ({ p, i, g }))).map(({ p, i, g }) => {
                      const notes = getDelibNotesForProject(p.id);
                      const flags = getFlagCount(p.id);
                      const decision = finalDecisions[p.id];
                      // F7b: what the dropdown shows (an unsaved draft, else the saved award) and
                      // whether it differs from what is saved.
                      const savedAward = decision?.award || "Pending";
                      const awardDraft = awardDrafts[p.id] ?? savedAward;
                      const awardDirty = awardDraft !== savedAward;
                      return (
                        <div key={p.id} data-testid="delib-proj" data-pid={p.id} style={{borderTop:"1px solid var(--bd)",paddingTop:".85rem",marginTop:".85rem"}}>
                          <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:"1rem",flexWrap:"wrap",marginBottom:".5rem"}}>
                            <div>
                              <div style={{fontFamily:"var(--ff-m)",fontSize:".73rem",color:"var(--navy)"}}>{projectCode(p)} · {g.label} · Rank {i+1}</div>
                              <div style={{fontWeight:600,fontSize:".92rem",lineHeight:1.3}}>{p.title}</div>
                            </div>
                            <div style={{textAlign:"right",flexShrink:0}}>
                              <div style={{fontFamily:"var(--ff-d)",fontSize:"1.5rem",color:"var(--navy)"}}>{p.avg ?? "—"}</div>
                              <div style={{fontSize:".65rem",color:"var(--dim)"}}>avg / {projectMax(p)}</div>
                            </div>
                          </div>
                          {/* Per-judge score breakdown */}
                          {(() => {
                            const judgeScores = judges
                              .map(j => ({ alias: j.alias, sc: scores[`${j.id}_${p.id}`] }))
                              .filter(x => x.sc);
                            if (!judgeScores.length) return null;
                            return (
                              <div style={{background:"var(--s1)",border:"1px solid var(--bd)",borderRadius:"8px",padding:".65rem .85rem",marginBottom:".6rem"}}>
                                <div style={{fontSize:".7rem",fontFamily:"var(--ff-m)",color:"var(--dim)",marginBottom:".45rem",textTransform:"uppercase",letterSpacing:".04em"}}>Judge Scores</div>
                                {judgeScores.map(({alias, sc}) => {
                                  const total = getTotal(sc, p);
                                  return (
                                    <div key={alias} style={{marginBottom:".5rem"}}>
                                      <div style={{display:"flex",alignItems:"center",gap:".6rem",marginBottom:".2rem"}}>
                                        <span style={{fontFamily:"var(--ff-m)",fontSize:".75rem",color:"var(--dim)",width:"60px",flexShrink:0}}>{alias}</span>
                                        <div className="pbar" style={{flex:1,height:"5px"}}>
                                          <div className="pfill" style={{width:`${(total/(projectMax(p)||1))*100}%`,height:"5px"}} />
                                        </div>
                                        <span style={{fontFamily:"var(--ff-m)",fontSize:".78rem",fontWeight:600,width:"52px",textAlign:"right",color:"var(--navy)"}}>{total}/{projectMax(p)}</span>
                                      </div>
                                      {[sc.safety ? "⚠ Safety / rule concern raised" : "",
                                        sc.feedback?.strength ? `Strength: ${sc.feedback.strength}` : "",
                                        sc.feedback?.next_step ? `Next step: ${sc.feedback.next_step}` : "",
                                        sc.notes?.trim() ? `"${sc.notes.trim()}"` : ""].filter(Boolean).map((line, li) => (
                                        <div key={li} style={{marginLeft:"68px",fontSize:".78rem",color: line.startsWith("⚠") ? "var(--red)" : "var(--dim)",fontStyle: line.startsWith("⚠") ? "normal" : "italic",lineHeight:1.5,borderLeft:"2px solid var(--bd)",paddingLeft:".5rem"}}>
                                          {line}
                                        </div>
                                      ))}
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          })()}
                          {flags > 0 && <div style={{display:"inline-flex",alignItems:"center",gap:".3rem",fontSize:".73rem",fontFamily:"var(--ff-m)",padding:".2rem .5rem",background:"var(--amber-l)",color:"var(--amber)",borderRadius:"6px",marginBottom:".5rem"}}>🚩 {flags} flag{flags!==1?"s":""} for discussion</div>}
                          {notes.length > 0 && notes.map((n, ni) => (
                            <div key={ni} className="delib-comment-card">
                              <div className="delib-comment-alias">👤 {n.judgeAlias}</div>
                              {n.comment && <div className="delib-comment-text">"{n.comment}"</div>}
                              <div className="delib-comment-meta">
                                <span className={`delib-rec-pill ${recPillClass(n.recommendation)}`}>{n.recommendation}</span>
                                {n.flagged && <span className="delib-flag-badge">🚩 Flagged</span>}
                              </div>
                            </div>
                          ))}
                          <div style={{marginTop:".5rem"}}>
                            <div style={{display:"flex",gap:".5rem",flexWrap:"wrap",marginBottom:".4rem"}}>
                              {/* F7b: the dropdown edits a DRAFT; nothing changes (screen, podium,
                                  preview) until Save succeeds — and "Pending" can be saved, which is
                                  how a saved award is taken back. */}
                              <select className="delib-rec-select" style={{flex:1,minWidth:"140px"}}
                                value={awardDraft}
                                onChange={e => { const v = e.target.value; setAwardDrafts(prev => ({ ...prev, [p.id]: v })); }}>
                                {awardOptionsFor(p, awardDraft).map(a => <option key={a} value={a}>{a}</option>)}
                              </select>
                              {/* A warning, never a block: the awards are the admin's call, and on
                                  event day a refusal with no override is worse than a clear note. */}
                              {minPlacePct > 0 && !placesEligible(p) && PLACE_AWARDS.includes(awardDraft) && (
                                <div className="err" style={{flexBasis:"100%",marginTop:".3rem"}}>
                                  ⚠ {p.avg} is below the {minPlacePct}% minimum to place ({+minPlacePts(p).toFixed(1)} of {projectMax(p)}).
                                  The public results will not give it a medal — save it only if you mean to award it anyway.
                                </div>
                              )}
                              <button className="btn sm" style={{width:"auto"}}
                                disabled={!awardDirty}
                                onClick={async () => {
                                  if (await saveFinalDecision(p.id, awardDraft, decision?.adminNotes || ""))
                                    setAwardDrafts(prev => { const n = { ...prev }; delete n[p.id]; return n; });
                                }}>
                                {awardDirty ? (awardDraft === "Pending" ? "Save (remove award)" : "Save Award") : decision?.finalized ? "✓ Saved" : "No award saved"}
                              </button>
                              {awardDirty && <div style={{flexBasis:"100%",fontSize:".72rem",color:"var(--amber)"}}>Not saved yet — press Save. Until then nothing changes.</div>}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Finalize button */}
                {!resultsFinalized && (
                  <div style={{background:"var(--s1)",border:"1px solid var(--bd)",borderRadius:"var(--r)",padding:"1.25rem",marginBottom:"1rem"}}>
                    <div style={{fontWeight:600,marginBottom:".3rem"}}>Finalize &amp; Enable Sharing</div>
                    <div style={{fontSize:".8rem",color:"var(--dim)",marginBottom:"1rem",lineHeight:1.5}}>
                      {finBlock || "Results are ready to finalize. Once finalized, the Share tab will be unlocked."}
                    </div>
                    <button className="btn" disabled={!canFinalize} onClick={finalizeResults}>
                      🏁 Finalize Results
                    </button>
                  </div>
                )}

                {/* Copy report */}
                <div>
                  <button className="btn sec sm" style={{width:"auto"}} onClick={() => { navigator.clipboard.writeText(buildDelibReport()).catch(()=>{}); setDelibReportCopied(true); setTimeout(()=>setDelibReportCopied(false),2500); }}>
                    {delibReportCopied ? "✓ Copied!" : "📋 Copy Summary Report"}
                  </button>
                </div>
              </>;
            })()}

            {/* AWARDS (Phase 3) — confirm the computed places group by group, print the list */}
            {adminTab==="awards" && (() => {
              const groups = awardGroups().map(g => ({ ...g, st: groupStatus(g), scoredN: g.projects.filter(p => p.avg !== null).length }));
              // Groups that need a decision float to the top; the rest keep department order.
              const shown = [...groups.filter(g => g.st.attention), ...groups.filter(g => !g.st.attention)];
              const clean = groups.filter(g => g.st.clean);
              const done = groups.filter(g => g.st.state === "confirmed" || g.st.state === "decided").length;
              const chip = (cls, text, tid) => <span className={`badge ${cls}`} data-testid={tid} style={{marginRight:".35rem"}}>{text}</span>;
              return <>
                <div className="adm-h1">Awards</div>
                <div className="adm-sub">1st, 2nd and 3rd come from the scores. Check each group, confirm it, then print the awards list.</div>
                {resultsFinalized && (
                  <div className="val-tie-alert" style={{marginBottom:"1rem"}}>
                    <span style={{fontSize:"1.2rem"}}>🔒</span>
                    <div style={{flex:1,fontSize:".85rem"}}>Results are finalized — the awards are read-only. Reopen them in the Validation tab to change anything.</div>
                  </div>
                )}
                {awardsMsg && (
                  <div className={awardsMsg.ok ? "brand-ok" : "err"} data-testid="awards-msg" style={{marginBottom:"1rem"}}>
                    {awardsMsg.ok ? "✓ " : "⚠ "}{awardsMsg.text}
                  </div>
                )}
                <div className="card" style={{marginBottom:"1rem"}}>
                  <div style={{display:"flex",flexWrap:"wrap",gap:".6rem",alignItems:"center",justifyContent:"space-between"}}>
                    <div style={{fontSize:".88rem"}} data-testid="awards-summary">
                      <b>{groups.length}</b> award group{groups.length !== 1 ? "s" : ""} · <b>{done}</b> confirmed
                      {groups.some(g => g.st.attention) && <> · <b style={{color:"var(--amber)"}}>{groups.filter(g => g.st.attention).length}</b> need attention</>}
                    </div>
                    <div style={{display:"flex",gap:".5rem",flexWrap:"wrap"}}>
                      <button className="btn sm" style={{width:"auto"}} data-testid="awards-confirm-all"
                        disabled={!clean.length || awardsBusy || resultsFinalized}
                        onClick={() => confirmAwardGroups(clean)}>
                        {awardsBusy ? "Saving…" : `✓ Confirm all ready groups (${clean.length})`}
                      </button>
                      <button className="btn sec sm" style={{width:"auto"}} onClick={printAwardsList}>🖨 Print awards list</button>
                      <button className="btn sec sm" style={{width:"auto"}} onClick={exportAwardsCSV}>⬇ Awards CSV</button>
                    </div>
                  </div>
                  <div style={{fontSize:".78rem",color:"var(--dim)",marginTop:".6rem",lineHeight:1.5}}>
                    A <b>ready</b> group is fully scored with no tie. The awards list and CSV include student and teacher names — keep them private.
                  </div>
                </div>
                {/* 2026-11-16: choose here (as well as in Setup) whether a department gives 1st–3rd once,
                    or once in every category. Same rules as Setup: refused while that department has
                    confirmed places or results are finalized. */}
                {(() => {
                  const scoredDepts = departments.filter(d => d.id && d.scoring_mode !== "feedback" && rankedProjectsIn(d.id).length);
                  if (!scoredDepts.length) return null;
                  const nCat = scoredDepts.filter(d => d.award_grouping === "category").length;
                  return (
                    <div className="card" data-testid="awards-grouping" style={{marginBottom:"1rem"}}>
                      <div className="sec-title" style={{marginBottom:".35rem"}}>How winners are chosen</div>
                      <div style={{fontSize:".8rem",color:"var(--dim)",lineHeight:1.5,marginBottom:".6rem"}}>
                        <b>Per department</b>: one 1st, 2nd and 3rd for the whole department.{" "}
                        <b>Per category</b>: a 1st, 2nd and 3rd in every category of that department.
                        You can change this until a department has confirmed places.
                      </div>
                      <div className="tbl-wrap">
                        <table>
                          <thead><tr><th>Department</th><th>Winners</th><th>Groups</th></tr></thead>
                          <tbody>
                            {scoredDepts.map(d => {
                              const gs = groups.filter(g => g.deptId === d.id);
                              const small = gs.filter(g => g.projects.length < 3).length;
                              return (
                                <tr key={d.id} data-testid="grouping-row" data-dept={d.name}>
                                  <td>{d.name}</td>
                                  <td>
                                    <select className="setup-mode" value={d.award_grouping || "department"}
                                      aria-label={`Winners for ${d.name}`} disabled={awardsBusy || resultsFinalized}
                                      onChange={e => setAwardGroupingFromAwards([d.id], e.target.value)}>
                                      <option value="department">Per department</option>
                                      <option value="category">Per category</option>
                                    </select>
                                  </td>
                                  <td style={{fontSize:".8rem"}}>
                                    {gs.length} group{gs.length !== 1 ? "s" : ""}
                                    {small > 0 && <span className="badge ba" data-testid="grouping-small" style={{marginLeft:".4rem",fontSize:".62rem"}}>
                                      {small} with fewer than 3 projects</span>}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <div style={{display:"flex",gap:".5rem",flexWrap:"wrap",marginTop:".6rem"}}>
                        <button className="btn sec sm" style={{width:"auto"}} data-testid="grouping-all-dept"
                          disabled={awardsBusy || resultsFinalized || nCat === 0}
                          onClick={() => setAwardGroupingFromAwards(scoredDepts.map(d => d.id), "department")}>All departments: per department</button>
                        <button className="btn sec sm" style={{width:"auto"}} data-testid="grouping-all-cat"
                          disabled={awardsBusy || resultsFinalized || nCat === scoredDepts.length}
                          onClick={() => setAwardGroupingFromAwards(scoredDepts.map(d => d.id), "category")}>All departments: per category</button>
                      </div>
                    </div>
                  );
                })()}
                {!groups.length && <div className="card" style={{color:"var(--dim)"}}>No scored departments yet.</div>}
                {shown.map(g => {
                  const { st } = g;
                  return (
                    <div className="card" key={g.key} data-testid="award-group" data-group={g.label} style={{marginBottom:".9rem"}}>
                      <div style={{display:"flex",justifyContent:"space-between",gap:".5rem",flexWrap:"wrap",alignItems:"center",marginBottom:".5rem"}}>
                        <div className="sec-title" style={{marginBottom:0}}>{g.label}</div>
                        <div>
                          {st.state === "open" && chip("bb", "Not confirmed", "st-open")}
                          {st.state === "confirmed" && chip("bg", "✓ Confirmed", "st-confirmed")}
                          {st.state === "decided" && chip("bg", "✓ Decided by hand", "st-decided")}
                          {st.state === "tie" && chip("ba", `Tie for ${PLACE_AWARDS[st.tie.place]}`, "st-tie")}
                          {st.state === "changed" && chip("br", "Scores changed since you confirmed", "st-changed")}
                          {st.state === "partial" && chip("ba", "Only some places confirmed", "st-partial")}
                          {st.unscored > 0 && chip("ba", `${st.unscored} not scored yet`, "st-unscored")}
                          {st.noShow > 0 && chip("bb", `🚫 ${st.noShow} no-show`, "st-noshow")}
                          {st.missing > 0 && chip("ba", `${st.missing} still waiting for reviews`, "st-missing")}
                          {g.projects[0] && tiesShare(g.projects[0]) && chip("bp", "Ties share the place", "st-share")}
                          {g.projects.length === 1 && chip("ba", "Only 1 project — 1st is uncontested", "st-single")}
                          {g.projects.length === 2 && chip("ba", "Only 2 projects — no 3rd place", "st-two")}
                        </div>
                      </div>
                      {st.state === "tie" && (
                        <div style={{fontSize:".8rem",color:"var(--amber)",marginBottom:".5rem",lineHeight:1.5}}>
                          {st.tie.tied.map(p => projectCode(p)).join(" and ")} are level on {st.tie.tied[0].avg} for {PLACE_AWARDS[st.tie.place]}.
                          Decide it in <b>Validation → Deliberation</b> (read the judges&apos; notes, give the awards there) — this group then shows as decided.
                        </div>
                      )}
                      <div className="tbl-wrap">
                        <table>
                          <thead><tr><th>Place</th><th>Project</th><th>Avg</th><th>Reviews</th><th>Confirmed award</th></tr></thead>
                          <tbody>
                            {g.projects.filter(p => p.avg !== null).map(p => {
                              const d = finalDecisions[p.id];
                              return (
                                <tr key={p.id} data-testid="award-row" data-code={projectCode(p)}>
                                  <td style={{whiteSpace:"nowrap"}}>{st.computed.has(p.id) ? `${MEDALS[st.computed.get(p.id)]} ${PLACE_AWARDS[st.computed.get(p.id)]}` : ""}</td>
                                  <td>
                                    <span style={{fontFamily:"var(--ff-m)",fontSize:".75rem",color:"var(--navy)",marginRight:".4rem"}}>{projectCode(p)}</span>
                                    {p.title}
                                    {ribbonOf(p) && <span className="badge ba" style={{marginLeft:".35rem",fontSize:".6rem"}}>🎀 {ribbonOf(p)}</span>}
                                    {minPlacePct > 0 && !placesEligible(p) && <span className="badge br" style={{marginLeft:".35rem",fontSize:".6rem"}}>below {minPlacePct}%</span>}
                                  </td>
                                  <td style={{fontFamily:"var(--ff-m)"}}>{p.avg} / {projectMax(p)}</td>
                                  <td>{p.revs}</td>
                                  <td data-testid="award-confirmed">{d?.finalized && d.award !== "Pending" ? d.award : <span style={{color:"var(--dim)"}}>—</span>}</td>
                                </tr>
                              );
                            })}
                            {!g.scoredN && <tr><td colSpan={5} style={{color:"var(--dim)",fontSize:".8rem"}}>Nothing scored yet.</td></tr>}
                          </tbody>
                        </table>
                      </div>
                      <div style={{display:"flex",gap:".5rem",flexWrap:"wrap",marginTop:".6rem"}}>
                        {(st.state === "open" || st.state === "changed" || st.state === "partial") && (
                          <button className="btn sm" style={{width:"auto"}} data-testid="award-confirm"
                            disabled={awardsBusy || resultsFinalized || !st.computed.size}
                            onClick={() => confirmAwardGroups([g])}>
                            {st.state === "changed" ? "↻ Re-confirm from the scores" : st.state === "partial" ? "✓ Confirm the remaining places" : "✓ Confirm these places"}
                          </button>
                        )}
                        {st.confirmed.size > 0 && (
                          <button className="btn sec sm" style={{width:"auto"}} data-testid="award-clear"
                            disabled={awardsBusy || resultsFinalized}
                            onClick={() => confirmAwardGroups([g], "clear")}>Clear confirmed places</button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </>;
            })()}

            {/* SHARE RESULTS */}
            {adminTab==="share" && <>
              <div className="adm-h1">Share Live Results</div>
              <div className="adm-sub">Generate a public link for parents, students, and attendees — no login required to view.</div>

              {/* Not-finalized gate */}
              {!resultsFinalized && (
                <div className="val-tie-alert" style={{marginBottom:"1.2rem"}}>
                  <span style={{fontSize:"1.2rem"}}>🔒</span>
                  <div style={{flex:1}}>
                    <div style={{fontWeight:600,fontSize:".88rem"}}>Results not yet finalized</div>
                    <div style={{fontSize:".76rem",opacity:.85}}>Complete validation and finalize results in the Validation tab before sharing.</div>
                  </div>
                  <button className="btn sm" style={{width:"auto"}} onClick={() => setAdminTab("deliberation")}>Go to Validation →</button>
                </div>
              )}

              {/* Status bar */}
              <div className={`share-status ${isLinkLive()?"on":"off"}`}>
                <span style={{fontSize:"1.2rem"}}>{isLinkLive()?"🟢":"⚫"}</span>
                <div>
                  <div style={{fontWeight:500,fontSize:".88rem"}}>{isLinkLive()?"Results link is LIVE":"Results link is disabled"}</div>
                  <div style={{fontSize:".78rem",opacity:.7}}>{isLinkLive()?"Anyone with the link can view the public results dashboard.":"Generate a link below to share results."}</div>
                </div>
              </div>

              {/* Active link panel */}
              {isLinkLive() && (
                <div className="card">
                  <div className="lbl" style={{marginBottom:".6rem"}}>Public Results URL</div>
                  <div className="link-box" style={{marginBottom:".75rem"}}>
                    <input type="text" readOnly value={shareUrl()} />
                    <button className={`copy-btn ${copied?"copied":""}`} onClick={handleCopy}>
                      {copied ? "✓ Copied!" : "📋 Copy"}
                    </button>
                  </div>
                  <div style={{display:"flex",alignItems:"center",gap:".75rem",flexWrap:"wrap",marginBottom:"1.1rem"}}>
                    <span className="token-pill">🔑 {shareToken}</span>
                    {shareExpiry==="never"
                      ? <span style={{fontSize:".75rem",color:"var(--green)"}}>✓ No expiry</span>
                      : <span style={{fontSize:".75rem",color:"var(--amber)"}}>⏱ Expires {EXPIRY_OPTS.find(e=>e.val===shareExpiry)?.label} from {fmtFull(shareCreated)}</span>
                    }
                  </div>
                  <div className="btn-row">
                    <button className="btn purple sm" onClick={() => setView("public-results")}>👁 Preview Page</button>
                    <button className="btn danger sm" onClick={revokeLink}>🚫 Revoke Link</button>
                  </div>
                </div>
              )}

              {/* Settings card */}
              <div className="card">
                <div className="sec-title">Link Settings</div>

                <div style={{marginBottom:"1.2rem"}}>
                  <div className="lbl">Page Title (shown to public)</div>
                  <input type="text" value={shareTitle} onChange={e => setShareTitle(e.target.value)} placeholder={defaultResultsTitle} />
                </div>

                <div style={{marginBottom:"1.2rem"}}>
                  <div className="lbl">Link Expiry</div>
                  <div className="expiry-row">
                    {EXPIRY_OPTS.map(o => (
                      <div key={o.val} className={`expiry-opt ${shareExpiry===o.val?"sel":""}`} onClick={() => setShareExpiry(o.val)}>
                        {o.label}
                      </div>
                    ))}
                  </div>
                  <div style={{fontSize:".73rem",color:"var(--dim)",marginTop:".5rem"}}>After expiry, viewers see an "expired" message. You can always regenerate.</div>
                </div>

                <div style={{background:"var(--s1)",border:"1px solid var(--bd)",borderRadius:"10px",padding:"1rem",marginBottom:"1.2rem"}}>
                  <div className="toggle-wrap">
                    <div>
                      <div style={{fontSize:".88rem",fontWeight:500}}>Show rubric breakdown</div>
                      <div style={{fontSize:".75rem",color:"var(--dim)",marginTop:".1rem"}}>Viewers see per-category scores, not just totals</div>
                    </div>
                    <label className="toggle">
                      <input type="checkbox" checked={shareShowRubric} onChange={e => setShareShowRubric(e.target.checked)} />
                      <span className="toggle-slider" />
                    </label>
                  </div>
                </div>

                <button className="btn" onClick={generateLink} disabled={!resultsFinalized}>
                  {isLinkLive() ? "🔄 Regenerate New Link" : "🔗 Generate Live Results Link"}
                </button>
                {shareErr && <div className="err" role="alert" data-testid="share-err" style={{marginTop:".6rem"}}>⚠ {shareErr}</div>}
                {!resultsFinalized && <p style={{fontSize:".72rem",color:"var(--dim)",marginTop:".5rem",textAlign:"center"}}>Finalize results first to enable sharing.</p>}
                {isLinkLive() && (
                  <p style={{fontSize:".72rem",color:"var(--amber)",marginTop:".5rem",textAlign:"center"}}>
                    ⚠ Regenerating invalidates the current link immediately.
                  </p>
                )}
              </div>

              {/* CSV Export */}
              {resultsFinalized && (
                <div className="card" style={{background:"var(--s1)"}}>
                  <div style={{fontFamily:"var(--ff-d)",fontSize:"1rem",marginBottom:".5rem"}}>📥 Export Results</div>
                  <p style={{fontSize:".85rem",color:"var(--dim)",marginBottom:".75rem"}}>Download a CSV of ranked projects with awards — for school records or regional fair submission.</p>
                  <button className="btn sec sm" style={{width:"auto"}} onClick={exportResultsCSV}>⬇ Download Results CSV</button>
                </div>
              )}

              {/* Security notes */}
              <div className="card sec-notes" style={{background:"var(--s1)"}}>
                <div style={{fontFamily:"var(--ff-d)",fontSize:"1rem",marginBottom:".75rem"}}>🔐 Security Notes</div>
                <div>• Secured by a <strong>unique random token</strong> — unguessable without the URL.</div>
                <div>• Shows <strong>project names and scores only</strong> — judge aliases are never exposed.</div>
                <div>• <strong>Revoke anytime</strong> — the link stops working instantly.</div>
                <div>• Use <strong>expiry</strong> to auto-disable the link after the event ends.</div>
              </div>
            </>}

            {/* SCORE EXPORT */}
            {adminTab==="export" && <>
              <div className="adm-h1">Score Export</div>
              <div className="adm-sub">Extract every judge's scores for every project — download as CSV or save a backup to the database.</div>

              {/* Live export */}
              <div className="card">
                <div className="sec-title">Live Export</div>
                <p style={{fontSize:".85rem",color:"var(--dim)",marginBottom:"1rem"}}>
                  Download every score as a spreadsheet (CSV) — one row per judge and project, with every item of each department's form, the total, the comments and any safety concern.
                </p>
                <div style={{display:"flex",gap:".75rem",flexWrap:"wrap",alignItems:"center"}}>
                  <button className="btn sec sm" style={{width:"auto"}} onClick={exportJudgeScoresCSV}
                    disabled={Object.keys(scores).length === 0}>
                    ⬇ Download Judge Scores CSV
                  </button>
                  {Object.keys(scores).length === 0 && (
                    <span style={{fontSize:".78rem",color:"var(--dim)"}}>No scores recorded yet.</span>
                  )}
                </div>
                <div style={{marginTop:".75rem",fontSize:".76rem",color:"var(--dim)"}}>
                  Columns: Judge · Department · Code · Project # · Title · Category · Grade · Rubric · one column per item of every form in use · Total · Out of · Ratings (K-5 form) · Notes · Strength · Next step · Safety concern · Submitted
                </div>
              </div>

              {/* Save backup to DB */}
              <div className="card">
                <div className="sec-title">Save Backup to Database</div>
                <p style={{fontSize:".85rem",color:"var(--dim)",marginBottom:"1rem"}}>
                  Saves a copy of the current scores (and the forms) inside the app's database. Saved backups are listed below — press ⬇ CSV on one to keep your own copy: only a downloaded file protects you if the database is ever unavailable.
                </p>
                <div style={{display:"flex",gap:".75rem",flexWrap:"wrap",alignItems:"center"}}>
                  <button className="btn sm" style={{width:"auto",background:backupSaved?"var(--green)":undefined}}
                    onClick={saveScoreBackup} disabled={savingBackup || Object.keys(scores).length === 0}>
                    {savingBackup ? "⏳ Saving…" : backupSaved ? "✓ Saved!" : "💾 Save Score Backup"}
                  </button>
                  {Object.keys(scores).length === 0 && (
                    <span style={{fontSize:".78rem",color:"var(--dim)"}}>No scores to back up yet.</span>
                  )}
                </div>
              </div>

              {/* Saved backups list */}
              <div className="card">
                <div className="sec-title">Saved Backups</div>
                {scoreBackups.length === 0 ? (
                  <div style={{fontSize:".85rem",color:"var(--dim)",padding:".5rem 0"}}>No backups saved yet.</div>
                ) : (
                  <div className="tbl-wrap">
                    <table style={{width:"100%",borderCollapse:"collapse",fontSize:".84rem"}}>
                      <thead>
                        <tr style={{borderBottom:"2px solid var(--bd)"}}>
                          <th style={{textAlign:"left",padding:".5rem .75rem",color:"var(--dim)",fontFamily:"var(--ff-m)",fontSize:".73rem",fontWeight:500}}>SAVED AT</th>
                          <th style={{textAlign:"left",padding:".5rem .75rem",color:"var(--dim)",fontFamily:"var(--ff-m)",fontSize:".73rem",fontWeight:500}}>LABEL</th>
                          <th style={{textAlign:"right",padding:".5rem .75rem",color:"var(--dim)",fontFamily:"var(--ff-m)",fontSize:".73rem",fontWeight:500}}>ACTION</th>
                        </tr>
                      </thead>
                      <tbody>
                        {scoreBackups.map((bk, i) => (
                          <tr key={bk.id} style={{borderBottom:"1px solid var(--bd)",background:i%2===0?"var(--s1)":"var(--bg)"}}>
                            <td style={{padding:".55rem .75rem",fontFamily:"var(--ff-m)",fontSize:".78rem",color:"var(--dim)",whiteSpace:"nowrap"}}>
                              {new Date(bk.created_at).toLocaleString()}
                            </td>
                            <td style={{padding:".55rem .75rem",fontSize:".84rem",color:"var(--text)"}}>{bk.label}</td>
                            <td style={{padding:".55rem .75rem",textAlign:"right"}}>
                              <button className="btn sec sm" style={{width:"auto",fontSize:".75rem"}}
                                onClick={() => {
                                  if (!bk.snapshot) {
                                    supabase.from("score_backups").select("snapshot").eq("id", bk.id).single()
                                      .then(({ data }) => data && downloadBackupCSV({ ...bk, snapshot: data.snapshot }));
                                  } else {
                                    downloadBackupCSV(bk);
                                  }
                                }}>
                                ⬇ CSV
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>}

            {/* REGISTRATION */}
            {adminTab==="registration" && (
              <div>
                <div className="adm-h1">📝 Registration</div>
                <div className="adm-sub">Manage student project registration links and view submitted entries.</div>

                {/* Link management card */}
                <div className="card" style={{ marginBottom:"1.25rem" }}>
                  <div className="sec-title">Registration Link</div>
                  {(() => {
                    const activeLink = regLinks.find(l => l.active);
                    if (activeLink) {
                      // School-scoped so the link resolves to this school, not the platform homepage.
                      const regUrl = `${window.location.origin}${currentSchool?.slug ? `/s/${currentSchool.slug}` : ""}?register=${activeLink.token}`;
                      return (
                        <>
                          <div className="share-status on" style={{ marginBottom:"1rem" }}>
                            <span style={{ fontSize:"1rem" }}>🟢</span>
                            <span style={{ fontWeight:600 }}>Registration is open</span>
                          </div>
                          <div className="lbl">Registration URL — share this with participants</div>
                          <div className="link-box" style={{ marginBottom:"1rem" }}>
                            <input type="text" readOnly value={regUrl} />
                            <button className={`copy-btn${regLinkCopied ? " copied" : ""}`} onClick={() => {
                              navigator.clipboard.writeText(regUrl).catch(()=>{});
                              setRegLinkCopied(true); setTimeout(() => setRegLinkCopied(false), 2000);
                            }}>
                              {regLinkCopied ? "Copied!" : "Copy"}
                            </button>
                          </div>
                          <button className="btn danger sm" style={{ width:"auto" }} onClick={() => deactivateRegLink(activeLink.id)}>
                            🔒 Deactivate Registration Link
                          </button>
                        </>
                      );
                    }
                    return (
                      <>
                        <div className="share-status off" style={{ marginBottom:"1rem" }}>
                          <span style={{ fontSize:"1rem" }}>⚫</span>
                          <span>Registration is closed — no active link</span>
                        </div>
                        <p style={{ fontSize:".85rem", color:"var(--dim)", marginBottom:"1rem" }}>
                          Generate a link and share it with participants. They will fill out a registration form and their project will be automatically added to the project list.
                        </p>
                        <button className="btn sm" style={{ width:"auto" }} onClick={generateRegLink}>
                          🔗 Generate Registration Link
                        </button>
                      </>
                    );
                  })()}
                </div>

                {/* Submissions table */}
                <div className="card">
                  <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"1rem" }}>
                    <div className="sec-title" style={{ marginBottom:0 }}>
                      Submitted Registrations
                      {regSubmissions.length > 0 && <span className="badge bb" style={{ marginLeft:".5rem" }}>{regSubmissions.length}</span>}
                    </div>
                    <div style={{ display:"flex", gap:".5rem" }}>
                      <button className="btn sec sm" style={{ width:"auto" }} onClick={exportRegCSV} disabled={regSubmissions.length === 0}>
                        ⬇ Export CSV
                      </button>
                      <button className="btn sec sm" style={{ width:"auto" }} onClick={() => { loadRegLinks(); loadRegSubmissions(); }}>
                        ↻ Refresh
                      </button>
                    </div>
                  </div>
                  {regSubmissions.length === 0 ? (
                    <div style={{ textAlign:"center", padding:"2rem 1rem", color:"var(--dim)", fontSize:".9rem" }}>
                      No registrations submitted yet.
                    </div>
                  ) : (
                    <div className="tbl-wrap">
                      <table style={{ width:"100%", borderCollapse:"collapse", fontSize:".88rem" }}>
                        <thead>
                          <tr>
                            <th style={{ fontFamily:"var(--ff-m)", fontSize:".72rem", color:"var(--dim)", textTransform:"uppercase", letterSpacing:".08em", padding:".5rem .75rem", borderBottom:"2px solid var(--bd)", textAlign:"left", whiteSpace:"nowrap" }}>Reg #</th>
                            <th style={{ fontFamily:"var(--ff-m)", fontSize:".72rem", color:"var(--dim)", textTransform:"uppercase", letterSpacing:".08em", padding:".5rem .75rem", borderBottom:"2px solid var(--bd)", textAlign:"left" }}>Student Name</th>
                            <th style={{ fontFamily:"var(--ff-m)", fontSize:".72rem", color:"var(--dim)", textTransform:"uppercase", letterSpacing:".08em", padding:".5rem .75rem", borderBottom:"2px solid var(--bd)", textAlign:"left" }}>Project Title</th>
                            <th style={{ fontFamily:"var(--ff-m)", fontSize:".72rem", color:"var(--dim)", textTransform:"uppercase", letterSpacing:".08em", padding:".5rem .75rem", borderBottom:"2px solid var(--bd)", textAlign:"left" }}>Category</th>
                            <th style={{ fontFamily:"var(--ff-m)", fontSize:".72rem", color:"var(--dim)", textTransform:"uppercase", letterSpacing:".08em", padding:".5rem .75rem", borderBottom:"2px solid var(--bd)", textAlign:"left", whiteSpace:"nowrap" }}>Division</th>
                            <th style={{ fontFamily:"var(--ff-m)", fontSize:".72rem", color:"var(--dim)", textTransform:"uppercase", letterSpacing:".08em", padding:".5rem .75rem", borderBottom:"2px solid var(--bd)", textAlign:"left", whiteSpace:"nowrap" }}>Submitted</th>
                            <th style={{ borderBottom:"2px solid var(--bd)", padding:".5rem .75rem" }}></th>
                          </tr>
                        </thead>
                        <tbody>
                          {regSubmissions.map(s => (
                            <tr key={s.id}>
                              <td style={{ padding:".6rem .75rem", borderBottom:"1px solid var(--bd)" }}>
                                <span className="reg-num-pill">{s.reg_number}</span>
                              </td>
                              <td style={{ padding:".6rem .75rem", borderBottom:"1px solid var(--bd)", fontWeight:600 }}>{s.student_name}</td>
                              <td style={{ padding:".6rem .75rem", borderBottom:"1px solid var(--bd)", maxWidth:200 }}>{s.project_title}</td>
                              <td style={{ padding:".6rem .75rem", borderBottom:"1px solid var(--bd)" }}>
                                <span className="badge bb" style={{ fontSize:".7rem" }}>{s.category}</span>
                              </td>
                              <td style={{ padding:".6rem .75rem", borderBottom:"1px solid var(--bd)", fontSize:".82rem", color:"var(--dim)" }}>{s.division}</td>
                              <td style={{ padding:".6rem .75rem", borderBottom:"1px solid var(--bd)", fontFamily:"var(--ff-m)", fontSize:".74rem", color:"var(--dim)", whiteSpace:"nowrap" }}>
                                {fmtFull(s.submitted_at)}
                              </td>
                              <td style={{ padding:".6rem .75rem", borderBottom:"1px solid var(--bd)", whiteSpace:"nowrap" }}>
                                <button className="proj-act-btn" style={{ color:"var(--red)" }}
                                  onClick={() => setDeleteRegSub(s)}>
                                  🗑
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* RUBRIC */}
            {/* HELP & FAQ — content lives in ADMIN_HELP (top of file). Keep it current. */}
            {adminTab==="help" && (() => {
              // Search: every typed word must START a word in the answer, its question or its
              // section title ("tie" finds ties / tied, not "properties").
              const words = helpQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
              const res = words.map(w => new RegExp("(^|[^\\p{L}\\p{N}])" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu"));
              const hit = (...t) => { const x = t.join(" "); return res.every(r => r.test(x)); };
              const secs = ADMIN_HELP.map(sec => ({ ...sec,
                items: sec.items ? sec.items.filter(t => hit(t, sec.title)) : null,
                faq: sec.faq ? sec.faq.filter(([q, a]) => hit(q, a, sec.title)) : null,
              })).filter(sec => (sec.items?.length || 0) + (sec.faq?.length || 0) > 0);
              const found = secs.reduce((n, sec) => n + (sec.items?.length || 0) + (sec.faq?.length || 0), 0);
              return <>
              <div className="adm-h1">Help &amp; FAQ</div>
              <div className="adm-sub">Step-by-step pictures for you and your judges, and answers to common questions. Last updated {ADMIN_HELP_UPDATED}.</div>
              <div className="help-tabs" role="tablist" aria-label="Help">
                {[["guide", "📘 Admin step-by-step"], ["judges", "🧑‍⚖️ Judge guide"], ["faq", "❓ Questions & answers"]].map(([id, label]) => (
                  <button key={id} type="button" role="tab" aria-selected={helpView === id} className={helpView === id ? "on" : ""}
                    onClick={() => setHelpView(id)}>{label}</button>
                ))}
              </div>
              {helpView === "guide" && <>
                <div className="help-tools">
                  <span className="help-count" style={{ flex:1 }}>The event in order — before, on and after judging day. Each red number in a picture matches the same number below it.</span>
                  <button type="button" className="btn sec sm" style={{ width:"auto" }} onClick={() => printGuide("admin")}>🖨 Print this guide</button>
                </div>
                <GuideSteps steps={ADMIN_GUIDE} idPrefix="admin-step" />
              </>}
              {helpView === "judges" && <>
                <div className="help-tools">
                  <span className="help-count" style={{ flex:1 }}>Exactly what judges see when they tap ❓ How to judge on the sign-in screen or their project list. Print it for the judges' briefing.</span>
                  <button type="button" className="btn sm" style={{ width:"auto" }} onClick={() => printGuide("judge")}>🖨 Print the judge guide</button>
                </div>
                <GuideSteps steps={JUDGE_GUIDE} idPrefix="judge-step" />
                <div className="card guide-faq">
                  <h3>If something goes wrong (what judges read)</h3>
                  {JUDGE_FAQ.map(([q, a]) => <details key={q} className="help-faq"><summary>{q}</summary><div>{a}</div></details>)}
                </div>
              </>}
              {helpView === "faq" && <>
                <div className="help-tools">
                  <input type="text" className="help-search" aria-label="Search the help" value={helpQuery}
                    placeholder="Search — e.g. invite code, tie, offline, backup" onChange={e => setHelpQuery(e.target.value)} />
                  {words.length > 0 && <span className="help-count" data-testid="help-count">{found} answer{found !== 1 ? "s" : ""}</span>}
                  {words.length > 0 && <button type="button" className="btn sec sm" style={{ width:"auto" }} onClick={() => setHelpQuery("")}>Clear</button>}
                </div>
                {words.length > 0 && found === 0 && (
                  <div className="scan-msg warn" data-testid="help-none">No answer matches “{helpQuery.trim()}”. Try one shorter word (e.g. “code” instead of “invite code problem”), or look in the step-by-step guides.</div>
                )}
                {secs.map(sec => (
                  <div key={sec.title} className="card help-card">
                    <div className="help-title">{sec.icon} {sec.title}</div>
                    {sec.items?.length > 0 && <ul className="help-list">{sec.items.map((t, i) => <li key={i}>{t}</li>)}</ul>}
                    {sec.faq?.map(([q, a]) => (
                      <details key={q} className="help-faq" open={words.length > 0}>
                        <summary>{q}</summary>
                        <div>{a}</div>
                      </details>
                    ))}
                  </div>
                ))}
              </>}
              </>;
            })()}

            {adminTab==="rubric" && (() => {
              // Everything below acts on the rubric chosen in the library bar (2026-10j).
              const viewRow    = viewRubricRow();
              const rubric     = viewRow?.criteria || DEFAULT_RUBRIC;
              const usedBy     = viewRow ? deptsUsingRubric(viewRow.id) : [];
              const draftTotal = rubricDraft.reduce((s,c) => s + (Number(c.max)||0), 0);
              const scoreCount = viewRow ? scoresUnderRubric(viewRow.id) : Object.keys(scores).length;
              const hasScores  = scoreCount > 0;
              // Shown in both edit and view mode (Reset to Default uses it too).
              const confirmPanel = rubricConfirm && (
                <div className="scan-msg warn" style={{ padding:"1rem", marginBottom:"1rem", fontSize:".86rem" }}>
                  <div style={{ fontWeight:700, marginBottom:".4rem" }}>⚠️ {rubricConfirm.impact.scoreCount} score{rubricConfirm.impact.scoreCount!==1?"s":""} already exist. This change will change project totals and rankings:</div>
                  <ul style={{ margin:"0 0 .6rem 1.1rem" }}>
                    {rubricConfirm.impact.removed.length > 0 && <li><b>Removed:</b> {rubricConfirm.impact.removed.join(", ")} — those points disappear from every total (the raw scores are kept and come back if you restore the criterion).</li>}
                    {rubricConfirm.impact.added.length > 0 && <li><b>Added:</b> {rubricConfirm.impact.added.join(", ")} — projects already scored get 0 for it until judges re-score them.</li>}
                    {rubricConfirm.impact.changed.length > 0 && <li><b>Points/steps changed:</b> {rubricConfirm.impact.changed.join(", ")} — existing scores keep their old values.</li>}
                  </ul>
                  <div style={{ marginBottom:".6rem" }}>Recommended: save a score backup first (it stores the current rubric too).</div>
                  <div style={{ display:"flex", gap:".5rem", flexWrap:"wrap" }}>
                    <button className="btn sec sm" style={{ width:"auto" }} disabled={savingBackup} onClick={saveScoreBackup}>
                      {savingBackup ? "⏳ Saving backup…" : backupSaved ? "✓ Backup saved" : "💾 Save score backup first"}
                    </button>
                    <button className="btn danger sm" style={{ width:"auto" }} disabled={rubricSaving} onClick={() => saveRubric(rubricConfirm.criteria)}>
                      {rubricSaving ? "Saving…" : "Yes, change the rubric"}
                    </button>
                    <button className="btn sec sm" style={{ width:"auto" }} onClick={() => setRubricConfirm(null)}>Cancel</button>
                  </div>
                </div>
              );
              const errBanner = rubricErr && <div className="err" style={{ marginBottom:"1rem" }}>⚠ {rubricErr}</div>;

              if (editingRubric) return (
                <div>
                  <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:"1.25rem", flexWrap:"wrap", gap:".75rem" }}>
                    <h2 style={{ fontFamily:"var(--ff-d)", fontSize:"1.2rem", color:"var(--navy)" }}>Edit Rubric — {viewRow?.name || "Default"}</h2>
                    <div style={{ display:"flex", gap:".5rem" }}>
                      <button className="btn sec sm" style={{ width:"auto" }} onClick={() => { setEditingRubric(false); setRubricDraft([]); setRubricConfirm(null); setRubricErr(""); }}>Cancel</button>
                      <button className="btn sm" style={{ width:"auto" }} disabled={rubricSaving || rubricDraft.length === 0 || !!rubricConfirm}
                        onClick={() => requestSaveRubric(rubricDraft)}>
                        {rubricSaving ? "Saving…" : "Save Rubric"}
                      </button>
                    </div>
                  </div>

                  {errBanner}
                  {confirmPanel}
                  {hasScores && !rubricConfirm && (
                    <div style={{ background:"var(--amber-l)", border:"1px solid #d9770630", borderRadius:"var(--r)", padding:".85rem 1rem", marginBottom:"1rem", fontSize:".88rem", color:"var(--amber)" }}>
                      ⚠️ {scoreCount} score{scoreCount!==1?"s":""} already exist under this rubric ({usedBy.map(d => d.name).join(", ")}). Totals are always calculated with the <b>current</b> rubric —
                      removing a criterion, adding one, or changing its points will change every project&apos;s total and ranking.
                      Renaming a criterion or editing its description is safe. You will be asked to confirm before saving.
                    </div>
                  )}

                  {rubricDraft.map((c, idx) => (
                    <div className="rub-editor-card" key={c.id}>
                      <div className="rub-editor-head">
                        <span className="rub-editor-num">#{idx + 1}</span>
                        <span style={{ color:"var(--dim)", fontFamily:"var(--ff-m)", fontSize:".72rem" }}>{c.id}</span>
                        <div className="rub-editor-actions">
                          <button className="rub-move-btn" disabled={idx === 0} onClick={() => rubricDraftMove(idx, -1)}>↑</button>
                          <button className="rub-move-btn" disabled={idx === rubricDraft.length - 1} onClick={() => rubricDraftMove(idx, 1)}>↓</button>
                          <button className="rub-del-btn" onClick={() => rubricDraftDelete(idx)}>✕</button>
                        </div>
                      </div>
                      <div className="rub-editor-row">
                        <div>
                          <div className="lbl" style={{ marginBottom:".35rem" }}>Label</div>
                          <input value={c.label} placeholder="e.g. Presentation"
                            onChange={e => rubricDraftUpdate(idx, "label", e.target.value)} />
                        </div>
                        <div>
                          <div className="lbl" style={{ marginBottom:".35rem" }}>Max Points</div>
                          {/* Cap is 100, not 20: a weighted section can legitimately be worth
                              25 (Cibecue "Scientific Inquiry"). The old cap silently blocked it. */}
                          <input type="number" min="0.5" max="100" step="0.5" value={c.max}
                            onChange={e => {
                              // Halves allowed (12.5 on the elementary × 2.5 form); parseInt cut them.
                              const max = Math.round((parseFloat(e.target.value) || 1) * 100) / 100;
                              // Keep the steps that still fit and make sure the new max is one of
                              // them. Do NOT force a 0 — a no-zero rubric (ratings 1–5) is valid,
                              // and injecting 0 would let judges score below the intended floor.
                              const kept = c.steps.filter(s => s <= max);
                              const steps = [...new Set([...kept, max])].sort((a,b)=>a-b);
                              rubricDraftUpdate(idx, "max", max);
                              rubricDraftUpdate(idx, "steps", steps);
                              // Labels are positional; once the step count changes they no longer
                              // line up, so drop them rather than mislabel a button.
                              if (Array.isArray(c.stepLabels) && c.stepLabels.length !== steps.length) {
                                rubricDraftUpdate(idx, "stepLabels", undefined);
                              }
                            }} />
                        </div>
                      </div>
                      <div style={{ marginBottom:".65rem" }}>
                        <div className="lbl" style={{ marginBottom:".35rem" }}>Description</div>
                        <input value={c.desc} placeholder="What are judges evaluating?"
                          onChange={e => rubricDraftUpdate(idx, "desc", e.target.value)} />
                      </div>
                      <div>
                        <div className="lbl" style={{ marginBottom:".35rem" }}>Allowed Step Values <span style={{ color:"var(--dim)", fontWeight:400 }}>(comma-separated, at least 2, between 0 and {c.max})</span></div>
                        <input
                          defaultValue={c.steps.join(", ")}
                          placeholder={`e.g. 0, 1, 2, ${c.max}`}
                          onBlur={e => {
                            const parsed = parseSteps(e.target.value, c.max);
                            if (parsed) {
                              rubricDraftUpdate(idx, "steps", parsed);
                              if (Array.isArray(c.stepLabels) && c.stepLabels.length !== parsed.length) {
                                rubricDraftUpdate(idx, "stepLabels", undefined);
                              }
                            } else e.target.value = c.steps.join(", ");
                          }} />
                        {Array.isArray(c.stepLabels) && c.stepLabels.length === c.steps.length && (
                          <div style={{ fontSize:".76rem", color:"var(--dim)", marginTop:".3rem" }}>
                            Judges see: {c.stepLabels.map((l, i) => `${l} (${c.steps[i]})`).join(" · ")}
                          </div>
                        )}
                        <div style={{ fontSize:".78rem", color:"var(--dim)", marginTop:".3rem" }}>
                          Current: {c.steps.map(s => <span key={s} className="rub-steps-pill" style={{ marginRight:".25rem" }}>{s}</span>)}
                        </div>
                      </div>
                    </div>
                  ))}

                  <button className="btn sec" style={{ marginTop:".5rem" }} onClick={rubricDraftAdd}>
                    + Add Criterion
                  </button>

                  <div className="rub-total-row" style={{ marginTop:"1rem" }}>
                    <span style={{ color:"var(--dim)", fontSize:".9rem" }}>Total max points</span>
                    <span className="rub-total-pts">{draftTotal} pts</span>
                  </div>
                </div>
              );

              // ── VIEW MODE ─────────────────────────────────────────
              return (
                <div>
                  <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:".9rem", flexWrap:"wrap", gap:".75rem" }}>
                    <h2 style={{ fontFamily:"var(--ff-d)", fontSize:"1.2rem", color:"var(--navy)" }}>Scoring Rubrics</h2>
                  </div>

                  {/* ── Library: which rubric is shown / edited below ── */}
                  <div className="card" style={{ marginBottom:"1rem" }}>
                    <div className="rub-lib">
                      <select aria-label="Rubric to view" value={viewRow?.id || ""}
                        onChange={e => { setRubricId(e.target.value); setRubricRename(null); setRubricDelAsk(false); setRubricErr(""); setRubricConfirm(null); }}>
                        {rubrics.length === 0 && <option value="">Built-in default — not saved yet</option>}
                        {rubrics.map(r => <option key={r.id} value={r.id}>{r.name}{r.is_active ? " (default)" : ""}</option>)}
                      </select>
                      <button className="btn sec sm" style={{ width:"auto" }} onClick={() => { setRubricErr(""); setRubricNew({ name: "", from: "blank" }); }}>＋ New rubric</button>
                      {viewRow && rubricRename === null && <button className="btn sec sm" style={{ width:"auto" }} onClick={() => setRubricRename(viewRow.name)}>✏️ Rename</button>}
                      {viewRow && !viewRow.is_active && <button className="btn sec sm" style={{ width:"auto" }} onClick={makeDefaultRubric}>★ Make default</button>}
                      {viewRow && !viewRow.is_active && usedBy.length === 0 && !rubricDelAsk &&
                        <button className="btn sec sm" style={{ width:"auto" }} onClick={() => setRubricDelAsk(true)}>🗑 Delete</button>}
                    </div>
                    {rubricRename !== null && (
                      <div className="rub-lib">
                        <input type="text" value={rubricRename} aria-label="Rubric name" onChange={e => setRubricRename(e.target.value)} style={{ maxWidth:"320px" }} />
                        <button className="btn sm" style={{ width:"auto" }} onClick={renameRubric}>Save name</button>
                        <button className="btn sec sm" style={{ width:"auto" }} onClick={() => setRubricRename(null)}>Cancel</button>
                      </div>
                    )}
                    {rubricDelAsk && (
                      <div className="scan-msg warn" style={{ padding:".7rem .9rem", marginBottom:".6rem" }}>
                        Delete the rubric <b>{viewRow?.name}</b>? No department uses it. This cannot be undone.{" "}
                        <button className="btn danger sm" style={{ width:"auto", marginLeft:".4rem" }} onClick={deleteRubric}>Delete rubric</button>{" "}
                        <button className="btn sec sm" style={{ width:"auto" }} onClick={() => setRubricDelAsk(false)}>Cancel</button>
                      </div>
                    )}
                    {rubricNew && (
                      <div className="scan-msg" style={{ padding:".8rem .9rem", marginBottom:".6rem", background:"var(--s1)", border:"1px solid var(--bd)" }}>
                        <div className="lbl" style={{ marginBottom:".35rem" }}>New rubric</div>
                        <div className="rub-lib">
                          <input type="text" placeholder="Name, e.g. Upper grades 100-point" value={rubricNew.name} aria-label="New rubric name"
                            onChange={e => setRubricNew(n => ({ ...n, name: e.target.value }))} style={{ maxWidth:"320px" }} />
                          <select aria-label="Start from" value={rubricNew.from} onChange={e => setRubricNew(n => ({ ...n, from: e.target.value }))}>
                            <option value="blank">Start blank (write my own)</option>
                            {RUBRIC_PRESETS.map(pr => <option key={pr.id} value={pr.id}>Start from: {pr.label}</option>)}
                            {viewRow && <option value="copy">Copy of “{viewRow.name}”</option>}
                          </select>
                          <button className="btn sm" style={{ width:"auto" }} onClick={createRubric}>Create</button>
                          <button className="btn sec sm" style={{ width:"auto" }} onClick={() => setRubricNew(null)}>Cancel</button>
                        </div>
                      </div>
                    )}
                    <div className="rub-lib-meta">
                      {viewRow?.is_active && <><b>Default rubric</b> — used by every scored department that has not picked another one. </>}
                      {usedBy.length ? <>Used by: <b>{usedBy.map(d => d.name).join(", ")}</b>. </> : <>Not used by any department yet. </>}
                      Choose which rubric each department uses in <a href="#" onClick={e => { e.preventDefault(); setAdminTab("setup"); }}>Setup → Departments</a>.
                    </div>
                  </div>

                  <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:"1rem", flexWrap:"wrap", gap:".75rem" }}>
                    <div style={{ fontWeight:700, color:"var(--navy)" }}>{viewRow?.name || "Default rubric"}</div>
                    <div style={{ display:"flex", gap:".5rem" }}>
                      <button className="btn sec sm" style={{ width:"auto" }} onClick={() => {
                        setRubricDraft(rubric.map(c => ({ ...c })));
                        setEditingRubric(true);
                      }}>
                        Edit Rubric
                      </button>
                    </div>
                  </div>
                  {errBanner}
                  {confirmPanel}

                  {/* Presets — same idea as the department presets: a starting point,
                      fully editable afterwards. Routed through requestSaveRubric() so an
                      existing set of scores still triggers the impact warning + backup offer. */}
                  <div className="card" style={{ marginBottom:"1rem" }}>
                    <div className="lbl" style={{ marginBottom:".35rem" }}>Replace “{viewRow?.name || "this rubric"}” with a preset</div>
                    <p style={{ fontSize:".8rem", color:"var(--dim)", marginBottom:".6rem" }}>
                      Replaces this rubric's criteria. To keep this one and ALSO have a preset, use ＋ New rubric instead.
                      If scores already exist under it you will be shown what changes and offered a backup first.
                    </p>
                    <div className="setup-preset-grid">
                      {RUBRIC_PRESETS.map(p => {
                        const crit = p.criteria();
                        const total = crit.reduce((s, c) => s + (Number(c.max) || 0), 0);
                        const active = crit.length === rubric.length
                          && crit.every((c, i) => rubric[i]?.id === c.id && Number(rubric[i]?.max) === Number(c.max));
                        return (
                          <button key={p.id} className="setup-preset" disabled={rubricSaving || !!rubricConfirm}
                            onClick={() => requestSaveRubric(crit)}>
                            <strong>{p.label}{active ? " ✓" : ""}</strong>
                            <span>{p.desc}</span>
                            <em>{crit.length} criteria · {total} pts</em>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="card" style={{ padding:0, overflow:"hidden", marginBottom:"1rem" }}>
                    <table className="rub-view-table">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Criterion</th>
                          <th>Max</th>
                          <th>Steps</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rubric.map((r, i) => (
                          <tr key={r.id}>
                            <td style={{ color:"var(--dim)", fontFamily:"var(--ff-m)", fontSize:".78rem" }}>{i + 1}</td>
                            <td>
                              <div style={{ fontWeight:600, marginBottom:".2rem" }}>{r.label}</div>
                              <div style={{ fontSize:".8rem", color:"var(--dim)", lineHeight:1.5 }}>{r.desc}</div>
                            </td>
                            <td style={{ fontFamily:"var(--ff-m)", fontWeight:700, color:"var(--navy)" }}>{r.max}</td>
                            <td>{r.steps.map((s, i) => {
                              const lab = stepLabel(r, s, i);
                              return <span key={s} className="rub-steps-pill" style={{ marginRight:".25rem" }}>
                                {lab ? `${lab} (${s})` : s}
                              </span>;
                            })}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="rub-total-row">
                    <span style={{ color:"var(--dim)", fontSize:".9rem" }}>Total max points</span>
                    <span className="rub-total-pts">{rubric.reduce((s,r) => s + r.max, 0)} pts</span>
                  </div>

                  {viewRow && (
                    <div style={{ marginTop:".75rem", fontSize:".78rem", color:"var(--dim)", fontFamily:"var(--ff-m)" }}>
                      Rubric ID: {viewRow.id}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* IT LOGS */}
            {adminTab==="itlogs" && (()=>{
              // ── PIN GATE ──
              if (!itUnlocked) return (
                <div className="pin-gate">
                  <div className="ico">🔐</div>
                  <h2>IT Access Required</h2>
                  <p>This section contains sensitive diagnostic data. Enter the Admin PIN to continue.</p>
                  <div className="pin-dots">
                    {Array.from({ length: Math.max(4, itPin.length) }, (_, i) => i).map(i => (
                      <div key={i} className={`pin-dot ${itPin.length > i ? "filled" : ""}`} />
                    ))}
                  </div>
                  <div className="pin-input-wrap">
                    <input
                      type="password"
                      maxLength={8} inputMode="numeric"
                      placeholder="••••"
                      value={itPin}
                      className={itPinErr ? "pin-shake" : ""}
                      autoFocus
                      onChange={e => { setItPin(e.target.value.replace(/\D/g,"").slice(0,8)); setItPinErr(""); }}
                      onKeyDown={e => { if (e.key === "Enter") submitItPin(); }}
                    />
                    <div className="pin-err">{itPinErr}</div>
                    <button className="btn sm" style={{ width:"auto", marginTop:".75rem" }} disabled={itPin.length < 4} onClick={submitItPin}>
                      Unlock
                    </button>
                  </div>
                </div>
              );

              // ── UNLOCKED VIEW ──
              const filtered = itLogsInView();
              const errCount  = itLogs.filter(e=>e.level==="ERROR").length;
              const warnCount = itLogs.filter(e=>e.level==="WARN").length;
              return <div className="it-dark-wrap">
                <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",flexWrap:"wrap",gap:".75rem",marginBottom:".25rem"}}>
                  <div>
                    <div className="adm-h1" style={{color:"#e2e8f5"}}>IT Diagnostic Logs</div>
                    <div className="adm-sub" style={{marginBottom:0,color:"#6b7fa3"}}>Structured event log for debugging — copy & paste directly into AI for analysis.</div>
                  </div>
                  <div className="it-lock-badge" onClick={() => { setItUnlocked(false); setItPin(""); setItPinErr(""); addItLog("INFO","AUTH","IT_ACCESS_LOCKED","IT diagnostic logs manually locked",{ timestamp:fmtISO(Date.now()) }); }}>
                    🔒 Lock IT Logs
                  </div>
                </div>
                <div style={{marginBottom:"1.5rem"}} />
                {/* Quick stats */}
                <div className="stat-grid" style={{marginBottom:"1rem"}}>
                  <div className="stat-card" style={{background:"#0d1b30",border:"1px solid #1c2e4a"}}><div className="stat-v" style={{color:"#e2e8f5",fontSize:"1.5rem"}}>{itLogs.length}</div><div className="stat-l" style={{color:"#6b7fa3"}}>Total Events</div></div>
                  <div className="stat-card" style={{background:"#0d1b30",border:"1px solid #1c2e4a"}}><div className="stat-v" style={{color:"#ef4444",fontSize:"1.5rem"}}>{errCount}</div><div className="stat-l" style={{color:"#6b7fa3"}}>Errors</div></div>
                  <div className="stat-card" style={{background:"#0d1b30",border:"1px solid #1c2e4a"}}><div className="stat-v" style={{color:"#f59e0b",fontSize:"1.5rem"}}>{warnCount}</div><div className="stat-l" style={{color:"#6b7fa3"}}>Warnings</div></div>
                  <div className="stat-card" style={{background:"#0d1b30",border:"1px solid #1c2e4a"}}><div className="stat-v" style={{color:"#22c55e",fontSize:"1.5rem"}}>{itLogs.filter(e=>e.level==="INFO").length}</div><div className="stat-l" style={{color:"#6b7fa3"}}>Info</div></div>
                </div>

                {/* Toolbar */}
                <div className="it-toolbar">
                  {["ALL",...IT_LEVELS].map(lv => (
                    <button key={lv} className={`lvl-btn ${itFilter===lv?`f-${lv}`:""}`} onClick={()=>setItFilter(lv)}>
                      {lv==="ALL"?"ALL LEVELS":lv}
                      {lv!=="ALL" && <span style={{marginLeft:".35rem",opacity:.6}}>({itLogs.filter(e=>e.level===lv).length})</span>}
                    </button>
                  ))}
                  <select className="it-range" aria-label="Time window" value={itRange} onChange={e => setItRange(e.target.value)}>
                    {IT_RANGES.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
                  </select>
                  <div style={{flex:1}} />
                  <span className="it-count">{filtered.length} entries</span>
                  <button className={`copy-report-btn ${reportCopied?"done":""}`} onClick={handleCopyReport}>
                    {reportCopied ? "✓ Copied!" : "📋 Copy Full Report"}
                  </button>
                </div>

                {/* Terminal */}
                <div className="it-term">
                  <div className="it-term-head">
                    <div className="it-term-dots">
                      <span style={{background:"#ff5f57"}} />
                      <span style={{background:"#ffbd2e"}} />
                      <span style={{background:"#28c840"}} />
                    </div>
                    <span style={{fontFamily:"var(--ff-m)",fontSize:".72rem",color:"#3a6080"}}>
                      qritiko / system.log — {filtered.length} events · build {APP_BUILD}
                    </span>
                    <span style={{fontFamily:"var(--ff-m)",fontSize:".68rem",color:"#3a6080"}}>click row to expand payload</span>
                  </div>
                  <div className="it-body">
                    {filtered.length === 0 && (
                      <div className="it-empty">No {itFilter} events recorded.</div>
                    )}
                    {filtered.map(e => (
                      <div key={e.id}>
                        <div className={`it-row ${itExpanded[e.id]?"expanded":""}`} onClick={()=>toggleItRow(e.id)}>
                          <span className="it-ts">{fmtISO(e.ts)}</span>
                          <span className={`it-lvl ${e.level}`}>{e.level}</span>
                          <span className="it-mod">[{e.module}]</span>
                          <span className="it-msg"><strong>{e.event}</strong> — {e.detail}</span>
                        </div>
                        {itExpanded[e.id] && (
                          <div style={{padding:"0 1rem .5rem",background:"#0a1a2a"}}>
                            <div style={{fontFamily:"var(--ff-m)",fontSize:".68rem",color:"#3a6080",marginBottom:".25rem"}}>
                              EVENT ID: {e.id}
                            </div>
                            <div className="it-payload">{JSON.stringify(e.payload, null, 2)}</div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* System snapshot */}
                <div style={{marginTop:"1.25rem",background:"#0d1b30",border:"1px solid #1c2e4a",borderRadius:"var(--r)",padding:"1.5rem"}}>
                  <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:".75rem",flexWrap:"wrap",gap:".5rem"}}>
                    <div>
                      <div style={{fontFamily:"var(--ff-d)",fontSize:"1rem",marginBottom:".15rem",color:"#e2e8f5"}}>📸 System Snapshot</div>
                      <div style={{fontSize:".82rem",color:"#6b7fa3"}}>Current live state — paste into AI to diagnose issues</div>
                    </div>
                    <button className={`copy-report-btn ${snapCopied?"done":""}`} onClick={handleCopySnapshot}>
                      {snapCopied ? "✓ Copied!" : "📋 Copy Snapshot"}
                    </button>
                  </div>
                  <div className="snap-box">{buildSnapshot()}</div>
                </div>

                {/* How to use */}
                <div style={{marginTop:"1rem",background:"#0d1b30",border:"1px solid #1c2e4a",borderRadius:"var(--r)",padding:"1.5rem"}}>
                  <div style={{fontFamily:"var(--ff-d)",fontSize:"1rem",marginBottom:".75rem",color:"#e2e8f5"}}>💡 How to use with AI</div>
                  <div style={{fontSize:".88rem",color:"#6b7fa3",lineHeight:"1.8"}}>
                    <div>1. Filter by <strong style={{color:"#e2e8f5"}}>ERROR</strong> or <strong style={{color:"#e2e8f5"}}>WARN</strong> to isolate the issue.</div>
                    <div>2. Click <strong style={{color:"#e2e8f5"}}>Copy Full Report</strong> — it includes the system state + all log entries.</div>
                    <div>3. Paste into Claude or any AI with: <em style={{color:"#60a5fa"}}>"Here is my science fair app diagnostic report. What is causing the issue and how do I fix it?"</em></div>
                    <div>4. For live state issues, use <strong style={{color:"#e2e8f5"}}>Copy Snapshot</strong> to share the current data state.</div>
                  </div>
                </div>

                {/* The IT log is permanent. A "Clear All IT Logs" button used to empty only this screen —
                    a refresh brought everything back — while logging LOGS_CLEARED as if it had. */}
                <div style={{fontSize:".78rem",color:"#6b7fa3",marginTop:"1rem"}}>
                  The IT log is permanent and cannot be cleared. This screen loads the newest {IT_LOG_LOAD_MAX.toLocaleString()} entries
                  {itLogs.length >= IT_LOG_LOAD_MAX ? " — the limit is reached, so older entries are not shown here." : "."}
                  {" "}Each entry's payload ends with <code>ctx</code>: build, session, role (admin / judge / visitor), judge, online, installed app.
                </div>
              </div>;
            })()}

          </div>
        </div>
      </div>
    );
  }

  /* PUBLIC PROJECT LIST */
  if (view === "public-projects") {
    if (!projListChecked) return (
      <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center"}}>
        <div style={{textAlign:"center",color:"var(--dim)"}}>
          <div style={{fontSize:"2rem",marginBottom:".75rem"}}>📋</div>
          <div style={{fontFamily:"var(--ff-b)"}}>Loading project list…</div>
        </div>
      </div>
    );

    if (!projListValid) return (
      <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",padding:"1rem"}}>
        <div className="card" style={{maxWidth:"400px",width:"100%",textAlign:"center",padding:"2rem"}}>
          <div style={{fontSize:"2.5rem",marginBottom:".75rem"}}>🔗</div>
          <div style={{fontWeight:700,fontSize:"1.1rem",marginBottom:".5rem"}}>Link Unavailable</div>
          <div style={{color:"var(--dim)",fontSize:".88rem"}}>This project list link is invalid or has been revoked by the administrator.</div>
        </div>
      </div>
    );

    const deptBadgeClass = (name) => {
      const n = (name||"").toLowerCase();
      return n.includes("elem") ? "bg" : n.includes("middle") ? "ba" : n.includes("high") ? "bb" : "bp";
    };

    return (
      <div className="pub-wrap">
        <div className="pub-inner">
          <div className="pub-hero">
            <SchoolLogo src={logoUrl} name={currentSchool?.name} size={64} pending={brandPending} className="pub-logo" />
            {currentSchool?.name && <div className="school-name" style={{marginBottom:".35rem"}}>{currentSchool.name}</div>}
            <div style={{fontFamily:"var(--ff-d)",fontSize:"1.6rem",fontWeight:900,color:"var(--navy)",marginBottom:".35rem"}}>
              Science Fair — Project List
            </div>
            <div style={{color:"var(--dim)",fontSize:".88rem"}}>{projects.length} project{projects.length!==1?"s":""} registered</div>
          </div>

          {departments.filter(d => d.id).map(dept => {
            const deptProjects = projects.filter(p => p.department_id === dept.id).sort((a,b) => a.num.localeCompare(b.num));
            if (deptProjects.length === 0) return null;
            return (
              <div key={dept.id} style={{marginBottom:"1.75rem"}}>
                <div style={{display:"flex",alignItems:"center",gap:".6rem",marginBottom:".75rem"}}>
                  <span className={`badge ${deptBadgeClass(dept.name)}`} style={{fontSize:".78rem",padding:".25rem .75rem"}}>{dept.name}</span>
                  <span style={{fontSize:".78rem",color:"var(--dim)"}}>{deptProjects.length} project{deptProjects.length!==1?"s":""}</span>
                </div>
                <div className="card" style={{padding:0,overflow:"hidden"}}>
                  {deptProjects.map((p, i) => (
                    <div key={p.id} style={{padding:".85rem 1.1rem",borderBottom: i < deptProjects.length-1 ? "1px solid var(--bd)" : "none"}}>
                      <div style={{display:"flex",alignItems:"flex-start",gap:".75rem"}}>
                        <span style={{fontFamily:"var(--ff-m)",fontSize:".78rem",color:"var(--navy)",flexShrink:0,paddingTop:".15rem"}}>{projectCode(p)}</span>
                        <div style={{flex:1}}>
                          <div style={{fontWeight:600,fontSize:".95rem",lineHeight:1.3,marginBottom:".2rem"}}>{p.title}</div>
                          <div style={{fontSize:".75rem",color:"var(--dim)"}}>
                            {p.cat}{p.grade ? ` · Grade ${p.grade}` : ""}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}

          {/* Unassigned projects */}
          {(() => {
            const unassigned = projects.filter(p => !p.department_id).sort((a,b) => a.num.localeCompare(b.num));
            if (unassigned.length === 0) return null;
            return (
              <div style={{marginBottom:"1.75rem"}}>
                <div style={{display:"flex",alignItems:"center",gap:".6rem",marginBottom:".75rem"}}>
                  <span className="badge br" style={{fontSize:".78rem",padding:".25rem .75rem"}}>Unassigned</span>
                  <span style={{fontSize:".78rem",color:"var(--dim)"}}>{unassigned.length} project{unassigned.length!==1?"s":""}</span>
                </div>
                <div className="card" style={{padding:0,overflow:"hidden"}}>
                  {unassigned.map((p, i) => (
                    <div key={p.id} style={{padding:".85rem 1.1rem",borderBottom: i < unassigned.length-1 ? "1px solid var(--bd)" : "none"}}>
                      <div style={{display:"flex",alignItems:"flex-start",gap:".75rem"}}>
                        <span style={{fontFamily:"var(--ff-m)",fontSize:".78rem",color:"var(--navy)",flexShrink:0,paddingTop:".15rem"}}>{projectCode(p)}</span>
                        <div style={{flex:1}}>
                          <div style={{fontWeight:600,fontSize:".95rem",lineHeight:1.3,marginBottom:".2rem"}}>{p.title}</div>
                          <div style={{fontSize:".75rem",color:"var(--dim)"}}>
                            {p.cat}{p.grade ? ` · Grade ${p.grade}` : ""}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          <div style={{textAlign:"center",marginTop:"2rem",fontSize:".75rem",color:"var(--dim)"}}>
            Powered by Qritiko · Science Fair Judging
          </div>
        </div>
      </div>
    );
  }

  /* PUBLIC RESULTS */
  if (view === "public-results") {
    // A ?token= link must resolve to a live, unrevoked share_links row. Visitors who
    // arrived from the school landing card (isLinkLive) or an authenticated admin
    // previewing the page are allowed through without a token.
    if (urlShareToken && !shareTokenChecked) return (
      <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center"}}>
        <div style={{textAlign:"center",color:"var(--dim)"}}>
          <div style={{fontSize:"2rem",marginBottom:".75rem"}}>🏆</div>
          <div style={{fontFamily:"var(--ff-b)"}}>Loading results…</div>
        </div>
      </div>
    );
    // F10 (N4): results REOPENED for revision — the link stays, but the half-edited awards are
    // not shown until they are finalized again.
    if (urlShareToken && shareTokenValid && !resultsFinalized) return (
      <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",padding:"1rem"}}>
        <div className="card" data-testid="results-updating" style={{maxWidth:"400px",width:"100%",textAlign:"center",padding:"2rem"}}>
          <div style={{fontSize:"2.5rem",marginBottom:".75rem"}}>🏆</div>
          <div style={{fontWeight:700,fontSize:"1.1rem",marginBottom:".5rem"}}>Results are being updated</div>
          <div style={{color:"var(--dim)",fontSize:".88rem"}}>The organisers are making a correction. Please check back in a few minutes.</div>
        </div>
      </div>
    );
    if (urlShareToken && !shareTokenValid) return (
      <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",padding:"1rem"}}>
        <div className="card" style={{maxWidth:"400px",width:"100%",textAlign:"center",padding:"2rem"}}>
          <div style={{fontSize:"2.5rem",marginBottom:".75rem"}}>🔗</div>
          <div style={{fontWeight:700,fontSize:"1.1rem",marginBottom:".5rem"}}>Link Unavailable</div>
          <div style={{color:"var(--dim)",fontSize:".88rem"}}>
            This results link is invalid, has expired, or was revoked by the administrator.
          </div>
        </div>
      </div>
    );

    const podCols = ["var(--amber)","#64748b","#b45309"];

    // Helper: render podium + ranked table for a given set of projects
    function DeptResults({ deptProjects, deptName }) {
      const scored   = deptProjects.filter(p => p.avg);
      const unscored = deptProjects.filter(p => !p.avg);
      // The medals go to the top three that CLEAR the minimum (rule 72). Everything else
      // keeps its position in the list with its real score — it competed, it just did not place.
      // On the PreK & SPED form tied children SHARE a place, so a place can hold several cards.
      // Confirmed awards (Awards tab / deliberation) win over the computed order (rule 79).
      const medalOf  = groupPlaces(scored);
      const top3     = scored.filter(p => medalOf.has(p.id));
      return (
        <>
          {top3.length > 0 && (
            <div className="podium-wrap">
              {top3.map(p => {
                const ri = medalOf.get(p.id);
                const ribbon = ribbonOf(p);
                return (
                  <div key={p.id} className={`podium-card p${ri+1}`}
                    style={{ width:ri===0?"200px":"168px", order:[1,0,2][ri] }}>
                    <div className="p-medal">{MEDALS[ri]}</div>
                    <div className="p-score" style={{color:podCols[ri]}}>{p.avg}</div>
                    <div style={{fontSize:".65rem",color:"var(--dim)",marginTop:".1rem"}}>/{projectMax(p)} pts</div>
                    <div className="p-title">{p.title}</div>
                    {finalDecisions[p.id]?.finalized && finalDecisions[p.id]?.award !== "No Award" && finalDecisions[p.id]?.award !== "Pending" && (
                      <div style={{marginTop:".35rem"}}>
                        <span className={`award-badge sm ${awardBadgeClass(finalDecisions[p.id].award)}`}>
                          {awardEmoji(finalDecisions[p.id].award)} {finalDecisions[p.id].award}
                        </span>
                      </div>
                    )}
                    {ribbon && <div style={{marginTop:".35rem"}}><span className="badge ba" data-testid="pub-ribbon">🎀 {ribbon}</span></div>}
                    <div className="p-cat"><span className="badge bb">{p.cat}</span></div>
                    <div className="p-revs">{p.revs} review{p.revs!==1?"s":""}</div>
                  </div>
                );
              })}
            </div>
          )}
          <div style={{marginBottom:".75rem",display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:".5rem"}}>
            <div style={{fontFamily:"var(--ff-d)",fontSize:"1.05rem"}}>{deptName} — All Projects</div>
            <span className="badge bg">{scored.length} scored · {unscored.filter(p => !isNoShow(p.id)).length} pending</span>
          </div>
          <div className="results-table">
            {scored.map((p, i) => (
              <div key={p.id} className="res-row">
                <div className="res-rank">{medalOf.has(p.id) ? MEDALS[medalOf.get(p.id)] : <span>{i+1}</span>}</div>
                <div>
                  <div className="res-title">
                    {p.title}
                    {finalDecisions[p.id]?.finalized && finalDecisions[p.id]?.award !== "No Award" && finalDecisions[p.id]?.award !== "Pending" && (
                      <span className={`award-badge sm ${awardBadgeClass(finalDecisions[p.id].award)}`} style={{marginLeft:".5rem",verticalAlign:"middle"}}>
                        {awardEmoji(finalDecisions[p.id].award)} {finalDecisions[p.id].award}
                      </span>
                    )}
                  </div>
                  <div className="res-meta">{p.cat} · Grade {p.grade} · {p.revs} review{p.revs!==1?"s":""}</div>
                  {ribbonOf(p) && <div style={{marginTop:".25rem"}}><span className="badge ba" data-testid="res-ribbon">🎀 {ribbonOf(p)}</span></div>}
                  {shareShowRubric && (
                    <div className="rub-chips">
                      {projRubric(p).map(r => {
                        const avg = rubAvg(p.id, r.id);
                        if (!avg) return null;
                        return <span key={r.id} className="rub-chip">{r.label.split(" ")[0]}: {avg}/{r.max}</span>;
                      })}
                    </div>
                  )}
                </div>
                <div className="res-score">
                  <div className="res-score-big">{p.avg}</div>
                  <div className="res-score-sub">/{projectMax(p)}</div>
                </div>
              </div>
            ))}
            {unscored.map(p => (
              <div key={p.id} className="res-row" style={{opacity:.35}}>
                <div className="res-rank">—</div>
                <div>
                  <div className="res-title">{p.title}</div>
                  <div className="res-meta">{p.cat} · Grade {p.grade} · {isNoShow(p.id) ? "Not judged" : "Awaiting scores"}</div>
                </div>
                <div className="res-score"><div style={{fontFamily:"var(--ff-m)",color:"var(--dim)",fontSize:".85rem"}}>{isNoShow(p.id) ? "—" : "TBD"}</div></div>
              </div>
            ))}
          </div>
        </>
      );
    }

    const allRanked = rankedProjects();

    return (
      <div className="app"><style>{CSS}</style>{backdrop}
        <div className="glow purple" />
        <div className="pub-wrap">
          <div className="pub-inner">

            {/* Hero */}
            <div className="pub-hero">
              {logoUrl || brandPending
                ? <SchoolLogo src={logoUrl} name={currentSchool?.name} size={72} pending={brandPending} className="pub-logo" />
                : <div style={{fontSize:"3.5rem",marginBottom:".5rem"}}>🏆</div>}
              {currentSchool?.name && <div className="school-name" style={{marginBottom:".4rem"}}>{currentSchool.name}</div>}
              <h1>{shareTitle || defaultResultsTitle}</h1>
              <p>Final rankings · {judges.length} judges · {totalScored()} evaluations</p>
              <div className="live-chip">● RESULTS PUBLISHED · {shareCreated ? fmtFull(shareCreated) : "Today"}</div>
            </div>
            <BrandPoster src={posterUrl} alt={branding.posterAlt} maxH="min(45vh, 440px)" />

            {/* Per-department sections */}
            {departments.map(dept => {
              // Comment-only department: every project is a participant. No podium,
              // no ranks, no scores — showing a "1st" here would contradict the
              // whole point of not scoring these grades.
              if (dept.scoring_mode === "feedback") {
                const parts = participantsIn(dept.id);
                if (!parts.length) return null;
                return (
                  <div key={dept.id}>
                    <div style={{fontFamily:"var(--ff-d)",fontSize:"1.4rem",color:"var(--navy)",margin:"2rem 0 1rem",borderBottom:"2px solid var(--bd)",paddingBottom:".5rem"}}>
                      {dept.name} <span className="badge bp" style={{fontSize:".7rem",verticalAlign:"middle"}}>Everyone is a winner</span>
                    </div>
                    <div className="card" style={{padding:0,overflow:"hidden"}}>
                      {parts.map((p, i) => (
                        <div key={p.id} style={{padding:".8rem 1.1rem",borderBottom: i < parts.length-1 ? "1px solid var(--bd)" : "none",display:"flex",gap:".75rem",alignItems:"flex-start"}}>
                          <span style={{fontSize:"1.1rem",flexShrink:0}}>🌟</span>
                          <div style={{flex:1,minWidth:0}}>
                            <div style={{fontWeight:600,fontSize:".95rem",lineHeight:1.3}}>{p.title}</div>
                            <div style={{fontSize:".76rem",color:"var(--dim)",fontFamily:"var(--ff-m)",marginTop:".15rem"}}>{projectCode(p)}</div>
                            {p.commendations.length > 0 && (
                              <div style={{marginTop:".35rem",display:"flex",flexWrap:"wrap",gap:".25rem"}}>
                                {[...new Set(p.commendations)].map(c => <span key={c} className="badge bp">{c}</span>)}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              }
              const deptProjects = allRanked.filter(p => p.department_id === dept.id);
              if (!deptProjects.length) return null;
              return (
                <div key={dept.id}>
                  <div style={{fontFamily:"var(--ff-d)",fontSize:"1.4rem",color:"var(--navy)",margin:"2rem 0 1rem",borderBottom:"2px solid var(--bd)",paddingBottom:".5rem"}}>
                    {dept.name}
                    {rubricSettings(rubricFor(dept.id)).ribbons &&
                      <span className="badge bp" style={{fontSize:".7rem",verticalAlign:"middle",marginLeft:".5rem"}}>Every child earns a ribbon</span>}
                  </div>
                  {dept.award_grouping === "category"
                    ? awardGroups().filter(g => g.deptId === dept.id).map(g => (
                        <div key={g.key} data-testid="pub-cat-group">
                          <div style={{fontFamily:"var(--ff-d)",fontSize:"1.1rem",color:"var(--navy-l)",margin:"1.25rem 0 .75rem"}}>
                            {g.cat || "No category"}
                          </div>
                          <DeptResults deptProjects={g.projects} deptName={g.label} />
                        </div>))
                    : <DeptResults deptProjects={deptProjects} deptName={dept.name} />}
                </div>
              );
            })}

            {/* Unassigned projects (safety net) */}
            {(() => {
              const unassigned = allRanked.filter(p => !p.department_id);
              if (!unassigned.length) return null;
              return (
                <div>
                  <div style={{fontFamily:"var(--ff-d)",fontSize:"1.4rem",color:"var(--dim)",margin:"2rem 0 1rem",borderBottom:"2px solid var(--bd)",paddingBottom:".5rem"}}>
                    Other Projects
                  </div>
                  <DeptResults deptProjects={unassigned} deptName="Other" />
                </div>
              );
            })()}

            <div className="pub-footer">
              <strong>{shareTitle || `Science Fair SY ${syText}`}</strong><br />
              Scores are final averages across all assigned judges.<br />
              All judge identities remain anonymous.
            </div>

            {/* Admin back button (preview only) */}
            <div style={{textAlign:"center",paddingBottom:"2rem"}}>
              <button className="btn sec sm" style={{width:"auto"}} onClick={() => setView("admin-home")}>← Back to Admin</button>
            </div>

          </div>
        </div>
      </div>
    );
  }

  return null;
}
