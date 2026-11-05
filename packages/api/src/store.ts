import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
export class Store {
  readonly db: DatabaseSync;
  constructor(path = ":memory:") {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS documents (scope TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(scope,key));",
    );
  }
  get<T>(scope: string, key: string): T | undefined {
    const row = this.db
      .prepare("SELECT value FROM documents WHERE scope=? AND key=?")
      .get(scope, key);
    return row ? (JSON.parse(row.value as string) as T) : undefined;
  }
  set(scope: string, key: string, value: unknown) {
    this.db
      .prepare(
        "INSERT INTO documents(scope,key,value) VALUES(?,?,?) ON CONFLICT(scope,key) DO UPDATE SET value=excluded.value",
      )
      .run(scope, key, JSON.stringify(value));
  }
  delete(scope: string, key: string): boolean {
    return (
      this.db
        .prepare("DELETE FROM documents WHERE scope=? AND key=?")
        .run(scope, key).changes === 1
    );
  }
  list<T>(scope: string): T[] {
    return this.db
      .prepare("SELECT value FROM documents WHERE scope=? ORDER BY key")
      .all(scope)
      .map((r) => JSON.parse(r.value as string) as T);
  }
  transaction<T>(f: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = f();
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  close() {
    this.db.close();
  }
}
