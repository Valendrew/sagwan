// What `ob`'s sync.log says (Q95, Q132–Q135). `ob` 0.0.14 has no API; this log is all there is.
//
// Every message is one line, `[<ISO time>] <message>`. A run begins with `Starting sync:` and
// `  Location: <vault folder>`. While connected with nothing to do, `ob` logs `Fully synced`
// about every 30 s: the heartbeat. It handles one file at a time, so a file it is downloading
// or merging is busy only until the next message about anything else.
//
// Nothing here proves that one particular change was uploaded: messages name a file, not a
// version. And `Merge successful` is no proof that both sides survived (Q135).

const LINE = /^\[(\d{4}-\d\d-\d\dT[\d:.]+Z)\] (.*)$/;
const PROGRESS = /^(Fully synced$|Downloaded |Upload complete |Accepted |Merge successful )/;
const REPLACING = /^(?:Downloading|Merging conflicted file) (.+)$/;

export class SyncLog {
  /** The vault's folder, from the latest run. */
  location: string | undefined;
  /** Times in milliseconds, from the log. `lastSynced` is from the current run only. */
  lastLine: number | undefined;
  lastProgress: number | undefined;
  lastSynced: number | undefined;
  /** True when the last thing that happened was `Fully synced`. */
  idle = false;
  /** The file `ob` is replacing right now, relative to the vault. */
  replacing: string | undefined;
  /** Per file, when a merge last failed in this run. */
  readonly mergeFailed = new Map<string, number>();

  line(text: string): void {
    const m = LINE.exec(text);
    const at = m?.[1] === undefined ? NaN : Date.parse(m[1]);
    const message = m?.[2]?.trim();
    if (message === undefined || Number.isNaN(at)) return; // the rest of a multi-line message
    this.lastLine = at;

    // Another device changed something; says nothing about what `ob` is doing now.
    if (message.startsWith("Push: ")) {
      this.idle = false;
      return;
    }
    if (message.startsWith("Starting sync")) {
      this.lastSynced = undefined;
      this.mergeFailed.clear();
    }
    if (message.startsWith("Location: ")) this.location = message.slice("Location: ".length);
    if (message.startsWith("Merge failed.") && this.replacing !== undefined)
      this.mergeFailed.set(this.replacing, at);
    if (PROGRESS.test(message)) this.lastProgress = at;
    this.idle = message === "Fully synced";
    if (this.idle) this.lastSynced = at;
    this.replacing = REPLACING.exec(message)?.[1];
  }
}
