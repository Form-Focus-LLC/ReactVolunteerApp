// components/modals/RsvpModal.jsx
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { LIMITS } from '../../utils/sanitize';
import AccessibleDialog from '../shared/AccessibleDialog';

export default function RsvpModal() {
  const { setShowRsvpModal, handleRsvpSubmit, rsvpForm, setRsvpForm, rsvpError, isAdmin } = useApp();
  const reminderTesting = ['tillerystreettrail-dev', 'demo-watershed'].includes(import.meta.env.VITE_FIREBASE_PROJECT_ID);

  return (
    <AccessibleDialog label="RSVP" onClose={() => setShowRsvpModal(false)}>
      <div className="bg-white rounded-2xl p-8 max-w-md w-full shadow-2xl">
        <div className="flex justify-between items-center mb-6">
          <h2 id="rsvp-modal-title" className="text-2xl font-bold text-gray-800">RSVP</h2>
          <button aria-label="Close RSVP" onClick={() => setShowRsvpModal(false)} className="text-gray-400 hover:text-gray-600"><X size={24} /></button>
        </div>
        <form onSubmit={handleRsvpSubmit} className="space-y-4">
          <label className="block">Name<input type="text" autoComplete="name" placeholder="Name" required value={rsvpForm.name} onChange={e => setRsvpForm({ ...rsvpForm, name: e.target.value })} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" /></label>
          <label className="block">Email<input type="email" autoComplete="email" placeholder="Email" required value={rsvpForm.email} onChange={e => setRsvpForm({ ...rsvpForm, email: e.target.value })} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" /></label>
          <label className="block">Comments (optional)<textarea placeholder="Comments (optional)" maxLength={LIMITS.comment} value={rsvpForm.comments} onChange={e => setRsvpForm({ ...rsvpForm, comments: e.target.value })} rows={2} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" /></label>
          {isAdmin && reminderTesting && <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" checked={!!rsvpForm.emailReminder} onChange={e => setRsvpForm({ ...rsvpForm, emailReminder: e.target.checked })} className="mt-1" />
            Email a dev test reminder to my verified admin account at 9 AM Central the day before. This uses my account email, not the RSVP email above. Cancel my RSVP to stop a pending reminder.
          </label>}
          {rsvpError && <p role="alert" className="text-red-500 text-sm bg-red-50 px-4 py-2 rounded-lg">{rsvpError}</p>}
          <button type="submit" className="w-full bg-teal-500 text-white py-3 rounded-xl font-semibold hover:bg-teal-600">Confirm RSVP</button>
        </form>
      </div>
    </AccessibleDialog>
  );
}
