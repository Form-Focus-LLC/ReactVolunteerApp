import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('document launch gate', () => {
  it.each([true, false])('only enables documents during local development (DEV=%s)', async (dev) => {
    vi.resetModules();
    vi.stubEnv('DEV', dev);
    const { PUBLIC_DOCUMENTS_ENABLED } = await import('../../src/features');
    expect(PUBLIC_DOCUMENTS_ENABLED).toBe(dev);
  });
});
