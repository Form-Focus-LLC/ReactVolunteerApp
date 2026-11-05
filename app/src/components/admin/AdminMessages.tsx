// components/admin/AdminMessages.tsx
// Inbox for member contact messages: pick a message from the list, read it in
// full, and reply to that specific message. Selection is tracked by id and
// reply drafts are kept per message, so live updates (a new message arriving,
// a reply landing) never swap the message out from under the admin or wipe an
// unsent reply.
import { useEffect, useRef, useState } from 'react';
import { CornerDownRight, Inbox, Loader, Send } from 'lucide-react';
import { useApp } from '@runtime/app-context';
import { LIMITS } from '../../utils/sanitize';
import { logError } from '../../utils/logError';
import { readDraft, writeDraft } from '../../utils/drafts';

function messageDateLabel(value) {
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString() : '';
}

const senderName = message => message.userName || message.userEmail || 'Member';

export default function AdminMessages() {
  const { profileMessages = [], replyToProfileMessage, markFeedbackReviewed, currentUser } = useApp();
  const draftKey = `admin-replies:${currentUser?.id || currentUser?.uid || 'admin'}`;

  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>(() => readDraft(draftKey) ?? {});
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sentId, setSentId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const detailRef = useRef<HTMLDivElement>(null);
  const sendingRef = useRef(false);

  useEffect(() => { writeDraft(draftKey, drafts); }, [draftKey, drafts]);

  const unanswered = profileMessages.filter(m => m.source === 'public-feedback' ? m.status !== 'reviewed' : !m.adminReply);
  const visible = filter === 'open' ? unanswered : profileMessages;
  // The selected message stays open even after it leaves the current filter
  // (e.g. it was just answered), so the admin sees the confirmation.
  const selected = profileMessages.find(m => m.id === selectedId) ?? visible[0] ?? null;

  const select = (id: string) => {
    setSelectedId(id);
    setSentId(null);
    // On narrow screens the detail pane sits below the list.
    if (window.matchMedia?.('(max-width: 767px)').matches) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }));
    }
  };

  const setDraft = (id: string, text: string) => {
    setErrors(previous => ({ ...previous, [id]: '' }));
    setDrafts(previous => {
      const next = { ...previous };
      if (text) next[id] = text; else delete next[id];
      return next;
    });
  };

  const send = async (event, message) => {
    event.preventDefault();
    if (sendingRef.current) return;
    const text = drafts[message.id] || '';
    if (!text.trim()) {
      setErrors(previous => ({ ...previous, [message.id]: 'Please enter a reply message.' }));
      return;
    }
    sendingRef.current = true;
    setSelectedId(message.id);
    setSendingId(message.id);
    setSentId(null);
    try {
      await replyToProfileMessage(message.id, text);
      setDrafts(previous => {
        const current = previous[message.id] || '';
        const remaining = current.startsWith(text) ? current.slice(text.length) : current;
        const next = { ...previous };
        if (remaining) next[message.id] = remaining; else delete next[message.id];
        return next;
      });
      setSentId(message.id);
    } catch (err) {
      setErrors(previous => ({
        ...previous,
        [message.id]: err instanceof Error ? err.message : 'Could not send reply. Please try again.',
      }));
      logError(err, 'AdminMessages-reply', { source: 'app/src/components/admin/AdminMessages.tsx',  id: message.id });
    } finally {
      sendingRef.current = false;
      setSendingId(null);
    }
  };

  const review = async (message) => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSendingId(message.id);
    setErrors(previous => ({ ...previous, [message.id]: '' }));
    try {
      await markFeedbackReviewed(message.id);
    } catch (err) {
      setErrors(previous => ({ ...previous, [message.id]: err instanceof Error ? err.message : 'Could not mark feedback reviewed.' }));
      logError(err, 'AdminMessages-review', { source: 'app/src/components/admin/AdminMessages.tsx', id: message.id });
    } finally {
      sendingRef.current = false;
      setSendingId(null);
    }
  };

  const tabClass = active => `rounded-full px-3 py-1 text-xs font-medium ${active ? 'bg-teal-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`;

  return (
    <section aria-labelledby="admin-messages-heading" className="bg-white rounded-2xl p-5 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h3 id="admin-messages-heading" className="flex items-center gap-2 font-bold text-gray-800">
          <Inbox size={18} className="text-teal-600" aria-hidden="true" />Messages & feedback
        </h3>
        <div role="group" aria-label="Filter messages" className="flex gap-2">
          <button type="button" aria-pressed={filter === 'open'} onClick={() => setFilter('open')} className={tabClass(filter === 'open')}>
            Needs action ({unanswered.length})
          </button>
          <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')} className={tabClass(filter === 'all')}>
            All ({profileMessages.length})
          </button>
        </div>
      </div>

      {profileMessages.length === 0 ? <p className="text-sm text-gray-400">No messages.</p> : (
        <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="min-w-0">
            {visible.length === 0 ? (
              <p className="rounded-xl bg-gray-50 p-4 text-sm text-gray-500">
                All caught up.{' '}
                <button type="button" onClick={() => setFilter('all')} className="font-medium text-teal-700 underline">Show all messages</button>
              </p>
            ) : (
              <ul aria-label="Messages" className="max-h-[32rem] space-y-1 overflow-y-auto pr-1">
                {visible.map(m => {
                  const isSelected = selected?.id === m.id;
                  return (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => select(m.id)}
                        aria-current={isSelected ? 'true' : undefined}
                        aria-label={`${m.topicLabel || m.topic || 'Message'} from ${senderName(m)}`}
                        className={`w-full rounded-lg border px-3 py-2 text-left text-sm ${isSelected ? 'border-teal-300 bg-teal-50' : 'border-transparent hover:bg-gray-50'}`}
                      >
                        <span className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate font-medium text-gray-800">{senderName(m)}</span>
                          {m.source === 'public-feedback'
                            ? <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${m.status === 'reviewed' ? 'bg-emerald-100 text-emerald-700' : 'bg-orange-100 text-orange-700'}`}>{m.status === 'reviewed' ? 'Reviewed' : 'Feedback'}</span>
                            : m.adminReply
                              ? <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] text-emerald-700">Replied</span>
                              : <span className="shrink-0 rounded-full bg-orange-100 px-2 py-0.5 text-[11px] text-orange-700">New</span>}
                          {drafts[m.id] && <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-600">Draft</span>}
                        </span>
                        <span className="block truncate text-xs text-gray-500">
                          {m.topicLabel || m.topic || 'Message'}
                          {messageDateLabel(m.createdAt) ? ` • ${messageDateLabel(m.createdAt)}` : ''}
                        </span>
                        <span className="mt-0.5 block text-gray-600 line-clamp-2">{m.message}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div ref={detailRef} className="min-w-0 scroll-mt-4">
            {selected ? (
              <article aria-label={`Message from ${senderName(selected)}`} className="rounded-xl border border-gray-100 p-4 text-sm">
                <p className="font-semibold text-gray-800">{selected.topicLabel || selected.topic || 'Message'}</p>
                <p className="text-gray-500 break-words">
                  {senderName(selected)}
                  {selected.userEmail && selected.userName ? ` <${selected.userEmail}>` : ''}
                  {messageDateLabel(selected.createdAt) ? ` • ${messageDateLabel(selected.createdAt)}` : ''}
                </p>
                <p className="mt-3 whitespace-pre-wrap break-words leading-relaxed text-gray-800">{selected.message}</p>

                {selected.adminReply && (
                  <div className="mt-3 flex gap-2 rounded-lg border border-emerald-100 bg-emerald-50/60 p-3">
                    <CornerDownRight size={14} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-emerald-700">
                        Reply from {selected.adminReplyByName || 'the team'}
                        {messageDateLabel(selected.adminReplyAt) ? ` • ${messageDateLabel(selected.adminReplyAt)}` : ''}
                      </p>
                      <p className="whitespace-pre-wrap break-words text-gray-700">{selected.adminReply}</p>
                    </div>
                  </div>
                )}

                {selected.source === 'public-feedback' ? <div className="mt-4 space-y-3 border-t border-gray-100 pt-4">
                  <p className="text-xs text-gray-600">
                    Email to tilleryvolunteeradmin@gmail.com: {
                      selected.emailNotificationStatus === 'accepted' ? 'accepted by Brevo'
                        : selected.emailNotificationStatus === 'needs-review' ? 'delivery unconfirmed; check Brevo and this inbox'
                          : selected.emailNotificationStatus === 'unavailable' ? 'not configured; use this inbox'
                            : selected.emailNotificationStatus === 'processing' ? 'processing; check this inbox if it stays pending'
                              : selected.emailNotificationStatus === 'pending' ? 'pending'
                                : 'status unavailable'
                    }
                  </p>
                  {selected.userEmail
                    ? <p className="text-sm">Reply by email: <a className="break-all font-medium text-teal-700 underline" href={`mailto:${selected.userEmail}?subject=${encodeURIComponent(`Re: ${selected.topicLabel || 'Your feedback'} to Friends of Tillery Fields`)}`}>{selected.userEmail}</a></p>
                    : <p className="text-sm text-gray-600">Submitted anonymously. No reply address was provided.</p>}
                  {selected.status === 'reviewed' ? <p className="text-xs text-emerald-700" role="status">Reviewed{messageDateLabel(selected.reviewedAt) ? ` • ${messageDateLabel(selected.reviewedAt)}` : ''}</p>
                    : <button type="button" disabled={sendingId !== null} onClick={() => review(selected)} className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700 disabled:opacity-50">{sendingId === selected.id ? 'Saving...' : 'Mark reviewed'}</button>}
                  {errors[selected.id] && <p role="alert" className="text-xs text-red-600">{errors[selected.id]}</p>}
                </div> : <form onSubmit={e => send(e, selected)} className="mt-4 space-y-2">
                  <textarea
                    aria-label={`Reply to ${senderName(selected)}`}
                    maxLength={LIMITS.comment}
                    rows={5}
                    value={drafts[selected.id] || ''}
                    onChange={e => setDraft(selected.id, e.target.value)}
                    placeholder="Write a reply to this member..."
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 outline-none focus:border-teal-500"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400">
                    <span>{selected.adminReply ? 'Sending replaces your previous reply. The member sees only the latest one.' : 'Drafts are kept in this tab until you send them.'}</span>
                    <span>{(drafts[selected.id] || '').length}/{LIMITS.comment}</span>
                  </div>
                  {errors[selected.id] && <p role="alert" className="text-xs text-red-500">{errors[selected.id]}</p>}
                  <button type="submit" disabled={sendingId !== null}
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white ${sendingId === selected.id ? 'bg-gray-300' : 'bg-teal-500 hover:bg-teal-600'}`}>
                    {sendingId === selected.id
                      ? <><Loader size={12} className="animate-spin" aria-hidden="true" />Sending...</>
                      : <><Send size={12} aria-hidden="true" />Send reply</>}
                  </button>
                  {sentId === selected.id && <p role="status" className="text-xs text-emerald-600">Reply sent.</p>}
                </form>}
              </article>
            ) : (
              <p className="rounded-xl bg-gray-50 p-4 text-sm text-gray-500">Select a message to read it.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
