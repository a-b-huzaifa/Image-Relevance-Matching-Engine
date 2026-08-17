import 'dotenv/config';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { logAiCost } from './costService.js';

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.warn('[EmbeddingService] Warning: GEMINI_API_KEY is not set in environment.');
}

const genAI = new GoogleGenerativeAI(apiKey || '');
export const EMBEDDING_MODEL_NAME = process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Generates dense vector embeddings for a given input text string using Gemini Embedding model.
 * Logs the API inference cost on every call.
 *
 * @param {string} text - Input text content to embed
 * @param {number|null} relatedImageId - Optional image ID foreign key
 * @returns {Promise<number[]>} Array of floating-point embedding dimensions
 */
export async function embedText(text, relatedImageId = null) {
  if (!text || typeof text !== 'string' || text.trim().length === 0) {
    throw new Error('Cannot generate embedding for empty or invalid text');
  }

  const model = genAI.getGenerativeModel({ model: EMBEDDING_MODEL_NAME });

  let result;
  const maxRetries = 3;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      result = await model.embedContent(text);
      break;
    } catch (err) {
      const isRateLimit =
        err.message?.includes('429') ||
        err.message?.includes('Quota exceeded') ||
        err.message?.includes('ResourceExhausted');

      if (isRateLimit && attempt < maxRetries) {
        const match = err.message.match(/retry in (\d+(\.\d+)?)s/i) || err.message.match(/retryDelay":"(\d+)s"/i);
        const waitSeconds = match ? Math.ceil(parseFloat(match[1])) + 2 : 15;
        console.warn(`[EmbeddingService] Rate limit hit. Waiting ${waitSeconds}s before retrying (Attempt ${attempt}/${maxRetries})...`);
        await sleep(waitSeconds * 1000);
        continue;
      }
      throw new Error(`Embedding generation failed: ${err.message}`);
    }
  }

  if (!result?.embedding?.values || !Array.isArray(result.embedding.values)) {
    throw new Error('Embedding model returned invalid or empty vector values');
  }

  // Log AI Cost
  try {
    await logAiCost('embedding', EMBEDDING_MODEL_NAME, null, relatedImageId);
  } catch (costErr) {
    console.warn('[EmbeddingService] Failed to log AI cost:', costErr.message);
  }

  return result.embedding.values;
}
