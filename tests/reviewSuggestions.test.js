/**
 * Integration Test Suite for Human Editorial Review API.
 * Executes against the PostgreSQL database configured via DATABASE_URL,
 * creating isolated test records and cleaning them up after test execution.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import http from 'http';
import pool from '../src/db.js';
import { app } from '../src/index.js';

describe('Review Suggestions API Integration Tests', () => {
  let server;
  let baseUrl;
  const createdSuggestionIds = [];

  before(async () => {
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    // Clean up temporary test suggestions
    if (createdSuggestionIds.length > 0) {
      await pool.query(`DELETE FROM suggestions WHERE id = ANY($1::int[])`, [createdSuggestionIds]);
    }
    await new Promise((resolve) => server.close(resolve));
  });

  // Helper to seed an isolated test suggestion
  async function seedTestSuggestion(initialStatus = 'pending', guardStatus = 'approved_by_guard') {
    // Ensure we have a valid post_id and image_id
    const postRes = await pool.query(`SELECT id FROM posts LIMIT 1`);
    const imageRes = await pool.query(`SELECT id FROM images WHERE status = 'done' LIMIT 1`);

    const postId = postRes.rows[0]?.id || 1;
    const imageId = imageRes.rows[0]?.id || 1;

    const res = await pool.query(
      `INSERT INTO suggestions (post_id, image_id, similarity_score, guard_status, guard_reason, reviewed_status, created_at)
       VALUES ($1, $2, 0.88, $3, 'High semantic similarity with target animal', $4, NOW())
       RETURNING id`,
      [postId, imageId, guardStatus, initialStatus]
    );

    const id = res.rows[0].id;
    createdSuggestionIds.push(id);
    return id;
  }

  it('GET /suggestions should list suggestions with joined metadata', async () => {
    const testId = await seedTestSuggestion('pending');

    const res = await fetch(`${baseUrl}/suggestions`);
    assert.strictEqual(res.status, 200);

    const body = await res.json();
    assert.strictEqual(Array.isArray(body), true);
    assert.strictEqual(body.length > 0, true);

    const item = body.find((s) => s.id === testId);
    assert.strictEqual(!!item, true);
    assert.strictEqual(typeof item.post_title, 'string');
    assert.strictEqual(typeof item.image_filename, 'string');
    assert.strictEqual(item.reviewed_status, 'pending');
  });

  it('GET /suggestions?reviewed_status=pending should filter correctly', async () => {
    const res = await fetch(`${baseUrl}/suggestions?reviewed_status=pending`);
    assert.strictEqual(res.status, 200);

    const body = await res.json();
    assert.strictEqual(Array.isArray(body), true);
    for (const item of body) {
      assert.strictEqual(item.reviewed_status, 'pending');
    }
  });

  it('GET /suggestions/:id should return complete joined details', async () => {
    const testId = await seedTestSuggestion('pending');

    const res = await fetch(`${baseUrl}/suggestions/${testId}`);
    assert.strictEqual(res.status, 200);

    const body = await res.json();
    assert.strictEqual(body.id, testId);
    assert.strictEqual(typeof body.post.title, 'string');
    assert.strictEqual(typeof body.post.body, 'string');
    assert.strictEqual(typeof body.image.filename, 'string');
    assert.strictEqual(typeof body.image.subject === 'string' || body.image.subject === null, true);
  });

  it('POST /suggestions/:id/approve should approve a pending suggestion', async () => {
    const testId = await seedTestSuggestion('pending');

    const res = await fetch(`${baseUrl}/suggestions/${testId}/approve`, {
      method: 'POST',
    });
    assert.strictEqual(res.status, 200);

    const body = await res.json();
    assert.strictEqual(body.suggestion.reviewed_status, 'approved');

    // Verify reflection in GET /suggestions/:id
    const verifyRes = await fetch(`${baseUrl}/suggestions/${testId}`);
    const verifyBody = await verifyRes.json();
    assert.strictEqual(verifyBody.reviewed_status, 'approved');
  });

  it('POST /suggestions/:id/approve on already-reviewed suggestion should return 400', async () => {
    const testId = await seedTestSuggestion('pending');

    // First approval succeeds
    const firstRes = await fetch(`${baseUrl}/suggestions/${testId}/approve`, { method: 'POST' });
    assert.strictEqual(firstRes.status, 200);

    // Second approval attempt is rejected
    const secondRes = await fetch(`${baseUrl}/suggestions/${testId}/approve`, { method: 'POST' });
    assert.strictEqual(secondRes.status, 400);

    const body = await secondRes.json();
    assert.match(body.error, /already been reviewed/i);
  });

  it('POST /suggestions/:id/reject with a note should store the review note and reject re-review', async () => {
    const testId = await seedTestSuggestion('pending');
    const rejectNote = 'Image angle is slightly misaligned with article focus';

    const res = await fetch(`${baseUrl}/suggestions/${testId}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: rejectNote }),
    });
    assert.strictEqual(res.status, 200);

    const body = await res.json();
    assert.strictEqual(body.suggestion.reviewed_status, 'rejected');
    assert.strictEqual(body.suggestion.review_note, rejectNote);

    // Verify reflection in GET /suggestions/:id
    const verifyRes = await fetch(`${baseUrl}/suggestions/${testId}`);
    const verifyBody = await verifyRes.json();
    assert.strictEqual(verifyBody.reviewed_status, 'rejected');
    assert.strictEqual(verifyBody.review_note, rejectNote);

    // Attempting to approve after rejection should also return 400
    const reApproveRes = await fetch(`${baseUrl}/suggestions/${testId}/approve`, { method: 'POST' });
    assert.strictEqual(reApproveRes.status, 400);
    const reApproveBody = await reApproveRes.json();
    assert.match(reApproveBody.error, /already been reviewed/i);
  });
});
