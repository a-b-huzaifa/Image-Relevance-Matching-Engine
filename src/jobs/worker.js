import { getOldestPendingJob, updateJob } from './store.js';
import { runIngestionJob } from './handlers/ingestionJob.js';

const MAX_ATTEMPTS = 3;
let workerTimer = null;
let isProcessing = false;

const HANDLERS = {
  ingestion: runIngestionJob,
};

/**
 * Executes a single tick of the worker loop.
 */
export async function processNextJob() {
  if (isProcessing) return;

  const job = getOldestPendingJob();
  if (!job) return;

  isProcessing = true;

  // Increment attempts and mark as processing BEFORE execution
  const currentAttempts = (job.attempts || 0) + 1;
  updateJob(job.id, {
    status: 'processing',
    attempts: currentAttempts,
  });

  console.log(`[Worker] Picked up job ${job.id} (Type: '${job.type}', Attempt: ${currentAttempts}/${MAX_ATTEMPTS})`);

  try {
    const handler = HANDLERS[job.type];
    if (!typeof handler === 'function' || !handler) {
      throw new Error(`Unrecognized job type: '${job.type}'`);
    }

    const result = await handler(job);

    updateJob(job.id, {
      status: 'done',
      result,
      error: null,
    });

    console.log(`[Worker] Job ${job.id} completed successfully with status: DONE`);
  } catch (error) {
    const errorMessage = error?.message || 'Unknown execution failure';

    if (currentAttempts < MAX_ATTEMPTS) {
      console.warn(`[Worker] Job ${job.id} failed on attempt ${currentAttempts}/${MAX_ATTEMPTS}: ${errorMessage}. Re-queuing as pending...`);
      updateJob(job.id, {
        status: 'pending',
        error: errorMessage,
      });
    } else {
      console.error(`[ALERT] Job ${job.id} (${job.type}) failed permanently after ${currentAttempts} attempts: ${errorMessage}`);
      updateJob(job.id, {
        status: 'failed',
        error: errorMessage,
      });
    }
  } finally {
    isProcessing = false;
  }
}

/**
 * Starts the worker polling loop.
 *
 * @param {number} intervalMs - Polling frequency in milliseconds (default 3000ms)
 */
export function startWorker(intervalMs = 3000) {
  if (workerTimer) {
    console.log('[Worker] Worker loop is already running.');
    return;
  }

  console.log(`[Worker] Background worker started (polling every ${intervalMs}ms).`);
  workerTimer = setInterval(() => {
    processNextJob().catch((err) => {
      console.error('[Worker] Unhandled worker loop tick error:', err);
      isProcessing = false;
    });
  }, intervalMs);
}

/**
 * Stops the worker polling loop.
 */
export function stopWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
    console.log('[Worker] Background worker stopped.');
  }
}
