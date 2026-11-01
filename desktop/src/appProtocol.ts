const APP_PROTOCOL = 'app:';
const APP_HOST = 'admin-desktop';

function parsedUrl(value: string): URL | null {
  try { return new URL(value); } catch { return null; }
}

function hasExactAppOrigin(url: URL): boolean {
  return url.protocol === APP_PROTOCOL
    && url.hostname === APP_HOST
    && !url.username
    && !url.password
    && !url.port;
}

export function isAllowedDesktopNavigation(value: string): boolean {
  const url = parsedUrl(value);
  return !!url && hasExactAppOrigin(url) && !url.search
    && (url.pathname === '/' || url.pathname === '/index.html');
}

export function isAllowedDevelopmentNavigation(value: string, developmentUrl: string): boolean {
  const url = parsedUrl(value);
  const expected = parsedUrl(developmentUrl);
  return !!url && !!expected
    && !url.username && !url.password
    && url.origin === expected.origin;
}

export function desktopProtocolPath(value: string): string | null {
  const url = parsedUrl(value);
  if (!url || !hasExactAppOrigin(url) || url.search || url.hash) return null;
  let pathname: string;
  try { pathname = decodeURIComponent(url.pathname); } catch { return null; }
  if (pathname === '/' || pathname === '/index.html') return 'index.html';
  if (!/^\/assets\/[A-Za-z0-9._/-]+$/.test(pathname) || pathname.includes('..')) return null;
  return pathname.slice(1);
}

export function externalHttpsUrl(value: string): string | null {
  const url = parsedUrl(value);
  if (!url || url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return null;
  return url.href;
}
