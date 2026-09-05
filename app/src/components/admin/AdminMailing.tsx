import { useState } from 'react';
import { Mail, X, Download, CheckCircle, AlertCircle, FileSpreadsheet } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { generateMailingListCsv } from '../../utils/sanitize';
import { logError } from '../../utils/logError';

export default function AdminMailing() {
  const { mailingList = [], removeMail, isAdmin } = useApp();

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  if (!isAdmin) {
    return (
      <div className="p-6 text-center text-red-600 bg-red-50 rounded-2xl" role="alert">
        Admin access is required to view the mailing list.
      </div>
    );
  }

  const handleExportCsv = () => {
    setFeedback(null);

    // Empty list check
    if (!mailingList || mailingList.length === 0) {
      setFeedback({
        type: 'error',
        message: 'No subscribers in the mailing list to export.',
      });
      return;
    }

    try {
      // 1. Generate sanitized CSV defending against formula injection
      const csvContent = generateMailingListCsv(mailingList);

      // 2. Predictable, repeatable file name convention: mailing-list-YYYY-MM-DD.csv
      const today = new Date().toISOString().slice(0, 10);
      const fileName = `mailing-list-${today}.csv`;

      // 3. Trigger browser download
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', fileName);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      // 4. Success feedback
      setFeedback({
        type: 'success',
        message: `Export successful! Downloaded ${fileName} (${mailingList.length} subscribers).`,
      });
    } catch (err: any) {
      // 5. Failure feedback
      const msg = err?.message || 'An error occurred during CSV export.';
      setFeedback({
        type: 'error',
        message: `Export failed: ${msg}`,
      });
      logError(err, 'AdminMailing-exportCsv');
    }
  };

  return (
    <div className="bg-white rounded-2xl shadow-lg overflow-hidden space-y-4">
      {/* Header */}
      <div className="px-6 py-4 border-b flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Mail className="text-emerald-600" size={24} />
          <div>
            <h2 className="text-xl font-bold text-gray-800">
              Mailing List ({mailingList.length})
            </h2>
            <p className="text-xs text-gray-500">
              Manage newsletter subscribers and export subscriber records.
            </p>
          </div>
        </div>

        {/* Export CSV Button */}
        <button
          onClick={handleExportCsv}
          className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-xl text-sm font-semibold hover:bg-emerald-700 transition-colors shadow-sm"
          aria-label="Export mailing list as CSV"
        >
          <Download size={16} />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Feedback Messages */}
      {feedback && (
        <div className="px-6">
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
              feedback.type === 'error'
                ? 'bg-red-50 text-red-700 border border-red-200'
                : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
            }`}
          >
            {feedback.type === 'error' ? (
              <AlertCircle size={16} className="text-red-500 flex-shrink-0" />
            ) : (
              <CheckCircle size={16} className="text-emerald-600 flex-shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
        </div>
      )}

      {/* Subscribers Grid / Empty State */}
      <div className="p-6">
        {mailingList.length === 0 ? (
          <div className="text-center py-12 text-gray-400 space-y-2">
            <FileSpreadsheet size={40} className="mx-auto text-gray-300" />
            <p className="text-sm font-medium">No subscribers yet.</p>
            <p className="text-xs">When users subscribe via the landing page, they will appear here.</p>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2.5">
            {mailingList.map((item: any, i: number) => (
              <div
                key={item.id || i}
                className="bg-emerald-50 text-emerald-800 border border-emerald-100 px-3.5 py-1.5 rounded-full flex items-center gap-2 text-xs font-medium shadow-sm hover:bg-emerald-100/70 transition-colors"
              >
                <span>{item.email}</span>
                <button
                  onClick={() => removeMail(item)}
                  className="hover:bg-emerald-200 text-emerald-600 rounded-full p-1 transition-colors"
                  title="Remove subscriber"
                  aria-label={`Remove subscriber ${item.email}`}
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
