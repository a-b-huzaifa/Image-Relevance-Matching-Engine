/**
 * Pure mathematical utilities for vector similarity calculations and ranking.
 * This module contains NO database queries or external API calls.
 */

/**
 * Computes the cosine similarity between two numeric vectors.
 *
 * Formula: (A · B) / (||A|| * ||B||)
 *
 * @param {number[]} vecA - First vector
 * @param {number[]} vecB - Second vector
 * @returns {number} Cosine similarity score between -1.0 and 1.0
 */
export function cosineSimilarity(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB)) {
    throw new TypeError('Both arguments must be arrays of numbers');
  }

  if (vecA.length === 0 || vecB.length === 0) {
    throw new Error('Vectors cannot be empty');
  }

  if (vecA.length !== vecB.length) {
    throw new Error(`Vector dimension mismatch: ${vecA.length} vs ${vecB.length}`);
  }

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < vecA.length; i++) {
    const a = vecA[i];
    const b = vecB[i];
    dotProduct += a * b;
    normA += a * a;
    normB += b * b;
  }

  if (normA === 0 || normB === 0) {
    return 0;
  }

  const similarity = dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));

  // Clamp float precision variations to [-1, 1]
  return Math.max(-1, Math.min(1, similarity));
}

/**
 * Ranks a list of candidate image embeddings against a target post embedding.
 *
 * @param {number[]} postEmbedding - Target post vector
 * @param {Array<{ embedding: number[], [key: string]: any }>} imageEmbeddingsArray - List of candidate image objects
 * @returns {Array<Object>} Sorted list of image objects in descending order of similarity_score
 */
export function rankImagesForPost(postEmbedding, imageEmbeddingsArray) {
  if (!Array.isArray(postEmbedding)) {
    throw new TypeError('postEmbedding must be an array of numbers');
  }

  if (!Array.isArray(imageEmbeddingsArray)) {
    throw new TypeError('imageEmbeddingsArray must be an array of objects');
  }

  const scored = imageEmbeddingsArray.map((item) => {
    const embedding = Array.isArray(item.embedding) ? item.embedding : item;
    const score = cosineSimilarity(postEmbedding, embedding);

    return {
      ...item,
      similarity_score: Number(score.toFixed(6)),
    };
  });

  return scored.sort((a, b) => b.similarity_score - a.similarity_score);
}
