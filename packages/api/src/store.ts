import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Redis } from "@upstash/redis";

/**
 * JSON documents keyed by (scope, key). Async so the same API can run on a local SQLite file
 * or a shared Redis when the API is served from stateless functions (Vercel).
 */
export interface DocumentStore {
  get<T>(scope: string, key: string): Promise<T | undefined>;
  set(scope: string, key: string, value: unknown): Promise<void>;
  /** Sets only if the key is absent; true when this call wrote it. */
  setIfAbsent(scope: string, key: string, value: unknown): Promise<boolean>;
  /** True when this call removed an existing key. */
  delete(scope: string, key: string): Promise<boolean>;
  list<T>(scope: string): Promise<T[]>;
  /** Runs `f` without interleaving other transactions of this store. */
  transaction<T>(f: () => Promise<T>): Promise<T>;
  close(): void;
}

/** Serializes async callbacks in one process. */
function queue() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(f: () => Promise<T>): Promise<T> => {
    const run = tail.then(f, f);
    tail = run.catch(() => undefined);
    return run;
  };
}

export class Store implements DocumentStore {
  readonly db: DatabaseSync;
  private readonly serial = queue();
  constructor(path = ":memory:") {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS documents (scope TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(scope,key));",
    );
  }
  async get<T>(scope: string, key: string): Promise<T | undefined> {
    const row = this.db
      .prepare("SELECT value FROM documents WHERE scope=? AND key=?")
      .get(scope, key);
    return row ? (JSON.parse(row.value as string) as T) : undefined;
  }
  async set(scope: string, key: string, value: unknown) {
    this.db
      .prepare(
        "INSERT INTO documents(scope,key,value) VALUES(?,?,?) ON CONFLICT(scope,key) DO UPDATE SET value=excluded.value",
      )
      .run(scope, key, JSON.stringify(value));
  }
  async setIfAbsent(scope: string, key: string, value: unknown) {
    return (
      this.db
        .prepare(
          "INSERT INTO documents(scope,key,value) VALUES(?,?,?) ON CONFLICT(scope,key) DO NOTHING",
        )
        .run(scope, key, JSON.stringify(value)).changes === 1
    );
  }
  async delete(scope: string, key: string): Promise<boolean> {
    return (
      this.db
        .prepare("DELETE FROM documents WHERE scope=? AND key=?")
        .run(scope, key).changes === 1
    );
  }
  async list<T>(scope: string): Promise<T[]> {
    return this.db
      .prepare("SELECT value FROM documents WHERE scope=? ORDER BY key")
      .all(scope)
      .map((r) => JSON.parse(r.value as string) as T);
  }
  transaction<T>(f: () => Promise<T>): Promise<T> {
    return this.serial(async () => {
      this.db.exec("BEGIN IMMEDIATE");
      try {
        const result = await f();
        this.db.exec("COMMIT");
        return result;
      } catch (e) {
        this.db.exec("ROLLBACK");
        throw e;
      }
    });
  }
  close() {
    this.db.close();
  }
}

/**
 * Upstash Redis over REST, for serverless deployments. Each scope is one hash; values are JSON.
 * Single-key operations are atomic (setIfAbsent is HSETNX, delete is HDEL); `transaction` only
 * serializes within one function instance, so cross-instance invariants use setIfAbsent/delete.
 */
export class RedisStore implements DocumentStore {
  private readonly serial = queue();
  constructor(
    private readonly redis: Redis,
    private readonly prefix = "vertigo",
  ) {}
  static fromEnv(env: Record<string, string | undefined>) {
    const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
    const token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
    if (!url || !token) return null;
    return new RedisStore(new Redis({ url, token, automaticDeserialization: false }));
  }
  private hash(scope: string) {
    return `${this.prefix}:${scope}`;
  }
  async get<T>(scope: string, key: string): Promise<T | undefined> {
    const value = await this.redis.hget<string>(this.hash(scope), key);
    return value == null ? undefined : (JSON.parse(value) as T);
  }
  async set(scope: string, key: string, value: unknown) {
    await this.redis.hset(this.hash(scope), { [key]: JSON.stringify(value) });
  }
  async setIfAbsent(scope: string, key: string, value: unknown) {
    return (await this.redis.hsetnx(this.hash(scope), key, JSON.stringify(value))) === 1;
  }
  async delete(scope: string, key: string) {
    return (await this.redis.hdel(this.hash(scope), key)) === 1;
  }
  async list<T>(scope: string): Promise<T[]> {
    const all = (await this.redis.hgetall<Record<string, string>>(this.hash(scope))) ?? {};
    return Object.keys(all)
      .sort()
      .map((k) => JSON.parse(all[k]!) as T);
  }
  transaction<T>(f: () => Promise<T>): Promise<T> {
    return this.serial(f);
  }
  close() {}
}
