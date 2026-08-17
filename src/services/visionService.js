import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { z } from 'zod';

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.warn('[VisionService] Warning: GEMINI_API_KEY is not set in environment.');
}

const genAI = new GoogleGenerativeAI(apiKey || '');
export const VISION_MODEL_NAME = process.env.GEMINI_VISION_MODEL || 'gemini-3.6-flash';

// Zod validation schema strictly enforcing required fields and types (attributes normalized to string[])
export const ImageClassificationSchema = z.object({
  subject: z.string().min(1, 'Subject cannot be empty'),
  category: z.string().min(1, 'Category cannot be empty'),
  attributes: z
    .union([
      z.array(z.string()),
      z.record(z.string(), z.any()).transform((obj) =>
        Object.entries(obj).map(([k, v]) => `${k}: ${v}`)
      ),
    ])
    .transform((val) => (Array.isArray(val) ? val.map(String) : [String(val)]))
    .refine((arr) => arr.length > 0, 'Attributes array must have at least one entry'),
  caption: z.string().min(1, 'Caption cannot be empty'),
  confidence: z.number().min(0).max(1),
});

/**
 * Helper to pause execution
 */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Maps file extension to standard image MIME type
 */
function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    default:
      return 'image/jpeg';
  }
}

/**
 * Extracts and parses JSON from raw model text response
 */
function parseJsonResponse(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('Empty or non-string response received from vision model');
  }

  // Remove markdown code fences if present (```json ... ``` or ``` ...)
  let cleaned = rawText.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  }

  return JSON.parse(cleaned);
}

/**
 * Executes a single API call to Gemini with rate-limit (429) backoff handling
 */
async function executeWithRateLimitRetry(model, contentParts, maxRateLimitRetries = 3) {
  for (let attempt = 1; attempt <= maxRateLimitRetries; attempt++) {
    try {
      const result = await model.generateContent(contentParts);
      return result;
    } catch (err) {
      const isRateLimit =
        err.message?.includes('429') ||
        err.message?.includes('Quota exceeded') ||
        err.message?.includes('ResourceExhausted');

      if (isRateLimit && attempt < maxRateLimitRetries) {
        // Check if error specifies retry delay in seconds
        const match = err.message.match(/retry in (\d+(\.\d+)?)s/i) || err.message.match(/retryDelay":"(\d+)s"/i);
        const waitSeconds = match ? Math.ceil(parseFloat(match[1])) + 2 : 20;
        console.warn(`[VisionService] Rate limit (429) hit. Backing off for ${waitSeconds}s before retrying (Attempt ${attempt}/${maxRateLimitRetries})...`);
        await sleep(waitSeconds * 1000);
        continue;
      }
      throw err;
    }
  }
}

/**
 * Core call to Gemini Vision model
 */
async function callGeminiVision(imagePath, isRetry = false) {
  const model = genAI.getGenerativeModel({
    model: VISION_MODEL_NAME,
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: isRetry ? 0.1 : 0.2,
    },
  });

  const imageBuffer = await fs.readFile(imagePath);
  const mimeType = getMimeType(imagePath);

  const imagePart = {
    inlineData: {
      data: imageBuffer.toString('base64'),
      mimeType,
    },
  };

  const standardPrompt = `Analyze this image and extract structured metadata for an editorial image library.
You MUST output a single valid JSON object strictly matching this schema:
{
  "subject": "Primary animal or subject depicted (e.g. 'Red Fox', 'Arctic Wolf', 'Brown Bear', 'Whitetail Deer', 'Golden Retriever')",
  "category": "High level category (e.g. 'fox', 'wolf', 'bear', 'deer', 'dog')",
  "attributes": ["array", "of", "descriptive", "visual", "keywords", "such as setting, action, color, lighting"],
  "caption": "A concise, factual 1-2 sentence description of what is depicted in the image.",
  "confidence": 0.95
}
Note: confidence must be a float between 0.0 and 1.0 representing your certainty in the identification and quality of the visual match.`;

  const retryPrompt = `CRITICAL RETRY: Return ONLY a single raw valid JSON object with NO markdown formatting, NO backticks, and NO surrounding text.
The JSON object MUST contain EXACTLY these keys with correct types:
- "subject": string (non-empty)
- "category": string (non-empty)
- "attributes": array of strings (at least 1 item)
- "caption": string (non-empty)
- "confidence": number between 0.0 and 1.0

Example:
{"subject":"Red Fox","category":"fox","attributes":["snow","running","winter","wildlife"],"caption":"A red fox sprinting across a snowy meadow.","confidence":0.95}`;

  const prompt = isRetry ? retryPrompt : standardPrompt;

  const result = await executeWithRateLimitRetry(model, [prompt, imagePart]);
  const response = await result.response;
  const rawText = response.text();

  const parsed = parseJsonResponse(rawText);
  return ImageClassificationSchema.parse(parsed);
}

/**
 * Classifies an image file, validates structure with Zod, and retries once if validation fails.
 *
 * @param {string} imagePath - Absolute or relative path to image file
 * @returns {Promise<{ subject: string, category: string, attributes: string[], caption: string, confidence: number }>}
 */
export async function classifyImage(imagePath) {
  // Attempt 1: Standard inference
  try {
    return await callGeminiVision(imagePath, false);
  } catch (firstError) {
    console.warn(`[VisionService] Initial classification attempt failed for ${path.basename(imagePath)}: ${firstError.message}. Retrying with stricter instructions...`);

    // Attempt 2: Stricter retry
    try {
      return await callGeminiVision(imagePath, true);
    } catch (retryError) {
      throw new Error(`Vision classification failed after retry for '${path.basename(imagePath)}': ${retryError.message}`);
    }
  }
}
