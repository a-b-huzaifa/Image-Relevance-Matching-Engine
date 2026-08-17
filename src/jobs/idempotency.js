import crypto from 'crypto';

/**
 * Generates a deterministic daily idempotency key for a given job type.
 * Ensures that re-triggering the same job within the same calendar day returns the existing job.
 *
 * Format: "ingestion:YYYY-MM-DD" or SHA-256 hash
 *
 * @param {string} jobType - e.g. 'ingestion'
 * @param {Date} date - Reference date (defaults to now)
 * @returns {string} Idempotency key string
 */
export function generateDailyIdempotencyKey(jobType, date = new Date()) {
  const dateStr = date.toISOString().split('T')[0]; // "YYYY-MM-DD"
  const rawKey = `${jobType}:${dateStr}`;
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}
