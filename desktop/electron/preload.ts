// desktop/electron/preload.ts
import { contextBridge } from 'electron';
contextBridge.exposeInMainWorld('desktop', {
  version: process.env.npm_package_version ?? 'dev',
});