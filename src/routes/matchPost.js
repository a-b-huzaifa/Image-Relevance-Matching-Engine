import express from 'express';
import pool from '../db.js';
import { rankImagesForPost } from '../services/similarity.js';
import { evaluateMatch } from '../services/guardService.js';

const router = express.Router();

/**
 * GET /posts/:id/images
 * Semantically ranks candidate library images against a post and runs the top candidate through the safety guard layer.
 */
router.get('/posts/:id/images', async (req, res) => {
  const postId = parseInt(req.params.id, 10);

  if (isNaN(postId)) {
    return res.status(400).json({ error: 'Invalid post ID format' });
  }

  try {
    // 1. Fetch post and its vector embedding
    const postQuery = `
      SELECT p.id, p.title, p.body, pe.embedding
      FROM posts p
      LEFT JOIN post_embeddings pe ON p.id = pe.post_id
      WHERE p.id = $1
    `;
    const { rows: postRows } = await pool.query(postQuery, [postId]);

    if (postRows.length === 0) {
      return res.status(404).json({ error: `Post with ID ${postId} not found` });
    }

    const post = postRows[0];
    if (!post.embedding) {
      return res.status(404).json({
        error: `Post ${postId} exists but has no vector embedding. Please run ingestion to generate embeddings.`,
      });
    }

    const postEmbedding = Array.isArray(post.embedding) ? post.embedding : JSON.parse(post.embedding);

    // 2. Fetch all image embeddings for images with status = 'done' ONLY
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
    const { rows: imageRows } = await pool.query(imagesQuery);

    if (imageRows.length === 0) {
      return res.status(200).json({
        match: null,
        guard_status: 'rejected_by_guard',
        reason: "No eligible images with status 'done' in library",
        message: 'No confident match found.',
      });
    }

    // Format candidate images for similarity ranking
    const candidates = imageRows.map((img) => ({
      ...img,
      embedding: Array.isArray(img.embedding) ? img.embedding : JSON.parse(img.embedding),
    }));

    // 3. Rank candidates using cosine similarity
    const ranked = rankImagesForPost(postEmbedding, candidates);
    const topCandidate = ranked[0];

    // 4. Run top candidate through safety mismatch guard
    const guardResult = evaluateMatch(post, topCandidate);
    const isApproved = guardResult.status === 'approved_by_guard';

    // 5. Insert suggestion row into database for audit trail
    await pool.query(
      `INSERT INTO suggestions (post_id, image_id, similarity_score, guard_status, guard_reason, reviewed_status, created_at)
       VALUES ($1, $2, $3, $4, $5, 'pending', NOW())`,
      [
        postId,
        topCandidate.image_id,
        topCandidate.similarity_score,
        guardResult.status,
        guardResult.reason,
      ]
    );

    // 6. Return response
    if (isApproved) {
      return res.status(200).json({
        match: {
          image_id: topCandidate.image_id,
          filename: topCandidate.filename,
          subject: topCandidate.subject,
          category: topCandidate.category,
          caption: topCandidate.caption,
          attributes: topCandidate.attributes,
          similarity_score: topCandidate.similarity_score,
          confidence: topCandidate.confidence,
        },
        guard_status: guardResult.status,
        reason: guardResult.reason,
        message: 'Match approved by safety guard.',
      });
    }

    // Non-approved match (valid outcome, HTTP 200)
    return res.status(200).json({
      match: null,
      guard_status: guardResult.status,
      reason: guardResult.reason,
      candidate: {
        image_id: topCandidate.image_id,
        filename: topCandidate.filename,
        category: topCandidate.category,
        subject: topCandidate.subject,
        similarity_score: topCandidate.similarity_score,
      },
      message: 'No confident match found.',
    });
  } catch (error) {
    console.error(`[MatchPost] Error matching post ${postId}:`, error);
    return res.status(500).json({ error: 'Internal server error while matching post' });
  }
});

export default router;
