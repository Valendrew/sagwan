// Generates docs/plan.html from REQUIREMENTS.md, TICKETS.md and DECISIONS.md.
// The page is self-contained (data embedded as JSON, rendered in the browser),
// so it opens straight from disk. Run after any change to the tracking files:
//   node scripts/build-plan.mjs
import { writeFileSync } from "node:fs";
import { loadModel } from "./docs-model.mjs";

const model = loadModel();
const data = {
  generated: new Date().toISOString().slice(0, 16).replace("T", " "),
  requirements: Object.fromEntries(model.requirements.map((r) => [r.id, r])),
  open: model.decisions.open,
  brief: model.tickets.brief,
  steps: model.tickets.steps,
  release2: model.tickets.release2,
};
// Escape "<" so no text in the docs can close the script tag.
const json = JSON.stringify(data).replace(/</g, "\\u003c");

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sagwan · Release 1 plan</title>
<style>
  :root {
    --bg:#fbfaf7; --fg:#1d1d1b; --muted:#66645e; --line:#e1ded5; --card:#fff;
    --accent:#2f5d8a; --accent-soft:#e6eef6; --ok:#2e7d4f; --ok-soft:#e4f2e9;
    --warn:#9a6a00; --warn-soft:#fbf1d9; --no:#a33b3b; --no-soft:#f8e3e3; --code:#f1efe9;
  }
  @media (prefers-color-scheme: dark) { :root {
    --bg:#161614; --fg:#ecebe6; --muted:#a29f97; --line:#34332e; --card:#1f1e1b;
    --accent:#8cb4dd; --accent-soft:#22303d; --ok:#7cc79a; --ok-soft:#1d2e24;
    --warn:#e0b453; --warn-soft:#33291a; --no:#e48c8c; --no-soft:#362020; --code:#26251f;
  } }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--fg); font:15.5px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; }
  main { max-width:1000px; margin:0 auto; padding:36px 22px 80px; }
  a { color:var(--accent); }
  code { background:var(--code); padding:1px 5px; border-radius:4px; font-size:.9em; }
  .eyebrow { color:var(--muted); font-size:12.5px; letter-spacing:.05em; text-transform:uppercase; }
  h1 { font-size:32px; margin:4px 0 6px; line-height:1.15; }
  h2 { font-size:20px; margin:40px 0 10px; }
  .muted { color:var(--muted); }
  .pill { display:inline-block; font-size:11.5px; font-weight:600; padding:1px 8px; border-radius:999px; white-space:nowrap; vertical-align:1px; }
  .s-todo { background:var(--code); color:var(--muted); }
  .s-doing { background:var(--accent-soft); color:var(--accent); }
  .s-done { background:var(--ok-soft); color:var(--ok); }
  .s-blocked { background:var(--no-soft); color:var(--no); }
  .ready { background:var(--ok-soft); color:var(--ok); }
  .wait { background:var(--warn-soft); color:var(--warn); }
  .you { background:var(--accent-soft); color:var(--accent); }
  .bar { height:8px; background:var(--code); border-radius:99px; overflow:hidden; }
  .bar > i { display:block; height:100%; background:var(--ok); }
  .stats { display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:12px; margin-top:18px; }
  .stat { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:12px 14px; }
  .stat b { font-size:22px; display:block; }
  .now { background:var(--card); border:1px solid var(--accent); border-radius:12px; padding:16px 18px; margin-top:16px; }
  .now h3 { margin:0 0 6px; font-size:16px; }
  .now ul { margin:6px 0 0; padding-left:18px; }
  .brief { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:6px 18px; }
  .brief li { margin:8px 0; }
  .toolbar { position:sticky; top:0; z-index:5; background:var(--bg); padding:10px 0; display:flex; gap:8px; flex-wrap:wrap; align-items:center; border-bottom:1px solid var(--line); }
  .toolbar button { font:inherit; font-size:13px; padding:5px 11px; border-radius:999px; border:1px solid var(--line); background:var(--card); color:var(--fg); cursor:pointer; }
  .toolbar button[aria-pressed=true] { background:var(--fg); color:var(--bg); border-color:var(--fg); }
  .toolbar input { font:inherit; font-size:13px; padding:5px 10px; border-radius:8px; border:1px solid var(--line); background:var(--card); color:var(--fg); min-width:190px; flex:1; max-width:280px; }
  .stepnav { display:flex; gap:6px; flex-wrap:wrap; margin-top:14px; }
  .stepnav a { text-decoration:none; font-size:13px; padding:4px 10px; border-radius:8px; border:1px solid var(--line); background:var(--card); color:var(--fg); }
  .stepnav a.current { border-color:var(--accent); color:var(--accent); font-weight:600; }
  .step { background:var(--card); border:1px solid var(--line); border-radius:14px; margin-top:18px; overflow:hidden; }
  .step.current { border-color:var(--accent); }
  .step header { padding:16px 18px 12px; }
  .step header h2 { margin:2px 0 6px; }
  .step .num { font-size:12px; color:var(--muted); text-transform:uppercase; letter-spacing:.05em; }
  .goal { margin:4px 0; }
  .demo { margin:8px 0 10px; padding:8px 12px; border-left:3px solid var(--ok); background:var(--ok-soft); border-radius:0 8px 8px 0; font-size:14.5px; }
  details.ticket { border-top:1px solid var(--line); }
  details.ticket > summary { list-style:none; cursor:pointer; padding:10px 18px; display:flex; gap:10px; align-items:baseline; flex-wrap:wrap; }
  details.ticket > summary::-webkit-details-marker { display:none; }
  details.ticket > summary::before { content:"▸"; color:var(--muted); width:10px; }
  details.ticket[open] > summary::before { content:"▾"; }
  details.ticket > summary:hover { background:var(--code); }
  .tid { font-weight:700; font-variant-numeric:tabular-nums; min-width:34px; }
  .ttitle { flex:1; min-width:200px; }
  .chips { display:flex; gap:5px; flex-wrap:wrap; }
  .tbody { padding:2px 18px 16px 46px; font-size:14.5px; }
  .tbody h4 { margin:12px 0 4px; font-size:12px; text-transform:uppercase; letter-spacing:.05em; color:var(--muted); }
  .req { padding:6px 0; border-bottom:1px dashed var(--line); }
  .req:last-child { border-bottom:0; }
  .req .rid { font-family:ui-monospace,monospace; font-size:12.5px; font-weight:600; }
  .req .check { color:var(--muted); font-size:13.5px; }
  .q { background:var(--warn-soft); border-radius:8px; padding:8px 10px; margin:6px 0; }
  .q.closed { background:var(--code); }
  table { border-collapse:collapse; width:100%; font-size:13.5px; margin-top:6px; }
  th, td { border-bottom:1px solid var(--line); padding:6px 8px; text-align:left; }
  .r2 { columns:2 300px; column-gap:16px; }
  .r2 .item { break-inside:avoid; background:var(--card); border:1px solid var(--line); border-radius:10px; padding:10px 12px; margin-bottom:10px; font-size:14px; }
  .hidden { display:none !important; }
  footer { margin-top:50px; color:var(--muted); font-size:13px; }
  :target { scroll-margin-top:64px; }
  details.ticket:target > summary { background:var(--accent-soft); }
</style>
</head>
<body>
<main id="app"></main>
<script id="data" type="application/json">${json}</script>
<script>
const D = JSON.parse(document.getElementById("data").textContent);
const R = D.requirements;
const openQ = Object.fromEntries(D.open.map(q => [q.id, q]));
const allR1 = D.steps.flatMap(s => s.tickets);
const byId = Object.fromEntries([...allR1, ...D.release2].map(t => [t.id, t]));

const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]));
function md(s) {
  let h = esc(s);
  h = h.replace(/\`([^\`]+)\`/g, "<code>$1</code>");
  h = h.replace(/\\*\\*([^*]+)\\*\\*/g, "<strong>$1</strong>");
  h = h.replace(/(^|[^*])\\*([^*]+)\\*/g, "$1<em>$2</em>");
  h = h.replace(/\\[([^\\]]+)\\]\\(([^)\\s]+)\\)/g, (m, t, u) => /^(https?:|[\\w./-]+$)/.test(u) ? '<a href="' + u + '">' + t + "</a>" : m);
  return h;
}
const anchor = id => "t-" + id.replace(/\\./g, "-");
const pill = (cls, txt) => '<span class="pill ' + cls + '">' + txt + "</span>";

function blockers(t) {
  const needs = t.needs.filter(n => byId[n] && byId[n].status !== "done");
  const qs = t.questions.filter(q => openQ[q]);
  return { needs, qs };
}
function isReady(t) { const b = blockers(t); return t.status === "todo" && !b.needs.length && !b.qs.length; }

const stepDone = s => s.tickets.every(t => t.status === "done");
const current = D.steps.find(s => !stepDone(s)) || D.steps[D.steps.length - 1];
const doneT = allR1.filter(t => t.status === "done").length;
const r1Reqs = Object.values(R).filter(r => r.release === "R1");
const doneR = r1Reqs.filter(r => r.done).length;
const pct = (a, b) => b ? Math.round(100 * a / b) : 0;

function ticketHTML(t) {
  const b = blockers(t);
  const chips = [pill("s-" + t.status, esc(t.statusRaw))];
  if (t.user) chips.push(pill("you", "👤 you"));
  if (isReady(t)) chips.push(pill("ready", "ready"));
  else if (t.status !== "done" && (b.needs.length || b.qs.length))
    chips.push(pill("wait", "waits on " + [...b.needs, ...b.qs].join(", ")));
  const reqs = t.requirements.map(id => {
    const r = R[id]; if (!r) return "";
    return '<div class="req"><span class="rid">' + (r.done ? "☑ " : "☐ ") + id + "</span> " + md(r.text) +
      (r.check ? '<div class="check">Check: ' + md(r.check) + "</div>" : "") + "</div>";
  }).join("");
  const qs = t.questions.map(q => openQ[q]
    ? '<div class="q"><strong>' + q + " (open):</strong> " + md(openQ[q].question) + "<br><span class=\\"muted\\">Recommended: " + md(openQ[q].recommendation) + "</span></div>"
    : '<div class="q closed"><strong>' + q + "</strong> answered, see DECISIONS.md</div>").join("");
  const needs = t.needs.length ? t.needs.map(n => '<a href="#' + anchor(n) + '">' + n + "</a> " + (byId[n] ? pill("s-" + byId[n].status, byId[n].status) : "")).join(" · ") : "nothing";
  let table = "";
  if (t.table.length) {
    const rows = t.table.filter(l => !/^\\|[-\\s|]+\\|$/.test(l)).map(l => l.split("|").slice(1, -1).map(c => c.trim()));
    table = "<h4>Table</h4><table>" + rows.map((r, i) => "<tr>" + r.map(c => (i ? "<td>" : "<th>") + md(c) + (i ? "</td>" : "</th>")).join("") + "</tr>").join("") + "</table>";
  }
  const search = [t.id, t.title, t.doneWhen, ...t.requirements, ...t.questions, ...t.requirements.map(id => R[id] ? R[id].text : "")].join(" ").toLowerCase();
  return '<details class="ticket" id="' + anchor(t.id) + '" data-status="' + t.status + '" data-user="' + t.user + '" data-ready="' + isReady(t) + '" data-search="' + esc(search) + '">' +
    '<summary><span class="tid">' + esc(t.id) + '</span><span class="ttitle">' + md(t.title) + '</span><span class="chips">' + chips.join("") + "</span></summary>" +
    '<div class="tbody">' +
      (t.doneWhen ? "<h4>Done when</h4><div>" + md(t.doneWhen) + "</div>" : "") +
      "<h4>Needs first</h4><div>" + needs + "</div>" +
      (qs ? "<h4>Questions</h4>" + qs : "") +
      (reqs ? "<h4>Requirements</h4>" + reqs : "") +
      (t.read ? "<h4>Read</h4><div>" + md(t.read) + "</div>" : "") +
      (t.notes.length ? "<h4>Notes</h4>" + t.notes.map(n => "<div>" + md(n) + "</div>").join("") : "") +
      table +
    "</div></details>";
}

function stepHTML(s) {
  const d = s.tickets.filter(t => t.status === "done").length;
  return '<section class="step' + (s === current ? " current" : "") + '" id="step-' + s.n + '"><header>' +
    '<div class="num">Release 1 · Step ' + s.n + (s === current ? " · current" : stepDone(s) ? " · done" : "") + "</div>" +
    "<h2>" + md(s.title) + "</h2>" +
    '<div class="goal">' + md(s.goal) + "</div>" +
    '<div class="demo"><strong>Demo:</strong> ' + md(s.demo) + "</div>" +
    '<div class="muted" style="font-size:13px">' + d + " of " + s.tickets.length + " tickets done</div>" +
    '<div class="bar" style="margin-top:6px"><i style="width:' + pct(d, s.tickets.length) + '%"></i></div>' +
    "</header>" + s.tickets.map(ticketHTML).join("") + "</section>";
}

const ready = current.tickets.filter(isReady);
const blockingQ = D.open.filter(q => allR1.some(t => t.status !== "done" && t.questions.includes(q.id)));

document.getElementById("app").innerHTML =
  '<div class="eyebrow">Sagwan · generated ' + esc(D.generated) + " from docs/TICKETS.md, REQUIREMENTS.md and DECISIONS.md</div>" +
  "<h1>Release 1 plan</h1>" +
  '<div class="muted">What we are building, step by step. Each step ends with a demo. Say "release 1, step N" to pick one up. See also <a href="architecture.html">the architecture</a> and <a href="DECISIONS.md">the decisions</a>.</div>' +
  '<div class="stats">' +
    '<div class="stat"><span class="muted">Tickets done</span><b>' + doneT + " / " + allR1.length + '</b><div class="bar"><i style="width:' + pct(doneT, allR1.length) + '%"></i></div></div>' +
    '<div class="stat"><span class="muted">Requirements met</span><b>' + doneR + " / " + r1Reqs.length + '</b><div class="bar"><i style="width:' + pct(doneR, r1Reqs.length) + '%"></i></div></div>' +
    '<div class="stat"><span class="muted">Current step</span><b>Step ' + current.n + "</b>" + md(current.title) + "</div>" +
    '<div class="stat"><span class="muted">Open questions</span><b>' + D.open.length + "</b>" + blockingQ.length + " block release 1 tickets</div>" +
  "</div>" +
  '<div class="now"><h3>Next up: step ' + current.n + ", " + md(current.title) + "</h3>" +
    (ready.length ? "<div>Ready to start:</div><ul>" + ready.map(t => '<li><a href="#' + anchor(t.id) + '">' + t.id + "</a> " + md(t.title) + (t.user ? " " + pill("you", "👤 you") : "") + "</li>").join("") + "</ul>"
      : '<div class="muted">Nothing is ready: check the blockers on this step\\'s tickets.</div>') +
    (blockingQ.length ? '<div style="margin-top:8px">Questions to answer before their tickets: ' + blockingQ.map(q => "<strong>" + q.id + "</strong> " + md(q.question)).join("; ") + "</div>" : "") +
  "</div>" +
  "<h2>Release 1 in brief</h2><ul class=\\"brief\\">" + D.brief.map(b => "<li>" + md(b) + "</li>").join("") + "</ul>" +
  '<div class="stepnav">' + D.steps.map(s => '<a href="#step-' + s.n + '" class="' + (s === current ? "current" : "") + '">' + s.n + " · " + esc(s.title) + (stepDone(s) ? " ✓" : "") + "</a>").join("") + '<a href="#release-2">Release 2</a><a href="#open">Open questions</a></div>' +
  '<div class="toolbar" role="toolbar" aria-label="Filter tickets">' +
    '<button data-f="all" aria-pressed="true">All</button><button data-f="ready" aria-pressed="false">Ready</button><button data-f="notdone" aria-pressed="false">Not done</button><button data-f="user" aria-pressed="false">👤 Yours</button><button data-f="done" aria-pressed="false">Done</button>' +
    '<input type="search" placeholder="Search tickets, requirements…" aria-label="Search tickets">' +
    '<button data-x="open">Expand all</button><button data-x="close">Collapse all</button>' +
  "</div>" +
  D.steps.map(stepHTML).join("") +
  '<h2 id="open">Open questions</h2>' + (D.open.length ? '' : '<p class="muted">None right now.</p>') + '<table class="' + (D.open.length ? '' : 'hidden') + '"><tr><th>#</th><th>Question</th><th>Recommended</th><th>Blocks</th></tr>' +
    D.open.map(q => "<tr><td><strong>" + q.id + "</strong></td><td>" + md(q.question) + "</td><td>" + md(q.recommendation) + "</td><td>" +
      allR1.filter(t => t.questions.includes(q.id)).map(t => '<a href="#' + anchor(t.id) + '">' + t.id + "</a>").join(", ") + "</td></tr>").join("") + "</table>" +
  '<h2 id="release-2">Release 2</h2><div class="muted" style="margin-bottom:10px">Not ordered yet. Planned after release 1 works.</div><div class="r2">' +
    D.release2.map(t => '<div class="item" id="' + anchor(t.id) + '"><strong>' + esc(t.id) + "</strong> " + md(t.title) +
      '<div class="muted" style="font-size:12.5px;margin-top:4px">' + t.requirements.map(id => R[id] ? '<span title="' + esc(R[id].text) + '">' + id + "</span>" : id).join(" · ") + "</div>" +
      (t.doneWhen ? '<div style="margin-top:4px">' + md(t.doneWhen) + "</div>" : "") + "</div>").join("") + "</div>" +
  "<footer>Regenerate after editing the tracking files: <code>node scripts/build-plan.mjs</code>. Check coverage: <code>node scripts/check-coverage.mjs</code>.</footer>";

// Filters and search
let filter = "all", query = "";
function apply() {
  document.querySelectorAll("details.ticket").forEach(el => {
    const okF = filter === "all" || (filter === "ready" && el.dataset.ready === "true") || (filter === "notdone" && el.dataset.status !== "done") ||
      (filter === "user" && el.dataset.user === "true") || (filter === "done" && el.dataset.status === "done");
    const okQ = !query || el.dataset.search.includes(query);
    el.classList.toggle("hidden", !(okF && okQ));
  });
  document.querySelectorAll("section.step").forEach(s => s.classList.toggle("hidden", !s.querySelector("details.ticket:not(.hidden)")));
}
document.querySelectorAll("[data-f]").forEach(b => b.addEventListener("click", () => {
  filter = b.dataset.f;
  document.querySelectorAll("[data-f]").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
  apply();
}));
document.querySelector(".toolbar input").addEventListener("input", e => { query = e.target.value.trim().toLowerCase(); apply(); });
document.querySelectorAll("[data-x]").forEach(b => b.addEventListener("click", () =>
  document.querySelectorAll("details.ticket:not(.hidden)").forEach(d => d.open = b.dataset.x === "open")));
function openTarget() { const el = location.hash && document.querySelector(location.hash); if (!el) return; if (el.tagName === "DETAILS") el.open = true; el.scrollIntoView(); }
window.addEventListener("hashchange", openTarget); openTarget();
</script>
</body>
</html>
`;

writeFileSync(new URL("../docs/plan.html", import.meta.url), html);
console.log(`Wrote docs/plan.html (${allCount()} tickets).`);
function allCount() {
  return (
    model.tickets.steps.reduce((n, s) => n + s.tickets.length, 0) + model.tickets.release2.length
  );
}
