import 'dotenv/config';
import path from 'path';
import { fileURLToPath } from 'url';
import pool from '../src/db.js';
import { classifyImage, VISION_MODEL_NAME } from '../src/services/visionService.js';
import { logAiCost } from '../src/services/costService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const imagesDir = path.resolve(__dirname, '..', process.env.IMAGE_DIR || 'corpus/images');
  console.log(`[Classify] Scanning database for pending images... (Image directory: ${imagesDir})`);

  let client;
  try {
    client = await pool.connect();

    // Reset any previous failed images back to pending to allow re-classification
    await client.query(`UPDATE images SET status = 'pending' WHERE status = 'failed'`);

    const { rows: pendingImages } = await client.query(
      `SELECT id, filename FROM images WHERE status = 'pending' ORDER BY id ASC`
    );

    if (pendingImages.length === 0) {
      console.log('[Classify] No pending images found in database. All images have already been processed.');
      return;
    }

    console.log(`[Classify] Found ${pendingImages.length} pending image(s) to process.\n`);

    let countDone = 0;
    let countFlagged = 0;
    let countFailed = 0;

    for (let i = 0; i < pendingImages.length; i++) {
      const { id, filename } = pendingImages[i];
      const imagePath = path.join(imagesDir, filename);
      const progressPrefix = `[${i + 1}/${pendingImages.length}] ${filename} (ID: ${id})`;

      console.log(`${progressPrefix} -> Classifying...`);

      try {
        // 1. Call Vision Model
        const result = await classifyImage(imagePath);

        // 2. Log AI Inference Cost
        await logAiCost('vision', VISION_MODEL_NAME, null, id);

        // 3. Determine status based on confidence threshold (0.6)
        const isHighConfidence = result.confidence >= 0.6;
        const newStatus = isHighConfidence ? 'done' : 'flagged';

        // 4. Update image row in database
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
            newStatus,
            id,
          ]
        );

        if (isHighConfidence) {
          countDone++;
          console.log(`   └─ Status: DONE | Subject: "${result.subject}" | Confidence: ${result.confidence.toFixed(2)}`);
        } else {
          countFlagged++;
          console.warn(`   └─ Status: FLAGGED (low confidence: ${result.confidence.toFixed(2)}) | Subject: "${result.subject}"`);
        }
      } catch (err) {
        countFailed++;
        const errorMessage = err.message || 'Unknown classification failure';
        console.error(`   └─ Status: FAILED | Error: ${errorMessage}`);

        // Update database with failed status and error details
        await client.query(
          `UPDATE images
           SET status = 'failed',
               error_message = $1
           WHERE id = $2`,
          [errorMessage, id]
        );

        // Still log cost attempt if applicable
        try {
          await logAiCost('vision', VISION_MODEL_NAME, null, id);
        } catch (costErr) {
          console.warn(`   └─ Failed to log cost for failed attempt:`, costErr.message);
        }
      }

      // Small cooldown between requests to preserve API quota headroom
      if (i < pendingImages.length - 1) {
        await sleep(1500);
      }
    }

    console.log('\n========================================');
    console.log('       CLASSIFICATION RUN SUMMARY       ');
    console.log('========================================');
    console.log(`Total Processed : ${pendingImages.length}`);
    console.log(`Done (High Conf): ${countDone}`);
    console.log(`Flagged (Low)   : ${countFlagged}`);
    console.log(`Failed          : ${countFailed}`);
    console.log('========================================\n');
  } catch (error) {
    console.error('[Classify] Fatal execution error:', error);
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
