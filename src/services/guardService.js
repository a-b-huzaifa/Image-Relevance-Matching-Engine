/**
 * Guardrail Safety Layer for Image-Post Match Recommendations.
 * Evaluates semantic alignment, vector similarity thresholds, and vision classification certainty.
 */

export const SIMILARITY_THRESHOLD = 0.75;
export const MIN_VISION_CONFIDENCE = 0.60;

// Primary taxonomy domain mapping for detecting explicit animal category conflicts
const TAXONOMY_KEYWORDS = {
  fox: ['fox', 'foxes', 'vulpine', 'vulpes'],
  wolf: ['wolf', 'wolves', 'lupine', 'canis lupus'],
  bear: ['bear', 'bears', 'ursine', 'grizzly', 'polar bear'],
  deer: ['deer', 'stag', 'doe', 'fawn', 'buck', 'elk', 'cervine', 'springbok', 'blackbuck', 'nyala'],
  dog: ['dog', 'dogs', 'canine', 'hound', 'retriever', 'puppy', 'pooch'],
};

/**
 * Heuristic Category Conflict Detector:
 * Identifies which taxonomy subjects are mentioned in the text.
 */
function extractMentionedCategories(text) {
  const normalized = text.toLowerCase();
  const mentioned = new Set();

  for (const [category, keywords] of Object.entries(TAXONOMY_KEYWORDS)) {
    for (const kw of keywords) {
      // Word boundary match to prevent false substrings
      const regex = new RegExp(`\\b${kw}\\b`, 'i');
      if (regex.test(normalized)) {
        mentioned.add(category);
        break;
      }
    }
  }

  return mentioned;
}

/**
 * Evaluates whether a top-ranked image candidate is safe and accurate enough to suggest for a post.
 *
 * @param {Object} post - Blog post record ({ id, title, body })
 * @param {Object} candidate - Scored image candidate ({ image_id, similarity_score, subject, category, attributes, caption, confidence })
 * @param {Object} [options] - Optional custom thresholds
 * @returns {{ status: 'approved_by_guard' | 'rejected_by_guard', reason: string }}
 */
export function evaluateMatch(post, candidate, options = {}) {
  const similarityThreshold = options.similarityThreshold ?? SIMILARITY_THRESHOLD;
  const minConfidence = options.minConfidence ?? MIN_VISION_CONFIDENCE;

  if (!candidate) {
    return {
      status: 'rejected_by_guard',
      reason: 'No candidate image provided for evaluation',
    };
  }

  // Signal 1: Cosine Similarity Threshold Check
  const similarityScore = typeof candidate.similarity_score === 'number' ? candidate.similarity_score : 0;
  if (similarityScore < similarityThreshold) {
    return {
      status: 'rejected_by_guard',
      reason: `Similarity ${similarityScore.toFixed(2)} is below required threshold ${similarityThreshold.toFixed(2)}`,
    };
  }

  // Signal 2: Image Vision Classification Confidence Check
  const visionConfidence = typeof candidate.confidence === 'number' ? candidate.confidence : 1.0;
  if (visionConfidence < minConfidence) {
    return {
      status: 'rejected_by_guard',
      reason: `Image classification confidence ${visionConfidence.toFixed(2)} is below required threshold ${minConfidence.toFixed(2)}`,
    };
  }

  // Signal 3: Semantic Category / Subject Conflict Heuristic
  const postContent = `${post?.title || ''} ${post?.body || ''}`.trim();
  const postCategories = extractMentionedCategories(postContent);

  const candidateCategory = (candidate.category || '').toLowerCase().trim();
  const candidateSubject = (candidate.subject || '').toLowerCase().trim();

  // If the post distinctly discusses a known category (e.g. "fox") but the top candidate belongs to
  // a conflicting category (e.g. "wolf") that is never mentioned in the post, reject the match.
  if (postCategories.size > 0 && candidateCategory) {
    const isCategoryMentioned = postCategories.has(candidateCategory);
    
    // Check if candidate subject or keywords appear in the post
    const isSubjectMentioned = candidateSubject && postContent.toLowerCase().includes(candidateSubject);

    if (!isCategoryMentioned && !isSubjectMentioned) {
      const primaryPostTopic = Array.from(postCategories).join('/');
      return {
        status: 'rejected_by_guard',
        reason: `Category mismatch: post discusses ${primaryPostTopic}, top candidate is tagged ${candidateCategory || candidateSubject}`,
      };
    }
  }

  return {
    status: 'approved_by_guard',
    reason: `Match approved: high similarity (${similarityScore.toFixed(2)}) with matching category (${candidate.category || candidate.subject || 'aligned'})`,
  };
}
