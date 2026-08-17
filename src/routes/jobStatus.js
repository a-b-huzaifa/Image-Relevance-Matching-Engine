import express from 'express';
import { getJob } from '../jobs/store.js';

const router = express.Router();

/**
 * GET /jobs/:id
 * Returns current status, attempt count, and result of a background job.
 */
router.get('/jobs/:id', (req, res) => {
  const { id } = req.params;
  const job = getJob(id);

  if (!job) {
    return res.status(404).json({
      error: 'Job not found',
      job_id: id,
    });
  }

  return res.status(200).json({
    id: job.id,
    type: job.type,
    status: job.status,
    attempts: job.attempts,
    result: job.result,
    error: job.error,
    created_at: job.created_at,
    updated_at: job.updated_at,
  });
});

export default router;
