# Decisions

The record of *why* Sagwan is built the way it is. One line per decision, in the order they were made (2–3 Dec 2026). Later decisions can supersede earlier ones; the superseded line stays so the history is readable.

**Rules for agents:** decisions belong to the user. Don't change a decided item without asking. When a new decision is made, add it here with the next number. Ask questions as numbered items with a recommended answer; "yes" accepts the recommendation.

Status: ✅ decided · ↪ superseded (see the newer item) · ❓ open

## What Sagwan is

| # | Decision | Status |
|---|---|---|
| Q38 | Sagwan is a **cross-agent memory layer over sources the user owns**, where every write is accountable (receipts, provenance). Capturing tasks is its first feature. | ✅ |
| Q39 | Memory types in release 1: tasks and backlog items, decisions, facts and preferences, project notes and ideas. **No automatic session summaries.** | ✅ |
| Q40 | **Markdown files are the source of truth.** The SQLite index is derived from them and can be deleted and rebuilt at any time. | ✅ |
| Q41 | Memory entries are **append-only and dated**. A change is a new entry; the old one gets a small checksum-guarded `superseded` marker. Section replacement is allowed only with a checksum guard and a receipt. **No LLM rewriting.** | ✅ |
| Q2 | The server is deterministic and has **no LLM**. The calling agent does the understanding (it is the "extractor"). Marking tasks done is done by the user for now. | ✅ |
| Q13 | Writes happen **only on explicit request**, with flexible wording ("capture", "save this", "add to my backlog"…), enforced by tool descriptions and the client's approval setting. If the agent only suspects something is worth saving, it asks first. | ✅ |
| Q54 | File shapes: **checkbox lines** for tasks; **dated log notes** for facts and preferences; **entity notes with frontmatter** for decisions and projects. | ✅ |
| Q35 | Sagwan is the user's own project. No contributing to Vault Cortex; ideas are taken from other projects. | ✅ |
| Q36 | No benchmark or evaluation for now (postponed). | ✅ |
| Q32 | No public demo corpus. Setup instructions go in the README and docs. | ✅ |
| Q33 | Full-time; build as fast as possible. | ✅ |
| Q34 | The user is the author and implementer: they design, read and direct; agents write code. | ✅ |
| Name | The project is called **Sagwan** (사관, the Joseon court historians who recorded everything, append-only). | ✅ |

## Architecture

| # | Decision | Status |
|---|---|---|
| Q1 | Writes are **synchronous**: done inside the tool call, result returned in the same reply. No queue, no status polling. | ✅ |
| Q7 | **One MCP endpoint** (Streamable HTTP, stateless, spec 2026-07-28). No REST API. | ✅ |
| Q14 | **One core, several entry points**: one internal write pipeline; the MCP server and the Gemini relay are thin callers of it. | ✅ |
| Q10 | Tools generated from config; the destination is an enum, so the model can't invent a path. Extended by the R1 tool surface in REQUIREMENTS.md. | ✅ |
| Q4 | GitHub writes are **direct commits** through the contents API, using the file's `sha` as an optimistic lock, retried up to 3 times. No PRs. | ✅ |
| Q5 | The vault stays on **Obsidian Sync** (already paid). No git for the vault. | ✅ |
| Q12 | The **tool result is the receipt**. Every call is also appended to a JSONL log (audit trail, idempotency). | ✅ |
| Q17 | Sync health (`sync: ok / pending / stalled`) is included in every receipt. No separate monitoring stack. | ✅ |
| Q18 | The host is rebuildable from Compose + config. The vault is backed up by Obsidian Sync, repos by git. | ✅ |
| Q55 | **Undo**: each receipt stores the before and after text of what it changed. `undo` applies the reverse change only if the text is unchanged; otherwise it refuses and points to Obsidian's version history. | ✅ |
| Q52 | A separate git repository shadowing the vault for undo: **rejected** (duplication). | ✅ (no) |
| Q46 | **Lightweight knowledge graph**: `[[wikilinks]]` parsed into an `edges` table in release 1 (backlinks, "linked to X", one-hop expansion). Typed relation lines in release 2. | ✅ |
| Q47 | **Reranker**: optional, off by default, release 2. | ✅ |
| Q49 | **Provenance trust levels** on every receipt: *verified* (CIMD client id URL), *claimed* (DCR `client_name` or agent self-report), *observed* (token, time, IP). | ✅ |
| Q51 | Every record carries `principal` (who) and `space` (which collection), fixed to the owner and `personal` for now, so multi-user later needs no migration. | ✅ |
| Q37 | Provenance on every write (bot author on commits, marker on vault entries). | ✅ |

## Features adopted from other projects (Q45)

| Feature | From | Release |
|---|---|---|
| Edits by heading: append, prepend, replace a section | Vault Cortex, Basic Memory | 1 |
| Checksum-guarded edits with typed errors | Basic Memory | 1 |
| Atomic writes and per-file locks | Vault Cortex | 1 |
| Dated memory entries, `superseded` / `valid_until` in frontmatter | Vault Cortex, Graphiti | 1 |
| Provenance on every write | gap in the market | 1 |
| Receipts with undo (see Q55) | gap; Basic Memory's top request | 1 |
| Hybrid search: keyword + vectors + rank fusion | Vault Cortex | 1 |
| `get_context` tool (who I am, current projects, active decisions) | Supermemory, Vault Cortex | 1 |
| Multiple sources (vault + GitHub repos) with search across all | gap | 1 |
| Feedback-loop guard: recalled text is never re-saved as new memory | mem0 lesson (#4573) | 1 |
| Read-only mode | Vault Cortex | 1 |
| Wikilink edges and backlinks (Q46) | Vault Cortex | 1 |
| Reranker (Q47) | Vault Cortex | 2 |
| Approval inbox and `propose` scope | mcp-brain, Letta | 2 |
| Typed relation syntax | Basic Memory | 2 |
| ChatGPT `search`/`fetch` adapter (for Deep Research) | Basic Memory Cloud | 2 |
| Guided prompts (memory review, daily reconciliation) | Vault Cortex | 2 |
| LLM consolidation ("dreaming") | Letta, mem0 | ✗ for now |
| Automatic extraction from whole conversations | mem0, Graphiti | ✗ |
| Graph database | Graphiti, Cognee | ✗ |

## Clients

| # | Decision | Status |
|---|---|---|
| Q3 | Support every client the user uses: Claude (web, desktop, mobile), Claude Code, Codex, Gemini. | ✅ |
| Q9 | ChatGPT and Gemini left out of v1. | ↪ Q3/Q9 c): Gemini supported via relay. ChatGPT: developer mode now lists Plus with write tools ([docs](https://developers.openai.com/api/docs/guides/developer-mode)); tried as an extra client in M2, adapter in release 2 |
| Q19 | Gemini: a capture skill (with Instructions for Gemini as backup) creates a Google Task; the relay keeps only titles with a capture cue and routes by aliases. Swapping `route()` for a small LLM call is allowed if routing proves unreliable (a few cents a month). | ✅ |
| Q20 | Gemini receipts: success = task completed with the receipt in its notes; failure = task stays open, title becomes `capture failed: <reason> \| <text>`. | ✅ |
| Q21 | Google OAuth app in Personal mode, `tasks` scope only. Fallback: External → "In production" (never "Testing": tokens expire in 7 days). | ✅ |
| Q22 | Poll every 60 s: `showCompleted=false`, paged, no `updatedMin`; skip `capture failed:` titles; dedupe on `task.id`. | ✅ |
| Q23 | Gemini acceptance gate: 10 captures on web and 10 on the Pixel, at least 9/10 each, before relying on it. | ✅ |

## Auth

| # | Decision | Status |
|---|---|---|
| Q8 | One static secret header. | ↪ Q43 |
| Q24 | Secret in the URL path for Claude; no per-client secrets, limits or rotation. | ↪ Q43, Q48 (secret URL never used) |
| Q43 | **OAuth 2.1 built into the server** (CIMD + DCR, a login page with a password), plus a **bearer token for the CLIs**. | ✅ |
| Q48 | Staging: **M1** works without claude.ai (Claude Code and Codex with the bearer token). **M2** adds OAuth, tested against several clients, and only then is claude.ai connected. | ✅ |
| Q50 | The consent page lets the user choose the scope: `read` or `write` (release 1); `propose` in release 2. The scope comes from the consent page, never from the client's request. | ✅ |

## Stack, hosting and deploy

| # | Decision | Status |
|---|---|---|
| Q15, Q31a | **TypeScript only**, Node LTS. One language for all code; Obsidian Headless Sync is itself a Node package. | ✅ |
| — | Embeddings run locally with **`onnxruntime-node`** (through transformers.js). WASM only as a fallback. Base image Debian-slim, not Alpine. | ✅ |
| Q31b | **One repository**. One Docker image used by two Compose services (`app`, `sync`), plus Caddy. | ✅ |
| Q31c | Private until release 1 works, then public. Licence **AGPL** for now. | ✅ |
| Q6, Q16 | Raspberry Pi 3B with systemd. | ↪ Q42, Q44 |
| Q42 | Main host: a **Hetzner 4 GB VPS** (CAX11 or CX23). The same image runs on a home Pi 5 or mini-PC. | ✅ |
| Q44 | One-click deploy = **Docker Compose + `npx sagwan init`** on any Linux home server or VPS. No Railway or Render templates. | ✅ |
| Q28 | Pi pulls a `dist/` release branch. | ↪ Q31b, Q44 |

## Process

| # | Decision | Status |
|---|---|---|
| Q53 | Learning routine (cards, hand-written functions, learning log): **rejected** as overhead. Instead, agents explain the *why* and *what* during design, and [reading-list.md](reading-list.md) is the reference. | ✅ |
| Q56 | Work is tracked in the repo: [REQUIREMENTS.md](REQUIREMENTS.md) (IDs), this file, [TICKETS.md](TICKETS.md) (tickets linked to requirement IDs), and `AGENTS.md`/`CLAUDE.md`. The coverage check runs before each milestone. No GitHub Issues for now. | ✅ |

## Open

| # | Question | Recommendation |
|---|---|---|
| Q25 | Domain for the public HTTPS endpoint (Caddy on the VPS needs a DNS name) | Use one the user has, or buy one (~€10/yr); serve at `sagwan.<domain>` |
| Q26 | The target heading is missing in the file | Create it at the end of the file and say so in the receipt |
| Q27 | Line format per destination | Template in config, default `- [ ] {text}`; match `OpenWorks.md`'s existing style |
| Q29 | Who runs commands on the VPS | Agent over SSH with the user's approval per command; the user fills in every secret |
| Q30 | Vault during development | A separate test vault until M4, then the real vault after a backup |
| Q57 | R1 tool surface (names and parameters in REQUIREMENTS.md, R-TOOL-*) | Proposed by the agent, needs the user's review |
