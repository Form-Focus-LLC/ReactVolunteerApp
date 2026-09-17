// desktop/electron/main.ts
import { app, BrowserWindow, protocol, session, shell } from 'electron';
import path from 'node:path';

const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const APP_SCHEME = 'app';
const APP_HOST = 'admin-desktop';

protocol.registerSchemesAsPrivileged([{
  scheme: APP_SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}]);

if (!app.requestSingleInstanceLock()) app.quit();

function createWindow() {
  const win = new BrowserWindow({
    width: 1360,
    height: 900,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Block all navigation away from the app and open external links in the OS browser.
  win.webContents.on('will-navigate', (e, url) => {
    const ok = DEV_URL ? url.startsWith(DEV_URL) : url.startsWith(`${APP_SCHEME}://${APP_HOST}`);
    if (!ok) { e.preventDefault(); }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https:')) shell.openExternal(url);
    return { action: 'deny' };
  });

  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadURL(`${APP_SCHEME}://${APP_HOST}/index.html`);
}

app.whenReady().then(() => {
  // Serve built renderer files under app://admin-desktop/ so callables see a
  // stable Origin that matches the CORS allowlist.
  protocol.registerFileProtocol(APP_SCHEME, (request, callback) => {
    const url = new URL(request.url);
    const rendererRoot = path.resolve(__dirname, '../dist');
    const requestedPath = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = path.resolve(rendererRoot, requestedPath);
    if (file !== rendererRoot && !file.startsWith(`${rendererRoot}${path.sep}`)) return callback({ error: -10 });
    callback({ path: file });
  });

  // Strict CSP for the renderer.
  session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
    cb({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; connect-src 'self' https://*.googleapis.com https://*.cloudfunctions.net https://firebasestorage.googleapis.com http://127.0.0.1:* http://localhost:*; img-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self' blob:",
        ],
      },
    });
  });

  createWindow();
});

app.on('window-all-closed', () => app.quit());
