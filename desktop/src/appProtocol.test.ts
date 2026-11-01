import { describe, expect, it } from 'vitest';
import {
  desktopProtocolPath,
  externalHttpsUrl,
  isAllowedDesktopNavigation,
  isAllowedDevelopmentNavigation,
} from './appProtocol';

describe('desktop custom protocol boundary', () => {
  it('requires the exact production origin and approved document paths', () => {
    expect(isAllowedDesktopNavigation('app://admin-desktop/index.html')).toBe(true);
    expect(isAllowedDesktopNavigation('app://admin-desktop/')).toBe(true);
    for (const value of [
      'app://admin-desktop.example/index.html',
      'app://admin-desktop:443/index.html',
      'app://user@admin-desktop/index.html',
      'app://admin-desktop/other.html',
    ]) expect(isAllowedDesktopNavigation(value)).toBe(false);
  });

  it('serves only the entry page and built asset tree', () => {
    expect(desktopProtocolPath('app://admin-desktop/index.html')).toBe('index.html');
    expect(desktopProtocolPath('app://admin-desktop/assets/index-abc.js')).toBe('assets/index-abc.js');
    for (const value of [
      'app://admin-desktop.example/assets/index.js',
      'app://admin-desktop/%2e%2e/secret',
      'app://admin-desktop/package.json',
      'app://admin-desktop/assets/index.js?source=other',
    ]) expect(desktopProtocolPath(value)).toBeNull();
  });

  it('uses exact dev origins and opens only credential-free HTTPS links', () => {
    expect(isAllowedDevelopmentNavigation('http://127.0.0.1:5173/page', 'http://127.0.0.1:5173')).toBe(true);
    expect(isAllowedDevelopmentNavigation('http://127.0.0.1:51730/page', 'http://127.0.0.1:5173')).toBe(false);
    expect(externalHttpsUrl('https://example.org/path')).toBe('https://example.org/path');
    expect(externalHttpsUrl('https://user:secret@example.org/path')).toBeNull();
    expect(externalHttpsUrl('javascript:alert(1)')).toBeNull();
  });
});
