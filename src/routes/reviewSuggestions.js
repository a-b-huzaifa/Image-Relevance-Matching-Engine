import express from 'express';
import pool from '../db.js';

const router = express.Router();

/**
 * GET /suggestions
 * Lists all suggestions, optionally filtered by ?reviewed_status=pending|approved|rejected (default: all).
 */
router.get('/suggestions', async (req, res) => {
  const { reviewed_status } = req.query;

  try {
    let queryText = `
      SELECT
        s.id,
        s.post_id,
        p.title AS post_title,
        s.image_id,
        i.filename AS image_filename,
        s.similarity_score::float AS similarity_score,
        s.guard_status,
        s.guard_reason,
        s.reviewed_status,
        s.review_note,
        s.created_at
      FROM suggestions s
      JOIN posts p ON s.post_id = p.id
      JOIN images i ON s.image_id = i.id
    `;

    const queryParams = [];
    if (reviewed_status) {
      queryText += ` WHERE s.reviewed_status = $1`;
      queryParams.push(reviewed_status.toLowerCase());
    }

    queryText += ` ORDER BY s.id DESC`;

    const { rows } = await pool.query(queryText, queryParams);
    return res.status(200).json(rows);
  } catch (error) {
    console.error('[Review] Error listing suggestions:', error);
    return res.status(500).json({ error: 'Failed to retrieve suggestions' });
  }
});

/**
 * GET /suggestions/:id
 * Returns complete joined detail for a single suggestion, including full post body and image metadata.
 */
router.get('/suggestions/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    return res.status(400).json({ error: 'Invalid suggestion ID format' });
  }

  try {
    const queryText = `
      SELECT
        s.id AS suggestion_id,
        s.similarity_score::float AS similarity_score,
        s.guard_status,
        s.guard_reason,
        s.reviewed_status,
        s.review_note,
        s.created_at AS suggestion_created_at,
        p.id AS post_id,
        p.title AS post_title,
        p.body AS post_body,
        i.id AS image_id,
        i.filename AS image_filename,
        i.subject AS image_subject,
        i.category AS image_category,
        i.attributes AS image_attributes,
        i.caption AS image_caption,
        i.confidence::float AS image_confidence,
        i.status AS image_status
      FROM suggestions s
      JOIN posts p ON s.post_id = p.id
      JOIN images i ON s.image_id = i.id
      WHERE s.id = $1
    `;

    const { rows } = await pool.query(queryText, [id]);
    if (rows.length === 0) {
      return res.status(404).json({ error: `Suggestion with ID ${id} not found` });
    }

    const row = rows[0];
    return res.status(200).json({
      id: row.suggestion_id,
      similarity_score: row.similarity_score,
      guard_status: row.guard_status,
      guard_reason: row.guard_reason,
      reviewed_status: row.reviewed_status,
      review_note: row.review_note,
      created_at: row.suggestion_created_at,
      post: {
        id: row.post_id,
        title: row.post_title,
        body: row.post_body,
      },
      image: {
        id: row.image_id,
        filename: row.image_filename,
        subject: row.image_subject,
        category: row.image_category,
        attributes: row.image_attributes,
        caption: row.image_caption,
        confidence: row.image_confidence,
        status: row.image_status,
      },
    });
  } catch (error) {
    console.error(`[Review] Error fetching suggestion ${id}:`, error);
    return res.status(500).json({ error: 'Failed to retrieve suggestion details' });
  }
});

/**
 * POST /suggestions/:id/approve
 * Marks a suggestion as 'approved'. Rejects re-review if already approved or rejected.
 */
router.post('/suggestions/:id/approve', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    return res.status(400).json({ error: 'Invalid suggestion ID format' });
  }

  try {
    const checkQuery = `SELECT id, reviewed_status FROM suggestions WHERE id = $1`;
    const { rows: existing } = await pool.query(checkQuery, [id]);

    if (existing.length === 0) {
      return res.status(404).json({ error: `Suggestion with ID ${id} not found` });
    }

    const currentStatus = existing[0].reviewed_status;
    if (currentStatus !== 'pending') {
      return res.status(400).json({
        error: `Suggestion ${id} has already been reviewed (current status: '${currentStatus}')`,
      });
    }

    const updateQuery = `
      UPDATE suggestions
      SET reviewed_status = 'approved'
      WHERE id = $1
      RETURNING id, post_id, image_id, similarity_score::float, guard_status, guard_reason, reviewed_status, review_note, created_at
    `;
    const { rows: updated } = await pool.query(updateQuery, [id]);

    return res.status(200).json({
      message: 'Suggestion approved successfully',
      suggestion: updated[0],
    });
  } catch (error) {
    console.error(`[Review] Error approving suggestion ${id}:`, error);
    return res.status(500).json({ error: 'Failed to approve suggestion' });
  }
});

/**
 * POST /suggestions/:id/reject
 * Marks a suggestion as 'rejected' with optional note. Rejects re-review if already reviewed.
 */
router.post('/suggestions/:id/reject', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    return res.status(400).json({ error: 'Invalid suggestion ID format' });
  }

  const { note } = req.body || {};

  try {
    const checkQuery = `SELECT id, reviewed_status FROM suggestions WHERE id = $1`;
    const { rows: existing } = await pool.query(checkQuery, [id]);

    if (existing.length === 0) {
      return res.status(404).json({ error: `Suggestion with ID ${id} not found` });
    }

    const currentStatus = existing[0].reviewed_status;
    if (currentStatus !== 'pending') {
      return res.status(400).json({
        error: `Suggestion ${id} has already been reviewed (current status: '${currentStatus}')`,
      });
    }

    const updateQuery = `
      UPDATE suggestions
      SET reviewed_status = 'rejected',
          review_note = $1
      WHERE id = $2
      RETURNING id, post_id, image_id, similarity_score::float, guard_status, guard_reason, reviewed_status, review_note, created_at
    `;
    const { rows: updated } = await pool.query(updateQuery, [note || null, id]);

    return res.status(200).json({
      message: 'Suggestion rejected successfully',
      suggestion: updated[0],
    });
  } catch (error) {
    console.error(`[Review] Error rejecting suggestion ${id}:`, error);
    return res.status(500).json({ error: 'Failed to reject suggestion' });
  }
});

export default router;
