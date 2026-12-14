# Sagwan: instructions for agents

Sagwan is a self-hosted **cross-agent memory layer**. Chat agents (Claude, Claude Code, Codex; Gemini through a relay in release 2) save (one `save` tool) and recall tasks, decisions, facts, preferences and notes over MCP. Markdown files in sources the user owns (an Obsidian vault synced by Obsidian Sync, GitHub repositories) are the source of truth. Every write comes back with a receipt that records provenance and can be undone.

Status: release 1, **steps 1–4 are built**. **Development is paused (Q179)**: fix only what prevents ordinary use, and don't start step 5 unless the user asks for it. Search, the index and everything in release 2 are not built.

## Read first, in this order

1. [docs/plan.html](docs/plan.html): the release 1 plan, step by step, with what is ready next. Generated; don't edit it by hand.
2. [docs/DECISIONS.md](docs/DECISIONS.md): what was decided and why. Don't reopen a decision without asking.
3. [docs/TICKETS.md](docs/TICKETS.md): the tickets behind the plan, with "How to work a ticket".
4. [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md): what must be true, with IDs, releases and checks.
5. [docs/architecture.html](docs/architecture.html): the picture of the system (release 2 parts drawn dashed).

Background, only when needed: [docs/research/](docs/research/) (market and stack notes), [docs/reading-list.md](docs/reading-list.md), [docs/company-requirements.md](docs/company-requirements.md) (future, out of scope).

## When the user says "release 1, step N"

1. Open `docs/TICKETS.md` at that step (or `docs/plan.html#step-N`) and recap its goal, demo and tickets in a few lines.
2. List the open questions that block its tickets and ask them first (numbered, with a recommendation).
3. Work the ready tickets in order, following "How to work a ticket".
4. End the step by running its demo with the user.

## Working rules

- **Decisions belong to the user.** When a choice isn't covered by DECISIONS.md, explain the options, why they matter and what each one does, then ask. Ask as numbered questions (next free `Q` number), each with a recommended answer; "yes" accepts it. Record the answer in DECISIONS.md.
- **Explain while designing.** The user wants to understand the *why* and *what* of each part (for example, what an auth step protects against). Point to the matching section of the reading list.
- **Keep the docs true.** Update ticket status, tick requirement boxes, then run `node scripts/check-coverage.mjs` and `node scripts/build-plan.mjs`. If a requirement is wrong or missing, ask, then fix REQUIREMENTS.md and TICKETS.md together.
- **Stay in scope.** Build only release 1 requirements unless the user moves something forward. Release 2 items stay release 2.
- **Only architecture material in this repo.** No CV, career or job-search content (Q59).
- **Tool descriptions are part of the product.** They must describe exactly what the code does; the calling model believes them.
- **Secrets:** the user fills in every secret (`.env`). Never commit `.env`, tokens, the vault path contents or any secret URL. Never print secrets in logs or replies.
- **Never touch the user's other repositories** (for example the résumé repository) except through Sagwan's own configured GitHub source, and only during the tickets that say so.
- **Commands run on this PC** (Q29), each with the user's approval.

## Git workflow: trunk-based (Q69, Q70)

- `main` always works. Every change goes through a short-lived branch `t/<ticket>-<short-name>` and a PR to `main`, one per ticket.
- The PR lists the ticket, the requirement IDs and how it was tested. CI (tests, type check, lint, coverage) must be green.
- **Agents never merge.** The user reviews and squash-merges on GitHub or in VS Code; the branch is deleted after the merge.
- Unfinished work lands switched off (not registered as a tool, or behind a flag), never on a long-lived branch.
- Commit and push the ticket branch as part of working a ticket; anything else (other branches, `main`) only when the user asks.

## Stack (decided)

Release 1: TypeScript on Node LTS, official MCP TypeScript SDK (v2, spec 2026-07-28, stateless Streamable HTTP), SQLite (`better-sqlite3`) with FTS5, git CLI for GitHub sources, an OAuth library chosen in ticket 3.2, vitest, GitHub Actions. One Docker image (Debian-slim), Compose services `app` and `sync` (Obsidian Headless Sync), running on this PC; public HTTPS through Tailscale Funnel. Caddy only on a VPS later.

Release 2 adds `sqlite-vec` and local embeddings with transformers.js on `onnxruntime-node`. Licence AGPL-3.0 if the repo goes public.
