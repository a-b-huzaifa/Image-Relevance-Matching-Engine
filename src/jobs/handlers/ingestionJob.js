import path from 'path';
import { fileURLToPath } from 'url';
import pool from '../../db.js';
import { classifyImage, VISION_MODEL_NAME } from '../../services/visionService.js';
import { logAiCost } from '../../services/costService.js';
import { embedText } from '../../services/embeddingService.js';
import { buildImageEmbeddingInput } from '../../../scripts/embedImages.js';
import { buildPostEmbeddingInput } from '../../../scripts/embedPosts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Ingestion Job Handler:
 * 1. Scans and classifies all 'pending' images via Vision model.
 * 2. Generates embeddings for all newly-classified 'done' images.
 * 3. Generates embeddings for all posts that lack embeddings.
 *
 * @param {Object} job - Job record
 * @returns {Promise<Object>} Summary of ingestion actions
 */
export async function runIngestionJob(job) {
  const imagesDir = path.resolve(__dirname, '../../..', process.env.IMAGE_DIR || 'corpus/images');
  console.log(`[Job ${job.id}] Starting ingestion run (Image dir: ${imagesDir})...`);

  const client = await pool.connect();
  try {
    let classifiedDone = 0;
    let classifiedFlagged = 0;
    let classifiedFailed = 0;
    let embeddedImages = 0;
    let embeddedPosts = 0;

    // ----------------------------------------------------
    // Step 1: Classify Pending Images
    // ----------------------------------------------------
    const { rows: pendingImages } = await client.query(
      `SELECT id, filename FROM images WHERE status = 'pending' ORDER BY id ASC`
    );

    console.log(`[Job ${job.id}] Found ${pendingImages.length} pending image(s) to classify.`);

    for (let i = 0; i < pendingImages.length; i++) {
      const img = pendingImages[i];
      const imagePath = path.join(imagesDir, img.filename);

      try {
        const result = await classifyImage(imagePath);
        await logAiCost('vision', VISION_MODEL_NAME, null, img.id);

        const isHighConfidence = result.confidence >= 0.6;
        const status = isHighConfidence ? 'done' : 'flagged';

        await client.query(
          `UPDATE images
           SET subject = $1,
               category = $2,
               attributes = $3::jsonb,
               caption = $4,
               confidence = $5,
               status = $6,
               error_message = NULL
           WHERE id = $7`,
          [
            result.subject,
            result.category,
            JSON.stringify(result.attributes),
            result.caption,
            result.confidence,
            status,
            img.id,
          ]
        );

        if (isHighConfidence) {
          classifiedDone++;
        } else {
          classifiedFlagged++;
        }
      } catch (err) {
        classifiedFailed++;
        console.error(`[Job ${job.id}] Classification failed for ${img.filename}:`, err.message);

        await client.query(
          `UPDATE images
           SET status = 'failed',
               error_message = $1
           WHERE id = $2`,
          [err.message, img.id]
        );
      }

      if (i < pendingImages.length - 1) {
        await sleep(1000);
      }
    }

    // ----------------------------------------------------
    // Step 2: Embed Eligible Images Without Embeddings
    // ----------------------------------------------------
    const { rows: imagesToEmbed } = await client.query(
      `SELECT id, filename, subject, category, attributes, caption, status
       FROM images
       WHERE status = 'done'
         AND id NOT IN (SELECT image_id FROM image_embeddings)
       ORDER BY id ASC`
    );

    console.log(`[Job ${job.id}] Found ${imagesToEmbed.length} done image(s) needing embeddings.`);

    for (let i = 0; i < imagesToEmbed.length; i++) {
      const img = imagesToEmbed[i];
      const textToEmbed = buildImageEmbeddingInput(img);

      try {
        const vector = await embedText(textToEmbed, img.id);

        await client.query(
          `INSERT INTO image_embeddings (image_id, embedding, created_at)
           VALUES ($1, $2::jsonb, NOW())`,
          [img.id, JSON.stringify(vector)]
        );

        embeddedImages++;
      } catch (err) {
        console.error(`[Job ${job.id}] Embedding failed for image ${img.id}:`, err.message);
      }

      if (i < imagesToEmbed.length - 1) {
        await sleep(1000);
      }
    }

    // ----------------------------------------------------
    // Step 3: Embed Posts Without Embeddings
    // ----------------------------------------------------
    const { rows: postsToEmbed } = await client.query(
      `SELECT id, title, body
       FROM posts
       WHERE id NOT IN (SELECT post_id FROM post_embeddings)
       ORDER BY id ASC`
    );

    console.log(`[Job ${job.id}] Found ${postsToEmbed.length} post(s) needing embeddings.`);

    for (let i = 0; i < postsToEmbed.length; i++) {
      const post = postsToEmbed[i];
      const textToEmbed = buildPostEmbeddingInput(post);

      try {
        const vector = await embedText(textToEmbed, null);

        await client.query(
          `INSERT INTO post_embeddings (post_id, embedding, created_at)
           VALUES ($1, $2::jsonb, NOW())`,
          [post.id, JSON.stringify(vector)]
        );

        embeddedPosts++;
      } catch (err) {
        console.error(`[Job ${job.id}] Embedding failed for post ${post.id}:`, err.message);
      }

      if (i < postsToEmbed.length - 1) {
        await sleep(1000);
      }
    }

    const summary = {
      classifiedDone,
      classifiedFlagged,
      classifiedFailed,
      embeddedImages,
      embeddedPosts,
      completedAt: new Date().toISOString(),
    };

    console.log(`[Job ${job.id}] Ingestion complete:`, summary);
    return summary;
  } finally {
    client.release();
  }
}
