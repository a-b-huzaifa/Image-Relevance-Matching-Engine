import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import pool from '../db.js';

/**
 * Estimated standard API costs (USD) per inference call for accounting/auditing.
 * Gemini 1.5/2.5 Flash costs approx $0.00002 - $0.0001 per image inference on standard tier.
 */
export const ESTIMATED_COSTS = {
  'gemini-1.5-flash': 0.00004,
  'gemini-2.0-flash': 0.00004,
  'gemini-2.5-flash': 0.00004,
  'gemini-3.6-flash': 0.00004,
  'gemini-flash-latest': 0.00004,
  'text-embedding-004': 0.00001,
  'gemini-embedding-001': 0.00001,
};

/**
 * Logs an AI inference call to PostgreSQL ai_costs table and optionally appends to the cost log file.
 *
 * @param {string} callType - e.g. 'vision', 'embedding', 'guard'
 * @param {string} modelName - e.g. 'gemini-1.5-flash'
 * @param {number|null} costEstimate - Estimated cost in USD
 * @param {number|null} relatedImageId - Optional image ID foreign key
 * @returns {Promise<Object>} Inserted ai_costs row
 */
export async function logAiCost(callType, modelName, costEstimate = null, relatedImageId = null) {
  const estimatedCost = costEstimate !== null ? costEstimate : (ESTIMATED_COSTS[modelName] ?? 0.0);

  const queryText = `
    INSERT INTO ai_costs (call_type, model_name, cost_estimate, related_image_id, created_at)
    VALUES ($1, $2, $3, $4, NOW())
    RETURNING id, call_type, model_name, cost_estimate, related_image_id, created_at
  `;

  const result = await pool.query(queryText, [callType, modelName, estimatedCost, relatedImageId]);
  const record = result.rows[0];

  // Also append to JSONL log file if COST_LOG_PATH is configured
  if (process.env.COST_LOG_PATH) {
    try {
      const logDir = path.dirname(process.env.COST_LOG_PATH);
      await fs.mkdir(logDir, { recursive: true });
      const logLine = JSON.stringify({
        id: record.id,
        callType,
        modelName,
        costEstimate: estimatedCost,
        relatedImageId,
        timestamp: record.created_at,
      }) + '\n';
      await fs.appendFile(process.env.COST_LOG_PATH, logLine, 'utf8');
    } catch (logErr) {
      console.warn('[CostService] Failed to write to JSONL cost log:', logErr.message);
    }
  }

  return record;
}
