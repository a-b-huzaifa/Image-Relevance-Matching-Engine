import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import http from 'http';
import { app } from '../src/index.js';
import { clearStore } from '../src/jobs/store.js';

describe('HTTP Routes Tests', () => {
  let server;
  let baseUrl;

  before(async () => {
    clearStore();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('POST /ingest should return 202 instantly with job_id and status_url', async () => {
    const res = await fetch(`${baseUrl}/ingest`, { method: 'POST' });
    assert.strictEqual(res.status, 202);

    const body = await res.json();
    assert.strictEqual(typeof body.job_id, 'string');
    assert.strictEqual(body.status, 'pending');
    assert.strictEqual(body.status_url, `/jobs/${body.job_id}`);
    assert.strictEqual(body.reused, false);
  });

  it('POST /ingest on same day should return 202 with same job_id (idempotency)', async () => {
    const res1 = await fetch(`${baseUrl}/ingest`, { method: 'POST' });
    const body1 = await res1.json();

    const res2 = await fetch(`${baseUrl}/ingest`, { method: 'POST' });
    const body2 = await res2.json();

    assert.strictEqual(res2.status, 202);
    assert.strictEqual(body2.job_id, body1.job_id);
    assert.strictEqual(body2.reused, true);
  });

  it('GET /jobs/:id should return 200 with job details', async () => {
    const triggerRes = await fetch(`${baseUrl}/ingest`, { method: 'POST' });
    const { job_id } = await triggerRes.json();

    const statusRes = await fetch(`${baseUrl}/jobs/${job_id}`);
    assert.strictEqual(statusRes.status, 200);

    const body = await statusRes.json();
    assert.strictEqual(body.id, job_id);
    assert.strictEqual(body.type, 'ingestion');
    assert.strictEqual(['pending', 'processing', 'done'].includes(body.status), true);
  });

  it('GET /jobs/:id should return 404 for unknown job_id', async () => {
    const res = await fetch(`${baseUrl}/jobs/00000000-0000-0000-0000-000000000000`);
    assert.strictEqual(res.status, 404);
    const body = await res.json();
    assert.strictEqual(body.error, 'Job not found');
  });

  it('GET /posts/999999/images should return 404 for non-existent post', async () => {
    const res = await fetch(`${baseUrl}/posts/999999/images`);
    assert.strictEqual(res.status, 404);
    const body = await res.json();
    assert.match(body.error, /not found/i);
  });

  it('GET /posts/1/images should return match response for seeded post', async () => {
    const res = await fetch(`${baseUrl}/posts/1/images`);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(['approved_by_guard', 'rejected_by_guard'].includes(body.guard_status), true);
    assert.strictEqual(typeof body.reason, 'string');
  });
});
