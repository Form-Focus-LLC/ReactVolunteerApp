import { DEFAULT_EVENT_REGISTRATION } from '@watershed/shared';

export default function EventRegistrationFields({ eventForm, setEventForm }: { eventForm: any; setEventForm: (value: any) => void }) {
  const registration = { ...DEFAULT_EVENT_REGISTRATION, ...eventForm.registration };
  const update = (patch: Record<string, unknown>) => setEventForm({ ...eventForm, registration: { ...registration, ...patch } });
  const field = 'mt-1 block w-full rounded-xl border border-gray-200 px-4 py-3';
  return <fieldset className="space-y-4 border-t pt-4">
    <legend className="font-semibold text-gray-800">Registration settings</legend>
    <p className="text-sm text-gray-600">Single/One-Time · Volunteer · Public · Central Time (America/Chicago). These fields follow GivePulse’s event setup for easy manual transfer.</p>
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="text-sm">End time (same date)<input type="time" required={!!eventForm.registration} value={registration.endTime} onChange={e => update({ endTime: e.target.value })} className={field} /></label>
      <label className="text-sm">Participants needed<input type="number" min={1} max={1000} required value={registration.participantsNeeded} onChange={e => update({ participantsNeeded: Number(e.target.value) })} className={field} /></label>
      <label className="text-sm">Registration open date and time<input type="datetime-local" value={registration.opensAt} onChange={e => update({ opensAt: e.target.value })} className={field} /><span className="text-xs text-gray-500">Leave blank to open when guest registration is enabled.</span></label>
      <label className="text-sm">Registration close date and time<input type="datetime-local" value={registration.closesAt} onChange={e => update({ closesAt: e.target.value })} className={field} /><span className="text-xs text-gray-500">Leave blank to close when the event ends.</span></label>
    </div>
    <label className="block text-sm">Address notes<textarea maxLength={1000} rows={2} value={registration.addressNotes} onChange={e => update({ addressNotes: e.target.value })} className={field} placeholder="Parking, meeting point, and directions" /></label>
    <label className="block text-sm">GivePulse event link (optional)<input type="url" value={registration.givePulseUrl} onChange={e => update({ givePulseUrl: e.target.value })} placeholder="https://www.givepulse.com/event/…" className={field} /><span className="text-xs text-gray-500">Shown as the GivePulse registration option on the event details page.</span></label>
    <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={registration.guestEnabled} onChange={e => update({ guestEnabled: e.target.checked })} className="mt-1" />Allow guest registration with first name, last name, email (no verification), and all three liability agreements. A parent or guardian can add minors.</label>
    <p className="text-xs text-gray-600">Participants needed limits the guest places on this site, including minors. GivePulse registrations are separate; coordinate the available places across both sites. Guests can request deletion at any time, including after the event.</p>
    <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={registration.cancelled} onChange={e => update({ cancelled: e.target.checked })} className="mt-1" />Mark this event cancelled and close guest registration.</label>
    <details className="rounded-xl border border-gray-200 p-3">
      <summary className="cursor-pointer font-medium text-teal-700">Event details for manual GivePulse transfer</summary>
      <label className="mt-3 block text-sm">Select and copy these details<textarea readOnly rows={14} className={field} onFocus={e => e.target.select()} value={[
        `Title: ${eventForm.title || ''}`, `Description: ${eventForm.description || ''}`,
        'Event Type: Volunteer', 'Frequency: Single/One-Time', 'Timezone: America/Chicago', 'Privacy Level: Public',
        `Start Date & Time: ${eventForm.date || ''} ${eventForm.time || ''}`,
        `End Date & Time: ${eventForm.date || ''} ${registration.endTime}`,
        `Participants Needed: ${registration.participantsNeeded}`, `Address: ${eventForm.location || ''}`,
        `Address Notes: ${registration.addressNotes}`, `Registration Open Date: ${registration.opensAt || 'Immediately'}`,
        `Registration Close Date: ${registration.closesAt || 'When the event ends'}`,
      ].join('\n')} /></label>
      <p className="mt-2 text-xs text-gray-600">Copy the cover photo and its caption separately from Images. This does not publish or update anything on GivePulse.</p>
    </details>
  </fieldset>;
}
