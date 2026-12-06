// Where the OAuth server keeps its state (R-AUTH-03, Q152): one SQLite file, so that a restart
// doesn't log Claude out. Unlike the search index, it can't be rebuilt; losing it means logging
// in again.
import { chmodSync, mkdirSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { errors, type Adapter, type AdapterPayload } from "oidc-provider";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS oauth (
    model TEXT NOT NULL,       -- 'AccessToken', 'Grant', 'Session'...
    id TEXT NOT NULL,
    payload TEXT NOT NULL,     -- JSON
    expires_at INTEGER,        -- seconds since 1970
    grant_id TEXT,
    uid TEXT,
    PRIMARY KEY (model, id)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS oauth_grant ON oauth (model, grant_id);
  CREATE INDEX IF NOT EXISTS oauth_uid ON oauth (model, uid);
  CREATE INDEX IF NOT EXISTS oauth_expiry ON oauth (expires_at);
`;

const seconds = (): number => Math.floor(Date.now() / 1000);

interface Row {
  readonly payload: string;
}

export class AuthStore {
  readonly #db: Database.Database;

  constructor(file: string) {
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    this.#db = new Database(file);
    chmodSync(file, 0o600); // it holds usable tokens
    this.#db.pragma("journal_mode = WAL");
    this.#db.exec(SCHEMA);
  }

  close(): void {
    this.#db.close();
  }

  /** Forgets every login but this one, with its tokens and codes (Q158). */
  keepOnly(grantId: string): void {
    this.#db
      .prepare(
        "DELETE FROM oauth WHERE grant_id <> @grantId OR (model = 'Grant' AND id <> @grantId)",
      )
      .run({ grantId });
  }

  /** What oidc-provider asks for, per kind of object. */
  readonly adapter = (model: string): Adapter => {
    const db = this.#db;
    const upsert = db.prepare(
      `INSERT OR REPLACE INTO oauth (model, id, payload, expires_at, grant_id, uid)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const purge = db.prepare("DELETE FROM oauth WHERE expires_at < ?");
    const find = db.prepare<unknown[], Row>(
      "SELECT payload FROM oauth WHERE model = ? AND id = ? AND (expires_at IS NULL OR expires_at >= ?)",
    );
    const findByUid = db.prepare<unknown[], Row>(
      "SELECT payload FROM oauth WHERE model = ? AND uid = ? AND (expires_at IS NULL OR expires_at >= ?)",
    );
    const consume = db.prepare(
      `UPDATE oauth SET payload = json_set(payload, '$.consumed', ?)
       WHERE model = ? AND id = ? AND json_extract(payload, '$.consumed') IS NULL`,
    );
    const destroy = db.prepare("DELETE FROM oauth WHERE model = ? AND id = ?");
    const revoke = db.prepare("DELETE FROM oauth WHERE model = ? AND grant_id = ?");
    const parse = (row: Row | undefined): AdapterPayload | undefined =>
      row && (JSON.parse(row.payload) as AdapterPayload);

    /* eslint-disable @typescript-eslint/require-await -- the interface is asynchronous */
    return {
      async upsert(id, payload, expiresIn) {
        purge.run(seconds());
        upsert.run(
          model,
          id,
          JSON.stringify(payload),
          expiresIn === undefined ? null : seconds() + expiresIn,
          payload.grantId ?? null,
          payload.uid ?? null,
        );
      },
      async find(id) {
        return parse(find.get(model, id, seconds()));
      },
      async findByUid(uid) {
        return parse(findByUid.get(model, uid, seconds()));
      },
      async findByUserCode() {
        return undefined; // the device flow is off
      },
      async consume(id) {
        // Two requests can find the same unused code or token; only one may use it.
        if (consume.run(seconds(), model, id).changes === 0)
          throw new errors.InvalidGrant("already used");
      },
      async destroy(id) {
        destroy.run(model, id);
      },
      async revokeByGrantId(grantId) {
        revoke.run(model, grantId);
      },
    };
    /* eslint-enable @typescript-eslint/require-await */
  };
}
