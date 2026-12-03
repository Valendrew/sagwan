# If a small company ran this

Status: notes for later, not in scope for release 1 or 2. Saved 3 Dec 2026.

## What they would use it for

- A log of decisions: "what did we decide about pricing, and why?"
- Onboarding context for new people and their agents.
- Customer facts.
- Tasks captured from meetings.
- Shared project memory that every employee's agent can read and add to.

## What it would need

| Area | Requirement |
|---|---|
| Identity | Single sign-on through the company's login (Google Workspace or Microsoft), so a real person is behind every write |
| Spaces and access control | Personal and shared spaces, with read, propose and write rights per space and per source |
| Approval | Writes to shared memory go through review; the approval inbox becomes essential |
| Audit | An audit log that can't be altered: who, which agent, what, when |
| Memory poisoning | A saved memory that contains instructions can steer every other employee's agent. Scan writes, treat recalled text as data, record provenance trust levels |
| Secrets and personal data | Detect API keys and personal data before writing |
| Deletion (GDPR) | Real deletion, which conflicts with append-only: a hard delete that leaves a marker in the audit log |
| Data handling | EU hosting, encryption at rest, backups, retention rules |
| Sources | Connectors to Drive, Notion, Linear, Slack, GitHub |
| Operations | Rate limits shared across instances, an admin page, monitoring |
