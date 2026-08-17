import express from 'express';
import { generateDailyIdempotencyKey } from '../jobs/idempotency.js';
import { createJob, findJobByIdempotencyKey } from '../jobs/store.js';

const router = express.Router();

/**
 * POST /ingest
 * Triggers an asynchronous ingestion job with daily idempotency check.
 */
router.post('/ingest', (req, res) => {
  const idempotencyKey = generateDailyIdempotencyKey('ingestion');

  // Check if a non-failed job with today's key already exists
  const existingJob = findJobByIdempotencyKey(idempotencyKey);
  if (existingJob && existingJob.status !== 'failed') {
    return res.status(202).json({
      job_id: existingJob.id,
      status: existingJob.status,
      status_url: `/jobs/${existingJob.id}`,
      reused: true,
      message: 'Ingestion job already scheduled or completed for today.',
    });
  }

  // Create new background job
  const newJob = createJob('ingestion', {}, idempotencyKey);

  return res.status(202).json({
    job_id: newJob.id,
    status: newJob.status,
    status_url: `/jobs/${newJob.id}`,
    reused: false,
    message: 'Ingestion job accepted and queued for processing.',
  });
});

export default router;
