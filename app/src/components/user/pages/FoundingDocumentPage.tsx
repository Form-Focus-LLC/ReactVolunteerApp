import { lazy, Suspense, useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { FoundingDocument } from '../../../foundingDocuments';
import AppLink from '../../shared/AppLink';

const PdfPreview = lazy(() => import('../../PdfPreview'));

export default function FoundingDocumentPage({ document }: { document: FoundingDocument }) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setBlob(null);
    setError(false);
    // The catalog contains build-generated, same-origin Hosting asset URLs.
    // No document callable, Storage URL, or native PDF frame is involved.
    void fetch(document.href, { mode: 'same-origin', signal: controller.signal })
      .then(response => {
        if (!response.ok || !response.headers.get('content-type')?.toLowerCase().startsWith('application/pdf')) {
          throw new Error('PDF unavailable');
        }
        return response.blob();
      })
      .then(file => { if (!controller.signal.aborted) setBlob(file); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [document.href, attempt]);

  return (
    <div className="mx-auto max-w-6xl space-y-4 print:hidden">
      <AppLink to="/resources" className="inline-flex items-center gap-2 rounded text-sm font-medium text-teal-700 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4">
        <ArrowLeft size={16} aria-hidden="true" />Back to Resources
      </AppLink>
      <header>
        <h1 className="text-2xl font-bold text-gray-800">{document.title}</h1>
        <p className="mt-2 text-gray-600">{document.description}</p>
      </header>
      <div className="h-[75dvh] min-h-80 overflow-hidden rounded-xl border border-gray-200 bg-white">
        {error ? (
          <div className="p-6">
            <p role="alert" className="text-red-700">Could not load this document.</p>
            <button type="button" onClick={() => setAttempt(value => value + 1)}
              className="mt-3 rounded-lg border border-teal-700 px-3 py-2 text-teal-800">Try again</button>
          </div>
        ) : blob ? (
          <Suspense fallback={<p role="status" className="p-6 text-gray-600">Preparing PDF preview…</p>}>
            <PdfPreview blob={blob} docId={document.id} title={document.title} reportErrors={false} />
          </Suspense>
        ) : <p role="status" className="p-6 text-gray-600">Loading document…</p>}
      </div>
    </div>
  );
}
