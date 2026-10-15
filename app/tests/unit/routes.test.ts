import { describe, expect, it } from 'vitest';
import { parseRoute, pathForAdminTab, pathForPage } from '../../src/router/routes';

describe('clean URL routes', () => {
  it('parses collection and detail pages without hashes', () => {
    expect(parseRoute('/documents')).toMatchObject({ page: 'documents', params: {}, path: '/documents' });
    expect(parseRoute('/documents/doc-123')).toMatchObject({
      page: 'documentDetail',
      params: { documentId: 'doc-123' },
      path: '/documents/doc-123',
    });
    expect(parseRoute('/events/event-123')).toMatchObject({ page: 'eventDetail', params: { eventId: 'event-123' } });
    expect(parseRoute('/polls/poll-123')).toMatchObject({ page: 'pollDetail', params: { pollId: 'poll-123' } });
  });

  it('builds encoded-free app paths only for safe record ids', () => {
    expect(pathForPage('documentDetail', { documentId: 'doc_123' })).toBe('/documents/doc_123');
    expect(parseRoute('/documents/%E0%A4%A')).toMatchObject({ page: 'documents', params: {} });
  });

  it('routes administrators directly to the combined logs panel', () => {
    expect(pathForAdminTab('logs')).toBe('/admin/logs');
    expect(parseRoute('/admin/logs')).toMatchObject({ view: 'admin', adminTab: 'logs', path: '/admin/logs' });
  });
});
