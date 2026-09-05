import { describe, it, expect } from 'vitest';
import { sanitizeEventForm, sanitizeEventImage, sanitizeEventComment, LIMITS } from '../../src/utils/sanitize';

describe('Event Image Sanitization', () => {
  it('accepts trusted scoped storage paths under events/', () => {
    const valid = sanitizeEventImage({
      id: 'img1',
      path: 'events/ev123/img_abc.jpg',
      caption: 'Volunteers at trail opening',
      thumbnailPath: 'events/ev123/thumb_abc.jpg',
      isCover: true,
    });
    expect(valid).not.toBeNull();
    expect(valid?.path).toBe('events/ev123/img_abc.jpg');
    expect(valid?.caption).toBe('Volunteers at trail opening');
    expect(valid?.isCover).toBe(true);
  });

  it('rejects untrusted, external, or path traversal storage paths', () => {
    expect(sanitizeEventImage({ path: 'https://evil.com/image.jpg' })).toBeNull();
    expect(sanitizeEventImage({ path: '/events/ev123/img.jpg' })).toBeNull();
    expect(sanitizeEventImage({ path: 'events/ev123/../../etc/passwd' })).toBeNull();
    expect(sanitizeEventImage({ path: '' })).toBeNull();
    expect(sanitizeEventImage(null)).toBeNull();
  });

  it('enforces caption limit on event images', () => {
    const longCaption = 'A'.repeat(LIMITS.eventImageCaption + 50);
    const valid = sanitizeEventImage({
      path: 'events/ev123/img.png',
      caption: longCaption,
    });
    expect(valid?.caption.length).toBe(LIMITS.eventImageCaption);
  });

  it('sanitizes event form images array', () => {
    const event = sanitizeEventForm({
      title: 'Trail Cleanup',
      location: 'Park East',
      images: [
        { path: 'events/1/a.jpg', caption: 'Photo 1', isCover: true },
        { path: 'http://malicious.com/hack.jpg' }, // invalid
        { path: 'events/1/b.webp', caption: 'Photo 2' },
      ],
    });
    expect(event.images).toHaveLength(2);
    expect(event.images[0].path).toBe('events/1/a.jpg');
    expect(event.images[1].path).toBe('events/1/b.webp');
  });
});

describe('Event Comment Sanitization', () => {
  it('enforces comment character limit and multiline cleanup', () => {
    const longComment = 'C'.repeat(LIMITS.eventComment + 100);
    const result = sanitizeEventComment({
      text: longComment,
      isAnonymous: true,
    });
    expect(result.text.length).toBe(LIMITS.eventComment);
    expect(result.isAnonymous).toBe(true);
  });

  it('escapes html and strips script tags in comments', () => {
    const result = sanitizeEventComment({
      text: 'Hello <script>alert("xss")</script> World',
      isAnonymous: false,
    });
    expect(result.text).not.toContain('<script>');
    expect(result.isAnonymous).toBe(false);
  });
});
