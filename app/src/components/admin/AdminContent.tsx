// components/admin/AdminContent.jsx
import { useState, useEffect } from 'react';
import { Save, Check, User, Upload, Loader, Target, Leaf } from 'lucide-react';
import { db, storage } from '../../firebase';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { sanitizeSiteContentForm, detectMalicious, LIMITS } from '../../utils/sanitize';
import { logError } from '../../utils/logError';
import { useApp } from '../../context/AppContext';
import MarkdownEditor from '../shared/MarkdownEditor';
import Markdown from '../shared/Markdown';

export default function AdminContent() {
  const { siteContent, isAdmin, currentUser } = useApp();
  const [draft, setDraft] = useState(siteContent);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [imgLoading, setImgLoading] = useState(false);

  useEffect(() => { setDraft(siteContent); }, [siteContent]);
  const setAbout = (patch) => setDraft(d => ({ ...d, about: { ...d.about, ...patch } }));

  const handleImage = async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    if (!['image/jpeg', 'image/png'].includes(file.type)) { setError('Profile image must be JPG or PNG.'); return; }
    if (file.size > 5 * 1024 * 1024) { setError('Image must be under 5 MB.'); return; }
    setError(''); setImgLoading(true);
    try {
      const safe = file.name.replace(/[^\w.-]/g, '_').slice(0, 80);
      const path = `siteContent/profile_${Date.now()}_${safe}`;
      const r = ref(storage, path);
      await uploadBytes(r, file, { contentType: file.type });
      const url = await getDownloadURL(r);
      if (draft.about?.imagePath) await deleteObject(ref(storage, draft.about.imagePath)).catch(() => {});
      setAbout({ imageUrl: url, imagePath: path });
    } catch (err) { setError('Image upload failed.'); logError(err, 'siteContent-image'); }
    finally { setImgLoading(false); e.target.value = ''; }
  };

  const handleSave = async () => {
    setError(''); setSaving(true);
    try {
      const clean = sanitizeSiteContentForm(draft);
      for (const [name, val] of [['Mission', clean.mission], ['Goals', clean.goals],
        ['Name', clean.about.name], ['Bio', clean.about.bio]]) {
        const { blocked, reason } = detectMalicious(val);
        if (blocked) { setError(`${name} blocked: ${reason}`); setSaving(false); return; }
      }
      await setDoc(doc(db, 'siteContent', 'main'),
        { ...clean, updatedAt: serverTimestamp(), updatedBy: currentUser?.id || null }, { merge: true });
      setSaved(true); setTimeout(() => setSaved(false), 2500);
    } catch (err) { setError('Could not save. Please try again.'); logError(err, 'siteContent-save'); }
    finally { setSaving(false); }
  };

  if (!isAdmin) return null;

  return (
    <div className="space-y-6">
      {/* About Me */}
      <div className="bg-white rounded-2xl shadow-lg p-6">
        <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2 mb-4"><User className="text-teal-600" /> About Me</h2>
        <div className="flex flex-col sm:flex-row gap-6">
          <div className="flex flex-col items-center gap-3">
            {draft.about?.imageUrl
              ? <img src={draft.about.imageUrl} alt="" className="w-28 h-28 rounded-full object-cover ring-4 ring-teal-50" />
              : <div className="w-28 h-28 rounded-full bg-teal-100 flex items-center justify-center text-teal-500"><User size={40} /></div>}
            <label className="text-sm text-teal-600 hover:text-teal-700 cursor-pointer flex items-center gap-1.5">
              {imgLoading ? <Loader size={14} className="animate-spin" /> : <Upload size={14} />} Change photo
              <input type="file" accept=".jpg,.jpeg,.png" onChange={handleImage} className="hidden" />
            </label>
          </div>
          <div className="flex-1 space-y-3">
            <input type="text" placeholder="Your name" maxLength={LIMITS.name} value={draft.about?.name || ''}
              onChange={e => setAbout({ name: e.target.value })}
              className="w-full px-4 py-2 rounded-lg border border-gray-200 focus:border-teal-500 outline-none" />
            <MarkdownEditor label="Introduction" rows={6} maxLength={LIMITS.bio}
              value={draft.about?.bio || ''} onChange={v => setAbout({ bio: v })} />
          </div>
        </div>
      </div>

      {/* Mission */}
      <div className="bg-white rounded-2xl shadow-lg p-6">
        <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2 mb-4"><Leaf className="text-emerald-600" /> Our Mission</h2>
        <MarkdownEditor maxLength={LIMITS.markdown} value={draft.mission || ''} onChange={v => setDraft(d => ({ ...d, mission: v }))} />
      </div>

      {/* Goals */}
      <div className="bg-white rounded-2xl shadow-lg p-6">
        <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2 mb-4"><Target className="text-teal-600" /> Our Goals</h2>
        <MarkdownEditor maxLength={LIMITS.markdown} value={draft.goals || ''} onChange={v => setDraft(d => ({ ...d, goals: v }))} />
      </div>

      {error && <p className="text-red-500 text-sm bg-red-50 px-4 py-2 rounded-lg">{error}</p>}
      <div className="flex items-center gap-3">
        <button onClick={handleSave} disabled={saving}
          className={`flex items-center gap-2 px-6 py-2.5 rounded-xl font-semibold text-white ${saving ? 'bg-gray-300' : 'bg-teal-500 hover:bg-teal-600'}`}>
          {saving ? <Loader size={16} className="animate-spin" /> : <Save size={16} />} Save changes
        </button>
        {saved && <span className="text-emerald-600 text-sm flex items-center gap-1"><Check size={16} /> Saved</span>}
      </div>
    </div>
  );
}