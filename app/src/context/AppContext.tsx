// context/AppContext.jsx
import type { ReactNode } from 'react';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, updateProfile as updateAuthProfile } from 'firebase/auth';
import { collection, doc, addDoc, deleteDoc, increment, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, updateMetadata, uploadBytes } from 'firebase/storage';
import { auth, db, storage } from '../firebase';
import {
  LIMITS,
  detectMalicious,
  enforceLimit,
  sanitizeEmail,
  sanitizeEventForm,
  sanitizeMultiline,
  sanitizePostForm,
  sanitizeRsvpForm,
  sanitizeText,
  sanitizeUserName,
  sanitizeVolunteerForm,
} from '../utils/sanitize';
import { sanitizeGeoJSON } from '../utils/geojson';
import { logError } from '../utils/logError';
import { makeThumbnail } from '../utils/thumbnail';
import { useAdminData } from '../hooks/useAdminData';
import { useAuth } from '../hooks/useAuth';
import { useLocalStorageState } from '../hooks/useLocalStorageState';
import { usePublicData } from '../hooks/usePublicData';
import { useSiteContent } from '../hooks/useSiteContent';
import { useUserData } from '../hooks/useUserData';
import { approveUpload, rejectUpload, deleteUpload, togglePublished } from '../services/overlayApprovalService';
import { requestPasswordReset, sanitizeAccountProfile } from '../services/accountService';
import { cleanupUserData } from '../services/accountCleanup';
import { anonymizeForumPostsForUser } from '../services/forumAnonymization';


const AppContext = createContext<any>(null);
// eslint-disable-next-line react-refresh/only-export-components
export const useApp = () => useContext(AppContext);

export function AppProvider({ children }: { children: ReactNode }) {
  const { currentUser, setCurrentUser, isAdmin, authLoading, userVotes, setUserVotes } = useAuth();
  const { events, forumPosts, publicDocs, overlayGroups } = usePublicData();
  const { rsvps } = useUserData(currentUser);
  const { allUsers, adminRsvps, errorLogs, volunteers, allUserDocs, mailingList, overlayUploads } = useAdminData(isAdmin);
  // const { allUsers, adminRsvps, errorLogs, volunteers, allUserDocs, mailingList } = useAdminData(isAdmin);
  const siteContent = useSiteContent();

  const [view, setView] = useState('user');
  const [page, setPage] = useState('home');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [openFaq, setOpenFaq] = useState(null);
  const [selectedPost, setSelectedPost] = useState(null);
  const [selectedEventMap, setSelectedEventMap] = useState(null);
  const [adminViewThread, setAdminViewThread] = useState(null);
  const [adminViewUser, setAdminViewUser] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState<any>({});
  const [editingEventId, setEditingEventId] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [viewingDoc, setViewingDoc] = useState(null);
  const [adminTab, setAdminTab] = useState('dashboard');
  const [adminProfileUser, setAdminProfileUser] = useState(null);
  const [hiddenGroupIds, setHiddenGroupIds] = useState([]);
  const [hiddenItemKeys, setHiddenItemKeys] = useLocalStorageState('hiddenItemKeys', []);

  const [form, setForm] = useState({ name: '', email: '', phone: '' });
  const [mailForm, setMailForm] = useState('');
  const [authForm, setAuthForm] = useState({ name: '', userName: '', email: '', password: '', confirmPassword: '' });
  const [rsvpForm, setRsvpForm] = useState({ eventId: null, name: '', email: '', comments: '' });
  const [eventForm, setEventForm] = useState({
    title: '',
    date: '',
    time: '',
    location: '',
    lat: null,
    lng: null,
    description: '',
  });
  const [newPostForm, setNewPostForm] = useState({ title: '', content: '' });
  const [uploadForm, setUploadForm] = useState<{ title: string; notes: string; visibility: string; file: File | null }>({ title: '', notes: '', visibility: 'private', file: null });
  const [adminUploadForm, setAdminUploadForm] = useState<{ title: string; notes: string; publish: boolean; file: File | null }>({ title: '', notes: '', publish: true, file: null });
  const [importJson, setImportJson] = useState('');
  const [importName, setImportName] = useState('');
  const [importDesc, setImportDesc] = useState('');
  const [importColor, setImportColor] = useState('#3366ff');
  const [importError, setImportError] = useState('');
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showRsvpModal, setShowRsvpModal] = useState(false);
  const [showEventModal, setShowEventModal] = useState(false);
  const [showNewPostModal, setShowNewPostModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [authMode, setAuthMode] = useState('signin');
  const [submitted, setSubmitted] = useState(false);
  const [mailSubmitted, setMailSubmitted] = useState(false);
  const [authError, setAuthError] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [uploadLoading, setUploadLoading] = useState(false);
  const [signupError, setSignupError] = useState('');
  const [mailError, setMailError] = useState('');
  const [rsvpError, setRsvpError] = useState('');
  const [postError, setPostError] = useState('');
  const [eventError, setEventError] = useState('');
  const [adminUploadError, setAdminUploadError] = useState('');
  const [adminUploadLoading, setAdminUploadLoading] = useState(false);

  useEffect(() => {
    if (!currentUser) setView('user');
  }, [currentUser]);

  const userDocs = allUserDocs.filter(d => d.userId === currentUser?.id);
  const isRsvped = (eventId) => rsvps.some(r => r.eventId === eventId && r.userId === currentUser?.id);

  // Overlays visible to public users — excludes explicitly unpublished overlays.
  // Overlays without a published field are treated as published (backward compat).
  const publishedOverlayGroups = useMemo(
    () => overlayGroups.filter(g => g.published !== false),
    [overlayGroups]
  );

  const effectiveVisibleIds = useMemo(
    () => publishedOverlayGroups.filter(g => !hiddenGroupIds.includes(g.id)).map(g => g.id),
    [publishedOverlayGroups, hiddenGroupIds]
  );
  // const effectiveVisibleIds = useMemo(
  //   () => overlayGroups.filter(g => !hiddenGroupIds.includes(g.id)).map(g => g.id),
  //   [overlayGroups, hiddenGroupIds]
  // );

  const toggleOverlayGroup = (id) => {
    setHiddenGroupIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const pendingUploadsCount = overlayUploads.filter(u => u.status === 'pending').length;
  const pendingDocsCount = allUserDocs.filter(d => d.status === 'pending').length;
  const flaggedPostsCount = forumPosts.filter(p => p.flagged || p.status === 'pending').length;
  const flaggedRepliesCount = forumPosts.reduce(
    (n, p) => n + (p.replies || []).filter(r => r.flagged).length,
    0
  );
    
  const adminBadges = {
    dashboard: 0,
    documents: pendingDocsCount,
    forum: flaggedPostsCount + flaggedRepliesCount,
    overlays: pendingUploadsCount,
  };

  const getAllUserComments = (authorId) => {
    const out = [];
    forumPosts.forEach(p => {
      if (p.authorId === authorId) out.push({ type: 'post', ...p });
      (p.replies || [])
        .filter(r => r.authorId === authorId)
        .forEach(r => out.push({ type: 'reply', postId: p.id, postTitle: p.title, ...r }));
    });
    return out;
  };

  const toggleRsvp = (eventId) => {
    if (!currentUser) {
      setShowAuthModal(true);
      return;
    }

    if (isRsvped(eventId)) {
      const existing = rsvps.find(r => r.eventId === eventId && r.userId === currentUser.id);
      if (existing) {
        deleteDoc(doc(db, 'rsvps', existing.id)).catch(err => logError(err, 'toggleRsvp-delete'));
      }
      return;
    }

    setRsvpForm({
      eventId,
      name: currentUser.name || '',
      email: currentUser.email || '',
      comments: '',
    });
    setShowRsvpModal(true);
  };

  const handleCreateAccount = async (e) => {
    e.preventDefault();
    setAuthError('');

    const cleanName = enforceLimit(sanitizeText(authForm.name), LIMITS.name);
    const cleanUserName = sanitizeUserName(authForm.userName);
    const cleanEmail = sanitizeEmail(authForm.email);
    if (!cleanName) { setAuthError('Please enter a valid name.'); return; }
    if (!cleanUserName) { setAuthError('Please enter a user name using 3-30 letters, numbers, dashes, underscores, or periods.'); return; }
    if (!cleanEmail) { setAuthError('Please enter a valid email address.'); return; }
    if (authForm.password.length < 6) { setAuthError('Password must be at least 6 characters.'); return; }
    if (authForm.password !== authForm.confirmPassword) { setAuthError('Passwords do not match.'); return; }

    const { blocked, reason } = detectMalicious(cleanName);
    if (blocked) { setAuthError(`Invalid input: ${reason}`); return; }

    try {
      const { user } = await createUserWithEmailAndPassword(auth, cleanEmail, authForm.password);
      updateAuthProfile(user, { displayName: cleanName }).catch(err => logError(err, 'handleCreateAccount-authProfile', { uid: user.uid }));
      await setDoc(doc(db, 'users', user.uid), {
        name: cleanName,
        userName: cleanUserName,
        email: cleanEmail,
        joinDate: serverTimestamp(),
        role: 'user',
        votes: {},
        moderated: false,
      });
      setCurrentUser({ id: user.uid, name: cleanName, userName: cleanUserName, email: cleanEmail, moderated: false });
      setShowAuthModal(false);
      setAuthForm({ name: '', userName: '', email: '', password: '', confirmPassword: '' });
    } catch (err) {
      setAuthError(err.message.replace('Firebase: ', '').replace(/\(auth\/.*\)\.?/, '').trim());
      logError(err, 'handleCreateAccount', { email: cleanEmail });
    }
  };

  const handleSignIn = async (e) => {
    e.preventDefault();
    setAuthError('');

    try {
      await signInWithEmailAndPassword(auth, authForm.email, authForm.password);
      setShowAuthModal(false);
      setAuthForm({ name: '', userName: '', email: '', password: '', confirmPassword: '' });
    } catch (err) {
      setAuthError('Invalid email or password.');
      logError(err, 'handleSignIn');
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      setPage('home');
      setView('user');
    } catch (err) {
      logError(err, 'handleSignOut');
    }
  };

  const handleSignup = async (e) => {
    e.preventDefault();
    setSignupError('');

    const clean = sanitizeVolunteerForm(form);
    if (!clean.name) { setSignupError('Please enter a valid name.'); return; }
    if (!clean.email) { setSignupError('Please enter a valid email address.'); return; }

    const nameCheck = detectMalicious(clean.name);
    if (nameCheck.blocked) { setSignupError(`Invalid input: ${nameCheck.reason}`); return; }

    try {
      await addDoc(collection(db, 'volunteers'), { ...clean, joinDate: serverTimestamp() });
      setForm({ name: '', email: '', phone: '' });
      setSubmitted(true);
      setTimeout(() => setSubmitted(false), 3000);
    } catch (err) {
      setSignupError('Something went wrong. Please try again.');
      logError(err, 'handleSignup');
    }
  };

  const handleMailingList = async (e) => {
    e.preventDefault();
    setMailError('');

    const cleanEmail = sanitizeEmail(mailForm);
    if (!cleanEmail) { setMailError('Please enter a valid email address.'); return; }

    try {
      const exists = mailingList.some(m => m.email?.toLowerCase() === cleanEmail);
      if (!exists) await addDoc(collection(db, 'mailingList'), { email: cleanEmail, addedAt: serverTimestamp() });
      setMailForm('');
      setMailSubmitted(true);
      setTimeout(() => setMailSubmitted(false), 3000);
    } catch (err) {
      setMailError('Something went wrong. Please try again.');
      logError(err, 'handleMailingList');
    }
  };

  const handleRsvpSubmit = async (e) => {
    e.preventDefault();
    setRsvpError('');

    if (!currentUser) { setRsvpError('Please sign in to RSVP.'); return; }

    const clean = sanitizeRsvpForm(rsvpForm);
    if (!clean.name) { setRsvpError('Please enter a valid name.'); return; }
    if (!clean.email) { setRsvpError('Please enter a valid email address.'); return; }

    const commentCheck = detectMalicious(clean.comments);
    if (commentCheck.blocked) { setRsvpError(`Invalid content: ${commentCheck.reason}`); return; }

    try {
      await addDoc(collection(db, 'rsvps'), {
        eventId: rsvpForm.eventId,
        ...clean,
        userId: currentUser.id,
        createdAt: serverTimestamp(),
      });
      setShowRsvpModal(false);
      setRsvpForm({ eventId: null, name: '', email: '', comments: '' });
    } catch (err) {
      setRsvpError('Could not submit RSVP. Please try again.');
      logError(err, 'handleRsvpSubmit', { eventId: rsvpForm.eventId });
    }
  };

  const handleDocumentUpload = async (e) => {
    e.preventDefault();

    if (!currentUser) {
      setShowAuthModal(true);
      return;
    }

    const file = uploadForm.file;
    if (!file) { setUploadError('Please choose a file.'); return; }

    const allowed = ['application/pdf', 'image/jpeg', 'image/png'];
    if (!allowed.includes(file.type)) { setUploadError('Only PDF, JPG, and PNG files are allowed.'); return; }
    if (file.size > 10 * 1024 * 1024) { setUploadError('File must be under 10 MB.'); return; }

    const cleanTitle = enforceLimit(sanitizeText(uploadForm.title), LIMITS.name) || file.name;
    const cleanNotes = enforceLimit(sanitizeMultiline(uploadForm.notes), LIMITS.comment);
    const titleCheck = detectMalicious(cleanTitle);
    if (titleCheck.blocked) { setUploadError(`Invalid title: ${titleCheck.reason}`); return; }
    const notesCheck = detectMalicious(cleanNotes);
    if (notesCheck.blocked) { setUploadError(`Invalid notes: ${notesCheck.reason}`); return; }

    setUploadError('');
    setUploadLoading(true);

    try {
      const safeName = file.name.replace(/[^\w.-]/g, '_').slice(0, 100);
      const stamp = Date.now();
      const filePath = `documents/${currentUser.id}/${stamp}_${safeName}`;
      const thumbPath = `documents/${currentUser.id}/${stamp}_thumb.jpg`;

      const fileRef = ref(storage, filePath);
      await uploadBytes(fileRef, file, {
        contentType: file.type,
        customMetadata: { published: 'false' },
      });
      const storageUrl = await getDownloadURL(fileRef);

      let thumbnailUrl = '';
      let thumbnailPath = '';
      const thumbBlob = await makeThumbnail(file);
      if (thumbBlob) {
        const thumbRef = ref(storage, thumbPath);
        await uploadBytes(thumbRef, thumbBlob, {
          contentType: 'image/jpeg',
          customMetadata: { published: 'false' },
        });
        thumbnailUrl = await getDownloadURL(thumbRef);
        thumbnailPath = thumbPath;
      }

      await addDoc(collection(db, 'documents'), {
        userId: currentUser.id,
        userName: currentUser.name,
        userEmail: currentUser.email,
        title: cleanTitle,
        notes: cleanNotes,
        name: safeName,
        type: file.type.includes('pdf') ? 'PDF' : file.type.includes('png') ? 'PNG' : 'JPG',
        size: `${(file.size / 1024).toFixed(0)} KB`,
        visibility: uploadForm.visibility === 'public' ? 'public' : 'private',
        published: false,
        uploadDate: serverTimestamp(),
        status: 'pending',
        storageUrl,
        storagePath: filePath,
        thumbnailUrl,
        thumbnailPath,
      });
      setUploadForm({ title: '', notes: '', visibility: 'private', file: null });
    } catch (err) {
      setUploadError('Upload failed. Please try again.');
      logError(err, 'handleDocumentUpload', { fileName: file.name, size: file.size });
    } finally {
      setUploadLoading(false);
    }
  };

  const handleAdminUpload = async (e) => {
    e.preventDefault();
    if (!isAdmin || !currentUser) return;

    const file = adminUploadForm.file;
    if (!file) { setAdminUploadError('Please choose a file.'); return; }

    const allowed = ['application/pdf', 'image/jpeg', 'image/png'];
    if (!allowed.includes(file.type)) { setAdminUploadError('Only PDF, JPG, and PNG files are allowed.'); return; }
    if (file.size > 10 * 1024 * 1024) { setAdminUploadError('File must be under 10 MB.'); return; }

    const cleanTitle = enforceLimit(sanitizeText(adminUploadForm.title), LIMITS.name) || file.name;
    const cleanNotes = enforceLimit(sanitizeMultiline(adminUploadForm.notes), LIMITS.comment);
    const titleCheck = detectMalicious(cleanTitle);
    if (titleCheck.blocked) { setAdminUploadError(`Invalid title: ${titleCheck.reason}`); return; }
    const notesCheck = detectMalicious(cleanNotes);
    if (notesCheck.blocked) { setAdminUploadError(`Invalid notes: ${notesCheck.reason}`); return; }

    setAdminUploadError('');
    setAdminUploadLoading(true);

    try {
      const safeName = file.name.replace(/[^\w.-]/g, '_').slice(0, 100);
      const stamp = Date.now();
      const filePath = `documents/${currentUser.id}/${stamp}_${safeName}`;
      const thumbPath = `documents/${currentUser.id}/${stamp}_thumb.jpg`;
      const publishedMetadata = { published: adminUploadForm.publish ? 'true' : 'false' };

      const fileRef = ref(storage, filePath);
      await uploadBytes(fileRef, file, {
        contentType: file.type,
        customMetadata: publishedMetadata,
      });
      const storageUrl = await getDownloadURL(fileRef);

      let thumbnailUrl = '';
      let thumbnailPath = '';
      const thumbBlob = await makeThumbnail(file);
      if (thumbBlob) {
        const thumbRef = ref(storage, thumbPath);
        await uploadBytes(thumbRef, thumbBlob, {
          contentType: 'image/jpeg',
          customMetadata: publishedMetadata,
        });
        thumbnailUrl = await getDownloadURL(thumbRef);
        thumbnailPath = thumbPath;
      }

      await addDoc(collection(db, 'documents'), {
        userId: currentUser.id,
        userName: currentUser.name,
        userEmail: currentUser.email,
        title: cleanTitle,
        notes: cleanNotes,
        name: safeName,
        type: file.type.includes('pdf') ? 'PDF' : file.type.includes('png') ? 'PNG' : 'JPG',
        size: `${(file.size / 1024).toFixed(0)} KB`,
        visibility: 'public',
        published: !!adminUploadForm.publish,
        uploadDate: serverTimestamp(),
        status: 'approved',
        storageUrl,
        storagePath: filePath,
        thumbnailUrl,
        thumbnailPath,
        uploadedByAdmin: true,
      });
      setAdminUploadForm({ title: '', notes: '', publish: true, file: null });
    } catch (err) {
      setAdminUploadError('Upload failed. Please try again.');
      logError(err, 'handleAdminUpload', { fileName: file.name });
    } finally {
      setAdminUploadLoading(false);
    }
  };

  const handleVote = async (postId, replyId, type) => {
    if (!currentUser) {
      setShowAuthModal(true);
      return;
    }

    try {
      const key = `${postId}_${replyId || 'post'}_${type}`;
      const oppositeKey = `${postId}_${replyId || 'post'}_${type === 'up' ? 'down' : 'up'}`;
      const hasVoted = userVotes[key];
      const hasOpposite = userVotes[oppositeKey];
      const postRef = doc(db, 'forumPosts', postId);
      const post = forumPosts.find(p => p.id === postId);

      if (replyId) {
        if (!post) return;
        const updatedReplies = (post.replies || []).map(r => {
          if (r.id !== replyId) return r;
          let up = r.upvotes || 0;
          let down = r.downvotes || 0;
          if (hasVoted) {
            if (type === 'up') up--;
            else down--;
          } else {
            if (type === 'up') up++;
            else down++;
            if (hasOpposite) {
              if (type === 'up') down--;
              else up--;
            }
          }
          return { ...r, upvotes: Math.max(0, up), downvotes: Math.max(0, down) };
        });
        await updateDoc(postRef, { replies: updatedReplies });
      } else {
        const delta = {};
        if (hasVoted) {
          delta[type === 'up' ? 'upvotes' : 'downvotes'] = increment(-1);
        } else {
          delta[type === 'up' ? 'upvotes' : 'downvotes'] = increment(1);
          if (hasOpposite) {
            delta[type === 'up' ? 'downvotes' : 'upvotes'] = increment(-1);
          }
        }
        await updateDoc(postRef, delta);
      }

      const newVotes = { ...userVotes };
      if (hasVoted) {
        delete newVotes[key];
      } else {
        newVotes[key] = true;
        if (hasOpposite) delete newVotes[oppositeKey];
      }

      setUserVotes(newVotes);
      await updateDoc(doc(db, 'users', currentUser.id), { votes: newVotes });
    } catch (err) {
      logError(err, 'handleVote', { postId, replyId, type });
    }
  };

  const handleReply = async (postId) => {
    if (!replyText.trim() || !currentUser) return;
    setPostError('');

    const cleanText = enforceLimit(sanitizeMultiline(replyText), LIMITS.replyText);
    if (!cleanText) return;

    const { blocked, reason } = detectMalicious(cleanText);
    if (blocked) { setPostError(`Reply blocked: ${reason}`); return; }

    try {
      const post = forumPosts.find(p => p.id === postId);
      if (!post) return;

      const newReply = {
        id: Date.now().toString(),
        author: currentUser.name,
        authorUserName: currentUser.userName || '',
        authorId: currentUser.id,
        text: cleanText,
        date: new Date().toLocaleDateString(),
        flagged: false,
        upvotes: 0,
        downvotes: 0,
      };
      await updateDoc(doc(db, 'forumPosts', postId), { replies: [...(post.replies || []), newReply] });
      setReplyText('');
    } catch (err) {
      setPostError('Could not post reply. Please try again.');
      logError(err, 'handleReply', { postId });
    }
  };

  const handleNewPost = async (e) => {
    e.preventDefault();
    if (!currentUser) return;
    setPostError('');

    const rawTitleCheck = detectMalicious(newPostForm.title);
    if (rawTitleCheck.blocked) { setPostError(`Post blocked: ${rawTitleCheck.reason}`); return; }
    const rawContentCheck = detectMalicious(newPostForm.content);
    if (rawContentCheck.blocked) { setPostError(`Post blocked: ${rawContentCheck.reason}`); return; }

    const clean = sanitizePostForm(newPostForm);
    if (!clean.title) { setPostError('Please enter a valid title.'); return; }
    if (!clean.content) { setPostError('Please enter post content.'); return; }

    const titleCheck = detectMalicious(clean.title);
    if (titleCheck.blocked) { setPostError(`Post blocked: ${titleCheck.reason}`); return; }
    const contentCheck = detectMalicious(clean.content);
    if (contentCheck.blocked) { setPostError(`Post blocked: ${contentCheck.reason}`); return; }

    try {
      await addDoc(collection(db, 'forumPosts'), {
        author: currentUser.name,
        authorUserName: currentUser.userName || '',
        authorId: currentUser.id,
        title: clean.title,
        content: clean.content,
        date: new Date().toLocaleDateString(),
        createdAt: serverTimestamp(),
        flagged: false,
        status: currentUser.moderated ? 'pending' : 'approved',
        upvotes: 0,
        downvotes: 0,
        replies: [],
      });
      setNewPostForm({ title: '', content: '' });
      setShowNewPostModal(false);
    } catch (err) {
      setPostError('Could not submit post. Please try again.');
      logError(err, 'handleNewPost');
    }
  };

  const flagPost = async (postId) => {
    try { await updateDoc(doc(db, 'forumPosts', postId), { flagged: true }); }
    catch (err) { logError(err, 'flagPost', { postId }); }
  };

  const flagReply = async (postId, replyId) => {
    try {
      const post = forumPosts.find(p => p.id === postId);
      if (!post) return;

      await updateDoc(doc(db, 'forumPosts', postId), {
        replies: (post.replies || []).map(r => r.id === replyId ? { ...r, flagged: true } : r),
      });
    } catch (err) {
      logError(err, 'flagReply', { postId, replyId });
    }
  };

  const deleteVolunteer = async (id) => {
    try { await deleteDoc(doc(db, 'volunteers', id)); }
    catch (err) { logError(err, 'deleteVolunteer', { id }); }
  };

  const saveEdit = async () => {
    try {
      const clean = sanitizeVolunteerForm({
        name: editForm.name,
        email: editForm.email,
        phone: editForm.phone,
      });
      if (!clean.name || !clean.email) return;
      await updateDoc(doc(db, 'volunteers', editingId), clean);
      setEditingId(null);
    } catch (err) {
      logError(err, 'saveEdit', { editingId });
    }
  };

  const removeMail = async (item) => {
    try { await deleteDoc(doc(db, 'mailingList', item.id)); }
    catch (err) { logError(err, 'removeMail', { id: item?.id }); }
  };

  const saveEvent = async (e) => {
    e.preventDefault();
    setEventError('');

    const clean = sanitizeEventForm(eventForm);
    if (!clean.title) { setEventError('Please enter a valid title.'); return; }
    if (!clean.location) { setEventError('Please enter a valid location.'); return; }

    const titleCheck = detectMalicious(clean.title);
    if (titleCheck.blocked) { setEventError(`Invalid content: ${titleCheck.reason}`); return; }
    const descCheck = detectMalicious(clean.description);
    if (descCheck.blocked) { setEventError(`Invalid content: ${descCheck.reason}`); return; }

    try {
      if (editingEventId) {
        await updateDoc(doc(db, 'events', editingEventId), clean);
      } else {
        await addDoc(collection(db, 'events'), { ...clean, createdAt: serverTimestamp() });
      }
      setShowEventModal(false);
    } catch (err) {
      setEventError('Could not save event. Please try again.');
      logError(err, 'saveEvent', { editingEventId });
    }
  };

  const deleteEvent = async (id) => {
    try { await deleteDoc(doc(db, 'events', id)); }
    catch (err) { logError(err, 'deleteEvent', { id }); }
  };

  const approveDoc = async (id) => {
    try { await updateDoc(doc(db, 'documents', id), { status: 'approved' }); }
    catch (err) { logError(err, 'approveDoc', { id }); }
  };

  const rejectDoc = async (id) => {
    try { await updateDoc(doc(db, 'documents', id), { status: 'rejected' }); }
    catch (err) { logError(err, 'rejectDoc', { id }); }
  };

  const approvePost = async (id) => {
    try { await updateDoc(doc(db, 'forumPosts', id), { status: 'approved', flagged: false }); }
    catch (err) { logError(err, 'approvePost', { id }); }
  };

  const deletePost = async (id) => {
    try {
      await deleteDoc(doc(db, 'forumPosts', id));
      setAdminViewThread(null);
      setSelectedPost(null);
    } catch (err) {
      logError(err, 'deletePost', { id });
    }
  };

  const deleteReply = async (postId, replyId) => {
    try {
      const post = forumPosts.find(p => p.id === postId);
      if (!post) return;

      await updateDoc(doc(db, 'forumPosts', postId), {
        replies: (post.replies || []).filter(r => r.id !== replyId),
      });
    } catch (err) {
      logError(err, 'deleteReply', { postId, replyId });
    }
  };

  const unflagReply = async (postId, replyId) => {
    try {
      const post = forumPosts.find(p => p.id === postId);
      if (!post) return;

      await updateDoc(doc(db, 'forumPosts', postId), {
        replies: (post.replies || []).map(r => r.id === replyId ? { ...r, flagged: false } : r),
      });
    } catch (err) {
      logError(err, 'unflagReply', { postId, replyId });
    }
  };

  const togglePublishDoc = async (d) => {
    try {
      const next = !d.published;
      const metadata = { customMetadata: { published: next ? 'true' : 'false' } };
      if (d.storagePath) await updateMetadata(ref(storage, d.storagePath), metadata);
      if (d.thumbnailPath) await updateMetadata(ref(storage, d.thumbnailPath), metadata);
      await updateDoc(doc(db, 'documents', d.id), { published: next });
    } catch (err) {
      logError(err, 'togglePublishDoc', { id: d.id });
    }
  };

  const deleteDocRecord = async (d) => {
    try {
      if (d.storagePath) await deleteObject(ref(storage, d.storagePath)).catch(() => {});
      if (d.thumbnailPath) await deleteObject(ref(storage, d.thumbnailPath)).catch(() => {});
      await deleteDoc(doc(db, 'documents', d.id));
    } catch (err) {
      logError(err, 'deleteDocRecord', { id: d?.id });
    }
  };

  const startEdit = (v) => {
    setEditingId(v.id);
    setEditForm(v);
  };

  const handleImportOverlay = async (e) => {
    e.preventDefault();
    setImportError('');

    if (!importName.trim()) { setImportError('Please enter a name.'); return; }

    let geojson;
    try {
      geojson = sanitizeGeoJSON(JSON.parse(importJson));
    } catch (err) {
      setImportError(err.message || 'Invalid GeoJSON.');
      return;
    }

    try {
      const cleanGeojson = JSON.parse(JSON.stringify(geojson));
      await addDoc(collection(db, 'overlays'), {
        name: importName.trim(),
        description: importDesc.trim() || '',
        color: importColor || cleanGeojson.features?.[0]?.properties?.stroke || '#3366ff',
        geojson: JSON.stringify(cleanGeojson),
        featureCount: cleanGeojson.features?.length || 0,
        createdAt: serverTimestamp(),
        published: true,
      });
      setShowImportModal(false);
      setImportJson('');
      setImportName('');
      setImportDesc('');
      setImportColor('#3366ff');
      setImportError('');
    } catch (err) {
      setImportError('Could not save overlay. Please try again.');
      logError(err, 'handleImportOverlay');
    }
  };

  const handleImportFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      setImportJson(text);
      setImportError('');

      try {
        const parsed = sanitizeGeoJSON(JSON.parse(text));
        if (!importName.trim()) {
          setImportName((parsed.context?.summary || file.name.replace(/\.(geo)?json$/i, '')).slice(0, 60));
        }
        const stroke = parsed.features.find(f => f.properties?.stroke)?.properties?.stroke;
        if (stroke) setImportColor(stroke);
      } catch (err) {
        if (!(err instanceof SyntaxError)) {
          logError(err, 'handleImportFile-parse', { fileName: file.name });
        }
      }
    };
    reader.onerror = () => logError(reader.error, 'handleImportFile-read', { fileName: file.name });
    reader.readAsText(file);
    e.target.value = '';
  };

  const deleteOverlayGroup = async (id) => {
    try { await deleteDoc(doc(db, 'overlays', id)); }
    catch (err) { logError(err, 'deleteOverlayGroup', { id }); }
  };

  const approveOverlayUpload = async (uploadId) => {
    if (!currentUser) return;
    const upload = overlayUploads.find(u => u.id === uploadId);
    if (!upload) return;
    try {
      await approveUpload(uploadId, {
        name: upload.name,
        description: upload.description || '',
        color: upload.color || '#3366ff',
        geojson: upload.geojson,
        featureCount: upload.featureCount || 0,
      }, currentUser.id);
    } catch (err) {
      logError(err, 'approveOverlayUpload', { uploadId });
    }
  };

  const rejectOverlayUpload = async (uploadId, note = '') => {
    if (!currentUser) return;
    try {
      await rejectUpload(uploadId, currentUser.id, note);
    } catch (err) {
      logError(err, 'rejectOverlayUpload', { uploadId });
    }
  };

  const deleteOverlayUpload = async (uploadId) => {
    try {
      await deleteUpload(uploadId);
    } catch (err) {
      logError(err, 'deleteOverlayUpload', { uploadId });
    }
  };

    const toggleOverlayPublished = async (id) => {
    const overlay = overlayGroups.find(g => g.id === id);
    if (!overlay) return;
    try {
      await togglePublished(id, overlay.published !== false);
    } catch (err) {
      logError(err, 'toggleOverlayPublished', { id });
    }
  };

  const openNewEvent = () => {
    setEventForm({ title: '', date: '', time: '', location: '', lat: null, lng: null, description: '' });
    setEditingEventId(null);
    setShowEventModal(true);
  };

  const openEditEvent = (evt) => {
    setEventForm({
      title: evt.title || '',
      date: evt.date || '',
      time: evt.time || '',
      location: evt.location || '',
      lat: evt.lat ?? null,
      lng: evt.lng ?? null,
      description: evt.description || '',
    });
    setEditingEventId(evt.id);
    setShowEventModal(true);
  };

  const toggleUserModeration = async (uid, current) => {
    try {
      await updateDoc(doc(db, 'users', uid), { moderated: !current });
    } catch (err) {
      logError(err, 'toggleUserModeration', { uid });
    }
  };

  const saveAdminUserProfile = async (profile) => {
    if (!isAdmin || !profile) throw new Error('Admin access is required.');

    const cleanName = enforceLimit(sanitizeText(profile.name), LIMITS.name);
    const cleanEmail = sanitizeEmail(profile.email);
    const cleanPhone = enforceLimit(sanitizeText(profile.phone || ''), LIMITS.phone);
    if (!cleanName) throw new Error('Please enter a valid name.');
    if (!cleanEmail) throw new Error('Please enter a valid email address.');

    const saved = {
      ...profile,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
    };

    if (profile.uid) {
      const cleanProfile = sanitizeAccountProfile({
        name: cleanName,
        userName: profile.userName || '',
      });
      await updateDoc(doc(db, 'users', profile.uid), {
        ...cleanProfile,
        email: cleanEmail,
      });
      saved.userName = cleanProfile.userName;
    }

    if (profile.volunteerId) {
      await updateDoc(doc(db, 'volunteers', profile.volunteerId), {
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
      });
    }

    setAdminProfileUser(saved);
    return saved;
  };

  const adminAnonymizeForumPosts = async (uid) => {
    if (!isAdmin || !uid) throw new Error('Admin access is required.');
    return anonymizeForumPostsForUser(uid, forumPosts, { includeReplyOnlyPosts: true });
  };

  const openProfileForVolunteer = (v) => {
    const linked = allUsers.find(u => u.email?.toLowerCase() === v.email?.toLowerCase());
    setAdminProfileUser({
      volunteerId: v.id,
      uid: linked?.id || null,
      name: v.name,
      userName: linked?.userName || '',
      email: v.email,
      phone: v.phone,
      moderated: !!linked?.moderated,
    });
  };

  const openProfileForUser = (uid) => {
    const u = allUsers.find(x => x.id === uid);
    if (!u) return;

    const linkedVol = volunteers.find(v => v.email?.toLowerCase() === u.email?.toLowerCase());
    setAdminProfileUser({
      volunteerId: linkedVol?.id || null,
      uid: u.id,
      name: u.name || linkedVol?.name || 'User',
      userName: u.userName || '',
      email: u.email,
      phone: linkedVol?.phone || '',
      moderated: !!u.moderated,
    });
  };

  const adminSendPasswordReset = async (email) => {
    try {
      await requestPasswordReset(email);
    } catch (err) {
      logError(err, 'adminSendPasswordReset', { email });
      throw err;
    }
  };

  const adminDeleteUserData = async (uid, email) => {
    try {
      await cleanupUserData(uid, email, forumPosts);
      setAdminProfileUser(null);
    } catch (err) {
      logError(err, 'adminDeleteUserData', { uid });
      throw err;
    }
  };

  const value = {
    adminSendPasswordReset,
    adminDeleteUserData,
    adminAnonymizeForumPosts,
    saveAdminUserProfile,
    currentUser,
    setCurrentUser,
    isAdmin,
    authLoading,
    userVotes,
    setUserVotes,
    events,
    forumPosts,
    publicDocs,
    overlayGroups,
    rsvps,
    allUsers,
    adminRsvps,
    errorLogs,
    volunteers,
    allUserDocs,
    mailingList,
    siteContent,
    view,
    setView,
    page,
    setPage,
    sidebarOpen,
    setSidebarOpen,
    openFaq,
    setOpenFaq,
    selectedPost,
    setSelectedPost,
    selectedEventMap,
    setSelectedEventMap,
    adminViewThread,
    setAdminViewThread,
    adminViewUser,
    setAdminViewUser,
    editingId,
    setEditingId,
    editForm,
    setEditForm,
    editingEventId,
    setEditingEventId,
    replyText,
    setReplyText,
    accountMenuOpen,
    setAccountMenuOpen,
    viewingDoc,
    setViewingDoc,
    adminTab,
    setAdminTab,
    adminProfileUser,
    setAdminProfileUser,
    hiddenGroupIds,
    setHiddenGroupIds,
    hiddenItemKeys,
    setHiddenItemKeys,
    form,
    setForm,
    mailForm,
    setMailForm,
    authForm,
    setAuthForm,
    rsvpForm,
    setRsvpForm,
    eventForm,
    setEventForm,
    newPostForm,
    setNewPostForm,
    uploadForm,
    setUploadForm,
    adminUploadForm,
    setAdminUploadForm,
    importJson,
    setImportJson,
    importName,
    setImportName,
    importDesc,
    setImportDesc,
    importColor,
    setImportColor,
    importError,
    setImportError,
    showAuthModal,
    setShowAuthModal,
    showRsvpModal,
    setShowRsvpModal,
    showEventModal,
    setShowEventModal,
    showNewPostModal,
    setShowNewPostModal,
    showImportModal,
    setShowImportModal,
    authMode,
    setAuthMode,
    submitted,
    setSubmitted,
    mailSubmitted,
    setMailSubmitted,
    authError,
    setAuthError,
    uploadError,
    setUploadError,
    uploadLoading,
    setUploadLoading,
    signupError,
    setSignupError,
    mailError,
    setMailError,
    rsvpError,
    setRsvpError,
    postError,
    setPostError,
    eventError,
    setEventError,
    adminUploadError,
    setAdminUploadError,
    adminUploadLoading,
    setAdminUploadLoading,
    userDocs,
    isRsvped,
    effectiveVisibleIds,
    toggleOverlayGroup,
    getAllUserComments,
    pendingDocsCount,
    flaggedPostsCount,
    flaggedRepliesCount,
    adminBadges,
    publishedOverlayGroups,
    toggleOverlayPublished,
    handleCreateAccount,
    handleSignIn,
    handleSignOut,
    handleSignup,
    handleMailingList,
    toggleRsvp,
    handleRsvpSubmit,
    handleDocumentUpload,
    handleAdminUpload,
    handleVote,
    handleReply,
    handleNewPost,
    flagPost,
    flagReply,
    deleteVolunteer,
    saveEdit,
    startEdit,
    removeMail,
    saveEvent,
    deleteEvent,
    approveDoc,
    rejectDoc,
    approvePost,
    deletePost,
    deleteReply,
    unflagReply,
    togglePublishDoc,
    deleteDocRecord,
    handleImportOverlay,
    handleImportFile,
    deleteOverlayGroup,
    openNewEvent,
    openEditEvent,
    toggleUserModeration,
    openProfileForVolunteer,
    openProfileForUser,
    overlayUploads,
    approveOverlayUpload,
    rejectOverlayUpload,
    deleteOverlayUpload,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
