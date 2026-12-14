import { afterEach, describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseService } from './database.service.js';
import { JobsRepository } from '../../modules/sync/jobs.repository.js';

describe('durable installation storage', () => {
  const databases: DatabaseService[] = [];
  const paths: string[] = [];
  const open = (path = ':memory:') => {
    const db = new DatabaseService(
      new ConfigService({
        DATABASE_PATH: path,
        TOKEN_ENCRYPTION_KEY: 'a'.repeat(64),
      }),
    );
    databases.push(db);
    return db;
  };
  afterEach(() => {
    for (const db of databases.splice(0)) db.onModuleDestroy();
    for (const path of paths.splice(0))
      rmSync(path, { recursive: true, force: true });
  });
  it('preserves encrypted authorization across restarts without plaintext on disk', () => {
    const path = mkdtempSync(join(tmpdir(), 'marketplace-'));
    paths.push(path);
    const file = join(path, 'store.db');
    const db = open(file);
    db.putSecret('seller', { refreshToken: 'sensitive-refresh' });
    db.onModuleDestroy();
    databases.splice(databases.indexOf(db), 1);
    expect(readFileSync(file).includes(Buffer.from('sensitive-refresh'))).toBe(
      false,
    );
    expect(open(file).getSecret('seller')).toEqual({
      refreshToken: 'sensitive-refresh',
    });
  });
  it('rejects tampered ciphertext and missing encryption keys', () => {
    const db = open();
    const sealed = db.seal({ token: 'private' });
    expect(() => db.unseal(`${sealed.slice(0, -3)}xxx`)).toThrow();
    const noKey = new DatabaseService(
      new ConfigService({ DATABASE_PATH: ':memory:' }),
    );
    databases.push(noKey);
    expect(() => noKey.putSecret('key', 'secret')).toThrow(
      'TOKEN_ENCRYPTION_KEY',
    );
  });
  it('claims each job once, rejects conflicting keys and isolates preview from live', () => {
    const repo = new JobsRepository(open());
    const input = {
      channel: 'mercadolibre' as const,
      kind: 'inventory' as const,
      key: 'one',
      payload: { sku: 'A' },
      dryRun: true,
    };
    const one = repo.enqueue(input, 'client:seller');
    expect(repo.enqueue(input, 'client:seller').id).toBe(one.id);
    expect(() =>
      repo.enqueue({ ...input, payload: { sku: 'B' } }, 'client:seller'),
    ).toThrow('different payload');
    expect(repo.claim()?.id).toBe(one.id);
    expect(repo.claim()).toBeUndefined();
    expect(
      repo.enqueue({ ...input, dryRun: false }, 'client:seller').id,
    ).not.toBe(one.id);
  });
  it('marks interrupted jobs for reconciliation instead of replaying them', () => {
    const db = open();
    const repo = new JobsRepository(db);
    const job = repo.enqueue(
      {
        channel: 'ripley',
        kind: 'erp.invoice',
        key: 'invoice',
        payload: {},
        dryRun: false,
      },
      'client',
    );
    repo.claim();
    db.db.prepare('UPDATE jobs SET lease_until=0 WHERE id=?').run(job.id);
    expect(repo.claim()).toBeUndefined();
    expect(repo.get(job.id).status).toBe('needs_review');
    expect(() => repo.manualRetry(job.id)).toThrow('reconcile');
  });
  it('persists optional undefined fields as valid JSON and ignores object key order', () => {
    const repo = new JobsRepository(open());
    const input = {
      channel: 'mercadolibre' as const,
      kind: 'order.import' as const,
      key: 'optional',
      payload: { order: { id: '1', shipping: undefined } },
      dryRun: true,
    };
    const job = repo.enqueue(input, 'client');
    expect(JSON.parse(job.payload)).toEqual({ order: { id: '1' } });
    expect(
      repo.enqueue(
        { ...input, payload: { order: { shipping: undefined, id: '1' } } },
        'client',
      ).id,
    ).toBe(job.id);
  });
  it('shares exclusion locks across database connections', () => {
    const path = mkdtempSync(join(tmpdir(), 'marketplace-'));
    paths.push(path);
    const first = open(join(path, 'store.db'));
    const second = open(join(path, 'store.db'));
    expect(first.acquire('worker', 'one', 10000)).toBe(true);
    expect(second.acquire('worker', 'two', 10000)).toBe(false);
    second.release('worker', 'two');
    expect(second.acquire('worker', 'two', 10000)).toBe(false);
    first.release('worker', 'one');
    expect(second.acquire('worker', 'two', 10000)).toBe(true);
  });
});
