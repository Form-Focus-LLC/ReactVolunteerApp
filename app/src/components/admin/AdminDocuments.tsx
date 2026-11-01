// components/admin/AdminDocuments.jsx
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Upload, FileText, Eye, CheckCircle, XCircle, Trash2, Loader, X } from 'lucide-react';
import { useApp } from '@runtime/app-context';
import { LIMITS } from '../../utils/sanitize';
import AdminStorageInventory from './AdminStorageInventory';
import PdfUploadPreview from '../PdfUploadPreview';

export default function AdminDocuments() {
  const {
    allUserDocs, handleAdminUpload, adminUploadForm, setAdminUploadForm,
    adminUploadError, setAdminUploadError, adminUploadLoading,
    approveDoc, rejectDoc, setViewingDoc, togglePublishDoc, deleteDocRecord,
    docModerationError,
  } = useApp();

  const pending = allUserDocs.filter(d => d.status === 'pending');
  const fileInput = useRef<HTMLInputElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const [uploadNotice, setUploadNotice] = useState('');

  // Also clear the native file picker after a successful upload. Otherwise
  // choosing the same file again may not emit a change event.
  useEffect(() => {
    if (!adminUploadForm.file && fileInput.current) fileInput.current.value = '';
  }, [adminUploadForm.file]);

  const removeSelectedFile = () => {
    if (adminUploadLoading) return;
    setAdminUploadForm(form => ({ ...form, file: null }));
    setAdminUploadError('');
    if (fileInput.current) fileInput.current.value = '';
    setUploadNotice('Selected file removed. Title and notes kept.');
    fileInput.current?.focus();
  };

  const cancelUpload = () => {
    if (adminUploadLoading) return;
    setAdminUploadForm({ title: '', notes: '', publish: false, file: null });
    setAdminUploadError('');
    if (fileInput.current) fileInput.current.value = '';
    setUploadNotice('Upload canceled. The draft has been cleared; saved documents are unchanged.');
    titleInput.current?.focus();
  };

  return (
    <div className="space-y-6">
      {docModerationError && (
        <div role="alert" className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl flex items-center gap-2">
          <AlertTriangle size={18} className="shrink-0" />
          <span className="text-sm">{docModerationError}</span>
        </div>
      )}
      {pending.length > 0 && (
        <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
          <div className="px-6 py-4 border-b bg-orange-50 flex items-center gap-3"><AlertTriangle className="text-orange-500" /><h2 className="text-xl font-bold text-orange-800">Pending Review ({pending.length})</h2></div>
          <div className="p-4 space-y-3">{pending.map(d=>(
            <div key={d.id} className="flex items-center justify-between p-4 border border-orange-200 bg-orange-50/50 rounded-xl">
              <div className="flex items-center gap-4"><div><p className="font-medium text-gray-800">{d.userName}</p><p className="text-gray-500 text-sm">{d.userEmail}</p></div><div className="flex items-center gap-2"><span className="bg-red-100 text-red-600 px-2 py-0.5 rounded text-xs">{d.type}</span><span className="text-gray-700">{d.name}</span></div></div>
              <div className="flex gap-2"><button type="button" onClick={()=>setViewingDoc(d)} aria-label={`Preview ${d.name}`} className="text-teal-600 hover:bg-teal-50 p-2 rounded-lg"><Eye size={18}/></button><button onClick={()=>approveDoc(d.id)} aria-label={`Approve ${d.name}`} className="text-emerald-600 hover:bg-emerald-50 p-2 rounded-lg"><CheckCircle size={18}/></button><button onClick={()=>rejectDoc(d.id)} aria-label={`Reject ${d.name}`} className="text-red-500 hover:bg-red-50 p-2 rounded-lg"><XCircle size={18}/></button></div>
            </div>
          ))}</div>
        </div>
      )}
      <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
        <div className="px-6 py-4 border-b flex items-center gap-3"><Upload className="text-emerald-600" /><h2 className="text-xl font-bold text-gray-800">Upload Document</h2></div>
        <form onSubmit={handleAdminUpload} className="p-6 space-y-3">
          <fieldset disabled={adminUploadLoading} className="min-w-0 space-y-3">
          <legend className="sr-only">New document upload</legend>
          <div className="grid md:grid-cols-2 gap-3">
            <label className="block">Document title<input ref={titleInput} type="text" placeholder="Title" maxLength={LIMITS.name} value={adminUploadForm.title}
              onChange={e => { setAdminUploadError(''); setAdminUploadForm({ ...adminUploadForm, title: e.target.value }); }}
              className="w-full px-4 py-2 rounded-lg border border-gray-200 focus:border-emerald-500 outline-none" /></label>
            <label className="block">Document file<input ref={fileInput} type="file" accept=".pdf,.jpg,.jpeg,.png,.csv"
              onChange={e => { setUploadNotice(''); setAdminUploadError(''); setAdminUploadForm({ ...adminUploadForm, file: e.target.files?.[0] || null }); }}
              className="block w-full text-sm text-gray-500 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100" /></label>
          </div>
          {adminUploadForm.file && <div role="group" aria-label="Selected document" className="rounded-xl border border-gray-200 p-3">
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 break-words text-sm font-medium text-gray-800">{adminUploadForm.file.name}</p>
              <button type="button" onClick={removeSelectedFile} aria-label={`Remove selected file ${adminUploadForm.file.name}`}
                title="Remove selected file" className="shrink-0 rounded-lg p-3 text-gray-700 hover:bg-red-50 hover:text-red-700 disabled:opacity-50">
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <PdfUploadPreview file={adminUploadForm.file} />
          </div>}
          <p className="text-sm text-gray-700">PDFs and images: up to 10 MB. CSV: up to 1 MB and 2,000 rows; formulas are stored as text. Documents open inline. Review files for private information before publishing; contact-list imports belong in Mailing or Volunteers.</p>
          <label className="block">Notes / description (optional)<textarea placeholder="Notes / description (optional)" maxLength={LIMITS.comment} rows={2} value={adminUploadForm.notes}
            onChange={e => { setAdminUploadError(''); setAdminUploadForm({ ...adminUploadForm, notes: e.target.value }); }}
            className="w-full px-4 py-2 rounded-lg border border-gray-200 focus:border-emerald-500 outline-none" /></label>
          <label className="flex items-center gap-2 text-sm text-gray-600">
            <input type="checkbox" checked={adminUploadForm.publish}
              onChange={e => setAdminUploadForm({ ...adminUploadForm, publish: e.target.checked })} />
            Publish to public Documents tab immediately
          </label>
          {adminUploadError && <p role="alert" className="text-red-500 text-sm bg-red-50 px-4 py-2 rounded-lg">{adminUploadError}</p>}
          <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={adminUploadLoading}
            className={`px-6 py-2 rounded-lg font-medium text-white ${adminUploadLoading ? 'bg-gray-300' : 'bg-emerald-500 hover:bg-emerald-600'}`}>
            {adminUploadLoading ? <span className="flex items-center gap-2"><Loader size={16} className="animate-spin" />Uploading…</span> : 'Upload'}
          </button>
          <button type="button" onClick={cancelUpload} disabled={adminUploadLoading}
            className="rounded-lg border border-gray-400 px-6 py-2 font-medium text-gray-800 hover:bg-gray-100 disabled:opacity-50">Cancel</button>
          </div>
          </fieldset>
          {adminUploadLoading && <p role="status" className="text-sm text-gray-700">Upload in progress. Please wait before changing or clearing this form.</p>}
          <p role="status" className="text-sm text-gray-700">{uploadNotice}</p>
        </form>
      </div>
      <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
        <div className="px-6 py-4 border-b flex items-center gap-3"><FileText className="text-teal-600" /><h2 className="text-xl font-bold text-gray-800">Document records ({allUserDocs.length})</h2></div>
        <div className="overflow-x-auto" role="region" aria-label="Document records" tabIndex={0}>
        <table className="w-full"><thead className="bg-gray-50 text-gray-600 text-sm"><tr><th scope="col" className="px-6 py-3 text-left">User</th><th scope="col" className="px-6 py-3 text-left">Document</th><th scope="col" className="px-6 py-3 text-left">Status</th><th scope="col" className="px-6 py-3 text-right">Actions</th></tr></thead>
        <tbody className="divide-y">{allUserDocs.map(d=>(
          <tr key={d.id} className="hover:bg-gray-50">
            <td className="px-6 py-3">
              <p className="font-medium">{d.userName}</p>
              <p className="text-gray-500 text-sm">{d.userEmail}</p>
            </td>
            <td className="px-6 py-3">
              <span className="bg-red-100 text-red-600 px-2 py-0.5 rounded text-xs mr-2">{d.type}</span>{d.name}
            </td>
            <td className="px-6 py-3">
              <span className={`px-2 py-1 rounded-full text-xs ${
                d.status === 'approved' ? 'bg-emerald-100 text-emerald-700'
                : d.status === 'rejected' ? 'bg-red-100 text-red-700'
                : 'bg-orange-100 text-orange-700'}`}>{d.status}</span>
            </td>
            <td className="px-6 py-3 text-right space-x-1">
              <button onClick={() => setViewingDoc(d)} aria-label={`Preview ${d.name}`}
                className="inline-flex text-teal-600 hover:bg-teal-50 p-2 rounded-lg">
                <Eye size={16}/>
              </button>
              {d.status === 'approved' && d.visibility === 'public' && (
                <button onClick={() => togglePublishDoc(d)}
                  className={`px-2 py-1 rounded text-xs ${
                    d.published ? 'bg-teal-100 text-teal-700' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}>
                  {d.published ? 'Listed' : 'List publicly'}
                </button>
              )}
              <button onClick={() => deleteDocRecord(d)} aria-label={`Delete ${d.name}`} className="text-red-500 hover:bg-red-50 p-2 rounded-lg">
                <Trash2 size={16}/>
              </button>
            </td>
          </tr>
        ))}</tbody></table></div>
        {allUserDocs.length===0 && <p className="text-gray-400 text-center py-8">No uploads yet.</p>}
      </div>
      <AdminStorageInventory onPreview={setViewingDoc} />
    </div>
  );
}
