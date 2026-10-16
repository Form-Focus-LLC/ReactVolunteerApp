import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { logError } from '../utils/logError';

type MapWithUpsert = Map<any, any> & {
  getOrInsertComputed?: (key: any, callback: (key: any) => any) => any;
};

if (typeof (Map.prototype as MapWithUpsert).getOrInsertComputed !== 'function') {
  (Map.prototype as MapWithUpsert).getOrInsertComputed = function (key, callback) {
    if (!this.has(key)) this.set(key, callback(key));
    return this.get(key);
  };
}

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

type PdfDocument = Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>;

type PdfPreviewProps = {
  blob: Blob;
  docId: string;
  title: string;
};

export default function PdfPreview({ blob, docId, title }: PdfPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [pdf, setPdf] = useState<PdfDocument | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [containerWidth, setContainerWidth] = useState(900);
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const updateWidth = () => setContainerWidth(Math.max(320, container.clientWidth));
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    let loadingTask: ReturnType<typeof pdfjsLib.getDocument> | null = null;

    setLoading(true);
    setError('');
    setPdf(null);
    setPageNumber(1);

    blob.arrayBuffer()
      .then((buffer) => {
        if (!active) return null;
        // This component only renders the page display list to a canvas; it
        // never instantiates PDF.js' annotation/scripting viewer layers.
        loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
        return loadingTask.promise;
      })
      .then((loadedPdf) => {
        if (active && loadedPdf) setPdf(loadedPdf);
      })
      .catch((err) => {
        if (!active) return;
        setError('Could not render this PDF.');
        logError(err, 'PdfPreview-load', { docId });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      void loadingTask?.destroy();
    };
  }, [blob, docId]);

  useEffect(() => {
    if (!pdf || !canvasRef.current) return;
    let active = true;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    setRendering(true);
    setError('');
    pdf.getPage(pageNumber)
      .then((page) => {
        if (!active || !canvasRef.current) return null;
        const baseViewport = page.getViewport({ scale: 1 });
        const availableWidth = Math.max(280, containerWidth - 32);
        const cssScale = Math.min(1.6, availableWidth / baseViewport.width);
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: cssScale * pixelRatio });
        const renderCanvas = document.createElement('canvas');
        renderCanvas.width = Math.floor(viewport.width);
        renderCanvas.height = Math.floor(viewport.height);
        const renderContext = renderCanvas.getContext('2d', { alpha: false });
        if (!renderContext) throw new Error('Canvas rendering is unavailable.');

        // PDF.js cancellation is asynchronous. Rendering directly into the
        // visible canvas lets a cancelled page race the next/previous page and
        // leave partial transforms or drawing commands behind. Render every
        // request into its own detached canvas, then publish only the completed
        // active request to the visible canvas in one copy.
        renderTask = page.render({
          canvas: renderCanvas,
          canvasContext: renderContext,
          viewport,
          background: '#ffffff',
        });
        return renderTask.promise.then(() => {
          if (!active || !canvasRef.current) return;
          const canvas = canvasRef.current;
          const context = canvas.getContext('2d', { alpha: false });
          if (!context) throw new Error('Canvas rendering is unavailable.');

          canvas.width = renderCanvas.width;
          canvas.height = renderCanvas.height;
          canvas.style.width = `${Math.floor(viewport.width / pixelRatio)}px`;
          canvas.style.height = `${Math.floor(viewport.height / pixelRatio)}px`;
          context.setTransform(1, 0, 0, 1, 0, 0);
          context.fillStyle = '#ffffff';
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(renderCanvas, 0, 0);
        });
      })
      .catch((err) => {
        if (!active || err?.name === 'RenderingCancelledException') return;
        setError('Could not render this PDF page.');
        logError(err, 'PdfPreview-render', { docId, pageNumber });
      })
      .finally(() => {
        if (active) setRendering(false);
      });

    return () => {
      active = false;
      renderTask?.cancel();
    };
  }, [containerWidth, docId, pageNumber, pdf]);

  const pageCount = pdf?.numPages || 0;

  return (
    <div ref={containerRef} className="h-full w-full overflow-auto rounded-lg bg-gray-200" role="document" aria-label={`${title} PDF preview`}>
      {pdf && (
        <div className="sticky top-0 z-10 flex items-center justify-center gap-4 border-b border-gray-300 bg-white px-4 py-2 shadow-sm">
          <button
            type="button"
            onClick={() => setPageNumber(page => Math.max(1, page - 1))}
            disabled={pageNumber <= 1}
            className="rounded-lg p-2 text-teal-700 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-35"
            aria-label="Previous PDF page"
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <span className="min-w-28 text-center text-sm font-medium text-gray-700" aria-live="polite">
            Page {pageNumber} of {pageCount}
          </span>
          <button
            type="button"
            onClick={() => setPageNumber(page => Math.min(pageCount, page + 1))}
            disabled={pageNumber >= pageCount}
            className="rounded-lg p-2 text-teal-700 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-35"
            aria-label="Next PDF page"
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
      )}

      {(loading || rendering) && (
        <div className="flex items-center justify-center gap-2 p-4 text-sm text-gray-600" role="status">
          <Loader2 size={18} className="animate-spin" aria-hidden="true" />
          {loading ? 'Loading PDF…' : `Rendering page ${pageNumber}…`}
        </div>
      )}
      {error && <p className="m-4 rounded-lg bg-red-50 p-4 text-center text-sm font-medium text-red-600" role="alert">{error}</p>}
      <div className="flex justify-center p-4">
        <canvas ref={canvasRef} className={`max-w-full bg-white shadow ${pdf && !error ? '' : 'hidden'}`} aria-label={`Page ${pageNumber} of ${title}`} />
      </div>
    </div>
  );
}
