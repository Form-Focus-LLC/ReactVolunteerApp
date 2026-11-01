import { describe, expect, it } from 'vitest';
import { isDeliveryEvent, mailingSuppressed, newsletterSuppressionScope } from '../../../shared/src/mailingPolicy';

describe('Mailing policy', () => {
  it('keeps newsletter opt-outs separate from reminders and preserves global blocks', () => {
    expect(mailingSuppressed(undefined, 'newsletters')).toBe(false);
    expect(mailingSuppressed({ scope: 'newsletters' }, 'newsletters')).toBe(true);
    expect(mailingSuppressed({ scope: 'newsletters' }, 'reminders')).toBe(false);
    expect(mailingSuppressed({}, 'reminders')).toBe(true);
    expect(mailingSuppressed({ scope: 'all' }, 'newsletters')).toBe(true);
  });
  it('accepts delivery events but rejects all engagement analytics', () => {
    for (const event of ['opened', 'uniqueOpened', 'click', 'clicked', 'first_opening', null, 1]) expect(isDeliveryEvent(event)).toBe(false);
    for (const event of ['sent', 'delivered', 'hard_bounce', 'soft_bounce', 'spam', 'unsubscribed']) expect(isDeliveryEvent(event)).toBe(true);
  });
  it('scopes opt-outs and hard bounces conservatively', () => {
    expect(newsletterSuppressionScope('unsubscribed')).toBe('newsletters');
    expect(newsletterSuppressionScope('spam')).toBe('newsletters');
    expect(newsletterSuppressionScope('hard_bounce')).toBe('all');
    expect(newsletterSuppressionScope('soft_bounce')).toBeNull();
    expect(newsletterSuppressionScope('opened')).toBeNull();
  });
});
