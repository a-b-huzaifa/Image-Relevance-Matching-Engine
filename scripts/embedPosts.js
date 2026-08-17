import 'dotenv/config';
import path from 'path';
import { fileURLToPath } from 'url';
import pool from '../src/db.js';
import { embedText } from '../src/services/embeddingService.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Builds dense vector representation text for a blog post record.
 * Combines title and body text into a coherent textual document.
 */
export function buildPostEmbeddingInput(post) {
  const title = post.title || '';
  const body = post.body || '';
  return `${title}\n\n${body}`.trim();
}

async function main() {
  console.log('[EmbedPosts] Starting blog post embedding pipeline...');
  let client;

  try {
    client = await pool.connect();

    // 1. Fetch all posts
    const { rows: allPosts } = await client.query(
      `SELECT id, title, body FROM posts ORDER BY id ASC`
    );

    // 2. Fetch existing post embeddings to prevent duplicate inserts
    const { rows: existingRows } = await client.query(
      `SELECT post_id FROM post_embeddings`
    );
    const existingPostIds = new Set(existingRows.map((r) => r.post_id));

    let countEmbedded = 0;
    let countSkippedExisting = 0;

    const toProcess = [];
    for (const post of allPosts) {
      if (existingPostIds.has(post.id)) {
        countSkippedExisting++;
      } else {
        toProcess.push(post);
      }
    }

    console.log(`[EmbedPosts] Total posts in DB: ${allPosts.length} (${countSkippedExisting} already embedded, ${toProcess.length} pending embedding).`);

    for (let i = 0; i < toProcess.length; i++) {
      const post = toProcess[i];
      const progressPrefix = `[${i + 1}/${toProcess.length}] Post "${post.title.substring(0, 40)}..." (ID: ${post.id})`;

      const textToEmbed = buildPostEmbeddingInput(post);
      console.log(`${progressPrefix} -> Generating embedding...`);

      try {
        const vector = await embedText(textToEmbed, null);

        await client.query(
          `INSERT INTO post_embeddings (post_id, embedding, created_at)
           VALUES ($1, $2::jsonb, NOW())`,
          [post.id, JSON.stringify(vector)]
        );

        countEmbedded++;
        console.log(`   └─ Successfully embedded (${vector.length} dimensions)`);
      } catch (err) {
        console.error(`   └─ Failed to embed post ${post.id}:`, err.message);
      }

      if (i < toProcess.length - 1) {
        await sleep(1000);
      }
    }

    const { rows: totalEmbeddedCount } = await client.query(
      `SELECT COUNT(*)::int as count FROM post_embeddings`
    );

    console.log('\n========================================');
    console.log('       POST EMBEDDING RUN SUMMARY       ');
    console.log('========================================');
    console.log(`Total Posts in DB      : ${allPosts.length}`);
    console.log(`Newly Embedded         : ${countEmbedded}`);
    console.log(`Skipped (Already Done) : ${countSkippedExisting}`);
    console.log(`Total Stored Embeddings: ${totalEmbeddedCount[0].count}`);
    console.log('========================================\n');
  } catch (error) {
    console.error('[EmbedPosts] Fatal execution error:', error);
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
