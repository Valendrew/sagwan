// Parses the tracking files (REQUIREMENTS.md, TICKETS.md, DECISIONS.md) into one
// model. Used by check-coverage.mjs and build-plan.mjs, so both read the files
// the same way. Keep the formats described at the top of each file.
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const splitList = (s) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x && x !== "—" && x !== "-");

export function parseRequirements(text = read("docs/REQUIREMENTS.md")) {
  const reqs = [];
  let group = "";
  for (const line of text.split("\n")) {
    const h = line.match(/^## (.+)$/);
    if (h) {
      group = h[1].trim();
      continue;
    }
    const m = line.match(/^- \[( |x)\] \*\*(R-[A-Z0-9]+-\d+)\*\* \((R[12])\) (.*)$/);
    if (!m) continue;
    const [body, check = ""] = m[4].split(/ \*Check:\* /);
    reqs.push({
      id: m[2],
      done: m[1] === "x",
      release: m[3],
      text: body.trim(),
      check: check.trim(),
      group,
    });
  }
  return reqs;
}

export function parseDecisions(text = read("docs/DECISIONS.md")) {
  const open = [];
  const all = {};
  let section = "";
  for (const line of text.split("\n")) {
    const h = line.match(/^## (.+)$/);
    if (h) {
      section = h[1].trim();
      continue;
    }
    const row = line.match(/^\| (Q\d+[a-z]?(?:, Q\d+[a-z]?)*) \| (.+?) \| (.+?) \|$/);
    if (!row) continue;
    const ids = row[1].split(",").map((s) => s.trim());
    if (section === "Open") {
      open.push({ id: ids[0], question: row[2], recommendation: row[3] });
    } else {
      for (const id of ids) all[id] = { text: row[2], status: row[3] };
    }
  }
  return { open, all };
}

export function parseTickets(text = read("docs/TICKETS.md")) {
  const brief = [];
  const steps = [];
  const release2 = [];
  let mode = null; // "brief" | "step" | "r2"
  let step = null;
  let ticket = null;

  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    let m;
    if ((m = line.match(/^## (.+)$/))) {
      ticket = null;
      const title = m[1].trim();
      const s = title.match(/^Release 1 · Step (\d+) · (.+)$/);
      if (title === "Release 1 in brief") mode = "brief";
      else if (s) {
        step = { n: Number(s[1]), title: s[2], goal: "", demo: "", tickets: [] };
        steps.push(step);
        mode = "step";
      } else if (title === "Release 2") mode = "r2";
      else mode = null;
      continue;
    }
    if ((m = line.match(/^### (\S+) (.+?) · `([^`]+)`$/))) {
      const title = m[2].replace("👤", "").trim();
      const statusRaw = m[3];
      ticket = {
        id: m[1],
        title,
        user: m[2].includes("👤"),
        status: statusRaw.split(" ")[0],
        statusRaw,
        requirements: [],
        needs: [],
        questions: [],
        doneWhen: "",
        read: "",
        notes: [],
        table: [],
        step: mode === "step" ? step.n : null,
      };
      if (mode === "step") step.tickets.push(ticket);
      else if (mode === "r2") release2.push(ticket);
      continue;
    }
    if (mode === "brief" && line.startsWith("- ")) {
      brief.push(line.slice(2));
      continue;
    }
    if (mode === "step" && !ticket) {
      if ((m = line.match(/^\*\*Goal:\*\* (.+)$/))) step.goal = m[1];
      if ((m = line.match(/^\*\*Demo:\*\* (.+)$/))) step.demo = m[1];
      continue;
    }
    if (!ticket) continue;
    if (line.startsWith("|")) {
      ticket.table.push(line);
      continue;
    }
    if ((m = line.match(/^- \*\*([A-Za-z ]+):\*\* (.*)$/))) {
      const [key, val] = [m[1].trim(), m[2].trim()];
      if (key === "Requirements") ticket.requirements = splitList(val);
      else if (key === "Needs") ticket.needs = splitList(val);
      else if (key === "Questions") ticket.questions = splitList(val);
      else if (key === "Done when") ticket.doneWhen = val;
      else if (key === "Read") ticket.read = val;
      else if (key === "Notes") ticket.notes.push(val);
    }
  }
  return { brief, steps, release2 };
}

export function loadModel() {
  const requirements = parseRequirements();
  const decisions = parseDecisions();
  const tickets = parseTickets();
  return { requirements, decisions, tickets };
}
