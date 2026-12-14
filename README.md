# Sagwan

Sagwan is a self-hosted [MCP](https://modelcontextprotocol.io) server that lets AI agents add to Markdown files you already keep, in an Obsidian vault or a GitHub repository, without damaging them.

Agents are good at deciding what to write down and bad at editing files that other things edit too. The note may be syncing from your phone, the branch may have moved, the reply may get lost so the agent saves twice, or a bullet may land under a table. Sagwan puts one careful write path in front of those files. The agent says what to add and under which heading; Sagwan's code makes the edit, checks it, and returns a receipt that can be undone.

**Status:** saving, reading, receipts, undo and login work, with Claude (web and mobile), Claude Code and Codex. Search is designed but not built. Development is paused; the [plan](docs/TICKETS.md) lists what comes next.

## When things go wrong

This is real output, from a run against a local Git repository standing in for GitHub. An agent saves two tasks to `backlog.md` just after someone else has pushed to the same branch:

```text
save  file="repo:backlog.md"  heading=["Work"]
      items=["Rotate the API key", "Ask Ana about the invoice"]

Saved 2 items to repo:backlog.md › Work (receipt 01m9tjnv93sp358td3r1m17j2e).
```

The first push was rejected. Sagwan fetched the new version, applied the same change to it and pushed again, so both edits are in the file. The receipt log records two attempts.

Suppose the agent never got that reply and sends the save again:

```text
Nothing saved to repo:backlog.md › Work: every item is already there.
Skipped 2 duplicates already in the file: "Rotate the API key" (line 5 under Work,
saved by receipt 01m9tjnv93sp358td3r1m17j2e), …
```

Then you change the first task by hand to "Rotate the API key (staging only)", and someone asks the agent to undo the save:

```text
LINES_CHANGED: nothing was undone in repo:backlog.md: "Rotate the API key" is no
longer there as it was saved. To go back by hand, see the commit that saved it: …
```

Undo removes everything a save wrote or nothing at all, so it never takes your edit with it. The tests cover each case: [a moved branch](src/writers/github.test.ts), [a lost reply](src/app.test.ts) and [an edited line](src/memory/undo.test.ts).

## How it works

```mermaid
flowchart LR
  local["Claude Code, Codex"] -->|"static token, local port"| tools
  claude["Claude web, mobile"] -->|"OAuth, public port"| tools
  subgraph app["Sagwan"]
    tools["MCP tools<br/>read · list_items · receipts<br/>save · undo"] --> core["Find the place, skip duplicates,<br/>edit, parse again and check"]
    core --> vault["Vault writer<br/>compare, then atomic rename"]
    core --> git["Git writer<br/>commit, push, rebuild if rejected"]
    core --> log[("Receipt log")]
  end
  vault --> notes["Obsidian vault"]
  notes <-->|"Obsidian Sync"| devices["Your phone and PC"]
  git --> github["GitHub repository"]
```

The decisions that shaped it:

- **Rebuild, don't merge.** A write is kept as an intent ("add these under Work"), not as a diff. When the file has changed, Sagwan applies the intent to the new text, up to three times, then fails with `CONFLICT` and writes nothing. There is no half-finished rebase to clean up. ([github.ts](src/writers/github.ts), [vault.ts](src/writers/vault.ts))
- **The file decides what is a retry.** MCP clients number their requests from zero, so a request id can't tell a retry from a new save. Sagwan looks for the text in the file instead, which also works after a restart. The cost is that only exact repeats are caught: the same task in other words is saved twice.
- **Every edit is parsed before it is written.** If the new lines wouldn't read as intended, for example because of an unclosed code block above them, or would change a heading elsewhere, the save is refused. ([append.ts](src/markdown/append.ts))
- **A model learns the format, code does the writing.** For files whose entries are table rows or sections, an LLM proposes a template once. Code checks that it rebuilds at least half of the existing entries exactly, and you approve it in a terminal. No LLM runs when saving. ([check.ts](src/formats/check.ts))
- **Two ports.** The public one accepts only OAuth tokens and the local one only the static token, so a leaked static token is useless from the internet. ([public.ts](src/mcp/public.ts))

## Known limits

- **No search.** Agents read a whole file or list its items.
- **A small race with Obsidian Sync.** Sagwan checks the note again just before replacing it, but a change that sync writes between that check and the replacement is overwritten. It can be recovered from Obsidian's version history.
- **A crash between a write and its receipt** leaves a save that Sagwan can't undo. On GitHub the commit is still there.
- **Receipts are the only link between a line and its save.** Back up `SAGWAN_DATA_DIR/receipts`.
- **Vaults need an Obsidian Sync subscription**, through Obsidian's closed-source headless client. GitHub sources don't.
- **One user**, on Linux amd64.

## Run it

You need Docker with Compose, and a GitHub repository with a Markdown file in it. Your user id should be 1000 (`id -u`).

```bash
git clone https://github.com/Valendrew/sagwan.git && cd sagwan
mkdir -p -m 700 ~/sagwan-data ~/sagwan-data/sources ~/sagwan-data/obsidian-headless
mkdir config && cp sagwan.example.yaml config/sagwan.yaml
cp .env.example .env
```

1. In `config/sagwan.yaml`, name your repository and the files agents may use. Remove the `vault` source and its file if you don't use Obsidian.
2. In `.env`, set `SAGWAN_DATA_DIR` (the full path of the folder above), `SAGWAN_BEARER_TOKEN` (`openssl rand -base64 32`) and `SAGWAN_GITHUB_TOKEN`, a fine-grained token limited to that repository with Contents read and write.
3. Start it and connect Claude Code:

```bash
docker compose up -d --build app
curl http://localhost:3000/healthz   # {"state":"ready"}
claude mcp add --scope user --transport http sagwan http://localhost:3000/mcp --header "Authorization: Bearer <your token>"
```

Optional parts, with every variable explained in [.env.example](.env.example):

- **Obsidian:** set `OBSIDIAN_AUTH_TOKEN`, run the `ob sync-setup` command at the top of the `sync` service in [compose.yaml](compose.yaml), then `docker compose up -d`. It downloads the whole vault, but Sagwan writes only to the files you listed.
- **Claude on the web and phone:** put the local public port behind HTTPS with `sudo tailscale funnel --bg 3001`, set `SAGWAN_PUBLIC_URL`, run `npm ci && npm run auth:setup`, restart, and add the address with `/mcp` at the end as a connector in Claude.
- **Tables and sections:** `npm run format:learn` sends the files listed in `sagwan.yaml` to Anthropic's API and needs `SAGWAN_LLM_API_KEY`.

## Development

Node 24. `npm ci && npm run check` runs the type check, lint and tests; they need no accounts or network.

The code is in `src/`: `markdown` (pure text edits), `writers` (vault and Git), `memory` (save, undo, read), `receipts`, `formats`, `mcp`, `auth` and `sync`. [docs/DECISIONS.md](docs/DECISIONS.md) records why things are the way they are.

*Sagwan* (사관) were the court historians of Joseon Korea, whose records not even the king could alter.

## Licence

[AGPL-3.0](LICENSE). The Docker image installs `obsidian-headless`, which has its own closed licence, so don't publish the image.
