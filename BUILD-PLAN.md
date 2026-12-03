# Build plan: personal capture system

Status: **draft**, saved 3 Dec 2026. Decisions Q25–Q30 are still open (see the end).
Architecture: [capture-system-flow.html](capture-system-flow.html)

The plan is ordered by risk: the two parts most likely to break the design are tested on real hardware before the core is built.

## Phase 0: your setup steps (about 1 hour)

- Flash 64-bit Raspberry Pi OS Lite and set up SSH.
- Have your Obsidian Sync login ready.
- Create a GitHub fine-grained PAT with Contents: write on the résumé repo only.
- Have a domain on Cloudflare (Q25).

## Phase 1: test the two risky parts first (half a day)

If either fails, the design changes before any real code exists.

1. **Headless Sync on the Pi (launch test 2).**
   - Install Node LTS and `obsidian-headless`, then sync a *test* vault with `--continuous`.
   - Check memory use, that `ob sync-status` works while sync runs, unattended E2EE, and `merge` vs `conflict` against a phone edit.
2. **Claude connector with the path secret (launch test 1).**
   - Run a stub MCP server on the Pi with one `ping` tool, behind a named Cloudflare Tunnel.
   - Add it in Claude on the web, then call it from Claude mobile.

## Phase 2: core, built and tested locally on Ubuntu

```
src/
  config.ts             destinations.yaml + validation
  markdown.ts           appendUnderHeading() and listUnder(): pure functions, heavily unit-tested
  core/capture.ts       lock per destination · dedupe (request id + 10-min unchecked line) · JSONL log
  writers/obsidian.ts   write file in vault dir (atomic rename)
  writers/github.ts     contents API · sha retry ×3
  mcp/server.ts         add_items · list_items · auth (path or bearer, constant-time) · log redaction
  health.ts             sync state for receipts
deploy/                 setup.sh · systemd units (MemoryHigh/Max) · zram · cloudflared config
```

Tests:

- Unit tests for the Markdown edits: missing heading, nested headings, last section, CRLF line endings, no trailing newline.
- Concurrency: two parallel captures to the same destination.
- GitHub against a scratch repo with a forced sha conflict (launch test 4).
- A timeout followed by a retry creates no duplicate (launch test 5).
- Claude Code and Codex CLI connected against localhost.

## Phase 3: deploy to the Pi

- Run `setup.sh` and start the three systemd services (capture, obsidian-sync, cloudflared).
- Point it at the real vault and résumé repo, then repeat the Claude test on desktop and mobile.

## Phase 4: Gemini relay

- Google OAuth app in Personal mode (fallback: External → In production), and the refresh token.
- Poller: `showCompleted=false`, paged, skips `capture failed:` titles. Keyword router.
- Gemini capture skill and the Instructions for Gemini rule.
- Launch test 3 (9/10 on web and Pixel) and the day-8 token check.

## Phase 5: finish

- README.
- Recovery test: rebuild the Pi from `setup.sh`.
- Review the JSONL log after a week of use.

## Open decisions

| # | Decision | Recommendation |
|---|---|---|
| Q25 | Domain on Cloudflare for a named tunnel (quick tunnels change URL on restart) | Use an existing domain or buy a cheap one; serve at `capture.<domain>` |
| Q26 | Target heading missing in the file | Create it at the end of the file and say so in the receipt |
| Q27 | Line format | Template per destination in `destinations.yaml`, default `- [ ] {text}`, no date (the log has timestamps) |
| Q28 | Code repo and deploys | Private GitHub repo; compile on Ubuntu, ship `dist/` on a release branch; the Pi only pulls and restarts |
| Q29 | Who runs commands on the Pi | Claude drives over SSH with your approval; you fill in every secret yourself |
| Q30 | Vault during testing | Separate test vault until Phase 3, real vault after a backup |
