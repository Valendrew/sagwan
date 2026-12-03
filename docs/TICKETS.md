# Tickets

The plan, split into tickets of about a day or less. Each ticket lists the requirement IDs it covers ([REQUIREMENTS.md](REQUIREMENTS.md)), what it depends on, and what "done" means.

**Status:** `todo` · `doing` · `done` · `blocked (reason)`. 👤 marks tickets that need the user (accounts, secrets, phone tests).

**How to work a ticket**
1. Take the first `todo` ticket whose dependencies are `done` (tickets in the same milestone without a dependency between them can run in parallel).
2. Set it to `doing`.
3. Build it with tests. When a design choice comes up that isn't in DECISIONS.md, explain the options to the user and ask; don't decide silently.
4. When "Done when" holds: set the ticket to `done`, tick the requirement boxes in REQUIREMENTS.md, and note anything learned under the ticket.
5. Before a milestone starts, run `node scripts/check-coverage.mjs`.

## Milestones

| Milestone | Result |
|---|---|
| **M0 · Foundations** | Repo scaffold; the two riskiest dependencies (MCP SDK v2, Headless Sync) proven on the real VPS |
| **M1 · Write path** | Claude Code and Codex save tasks and memories to the vault and GitHub, with receipts and undo, deployed on the VPS |
| **M2 · OAuth** | claude.ai (web and mobile) connects through Sagwan's own OAuth |
| **M3 · Recall** | Hybrid search, `get_context`, links, across the vault and GitHub |
| **M4 · Gemini and release** | Gemini relay, `init` wizard, README, switch to the real vault, go public |
| **Release 2** | Reranker, typed relations, approval inbox, ChatGPT adapter, guided prompts |

---

## M0 · Foundations

### T-001 Scaffold the repository · `todo`
- **Requirements:** R-MEM-06
- **Needs:** —
- **Done when:** `package.json` (name `sagwan`, Node LTS, `type: module`), TypeScript strict, vitest, a linter/formatter, `src/` layout as in [architecture.html](architecture.html), `npm test` passes on an empty suite, no LLM SDK in dependencies.

### T-002 Check the MCP TypeScript SDK v2 · `todo`
- **Requirements:** R-MCP-01
- **Needs:** T-001
- **Done when:** a spike server with one `ping` tool runs stateless Streamable HTTP on the 2026-07-28 spec and MCP Inspector connects. A short note records: which SDK version; whether its auth helpers support running our own authorization server, CIMD and DCR; which HTTP framework they expect. If anything blocks Sagwan, stop and ask the user before continuing.
- **Read:** [SDK migration guide](https://ts.sdk.modelcontextprotocol.io/v2/migration/support-2026-07-28)

### T-003 👤 User setup · `todo`
- **Requirements:** R-GH-05
- **Needs:** —
- **Done when:** Hetzner VPS (CAX11 or CX23) with SSH access; domain decided (Q25) with a DNS record for `sagwan.<domain>`; an Obsidian **test vault** (Q30); a scratch GitHub repo; a fine-grained PAT with Contents: write on the scratch repo and the résumé repo only. Secrets stay with the user.

### T-004 Headless Sync on the VPS · `todo`
- **Requirements:** R-DEP-06, R-RCP-05
- **Needs:** T-003
- **Done when:** `ob sync --continuous` syncs the test vault unattended (with the E2EE password if set); memory use measured; how to read sync state while `--continuous` runs is known; `merge` vs `conflict` tested with a phone edit during a server write and the choice recorded in DECISIONS.md.

---

## M1 · Write path

### T-010 Configuration · `todo`
- **Requirements:** R-CFG-01, R-CFG-02, R-WRT-04
- **Needs:** T-001
- **Done when:** `sagwan.yaml` + env load and validate with readable errors; secrets are redacted from logs; paths outside configured sources are rejected.

### T-011 Markdown heading operations · `todo`
- **Requirements:** R-WRT-01, R-WRT-02, R-CFG-03, R-MEM-02
- **Needs:** T-001; Q26 and Q27 answered
- **Done when:** pure functions for append/prepend/replace under a heading, checksums, line templates; unit tests for nested headings, last section, missing heading, CRLF, no trailing newline.

### T-012 Memory shapes · `todo`
- **Requirements:** R-MEM-01, R-MEM-03, R-MEM-04, R-MEM-05, R-PRV-03
- **Needs:** T-011
- **Done when:** log-note entries, entity notes with frontmatter, and superseding work as specified, each with tests.

### T-013 Vault writer · `todo`
- **Requirements:** R-WRT-03
- **Needs:** T-010, T-011
- **Done when:** atomic writes with a per-file lock; a parallel-writes test passes.

### T-014 GitHub writer · `todo`
- **Requirements:** R-GH-01, R-GH-02, R-GH-03, R-GH-05
- **Needs:** T-010, T-011, T-003
- **Done when:** contents-API commits with `sha` retry ×3 and per-repo serialisation; bot author/trailer; tested against the scratch repo with a forced conflict.

### T-015 Receipts and provenance · `todo`
- **Requirements:** R-RCP-01, R-RCP-02, R-RCP-03, R-PRV-01, R-PRV-02
- **Needs:** T-013
- **Done when:** every write returns a receipt and appends to the JSONL log with before/after text, provenance (*claimed* and *observed* now; *verified* arrives in T-034), `principal` and `space`.

### T-016 Idempotency and undo · `todo`
- **Requirements:** R-WRT-05, R-RCP-04
- **Needs:** T-015, T-014
- **Done when:** a retry after a forced timeout writes once; undo reverses an unchanged region and refuses a changed one, for vault and GitHub.

### T-017 Sync health in receipts · `todo`
- **Requirements:** R-RCP-05
- **Needs:** T-004, T-015
- **Done when:** receipts show `ok`, `pending` or `stalled <duration>`; tested with the sync service stopped.

### T-018 MCP server and write tools · `todo`
- **Requirements:** R-MCP-01, R-MCP-02, R-AUTH-01, R-TOOL-01, R-TOOL-02, R-TOOL-03, R-TOOL-04, R-TOOL-05, R-TOOL-09, R-TOOL-10, R-TOOL-11, R-WRT-07
- **Needs:** T-002, T-012, T-016; Q57 (tool surface) reviewed by the user
- **Done when:** the tools work over `/mcp` with the bearer token; tool descriptions match the code; read-only mode hides write tools; MCP Inspector lists and calls them.

### T-019 Docker image and Compose · `todo`
- **Requirements:** R-DEP-01, R-DEP-02, R-DEP-04, R-DEP-05
- **Needs:** T-018, T-004
- **Done when:** one image (amd64 + arm64) with Sagwan and `obsidian-headless`; `compose.yaml` with `app`, `sync`, `caddy` and memory limits; `/healthz`; running on the VPS with the test vault.

### T-020 👤 M1 acceptance · `todo`
- **Requirements:** R-AUTH-01, R-WRT-05, R-GH-01
- **Needs:** T-019
- **Done when:** Claude Code and Codex, connected to the VPS, save a task to the test vault and to the scratch repo, get receipts, and undo one; the concurrent-capture, GitHub-conflict and retry tests pass on the VPS.

---

## M2 · OAuth and claude.ai

### T-030 Resource-server side · `todo`
- **Requirements:** R-AUTH-02, R-AUTH-08, R-AUTH-09
- **Needs:** T-019
- **Done when:** Protected Resource Metadata, 401 with `WWW-Authenticate`, audience check, one canonical host with `no-store` metadata, structured auth logging.
- **Read:** RFC 9728, RFC 8707; the lessons in [reading-list.md](reading-list.md) (OAuth section)

### T-031 Authorization server core · `todo`
- **Requirements:** R-AUTH-03, R-AUTH-05
- **Needs:** T-030
- **Done when:** RFC 8414 metadata, authorize with PKCE S256, `iss` in the response, token endpoint (form and JSON bodies, CORS), short-lived access tokens, rotating refresh tokens, separate signing key.

### T-032 Client registration · `todo`
- **Requirements:** R-AUTH-04
- **Needs:** T-031
- **Done when:** CIMD and lenient DCR, loopback redirects on any port, tests for both.

### T-033 Login, consent and scopes · `todo`
- **Requirements:** R-AUTH-06, R-AUTH-07
- **Needs:** T-031
- **Done when:** password login; consent page where the user picks `read`/`write`; the chosen scope is stored on the grant; every write tool checks scope first; tests for both directions.

### T-034 Verified provenance · `todo`
- **Requirements:** R-PRV-01
- **Needs:** T-032, T-015
- **Done when:** receipts mark CIMD client ids as *verified* and DCR names as *claimed*.

### T-035 👤 Client matrix and claude.ai · `todo`
- **Requirements:** R-AUTH-10
- **Needs:** T-033, T-034
- **Done when:** this table is filled in, and claude.ai web and mobile save and read through Sagwan.

| Client | Connects | Writes | Notes |
|---|---|---|---|
| claude.ai web | | | |
| Claude mobile | | | |
| Claude Code | | | |
| Codex | | | |
| MCP Inspector | | | |
| ChatGPT developer mode (try) | | | |

---

## M3 · Recall

### T-040 Index, chunker and rebuild · `todo`
- **Requirements:** R-IDX-01, R-IDX-02, R-IDX-04, R-PRV-02
- **Needs:** T-010
- **Done when:** SQLite schema, heading chunker with frontmatter fields, startup scan by mtime + hash, full rebuild gives identical results.

### T-041 File watcher · `todo`
- **Requirements:** R-IDX-03
- **Needs:** T-040
- **Done when:** a file changed by Obsidian Sync or by hand is searchable within 5 s.

### T-042 Keyword search · `todo`
- **Requirements:** R-IDX-05
- **Needs:** T-040
- **Done when:** FTS5 with BM25 ranking, tested.

### T-043 Embeddings and vector search · `todo`
- **Requirements:** R-IDX-06
- **Needs:** T-040
- **Done when:** a small local embedding model chosen (candidates: EmbeddingGemma-300M, Qwen3-Embedding-0.6B; record the choice and why), run with transformers.js on `onnxruntime-node`, stored in `sqlite-vec`, only changed chunks re-embedded, memory within the container limit.

### T-044 Hybrid search tool · `todo`
- **Requirements:** R-IDX-07, R-IDX-09, R-TOOL-06
- **Needs:** T-042, T-043
- **Done when:** RRF merge, filters by source/kind/status/date, `search` tool returns snippets, paths and checksums.

### T-045 Links and backlinks · `todo`
- **Requirements:** R-IDX-08, R-TOOL-08
- **Needs:** T-040
- **Done when:** wikilink edges, `links`/`backlinks` tools, one-hop expansion available to `search`.

### T-046 GitHub sources in the index · `todo`
- **Requirements:** R-GH-04
- **Needs:** T-040, T-014
- **Done when:** a read-only clone per GitHub source, refreshed after writes and on a timer, indexed like the vault.

### T-047 `get_context` and feedback-loop guard · `todo`
- **Requirements:** R-TOOL-07, R-WRT-06
- **Needs:** T-044
- **Done when:** `get_context` returns preferences, active decisions and current projects; writes that echo recently returned text are refused with `ECHO_OF_RECALL` unless `confirm_new: true`.

---

## M4 · Gemini and release

### T-050 👤 Google OAuth and poller · `todo`
- **Requirements:** R-GEM-01, R-GEM-02
- **Needs:** T-016
- **Done when:** Personal-mode OAuth app (user creates it), refresh token in env, poller as specified with tests on recorded responses.

### T-051 Routing and Gemini receipts · `todo`
- **Requirements:** R-GEM-03, R-GEM-04
- **Needs:** T-050
- **Done when:** cue filter, `route()` by aliases, success and failure write-back, tested.

### T-052 👤 Gemini skill and acceptance gate · `todo`
- **Requirements:** R-GEM-05
- **Needs:** T-051
- **Done when:** capture skill and Instructions rule written in the docs; ≥9/10 on web and on the Pixel; refresh token checked on day 8.

### T-053 `init` wizard and home profile · `todo`
- **Requirements:** R-DEP-03, R-DEP-02
- **Needs:** T-019, T-033
- **Done when:** `npx sagwan init` produces `.env` and `sagwan.yaml` and prints the manual steps; Compose `home` profile with `cloudflared` tested on a Linux machine.

### T-054 README and setup docs · `todo`
- **Requirements:** R-DOC-01, R-DOC-03
- **Needs:** T-053
- **Done when:** a fresh setup succeeds following only the README; every claim matches the code.

### T-055 👤 Real vault and recovery test · `todo`
- **Requirements:** R-DEP-05
- **Needs:** T-054
- **Done when:** the real vault (after a backup) and the résumé repo are connected; the VPS is rebuilt from scratch with Compose and the index rebuilds.

### T-056 Go public · `todo`
- **Requirements:** R-DOC-02
- **Needs:** T-055
- **Done when:** AGPL-3.0 `LICENSE` added; no secrets in history; the user makes the repo public.

---

## Release 2

### T-100 Reranker · `todo`
- **Requirements:** R-IDX-10

### T-101 Typed relations · `todo`
- **Requirements:** R-IDX-11

### T-102 Approval inbox and `propose` scope · `todo`
- **Requirements:** R-AUTH-11, R-R2-01

### T-103 ChatGPT `search`/`fetch` adapter · `todo`
- **Requirements:** R-R2-02

### T-104 Guided prompts · `todo`
- **Requirements:** R-R2-03
