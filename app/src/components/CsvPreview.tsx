import { logError } from '../utils/logError';
import { useEffect, useState } from 'react';
import { buildCsv, parseCsv } from '@watershed/shared';
import { downloadCsv } from '../services/mailingListExport';

export default function CsvPreview({ blob, title }: { blob: Blob; title: string }) {
  const [rows, setRows] = useState<string[][] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setRows(null); setError('');
    blob.text().then(text => { const parsed = parseCsv(text); if (active) setRows(parsed); })
      .catch((failure) => { void logError(failure, 'CsvPreview-action', { operation: 'CsvPreview.action', source: 'app/src/components/CsvPreview.tsx' }); if (active) setError('This CSV could not be read.'); });
    return () => { active = false; };
  }, [blob]);
  if (error) return <p role="alert">{error}</p>;
  if (!rows) return <p role="status">Reading CSV…</p>;
  const [headers, ...data] = rows;
  return <section className="h-full w-full overflow-auto rounded-lg bg-white p-4" aria-label={`${title} CSV preview`} tabIndex={0}>
    <button type="button" onClick={() => downloadCsv(`${title.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)}.csv`, buildCsv(headers, data))}
      className="mb-4 rounded bg-teal-700 px-4 py-2 text-white">Download CSV (optional)</button>
    <table className="w-full text-left text-sm"><caption className="mb-3 font-semibold">{title} — {data.length} rows</caption>
      <thead><tr>{headers.map((header, index) => <th scope="col" className="border p-2" key={index}>{header || `Column ${index + 1}`}</th>)}</tr></thead>
      <tbody>{data.map((row, index) => <tr key={index}>{row.map((value, column) => <td className="border p-2 whitespace-pre-wrap break-words" key={column}>{value}</td>)}</tr>)}</tbody>
    </table>
  </section>;
}
