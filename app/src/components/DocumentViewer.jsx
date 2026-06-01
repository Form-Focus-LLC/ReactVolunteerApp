import { X, Download, FileText } from 'lucide-react';

export default function DocumentViewer({ doc, onClose }) {
  if (!doc) return null;
  const isPdf = doc.type === 'PDF' || doc.storageUrl?.toLowerCase().includes('.pdf');
  const isImg = ['JPG', 'PNG'].includes(doc.type);

  return (
    <div className="fixed inset-0 bg-black/70 z-[3000] flex flex-col">
      <div className="bg-white border-b px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <FileText size={18} className="text-teal-600 shrink-0" />
          <h3 className="font-semibold text-gray-800 truncate">{doc.title || doc.name}</h3>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <a href={doc.storageUrl} download={doc.name}
             className="flex items-center gap-1 px-3 py-1.5 text-sm text-teal-600 hover:bg-teal-50 rounded-lg">
            <Download size={16} /> Download
          </a>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 p-1.5">
            <X size={22} />
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-auto bg-gray-100 flex items-center justify-center p-4">
        {isPdf && (
          // Browser's built-in PDF viewer is fine for most needs and avoids bundling pdf.js viewer
          <iframe src={`${doc.storageUrl}#toolbar=1`} title={doc.title}
            className="w-full h-full bg-white rounded-lg shadow" />
        )}
        {isImg && (
          <img src={doc.storageUrl} alt={doc.title} className="max-w-full max-h-full rounded-lg shadow" />
        )}
        {!isPdf && !isImg && (
          <div className="text-white text-center">
            <p>Preview not available for this file type.</p>
            <a href={doc.storageUrl} target="_blank" rel="noreferrer"
               className="text-teal-300 underline">Open file</a>
          </div>
        )}
      </div>
      {doc.notes && (
        <div className="bg-white border-t px-4 py-3 text-sm text-gray-600 max-h-32 overflow-auto">
          {doc.notes}
        </div>
      )}
    </div>
  );
}