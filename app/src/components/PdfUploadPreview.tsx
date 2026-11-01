import { lazy, Suspense, useEffect, useState } from 'react';
import { Expand, FileText, X } from 'lucide-react';
import AccessibleDialog from './shared/AccessibleDialog';

const PdfPreview = lazy(() => import('./PdfPreview'));
const MAX_PDF_BYTES = 10 * 1024 * 1024;
type Thumbnail = { file: File; url: string; failed: boolean };

// Preview the selected local file, never a Storage URL or an upload ticket.
export default function PdfUploadPreview({ file }: { file: File | null }) {
  const [thumbnail, setThumbnail] = useState<Thumbnail | null>(null);
  const [expandedFile, setExpandedFile] = useState<File | null>(null);
  const isPdf = file?.type === 'application/pdf';
  const validSize = !!file && file.size > 0 && file.size <= MAX_PDF_BYTES;

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setThumbnail(null);
    setExpandedFile(null);
    if (isPdf && validSize && file) {
      void import('../utils/thumbnail')
        .then(({ makeThumbnail }) => active ? makeThumbnail(file) : null)
        .then(blob => {
          if (!active) return;
          if (blob) objectUrl = URL.createObjectURL(blob);
          setThumbnail({ file, url: objectUrl, failed: !blob });
        })
        .catch(() => {
          if (active) setThumbnail({ file, url: '', failed: true });
        });
    }
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file, isPdf, validSize]);

  if (!isPdf || !file) return null;
  if (!validSize) return <p role="alert" className="text-sm text-red-700">Choose a non-empty PDF no larger than 10 MB to preview.</p>;
  const current = thumbnail?.file === file ? thumbnail : null;
  const expanded = expandedFile === file;

  return (
    <section aria-label="Selected PDF preview" className="rounded-xl border border-gray-200 bg-gray-50 p-4">
      <div className="flex flex-wrap items-center gap-4">
        <button type="button" aria-label={`Expand PDF preview for ${file.name}`} aria-haspopup="dialog"
          onClick={() => setExpandedFile(file)}
          className="flex w-36 shrink-0 flex-col items-center gap-2 rounded-lg border border-teal-700 bg-white p-2 text-sm font-medium text-teal-800 hover:bg-teal-50">
          {current?.url
            ? <img src={current.url} alt={`First page of ${file.name}`} className="h-40 w-full object-contain" />
            : <span className="flex h-40 items-center justify-center"><FileText size={40} aria-hidden="true" /></span>}
          <span className="flex items-center gap-1"><Expand size={16} aria-hidden="true" />Expand preview</span>
        </button>
        <div className="min-w-0 flex-1 basis-40 text-sm text-gray-700">
          <p className="break-words font-semibold text-gray-900">{file.name}</p>
          <p role="status" className="mt-1">{!current ? 'Preparing first-page thumbnail…'
            : current.failed ? 'Thumbnail unavailable. You can still try the expanded preview or select another file.'
              : 'First-page thumbnail. Expand to review every page.'}</p>
          <p className="mt-2">Preview only. Nothing is uploaded until you choose Upload.</p>
        </div>
      </div>
      {expanded && <AccessibleDialog fullscreen label={`PDF upload preview: ${file.name}`} onClose={() => setExpandedFile(null)}>
        <div className="flex items-center justify-between gap-3 border-b bg-white px-4 py-3">
          <div className="min-w-0">
            <h2 className="break-words font-semibold text-gray-900">{file.name}</h2>
            <p className="text-sm text-gray-700">Local preview — not uploaded</p>
          </div>
          <button type="button" onClick={() => setExpandedFile(null)} aria-label="Close PDF upload preview"
            className="shrink-0 rounded-lg p-3 text-gray-700 hover:bg-gray-100"><X size={24} aria-hidden="true" /></button>
        </div>
        <div className="min-h-0 flex-1 bg-gray-100 p-2 sm:p-4">
          <Suspense fallback={<p role="status">Preparing PDF preview…</p>}>
            <PdfPreview blob={file} docId="local-upload-preview" title={file.name} reportErrors={false} />
          </Suspense>
        </div>
      </AccessibleDialog>}
    </section>
  );
}
