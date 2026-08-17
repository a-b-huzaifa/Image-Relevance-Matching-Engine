import { v4 as uuidv4 } from 'uuid';

/**
 * In-memory job store backed by a Map.
 * Key: Job ID (UUID string)
 * Value: Job Object
 */
const jobStore = new Map();

/**
 * Creates and persists a new background job record.
 *
 * @param {string} type - Job category (e.g. 'ingestion')
 * @param {Object} input - Payload parameters
 * @param {string|null} idempotencyKey - Optional idempotency key
 * @returns {Object} Newly created job object
 */
export function createJob(type, input = {}, idempotencyKey = null) {
  const id = uuidv4();
  const now = new Date().toISOString();

  const job = {
    id,
    type,
    status: 'pending', // 'pending' | 'processing' | 'done' | 'failed'
    attempts: 0,
    input,
    result: null,
    error: null,
    idempotency_key: idempotencyKey,
    created_at: now,
    updated_at: now,
  };

  jobStore.set(id, job);
  return job;
}

/**
 * Retrieves a job by its unique ID.
 *
 * @param {string} id - Job UUID
 * @returns {Object|null} Job object or null if not found
 */
export function getJob(id) {
  return jobStore.get(id) || null;
}

/**
 * Updates an existing job record.
 *
 * @param {string} id - Job UUID
 * @param {Object} changes - Key/value pairs to merge into the job
 * @returns {Object|null} Updated job object or null
 */
export function updateJob(id, changes = {}) {
  const existing = jobStore.get(id);
  if (!existing) return null;

  const updated = {
    ...existing,
    ...changes,
    updated_at: new Date().toISOString(),
  };

  jobStore.set(id, updated);
  return updated;
}

/**
 * Finds the most recent job matching a specific idempotency key.
 *
 * @param {string} key - Idempotency key
 * @returns {Object|null} Matching job or null
 */
export function findJobByIdempotencyKey(key) {
  if (!key) return null;

  for (const job of jobStore.values()) {
    if (job.idempotency_key === key) {
      return job;
    }
  }
  return null;
}

/**
 * Finds the oldest pending job waiting in the queue.
 *
 * @returns {Object|null} Oldest pending job or null
 */
export function getOldestPendingJob() {
  let oldest = null;

  for (const job of jobStore.values()) {
    if (job.status === 'pending') {
      if (!oldest || new Date(job.created_at) < new Date(oldest.created_at)) {
        oldest = job;
      }
    }
  }

  return oldest;
}

/**
 * Returns all jobs in memory (for debugging/monitoring)
 */
export function getAllJobs() {
  return Array.from(jobStore.values());
}

/**
 * Resets the in-memory store (useful in tests)
 */
export function clearStore() {
  jobStore.clear();
}
