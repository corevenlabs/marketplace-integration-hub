import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/** Local durable storage. One installation per client; use a persistent disk. */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly db: DatabaseSync;
  private readonly key?: Buffer;

  constructor(config: ConfigService) {
    const path = config.get<string>('DATABASE_PATH', 'data/integration.sqlite');
    if (path !== ':memory:')
      mkdirSync(dirname(resolve(path)), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path);
    if (path !== ':memory:') chmodSync(path, 0o600);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS secrets (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS oauth_sessions (state TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS locks (key TEXT PRIMARY KEY, owner TEXT NOT NULL, expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY, dedupe_key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL,
        channel TEXT NOT NULL, payload TEXT NOT NULL, dry_run INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
        available_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, created_at INTEGER NOT NULL,
        result TEXT, error_code TEXT, lease_until INTEGER
      );
      CREATE INDEX IF NOT EXISTS jobs_pending ON jobs(status, available_at);
      CREATE TABLE IF NOT EXISTS receipts (key TEXT PRIMARY KEY, external_id TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS write_intents (key TEXT PRIMARY KEY, job_id TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS checkpoints (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT OR IGNORE INTO schema_migrations VALUES (1);`);
    const key = config.get<string>('TOKEN_ENCRYPTION_KEY');
    if (key) {
      if (!/^[a-f\d]{64}$/i.test(key))
        throw new Error(
          'TOKEN_ENCRYPTION_KEY must contain 64 hexadecimal characters',
        );
      this.key = Buffer.from(key, 'hex');
    }
  }

  seal(value: unknown): string {
    if (!this.key)
      throw new Error(
        'TOKEN_ENCRYPTION_KEY is required for persistent authorization',
      );
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const data = Buffer.concat([
      cipher.update(JSON.stringify(value)),
      cipher.final(),
    ]);
    return [iv, cipher.getAuthTag(), data]
      .map((v) => v.toString('base64url'))
      .join('.');
  }

  unseal<T>(value: string): T {
    if (!this.key)
      throw new Error(
        'TOKEN_ENCRYPTION_KEY is required for persistent authorization',
      );
    const [iv, tag, data] = value
      .split('.')
      .map((v) => Buffer.from(v, 'base64url'));
    const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
    decipher.setAuthTag(tag);
    return JSON.parse(
      Buffer.concat([decipher.update(data), decipher.final()]).toString(),
    ) as T;
  }

  getSecret<T>(key: string): T | null {
    const row = this.db
      .prepare('SELECT value FROM secrets WHERE key=?')
      .get(key);
    return row ? this.unseal<T>(String(row.value)) : null;
  }
  putSecret(key: string, value: unknown): void {
    this.db
      .prepare(
        'INSERT INTO secrets VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
      )
      .run(key, this.seal(value));
  }
  deleteSecret(key: string): void {
    this.db.prepare('DELETE FROM secrets WHERE key=?').run(key);
  }

  acquire(key: string, owner: string, ttl: number): boolean {
    const now = Date.now();
    return (
      this.db
        .prepare(
          `INSERT INTO locks VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET owner=excluded.owner,
      expires_at=excluded.expires_at WHERE locks.expires_at<=?`,
        )
        .run(key, owner, now + ttl, now).changes === 1
    );
  }
  release(key: string, owner: string): void {
    this.db
      .prepare('DELETE FROM locks WHERE key=? AND owner=?')
      .run(key, owner);
  }
  onModuleDestroy(): void {
    this.db.close();
  }
}
