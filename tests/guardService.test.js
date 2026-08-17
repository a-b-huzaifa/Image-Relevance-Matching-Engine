import { describe, it } from 'node:test';
import assert from 'node:assert';
import { evaluateMatch, SIMILARITY_THRESHOLD, MIN_VISION_CONFIDENCE } from '../src/services/guardService.js';

describe('Safety Mismatch Guard Service Tests', () => {
  const foxPost = {
    id: 1,
    title: 'The Behavior of Red Foxes in North America',
    body: 'Red foxes (Vulpes vulpes) are solitary hunters capable of hearing small rodents beneath thick snow.',
  };

  it('should approve match with high similarity, matching category, and high confidence', () => {
    const candidate = {
      image_id: 101,
      filename: 'fox_snow.jpg',
      category: 'fox',
      subject: 'Red Fox',
      similarity_score: 0.88,
      confidence: 0.95,
      caption: 'A red fox standing gracefully in the winter snow.',
    };

    const result = evaluateMatch(foxPost, candidate);
    assert.strictEqual(result.status, 'approved_by_guard');
    assert.match(result.reason, /approved/i);
  });

  it('should reject match with high similarity but mismatched category (fox post vs wolf candidate)', () => {
    const candidate = {
      image_id: 102,
      filename: 'wolf_pack.jpg',
      category: 'wolf',
      subject: 'Arctic Wolf',
      similarity_score: 0.84, // High similarity score
      confidence: 0.95,
      caption: 'An arctic wolf gazing across the tundra.',
    };

    const result = evaluateMatch(foxPost, candidate);
    assert.strictEqual(result.status, 'rejected_by_guard');
    assert.match(result.reason, /category mismatch/i);
    assert.match(result.reason, /fox/i);
    assert.match(result.reason, /wolf/i);
  });

  it('should reject candidate when similarity score is below the threshold', () => {
    const candidate = {
      image_id: 103,
      filename: 'distant_fox.jpg',
      category: 'fox',
      subject: 'Red Fox',
      similarity_score: 0.61, // Below 0.75 threshold
      confidence: 0.95,
      caption: 'A blurry fox in distance.',
    };

    const result = evaluateMatch(foxPost, candidate);
    assert.strictEqual(result.status, 'rejected_by_guard');
    assert.match(result.reason, /similarity/i);
    assert.match(result.reason, /below/i);
  });

  it('should reject candidate when vision classification confidence is below minimum threshold', () => {
    const candidate = {
      image_id: 104,
      filename: 'uncertain_fox.jpg',
      category: 'fox',
      subject: 'Red Fox',
      similarity_score: 0.82,
      confidence: 0.52, // Below 0.60
      caption: 'A possible fox in shadows.',
    };

    const result = evaluateMatch(foxPost, candidate);
    assert.strictEqual(result.status, 'rejected_by_guard');
    assert.match(result.reason, /confidence/i);
  });

  it('should handle null/missing candidate gracefully', () => {
    const result = evaluateMatch(foxPost, null);
    assert.strictEqual(result.status, 'rejected_by_guard');
    assert.match(result.reason, /no candidate/i);
  });
});
