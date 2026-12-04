// One `save` call, end to end (R-RCP-01, R-RCP-02, R-PRV-01, R-PRV-02, Q109, Q124–Q127):
// find the destination, take one receipt id, write the items through the source's writer,
// build the receipt, append it to the log, return it. The MCP tool (2.9) is a thin layer
// over this.
//
// Every call that reaches a writer gets a receipt and a log line, including one where every
// item was a duplicate (`changed: false`). A refused call (bad text, unknown file, missing
// heading, CONFLICT) throws before anything is written and gets no receipt.
import { findDestination } from "../config/destinations.js";
import type { Config } from "../config/schema.js";
import { appendItems, type AppendItem, type AppendResult } from "../markdown/index.js";
import {
  buildSaveReceipt,
  cleanReport,
  githubCommitUrl,
  type Provenance,
  type Receipt,
} from "../receipts/receipt.js";
import type { ReceiptLog } from "../receipts/log.js";
import { githubUrl, saveSubject, type GitHubWriter, type GitSource } from "../writers/github.js";
import type { Transformed } from "../writers/types.js";
import type { VaultWriter } from "../writers/vault.js";
import { newReceiptId, type IdFactory } from "./ids.js";

export interface SaveDeps {
  readonly config: Config;
  /** Where source `<name>` lives: `$SAGWAN_DATA_DIR/sources/<name>` (Q98). */
  readonly sourceDir: (name: string) => string;
  readonly vault: VaultWriter;
  readonly github: GitHubWriter;
  readonly log: ReceiptLog;
  readonly newId?: IdFactory;
  readonly now?: () => Date;
  /** Tests only: the remote to use instead of `githubUrl(owner, repo)`. */
  readonly remoteUrl?: (owner: string, repo: string) => string;
}

export interface SaveRequest {
  /** `<source>:<file>`, a configured destination. */
  readonly file: string;
  readonly heading?: readonly string[];
  readonly createHeading?: boolean;
  readonly items: readonly AppendItem[];
  readonly provenance: Provenance;
}

export async function save(deps: SaveDeps, req: SaveRequest): Promise<Receipt> {
  const dest = findDestination(deps.config, req.file);
  const source = deps.config.sources[dest.source];
  if (!source) throw new Error(`source ${dest.source} is not configured`); // checked at load
  const id = (deps.newId ?? newReceiptId)();
  const provenance = cleanProvenance(req.provenance);

  const transform = (text: string): Transformed<AppendResult> => {
    const result = appendItems(text, {
      ...(req.heading === undefined ? {} : { heading: req.heading }),
      ...(req.createHeading === undefined ? {} : { createHeading: req.createHeading }),
      items: req.items,
      receiptId: id,
    });
    return { text: result.text, result };
  };

  let receipt: Receipt;
  const now = deps.now ?? (() => new Date());
  if (source.type === "obsidian") {
    const outcome = await deps.vault.update(deps.sourceDir(dest.source), dest.file, transform);
    receipt = buildSaveReceipt({
      id,
      now: now(),
      source: dest.source,
      sourceType: "obsidian",
      file: dest.file,
      append: outcome.result,
      outcome,
      provenance,
    });
  } else {
    const git: GitSource = {
      name: dest.source,
      dir: deps.sourceDir(dest.source),
      url: (deps.remoteUrl ?? githubUrl)(source.owner, source.repo),
      branch: source.branch,
    };
    const outcome = await deps.github.update(git, dest.file, transform, (result) => ({
      subject: saveSubject(dest.file, result.items.length, result.heading),
      receiptId: id,
      ...(provenance.client === undefined ? {} : { client: provenance.client }),
    }));
    receipt = buildSaveReceipt({
      id,
      now: now(),
      source: dest.source,
      sourceType: "github",
      file: dest.file,
      append: outcome.result,
      outcome,
      ...(outcome.commit === undefined
        ? {}
        : { commitUrl: githubCommitUrl(source.owner, source.repo, outcome.commit) }),
      provenance,
    });
  }

  await deps.log.append(receipt);
  return receipt;
}

function cleanProvenance(p: Provenance): Provenance {
  const client = cleanReport(p.client);
  const agent = cleanReport(p.agent);
  const conversation = cleanReport(p.conversation);
  return {
    auth: p.auth,
    ...(p.tokenId === undefined ? {} : { tokenId: p.tokenId }),
    ...(client === undefined ? {} : { client }),
    ...(agent === undefined ? {} : { agent }),
    ...(conversation === undefined ? {} : { conversation }),
    ...(p.ip === undefined ? {} : { ip: p.ip }),
  };
}
