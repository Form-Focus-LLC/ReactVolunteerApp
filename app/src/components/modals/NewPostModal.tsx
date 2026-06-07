// components/modals/NewPostModal.jsx
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export default function NewPostModal() {
  const {
    setShowNewPostModal, currentUser, handleNewPost,
    newPostForm, setNewPostForm, postError, setPostError,
  } = useApp();

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="new-post-modal-title" className="fixed inset-0 bg-black/50 flex items-center justify-center z-[2000] p-4">
      <div className="bg-white rounded-2xl p-8 max-w-lg w-full shadow-2xl">
        <div className="flex justify-between items-center mb-4">
          <h2 id="new-post-modal-title" className="text-2xl font-bold text-gray-800">New Post</h2>
          <button onClick={() => setShowNewPostModal(false)} className="text-gray-400 hover:text-gray-600"><X size={24} /></button>
        </div>
        {currentUser?.moderated ? (
          <p className="text-sm text-amber-600 bg-amber-50 px-4 py-2 rounded-lg mb-4">
            Your account is under review — posts will be checked by a moderator before appearing.
          </p>
        ) : (
          <p className="text-sm text-emerald-600 bg-emerald-50 px-4 py-2 rounded-lg mb-4">
            Your post will appear immediately.
          </p>
        )}
        <form onSubmit={handleNewPost} className="space-y-4">
          <input type="text" placeholder="Title" required maxLength={100} value={newPostForm.title} onChange={e => setNewPostForm({ ...newPostForm, title: e.target.value })} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" />
          <textarea placeholder="What's on your mind?" required maxLength={1000} value={newPostForm.content} onChange={e => setNewPostForm({ ...newPostForm, content: e.target.value })} rows={5} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" />
          {postError && <p className="text-red-500 text-sm bg-red-50 px-4 py-2 rounded-lg">{postError}</p>}
          <div className="flex gap-3">
            <button type="button" onClick={() => { setShowNewPostModal(false); setPostError(''); }} className="flex-1 py-3 border border-gray-200 rounded-xl hover:bg-gray-50">Cancel</button>
            <button type="submit" className="flex-1 bg-teal-500 text-white py-3 rounded-xl font-semibold hover:bg-teal-600">Submit for Review</button>
          </div>
        </form>
      </div>
    </div>
  );
}
