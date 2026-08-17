import { describe, it } from 'node:test';
import assert from 'node:assert';
import { cosineSimilarity, rankImagesForPost } from '../src/services/similarity.js';

describe('Similarity Service Tests', () => {
  describe('cosineSimilarity', () => {
    it('should return 1.0 for identical vectors', () => {
      const vecA = [1, 2, 3, 4, 5];
      const vecB = [1, 2, 3, 4, 5];
      const sim = cosineSimilarity(vecA, vecB);
      assert.strictEqual(Math.round(sim * 1000) / 1000, 1.0);
    });

    it('should return 1.0 for parallel vectors with different magnitudes', () => {
      const vecA = [1, 2, 3];
      const vecB = [2, 4, 6];
      const sim = cosineSimilarity(vecA, vecB);
      assert.strictEqual(Math.round(sim * 1000) / 1000, 1.0);
    });

    it('should return ~0.0 for orthogonal vectors', () => {
      const vecA = [1, 0, 0];
      const vecB = [0, 1, 0];
      const sim = cosineSimilarity(vecA, vecB);
      assert.strictEqual(Math.abs(sim) < 1e-6, true);
    });

    it('should return ~-1.0 for opposite vectors', () => {
      const vecA = [1, 2, 3];
      const vecB = [-1, -2, -3];
      const sim = cosineSimilarity(vecA, vecB);
      assert.strictEqual(Math.round(sim * 1000) / 1000, -1.0);
    });

    it('should throw error for vectors of mismatched dimensions', () => {
      const vecA = [1, 2, 3];
      const vecB = [1, 2];
      assert.throws(() => cosineSimilarity(vecA, vecB), /dimension mismatch/i);
    });

    it('should return 0 when one vector is all zeros', () => {
      const vecA = [0, 0, 0];
      const vecB = [1, 2, 3];
      assert.strictEqual(cosineSimilarity(vecA, vecB), 0);
    });
  });

  describe('rankImagesForPost', () => {
    it('should rank candidate images in descending order of cosine similarity', () => {
      // Target post vector focused on Dimension 1 & 2
      const postEmbedding = [1.0, 0.9, 0.0, 0.0];

      const imageCandidates = [
        {
          id: 1,
          image_id: 101,
          filename: 'unrelated_deer.jpg',
          embedding: [0.0, 0.0, 1.0, 0.9], // Orthogonal to post
        },
        {
          id: 2,
          image_id: 102,
          filename: 'perfect_fox.jpg',
          embedding: [0.95, 0.85, 0.05, 0.0], // High similarity to post
        },
        {
          id: 3,
          image_id: 103,
          filename: 'moderate_wolf.jpg',
          embedding: [0.5, 0.4, 0.5, 0.3], // Moderate similarity
        },
      ];

      const ranked = rankImagesForPost(postEmbedding, imageCandidates);

      assert.strictEqual(ranked.length, 3);
      assert.strictEqual(ranked[0].filename, 'perfect_fox.jpg');
      assert.strictEqual(ranked[1].filename, 'moderate_wolf.jpg');
      assert.strictEqual(ranked[2].filename, 'unrelated_deer.jpg');

      assert.strictEqual(ranked[0].similarity_score > ranked[1].similarity_score, true);
      assert.strictEqual(ranked[1].similarity_score > ranked[2].similarity_score, true);
    });
  });
});
