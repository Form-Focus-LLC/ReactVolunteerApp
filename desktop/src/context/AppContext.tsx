// desktop/src/context/AppContext.tsx
// Admin-only context for the desktop console. Reuses the same hooks/callables
// as the web app, but: no router (adminTab is local state), no public-site
// handlers, and isAdmin is guaranteed true by AdminGate before mounting.
import type { ReactNode } from 'react';
import { createContext, useContext, useMemo, useRef, useState } from 'react';
import { signOut } from 'firebase/auth';
import { deleteObject, ref, uploadBytes } from 'firebase/storage';
import { auth, storage } from '../firebase';
import {
  LIMITS, detectMalicious, enforceLimit, sanitizeEmail, sanitizeEventForm,
  sanitizeMultiline, sanitizeText, sanitizeVolunteerForm,
} from '../utils/sanitize';
import { sanitizeGeoJSON } from '../utils/geojson';
import { logError } from '../utils/logError';
import { useAdminData } from '../hooks/useAdminData';
import { usePublicData } from '../hooks/usePublicData';
import { useSiteContent } from '../hooks/useSiteContent';
import { requestPasswordReset } from '../services/accountService';
import BackendProgressOverlay from '../components/shared/BackendProgressOverlay';
import {
  callableErrorMessage,
  createDocumentUploadTicketFn, createAdminDocumentRecordFn, setDocumentStatusFn,
  toggleDocumentPublishedFn, deleteDocumentRecordFn, deleteVolunteerFn, updateVolunteerFn,
  removeMailingListEntryFn, saveEventFn, deleteEventFn, approveForumPostFn,
  deleteForumPostFn, deleteForumReplyFn, unflagForumReplyFn, importOverlayFn,
  approvePendingForumReplyFn, deletePendingForumReplyFn,
  deleteOverlayFn, toggleOverlayPublishedFn, approveOverlayUploadFn, rejectOverlayUploadFn,
  deleteOverlayUploadFn, toggleUserModerationFn, saveAdminUserProfileFn,
  adminAnonymizeForumPostsFn, adminDeleteUserDataFn, replyToProfileMessageFn,
} from '../libs/callables';

const AppContext = createContext<any>(null);
// eslint-disable-next-line react-refresh/only-export-components
export const useApp = () => useContext(AppContext);

async function generateThumbnail(file: File): Promise<Blob | null> {
  const { makeThumbnail } = await import('../utils/thumbnail');
  return makeThumbnail(file);
}

export function AppProvider({ children }: { children: ReactNode }) {
  const isAdmin = true; // guaranteed by AdminGate
  const currentUser = auth.currentUser
    ? { id: auth.currentUser.uid, name: auth.currentUser.displayName || 'Admin', email: auth.currentUser.email || '' }
    : null;

  const { events, forumPosts, overlayGroups } = usePublicData(isAdmin);
  const {
    allUsers, adminRsvps, errorLogs, volunteers, allUserDocs, mailingList,
    profileMessages, forumReports, pendingForumReplies = [], overlayUploads,
    eventCommentReports = [],
  } = useAdminData(isAdmin) as Record<string, any>;
  const siteContent = useSiteContent();

  // --- UI state (local; no router in the desktop shell) ---
  const [adminTab, setAdminTab] = useState('dashboard');
  const [adminViewThread, setAdminViewThread] = useState<any>(null);
  const [adminViewUser, setAdminViewUser] = useState<any>(null);
  const [adminProfileUser, setAdminProfileUser] = useState<any>(null);
  const [viewingDoc, setViewingDoc] = useState<any>(null);
  const [editingId, setEditingId] = useState<any>(null);
  const [editForm, setEditForm] = useState<any>({});
  const [editingEventId, setEditingEventId] = useState<any>(null);
  const [eventForm, setEventForm] = useState<any>({ title: '', date: '', time: '', location: '', lat: null, lng: null, description: '' });
  const [eventError, setEventError] = useState('');
  const [eventNotice, setEventNotice] = useState('');
  const [showEventModal, setShowEventModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [adminUploadForm, setAdminUploadForm] = useState<{ title: string; notes: string; publish: boolean; file: File | null }>({ title: '', notes: '', publish: true, file: null });
  const [adminUploadError, setAdminUploadError] = useState('');
  const [adminUploadLoading, setAdminUploadLoading] = useState(false);
  const [docModerationError, setDocModerationError] = useState('');
  const [importJson, setImportJson] = useState('');
  const [importName, setImportName] = useState('');
  const [importDesc, setImportDesc] = useState('');
  const [importColor, setImportColor] = useState('#3366ff');
  const [importError, setImportError] = useState('');

  // --- backend task overlay (verbatim from web) ---
  const backendTaskIdRef = useRef(0);
  const [backendTasks, setBackendTasks] = useState<Array<{ id: number; message: string }>>([]);
  const runBackendTask = async <T,>(message: string, task: () => Promise<T>): Promise<T> => {
    const id = ++backendTaskIdRef.current;
    setBackendTasks(tasks => [...tasks, { id, message }]);
    try { return await task(); }
    finally { setBackendTasks(tasks => tasks.filter(t => t.id !== id)); }
  };
  const activeBackendTask = backendTasks[backendTasks.length - 1] || null;

  // --- derived counts ---
  const pendingUploadsCount = overlayUploads.filter((u: any) => u.status === 'pending').length;
  const pendingDocsCount = allUserDocs.filter((d: any) => d.status === 'pending').length;
  const flaggedPostsCount = forumPosts.filter((p: any) => p.flagged || p.status === 'pending').length;
  const flaggedRepliesCount = forumPosts.reduce((n: number, p: any) => n + (p.replies || []).filter((r: any) => r.flagged).length, 0);
  const openCommentReportsCount = (eventCommentReports || []).filter((r: any) => r.status !== 'resolved').length;
  const adminBadges = {
    dashboard: 0,
    documents: pendingDocsCount,
    forum: flaggedPostsCount + flaggedRepliesCount + pendingForumReplies.length,
    overlays: pendingUploadsCount,
    events: openCommentReportsCount,
  };

  const getAllUserComments = (authorId: string) => {
    const out: any[] = [];
    forumPosts.forEach((p: any) => {
      if (p.authorId === authorId) out.push({ type: 'post', ...p });
      (p.replies || []).filter((r: any) => r.authorId === authorId)
        .forEach((r: any) => out.push({ type: 'reply', postId: p.id, postTitle: p.title, ...r }));
    });
    return out;
  };

  // --- admin actions (verbatim from web except noted) ---
  const wrap = (msg: string, fn: () => Promise<unknown>, ctx: string, extra?: Record<string, unknown>) =>
    runBackendTask(msg, fn).catch(err => { logError(err, ctx, extra); throw err; });

  const deleteVolunteer = (id: string) => wrap('Deleting volunteer...', () => deleteVolunteerFn({ id }), 'deleteVolunteer', { id }).catch(() => {});
  const startEdit = (v: any) => { setEditingId(v.id); setEditForm(v); };
  const saveEdit = async () => {
    const clean = sanitizeVolunteerForm({ name: editForm.name, email: editForm.email, phone: editForm.phone });
    if (!clean.name || !clean.email) return;
    await wrap('Saving volunteer...', () => updateVolunteerFn({ id: editingId, ...clean }), 'saveEdit').catch(() => {});
    setEditingId(null);
  };
  const removeMail = (item: any) => wrap('Removing mailing-list entry...', () => removeMailingListEntryFn({ id: item.id }), 'removeMail').catch(() => {});

  const saveEvent = async (e: any) => {
    e.preventDefault();
    setEventError(''); setEventNotice('');
    const clean = sanitizeEventForm(eventForm);
    if (!clean.title) { setEventError('Please enter a valid title.'); return; }
    if (!clean.location) { setEventError('Please enter a valid location.'); return; }
    for (const v of [clean.title, clean.description]) {
      const c = detectMalicious(v);
      if (c.blocked) { setEventError(`Invalid content: ${c.reason}`); return; }
    }
    try {
      const result: any = await runBackendTask(editingEventId ? 'Saving event...' : 'Creating event...',
        () => saveEventFn({ id: editingEventId || undefined, ...clean }));
      const newId = result?.data?.id;
      if (!editingEventId && newId) { setEditingEventId(newId); setEventNotice('Event created. You can add images below.'); return; }
      setShowEventModal(false);
    } catch (err) { setEventError('Could not save event. Please try again.'); logError(err, 'saveEvent', { editingEventId }); }
  };
  const deleteEvent = (id: string) => wrap('Deleting event...', () => deleteEventFn({ id }), 'deleteEvent', { id }).catch(() => {});
  const openNewEvent = () => { setEventForm({ title: '', date: '', time: '', location: '', lat: null, lng: null, description: '' }); setEditingEventId(null); setEventError(''); setEventNotice(''); setShowEventModal(true); };
  const openEditEvent = (evt: any) => { setEventForm({ title: evt.title || '', date: evt.date || '', time: evt.time || '', location: evt.location || '', lat: evt.lat ?? null, lng: evt.lng ?? null, description: evt.description || '' }); setEditingEventId(evt.id); setEventError(''); setEventNotice(''); setShowEventModal(true); };
  // Desktop: "View" opens the live site in the default browser.
  const goToEvent = (eventId: string) => { window.open(`https://tillerystreettrail.web.app/events/${eventId}`, '_blank'); };

  const docAction = async (msg: string, fn: () => Promise<unknown>, ctx: string, id?: string) => {
    setDocModerationError('');
    try { await runBackendTask(msg, fn); }
    catch (err) { setDocModerationError(callableErrorMessage(err, 'Could not update the document. Please try again.')); logError(err, ctx, { id }); }
  };
  const approveDoc = (id: string) => docAction('Approving document...', () => setDocumentStatusFn({ id, status: 'approved' }), 'approveDoc', id);
  const rejectDoc = (id: string) => docAction('Rejecting document...', () => setDocumentStatusFn({ id, status: 'rejected' }), 'rejectDoc', id);
  const togglePublishDoc = (d: any) => docAction(d.published ? 'Unpublishing document...' : 'Publishing document...', () => toggleDocumentPublishedFn({ id: d.id }), 'togglePublishDoc', d.id);
  const deleteDocRecord = (d: any) => docAction('Deleting document...', () => deleteDocumentRecordFn({ id: d.id }), 'deleteDocRecord', d?.id);

  const handleAdminUpload = async (e: any) => {
    e.preventDefault();
    const file = adminUploadForm.file;
    if (!file) { setAdminUploadError('Please choose a file.'); return; }
    const allowed = ['application/pdf', 'image/jpeg', 'image/png'];
    if (!allowed.includes(file.type)) { setAdminUploadError('Only PDF, JPG, and PNG files are allowed.'); return; }
    if (file.size > 10 * 1024 * 1024) { setAdminUploadError('File must be under 10 MB.'); return; }
    const cleanTitle = enforceLimit(sanitizeText(adminUploadForm.title), LIMITS.name) || file.name;
    const cleanNotes = enforceLimit(sanitizeMultiline(adminUploadForm.notes), LIMITS.comment);
    for (const [v, label] of [[cleanTitle, 'title'], [cleanNotes, 'notes']] as const) {
      const c = detectMalicious(v);
      if (c.blocked) { setAdminUploadError(`Invalid ${label}: ${c.reason}`); return; }
    }
    setAdminUploadError(''); setAdminUploadLoading(true);
    const uploadedPaths: string[] = [];
    let finalizeStarted = false;
    try {
      await runBackendTask('Uploading admin document...', async () => {
        const thumbBlob = await generateThumbnail(file);
        const ticketResponse: any = await createDocumentUploadTicketFn({ name: file.name, contentType: file.type, sizeBytes: file.size, wantsThumbnail: !!thumbBlob });
        const ticket = ticketResponse.data as { ticketId: string; storagePath: string; thumbnailPath: string };
        await uploadBytes(ref(storage, ticket.storagePath), file, { contentType: file.type, customMetadata: { published: 'false', ticketId: ticket.ticketId, role: 'document' } });
        uploadedPaths.push(ticket.storagePath);
        if (thumbBlob && ticket.thumbnailPath) {
          await uploadBytes(ref(storage, ticket.thumbnailPath), thumbBlob, { contentType: 'image/jpeg', customMetadata: { published: 'false', ticketId: ticket.ticketId, role: 'thumbnail' } });
          uploadedPaths.push(ticket.thumbnailPath);
        }
        finalizeStarted = true;
        await createAdminDocumentRecordFn({ ticketId: ticket.ticketId, title: cleanTitle, notes: cleanNotes, publish: !!adminUploadForm.publish });
      });
      setAdminUploadForm({ title: '', notes: '', publish: true, file: null });
    } catch (err) {
      if (!finalizeStarted) await Promise.all(uploadedPaths.map(p => deleteObject(ref(storage, p)).catch(() => undefined)));
      setAdminUploadError(callableErrorMessage(err, 'Upload failed. Please try again.'));
      logError(err, 'handleAdminUpload', { fileName: file.name });
    } finally { setAdminUploadLoading(false); }
  };

  const approvePost = (id: string) => wrap('Approving forum post...', () => approveForumPostFn({ id }), 'approvePost', { id }).catch(() => {});
  const deletePost = async (id: string) => { await wrap('Deleting forum post...', () => deleteForumPostFn({ id }), 'deletePost', { id }).catch(() => {}); setAdminViewThread(null); };
  const deleteReply = (postId: string, replyId: string) => wrap('Deleting forum reply...', () => deleteForumReplyFn({ postId, replyId }), 'deleteReply').catch(() => {});
  const approvePendingReply = (replyId: string) => wrap('Approving forum reply...', () => approvePendingForumReplyFn({ replyId }), 'approvePendingReply').catch(() => {});
  const deletePendingReply = (replyId: string) => wrap('Deleting pending reply...', () => deletePendingForumReplyFn({ replyId }), 'deletePendingReply').catch(() => {});
  const unflagReply = (postId: string, replyId: string) => wrap('Clearing reply flag...', () => unflagForumReplyFn({ postId, replyId }), 'unflagReply').catch(() => {});

  const handleImportOverlay = async (e: any) => {
    e.preventDefault();
    setImportError('');
    if (!importName.trim()) { setImportError('Please enter a name.'); return; }
    let geojson: any;
    try { geojson = sanitizeGeoJSON(JSON.parse(importJson)); }
    catch (err: any) { setImportError(err.message || 'Invalid GeoJSON.'); return; }
    try {
      const cleanGeojson = JSON.parse(JSON.stringify(geojson));
      await runBackendTask('Importing overlay...', () => importOverlayFn({
        name: importName.trim(), description: importDesc.trim() || '',
        color: importColor || cleanGeojson.features?.[0]?.properties?.stroke || '#3366ff',
        geojson: JSON.stringify(cleanGeojson),
      }));
      setShowImportModal(false); setImportJson(''); setImportName(''); setImportDesc(''); setImportColor('#3366ff');
    } catch (err) { setImportError('Could not save overlay. Please try again.'); logError(err, 'handleImportOverlay'); }
  };
  const handleImportFile = (e: any) => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      setImportJson(text); setImportError('');
      try {
        const parsed = sanitizeGeoJSON(JSON.parse(text));
        if (!importName.trim()) setImportName((parsed.context?.summary || file.name.replace(/\.(geo)?json$/i, '')).slice(0, 60));
        const stroke = parsed.features.find(f => f.properties?.stroke)?.properties?.stroke;
        if (stroke) setImportColor(String(stroke));
      } catch (err) { if (!(err instanceof SyntaxError)) logError(err, 'handleImportFile-parse', { fileName: file.name }); }
    };
    reader.readAsText(file);
    e.target.value = '';
  };
  const deleteOverlayGroup = (id: string) => wrap('Deleting overlay...', () => deleteOverlayFn({ id }), 'deleteOverlayGroup', { id }).catch(() => {});
  const approveOverlayUpload = (uploadId: string) => wrap('Approving overlay upload...', () => approveOverlayUploadFn({ uploadId }), 'approveOverlayUpload').catch(() => {});
  const rejectOverlayUpload = (uploadId: string, note = '') => wrap('Rejecting overlay upload...', () => rejectOverlayUploadFn({ uploadId, note }), 'rejectOverlayUpload').catch(() => {});
  const deleteOverlayUpload = (uploadId: string) => wrap('Deleting overlay upload...', () => deleteOverlayUploadFn({ uploadId }), 'deleteOverlayUpload').catch(() => {});
  const toggleOverlayPublished = (id: string) => wrap('Updating overlay visibility...', () => toggleOverlayPublishedFn({ id }), 'toggleOverlayPublished').catch(() => {});

  const toggleUserModeration = (uid: string, current: boolean) =>
    wrap(current ? 'Lifting user restriction...' : 'Requiring user approval...', () => toggleUserModerationFn({ uid, moderated: !current }), 'toggleUserModeration', { uid }).catch(() => {});
  const saveAdminUserProfile = async (profile: any) => {
    const cleanName = enforceLimit(sanitizeText(profile.name), LIMITS.name);
    const cleanEmail = sanitizeEmail(profile.email);
    const cleanPhone = enforceLimit(sanitizeText(profile.phone || ''), LIMITS.phone);
    if (!cleanName) throw new Error('Please enter a valid name.');
    if (!cleanEmail) throw new Error('Please enter a valid email address.');
    const res: any = await runBackendTask('Saving user profile...', () => saveAdminUserProfileFn({ ...profile, name: cleanName, email: cleanEmail, phone: cleanPhone }));
    setAdminProfileUser(res.data);
    return res.data;
  };
  const adminAnonymizeForumPosts = async (uid: string) => {
    const res: any = await runBackendTask('Anonymizing forum activity...', () => adminAnonymizeForumPostsFn({ uid }));
    return res.data?.changed ?? 0;
  };
  const adminSendPasswordReset = (email: string) => wrap('Sending password reset...', () => requestPasswordReset(email), 'adminSendPasswordReset', { email });
  const adminDeleteUserData = async (uid: string, email: string) => {
    await wrap('Deleting user data...', () => adminDeleteUserDataFn({ uid, email }), 'adminDeleteUserData', { uid });
    setAdminProfileUser(null);
  };
  const replyToProfileMessage = async (id: string, reply: string) => {
    const clean = enforceLimit(sanitizeMultiline(reply), LIMITS.comment);
    if (!clean) throw new Error('Please enter a reply message.');
    const check = detectMalicious(clean);
    if (check.blocked) throw new Error(`Reply blocked: ${check.reason}`);
    await runBackendTask('Sending reply...', () => replyToProfileMessageFn({ id, reply: clean }));
  };
  const openProfileForVolunteer = (v: any) => {
    const linked = allUsers.find((u: any) => u.email?.toLowerCase() === v.email?.toLowerCase());
    setAdminProfileUser({ volunteerId: v.id, uid: linked?.id || null, name: v.name, userName: linked?.userName || '', email: v.email, phone: v.phone, moderated: !!linked?.moderated });
  };
  const openProfileForUser = (uid: string) => {
    const u = allUsers.find((x: any) => x.id === uid);
    if (!u) return;
    const linkedVol = volunteers.find((v: any) => v.email?.toLowerCase() === u.email?.toLowerCase());
    setAdminProfileUser({ volunteerId: linkedVol?.id || null, uid: u.id, name: u.name || linkedVol?.name || 'User', userName: u.userName || '', email: u.email, phone: linkedVol?.phone || '', moderated: !!u.moderated });
  };
  const handleSignOut = () => signOut(auth);

  const value = useMemo(() => ({
    isAdmin, currentUser, siteContent, runBackendTask,
    events, forumPosts, overlayGroups,
    allUsers, adminRsvps, errorLogs, volunteers, allUserDocs, mailingList,
    profileMessages, forumReports, pendingForumReplies, overlayUploads, eventCommentReports,
    adminTab, setAdminTab, adminViewThread, setAdminViewThread, adminViewUser, setAdminViewUser,
    adminProfileUser, setAdminProfileUser, viewingDoc, setViewingDoc,
    editingId, setEditingId, editForm, setEditForm,
    editingEventId, setEditingEventId, eventForm, setEventForm, eventError, setEventError,
    eventNotice, setEventNotice, showEventModal, setShowEventModal, showImportModal, setShowImportModal,
    adminUploadForm, setAdminUploadForm, adminUploadError, setAdminUploadError, adminUploadLoading,
    docModerationError, setDocModerationError,
    importJson, setImportJson, importName, setImportName, importDesc, setImportDesc,
    importColor, setImportColor, importError, setImportError,
    pendingDocsCount, flaggedPostsCount, flaggedRepliesCount, adminBadges, getAllUserComments,
    publishedOverlayGroups: overlayGroups,
    deleteVolunteer, startEdit, saveEdit, removeMail,
    saveEvent, deleteEvent, openNewEvent, openEditEvent, goToEvent,
    approveDoc, rejectDoc, togglePublishDoc, deleteDocRecord, handleAdminUpload,
    approvePost, deletePost, deleteReply, approvePendingReply, deletePendingReply, unflagReply,
    handleImportOverlay, handleImportFile, deleteOverlayGroup,
    approveOverlayUpload, rejectOverlayUpload, deleteOverlayUpload, toggleOverlayPublished,
    toggleUserModeration, saveAdminUserProfile, adminAnonymizeForumPosts,
    adminSendPasswordReset, adminDeleteUserData, replyToProfileMessage,
    openProfileForVolunteer, openProfileForUser, handleSignOut,
    backendBusy: backendTasks.length > 0,
    backendProgressMessage: activeBackendTask?.message || '',
  }), [ /* eslint-disable-line react-hooks/exhaustive-deps */
    events, forumPosts, overlayGroups, allUsers, adminRsvps, errorLogs, volunteers,
    allUserDocs, mailingList, profileMessages, forumReports, pendingForumReplies,
    overlayUploads, eventCommentReports, siteContent, adminTab, adminViewThread,
    adminViewUser, adminProfileUser, viewingDoc, editingId, editForm, editingEventId,
    eventForm, eventError, eventNotice, showEventModal, showImportModal,
    adminUploadForm, adminUploadError, adminUploadLoading, docModerationError,
    importJson, importName, importDesc, importColor, importError, backendTasks,
  ]);

  return (
    <AppContext.Provider value={value}>
      <div inert={activeBackendTask ? true : undefined} aria-hidden={activeBackendTask ? true : undefined}
        className={activeBackendTask ? 'pointer-events-none select-none' : undefined}>
        {children}
      </div>
      {activeBackendTask && <BackendProgressOverlay message={activeBackendTask.message} />}
    </AppContext.Provider>
  );
}