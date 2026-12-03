# Sagwan: instructions for agents

Sagwan is a self-hosted **cross-agent memory layer**. Any chat agent (Claude, Claude Code, Codex, Gemini through a relay) can save and recall tasks, decisions, facts, preferences and notes over MCP. Markdown files in sources the user owns (an Obsidian vault synced by Obsidian Sync, GitHub repositories) are the source of truth. Every write comes back with a receipt that records provenance and can be undone.

Status: design agreed, **nothing built yet**. Start at M0 in the tickets.

## Read first, in this order

1. [docs/DECISIONS.md](docs/DECISIONS.md): what was decided and why. Don't reopen a decision without asking.
2. [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md): what must be true, with IDs and checks.
3. [docs/TICKETS.md](docs/TICKETS.md): the work, ticket by ticket, with "How to work a ticket".
4. [docs/architecture.html](docs/architecture.html): the picture of the system.

Background, only when needed: [docs/research/](docs/research/) (market and competitor notes), [docs/reading-list.md](docs/reading-list.md), [docs/company-requirements.md](docs/company-requirements.md) (future, out of scope).

## Working rules

- **Decisions belong to the user.** When a choice isn't covered by DECISIONS.md, explain the options, why they matter and what each one does, then ask. Ask as numbered questions (next free `Q` number), each with a recommended answer; "yes" accepts it. Record the answer in DECISIONS.md.
- **Explain while designing.** The user wants to understand the *why* and *what* of each part (for example, what an auth step protects against), not a learning routine. Point to the matching section of the reading list.
- **Keep the docs true.** Update ticket status, tick requirement boxes, and run `node scripts/check-coverage.mjs` before each milestone. If a requirement is wrong or missing, ask, then fix REQUIREMENTS.md and TICKETS.md together.
- **Tool descriptions are part of the product.** They must describe exactly what the code does; the calling model believes them.
- **Secrets:** the user fills in every secret (`.env`). Never commit `.env`, tokens, the vault path contents or any secret URL. Never print secrets in logs or replies.
- **Never touch the user's other repositories** (for example the résumé repository) except through Sagwan's own configured GitHub source, and only during the tickets that say so.
- Commit and push only when the user asks.

## Stack (decided)

TypeScript on Node LTS, official MCP TypeScript SDK (v2, spec 2026-07-28, stateless Streamable HTTP), SQLite (`better-sqlite3`) with FTS5 and `sqlite-vec`, local embeddings with transformers.js on `onnxruntime-node`, vitest. One Docker image (Debian-slim), Compose services `app`, `sync` (Obsidian Headless Sync), `caddy`. Licence AGPL-3.0.
