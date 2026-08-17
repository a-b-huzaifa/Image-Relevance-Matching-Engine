import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import { createJob, getJob, updateJob, findJobByIdempotencyKey, clearStore, getOldestPendingJob } from '../src/jobs/store.js';
import { generateDailyIdempotencyKey } from '../src/jobs/idempotency.js';

describe('Job Store & Idempotency Tests', () => {
  beforeEach(() => {
    clearStore();
  });

  it('should create and retrieve a job', () => {
    const job = createJob('ingestion', { source: 'test' }, 'test-key-1');
    assert.strictEqual(job.type, 'ingestion');
    assert.strictEqual(job.status, 'pending');
    assert.strictEqual(job.attempts, 0);

    const retrieved = getJob(job.id);
    assert.deepStrictEqual(retrieved, job);
  });

  it('should update job status and result', () => {
    const job = createJob('ingestion');
    const updated = updateJob(job.id, {
      status: 'done',
      result: { processed: 10 },
    });

    assert.strictEqual(updated.status, 'done');
    assert.strictEqual(updated.result.processed, 10);
    assert.strictEqual(getJob(job.id).status, 'done');
  });

  it('should find job by idempotency key', () => {
    const key = generateDailyIdempotencyKey('ingestion');
    const job = createJob('ingestion', {}, key);

    const found = findJobByIdempotencyKey(key);
    assert.strictEqual(found.id, job.id);
  });

  it('should retrieve oldest pending job in FIFO order', () => {
    const job1 = createJob('ingestion', { order: 1 });
    const job2 = createJob('ingestion', { order: 2 });

    const oldest = getOldestPendingJob();
    assert.strictEqual(oldest.id, job1.id);
  });

  it('should generate consistent daily idempotency key on same day and different on different days', () => {
    const date1 = new Date('2026-08-18T10:00:00Z');
    const date2 = new Date('2026-08-18T22:30:00Z');
    const date3 = new Date('2026-08-19T01:00:00Z');

    const key1 = generateDailyIdempotencyKey('ingestion', date1);
    const key2 = generateDailyIdempotencyKey('ingestion', date2);
    const key3 = generateDailyIdempotencyKey('ingestion', date3);

    assert.strictEqual(key1, key2);
    assert.notStrictEqual(key1, key3);
  });
});
