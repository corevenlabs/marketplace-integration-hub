import {
  Injectable,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID, createHash } from 'node:crypto';
import { DatabaseService } from '../../common/persistence/database.service.js';
import type { EnqueueInput, StoredJob } from './sync.schemas.js';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}
@Injectable()
export class JobsRepository {
  constructor(private readonly database: DatabaseService) {}
  enqueue(
    input: EnqueueInput,
    scope: string,
    immutableSnapshot = false,
  ): StoredJob {
    const key = `${scope}:${input.kind}:${input.key}:${input.dryRun ? 'preview' : 'live'}`;
    const existing = this.findKey(key);
    if (existing) {
      if (!immutableSnapshot && existing.payload !== canonical(input.payload))
        throw new ConflictException(
          'Idempotency key already used with a different payload',
        );
      return existing;
    }
    const now = Date.now();
    const id = randomUUID();
    this.database.db
      .prepare(
        `INSERT OR IGNORE INTO jobs(id,dedupe_key,kind,channel,payload,dry_run,available_at,updated_at,created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id,
        key,
        input.kind,
        input.channel,
        canonical(input.payload),
        input.dryRun ? 1 : 0,
        now,
        now,
        now,
      );
    const row = this.findKey(key)!;
    if (row.payload !== canonical(input.payload))
      throw new ConflictException('Idempotency key conflict');
    return row;
  }
  private findKey(key: string): StoredJob | undefined {
    return this.database.db
      .prepare('SELECT * FROM jobs WHERE dedupe_key=?')
      .get(key) as unknown as StoredJob | undefined;
  }
  get(id: string): StoredJob {
    const row = this.database.db
      .prepare('SELECT * FROM jobs WHERE id=?')
      .get(id) as unknown as StoredJob | undefined;
    if (!row) throw new NotFoundException('Job not found');
    return row;
  }
  list(limit = 50): StoredJob[] {
    return this.database.db
      .prepare('SELECT * FROM jobs ORDER BY created_at DESC,rowid DESC LIMIT ?')
      .all(limit) as unknown as StoredJob[];
  }
  submitted(): StoredJob | undefined {
    return this.database.db
      .prepare(
        "SELECT * FROM jobs WHERE status='submitted' AND available_at<=? ORDER BY available_at LIMIT 1",
      )
      .get(Date.now()) as unknown as StoredJob | undefined;
  }
  deferFeed(id: string): void {
    this.database.db
      .prepare('UPDATE jobs SET available_at=? WHERE id=?')
      .run(Date.now() + 60000, id);
  }
  claim(): StoredJob | undefined {
    const now = Date.now();
    this.database.db
      .prepare(
        "UPDATE jobs SET status='needs_review',error_code='INTERRUPTED_OPERATION' WHERE status='processing' AND lease_until<=?",
      )
      .run(now);
    return this.database.db
      .prepare(
        `UPDATE jobs SET status='processing',attempts=attempts+1,updated_at=?,lease_until=?
      WHERE id=(SELECT id FROM jobs WHERE status IN ('pending','retrying') AND available_at<=? ORDER BY created_at,rowid LIMIT 1) RETURNING *`,
      )
      .get(now, now + 1800000, now) as unknown as StoredJob | undefined;
  }
  finish(
    id: string,
    status: string,
    result?: unknown,
    errorCode?: string,
  ): void {
    this.database.db
      .prepare(
        'UPDATE jobs SET status=?, result=?, error_code=?,updated_at=?,lease_until=NULL WHERE id=?',
      )
      .run(
        status,
        result === undefined ? null : JSON.stringify(result),
        errorCode ?? null,
        Date.now(),
        id,
      );
  }
  retry(id: string, delay: number, code: string): void {
    this.database.db
      .prepare(
        "UPDATE jobs SET status='retrying',error_code=?,available_at=?,updated_at=?,lease_until=NULL WHERE id=?",
      )
      .run(code, Date.now() + delay, Date.now(), id);
  }
  manualRetry(id: string): StoredJob {
    const row = this.get(id);
    if (!['failed', 'simulated'].includes(row.status))
      throw new ConflictException(
        'Only failed or simulated jobs can be retried; reconcile ambiguous writes first',
      );
    this.database.db
      .prepare(
        "UPDATE jobs SET status='pending',available_at=?,error_code=NULL,attempts=0 WHERE id=? AND status IN ('failed','simulated')",
      )
      .run(Date.now(), id);
    return this.get(id);
  }
  reconcile(id: string, externalId: string): StoredJob {
    const row = this.get(id);
    if (row.status !== 'needs_review')
      throw new ConflictException('Job does not require reconciliation');
    const intent = this.database.db
      .prepare('SELECT key FROM write_intents WHERE job_id=?')
      .get(id);
    if (intent) this.saveReceipt(String(intent.key), externalId);
    this.finish(id, 'completed', { externalId, reconciled: true });
    return this.get(id);
  }
  retryAfterReview(id: string): StoredJob {
    const row = this.get(id);
    if (row.status !== 'needs_review')
      throw new ConflictException('Job does not require reconciliation');
    this.database.db.exec('BEGIN IMMEDIATE');
    try {
      this.database.db
        .prepare('DELETE FROM write_intents WHERE job_id=?')
        .run(id);
      this.database.db
        .prepare(
          "UPDATE jobs SET status='pending',available_at=?,error_code=NULL,attempts=0 WHERE id=?",
        )
        .run(Date.now(), id);
      this.database.db.exec('COMMIT');
    } catch (error) {
      this.database.db.exec('ROLLBACK');
      throw error;
    }
    return this.get(id);
  }
  digest(value: unknown): string {
    return createHash('sha256').update(canonical(value)).digest('hex');
  }
  receipt(key: string): string | undefined {
    const row = this.database.db
      .prepare('SELECT external_id FROM receipts WHERE key=?')
      .get(key);
    return row ? String(row.external_id) : undefined;
  }
  saveReceipt(key: string, id: string): void {
    this.database.db
      .prepare(
        'INSERT INTO receipts VALUES (?,?,?) ON CONFLICT(key) DO NOTHING',
      )
      .run(key, id, Date.now());
  }
  beginIntent(key: string, jobId: string): void {
    const inserted = this.database.db
      .prepare('INSERT OR IGNORE INTO write_intents VALUES (?,?)')
      .run(key, jobId);
    if (!inserted.changes)
      throw new ConflictException(
        'This order has an unresolved write intent; reconcile its original job',
      );
  }
  checkpoint(key: string): string | undefined {
    return this.database.db
      .prepare('SELECT value FROM checkpoints WHERE key=?')
      .get(key)?.value as string | undefined;
  }
  setCheckpoint(key: string, value: string): void {
    this.database.db
      .prepare(
        'INSERT INTO checkpoints VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
      )
      .run(key, value);
  }
}
