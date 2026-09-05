import { describe, it, expect } from 'vitest';
import { sanitizePollForm, LIMITS } from '../../src/utils/sanitize';

describe('Poll Sanitization & Validation', () => {
  it('enforces 2 to 15 choices boundary', () => {
    // 16 choices should be capped at 15
    const options = Array.from({ length: 18 }, (_, i) => `Choice ${i + 1}`);
    const result = sanitizePollForm({
      title: 'Which path?',
      options,
    });
    expect(result.options.length).toBe(15);
  });

  it('preserves valid target audience and result visibility options', () => {
    const result = sanitizePollForm({
      title: 'Member Poll',
      options: ['Yes', 'No'],
      targetAudience: 'users',
      resultVisibility: 'after_closing',
      isParticipation: true,
      allowVoteChange: true,
      isAnonymous: false,
    });

    expect(result.targetAudience).toBe('users');
    expect(result.resultVisibility).toBe('after_closing');
    expect(result.isParticipation).toBe(true);
    expect(result.allowVoteChange).toBe(true);
    expect(result.isAnonymous).toBe(false);
  });

  it('defaults invalid audience or visibility to safe fallbacks', () => {
    const result = sanitizePollForm({
      title: 'Poll',
      options: ['Option 1', 'Option 2'],
      targetAudience: 'invalid_audience',
      resultVisibility: 'hacked_visibility',
    });

    expect(result.targetAudience).toBe('both');
    expect(result.resultVisibility).toBe('after_voting');
  });

  it('truncates title and description exceeding limits', () => {
    const longTitle = 'T'.repeat(LIMITS.pollTitle + 50);
    const longDesc = 'D'.repeat(LIMITS.pollDescription + 100);
    const result = sanitizePollForm({
      title: longTitle,
      description: longDesc,
      options: ['A', 'B'],
    });

    expect(result.title.length).toBe(LIMITS.pollTitle);
    expect(result.description.length).toBe(LIMITS.pollDescription);
  });
});
