# Requirements

Every requirement has an ID, a release (R1 or R2) and a check that proves it is met. Nothing is built without an ID. Every R1 requirement must appear in a release 1 ticket in [TICKETS.md](TICKETS.md), and every R2 requirement in a release 2 ticket. Run `node scripts/check-coverage.mjs` to check that before each step.

Why each requirement exists is in [DECISIONS.md](DECISIONS.md) (the `Q` numbers). Release 1 was cut down by Q60; requirements moved to release 2 keep their IDs.

When a requirement is met, change its box to `[x]` and run `node scripts/build-plan.mjs`. If a requirement turns out wrong or incomplete, ask the user, then edit it here; don't silently build something different.

## Glossary

- **Source:** a place Sagwan reads and writes: the Obsidian vault folder, or a GitHub repository (a local clone).
- **Destination:** a `.md` file inside a source that agents may read and write, listed in `sagwan.yaml` (Q79, Q85, Q114).
- **Map:** what `read` returns with no path: every file in the destinations, its heading outline and the item format of each section, without item text (Q79).
- **Receipt:** the record of one write, returned as the tool result and appended to the receipts log.
- **Principal / space:** who made a write / which collection it belongs to (Q51).

## Memory model (Q38–Q41, Q54)

- [x] **R-MEM-01** (R1) Release 1 writes **list items only**, with no kind (Q114): `save` takes `items[]` and a call without items fails with a typed error. Kinds return in release 2 (R-MEM-07). *Check:* `save` schema test.
- [x] **R-MEM-02** (R1) Items are written as lines under the heading the agent names, or at the end of the file when it names none, in the `format` it picks: `bullet` (`- text`) or `checkbox` (`- [ ] text`). If `format` is omitted, the line copies the format of the item directly above it, else `bullet` (Q79). *Check:* unit tests on the rendered lines for each format and for the default.
- [ ] **R-MEM-03** (R2) Facts and preferences are appended to a dated log note (`- YYYY-MM-DD [kind] text ^receipt-id`). Existing lines are never rewritten by an agent. Postponed until memory management is designed (Q92). *Check:* unit test: two writes give two lines, the first unchanged.
- [ ] **R-MEM-04** (R2) Decisions and projects are entity notes with frontmatter: `type`, `status` (`active`; `superseded` comes with R-MEM-05), `created`, `valid_from`, `source`. Postponed with folders (Q89). *Check:* frontmatter schema test.
- [ ] **R-MEM-05** (R2) Superseding marks the old entry (`status: superseded`, `valid_until`, or an inline `~superseded by ^id` marker) with a checksum-guarded edit, and the new entry links to the old one. Moved to release 2 with vector search (Q81). *Check:* test that both entries exist and link both ways.
- [x] **R-MEM-06** (R1) An LLM is used only to learn a file's format (R-CFG-04), never to read, save, undo or search (Q168). *Check:* the Anthropic SDK is the only LLM SDK in the dependencies, and only the format learner imports it.
- [ ] **R-MEM-07** (R2) Kinds (none in release 1, Q114): the line kinds `task` and `idea`, `fact` and `preference` (R-MEM-03) and the note kinds `decision`, `project`, `note` (R-MEM-04) return once memory management and folders are designed (Q89, Q92). *Check:* `save` accepts them.

## Sources and configuration

- [x] **R-CFG-01** (R1) `sagwan.yaml` defines sources (any number of Obsidian vaults and GitHub repos with owner, repo, branch; each source's folder is `$SAGWAN_DATA_DIR/sources/<name>`) and destinations (`.md` files inside a source). No kinds, defaults, headings, aliases or templates (Q79, Q85, Q86, Q97, Q98, Q114). The same file listed twice is merged with a warning (Q88). Parsed with `yaml`, validated with `zod` at startup (Q78). *Check:* invalid config fails at startup with the field and its line named.
- [x] **R-CFG-02** (R1) Secrets come only from environment variables / `.env`, never from `sagwan.yaml` and never logged. *Check:* log redaction test.
- [x] **R-CFG-03** (R1) Heading resolution (Q79, Q102–Q104): a heading path is a list of at most 3 titles (`["Work", "Sagwan"]`) starting at a top-level heading, each a direct child of the previous; a 4th part fails with `HEADING_TOO_DEEP`. Titles match exactly, ignoring case and spacing. If a heading appears twice, the first match is used and the receipt warns. No match fails with `HEADING_NOT_FOUND` and the file's real outline. With `create_heading: true`, every missing part is created like `mkdir -p` (a top-level heading at the end of the file at the level of the last top-level heading, or `##`; a child one level below its parent, at the end of its parent's section), and the receipt lists each created heading. *Check:* unit tests for exact match, duplicate, not found, too deep, one missing level and several missing levels.
- [x] **R-CFG-04** (R1) The format learner: an LLM reads a Markdown file once and proposes how its entries are written (list item, table row, or heading with text; the fields, which are required, and where a new entry goes). Sagwan's code checks the proposal by taking the file's entries apart and rebuilding them exactly; one that rebuilds fewer than half, or has two fields with only spaces between them, is refused, after one retry (Q167, Q168). *Check:* unit tests for each kind of entry and for a wrong proposal; a real run on a file of each kind.
- [x] **R-CFG-05** (R1) A committed `.env.example` lists every environment variable with a comment saying what it is, how to get it and which step needs it; the real `.env` is git-ignored (Q30). *Check:* every variable the code reads appears in `.env.example`.
- [ ] **R-CFG-06** (R2) Writing guidelines per destination that agents read before placing an entry (for example "one file per project", "Inbox.md for anything unsorted", "new files allowed here") (Q79). *Check:* an agent following the guidelines places sample entries as described.
- [x] **R-CFG-07** (R1) Sagwan never creates a configured file. Startup logs missing ones. Once sync has settled, a missing file puts Sagwan in a blocked state where every call fails with the reason; it re-checks when `sagwan.yaml` or the vault changes and unblocks without a restart (Q87, Q93). *Check:* delete a configured file → blocked with the file named; create it → unblocked.
- [ ] **R-CFG-08** (R2) Destinations can be folders, after a separate discussion of how subfolders count (Q85). *Check:* map and path guard tests with a folder destination.
- [ ] **R-CFG-09** (R2) Several Obsidian or GitHub accounts: an optional `account` on each source, one token variable per account, one `ob` config folder per account (Q101). *Check:* two accounts sync and push side by side.

## Writing files (Q41, Q45)

- [x] **R-WRT-01** (R1) Internal heading operation: append under a heading, after the last non-blank line of the heading's own content and above its first sub-heading; with no heading, at the end of the file; refused after anything but a list (Q178). Handles nested headings, last section, CRLF (kept as is), missing trailing newline (added before appending). Release 1 builds append only (Q105); prepend and replace come with R-TOOL-03. *Check:* unit tests for each case.
- [x] **R-WRT-02** (R1) Every read returns a content checksum, SHA-256 of the whole file written `sha256:<hex>` (Q80). Checksum-guarded replace comes with R-TOOL-03 (Q105). *Check:* unit test.
- [x] **R-WRT-03** (R1) Vault writes are atomic (write to a temp file, then rename) and serialised by a per-file lock. *Check:* two parallel writes to one file both land.
- [ ] **R-WRT-04** (R1) Reads and writes only reach configured destinations (Q62, Q79). `../` and absolute paths are rejected. A symlink anywhere in the path is refused, for reads and writes; files are opened with `O_NOFOLLOW`. GitHub clones use `core.symlinks=false`, and paths git records as links (mode `120000`) are refused (Q82). *Check:* tests with `../`, an absolute path, a symlinked file, a symlinked parent folder, a git-tracked link and an unconfigured folder.
- [x] **R-WRT-05** (R1) Retries: a repeated `save` skips each item still open in the target file (R-WRT-08), whatever its MCP request id and after a restart, and gets a receipt of its own. Each skipped item names the save that wrote it, if that receipt is in the log for that file (Q128). *Check:* a lost reply + retry gives one entry on each kind of source; after the item is ticked or removed, the same save writes it again.
- [ ] **R-WRT-06** (R2) Feedback-loop guard: a write whose text substantially repeats text returned to the same client by `search`/`get_context` in the last hour is refused with a typed `ECHO_OF_RECALL` error, unless the agent passes `confirm_new: true`. *Check:* unit test.
- [x] **R-WRT-07** (R1) Read-only mode (env flag) hides and refuses every write tool. *Check:* tool list and call test.
- [x] **R-WRT-08** (R1) Every `save` skips items whose exact text is already in the target file as an open item (bullet or unticked checkbox, any depth; ticked checkboxes don't count), comparing after NFC and ignoring case, spacing, the bullet or checkbox and a trailing block ID; a repeat within the call keeps the first. Skipped items are listed in the receipt with their heading and line; the other items are written. No override flag (Q83, Q110). *Check:* unit tests with a duplicate under another heading, a ticked duplicate and a repeat in one call.
- [x] **R-WRT-09** (R1) Sync gating (Q93–Q95): until `ob`'s `sync.log` first says `Fully synced`, every call returns "starting: vault syncing". After that Sagwan never waits on sync: a write to an existing file goes ahead during a sync; a missing target file while a sync runs or is stalled gives `SYNC_PENDING` with nothing written. Sync state comes from watching `sync.log`, not polling. *Check:* tests with a scripted `sync.log`.
- [x] **R-WRT-10** (R1) Text check (Q106–Q108, Q176): item text and heading titles outside the allowed grammar are refused with `TEXT_INVALID` (field, reason code, span), never rewritten; then the assembled file is parsed before and after with a CommonMark parser and the write is refused unless the new line is exactly one list item of allowed pieces and nothing else changed. *Check:* unit tests per refused construct (line breaks, images, embeds, HTML, links other than a full `https://` address, shortcut references, fences, `%%`, `^sg-`, other schemes, Dataview and Tasks markers, leading markers, bidi, length) and per context case (reference defined elsewhere, divider, unclosed fence above).

## Writing in the file's format (Q166–Q168)

- [x] **R-FMT-01** (R1) A learned format is used only after the user has approved it on this PC (Q169), and stays until the user asks to learn the file again. *Check:* an unapproved format is never used.
- [x] **R-FMT-02** (R1) Agents see the fields of the file they picked and about three real entries from it, with one instruction to match their style and not their content. No style or length rules (Q170, Q171). *Check:* tool output test.
- [x] **R-FMT-03** (R1) `save` takes the fields, and Sagwan's code writes the entry in its place. A missing required field is refused, naming it; so is every entry once the file is no longer written in its format (Q177). *Check:* unit tests for a list item, a table row and a heading with text.
- [x] **R-FMT-04** (R1) Receipts and undo work for rows and sections as they do for list items. *Check:* save and undo tests on each kind of source.

## GitHub (Q61)

- [x] **R-GH-01** (R1) Each GitHub source is one local clone used for reading and writing. A write commits locally and pushes to the configured branch; if the push is rejected, Sagwan fetches, resets the clone to the remote branch and rebuilds the change on the fresh text (Q122), up to 3 attempts, then fails with `CONFLICT` and leaves the clone clean. *Check:* test against a scratch repo with a commit pushed from elsewhere during a write.
- [x] **R-GH-02** (R1) Writes to the same repository run one at a time. *Check:* concurrency test.
- [x] **R-GH-03** (R1) Commits use a bot author/trailer naming Sagwan and the receipt id. *Check:* inspect a test commit.
- [ ] **R-GH-04** (R1) The clone is pulled on a timer, so changes made on GitHub become readable and searchable. *Check:* a file changed on GitHub shows up in search within the refresh interval.
- [ ] **R-GH-05** (R1) The token is a fine-grained PAT limited to the configured repositories. *Check:* documented in setup; startup warns if a write is attempted on an unconfigured repo.

## Receipts, provenance and undo (Q12, Q17, Q49, Q51, Q55)

- [x] **R-RCP-01** (R1) Every write returns a receipt: id, what changed, where (file › heading, or commit link), time. *Check:* snapshot test of receipt text.
- [x] **R-RCP-02** (R1) Receipts are appended to an append-only JSONL log that is **not** part of the rebuildable index. *Check:* deleting the index keeps all receipts.
- [x] **R-RCP-03** (R1) Each receipt stores the before and after text of the changed region. *Check:* unit test.
- [x] **R-RCP-04** (R1) `undo(receipt_id)` applies the reverse change only if every line the save wrote is unchanged since; otherwise it refuses and points to Obsidian version history (vault) or the commit (GitHub). The undo itself gets a receipt; a second undo returns it (Q129–Q131). *Check:* tests for both cases.
- [x] **R-RCP-05** (R1) Replies to a write say whether it was delivered: `confirmed` (a pushed commit) or `unverified` (a vault). Vault replies add sync health (a warning after 90 s without progress) and a failed merge reported for that file. No reply waits for sync, and none of this is in the logged receipt (Q132–Q135). *Check:* tests with a scripted `sync.log`, including a stopped sync.
- [x] **R-RCP-06** (R1) Each receipt in the JSONL log records the call's duration and its time waiting for a lock (Q96). *Check:* receipt fields test.
- [x] **R-PRV-01** (R1) Every receipt records provenance facts: the OAuth client id or name, or "bearer token"; the agent's own `agent`/`conversation` fields; token id, time and IP. *Check:* receipt fields test for each auth path.
- [x] **R-PRV-02** (R1) Every receipt and index record has `principal` and `space` fields (owner / `personal` for now). *Check:* schema test.
- [x] **R-PRV-03** (R1) Sagwan adds no mark of its own to what it saves; the receipt log ties each text to its save (Q174). *Check:* unit test.
- [ ] **R-PRV-04** (R2) Receipts label provenance with trust levels: *verified* (CIMD client id URL), *claimed* (DCR `client_name`, agent self-report), *observed* (token, time, IP) (Q49). *Check:* receipt label test for each auth path.

## Index and retrieval (Q40, Q45, Q46)

- [ ] **R-IDX-01** (R1) The index is a SQLite file derived only from source files; deleting it and restarting rebuilds it fully. *Check:* rebuild test gives identical search results.
- [ ] **R-IDX-02** (R1) A startup scan compares each file's mtime and hash with the index and re-indexes changed, new and deleted files. *Check:* edit a file while stopped, restart, search finds the new text.
- [ ] **R-IDX-03** (R1) A file watcher re-indexes files changed by anyone (Obsidian Sync, manual edits) within seconds. *Check:* edit a file, search finds it within 5 s.
- [ ] **R-IDX-04** (R1) Files are chunked by heading; each chunk stores path, heading path, frontmatter fields, source. *Check:* unit test.
- [ ] **R-IDX-05** (R1) Keyword search with SQLite FTS5 (BM25). *Check:* unit test.
- [ ] **R-IDX-06** (R2) Vector search with a local embedding model (ONNX via transformers.js on `onnxruntime-node`) stored in `sqlite-vec`; embeddings are only recomputed for changed chunks. *Check:* changed-chunk test; memory use under the container limit.
- [ ] **R-IDX-07** (R2) Results from keyword and vector search are merged with Reciprocal Rank Fusion. *Check:* unit test with fixed rankings.
- [ ] **R-IDX-08** (R2) `[[wikilinks]]` are parsed into an `edges` table; backlinks and one-hop expansion are available. *Check:* unit test.
- [ ] **R-IDX-09** (R1) Search can be filtered by source, status and date, and works across all sources at once. *Check:* filter tests.
- [ ] **R-IDX-10** (R2) Optional cross-encoder reranker, off by default (Q47).
- [ ] **R-IDX-11** (R2) Typed relation lines (`- relation_type [[Target]]`) parsed into typed edges.

## MCP tools (Q57, Q62, Q68, Q79)

Tool descriptions must describe exactly what the code does (no promises of atomicity or "no partial results" unless true). Release 1 has six tools: `save`, `undo`, `read`, `list_items`, `search`, `receipts` (Q91).

- [x] **R-TOOL-01** (R1) `save(file, items[]?, entries[]?, heading?, create_heading?, format?, agent?, conversation?)` is the only tool that adds: `items` to a plain file, `entries` to one with a format (R-FMT-03). `file` is required and must be a destination; items go under `heading` (a list of up to 3 titles, Q102–Q104), or at the end of the file without one. Item text follows R-WRT-10. Its description says to fetch the map first (Q79, Q86, Q114).
- [ ] **R-TOOL-02** (R2) `save` with a note kind creates a new note from `title` and `body` in the right shape (R-MEM-04), in a folder destination (Q89).
- [ ] **R-TOOL-03** (R2) `edit_section(destination, heading, op, content, expected_checksum?)`: append, prepend or replace a section in a configured destination (replace needs the checksum).
- [x] **R-TOOL-04** (R1) `read(file?)`: with a file, its content plus checksum, only inside configured destinations (R-WRT-04). With no file, the map (Q79). Its description tells the agent to fetch the map once per conversation and reuse it. *Check:* the map of a sample destination lists files, heading outlines and formats, and no item text.
- [x] **R-TOOL-05** (R1) `list_items(file, heading?)`: every item in the file, or under a heading and its sub-headings, ticked or not (Q138), plus a warning when sync is unhealthy.
- [ ] **R-TOOL-06** (R1) `search(query, sources?, status?, limit?)`: keyword search with snippets, paths and checksums (hybrid in release 2).
- [ ] **R-TOOL-07** (R2) `get_context()`: preferences, active decisions and current projects, for the start of a chat. Dropped from release 1 until memory management is designed (Q91).
- [ ] **R-TOOL-08** (R2) `links(path)` and `backlinks(path)`.
- [x] **R-TOOL-09** (R1) `undo(receipt_id)` and `receipts(limit?)`: recent writes by every agent, with the agent's name (Q149), the current sync health and, for each saved line, whether it is there or missing (Q135, Q174).
- [x] **R-TOOL-10** (R1) `format` is an enum. A `file` outside the destinations fails with a typed error listing the allowed files, so a model can't write to an invented target (Q79, Q114).
- [x] **R-TOOL-11** (R1) Write tool descriptions say: call only when the user asks to save; if only suspected, ask first (Q13).

## MCP transport

- [x] **R-MCP-01** (R1) Streamable HTTP, stateless (spec 2026-07-28), one endpoint `/mcp`, using the official TypeScript SDK. *Check:* MCP Inspector connects and lists tools.
- [x] **R-MCP-02** (R1) The token is checked on every request (no per-connection auth). *Check:* an expired token fails the next call.

## Auth (Q43, Q48, Q50)

- [x] **R-AUTH-01** (R1) A static bearer token (from env, compared in constant time) works for CLI clients and carries `write` scope. *Check:* Claude Code and Codex connect.
- [x] **R-AUTH-02** (R1) Protected Resource Metadata (RFC 9728) and a 401 with `WWW-Authenticate` pointing to it; tokens are checked for audience (RFC 8707). *Check:* a real Claude login (Q161), and tests.
- [x] **R-AUTH-03** (R1) Embedded authorization server **built on a maintained library** (Q43): RFC 8414 metadata, PKCE S256 required, `iss` in the authorization response (RFC 9207), short-lived access tokens, rotating refresh tokens, signing key separate from the login password. *Check:* auth flow tests.
- [ ] **R-AUTH-04** (R2) Client registration via CIMD (preferred) and DCR (fallback). DCR is lenient: missing fields get defaults, loopback redirect URIs on any port are allowed. *Check:* registration tests from the client matrix.
- [ ] **R-AUTH-05** (R2) The token endpoint accepts form-encoded and JSON bodies; `/register`, `/token` and the metadata endpoints answer CORS preflight. *Check:* tests for both body types and OPTIONS.
- [x] **R-AUTH-06** (R1) A login page with a password (hash in env), where the user also picks `read` or `write` (Q157); **the chosen scope is stored on the grant, not the client's requested scope.** *Check:* a client requesting `read` gets `write` when the user picks write, and vice versa.
- [x] **R-AUTH-07** (R1) Every write tool checks the `write` scope as its first statement. *Check:* a read token calling each write tool is refused.
- [x] **R-AUTH-08** (R1) One canonical public hostname: other hosts are refused, metadata is built from it, and metadata responses are `Cache-Control: no-store`. *Check:* request with another Host header fails.
- [x] **R-AUTH-09** (R1) Structured logging at the auth boundary (Authorization header present or not, host, audience, client id, outcome), with secrets redacted. *Check:* log inspection.
- [x] **R-AUTH-10** (R1) Tested against: claude.ai web, Claude mobile, Claude Code, Codex, MCP Inspector. *Check:* client matrix in the ticket filled in.
- [x] **R-AUTH-12** (R1) One OAuth client, Claude, registered by hand: its id and secret come from env, and its only redirect address is `https://claude.ai/api/mcp/auth_callback` (Q154). *Check:* another client id, secret or redirect address is refused.
- [x] **R-AUTH-13** (R1) The static token works only on the local port, OAuth tokens only on the public one (Q150). *Check:* each token is refused on the other port.
- [ ] **R-AUTH-11** (R2) `propose` scope: writes go to the approval inbox.

## Gemini relay (Q19–Q23, release 2 by Q60)

- [ ] **R-GEM-01** (R2) Google OAuth app in Personal mode (fallback: External, In production), `tasks` scope only; the refresh token comes from env. *Check:* token still works after day 8.
- [ ] **R-GEM-02** (R2) Poll every 60 s: `tasks.list` on all lists, `showCompleted=false`, paged, no `updatedMin`; skip `capture failed:` titles; dedupe on `task.id` via the receipts log. *Check:* unit tests with recorded responses.
- [ ] **R-GEM-03** (R2) Only titles with a capture cue are processed; `route()` maps aliases to a destination, default the personal inbox; `route()` is one swappable function. *Check:* routing unit tests.
- [ ] **R-GEM-04** (R2) Success: task completed, receipt in its notes. Failure: task stays open, title becomes `capture failed: <reason> | <text>`. *Check:* tests.
- [ ] **R-GEM-05** (R2) A Gemini capture skill and an Instructions-for-Gemini rule are documented in the setup docs. *Check:* acceptance gate: ≥9/10 on web and on the Pixel.

## Deploy and operations (Q25, Q29, Q31, Q44, Q63, Q67)

- [x] **R-DEP-01** (R1) One Docker image (Debian-slim, Node LTS) containing Sagwan and `obsidian-headless`. *Check:* builds for amd64 (arm64 with R-DEP-08, Q144).
- [x] **R-DEP-02** (R1) `compose.yaml` with services `app` and `sync` (same image), with memory limits on each. `sync` runs a launcher that starts one `ob sync --continuous --path` per vault in `sagwan.yaml`, restarts a process that dies and prefixes output with the source name (Q99); about 100 MB of limit per vault (1.4). *Check:* `docker compose up` on this PC from a clean checkout.
- [ ] **R-DEP-03** (R2) `npx sagwan init`: asks for the domain, sources and destinations, generates secrets and the signing key, writes `.env` and `sagwan.yaml`, prints the remaining manual steps. *Check:* fresh run produces a working setup.
- [ ] **R-DEP-04** (R1) `/healthz` reports app, index and sync state, including starting and blocked with the reason (Q93); without the token, only the state (Q143). *Check:* curl.
- [ ] **R-DEP-05** (R1) Data volume layout (Q98): `sources/<name>` (vaults and clones), `obsidian-headless/` (`ob` state, including encryption keys: secret), index, receipts log, auth state. Only the index is disposable. *Check:* documented; rebuild test.
- [x] **R-DEP-06** (R1) Headless Sync conflict strategy chosen by test (`merge` vs `conflict`) and set in config. *Check:* phone edit during a write loses neither change.
- [x] **R-DEP-07** (R1) Sagwan writes only inside the configured destinations of the synced vault, even though Headless Sync downloads the whole vault (Q76). *Check:* after a write, `ob` uploads changes only to files under a configured destination.
- [ ] **R-DEP-08** (R2) Compose profiles for other hosts: `caddy` for HTTPS on a VPS with a domain, `cloudflared` for a home server. The image also builds for arm64 (Q144). *Check:* each profile tested on its host.
- [ ] **R-DEP-09** (R1) Public HTTPS on this PC through Tailscale Funnel (`https://<pc>.<tailnet>.ts.net`), run as a background service, documented in the README (Q25). *Check:* Claude reaches `/mcp` at the Funnel URL from outside the PC (Q161).

## Development workflow (Q69, Q70)

- [ ] **R-DEV-01** (R1) A GitHub Actions workflow runs tests, type check, lint and `node scripts/check-coverage.mjs` on every pull request to `main`. *Check:* a PR with a failing test shows a red check.

## Documentation and project

- [ ] **R-DOC-01** (R1) README: what Sagwan is, setup on a Linux PC with Docker and Tailscale Funnel, moving to another machine, connecting each release 1 client, configuration reference. *Check:* a fresh setup by following only the README.
- [ ] **R-DOC-02** (R2) `LICENSE` with AGPL-3.0 before the repo goes public, if it does (Q58). *Check:* file present.
- [ ] **R-DOC-03** (R1) Tool descriptions and the README make no claim the code does not meet. *Check:* review before release.

## Release 2 only

- [ ] **R-R2-01** (R2) Approval inbox: writes with `propose` scope are staged; the user approves or rejects them.
- [ ] **R-R2-02** (R2) ChatGPT `search`/`fetch` tools in the shape ChatGPT Deep Research expects.
- [ ] **R-R2-03** (R2) Guided MCP prompts: memory review, daily reconciliation.
