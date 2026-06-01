// Polyfill for pdfjs-dist v5+ (TC39 Map upsert proposal, not yet shipped).
if (typeof Map.prototype.getOrInsertComputed !== 'function') {
  // eslint-disable-next-line no-extend-native
  Map.prototype.getOrInsertComputed = function (key, callback) {
    if (!this.has(key)) this.set(key, callback(key));
    return this.get(key);
  };
}

import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const MAX = 320;
const toBlob = (canvas) => new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.7));

async function imageThumb(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  return toBlob(c);
}

async function pdfThumb(file) {
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const page = await pdf.getPage(1);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(1, MAX / Math.max(base.width, base.height)) * 2;
  const v = page.getViewport({ scale });
  const c = document.createElement('canvas');
  c.width = v.width; c.height = v.height;
  await page.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
  return toBlob(c);
}

export async function makeThumbnail(file) {
  try {
    if (file.type.startsWith('image/')) return await imageThumb(file);
    if (file.type === 'application/pdf') return await pdfThumb(file);
  } catch (e) {
    console.warn('thumbnail generation failed', e);
  }
  return null;
}