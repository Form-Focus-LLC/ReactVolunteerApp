import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import PdfPreview from '../../src/components/PdfPreview';
import PdfUploadPreview from '../../src/components/PdfUploadPreview';
import '../../src/index.css';

export default function Harness() {
  const [file, setFile] = useState<File | null>(null);
  const [submissions, setSubmissions] = useState(0);
  if (location.search === '?upload-preview') return <main className="public-site-theme min-h-screen bg-white p-4 text-gray-900">
    <h1 className="text-xl font-bold">PDF upload preview test</h1>
    <form onSubmit={event => { event.preventDefault(); setSubmissions(value => value + 1); }}>
      <label className="block">PDF fixture<input type="file" accept="application/pdf"
        onChange={event => setFile(event.target.files?.[0] || null)} /></label>
      <PdfUploadPreview file={file} />
      <button type="button" onClick={() => setFile(null)}>Clear selection</button>
      <button type="submit">Upload test</button>
      <p>Submissions: {submissions}</p>
    </form>
  </main>;
  return <>
    <input type="file" aria-label="PDF fixture" accept="application/pdf"
      onChange={event => setFile(event.target.files?.[0] || null)} />
    <div style={{ width: 'calc(100vw - 32px)', height: '90vh' }}>
      {file && <PdfPreview blob={file} docId="render-regression" title="Rendering fixture" />}
    </div>
  </>;
}

createRoot(document.getElementById('root')!).render(<Harness />);
