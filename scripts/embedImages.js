import 'dotenv/config';
import path from 'path';
import { fileURLToPath } from 'url';
import pool from '../src/db.js';
import { embedText } from '../src/services/embeddingService.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Builds dense vector representation text for an image record.
 *
 * Exact Concatenation Format:
 * "Subject: ${subject}. Category: ${category}. Caption: ${caption}. Visual Attributes: ${attributes.join(', ')}."
 *
 * This format provides high-level semantic anchoring (subject/category) combined with
 * rich natural language description (caption) and granular keyword tokens (attributes).
 */
export function buildImageEmbeddingInput(image) {
  const subject = image.subject || 'Unknown Subject';
  const category = image.category || 'General';
  const caption = image.caption || '';
  
  let attributesStr = '';
  if (Array.isArray(image.attributes)) {
    attributesStr = image.attributes.join(', ');
  } else if (typeof image.attributes === 'object' && image.attributes !== null) {
    attributesStr = Object.entries(image.attributes).map(([k, v]) => `${k}: ${v}`).join(', ');
  }

  return `Subject: ${subject}. Category: ${category}. Caption: ${caption}. Visual Attributes: ${attributesStr}.`;
}

async function main() {
  console.log('[EmbedImages] Starting image embedding pipeline...');
  let client;

  try {
    client = await pool.connect();

    // 1. Fetch eligible images (status = 'done' ONLY)
    const { rows: eligibleImages } = await client.query(
      `SELECT id, filename, subject, category, attributes, caption, status
       FROM images
       WHERE status = 'done'
       ORDER BY id ASC`
    );

    // 2. Fetch existing image embeddings to prevent duplicate calls/inserts
    const { rows: existingRows } = await client.query(
      `SELECT image_id FROM image_embeddings`
    );
    const existingImageIds = new Set(existingRows.map((r) => r.image_id));

    // Also count ineligible images for summary reporting
    const { rows: totalCounts } = await client.query(
      `SELECT status, COUNT(*)::int as count FROM images GROUP BY status`
    );

    let countEmbedded = 0;
    let countSkippedExisting = 0;

    const toProcess = [];
    for (const img of eligibleImages) {
      if (existingImageIds.has(img.id)) {
        countSkippedExisting++;
      } else {
        toProcess.push(img);
      }
    }

    console.log(`[EmbedImages] Total 'done' images: ${eligibleImages.length} (${countSkippedExisting} already embedded, ${toProcess.length} pending embedding).`);

    for (let i = 0; i < toProcess.length; i++) {
      const img = toProcess[i];
      const progressPrefix = `[${i + 1}/${toProcess.length}] Image ${img.filename} (ID: ${img.id})`;

      const textToEmbed = buildImageEmbeddingInput(img);
      console.log(`${progressPrefix} -> Generating embedding...`);

      try {
        const vector = await embedText(textToEmbed, img.id);

        await client.query(
          `INSERT INTO image_embeddings (image_id, embedding, created_at)
           VALUES ($1, $2::jsonb, NOW())`,
          [img.id, JSON.stringify(vector)]
        );

        countEmbedded++;
        console.log(`   └─ Successfully embedded (${vector.length} dimensions)`);
      } catch (err) {
        console.error(`   └─ Failed to embed image ${img.id}:`, err.message);
      }

      // Small pacing delay to prevent hitting rate limits
      if (i < toProcess.length - 1) {
        await sleep(1000);
      }
    }

    const { rows: totalEmbeddedCount } = await client.query(
      `SELECT COUNT(*)::int as count FROM image_embeddings`
    );

    console.log('\n========================================');
    console.log('       IMAGE EMBEDDING RUN SUMMARY      ');
    console.log('========================================');
    console.log(`Status Breakdown in DB :`, totalCounts);
    console.log(`Newly Embedded         : ${countEmbedded}`);
    console.log(`Skipped (Already Done) : ${countSkippedExisting}`);
    console.log(`Total Stored Embeddings: ${totalEmbeddedCount[0].count}`);
    console.log('========================================\n');
  } catch (error) {
    console.error('[EmbedImages] Fatal execution error:', error);
    process.exitCode = 1;
  } finally {
    if (client) client.release();
    await pool.end();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main();
}
