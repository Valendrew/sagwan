# Decisions

The record of *why* Sagwan is built the way it is. One line per decision, grouped by topic (made 2–3 Dec 2026). Later decisions can supersede earlier ones; the superseded line stays so the history is readable.

**Rules for agents:** decisions belong to the user. Don't change a decided item without asking. When a new decision is made, add it here with the next number. Ask questions as numbered items with a recommended answer; "yes" accepts the recommendation.

Status: ✅ decided · ↪ superseded (see the newer item) · ❓ open

## What Sagwan is

| # | Decision | Status |
|---|---|---|
| Q38 | Sagwan is a **cross-agent memory layer over sources the user owns**, where every write is accountable (receipts, provenance). Capturing tasks is its first feature. | ✅ |
| Q39 | Memory types in release 1: tasks and backlog items, decisions, facts and preferences, project notes and ideas. **No automatic session summaries.** | ↪ Q89, Q92 for release 1 kinds |
| Q40 | **Markdown files are the source of truth.** The SQLite index is derived from them and can be deleted and rebuilt at any time. | ✅ |
| Q41 | Memory entries are **append-only and dated**. A change is a new entry; the old one gets a small checksum-guarded `superseded` marker (release 2, Q81). Section replacement is allowed only with a checksum guard and a receipt. **No LLM rewriting.** | ✅ |
| Q2 | The server is deterministic and has **no LLM**. The calling agent does the understanding (it is the "extractor"). Marking tasks done is done by the user for now. | ✅ |
| Q13 | Writes happen **only on explicit request**, with flexible wording ("capture", "save this", "add to my backlog"…), enforced by tool descriptions and the client's approval setting. If the agent only suspects something is worth saving, it asks first. | ✅ |
| Q54 | File shapes: **checkbox lines** for tasks; **dated log notes** for facts and preferences; **entity notes with frontmatter** for decisions and projects. | ↪ Q79 for the line format |
| Q35 | Sagwan is the user's own project. No contributing to Vault Cortex; ideas are taken from other projects. | ✅ |
| Q36 | No benchmark or evaluation for now (postponed). | ✅ |
| Q32 | No public demo corpus. Setup instructions go in the README and docs. | ✅ |
| Q33, Q65 | Full-time; build as fast as possible. | ✅ |
| Q34 | The user is the author and implementer: they design, read and direct; agents write code. | ✅ |
| Q58 | Priority: **(a) a personal tool working soon**, then (b) learning. Going public is not part of release 1; it is decided after release 1 works. | ✅ |
| Q59 | The repository contains **only what this architecture needs**. No CV, career or job-search material. | ✅ |
| Q60 | **Release 1 is cut down** to: capture and remember tools, receipts with undo, bearer token, OAuth through a maintained library, keyword search (FTS5), `get_context`. Moved to release 2: vector search, the link graph, the echo guard, provenance trust levels, the `init` wizard, the home profile, the Gemini relay. | ✅ (`get_context`: ↪ Q91) |
| Q64 | No trial of Vault Cortex as a stand-in for recall. | ✅ |
| Name | The project is called **Sagwan** (사관, the Joseon court historians who recorded everything, append-only). | ✅ |

## Architecture

| # | Decision | Status |
|---|---|---|
| Q1 | Writes are **synchronous**: done inside the tool call, result returned in the same reply. No queue, no status polling. | ✅ |
| Q7 | **One MCP endpoint** (Streamable HTTP, stateless, spec 2026-07-28). No REST API. | ✅ |
| Q14 | **One core, several entry points**: one internal write pipeline; the MCP server and the Gemini relay are thin callers of it. | ✅ |
| Q10 | Tools generated from config; the destination is an enum, so the model can't invent a path. Extended by the R1 tool surface in REQUIREMENTS.md. | ↪ Q79 for targets |
| Q62 | Tool scope: `read` (and later `edit_section`) only reach **configured destinations and folders**, not any vault path. `edit_section` is release 2. `add_items` stays the one tool for tasks; `remember` handles every other kind. | ↪ Q68 for the write tools |
| Q68 | **One write tool, `save`**, replacing `add_items` and `remember`. The kind says what an entry is. Line kinds (`task`, `idea`, `fact`, `preference`) take `items[]` and go to the kind's default destination in `sagwan.yaml`, unless the agent names a destination. Note kinds (`decision`, `project`, `note`) take `title` + `body` and become a new note. | ↪ Q79 for where line kinds go · kinds in release 1: ↪ Q114 |
| Q57 | Release 1 tools: `save`, `undo`, `read`, `list_items`, `search`, `get_context`, `receipts` (seven). | ↪ Q91 (six tools) |
| Q26 | If the target heading is missing, Sagwan **creates it at the end of the file**, writes there, and says so in the receipt. | ↪ Q79 |
| Q27 | Line format: release 1 writes a **plain bullet** `- {text}` (plus the receipt marker). Release 2: when a destination is added, Sagwan reads the file and **proposes a template** matching its style (checkbox, bullet, numbering, date prefix, tags); the user confirms or edits it. A hand-written template in `sagwan.yaml` stays possible. | ↪ Q79 for release 1 formats |
| Q4 | GitHub writes are **direct commits** through the contents API, using the file's `sha` as an optimistic lock, retried up to 3 times. No PRs. | ↪ Q61 |
| Q61 | GitHub sources use **one local clone per repository** for both reading and writing: commit locally, push; if the push is rejected, `pull --rebase`, re-apply and retry up to 3 times. Direct commits to the configured branch, no PRs. | ✅ |
| Q5 | The vault stays on **Obsidian Sync** (already paid). No git for the vault. | ✅ |
| Q12 | The **tool result is the receipt**. Every call is also appended to a JSONL log (audit trail, idempotency). | ✅ |
| Q17 | Sync health (`sync: ok / pending / stalled`) is included in every receipt. No separate monitoring stack. | ✅ |
| Q18 | The host is rebuildable from Compose + config. The vault is backed up by Obsidian Sync, repos by git. | ✅ |
| Q55 | **Undo**: each receipt stores the before and after text of what it changed. `undo` applies the reverse change only if the text is unchanged; otherwise it refuses and points to Obsidian's version history. | ✅ |
| Q52 | A separate git repository shadowing the vault for undo: **rejected** (duplication). | ✅ (no) |
| Q46 | **Lightweight knowledge graph**: `[[wikilinks]]` parsed into an `edges` table (backlinks, "linked to X", one-hop expansion); typed relation lines later. Moved to release 2 by Q60. | ✅ (R2) |
| Q47 | **Reranker**: optional, off by default, release 2. | ✅ (R2) |
| Q49 | **Provenance trust levels** on every receipt: *verified* (CIMD client id URL), *claimed* (DCR `client_name` or agent self-report), *observed* (token, time, IP). Release 1 records the plain facts (client id or name, agent self-report, token id, time); the trust labels come in release 2 (Q60). | ✅ (R2) |
| Q51 | Every record carries `principal` (who) and `space` (which collection), fixed to the owner and `personal` for now, so multi-user later needs no migration. | ✅ |
| Q37 | Provenance on every write (bot author on commits, marker on vault entries). | ✅ |
| Q63 | Obsidian Headless Sync uses **selective sync**: only the folders Sagwan reads or writes are on the server. If the vault uses end-to-end encryption, its password is stored on the server (accepted). | ↪ Q76 for which folders sync |
| Q76 | The Headless Sync CLI (`ob` 0.0.14) can only **exclude** folders (`--excluded-folders`); it cannot select folders, and notes at the vault root cannot be excluded. Release 1: Headless Sync on this PC **syncs the whole vault**; Sagwan writes only to the destinations in `sagwan.yaml` (Q62), `Sagwan-test/` for now. Later setup (the `init` wizard, R2.8) offers both: an **exclude list** of root folders, with a warning that a new root folder syncs until it is added, and the **list of folders and notes Sagwan tracks**. | ✅ |
| Q77 | Headless Sync conflict strategy is **`merge`** (R-DEP-06). Tested on 3 Dec 2026 with a phone edit during a paused server write: `merge` kept both lines in the same note (plus a stray blank line); `conflict` kept the phone's version and moved the server's line into a "Conflicted copy" file, which would break receipts and undo. Sagwan appends whole lines, so text-level merges rarely touch the same line; 2.8 checks that a written line survives the sync. | ✅ |
| Q79 | **The calling agent chooses where a line goes; Sagwan resolves it deterministically.** `sagwan.yaml` lists only destinations (folders or files inside a source, with the kinds each accepts) and a default file per kind: no headings, aliases or templates. Flow: (1) the agent calls `read` with no path once per conversation and gets the **map** (files, heading outline, each section's item format, no item text), parsed from the files on demand, so nothing goes stale; (2) it reads a file only if it needs more context; (3) it calls `save` with `file`, a heading path (`Work/Sagwan`) and `format`; (4) Sagwan matches the heading path **exactly** (case and spacing ignored, no fuzzy matching). A duplicated heading: the first match is used and the receipt warns. No match: `HEADING_NOT_FOUND` with the file's real outline, so the agent retries without calling the map again. `create_heading: true` creates every missing part of the path like `mkdir -p`, and the receipt lists each created heading. No heading: items go at the end of the file; no file: the kind's default file. Line kinds never create files. `format` is `bullet` (`- text`) or `checkbox` (`- [ ] text`) in any section; omitted, it copies the item directly above, else `bullet`. Per-destination hints are **not** in release 1; they come in release 2 as writing guidelines. | ✅ (defaults: ↪ Q86; folders: ↪ Q85; heading path: ↪ Q102, Q103) |
| Q80 | The content checksum is **SHA-256 of the whole file**, written `sha256:<hex>`. | ✅ |
| Q81 | Lines written by Sagwan end with the block ID **`^sg-<ulid>`** (ULID in lowercase), which is also the receipt id; undo, the sync check and provenance use it. **Superseding moves to release 2**: deciding which entry a new one replaces needs a recall step on every save, and keyword matching misses most contradictions; it comes with vector search (and an LLM-side judgement by the agent). | ✅ |
| Q82 | **Symlinks are refused** anywhere in a path (every component, not only the last), for reads and writes, in every source. Files are opened with `O_NOFOLLOW`; vault writes go to a temp file and are renamed (a rename replaces a link, never follows it). GitHub clones use `core.symlinks=false`, and paths git records as links (mode `120000`) are refused, so a committed link can neither escape the clone nor be rewritten. The remaining race (a parent folder swapped during a write) is accepted: Node has no `openat2`, git pulls run under the per-repo lock, and the container mounts only its volumes. | ✅ |
| Q83 | Every `save` of a line kind checks the **whole target file for exact duplicates** (same text after ignoring case, spacing, the bullet or checkbox and the `^sg-` marker). A duplicate is skipped and listed in the receipt; the other items are written. **No override flag**: if a duplicate ever needs writing, the rule is revisited (section-only, or whole file keyed by section). Near-duplicates need vectors (release 2). | ✅ |
| Q85 | Release 1 destinations are **single `.md` files** listed in `sagwan.yaml` with the kinds each accepts. **Folders** (and whether subfolders count) come later, after a separate discussion. | ✅ |
| Q86 | **No defaults.** `file` is a required `save` parameter; `heading` is optional (without it, items go at the end of the file). The map is the expected first call (its description says so). Sagwan cannot check the agent fetched it, but a wrong `file` fails with the list of allowed files, so skipping the map costs a retry, never a wrong write. First save of a conversation: 2 calls; later saves: 1. | ✅ |
| Q87 | A configured file **missing on disk** is never created by Sagwan. Startup logs the missing files. Once sync has settled, a missing file puts Sagwan in a **blocked** state: every call fails with the reason, GitHub calls too. The user fixes it outside MCP (creates the file in Obsidian, or removes the entry from `sagwan.yaml`); Sagwan watches both and unblocks without a restart. | ✅ (several vaults: Q100) |
| Q88 | The same file listed twice in `sagwan.yaml`: **identical entries are merged** with a warning naming both lines; entries with **different kinds are refused** at startup. A file accepting the kinds of two entries is avoided. | ✅ · kinds clause: ↪ Q114 |
| Q102 | The heading path is a **list of titles** (`["Work", "CI/CD"]`), not a `/`-separated string, because titles can contain `/`. Receipts show it as `Work › CI/CD`. | ✅ |
| Q103 | A heading path always **starts at a top-level heading** of the file; each part is a direct child of the previous one. Every heading has exactly one path, the map shows it, and the agent copies it. No suffix matching. | ✅ |
| Q104 | A path has **at most 3 parts**; a 4th is refused with `HEADING_TOO_DEEP`. Heading levels follow the file: a created child is one level below its parent; a created top-level heading takes the level of the file's last top-level heading, or `##` in a file with no headings (Obsidian shows the file name as the title). Deeper headings that already exist stay content of their section; the map shows 3 levels. | ✅ |
| Q105 | Release 1 builds **append only**. Prepend and replace (with `expected_checksum`) come with the `edit_section` tool in release 2 (R-TOOL-03). The checksum still ships, because `read` returns it. | ✅ |
| Q106 | **Item text and heading titles are checked, never rewritten**: anything outside the allowed grammar is refused with `TEXT_INVALID` (field, stable reason code, offending span) and nothing is written. Allowed: plain text with at least one letter or digit, `**bold**`, `*italic*`, `==highlight==`, `#tags`, `[[wikilinks]]` without aliases (`[[Note]]`, `[[Note#Heading]]`, `[[Note#^block]]`), visible `http(s)://`, `www.` and email autolinks. Refused: any other `[` or `]`, `![`, `<`, backticks, `%%`, `^sg-`, other URL schemes, a leading list, heading or quote marker, line breaks, control and bidi characters, more than 500 code points. Outer spaces are trimmed, the only change Sagwan makes. Titles also may not start with `#` or end with a closing ` #` sequence (`Learn C#` is fine). Why: a prompt-injected agent could otherwise add remote images (zero-click exfiltration), links with hidden targets, code that runs on view (Dataview JS), fake headings or `^sg-` markers, or text that hides the rest of a note. What stays: a visible URL can still carry data if clicked; a plausible wrong item is for receipts and undo. Content read back from notes is untrusted data whatever this check does. | ✅ |
| Q107 | After assembling a write, Sagwan **parses the file before and after with a CommonMark parser** (`mdast-util-from-markdown` with GFM) and refuses the write unless the new line is exactly one list item made of allowed pieces and the outline and link definitions are otherwise unchanged. This catches meaning the line picks up from its place (a `[docs]` reference defined elsewhere, a line read as a divider, an unclosed fence or HTML block above). Obsidian-only syntax stays in Sagwan's own grammar (Q106). | ✅ |
| Q108 | Task-plugin metadata is refused in item text even though the user doesn't use the Tasks or Dataview plugins (a vault may gain them later): Dataview inline fields (`key:: value`) and Tasks' date, priority and recurrence emoji. Typed fields for them come in release 2. | ✅ |
| Q109 | `save` takes **several items in one call** (one lock, one write, one receipt; undo removes them together). Each line gets its own block ID, the receipt id plus its position: **`^sg-<ulid>-1`**, `^sg-<ulid>-2`, so block IDs stay unique in the note and a line still leads straight to its receipt. | ✅ |
| Q110 | The duplicate check (Q83) **ignores ticked checkboxes**: a done `- [x] Buy milk` doesn't block a new "Buy milk" (rent, groceries). Open checkboxes and bullets count, at any depth, ordered ones too; a repeat within one call keeps the first. Compared after NFC, ignoring case, spacing, the bullet or checkbox and a trailing block ID (Sagwan's or any other); formatting counts (`**Buy** milk` is not `Buy milk`). | ✅ |
| Q111 | ULIDs come from the **`ulid` package** (the spec's reference implementation, no dependencies), through its monotonic factory, lowercased. Its handling of the edge cases (secure random source, carry across all 80 random bits, overflow throws, a clock going back keeps the last time) is checked in tests. | ✅ |
| Q112 | Superseded before it was decided: whether `task` and `idea` lines differ. See Q114. | ↪ Q114 |
| Q113 | R-PRV-03 drops "notes carry it in `source:` frontmatter": note kinds are release 2 (Q89, R2.15). | ✅ |
| Q114 | **No kinds in release 1.** With the agent choosing `format` (and the item-above default, Q79), a kind would only rename the format and add a filing guard that file names already give. `save` has no `kind`, destinations have no `kinds`, and `KIND_NOT_ACCEPTED` is gone. Kinds return in release 2, where they change the shape of what is written (notes with frontmatter, facts and preferences). | ✅ |
| Q115 | Vault writes stage the new text in **`$SAGWAN_DATA_DIR/tmp/`**, outside every vault (`ob` watches the whole vault, Q76, so it never sees or uploads a half-written temp file, R-DEP-07) and on the same filesystem, so the rename is atomic. Startup checks that `tmp/` and each vault are on the same device and refuses to start otherwise; there is no fallback to a non-atomic copy. | ✅ |
| Q116 | The per-file lock is **in the Sagwan process**: one queue per file, keyed by its real path. One Sagwan process writes; `ob` and the phone ignore any lock (Linux has no mandatory locks), so a lockfile would only add stale-lock handling and a `.lock` file in or next to the vault. The lock serialises Sagwan's own writes (R-WRT-03); changes from `ob` are Q117's job. The writer reports how long it waited (Q96). | ✅ |
| Q117 | A vault write replaces the note only if the bytes Sagwan reads again, by name with `O_NOFOLLOW` just before the rename, **equal the bytes the new text was built from**. Otherwise it rebuilds from the current note (3 attempts, same block IDs), then returns `CONFLICT` with nothing written. **Guarantee:** Sagwan never overwrites a change already on disk before that final read. **Accepted risk:** a change `ob` publishes between that read and the rename is lost locally and uploaded; it can be recovered from Obsidian Sync version history and is not detected automatically (2.8 checks only Sagwan's own line). Ticket 2.4 records how the pinned `ob` writes downloaded notes; if it writes in place, a quiet-period check (no change to the note in the last ~2 s, no download of it in progress) comes before any move to one-shot sync, since a partly written note could otherwise be replaced as a whole. | ✅ |
| Q118 | The temp file is **fsynced before the rename and the folder after it**, so a power cut leaves the old note or the new one, never an empty one. The new file keeps the note's permission bits. The writer never creates a missing note (Q87). | ✅ |
| Q119 | **Quiet period before a vault write.** The 2.4 trace of `ob` 0.0.14 showed it writes a downloaded note **in place**: open with `O_TRUNC` (the note is empty from here), one `write` 1.1 ms later, close; same inode, no temp file, no read first. So, under the lock, Sagwan waits until a note has been **left alone by others for 2 s** before building a write: if its modification time is newer, Sagwan waits out the rest and reads again. A wait counts as one of the 3 attempts (Q117). Sagwan's own last version of each note (inode, size, modification and change times) doesn't count, so back-to-back saves don't wait. A mid-download read therefore always waits instead of building on an empty or partial note. 2.8 adds the `sync.log` half: no download of that note in progress. A wait of at most 2 s per attempt is not "waiting on sync" in the sense of Q95. | ✅ |
| Q120 | **The GitHub token reaches git only through a credential helper set in git's environment** (`GIT_CONFIG_COUNT`/`KEY`/`VALUE`), which reads `SAGWAN_GITHUB_TOKEN` from the environment when GitHub asks. The token is never in the remote URL, `.git/config`, a command line (`ps`) or a git error message. Git runs isolated from the PC's own git config (`GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_NOSYSTEM=1`) and never prompts (`GIT_TERMINAL_PROMPT=0`). Any git output that reaches an error is scrubbed of the token anyway. | ✅ |
| Q121 | Commits are made by **`Sagwan <sagwan@noreply.invalid>`** as author and committer (an address that can't be anyone's, so GitHub links it to no account). Subject `sagwan: save <n> item(s) to <file> (<heading path>)`, trailer `Sagwan-Receipt: <ulid>`; 2.6 adds the client. Signing is off and hooks never run (`core.hooksPath=/dev/null`, `--no-verify`), so a hook committed to a repository can't run on the host. | ✅ |
| Q122 | A rejected push is retried by **rebuilding, not rebasing**: fetch, hard-reset the clone to `origin/<branch>`, run the change again on the fresh text with the same block IDs (duplicate check and heading lookup included), commit, push. Up to 3 attempts, then `CONFLICT` with the clone reset to `origin/<branch>`. A rebase could stop half-way on a conflict; a rebuild can't conflict and leaves the clone clean by construction. Same shape as Q117 for the vault. R-GH-01 updated. | ✅ |
| Q123 | **Clones are refreshed at startup, not before each write.** Startup clones a missing repository (single branch, `core.symlinks=false`); an existing clone must have the configured remote, then is fetched, hard-reset to `origin/<branch>` and cleaned (`clean -ffdx`), so a crash mid-write leaves nothing (an unpushed commit never had a receipt). A write builds on the local clone and lets a rejected push trigger the rebuild (Q122): no network round trip per save, one extra attempt when the clone is stale. A result that never reaches the push (nothing to write, or a refusal) is confirmed on a refreshed clone first (Q128). The timer pull is R-GH-04 (4.4). | ✅ |
| Q124 | The receipt log is **one JSONL file per month**, `$SAGWAN_DATA_DIR/receipts/<yyyy-mm>.jsonl`, outside every source (never synced or committed; not part of the index, R-RCP-02). The month comes from the receipt id: a ULID carries its creation time, so finding a receipt reads one file. Rotation splits, never deletes: undo and the audit trail need old receipts (compression or retention may come later). One line per receipt, appended and fsynced **after** the write succeeds; if the append fails, the call returns an error naming the receipt id, never a silent success. A crash in that gap leaves lines with no receipt; their block IDs still find them. | ✅ |
| Q125 | A receipt stores **only the changed region**, not the whole file: the lines before and after the change (found by trimming the lines the file kept at both ends), the line where it starts, the lines written with their block IDs, the headings created, and the `sha256:` checksum of the whole file before and after. Undo (2.7) finds the region by its block IDs, so later edits elsewhere in the note don't block it, and the log never becomes a second copy of the notes outside the vault. For GitHub the receipt also links the commit, which holds the full change. | ✅ |
| Q126 | **Provenance facts** in every receipt: `auth` (`bearer` now; OAuth in step 3), `tokenId` (first 12 hex characters of the token's SHA-256, never the token), `client` (the name the MCP client gives), the agent's own `agent` and `conversation` (stored as given, unverified, at most 200 characters, control and bidi characters removed), `ip` as Sagwan sees it (behind Tailscale Funnel it may be the proxy: recorded, not relied on) and the time in UTC. GitHub commits add a `Sagwan-Client:` trailer; conversation and IP never go into a commit. | ✅ |
| Q127 | **The tool result is the logged receipt** as structured data, plus a short text for the model: what was saved where (`vault:Sagwan-test/Tasks.md › Work › CI`), the receipt id, headings created, duplicates skipped with their line, the commit link for GitHub, and the sync state (`not checked yet` until 2.8). Built and snapshot-tested in 2.6; wired into the tools in 2.9. | ✅ |
| Q128 | **Retries rely on the file, not on request ids.** Every `save` skips items already open in the target file (Q83, Q110), including after a restart. There is **no request-id cache**: MCP clients number requests from 0, so a resend and a new save can look identical, and a wrong guess silently loses a save (without it the worst case is a visible duplicate that can be undone). Each skipped item names the save that wrote it, if its receipt is in the log for that file; undoing that receipt removes everything that save wrote, and the reply says so. Save and undo on the same file (vault) or repository (GitHub) run one at a time until the receipt is logged. On GitHub, a result that would write nothing or be refused is checked once more on a refreshed copy (a successful push already proves the copy was current, so Q123 stands). A push with an unknown outcome says so, with its receipt id. If an item was ticked, edited, deleted, undone or reworded, a retry can write it again. | ✅ |
| Q129 | **Undo needs every line the save wrote, exactly as written**, found by its block ID: edits elsewhere and moved lines don't block it; one line edited, ticked or deleted refuses the whole receipt, so later work is never lost. | ✅ |
| Q130 | Undo removes a **heading the save created** only if it is empty afterwards; otherwise it stays and the undo's receipt says so. | ✅ |
| Q131 | A **second undo** writes nothing and returns the first undo's receipt, so retries are safe. **Undoing an undo is refused**: save the item again. | ✅ |
| Q89 | **Note kinds** (`decision`, `project`, `note`) are **postponed**: they need folders, file naming and frontmatter, and the first demo doesn't use them. | ✅ |
| Q91 | **`get_context` is dropped from release 1.** It would make Sagwan a second memory next to each agent's own, before memory management is designed. Release 1 has six tools: `save`, `undo`, `read`, `list_items`, `search`, `receipts`. | ✅ |
| Q92 | Release 1 line kinds are **`task` and `idea` only**. `fact` and `preference` wait for the memory design. A wanted change ("move from npm to pnpm") is saved as a **task** in that project's open-work file; the agent working in that repository reads the file itself, outside MCP. | ↪ Q114 (no kinds in release 1) |
| Q93 | While Sagwan is **starting** (first sync not settled) or **blocked** (Q87), `/mcp` still answers, and every call returns an error with the reason ("vault still syncing", "blocked: `X.md` is missing; create it or remove it from `sagwan.yaml`"). `/healthz` shows the same. | ✅ |
| Q94 | If Obsidian can't be reached at startup, the first sync never settles and Sagwan stays in the starting state, GitHub included: **no sync, no Sagwan** (release 1). | ✅ (several vaults: Q100) |
| Q95 | After startup, Sagwan **never waits on sync**. Sync state is read by watching `ob`'s `sync.log` (inotify, no polling; `ob` has no API). A write to a file that exists goes ahead during a sync (`merge`, Q77; 2.8 checks the line survived). A target file **missing while a sync runs** is refused at once with `SYNC_PENDING`, nothing written; retrying is the agent's job. Missing while sync is idle: blocked (Q87). Concurrent writes are serialised by the per-file lock (vault) and per-repo lock (GitHub); no batching across calls, so receipts and undo stay one per call. | ✅ |
| Q96 | Each receipt in the JSONL log records **how long the call took** and how long it waited for a lock. After the demo, the numbers decide whether a limit (for example a `BUSY` error) is needed. | ✅ |
| Q97 | **Several vaults and several GitHub repositories** are supported from release 1. Sources are named, with no meaning attached to the names (no "personal"/"work"). Unit tests cover several sources with temp folders and scripted `sync.log` files; real use with several vaults is **experimental**: not tested by the user (one vault), documented for others to try. | ✅ |
| Q98 | **One layout for every source:** a vault or a clone lives in `$SAGWAN_DATA_DIR/sources/<source name>`; `ob`'s own state (login, per-vault `sync.log`, `state.db`, `config.json` with the encryption key) lives in `$SAGWAN_DATA_DIR/obsidian-headless/`. The only host path is `SAGWAN_DATA_DIR` in `.env`. `SAGWAN_VAULT_DIR` is removed. | ✅ |
| Q99 | **One `sync` service** runs one `ob sync --continuous --path <folder>` per vault, started by a small launcher that reads `sagwan.yaml`, restarts a process that dies and prefixes each line of output with the source name. Adding a vault never touches Compose. `ob` 0.0.14 supports this: it keeps one `sync/<vault id>/` folder per vault, each `config.json` stores its `vaultPath`, and `ob sync --path` picks the vault by folder, so Sagwan finds each vault's `sync.log` by matching `vaultPath`. | ✅ |
| Q100 | With several sources the stop stays **all-or-nothing**: any vault still syncing at startup (Q94) or missing a file (Q87) stops every call, GitHub included. The service is either consistent or stopped. | ✅ |
| Q101 | **One Obsidian account and one GitHub token** in release 1 (`OBSIDIAN_AUTH_TOKEN`, `SAGWAN_GITHUB_TOKEN`). Several accounts later: an optional `account` on each source, a token variable per account and an `ob` config folder per account. | ✅ |

## Features adopted from other projects (Q45)

| Feature | From | Release |
|---|---|---|
| Edits by heading: append and prepend (internal); `edit_section` tool with replace | Vault Cortex, Basic Memory | 1 internal · tool 2 (Q62) |
| Checksum-guarded edits with typed errors | Basic Memory | 1 |
| Atomic writes and per-file locks | Vault Cortex | 1 |
| Dated memory entries, `superseded` / `valid_until` in frontmatter | Vault Cortex, Graphiti | 1 |
| Provenance on every write | gap in the market | 1 |
| Receipts with undo (see Q55) | gap; Basic Memory's top request | 1 |
| Keyword search (FTS5, BM25) | Vault Cortex | 1 |
| Vector search + rank fusion (hybrid) | Vault Cortex | 2 (Q60) |
| `get_context` tool (who I am, current projects, active decisions) | Supermemory, Vault Cortex | 1 |
| Multiple sources (vault + GitHub repos) with search across all | gap | 1 |
| Feedback-loop guard: recalled text is never re-saved as new memory | mem0 lesson (#4573) | 2 (Q60) |
| Read-only mode | Vault Cortex | 1 |
| Wikilink edges and backlinks (Q46) | Vault Cortex | 2 (Q60) |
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
| Q3 | Support every client the user uses: Claude (web, desktop, mobile), Claude Code, Codex, Gemini. Release 1 covers Claude, Claude Code and Codex; Gemini comes in release 2 (Q60). | ✅ |
| Q9 | ChatGPT and Gemini left out of v1. | ↪ Q3/Q9 c): Gemini supported via relay. ChatGPT: developer mode may allow write tools on Plus ([docs](https://developers.openai.com/api/docs/guides/developer-mode)); unconfirmed, so it is only *tried* in the client matrix (release 1, step 3); adapter in release 2 |
| Q19 | Gemini: a capture skill (with Instructions for Gemini as backup) creates a Google Task; the relay keeps only titles with a capture cue and routes by aliases. Swapping `route()` for a small LLM call is allowed if routing proves unreliable (a few cents a month). | ✅ (R2) |
| Q20 | Gemini receipts: success = task completed with the receipt in its notes; failure = task stays open, title becomes `capture failed: <reason> \| <text>`. | ✅ (R2) |
| Q21 | Google OAuth app in Personal mode, `tasks` scope only. Fallback: External → "In production" (never "Testing": tokens expire in 7 days). | ✅ (R2) |
| Q22 | Poll every 60 s: `showCompleted=false`, paged, no `updatedMin`; skip `capture failed:` titles; dedupe on `task.id`. | ✅ (R2) |
| Q23 | Gemini acceptance gate: 10 captures on web and 10 on the Pixel, at least 9/10 each, before relying on it. | ✅ (R2) |

## Auth

| # | Decision | Status |
|---|---|---|
| Q8 | One static secret header. | ↪ Q43 |
| Q24 | Secret in the URL path for Claude; no per-client secrets, limits or rotation. | ↪ Q43, Q48 (secret URL never used) |
| Q43 | **OAuth 2.1 built into the server** (CIMD + DCR, a login page with a password), plus a **bearer token for the CLIs**. Built on a **maintained library** (the MCP SDK's auth helpers or `oidc-provider`), not written from the RFCs (Q60). | ✅ |
| Q48 | Staging: **step 2** works without claude.ai (Claude Code and Codex with the bearer token). **Step 3** adds OAuth, tested against several clients, and only then is claude.ai connected. | ✅ |
| Q50 | The consent page lets the user choose the scope: `read` or `write` (release 1); `propose` in release 2. The scope comes from the consent page, never from the client's request. | ✅ |

## Stack, hosting and deploy

| # | Decision | Status |
|---|---|---|
| Q15, Q31a | **TypeScript only**, Node LTS. One language for all code; Obsidian Headless Sync is itself a Node package. | ✅ |
| — | Base image Debian-slim, not Alpine. Embeddings (release 2) run locally with **`onnxruntime-node`** through transformers.js; WASM only as a fallback. | ✅ |
| Q31b | **One repository**. One Docker image used by two Compose services (`app`, `sync`); Caddy only on a VPS later (Q25). | ✅ |
| Q31c | Private until release 1 works; going public is decided then (Q58). Licence **AGPL** if it goes public. | ✅ |
| Q6, Q16 | Raspberry Pi 3B with systemd. | ↪ Q42, Q44 |
| Q42 | Main host: a **Hetzner 4 GB VPS** (CAX11 or CX23). The same image runs on a home Pi 5 or mini-PC. | ↪ Q29/Q67 for release 1 |
| Q29, Q67 | Release 1 is **self-hosted on this PC** in Docker; the agent runs commands here with the user's approval per command. Later the same image moves to an always-on machine with only configuration changes. Obsidian desktop is removed from this PC, so **Headless Sync is the only Obsidian here**, for the test vault and later the real vault. | ✅ |
| Q25 | Public HTTPS through **Tailscale Funnel** (`https://<pc>.<tailnet>.ts.net`): free, no domain, no certificates to manage. No Caddy on this PC. Switching to a bought domain later means a new `SAGWAN_PUBLIC_URL`, re-adding the Claude connector and logging in again (about 10 minutes). | ✅ |
| Q30 | A **separate test vault** until step 5, then the real vault after a backup. A committed `.env.example` lists every secret; each is asked for only when its step needs it. | ↪ Q74 for the test vault |
| Q74 | The Obsidian plan allows **one remote vault**, so there is no separate test vault: Headless Sync on this PC connects to the **real vault** with selective sync limited to **one test folder**, until step 5 widens the folder list. A folder outside the list must never appear on this PC (R-DEP-07). | ✅ |
| Q44 | One-click deploy = **Docker Compose + `npx sagwan init`** on any Linux home server or VPS. No Railway or Render templates. Release 1 ships Compose with a hand-written `.env`; the `init` wizard and the home (`cloudflared`) profile are release 2 (Q60). | ✅ |
| Q28 | Pi pulls a `dist/` release branch. | ↪ Q31b, Q44 |
| Q78 | `sagwan.yaml` is parsed with the **`yaml`** library (it keeps source positions, so errors can name the line; types built in; no dependencies) and validated with **`zod`** (already used by the MCP SDK for tool inputs, so config and tools share one validator; errors give the field path). | ✅ |
| Q84 | The vault folder comes from `SAGWAN_VAULT_DIR` in `.env`, not from `sagwan.yaml`: host paths stay in `.env`, so `sagwan.yaml` is the same on every machine. | ↪ Q98 |

## Process

| # | Decision | Status |
|---|---|---|
| Q53 | Learning routine (cards, hand-written functions, learning log): **rejected** as overhead. Instead, agents explain the *why* and *what* during design, and [reading-list.md](reading-list.md) is the reference. | ✅ |
| Q56 | Work is tracked in the repo: [REQUIREMENTS.md](REQUIREMENTS.md) (IDs), this file, [TICKETS.md](TICKETS.md) (tickets linked to requirement IDs), and `AGENTS.md`/`CLAUDE.md`. The coverage check runs before each step. No GitHub Issues for now. | ✅ |
| Q69 | **Trunk-based development**: `main` always works; one short-lived branch and one PR per ticket (`t/2.5-github-writer`); **squash merge**; branch deleted after merge; unfinished work lands switched off. Agents open PRs and **never merge**; the user merges on GitHub or in VS Code. A PR lists the ticket, the requirement IDs and how it was tested. | ✅ |
| Q70 | A **private GitHub repo** is `origin`. GitHub Actions runs tests, type check, lint and the coverage check on every PR; the user makes that check required for `main`. | ↪ Q75 for the required check |
| Q75 | GitHub Free does not enforce rulesets on private repositories, so the CI check is **not a merge lock**: CI runs on every PR and the user **merges only green PRs**. The `main` ruleset (PR required, squash only, linear history, status check `check`) stays saved and takes effect if the repo goes public or moves to GitHub Pro. | ✅ |
| Q71 | Lint and format with **ESLint (typescript-eslint, type-aware rules) + Prettier**, not Biome: the type-aware rules (floating promises, misused promises) catch the bugs most likely in an async I/O server. | ✅ |
| Q72 | **Node 24** (active LTS), pinned by `.nvmrc` and `engines: ">=24"`; CI and the Docker image use the same version. | ✅ |
| Q73 | The **`gh` CLI** is installed and logged in on this PC so agents can push ticket branches and open PRs (they still never merge). | ✅ |
| Q66 | Release 1 is split into **numbered steps** ("release 1, step 2"), each ending in something that can be shown. [plan.html](plan.html) is generated from the tracking files by `node scripts/build-plan.mjs` and is the page to read and recap from. | ✅ |
| Q90 | Release 1 aims at the **first demo with the minimum the user will actually use**. Then real use is watched, what's missing is listed and prioritised. Useful features the demo won't use wait. | ✅ |

## Open

None. New questions get the next free number (Q132).
