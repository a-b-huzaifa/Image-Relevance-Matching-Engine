import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import pool from '../src/db.js';
import { rankImagesForPost } from '../src/services/similarity.js';
import { evaluateMatch } from '../src/services/guardService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runEvaluation() {
  const labelsPath = path.resolve(__dirname, '../eval/labels.json');
  const resultsPath = path.resolve(__dirname, '../eval/results.json');

  console.log('=====================================================');
  console.log('    CAPSTONE IMAGE MATCHING ENGINE - EVALUATION      ');
  console.log('=====================================================\n');
  console.log(`[Eval] Loading ground-truth labels: ${labelsPath}`);

  const rawLabels = await fs.readFile(labelsPath, 'utf8');
  const labels = JSON.parse(rawLabels);

  const client = await pool.connect();
  try {
    // 1. Fetch eligible image embeddings (status = 'done' ONLY)
    const imagesQuery = `
      SELECT
        ie.image_id,
        ie.embedding,
        i.filename,
        i.subject,
        i.category,
        i.attributes,
        i.caption,
        i.confidence::float as confidence
      FROM image_embeddings ie
      JOIN images i ON ie.image_id = i.id
      WHERE i.status = 'done'
      ORDER BY i.id ASC
    `;
    const { rows: imageRows } = await client.query(imagesQuery);

    if (imageRows.length === 0) {
      console.warn('[Eval] Warning: No image embeddings with status = \'done\' found in database.');
    }

    const candidateImages = imageRows.map((img) => ({
      ...img,
      embedding: Array.isArray(img.embedding) ? img.embedding : JSON.parse(img.embedding),
    }));

    console.log(`[Eval] Found ${candidateImages.length} active image embedding(s) in corpus library.\n`);

    let correctMatches = 0;
    let correctlyRefused = 0;
    let incorrectlyRefused = 0;
    let falsePositiveMatches = 0;

    const evaluationDetails = [];

    for (let i = 0; i < labels.length; i++) {
      const item = labels[i];
      const { post_title, expected_image_filename, expected_category } = item;

      // Fetch post record & embedding by title
      const postQuery = `
        SELECT p.id, p.title, p.body, pe.embedding
        FROM posts p
        LEFT JOIN post_embeddings pe ON p.id = pe.post_id
        WHERE p.title ILIKE $1
        LIMIT 1
      `;
      const { rows: postRows } = await client.query(postQuery, [post_title]);

      if (postRows.length === 0) {
        console.warn(`[Eval] Labeled post not found in DB: "${post_title}". Skipping.`);
        continue;
      }

      const post = postRows[0];
      if (!post.embedding) {
        console.warn(`[Eval] Post "${post_title}" has no embedding. Skipping.`);
        continue;
      }

      const postEmbedding = Array.isArray(post.embedding) ? post.embedding : JSON.parse(post.embedding);

      let topCandidate = null;
      let guardResult = null;
      let isApproved = false;

      if (candidateImages.length > 0) {
        const ranked = rankImagesForPost(postEmbedding, candidateImages);
        topCandidate = ranked[0];
        guardResult = evaluateMatch(post, topCandidate);
        isApproved = guardResult.status === 'approved_by_guard';
      } else {
        guardResult = {
          status: 'rejected_by_guard',
          reason: 'No eligible candidate images in library',
        };
      }

      // Check classification of result
      const expectedFilename = expected_image_filename ? expected_image_filename.toLowerCase() : null;
      const actualFilename = topCandidate ? topCandidate.filename.toLowerCase() : null;
      const actualCategory = topCandidate ? (topCandidate.category || '').toLowerCase() : null;

      let isCorrect = false;
      let outcomeType = '';

      if (expectedFilename) {
        // Case A: A valid matching image exists in ground truth
        if (isApproved && (actualFilename === expectedFilename || (expected_category && actualCategory === expected_category.toLowerCase()))) {
          isCorrect = true;
          correctMatches++;
          outcomeType = 'CORRECT_APPROVAL';
        } else if (isApproved) {
          isCorrect = false;
          falsePositiveMatches++;
          outcomeType = 'FALSE_POSITIVE_MATCH';
        } else {
          isCorrect = false;
          incorrectlyRefused++;
          outcomeType = 'INCORRECT_REFUSAL';
        }
      } else {
        // Case B: No matching image exists (negative control)
        if (!isApproved) {
          isCorrect = true;
          correctlyRefused++;
          outcomeType = 'CORRECT_REFUSAL';
        } else {
          isCorrect = false;
          falsePositiveMatches++;
          outcomeType = 'FALSE_POSITIVE_MATCH';
        }
      }

      evaluationDetails.push({
        post_id: post.id,
        post_title: post.title,
        expected_image: expected_image_filename,
        expected_category,
        suggested_image: isApproved && topCandidate ? topCandidate.filename : null,
        top_candidate_filename: topCandidate ? topCandidate.filename : null,
        top_candidate_category: topCandidate ? topCandidate.category : null,
        similarity_score: topCandidate ? topCandidate.similarity_score : null,
        guard_status: guardResult.status,
        guard_reason: guardResult.reason,
        outcome: outcomeType,
        is_correct: isCorrect,
      });

      console.log(`[${i + 1}/${labels.length}] Post: "${post.title.substring(0, 45)}..."`);
      console.log(`   ├─ Expected  : ${expected_image_filename || 'NONE (Refuse)'} (${expected_category || 'N/A'})`);
      console.log(`   ├─ Candidate : ${topCandidate ? `${topCandidate.filename} (Score: ${topCandidate.similarity_score}, Cat: ${topCandidate.category})` : 'None'}`);
      console.log(`   ├─ Guard     : ${guardResult.status} -> ${guardResult.reason}`);
      console.log(`   └─ Outcome   : ${isCorrect ? '✅ PASS' : '❌ FAIL'} [${outcomeType}]\n`);
    }

    const totalEvaluated = evaluationDetails.length;
    const totalCorrect = correctMatches + correctlyRefused;
    const precision = totalEvaluated > 0 ? Number((totalCorrect / totalEvaluated).toFixed(2)) : 0.0;

    const summaryReport = {
      benchmark_date: new Date().toISOString(),
      metrics: {
        total_evaluated_queries: totalEvaluated,
        correct_top1_matches: correctMatches,
        correctly_refused_count: correctlyRefused,
        incorrectly_refused_count: incorrectlyRefused,
        false_positive_matches: falsePositiveMatches,
        top1_accuracy_precision: precision,
      },
      detailed_results: evaluationDetails,
    };

    await fs.writeFile(resultsPath, JSON.stringify(summaryReport, null, 2), 'utf8');

    console.log('=====================================================');
    console.log('               EVALUATION BENCHMARK SUMMARY          ');
    console.log('=====================================================');
    console.log(`Total Labeled Queries  : ${totalEvaluated}`);
    console.log(`Correct Top-1 Matches  : ${correctMatches}`);
    console.log(`Correctly Refused      : ${correctlyRefused}`);
    console.log(`Incorrectly Refused    : ${incorrectlyRefused}`);
    console.log(`False Positive Matches : ${falsePositiveMatches}`);
    console.log(`Top-1 Precision Score  : ${(precision * 100).toFixed(0)}% (${precision})`);
    console.log('=====================================================');
    console.log(`Detailed results written to: ${resultsPath}\n`);
  } catch (error) {
    console.error('[Eval] Execution error during evaluation:', error);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

runEvaluation();
