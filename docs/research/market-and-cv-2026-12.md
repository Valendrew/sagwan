# Market, stack and CV research: 3 Dec 2026

These are research notes for deciding v2 (the CV-oriented layer). Nothing in this file is decided yet.
Three research passes produced them: the résumé repo, the competitor landscape and the current LLM-engineering stack. I checked the main competitor, Vault Cortex, directly.

## 1. CV: what this project must prove

**Already claimable**, per `resume-portfolio`:

- Retrieval engineering from the MSc course project: BM25, dense TCT-ColBERT, weighted hybrid, BM25→MonoT5 reranking, nDCG@5 and Recall@100 (`evidence/public-projects/github-argument-retrieval.md:63-70`). This is retrieval only, with no generation.
- A typed async Python LLM/video API library. It was agent-written, so it can only be described as "designed, specified, validated" (`github-video-context-pipeline.md:46,61`).
- MLOps: DVC, MLflow, Docker.

**Recorded gaps** (`career-planning/context.md:45`):

- never built anything with MCP;
- never used LangChain, LangGraph or a similar framework;
- never written prompts or evaluations for an LLM application;
- RAG only from reading papers.

"Owning a production RAG system" is marked as a stretch to avoid claiming (`context.md:37`).

**Honesty rule:** agent-written code cannot be claimed as "implemented" (rule C8). Whatever is meant as CV evidence has to be written by you.

**Demand across 94 postings.** The counts are approximate, from a keyword scan.

| Skill | Postings | Notes |
|---|---|---|
| Python | 72 | |
| LLM / GenAI | ~25 | |
| Agents / agentic | ~17 | job-45 is at interview |
| Docker/K8s, MLOps | 26, 22 | |
| RAG | 11 | |
| Prompt engineering | 7 | |
| Fine-tuning / LoRA | ~7 | |
| Vector DB / semantic search | 5 | |
| LangChain (LangGraph 2) | 5 | job-33 asks for LangChain/LangGraph |
| LLM evaluation | 4 | job-85 and job-21 |
| Observability / tracing | 2 | |
| MCP | 1 | job-33, as a plus, next to A2A |
| TypeScript | 6 | |

**Corrections to the earlier analysis:**

- You declined job-31 (AQUACORP).
- job-82 (Mech-Mind) has no LLM content.
- job-85, job-33 and job-87 are applied and correctly described.

**Constraints:** Python is primary; about 16 hours a week of study; start date early January 2027; English-speaking teams preferred.

## 2. Market: what already exists

| Project | Status | Overlap with ours |
|---|---|---|
| **Vault Cortex** ([repo](https://github.com/aliasunder/vault-cortex)) | 42★, TypeScript, active (push 3 Dec 2026) | **Closest match to ours.** A remote MCP server over a vault kept current by official Headless Sync, with OAuth 2.1, working on Claude mobile. Has hybrid FTS5 + vector search with RRF and a cross-encoder reranker, append-only memory, tasks, and a one-click deploy. |
| ChatGPT Inbox Community | 0★, 128 downloads | Capture into allowlisted folders with delivery receipts. Needs Obsidian open on iOS. |
| mcp-brain | 2★, Rust, active | Local stdio server. Separates human and AI commits, protects human-written text, has an approval inbox and no delete tool. |
| eddmann/obsidian-mcp | 17★, dormant | 18 tools, git vault, OAuth for claude.ai. |
| 2ndBrain | 1★, dormant | Slack capture, LLM classification into vault folders, daily briefing. |
| second-brain-cloudflare | 885★ | Cross-tool MCP memory on your own Cloudflare account. Not built around Markdown. |
| Basic Memory | 4.8k★ | Markdown knowledge graph over MCP; review before agents write. |
| Obsidian Local REST API (+ built-in MCP) | 3.2k★ | Needs Obsidian running. |
| mem0 / Letta / Graphiti / Cognee / Supermemory | 26–70k★ | Memory infrastructure for developers, not Markdown you own. |
| Khoj | 38k★ | Self-hosted RAG chat. Its GitHub integration is unmaintained. |
| Fabric, Readwise Reader, Todoist MCP | commercial | Hosted capture with polished apps. Fabric has no read-only scopes. |
| n8n / Zapier MCP | commercial or self-hosted | Could assemble most of our v1 with no code. |
| Claude native memory | free since Mar 2026 | No setup, but tied to Claude. |
| Mem | shutting down Jan 2027 | |
| Angarita et al. 2026 ([paper](https://www.frontiersin.org/journals/radiology/articles/10.3389/fradi.2026.1890122/full)) | academic | Claude → n8n → GitHub MEMORY.md → Obsidian. One user, no metrics. |

**Where ours is better:**

- A GitHub repo as a second, independent destination with optimistic locking.
- Commit-link and sync-state receipts in the same reply.
- Request-id idempotency.
- A Gemini path from the EU.
- A deterministic server: no LLM, append-only.
- Runs on a Pi 3B.

**Where ours is worse:**

- No OAuth (Vault Cortex shows that OAuth 2.1 works with Claude mobile).
- No search or recall.
- No provenance separating human from AI text.
- No installer.
- Nobody else uses it.

**Niche verdict:** the core idea (an MCP server over a synced Obsidian vault, reachable from mobile) is not novel. What is still uncovered is narrow: multi-destination writes with receipts and idempotency. That is a small group of self-hosters who care about auditability, not a product market. **The most defensible contribution is a reproducible evaluation.** None of the projects publishes one: Vault Cortex quotes a single informal number, and the paper has no metrics.

## 3. Current stack (late 2026)

- **Frameworks:**
  - LangChain and LangGraph 1.0 (Oct 2025) are stable. Old LangChain "chains" (LLMChain/LCEL, `initialize_agent`) look dated.
  - Common default: a plain SDK and tool calls for the core loop. A framework only where it earns its place: durable pause and resume (a LangGraph `interrupt` with a checkpointer, or Pydantic AI deferred tools).
  - AutoGen and Semantic Kernel became Microsoft Agent Framework 1.0, so don't start anything new on AutoGen.
  - Rising: Pydantic AI, the OpenAI Agents SDK, the Claude Agent SDK, Google ADK.
- **MCP 2026-07-28:**
  - The protocol is stateless.
  - Multi-round-trip requests (`input_required`) replace server-initiated requests.
  - Tasks moved to an extension. Sampling, Roots and Logging are deprecated.
  - OAuth uses Client ID Metadata Documents.
  - MCP Apps (UI in a sandboxed iframe) went GA in January 2026.
  - **Elicitation** (form mode) works for a synchronous "approve this write?" prompt. Client support is uneven; it is not durable approval.
- **RAG:**
  - Agentic grep/read is standard in coding agents. "Is Grep All You Need?" (arXiv 2605.15184) finds grep competitive on LongMemEval.
  - Credible small-corpus design: hybrid retrieval exposed as agent tools. That means SQLite FTS5 (BM25) + sqlite-vec, fused with RRF, a cross-encoder reranker, a grep/read tool, and contextual chunk prefixes.
  - Embedding models that run on CPU: EmbeddingGemma-308M, Qwen3-Embedding-0.6B. Rerankers: bge-reranker-v2-m3, MiniLM.
  - **None of it runs on the Pi 3B.** Index on the laptop or in CI.
- **Evaluation and observability:**
  - A versioned, hand-labelled golden set of 50–150 queries.
  - Retrieval metrics (recall@k, nDCG, MRR) kept separate from answer metrics (faithfulness, citation precision).
  - An LLM judge validated against human labels.
  - Ablations with confidence intervals, plus cost and latency tables.
  - Failure analysis.
  - A CI regression gate (promptfoo or DeepEval).
  - Traces with OpenTelemetry GenAI conventions (still experimental) in Langfuse or Phoenix.
  - Prompt-injection tests on the MCP tools.
  - Promptfoo now belongs to OpenAI and Langfuse to ClickHouse; both remain open source.
- **Looks dated:** vector-only RAG with no BM25 or reranker, a notebook demo, multi-agent theatre, no evals or only eyeballed ones, no cost or latency numbers, MCP SSE, Sampling or Roots.

## 4. Memory projects in depth (second pass)

Vault Cortex and Basic Memory were read at code level.

| Project | Memory model | Source of truth | Remote/mobile | Stack | Notes |
|---|---|---|---|---|---|
| Vault Cortex (42★, v1.2.2) | Dated, append-only entries under topic headings. Explicit tool calls, no LLM extraction. A `living` policy allows expiry. | Vault `.md` files, with a rebuildable SQLite FTS5 + sqlite-vec index; ONNX embeddings (bge-small) and a MiniLM reranker in-process | Embedded OAuth (MCP TS SDK `mcpAuthRouter`, DCR only, consent page asks for a static token) | TypeScript, Docker, s6, `ob sync` 0.0.14, 2–4 GB | 35 tools, heading patch, anchor edits, atomic writes, per-file locks. One vault per container. No receipts or audit log. |
| Basic Memory (4.8k★, v1.0) | Notes with observations `- [cat] text #tag` and relations `- rel [[Target]]`, parsed into a graph | Files, with a rebuildable SQLite/Postgres index | Remote only through its paid cloud (WorkOS) | Python | `expected_checksum` optimistic writes, typed errors. Users ask for git undo and auto-commit. |
| mem0 / OpenMemory (70k★) | LLM extraction, now ADD-only with decay | Vector DB, not human-readable | Local MCP stack; cloud is paid | Qdrant + Postgres | Issue #4573: 97.8% of 10k memories were junk, including a recall→re-extraction feedback loop. |
| Letta (26k★) | Git-backed "MemFS" markdown, with "dreaming" consolidation and a reviewer agent | Git markdown, but only for Letta's own agent | chat.letta.com | | The closest idea to readable memory with git receipts. |
| Graphiti/Zep (33k★) | LLM-extracted entities and facts with bi-temporal validity; contradicted facts are invalidated | Graph DB (Neo4j etc.) | Reference MCP server with no auth | Neo4j/FalkorDB | Validity windows are a good idea to copy into frontmatter. |
| Cognee (34k★) | remember/recall/improve/forget, LLM-built graph | Graph + vector + relational | MCP, auth off by default | Postgres | |
| Supermemory (32k★) | Extracted facts (contradiction handling, expiry) kept separate from documents; `profile()` | Its cloud | Hosted OAuth MCP | | Self-hosting only on the $399 plan. |
| Khoj (38k★) | RAG over documents | Postgres + pgvector | Obsidian plugin, apps | | Last release July 2025: stagnant. |

**What they converge on:** LLM extraction, hybrid retrieval (BM25 + vectors, graph, rerank), memories kept separate from documents, scoping by user/agent/session, MCP + REST + SDK, and a paid hosted cloud with OAuth.

**Recurring weaknesses:** junk and feedback loops from automatic extraction; heavy stacks (Neo4j, Qdrant); MCP servers shipped without auth; remote, mobile and audit features behind paywalls; benchmarks nobody can reproduce.

**Gaps none of them covers:**

- One source of truth spread across several owned stores (a vault, GitHub repos, ...).
- A per-write receipt (who/what/where/why/how to revert).
- An approval inbox before writes land.
- Cross-vendor provenance and a guard against feedback loops.
- Gemini support.

## 5. Auth, deploy, hosting

**OAuth for MCP (2026-07-28):**

- The MCP server is a resource server: it serves Protected Resource Metadata (RFC 9728), answers missing tokens with a 401 that points to it, and checks the token audience (RFC 8707).
- The authorization server publishes RFC 8414 metadata and requires PKCE S256. CIMD is SHOULD, DCR is deprecated but still supported; it emits `iss`.
- **Claude's** connector supports CIMD (when the AS advertises `client_id_metadata_document_supported` + `none` auth), DCR, or your own client ID. Callback `https://claude.ai/api/mcp/auth_callback`; the 401 is mandatory and refresh tokens rotate.
- **Claude Code** uses CIMD with any-port loopback redirects, or a static header.
- **Codex** uses CIMD, DCR or a bearer env var.
- **ChatGPT developer mode** uses CIMD/DCR. Write access on Plus is disputed (UNVERIFIED).
- **Gemini** custom MCP is US-only.

**Options:**

- (a) An embedded authorization server: about 1–2 days of work, $0, no dependency. **Recommended.**
- (b) An external IdP (WorkOS, Auth0, Stytch, ...). Works, but adds an account and setup steps, and hurts one-click deploy.
- (c) Cloudflare Access managed OAuth. **Fails with claude.ai** (anthropics/claude-ai-mcp#410).
- (d) Tailscale: unusable, because claude.ai connects from Anthropic's cloud.

An authless secret URL is the only alternative, and it's weaker.

**One-click deploy:**

- `npx init` wizard + Docker Compose (portable).
- Railway template (≈$20–30/mo for 2 GB; the free plan sleeps).
- Render blueprint ($7 for 512 MB, $25 for 2 GB).
- Fly (≈$13/mo for 2 GB, with `auto_stop_machines=false`).
- Coolify/Dokploy on your own VPS.
- Umbrel/CasaOS for a Pi.

**Hardware** (estimated full stack 1–2.5 GB):

- Pi 3B: capture + FTS5 only.
- Pi 5 8 GB or an N100 mini-PC: everything, behind a Cloudflare Tunnel.
- Hetzner CAX11/CX23 (4 GB, ≈€7–8 incl. VAT): everything with small models.
- Oracle free tier: risky.
- Railway/Render/Fly (2 GB): $13–30.
