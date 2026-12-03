# Reading list

What to read to understand each part of the system, grouped by component. Read a section when we design that part.

## MCP and tool design

- [MCP specification](https://modelcontextprotocol.io/specification), including its Authorization page.
- Anthropic, "Building effective agents" and "Writing effective tools for agents" (anthropic.com/engineering).

## Files as the source of truth, the index as derived data

- Martin Kleppmann, *Designing Data-Intensive Applications*: the chapters on storage and indexes, logs, and derived data.

## Search and retrieval (RAG)

- Manning, Raghavan & Schütze, *Introduction to Information Retrieval*, free at nlp.stanford.edu/IR-book: chapters 1–2 (inverted index), 6 (scoring), 11 (BM25).
- Cormack, Clarke & Büttcher (2009), "Reciprocal Rank Fusion outperforms Condorcet and individual rank learning methods".
- Reimers & Gurevych (2019), "Sentence-BERT": how embedding models work.
- Lewis et al. (2020), "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks".
- Nogueira & Cho (2019), "Passage Re-ranking with BERT": cross-encoder reranking (release 2).
- SQLite [FTS5](https://sqlite.org/fts5.html) and [sqlite-vec](https://github.com/asg017/sqlite-vec) docs.

## Knowledge graphs and GraphRAG

- Edge et al. (2024), "From Local to Global: A Graph RAG Approach to Query-Focused Summarization" (Microsoft GraphRAG): the heavy, LLM-built version we are *not* doing; useful for contrast.

## OAuth 2.1

- [OAuth 2.1 draft](https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/).
- RFC 7636 (PKCE), RFC 8414 (authorization server metadata), RFC 9728 (protected resource metadata), RFC 8707 (resource indicators), RFC 7591 (dynamic client registration).
- Justin Richer & Antonio Sanso, *OAuth 2 in Action*.

## Agent memory

- Park et al. (2023), "Generative Agents": memory stream scored by recency, importance and relevance.
- Packer et al. (2023), "MemGPT": the design behind Letta.
- Rasmussen et al. (2025), "Zep: A Temporal Knowledge Graph Architecture for Agent Memory" (Graphiti).
- Chhikara et al. (2025), "Mem0".
- Wu et al. (2024), "LongMemEval": for when evaluation comes back.

## ChatGPT integration (release 2)

- [ChatGPT developer mode](https://developers.openai.com/api/docs/guides/developer-mode)
- [Building MCP servers for ChatGPT](https://developers.openai.com/api/docs/mcp): the `search`/`fetch` contract.
- [OpenAI help: developer mode and MCP](https://help.openai.com/en/articles/12584461-developer-mode-apps-and-full-mcp-client-support-in-chatgpt)

## Big picture

- Chip Huyen, *AI Engineering* (2025).
