import { useState, useEffect, useMemo } from 'react';                   
import {
  Users, Mail, Trash2, Edit2, Check, X, Droplets, Calendar, MapPin,
  HelpCircle, FileText, Leaf, MessageSquare, Download, ChevronDown,
  Home, Plus, User, PanelLeftClose, PanelLeft, ArrowLeft, Send, Upload,
  Eye, Flag, CheckCircle, XCircle, AlertTriangle, ThumbsUp, ThumbsDown,
  ChevronRight, LogOut, Shield, Loader, Layers                         
} from 'lucide-react';
import { auth, db, storage } from './firebase';
import { ref, uploadBytes, getDownloadURL, deleteObject,  updateMetadata } from 'firebase/storage';
import {
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut
} from 'firebase/auth';
import {
  collection, doc, addDoc, setDoc, updateDoc, deleteDoc,
  onSnapshot, query, orderBy, serverTimestamp, getDoc, increment,  where
} from 'firebase/firestore';


import {
  sanitizeText, sanitizeMultiline, sanitizeEmail,
  detectMalicious, enforceLimit,
  sanitizeVolunteerForm, sanitizeRsvpForm, sanitizePostForm,
  sanitizeEventForm, LIMITS
} from './utils/sanitize';
import { sanitizeGeoJSON } from './utils/geojson';
import { logError } from './utils/logError';
import { makeThumbnail } from './utils/thumbnail';

import MapView from './components/Map';
import OverlayPanel from './components/OverlayPanel';
import DocumentViewer from './components/DocumentViewer';                    

const faqs = [
  { q: 'What should I bring?', a: 'We provide gloves and bags. Bring water and sunscreen.' },
  { q: 'Age requirement?', a: 'Under 16 must be with an adult.' },
  { q: 'What if it rains?', a: 'Check email morning-of for updates.' },
];

export default function App() {

  // ── UI State ──────────────────────────────────────────────────────────
  const [view, setView] = useState('user');
  const [page, setPage] = useState('home');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [openFaq, setOpenFaq] = useState(null);
  const [selectedPost, setSelectedPost] = useState(null);
  const [selectedEventMap, setSelectedEventMap] = useState(null);
  const [adminViewThread, setAdminViewThread] = useState(null);
  const [adminViewUser, setAdminViewUser] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [editingEventId, setEditingEventId] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [viewingDoc, setViewingDoc] = useState(null);

  // ── Form State ────────────────────────────────────────────────────────
  const [form, setForm] = useState({ name: '', email: '', phone: '' });
  const [mailForm, setMailForm] = useState('');
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '', confirmPassword: '' });
  const [rsvpForm, setRsvpForm] = useState({ eventId: null, name: '', email: '', comments: '' });
  const [eventForm, setEventForm] = useState({ title: '', date: '', time: '', location: '', lat: null, lng: null, description: '' });
  const [newPostForm, setNewPostForm] = useState({ title: '', content: '' });
  const [uploadForm, setUploadForm] = useState({ title: '', notes: '', visibility: 'private', file: null });

  // ── Modal State ───────────────────────────────────────────────────────
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showRsvpModal, setShowRsvpModal] = useState(false);
  const [showEventModal, setShowEventModal] = useState(false);
  const [showNewPostModal, setShowNewPostModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);           
  const [authMode, setAuthMode] = useState('signin');

  // ── Overlay Import Form ───────────────────────────────────────────── 
  const [importJson, setImportJson] = useState('');
  const [importName, setImportName] = useState('');
  const [importDesc, setImportDesc] = useState('');
  const [importColor, setImportColor] = useState('#3366ff');
  const [importError, setImportError] = useState('');

  // ── Feedback State ────────────────────────────────────────────────────
  const [submitted, setSubmitted] = useState(false);
  const [mailSubmitted, setMailSubmitted] = useState(false);
  const [authError, setAuthError] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [uploadLoading, setUploadLoading] = useState(false);
  const [signupError, setSignupError] = useState('');
  const [rsvpError, setRsvpError] = useState('');
  const [postError, setPostError] = useState('');
  const [eventError, setEventError] = useState('');

  // ── Auth State ────────────────────────────────────────────────────────
  const [currentUser, setCurrentUser] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [userVotes, setUserVotes] = useState({});

  // ── Firestore Data ────────────────────────────────────────────────────
  const [volunteers, setVolunteers] = useState([]);
  const [events, setEvents] = useState([]);
  const [forumPosts, setForumPosts] = useState([]);
  const [allUserDocs, setAllUserDocs] = useState([]);
  const [mailingList, setMailingList] = useState([]);
  const [rsvps, setRsvps] = useState([]);
  const [overlayGroups, setOverlayGroups] = useState([]);
  const [hiddenGroupIds, setHiddenGroupIds] = useState([]);
  const [hiddenItemKeys, setHiddenItemKeys] = useState([]);
  const [publicDocs, setPublicDocs] = useState([]);

  const [adminUploadForm, setAdminUploadForm] = useState({ title: '', notes: '', publish: true, file: null });
  const [adminUploadError, setAdminUploadError] = useState('');
  const [adminUploadLoading, setAdminUploadLoading] = useState(false);

  const [allUsers, setAllUsers] = useState([]);
  const [adminRsvps, setAdminRsvps] = useState([]);
  const [errorLogs, setErrorLogs] = useState([]);
  const [adminProfileUser, setAdminProfileUser] = useState(null);

  const [adminTab, setAdminTab] = useState('dashboard');
  
  // ── Firebase Auth Listener ────────────────────────────────────────────
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      try {
        if (user) {
          const token = await user.getIdTokenResult();
          const snap = await getDoc(doc(db, 'users', user.uid));
          const data = snap.exists() ? snap.data() : {};
          setCurrentUser({
            id: user.uid,
            name: data.name || '',
            email: user.email,
            moderated: data.moderated === true,
          });
          setIsAdmin(token.claims.admin === true);
          setUserVotes(data.votes || {});
        } else {
          setCurrentUser(null);
          setIsAdmin(false);
          setUserVotes({});
          setView('user');
        }
      } catch (err) {
        logError(err, 'auth-listener');
        setIsAdmin(false);
      } finally {
        setAuthLoading(false);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!isAdmin) { setAllUsers([]); setAdminRsvps([]); setErrorLogs([]); return; }

    const unsubUsers = onSnapshot(
      collection(db, 'users'),
      snap => setAllUsers(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
      err => logError(err, 'users-listener')
    );
    const unsubRsvps = onSnapshot(
      query(collection(db, 'rsvps'), orderBy('createdAt', 'desc')),
      snap => setAdminRsvps(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
      err => logError(err, 'admin-rsvps-listener')
    );
    const unsubLogs = onSnapshot(
      query(collection(db, 'errorLogs'), orderBy('at', 'desc')),
      snap => setErrorLogs(snap.docs.slice(0, 50).map(d => ({ id: d.id, ...d.data() }))),
      err => logError(err, 'errorLogs-listener')
    );

    return () => { unsubUsers(); unsubRsvps(); unsubLogs(); };
  }, [isAdmin]);

  // ── Public listeners (events + approved forum posts) ──
  useEffect(() => {
    const unsubEvents = onSnapshot(
      query(collection(db, 'events'), orderBy('date', 'asc')),
      snap => setEvents(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
      err => logError(err, 'events-listener')
    );
    const unsubForum = onSnapshot(
      query(collection(db, 'forumPosts'), orderBy('createdAt', 'desc')),
      snap => setForumPosts(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
      err => logError(err, 'forum-listener')
    );
    return () => { unsubEvents(); unsubForum(); };
  }, []);

  // ── User-scoped: own RSVPs only ──
  useEffect(() => {
    if (!currentUser) { setRsvps([]); return; }
    const unsub = onSnapshot(
      query(collection(db, 'rsvps'), where('userId', '==', currentUser.id)),
      snap => setRsvps(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
      err => logError(err, 'rsvps-listener')
    );
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);

  const toggleRsvp = (eventId) => {
    if (!currentUser) { setShowAuthModal(true); return; }   // ← gate it
    if (isRsvped(eventId)) {
      const existing = rsvps.find(r => r.eventId === eventId && r.userId === currentUser.id);
      if (existing) {
        deleteDoc(doc(db, 'rsvps', existing.id)).catch(err => logError(err, 'toggleRsvp-delete'));
      }
    } else {
      setRsvpForm({ eventId, name: currentUser.name || '', email: currentUser.email || '', comments: '' });
      setShowRsvpModal(true);
    }
  };

  // ── Admin-only listeners ──
  useEffect(() => {
    if (!isAdmin) {
      setVolunteers([]); setAllUserDocs([]); setMailingList([]);
      return;
    }
    const unsubVolunteers = onSnapshot(
      query(collection(db, 'volunteers'), orderBy('joinDate', 'desc')),
      snap => setVolunteers(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
      err => logError(err, 'volunteers-listener')
    );
    const unsubDocs = onSnapshot(
      query(collection(db, 'documents'), orderBy('uploadDate', 'desc')),
      snap => setAllUserDocs(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
      err => logError(err, 'documents-listener')
    );
    const unsubMailing = onSnapshot(
      collection(db, 'mailingList'),
      snap => setMailingList(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
      err => logError(err, 'mailing-listener')
    );
    return () => { unsubVolunteers(); unsubDocs(); unsubMailing(); };
  }, [isAdmin]);

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'overlays'), orderBy('createdAt', 'asc')),
      snap => setOverlayGroups(snap.docs.map(d => {
        const data = d.data();
        let geojson = data.geojson;
        if (typeof geojson === 'string') {
          try { geojson = JSON.parse(geojson); }
          catch (e) { logError(e, 'overlay-parse', { id: d.id }); geojson = null; }
        }
        return { id: d.id, ...data, geojson };
      })),
      err => logError(err, 'overlays-listener')
    );
    return unsub;
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('hiddenItemKeys');
      if (saved) setHiddenItemKeys(JSON.parse(saved));
    } catch (err) {
      logError(err, 'load-hiddenItemKeys');
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('hiddenItemKeys', JSON.stringify(hiddenItemKeys));
    } catch (err) {
      logError(err, 'save-hiddenItemKeys');   // quota exceeded, private mode, etc.
    }
  }, [hiddenItemKeys]);

  
  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'documents'), where('published', '==', true)),
      snap => setPublicDocs(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
      err => logError(err, 'publicDocs-listener')
    );
    return unsub;
  }, []);

  // ── Derived State ─────────────────────────────────────────────────────
  const userDocs = allUserDocs.filter(d => d.userId === currentUser?.id);
  const isRsvped = (eventId) =>
    rsvps.some(r => r.eventId === eventId && r.userId === currentUser?.id);

  const effectiveVisibleIds = useMemo(
    () => overlayGroups.filter(g => !hiddenGroupIds.includes(g.id)).map(g => g.id),
    [overlayGroups, hiddenGroupIds]
  );

  const toggleOverlayGroup = (id) =>
    setHiddenGroupIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
  );

  // ── Auth Handlers ─────────────────────────────────────────────────────
  const handleCreateAccount = async (e) => {
    e.preventDefault(); setAuthError('');
    const cleanName = enforceLimit(sanitizeText(authForm.name), LIMITS.name);
    const cleanEmail = sanitizeEmail(authForm.email);
    if (!cleanName)  { setAuthError('Please enter a valid name.'); return; }
    if (!cleanEmail) { setAuthError('Please enter a valid email address.'); return; }

    if (authForm.password.length < 6) { setAuthError('Password must be at least 6 characters.'); return; }
    if (authForm.password !== authForm.confirmPassword) { setAuthError('Passwords do not match.'); return; }

    const { blocked, reason } = detectMalicious(cleanName);
    if (blocked) { setAuthError(`Invalid input: ${reason}`); return; }
    try {
      const { user } = await createUserWithEmailAndPassword(auth, cleanEmail, authForm.password);
      await setDoc(doc(db, 'users', user.uid), {
        name: cleanName,
        email: cleanEmail,
        joinDate: serverTimestamp(),
        role: 'user',
        votes: {},
        moderated: false,        
      });
      setShowAuthModal(false); setAuthForm({ name: '', email: '', password: '' });
    } catch (err) {
      setAuthError(err.message.replace('Firebase: ', '').replace(/\(auth\/.*\)\.?/, '').trim());
      logError(err, 'handleCreateAccount', { email: cleanEmail });
    }
  };

  const AccountMenu = () => (
    <div className="fixed top-4 right-4 z-[3000]">
      {currentUser ? (
        <div className="relative">
          <button
            onClick={() => setAccountMenuOpen(o => !o)}
            className="w-11 h-11 rounded-full bg-teal-500 hover:bg-teal-600 text-white flex items-center justify-center shadow-lg ring-2 ring-white"
          >
            <User size={20} />
          </button>
          {accountMenuOpen && (
            <>
              <div className="fixed inset-0 z-[2999]" onClick={() => setAccountMenuOpen(false)} />
              <div className="absolute right-0 mt-2 w-56 bg-white rounded-2xl shadow-xl border border-gray-100 py-2 z-[3001]">
                <div className="px-4 py-2 border-b border-gray-100">
                  <p className="font-semibold text-gray-800 truncate">{currentUser.name || 'Account'}</p>
                  <p className="text-xs text-gray-500 truncate">{currentUser.email}</p>
                </div>
                <button
                  onClick={() => { setView('user'); setPage('profile'); setSelectedPost(null); setAccountMenuOpen(false); }}
                  className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                >
                  <User size={16} /> My Profile
                </button>
                {isAdmin && (
                  <button
                    onClick={() => { setView(view === 'admin' ? 'user' : 'admin'); setAccountMenuOpen(false); }}
                    className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                  >
                    <Shield size={16} /> {view === 'admin' ? 'Switch to User View' : 'Switch to Admin Panel'}
                  </button>
                )}
                <button
                  onClick={() => { handleSignOut(); setAccountMenuOpen(false); }}
                  className="w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-red-50 flex items-center gap-2"
                >
                  <LogOut size={16} /> Sign Out
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <button
          onClick={() => setShowAuthModal(true)}
          className="flex items-center gap-2 px-4 py-2 bg-white rounded-full shadow-lg text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          <User size={18} /> Sign In
        </button>
      )}
    </div>
  );  

  const handleSignIn = async (e) => {
    e.preventDefault(); setAuthError('');
    try {
      await signInWithEmailAndPassword(auth, authForm.email, authForm.password);
      setShowAuthModal(false); setAuthForm({ name: '', email: '', password: '' });
    } catch (err) {
      setAuthError('Invalid email or password.');   // generic on purpose
      logError(err, 'handleSignIn');                // real cause goes to errorLogs
    }
  };

  const handleSignOut = async () => {
    try { await signOut(auth); setPage('home'); }
    catch (err) { logError(err, 'handleSignOut'); }
  };

  const handleSignup = async (e) => {
    e.preventDefault(); setSignupError('');
    const clean = sanitizeVolunteerForm(form);
    if (!clean.name)  { setSignupError('Please enter a valid name.'); return; }
    if (!clean.email) { setSignupError('Please enter a valid email address.'); return; }
    const nameCheck = detectMalicious(clean.name);
    if (nameCheck.blocked) { setSignupError(`Invalid input: ${nameCheck.reason}`); return; }
    try {
      await addDoc(collection(db, 'volunteers'), { ...clean, joinDate: serverTimestamp() });
      setForm({ name: '', email: '', phone: '' }); setSubmitted(true);
      setTimeout(() => setSubmitted(false), 3000);
    } catch (err) {
      setSignupError('Something went wrong. Please try again.');
      logError(err, 'handleSignup');
    }
  };

  const handleMailingList = async (e) => {
    e.preventDefault();
    const cleanEmail = sanitizeEmail(mailForm);
    if (!cleanEmail) return;
    try {
      const exists = mailingList.some(m => m.email.toLowerCase() === cleanEmail);
      if (!exists) await addDoc(collection(db, 'mailingList'), { email: cleanEmail, addedAt: serverTimestamp() });
      setMailForm(''); setMailSubmitted(true);
      setTimeout(() => setMailSubmitted(false), 3000);
    } catch (err) {
      logError(err, 'handleMailingList');
    }
  };

  const handleRsvpSubmit = async (e) => {
    e.preventDefault(); setRsvpError('');
    if (!currentUser) { setRsvpError('Please sign in to RSVP.'); return; }
    const clean = sanitizeRsvpForm(rsvpForm);
    if (!clean.name)  { setRsvpError('Please enter a valid name.'); return; }
    if (!clean.email) { setRsvpError('Please enter a valid email address.'); return; }
    const commentCheck = detectMalicious(clean.comments);
    if (commentCheck.blocked) { setRsvpError(`Invalid content: ${commentCheck.reason}`); return; }
    try {
      await addDoc(collection(db, 'rsvps'), {
        eventId: rsvpForm.eventId, ...clean, userId: currentUser.id, createdAt: serverTimestamp(),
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
    if (!currentUser) { setShowAuthModal(true); return; }
    const file = uploadForm.file;
    if (!file) { setUploadError('Please choose a file.'); return; }

    const allowed = ['application/pdf', 'image/jpeg', 'image/png'];
    if (!allowed.includes(file.type)) { setUploadError('Only PDF, JPG, and PNG files are allowed.'); return; }
    if (file.size > 10 * 1024 * 1024) { setUploadError('File must be under 10 MB.'); return; }

    const cleanTitle = enforceLimit(sanitizeText(uploadForm.title), LIMITS.name) || file.name;
    const cleanNotes = enforceLimit(sanitizeMultiline(uploadForm.notes), LIMITS.comment);
    const tCheck = detectMalicious(cleanTitle);
    if (tCheck.blocked) { setUploadError(`Invalid title: ${tCheck.reason}`); return; }
    const nCheck = detectMalicious(cleanNotes);
    if (nCheck.blocked) { setUploadError(`Invalid notes: ${nCheck.reason}`); return; }

    setUploadError(''); setUploadLoading(true);
    try {
      const safeName = file.name.replace(/[^\w.-]/g, '_').slice(0, 100);
      const stamp = Date.now();
      const filePath  = `documents/${currentUser.id}/${stamp}_${safeName}`;
      const thumbPath = `documents/${currentUser.id}/${stamp}_thumb.jpg`;

      const fileRef = ref(storage, filePath);
      await uploadBytes(fileRef, file, {
        contentType: file.type,
        customMetadata: { published: 'false' },
      });
      const storageUrl = await getDownloadURL(fileRef);

      let thumbnailUrl = '', thumbnailPath = '';
      const thumbBlob = await makeThumbnail(file);
      if (thumbBlob) {
        const tRef = ref(storage, thumbPath);
        await uploadBytes(tRef, thumbBlob, {
          contentType: 'image/jpeg',
          customMetadata: { published: 'false' },
        });
        thumbnailUrl = await getDownloadURL(tRef);
        thumbnailPath = thumbPath;
      }

      await addDoc(collection(db, 'documents'), {
        userId: currentUser.id, userName: currentUser.name, userEmail: currentUser.email,
        title: cleanTitle,
        notes: cleanNotes,
        name: safeName,
        type: file.type.includes('pdf') ? 'PDF' : file.type.includes('png') ? 'PNG' : 'JPG',
        size: `${(file.size / 1024).toFixed(0)} KB`,
        visibility: uploadForm.visibility === 'public' ? 'public' : 'private',
        published: false,                 // admin flips this to surface in the public tab
        uploadDate: serverTimestamp(),
        status: 'pending',
        storageUrl, storagePath: filePath,
        thumbnailUrl, thumbnailPath,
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
    if (!isAdmin) return;
    const file = adminUploadForm.file;
    if (!file) { setAdminUploadError('Please choose a file.'); return; }

    const allowed = ['application/pdf', 'image/jpeg', 'image/png'];
    if (!allowed.includes(file.type)) { setAdminUploadError('Only PDF, JPG, and PNG files are allowed.'); return; }
    if (file.size > 10 * 1024 * 1024) { setAdminUploadError('File must be under 10 MB.'); return; }

    const cleanTitle = enforceLimit(sanitizeText(adminUploadForm.title), LIMITS.name) || file.name;
    const cleanNotes = enforceLimit(sanitizeMultiline(adminUploadForm.notes), LIMITS.comment);
    const tCheck = detectMalicious(cleanTitle);
    if (tCheck.blocked) { setAdminUploadError(`Invalid title: ${tCheck.reason}`); return; }
    const nCheck = detectMalicious(cleanNotes);
    if (nCheck.blocked) { setAdminUploadError(`Invalid notes: ${nCheck.reason}`); return; }

    setAdminUploadError(''); setAdminUploadLoading(true);
    try {
      const safeName = file.name.replace(/[^\w.-]/g, '_').slice(0, 100);
      const stamp = Date.now();
      const filePath  = `documents/${currentUser.id}/${stamp}_${safeName}`;
      const thumbPath = `documents/${currentUser.id}/${stamp}_thumb.jpg`;

      const fileRef = ref(storage, filePath);
      await uploadBytes(fileRef, file, {
        contentType: file.type,
        customMetadata: {
          published: adminUploadForm.publish ? 'true' : 'false',
        },
      });
      const storageUrl = await getDownloadURL(fileRef);

      let thumbnailUrl = '', thumbnailPath = '';
      const thumbBlob = await makeThumbnail(file);
      if (thumbBlob) {
        const tRef = ref(storage, thumbPath);
        await uploadBytes(tRef, thumbBlob);
        thumbnailUrl = await getDownloadURL(tRef);
        thumbnailPath = thumbPath;
      }

      await addDoc(collection(db, 'documents'), {
        userId: currentUser.id, userName: currentUser.name, userEmail: currentUser.email,
        title: cleanTitle, notes: cleanNotes, name: safeName,
        type: file.type.includes('pdf') ? 'PDF' : file.type.includes('png') ? 'PNG' : 'JPG',
        size: `${(file.size / 1024).toFixed(0)} KB`,
        visibility: 'public',
        published: !!adminUploadForm.publish,   // admins can publish on upload
        uploadDate: serverTimestamp(),
        status: 'approved',                      // admin uploads are pre-approved
        storageUrl, storagePath: filePath,
        thumbnailUrl, thumbnailPath,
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

  // ── Voting ────────────────────────────────────────────────────────────
  const handleVote = async (postId, replyId, type) => {
    if (!currentUser) { setShowAuthModal(true); return; }
    try {
      const key = `${postId}_${replyId || 'post'}_${type}`;
      const oppositeKey = `${postId}_${replyId || 'post'}_${type === 'up' ? 'down' : 'up'}`;
      const hasVoted = userVotes[key]; const hasOpposite = userVotes[oppositeKey];
      const postRef = doc(db, 'forumPosts', postId);
      const post = forumPosts.find(p => p.id === postId);
      if (replyId) {
        const updatedReplies = (post.replies || []).map(r => {
          if (r.id !== replyId) return r;
          let up = r.upvotes || 0, down = r.downvotes || 0;
          if (hasVoted) { type === 'up' ? up-- : down--; }
          else { type === 'up' ? up++ : down++; if (hasOpposite) { type === 'up' ? down-- : up--; } }
          return { ...r, upvotes: Math.max(0, up), downvotes: Math.max(0, down) };
        });
        await updateDoc(postRef, { replies: updatedReplies });
      } else {
        const delta = {};
        if (hasVoted) delta[type === 'up' ? 'upvotes' : 'downvotes'] = increment(-1);
        else {
          delta[type === 'up' ? 'upvotes' : 'downvotes'] = increment(1);
          if (hasOpposite) delta[type === 'up' ? 'downvotes' : 'upvotes'] = increment(-1);
        }
        await updateDoc(postRef, delta);
      }
      const newVotes = { ...userVotes };
      if (hasVoted) delete newVotes[key];
      else { newVotes[key] = true; if (hasOpposite) delete newVotes[oppositeKey]; }
      setUserVotes(newVotes);
      await updateDoc(doc(db, 'users', currentUser.id), { votes: newVotes });
    } catch (err) {
      logError(err, 'handleVote', { postId, replyId, type });
    }
  };

  // ── Forum ─────────────────────────────────────────────────────────────
  const handleReply = async (postId) => {
    if (!replyText.trim() || !currentUser) return;
    setPostError('');
    const cleanText = enforceLimit(sanitizeMultiline(replyText), LIMITS.replyText);
    if (!cleanText) return;
    const { blocked, reason } = detectMalicious(cleanText);
    if (blocked) { setPostError(`Reply blocked: ${reason}`); return; }
    try {
      const post = forumPosts.find(p => p.id === postId);
      const newReply = {
        id: Date.now().toString(), author: currentUser.name, authorId: currentUser.id,
        text: cleanText, date: new Date().toLocaleDateString(),
        flagged: false, upvotes: 0, downvotes: 0,
      };
      await updateDoc(doc(db, 'forumPosts', postId), { replies: [...(post.replies || []), newReply] });
      setReplyText('');
    } catch (err) {
      setPostError('Could not post reply. Please try again.');
      logError(err, 'handleReply', { postId });
    }
  };

  const handleNewPost = async (e) => {
    e.preventDefault(); if (!currentUser) return; setPostError('');
    const clean = sanitizePostForm(newPostForm);
    if (!clean.title)   { setPostError('Please enter a valid title.'); return; }
    if (!clean.content) { setPostError('Please enter post content.'); return; }
    const titleCheck = detectMalicious(clean.title);
    if (titleCheck.blocked) { setPostError(`Post blocked: ${titleCheck.reason}`); return; }
    const contentCheck = detectMalicious(clean.content);
    if (contentCheck.blocked) { setPostError(`Post blocked: ${contentCheck.reason}`); return; }
    try {
      await addDoc(collection(db, 'forumPosts'), {
        author: currentUser.name, authorId: currentUser.id,
        title: clean.title, content: clean.content,
        date: new Date().toLocaleDateString(),
        createdAt: serverTimestamp(),
        flagged: false,
        status: currentUser.moderated ? 'pending' : 'approved',   // ← new
        upvotes: 0, downvotes: 0, replies: [],
      });
      setNewPostForm({ title: '', content: '' }); setShowNewPostModal(false);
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
      await updateDoc(doc(db, 'forumPosts', postId), {
        replies: (post.replies || []).map(r => r.id === replyId ? { ...r, flagged: true } : r),
      });
    } catch (err) { logError(err, 'flagReply', { postId, replyId }); }
  };

  const deleteVolunteer = async (id) => {
    try { await deleteDoc(doc(db, 'volunteers', id)); }
    catch (err) { logError(err, 'deleteVolunteer', { id }); }
  };

  const saveEdit = async () => {
    try {
      // eslint-disable-next-line no-unused-vars
      const { id, joinDate, ...data } = editForm;
      const clean = sanitizeVolunteerForm(data);
      if (!clean.name || !clean.email) return;
      await updateDoc(doc(db, 'volunteers', editingId), clean);
      setEditingId(null);
    } catch (err) { logError(err, 'saveEdit', { editingId }); }
  };

  const removeMail = async (item) => {
    try { await deleteDoc(doc(db, 'mailingList', item.id)); }
    catch (err) { logError(err, 'removeMail', { id: item?.id }); }
  };

  const saveEvent = async (e) => {
    e.preventDefault(); setEventError('');
    const clean = sanitizeEventForm(eventForm);
    if (!clean.title)    { setEventError('Please enter a valid title.'); return; }
    if (!clean.location) { setEventError('Please enter a valid location.'); return; }
    const titleCheck = detectMalicious(clean.title);
    if (titleCheck.blocked) { setEventError(`Invalid content: ${titleCheck.reason}`); return; }
    const descCheck  = detectMalicious(clean.description);
    if (descCheck.blocked)  { setEventError(`Invalid content: ${descCheck.reason}`); return; }
    try {
      if (editingEventId) await updateDoc(doc(db, 'events', editingEventId), clean);
      else                await addDoc(collection(db, 'events'), { ...clean, createdAt: serverTimestamp() });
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
      setAdminViewThread(null); setSelectedPost(null);
    } catch (err) { logError(err, 'deletePost', { id }); }
  };

  const deleteReply = async (postId, replyId) => {
    try {
      const post = forumPosts.find(p => p.id === postId);
      await updateDoc(doc(db, 'forumPosts', postId), {
        replies: (post.replies || []).filter(r => r.id !== replyId),
      });
    } catch (err) { logError(err, 'deleteReply', { postId, replyId }); }
  };

  const unflagReply = async (postId, replyId) => {
    try {
      const post = forumPosts.find(p => p.id === postId);
      await updateDoc(doc(db, 'forumPosts', postId), {
        replies: (post.replies || []).map(r => r.id === replyId ? { ...r, flagged: false } : r),
      });
    } catch (err) { logError(err, 'unflagReply', { postId, replyId }); }
  };

  const togglePublishDoc = async (d) => {
    try {
      const next = !d.published;
      await updateDoc(doc(db, 'documents', d.id), { published: next });
      if (d.storagePath) {
        await updateMetadata(ref(storage, d.storagePath), {
          customMetadata: { published: next ? 'true' : 'false' },
        });
      }
    } catch (err) {
      logError(err, 'togglePublishDoc', { id: d.id });
    }
  };

  const deleteDocRecord = async (d) => {
    try {
      if (d.storagePath)   await deleteObject(ref(storage, d.storagePath)).catch(() => {});
      if (d.thumbnailPath) await deleteObject(ref(storage, d.thumbnailPath)).catch(() => {});
      await deleteDoc(doc(db, 'documents', d.id));
    } catch (err) { logError(err, 'deleteDocRecord', { id: d?.id }); }
  };


  // ── Admin Handlers ────────────────────────────────────────────────────
  const startEdit = (v) => { setEditingId(v.id); setEditForm(v); };

  // ── Overlay Group Handlers (local mode) ────────────────────────────── ★
  const handleImportOverlay = async (e) => {
    e.preventDefault(); setImportError('');
    if (!importName.trim()) { setImportError('Please enter a name.'); return; }
    let geojson;
    try { geojson = sanitizeGeoJSON(JSON.parse(importJson)); }
    catch (err) { setImportError(err.message || 'Invalid GeoJSON.'); return; }
    try {
      const cleanGeojson = JSON.parse(JSON.stringify(geojson)); // strip undefineds
      await addDoc(collection(db, 'overlays'), {
        name: importName.trim(),
        description: importDesc.trim() || '',
        color: importColor || cleanGeojson.features?.[0]?.properties?.stroke || '#3366ff',
        geojson: JSON.stringify(cleanGeojson),                       // ← stringify
        featureCount: cleanGeojson.features?.length || 0,            // for quick admin display
        createdAt: serverTimestamp(),
      });
      setShowImportModal(false);
      setImportJson(''); setImportName(''); setImportDesc(''); setImportColor('#3366ff'); setImportError('');
    } catch (err) {
      setImportError('Could not save overlay. Please try again.');
      logError(err, 'handleImportOverlay');
    }
  };


  const handleImportFile = (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      setImportJson(text); setImportError('');
      try {
        const parsed = sanitizeGeoJSON(JSON.parse(text));
        if (!importName.trim()) setImportName(
          (parsed.context?.summary || file.name.replace(/\.(geo)?json$/i, '')).slice(0, 60)
        );
        const s = parsed.features.find(f => f.properties?.stroke)?.properties?.stroke;
        if (s) setImportColor(s);
      } catch (err) {
        // SyntaxError = malformed JSON from user, expected. Anything else is worth logging.
        if (!(err instanceof SyntaxError)) {
          logError(err, 'handleImportFile-parse', { fileName: file.name });
        }
      }
    };
    reader.onerror = () => logError(reader.error, 'handleImportFile-read', { fileName: file.name });
    reader.readAsText(file); e.target.value = '';
  };

  const deleteOverlayGroup = async (id) => {
    try { await deleteDoc(doc(db, 'overlays', id)); }
    catch (err) { logError(err, 'deleteOverlayGroup', { id }); }
  };

  const openNewEvent = () => {
      setEventForm({ title: '', date: '', time: '', location: '', lat: null, lng: null, description: '' });
      setEditingEventId(null); setShowEventModal(true);
  };

  const openEditEvent = (evt) => {
      setEventForm({ title: evt.title || '', date: evt.date || '', time: evt.time || '', location: evt.location || '', lat: evt.lat ?? null, lng: evt.lng ?? null, description: evt.description || '' });
      setEditingEventId(evt.id); setShowEventModal(true);
  };

  const getAllUserComments = (authorId) => {
    const comments = [];
    forumPosts.forEach(p => {
      if (p.authorId === authorId) comments.push({ type: 'post', ...p });
      (p.replies || []).filter(r => r.authorId === authorId).forEach(r => comments.push({ type: 'reply', postId: p.id, postTitle: p.title, ...r }));
    });
    return comments;
  };

  const toggleUserModeration = async (uid, current) => {
    try {
      await updateDoc(doc(db, 'users', uid), { moderated: !current });
    } catch (err) {
      logError(err, 'toggleUserModeration', { uid });
    }
  };

  const TabBadge = ({ count }) =>
    count > 0
      ? <span className="ml-1 inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 text-[10px] font-bold rounded-full bg-red-500 text-white">
          {count > 99 ? '99+' : count}
        </span>
      : null;

  const pendingDocsCount   = allUserDocs.filter(d => d.status === 'pending').length;
  const flaggedPostsCount  = forumPosts.filter(p => p.flagged || p.status === 'pending').length;
  const flaggedRepliesCount = forumPosts.reduce(
    (n, p) => n + (p.replies || []).filter(r => r.flagged).length, 0
  );

  const adminBadges = {
    dashboard: 0,
    documents: pendingDocsCount,
    forum: flaggedPostsCount + flaggedRepliesCount,
  };

  const openProfileForVolunteer = (v) => {
    const linked = allUsers.find(u => u.email?.toLowerCase() === v.email?.toLowerCase());
    setAdminProfileUser({
      volunteerId: v.id,
      uid: linked?.id || null,
      name: v.name,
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
      email: u.email,
      phone: linkedVol?.phone || '',
      moderated: !!u.moderated,
    });
  };

  // ── Navigation ────────────────────────────────────────────────────────
  const navItems = [
    { id: 'home', icon: Home, label: 'Home' },
    { id: 'calendar', icon: Calendar, label: 'Events' },
    { id: 'forum', icon: MessageSquare, label: 'Forum' },
    { id: 'documents', icon: FileText, label: 'Documents' },
    { id: 'plants', icon: Leaf, label: 'Plant ID' },
  ];
  
  const adminTabs = [
    { id: 'dashboard', icon: Home, label: 'Dashboard' },
    { id: 'volunteers', icon: Users, label: 'Volunteers' },
    { id: 'events', icon: Calendar, label: 'Events' },
    { id: 'overlays', icon: Layers, label: 'Overlays' },
    { id: 'documents', icon: FileText, label: 'Documents' },
    { id: 'forum', icon: MessageSquare, label: 'Forum' },
    { id: 'mailing', icon: Mail, label: 'Mailing' },
  ];

  // ── Shared Components ─────────────────────────────────────────────────
  const VoteButtons = ({ postId, replyId, upvotes, downvotes }) => {
    const score = (upvotes || 0) - (downvotes || 0);
    return (
      <div className="flex items-center gap-1 text-sm">
        <button onClick={(e) => { e.stopPropagation(); handleVote(postId, replyId, 'up'); }}
          className={`p-1 rounded hover:bg-emerald-100 ${userVotes[`${postId}_${replyId || 'post'}_up`] ? 'text-emerald-600' : 'text-gray-400'}`}><ThumbsUp size={14} /></button>
        <span className={`min-w-6 text-center ${score > 0 ? 'text-emerald-600' : score < 0 ? 'text-red-500' : 'text-gray-400'}`}>{score}</span>
        <button onClick={(e) => { e.stopPropagation(); handleVote(postId, replyId, 'down'); }}
          className={`p-1 rounded hover:bg-red-100 ${userVotes[`${postId}_${replyId || 'post'}_down`] ? 'text-red-500' : 'text-gray-400'}`}><ThumbsDown size={14} /></button>
      </div>
    );
  };

  // ── Modals ────────────────────────────────────────────────────────────
  const AuthModal = () => (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[3000] p-4">
      <div className="bg-white rounded-2xl p-8 max-w-md w-full shadow-2xl">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-2xl font-bold text-gray-800">{authMode === 'signin' ? 'Sign In' : 'Create Account'}</h2>
          <button onClick={() => { setShowAuthModal(false); setAuthError(''); }} className="text-gray-400 hover:text-gray-600"><X size={24} /></button>
        </div>
        <form onSubmit={authMode === 'signin' ? handleSignIn : handleCreateAccount} className="space-y-4">
          {authMode === 'signup' && (
            <input type="text" placeholder="Full Name" required value={authForm.name}
              onChange={e => setAuthForm({ ...authForm, name: e.target.value })}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" />
          )}
          <input type="email" placeholder="Email" required value={authForm.email}
            onChange={e => setAuthForm({ ...authForm, email: e.target.value })}
            className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" />
          <input type="password" placeholder="Password" required minLength={6} value={authForm.password}
            onChange={e => setAuthForm({ ...authForm, password: e.target.value })}
            className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" />
          {authMode === 'signup' && (
            <input type="password" placeholder="Confirm Password" required minLength={6} value={authForm.confirmPassword}
              onChange={e => setAuthForm({ ...authForm, confirmPassword: e.target.value })}
              className={`w-full px-4 py-3 rounded-xl border-2 outline-none transition-colors ${
                authForm.confirmPassword && authForm.password !== authForm.confirmPassword
                  ? 'border-red-300 focus:border-red-500'
                  : 'border-gray-200 focus:border-teal-500'}`} />
          )}
          {authMode === 'signup' && authForm.confirmPassword && authForm.password !== authForm.confirmPassword && (
            <p className="text-amber-600 text-xs px-1">Passwords do not match.</p>
          )}
          {authError && <p className="text-red-500 text-sm bg-red-50 px-4 py-2 rounded-lg">{authError}</p>}
          <button type="submit" className="w-full bg-teal-500 text-white py-3 rounded-xl font-semibold hover:bg-teal-600">{authMode === 'signin' ? 'Sign In' : 'Create Account'}</button>
        </form>
        <button onClick={() => { setAuthMode(m => m === 'signin' ? 'signup' : 'signin'); setAuthError(''); }} className="mt-4 text-sm text-teal-600 hover:text-teal-700 w-full text-center">{authMode === 'signin' ? "Don't have an account? Sign Up" : 'Already have an account? Sign In'}</button>
      </div>
    </div>
  );

  const UserProfileModal = () => {
    const u = adminProfileUser;
    if (!u) return null;

    const userComments = u.uid ? getAllUserComments(u.uid) : [];
    const userOwnedDocs = allUserDocs.filter(
      d => (u.uid && d.userId === u.uid) ||
          d.userEmail?.toLowerCase() === u.email?.toLowerCase()
    );
    const userRsvps = adminRsvps.filter(
      r => (u.uid && r.userId === u.uid) ||
          r.email?.toLowerCase() === u.email?.toLowerCase()
    );

    const saveVolunteer = async () => {
      if (!u.volunteerId) return;
      try {
        await updateDoc(doc(db, 'volunteers', u.volunteerId), {
          name: u.name, email: u.email, phone: u.phone || '',
        });
      } catch (err) { logError(err, 'saveVolunteer', { id: u.volunteerId }); }
    };

    return (
      <div className="fixed inset-0 bg-black/50 z-[3000] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-auto shadow-2xl">
          <div className="px-6 py-4 border-b flex items-center justify-between sticky top-0 bg-white z-10">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-teal-100 flex items-center justify-center text-teal-600">
                <User size={22}/>
              </div>
              <div>
                <h2 className="text-xl font-bold text-gray-800">{u.name}</h2>
                <p className="text-gray-500 text-sm">{u.email}</p>
                {u.moderated && (
                  <span className="inline-flex items-center gap-1 text-xs bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full mt-1">
                    <Shield size={10}/> Moderated
                  </span>
                )}
              </div>
            </div>
            <button onClick={() => setAdminProfileUser(null)}
                    className="text-gray-400 hover:text-gray-600">
              <X size={22}/>
            </button>
          </div>

          <div className="p-6 space-y-6">
            {/* Volunteer record */}
            {u.volunteerId && (
              <section>
                <h3 className="font-semibold text-gray-800 mb-3">Volunteer Record</h3>
                <div className="grid grid-cols-3 gap-3">
                  <input className="border rounded-lg px-3 py-2 text-sm" placeholder="Name"
                    value={u.name||''}
                    onChange={e=>setAdminProfileUser({...u, name: e.target.value})}/>
                  <input className="border rounded-lg px-3 py-2 text-sm" placeholder="Email"
                    value={u.email||''}
                    onChange={e=>setAdminProfileUser({...u, email: e.target.value})}/>
                  <input className="border rounded-lg px-3 py-2 text-sm" placeholder="Phone"
                    value={u.phone||''}
                    onChange={e=>setAdminProfileUser({...u, phone: e.target.value})}/>
                </div>
                <button onClick={saveVolunteer}
                  className="mt-3 px-4 py-2 bg-teal-500 text-white rounded-lg text-sm hover:bg-teal-600">
                  Save
                </button>
              </section>
            )}

            {/* Moderation */}
            {u.uid ? (
              <section className={`rounded-xl p-4 ${u.moderated ? 'bg-orange-50' : 'bg-emerald-50'}`}>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className={`font-semibold ${u.moderated ? 'text-orange-800' : 'text-emerald-800'}`}>
                      Forum Posting
                    </p>
                    <p className={`text-sm ${u.moderated ? 'text-orange-700' : 'text-emerald-700'}`}>
                      {u.moderated
                        ? 'All posts require admin approval before appearing.'
                        : 'Posts are auto-approved.'}
                    </p>
                  </div>
                  <button
                    onClick={async () => {
                      await toggleUserModeration(u.uid, u.moderated);
                      setAdminProfileUser({ ...u, moderated: !u.moderated });
                    }}
                    className={`px-4 py-2 rounded-lg text-sm font-medium text-white ${
                      u.moderated ? 'bg-emerald-500 hover:bg-emerald-600' : 'bg-orange-500 hover:bg-orange-600'
                    }`}
                  >
                    {u.moderated ? 'Lift restriction' : 'Require approval'}
                  </button>
                </div>
              </section>
            ) : (
              <section className="bg-gray-50 rounded-xl p-4 text-sm text-gray-500">
                No linked account — this volunteer signed up via the public form
                but has not created a login. Forum moderation only applies to
                logged-in users.
              </section>
            )}

            {/* Summary tiles */}
            <section className="grid grid-cols-3 gap-3 text-center">
              <div className="bg-gray-50 rounded-xl p-3">
                <div className="text-xl font-bold text-teal-600">{userComments.length}</div>
                <div className="text-xs text-gray-500">Forum activity</div>
              </div>
              <div className="bg-gray-50 rounded-xl p-3">
                <div className="text-xl font-bold text-emerald-600">{userOwnedDocs.length}</div>
                <div className="text-xs text-gray-500">Documents</div>
              </div>
              <div className="bg-gray-50 rounded-xl p-3">
                <div className="text-xl font-bold text-cyan-600">{userRsvps.length}</div>
                <div className="text-xs text-gray-500">RSVPs</div>
              </div>
            </section>

            {/* Documents */}
            {userOwnedDocs.length > 0 && (
              <section>
                <h3 className="font-semibold text-gray-800 mb-2">Documents</h3>
                <div className="space-y-2">
                  {userOwnedDocs.map(d => (
                    <button key={d.id}
                      onClick={() => setViewingDoc(d)}
                      className="w-full text-left flex items-center justify-between p-3 border rounded-lg hover:border-teal-200">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="bg-red-100 text-red-600 px-2 py-0.5 rounded text-xs">{d.type}</span>
                        <span className="text-sm truncate">{d.title || d.name}</span>
                      </div>
                      <span className={`text-xs px-2 py-0.5 rounded ${
                        d.status === 'approved' ? 'bg-emerald-100 text-emerald-700'
                        : d.status === 'rejected' ? 'bg-red-100 text-red-700'
                        : 'bg-orange-100 text-orange-700'}`}>{d.status}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* RSVPs */}
            {userRsvps.length > 0 && (
              <section>
                <h3 className="font-semibold text-gray-800 mb-2">RSVPs</h3>
                <ul className="text-sm space-y-1">
                  {userRsvps.map(r => {
                    const evt = events.find(e => e.id === r.eventId);
                    return (
                      <li key={r.id} className="border rounded-lg p-2">
                        <span className="font-medium">{evt?.title || 'Event'}</span>
                        <span className="text-gray-500"> • {evt?.date}</span>
                        {r.comments && <p className="text-xs text-gray-500 mt-1">"{r.comments}"</p>}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {/* Forum activity */}
            {userComments.length > 0 && (
              <section>
                <h3 className="font-semibold text-gray-800 mb-2">Forum Activity</h3>
                <ul className="space-y-2">
                  {userComments.map((c, i) => (
                    <li key={i} className="border rounded-lg p-3">
                      <div className="flex items-center gap-2 text-xs text-gray-500 mb-1">
                        {c.type === 'post'
                          ? <span className="bg-teal-100 text-teal-700 px-2 py-0.5 rounded">Post: {c.title}</span>
                          : <span className="bg-gray-100 text-gray-600 px-2 py-0.5 rounded">Reply on "{c.postTitle}"</span>}
                        <span>{c.date}</span>
                        <button
                          onClick={() => c.type === 'post' ? deletePost(c.id) : deleteReply(c.postId, c.id)}
                          className="ml-auto text-red-500 hover:bg-red-50 p-1 rounded">
                          <Trash2 size={14}/>
                        </button>
                      </div>
                      <p className="text-sm text-gray-700">{c.type === 'post' ? c.content : c.text}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      </div>
    );
  };
  
  const RsvpModal = () => (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-centerz-2000 p-4">
      <div className="bg-white rounded-2xl p-8 max-w-md w-full shadow-2xl">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-2xl font-bold text-gray-800">RSVP</h2>
          <button onClick={() => setShowRsvpModal(false)} className="text-gray-400 hover:text-gray-600"><X size={24} /></button>
        </div>
        <form onSubmit={handleRsvpSubmit} className="space-y-4">
          <input type="text" placeholder="Name" required value={rsvpForm.name} onChange={e => setRsvpForm({ ...rsvpForm, name: e.target.value })} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" />
          <input type="email" placeholder="Email" required value={rsvpForm.email} onChange={e => setRsvpForm({ ...rsvpForm, email: e.target.value })} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" />
          <textarea placeholder="Comments (optional)" maxLength={LIMITS.comment} value={rsvpForm.comments} onChange={e => setRsvpForm({ ...rsvpForm, comments: e.target.value })} rows={2} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" />
          {rsvpError && <p className="text-red-500 text-sm bg-red-50 px-4 py-2 rounded-lg">{rsvpError}</p>}
          <button type="submit" className="w-full bg-teal-500 text-white py-3 rounded-xl font-semibold hover:bg-teal-600">Confirm RSVP</button>
        </form>
      </div>
    </div>
  );

  const NewPostModal = () => (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-2000 p-4">
      <div className="bg-white rounded-2xl p-8 max-w-lg w-full shadow-2xl">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-2xl font-bold text-gray-800">New Post</h2>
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

  // ★ Event map modal — overlay panel added
  const EventMapModal = () => selectedEventMap && (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-2000 p-4">
      <div className="bg-white rounded-2xl p-6 max-w-4xl w-full shadow-2xl">
        <div className="flex justify-between items-center mb-4">
          <div>
            <h2 className="text-2xl font-bold text-gray-800">{selectedEventMap.title}</h2>
            <p className="text-gray-500 flex items-center gap-1"><MapPin size={14} />{selectedEventMap.location}</p>
          </div>
          <button onClick={() => setSelectedEventMap(null)} className="text-gray-400 hover:text-gray-600"><X size={24} /></button>
        </div>
        {selectedEventMap.lat ? (
          <div className="relative">
            <MapView center={[selectedEventMap.lat, selectedEventMap.lng]} zoom={15} height="400px"
              markers={[{ lat: selectedEventMap.lat, lng: selectedEventMap.lng, label: selectedEventMap.title, color: '#0f766e' }]}
              overlayGroups={overlayGroups} visibleGroupIds={effectiveVisibleIds} />
            <OverlayPanel groups={overlayGroups} visibleIds={effectiveVisibleIds} onToggle={toggleOverlayGroup} />
          </div>
        ) : (
          <div className="flex items-center justify-center h-40 bg-gray-50 rounded-xl text-gray-400 text-sm">No location set for this event.</div>
        )}
      </div>
    </div>
  );

  const EventFormModal = () => showEventModal && (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-2000 p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl p-8 max-w-2xl w-full shadow-2xl my-8">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-2xl font-bold text-gray-800">{editingEventId ? 'Edit Event' : 'New Event'}</h2>
          <button onClick={() => setShowEventModal(false)} className="text-gray-400 hover:text-gray-600"><X size={24} /></button>
        </div>
        <form onSubmit={saveEvent} className="space-y-4">
          <input type="text" placeholder="Title" required value={eventForm.title} onChange={e => setEventForm({ ...eventForm, title: e.target.value })} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" />
          <div className="grid grid-cols-2 gap-4">
            <input type="date" required value={eventForm.date} onChange={e => setEventForm({ ...eventForm, date: e.target.value })} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" />
            <input type="text" placeholder="Time (e.g. 9:00 AM)" required value={eventForm.time} onChange={e => setEventForm({ ...eventForm, time: e.target.value })} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" />
          </div>
          <input type="text" placeholder="Location" required value={eventForm.location} onChange={e => setEventForm({ ...eventForm, location: e.target.value })} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" />
          <textarea placeholder="Description" value={eventForm.description} onChange={e => setEventForm({ ...eventForm, description: e.target.value })} rows={2} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" />
          <div>
            <p className="text-xs text-gray-500 mb-1">Click the map to pin the event location</p>
            <MapView center={eventForm.lat ? [eventForm.lat, eventForm.lng] : [30.244, -97.712]} zoom={eventForm.lat ? 15 : 13} height="200px"
              pickMode={true} onPick={(latlng) => setEventForm({ ...eventForm, lat: latlng.lat, lng: latlng.lng })}
              pickedLocation={eventForm.lat ? { lat: eventForm.lat, lng: eventForm.lng } : null}
              overlayGroups={overlayGroups} visibleGroupIds={effectiveVisibleIds} />
            {eventForm.lat && (
              <p className="text-xs text-teal-600 mt-1 flex items-center gap-2">
                Pinned: {eventForm.lat.toFixed(5)}, {eventForm.lng.toFixed(5)}
                <button type="button" onClick={() => setEventForm({ ...eventForm, lat: null, lng: null })} className="text-red-400 hover:text-red-600">Clear</button>
              </p>
            )}
          </div>
          {eventError && <p className="text-red-500 text-sm bg-red-50 px-4 py-2 rounded-lg">{eventError}</p>}
          <div className="flex gap-3">
            <button type="button" onClick={() => { setShowEventModal(false); setEventError(''); }} className="flex-1 py-3 border border-gray-200 rounded-xl hover:bg-gray-50">Cancel</button>
            <button type="submit" className="flex-1 bg-teal-500 text-white py-3 rounded-xl font-semibold hover:bg-teal-600">Save Event</button>
          </div>
        </form>
      </div>
    </div>
  );

  const ImportOverlayModal = () => {
    let preview = null;
    try {
      const parsed = JSON.parse(importJson);
      if (parsed?.type === 'FeatureCollection' && parsed.features) {
        preview = {
          count: parsed.features.length,
          items: parsed.features.slice(0, 10).map(f => ({
            type: f.properties?.type || f.geometry?.type || '?',
            title: f.properties?.legendTitle || f.properties?.id || 'Unnamed',
            stroke: f.properties?.stroke || '#999',
          })),
        };
      }
    } catch { preview = null;}
    return (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-2000 p-4 overflow-y-auto">
        <div className="bg-white rounded-2xl p-8 max-w-2xl w-full shadow-2xl my-8">
          <div className="flex justify-between items-center mb-6">
            <h2 className="text-2xl font-bold text-gray-800">Import GeoJSON Overlay</h2>
            <button onClick={() => { setShowImportModal(false); setImportError(''); }} className="text-gray-400 hover:text-gray-600"><X size={24} /></button>
          </div>
          <form onSubmit={handleImportOverlay} className="space-y-4">
            <div className="grid grid-cols-4 gap-4">
              <div className="col-span-3">
                <label className="text-xs text-gray-500 mb-1 block">Group Name *</label>
                <input type="text" required maxLength={60} value={importName} onChange={e => setImportName(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" placeholder="e.g. Trail System" />
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">Color</label>
                <div className="flex items-center gap-2">
                  <input type="color" value={importColor} onChange={e => setImportColor(e.target.value)} className="w-10 h-10 rounded-lg border border-gray-200 cursor-pointer" />
                  <input type="text" value={importColor} onChange={e => setImportColor(e.target.value)} className="w-full px-2 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none text-xs font-mono" />
                </div>
              </div>
            </div>
            <div>
              <label className="text-xs text-gray-500 mb-1 block">Description</label>
              <input type="text" maxLength={200} value={importDesc} onChange={e => setImportDesc(e.target.value)}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" placeholder="Optional description" />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs text-gray-500">GeoJSON Data *</label>
                <label className="text-xs text-teal-600 hover:text-teal-700 cursor-pointer font-medium flex items-center gap-1">
                  <Upload size={12} /> Upload .geojson
                  <input type="file" accept=".json,.geojson" onChange={handleImportFile} className="hidden" />
                </label>
              </div>
              <textarea value={importJson} onChange={e => setImportJson(e.target.value)} rows={8}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none font-mono text-xs"
                placeholder='Paste exported GeoJSON here or upload a file...' />
            </div>
            {preview && (
              <div className="bg-emerald-50 rounded-xl p-4">
                <p className="text-sm text-emerald-700 font-semibold">{preview.count} features detected</p>
                <div className="mt-2 space-y-1">
                  {preview.items.map((it, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs text-emerald-600">
                      <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: it.stroke }} />
                      <span className="flex-1 truncate">{it.title}</span>
                      <span className="text-emerald-400">{it.type}</span>
                    </div>
                  ))}
                  {preview.count > 10 && <p className="text-xs text-emerald-400 mt-1">and {preview.count - 10} more…</p>}
                </div>
              </div>
            )}
            {importError && <p className="text-red-500 text-sm bg-red-50 px-4 py-2 rounded-lg">{importError}</p>}
            <div className="flex gap-3">
              <button type="button" onClick={() => { setShowImportModal(false); setImportError(''); }} className="flex-1 py-3 border border-gray-200 rounded-xl hover:bg-gray-50">Cancel</button>
              <button type="submit" className="flex-1 bg-teal-500 text-white py-3 rounded-xl font-semibold hover:bg-teal-600">Import Overlay</button>
            </div>
          </form>
        </div>
      </div>
    );
  };

  // ── Pages ─────────────────────────────────────────────────────────────
  // ★ HomePage — map section updated with OverlayPanel
  const HomePage = () => (
    <div className="space-y-6">
      <div className="bg-gradient-to-r from-teal-600 via-cyan-600 to-emerald-600 text-white rounded-2xl p-8 text-center">
        <Droplets size={40} className="mx-auto mb-3 opacity-80" />
        <h1 className="text-3xl font-bold mb-2">Creek & Watershed Clean-Up</h1>
        <p className="text-teal-100">Protecting our local waterways together</p>
      </div>

      <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
        <h2 className="text-xl font-bold text-gray-800 mb-3 flex items-center gap-2">
          <Leaf className="text-emerald-600" size={24} /> Our Mission
        </h2>
        <p className="text-gray-600 leading-relaxed">
          We are a community of volunteers dedicated to protecting and restoring our local
          creeks and watersheds. Through regular clean-ups, native planting, and education,
          we keep our waterways healthy for wildlife and future generations.
        </p>
      </div>

      <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
        <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2 mb-3">
          <MapPin className="text-teal-600" size={24} />Service Area
        </h2>
        <div className="relative mx-auto w-full max-w-[640px] aspect-square">
          <MapView center={[30.244, -97.712]} zoom={14} height="100%"
            overlayGroups={overlayGroups} visibleGroupIds={effectiveVisibleIds} />
          <OverlayPanel groups={overlayGroups} visibleIds={effectiveVisibleIds} onToggle={toggleOverlayGroup} />
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
          <h2 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2"><Users className="text-teal-600" size={24} />Volunteer</h2>
          {submitted
            ? <div className="bg-emerald-50 text-emerald-700 p-4 rounded-xl flex items-center gap-2"><Check size={20} />Thanks for signing up!</div>
            : <form onSubmit={handleSignup} className="space-y-3">
              <input type="text" placeholder="Name" required maxLength={LIMITS.name} value={form.name} onChange={e => { setSignupError(''); setForm({ ...form, name: e.target.value }); }} className="w-full px-4 py-2 rounded-lg border border-gray-200 focus:border-teal-500 outline-none" />
              <input type="email" placeholder="Email" required value={form.email} onChange={e => { setSignupError(''); setForm({ ...form, email: e.target.value }); }} className="w-full px-4 py-2 rounded-lg border border-gray-200 focus:border-teal-500 outline-none" />
              <input type="tel" placeholder="Phone (optional)" maxLength={LIMITS.phone} value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} className="w-full px-4 py-2 rounded-lg border border-gray-200 focus:border-teal-500 outline-none" />
              {signupError && <p className="text-red-500 text-sm bg-red-50 px-3 py-2 rounded-lg">{signupError}</p>}
              <button type="submit" className="w-full bg-teal-500 text-white py-2 rounded-lg font-medium hover:bg-teal-600">Sign Up</button>
            </form>}
        </div>
        <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
          <h2 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2"><Mail className="text-emerald-600" size={24} />Newsletter</h2>
          {mailSubmitted
            ? <div className="bg-emerald-50 text-emerald-700 p-4 rounded-xl flex items-center gap-2"><Check size={20} />Subscribed!</div>
            : <form onSubmit={handleMailingList} className="space-y-3">
              <input type="email" placeholder="Email" required value={mailForm} onChange={e => setMailForm(e.target.value)} className="w-full px-4 py-2 rounded-lg border border-gray-200 focus:border-emerald-500 outline-none" />
              <button type="submit" className="w-full bg-emerald-500 text-white py-2 rounded-lg font-medium hover:bg-emerald-600">Subscribe</button>
            </form>}
        </div>
      </div>

      <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
        <h2 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2"><HelpCircle className="text-teal-600" size={24} />FAQ</h2>
        <div className="space-y-2">{faqs.map((f, i) => (
          <div key={i} className="border border-gray-100 rounded-xl">
            <button onClick={() => setOpenFaq(openFaq === i ? null : i)} className="w-full px-4 py-3 flex justify-between items-center hover:bg-gray-50">
              <span className="font-medium text-gray-700">{f.q}</span>
              <ChevronDown size={18} className={`text-gray-400 transition ${openFaq === i ? 'rotate-180' : ''}`} />
            </button>
            {openFaq === i && <div className="px-4 py-3 bg-gray-50 text-gray-600 border-t">{f.a}</div>}
          </div>
        ))}</div>
      </div>
    </div>
  );

  const CalendarPage = () => (
    <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
      <h2 className="text-2xl font-bold text-gray-800 flex items-center gap-2 mb-6"><Calendar className="text-teal-600" />Events</h2>
      {events.length === 0
        ? <p className="text-gray-400 text-center py-12">No upcoming events.</p>
        : <div className="space-y-4">{events.map(evt => (
          <div key={evt.id} className="border border-gray-100 rounded-xl p-4 hover:border-teal-200 flex items-center gap-4">
            <div className="bg-gradient-to-br from-teal-500 to-cyan-500 text-white rounded-xl p-3 text-center min-w-14">
              <div className="text-xs">{new Date(evt.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short' })}</div>
              <div className="text-xl font-bold">{new Date(evt.date + 'T12:00:00').getDate()}</div>
            </div>
            <div className="flex-1">
              <h3 className="font-semibold text-gray-800">{evt.title}</h3>
              <p className="text-gray-500 text-sm flex items-center gap-1"><MapPin size={12} />{evt.location} • {evt.time}</p>
              {evt.description && <p className="text-gray-400 text-sm mt-1">{evt.description}</p>}
            </div>
            {evt.lat && <button onClick={() => setSelectedEventMap(evt)} className="px-3 py-2 text-teal-600 hover:bg-teal-50 rounded-lg"><MapPin size={16} /></button>}
            <button onClick={() => toggleRsvp(evt.id)} className={`px-4 py-2 rounded-lg text-sm font-medium ${isRsvped(evt.id) ? 'bg-emerald-500 text-white' : 'bg-teal-100 text-teal-700 hover:bg-teal-200'}`}>
              {isRsvped(evt.id) ? 'Going!' : 'RSVP'}
            </button>
          </div>
        ))}</div>}
    </div>
  );

  const ForumPage = () => {
    const approved = forumPosts.filter(p => p.status === 'approved');
    return (
      <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
        {selectedPost ? (
          <div>
            <button onClick={() => setSelectedPost(null)} className="flex items-center gap-2 text-teal-600 hover:text-teal-700 mb-4"><ArrowLeft size={18} />Back</button>
            <div className="border-b pb-4 mb-4">
              <h2 className="text-2xl font-bold text-gray-800 mb-2">{selectedPost.title}</h2>
              <div className="flex items-center gap-4 text-sm text-gray-500 flex-wrap">
                <span className="flex items-center gap-1"><User size={14} />{selectedPost.author}</span>
                <span>{selectedPost.date}</span>
                <VoteButtons postId={selectedPost.id} upvotes={selectedPost.upvotes} downvotes={selectedPost.downvotes} />
                {currentUser && currentUser.id !== selectedPost.authorId && <button onClick={() => flagPost(selectedPost.id)} className="text-xs text-gray-400 hover:text-red-500 flex items-center gap-1"><Flag size={12} />Flag</button>}
              </div>
            </div>
            <p className="text-gray-700 mb-6">{selectedPost.content}</p>
            <h3 className="font-semibold text-gray-800 mb-4">{(selectedPost.replies || []).length} Replies</h3>
            <div className="space-y-4 mb-6">{(selectedPost.replies || []).map(r => (
              <div key={r.id} className="flex gap-3">
                <div className="w-10 h-10 rounded-full bg-teal-100 flex items-center justify-center text-teal-600"><User size={18} /></div>
                <div className="flex-1 bg-gray-50 rounded-xl p-4">
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-2"><span className="font-medium text-gray-800">{r.author}</span><span className="text-xs text-gray-400">{r.date}</span></div>
                    <div className="flex items-center gap-2">
                      <VoteButtons postId={selectedPost.id} replyId={r.id} upvotes={r.upvotes} downvotes={r.downvotes} />
                      {currentUser && currentUser.id !== r.authorId && <button onClick={() => flagReply(selectedPost.id, r.id)} className="text-xs text-gray-400 hover:text-red-500"><Flag size={12} /></button>}
                    </div>
                  </div>
                  <p className="text-gray-600">{r.text}</p>
                </div>
              </div>
            ))}</div>
            {currentUser
              ? <div className="flex gap-3">
                <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600"><User size={18} /></div>
                <div className="flex-1 flex flex-col gap-2">
                  {postError && <p className="text-red-500 text-sm bg-red-50 px-3 py-2 rounded-lg">{postError}</p>}
                  <div className="flex gap-2">
                    <input type="text" placeholder="Write a reply..." maxLength={LIMITS.replyText} value={replyText}
                      onChange={e => { setPostError(''); setReplyText(e.target.value); }}
                      onKeyDown={e => e.key === 'Enter' && !e.shiftKey && handleReply(selectedPost.id)}
                      className="flex-1 px-4 py-2 border rounded-xl focus:border-teal-500 outline-none" />
                    <button onClick={() => handleReply(selectedPost.id)} className="px-4 py-2 bg-teal-500 text-white rounded-xl hover:bg-teal-600"><Send size={18} /></button>
                  </div>
                </div>
              </div>
              : <button onClick={() => setShowAuthModal(true)} className="w-full py-3 border-2 border-dashed rounded-xl text-gray-500 hover:border-teal-300">Sign in to reply</button>}
          </div>
        ) : (
          <div>
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-bold text-gray-800 flex items-center gap-2"><MessageSquare className="text-teal-600" />Forum</h2>
              <button onClick={() => currentUser ? setShowNewPostModal(true) : setShowAuthModal(true)} className="flex items-center gap-2 px-4 py-2 bg-teal-500 text-white rounded-lg text-sm font-medium hover:bg-teal-600"><Plus size={18} />New Post</button>
            </div>
            {currentUser && <div className="mb-4 p-3 bg-emerald-50 text-emerald-700 rounded-lg text-sm">Signed in as <strong>{currentUser.name}</strong></div>}
            {approved.length === 0
              ? <p className="text-gray-400 text-center py-12">No posts yet — be the first!</p>
              : <div className="space-y-3">{approved.map(p => (
                <div key={p.id} onClick={() => setSelectedPost(p)} className="p-4 border border-gray-100 rounded-xl hover:border-teal-200 hover:bg-teal-50/30 cursor-pointer">
                  <div className="flex justify-between items-start">
                    <div><h3 className="font-semibold text-gray-800 mb-1">{p.title}</h3>
                      <div className="flex items-center gap-4 text-sm text-gray-500"><span className="flex items-center gap-1"><User size={14} />{p.author}</span><span>{(p.replies || []).length} replies</span></div>
                    </div>
                    <VoteButtons postId={p.id} upvotes={p.upvotes} downvotes={p.downvotes} />
                  </div>
                </div>
              ))}</div>}
          </div>
        )}
      </div>
    );
  };

  const DocumentsPage = () => (
    <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
      <h2 className="text-2xl font-bold text-gray-800 mb-4 flex items-center gap-2"><FileText className="text-teal-600" />Documents</h2>
      {publicDocs.length === 0
        ? <p className="text-gray-400 text-center py-12">No documents posted yet.</p>
        : <div className="grid sm:grid-cols-2 gap-4">{publicDocs.map(d => (
          <button key={d.id} onClick={() => setViewingDoc(d)}  
               className="text-left flex gap-3 p-4 border border-gray-100 rounded-xl hover:border-teal-200">
              {d.thumbnailUrl
                ? <img src={d.thumbnailUrl} alt="" className="w-20 h-20 object-cover rounded-lg flex-shrink-0" />
                : <div className="w-20 h-20 rounded-lg bg-red-50 flex items-center justify-center text-red-500 flex-shrink-0"><FileText size={28} /></div>}
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="bg-red-100 text-red-600 px-2 py-0.5 rounded text-xs">{d.type}</span>
                  <span className="font-medium text-gray-800 truncate">{d.title || d.name}</span>
                </div>
                {d.notes && <p className="text-sm text-gray-500 line-clamp-3">{d.notes}</p>}
                <span className="text-xs text-gray-400">{d.size}</span>
              </div>
            </button>
          ))}</div>}
    </div>
  );

  const ProfilePage = () => {
    if (!currentUser) return null;
    const myComments = getAllUserComments(currentUser.id);
    const myRsvps = rsvps.filter(r => r.userId === currentUser.id);
    return (
      <div className="space-y-6">
        <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
          <div className="flex items-center gap-4 mb-6">
            <div className="w-16 h-16 rounded-full bg-teal-100 flex items-center justify-center text-teal-600"><User size={32} /></div>
            <div><h2 className="text-2xl font-bold text-gray-800">{currentUser.name}</h2><p className="text-gray-500">{currentUser.email}</p>
              {isAdmin && <span className="inline-flex items-center gap-1 text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full mt-1"><Shield size={10} />Admin</span>}</div>
            <button onClick={handleSignOut} className="ml-auto flex items-center gap-2 px-4 py-2 text-gray-500 hover:bg-gray-100 rounded-xl text-sm"><LogOut size={16} />Sign Out</button>
          </div>
          <div className="grid grid-cols-3 gap-4 text-center">
            <div className="bg-gray-50 rounded-xl p-4"><div className="text-2xl font-bold text-teal-600">{myComments.length}</div><div className="text-sm text-gray-500">Comments</div></div>
            <div className="bg-gray-50 rounded-xl p-4"><div className="text-2xl font-bold text-emerald-600">{myRsvps.length}</div><div className="text-sm text-gray-500">RSVPs</div></div>
            <div className="bg-gray-50 rounded-xl p-4"><div className="text-2xl font-bold text-cyan-600">{userDocs.length}</div><div className="text-sm text-gray-500">Documents</div></div>
          </div>
        </div>
        <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
          <h3 className="text-xl font-bold text-gray-800 mb-4">My Comments</h3>
          {myComments.length === 0 ? <p className="text-gray-400 text-center py-8">No comments yet</p>
            : <div className="space-y-3">{myComments.map((c, i) => (
              <div key={i} className="p-4 border border-gray-100 rounded-xl">
                <div className="flex items-center gap-2 text-sm text-gray-500 mb-2">
                  {c.type === 'post' ? <span className="bg-teal-100 text-teal-700 px-2 py-0.5 rounded text-xs">Post</span> : <span className="bg-gray-100 text-gray-600 px-2 py-0.5 rounded text-xs">Reply to "{c.postTitle}"</span>}
                  <span>{c.date}</span>
                  <div className="ml-auto flex items-center gap-2"><ThumbsUp size={12} className="text-emerald-500" />{c.upvotes || 0}<ThumbsDown size={12} className="text-red-400 ml-1" />{c.downvotes || 0}</div>
                </div>
                <p className="text-gray-700">{c.type === 'post' ? c.content : c.text}</p>
              </div>
            ))}</div>}
        </div>
      
        <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
          <h3 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2">
            <Upload className="text-emerald-600" size={20} />Upload a Document
          </h3>
          <form onSubmit={handleDocumentUpload} className="space-y-3">
            <input type="text" placeholder="Title" maxLength={LIMITS.name} value={uploadForm.title}
              onChange={e => { setUploadError(''); setUploadForm({ ...uploadForm, title: e.target.value }); }}
              className="w-full px-4 py-2 rounded-lg border border-gray-200 focus:border-emerald-500 outline-none" />
            <textarea placeholder="Notes / description (optional)" maxLength={LIMITS.comment} rows={3} value={uploadForm.notes}
              onChange={e => { setUploadError(''); setUploadForm({ ...uploadForm, notes: e.target.value }); }}
              className="w-full px-4 py-2 rounded-lg border border-gray-200 focus:border-emerald-500 outline-none" />
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-sm text-gray-600">
                <input type="radio" name="vis" checked={uploadForm.visibility === 'private'}
                  onChange={() => setUploadForm({ ...uploadForm, visibility: 'private' })} /> Private
              </label>
              <label className="flex items-center gap-2 text-sm text-gray-600">
                <input type="radio" name="vis" checked={uploadForm.visibility === 'public'}
                  onChange={() => setUploadForm({ ...uploadForm, visibility: 'public' })} /> Public (request listing)
              </label>
            </div>
            <input type="file" accept=".pdf,.jpg,.jpeg,.png"
              onChange={e => { setUploadError(''); setUploadForm({ ...uploadForm, file: e.target.files[0] || null }); }}
              className="block w-full text-sm text-gray-500 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100" />
            {uploadError && <p className="text-red-500 text-sm bg-red-50 px-4 py-2 rounded-lg">{uploadError}</p>}
            <button type="submit" disabled={uploadLoading}
              className={`w-full py-2 rounded-lg font-medium text-white ${uploadLoading ? 'bg-gray-300' : 'bg-emerald-500 hover:bg-emerald-600'}`}>
              {uploadLoading ? <span className="flex items-center justify-center gap-2"><Loader size={16} className="animate-spin" />Uploading…</span> : 'Upload'}
            </button>
          </form>
        </div>

        {/* "My Documents" list card stays below, now showing thumbnails */}
        <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
          <h3 className="text-xl font-bold text-gray-800 mb-4">My Documents</h3>
          {userDocs.length > 0
            ? <div className="grid sm:grid-cols-2 gap-3">{userDocs.map(d => (
                <div key={d.id} className="flex gap-3 p-3 border border-emerald-100 bg-emerald-50/30 rounded-xl">
                  {d.thumbnailUrl
                    ? <img src={d.thumbnailUrl} alt="" className="w-16 h-16 object-cover rounded-lg flex-shrink-0" />
                    : <div className="w-16 h-16 rounded-lg bg-emerald-100 flex items-center justify-center text-emerald-500 flex-shrink-0"><FileText size={24} /></div>}
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-gray-800 truncate">{d.title || d.name}</p>
                    {d.notes && <p className="text-xs text-gray-500 line-clamp-2">{d.notes}</p>}
                    <div className="flex items-center gap-2 mt-1">
                      <span className={`px-2 py-0.5 rounded text-xs ${d.status === 'approved' ? 'bg-emerald-100 text-emerald-700' : d.status === 'rejected' ? 'bg-red-100 text-red-700' : 'bg-orange-100 text-orange-700'}`}>{d.status}</span>
                      <span className="text-xs text-gray-400">{d.visibility}</span>
                      {d.published && <span className="text-xs text-teal-600">• listed</span>}
                    </div>
                  </div>
                </div>
              ))}</div>
            : <div className="text-center py-8 border-2 border-dashed rounded-xl text-gray-400">No uploads yet</div>}
        </div>
      </div>
    );
  };

  const PrivacyPage = () => (
    <div className="bg-white rounded-2xl p-8 shadow-sm border border-gray-100 max-w-3xl mx-auto">
      <button onClick={() => setPage('home')} className="flex items-center gap-2 text-teal-600 hover:text-teal-700 mb-4"><ArrowLeft size={18} />Back</button>
      <h1 className="text-2xl font-bold text-gray-800 mb-4">Privacy Policy</h1>
      <div className="prose text-gray-600 space-y-3 text-sm leading-relaxed">
        <p>We collect the information you provide when you volunteer, subscribe, or create an account (name, email, and any documents you upload).</p>
        <p>We use this data only to coordinate volunteer activities and communicate with you. We do not sell your data.</p>
        <p>Contact us to request deletion of your account or data.</p>
        {/* TODO: replace with your group's reviewed policy */}
      </div>
    </div>
  );

  const CookiePage = () => (
    <div className="bg-white rounded-2xl p-8 shadow-sm border border-gray-100 max-w-3xl mx-auto">
      <button onClick={() => setPage('home')} className="flex items-center gap-2 text-teal-600 hover:text-teal-700 mb-4"><ArrowLeft size={18} />Back</button>
      <h1 className="text-2xl font-bold text-gray-800 mb-4">Cookie Policy</h1>
      <div className="text-gray-600 space-y-3 text-sm leading-relaxed">
        <p>We use cookies for authentication (keeping you signed in), security (Firebase App Check / reCAPTCHA), and anonymous usage analytics.</p>
        <p>You can block cookies in your browser, though some features (like signing in) may stop working.</p>
        {/* TODO: replace with your group's reviewed policy */}
      </div>
    </div>
  );

  const PlantsPage = () => (
    <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
      <h2 className="text-2xl font-bold text-gray-800 mb-4 flex items-center gap-2"><Leaf className="text-emerald-600" />Plant ID Guide</h2>
      <p className="text-gray-600 mb-6">Learn to identify native and invasive species.</p>
      <div className="grid md:grid-cols-2 gap-4">
        <div className="p-4 border border-emerald-200 rounded-xl bg-emerald-50"><h3 className="font-semibold text-emerald-800 mb-2">🌿 Native</h3><p className="text-emerald-700 text-sm">Willows, sedges, rushes supporting local wildlife.</p></div>
        <div className="p-4 border border-orange-200 rounded-xl bg-orange-50"><h3 className="font-semibold text-orange-800 mb-2">⚠️ Invasive</h3><p className="text-orange-700 text-sm">Knotweed, loosestrife crowding out native plants.</p></div>
      </div>
    </div>
  );

  // ── User Layout ───────────────────────────────────────────────────────
  const UserView = () => (
    <div className="min-h-screen bg-gradient-to-br from-teal-50 via-cyan-50 to-emerald-50 flex">
      <button
        onClick={() => setSidebarOpen(!sidebarOpen)}
        className={`fixed top-4 ${sidebarOpen ? 'left-52' : 'left-4'} z-[2000] bg-teal-600 hover:bg-teal-700 text-white p-2.5 rounded-xl shadow-lg transition-all duration-300 flex items-center gap-2`}
      >
        {sidebarOpen ? <PanelLeftClose size={20} /> : <><PanelLeft size={20} /><span className="text-sm pr-1">Menu</span></>}
      </button>

      <div className={`${sidebarOpen ? 'w-64' : 'w-0'} bg-white border-r flex flex-col transition-all duration-300 overflow-hidden`}>
        <div className="flex items-center gap-2 p-4 pt-6 mb-4">
          <Droplets className="text-teal-600" size={28} />
          <span className="font-bold text-gray-800 whitespace-nowrap">WatershedCrew</span>
        </div>
        <nav className="space-y-1 flex-1 px-4">
          {navItems.map(n => (
            <button
              key={n.id}
              onClick={() => { setPage(n.id); setSelectedPost(null); }}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left whitespace-nowrap ${page === n.id ? 'bg-teal-100 text-teal-700' : 'text-gray-600 hover:bg-gray-100'}`}
            >
              <n.icon size={20} />{n.label}
            </button>
          ))}
        </nav>
        {/* sign-in / profile block intentionally removed — now in the account dropdown */}
      </div>

      <div className="flex-1 p-8 overflow-auto">
        <div className={`transition-all ${sidebarOpen ? '' : 'ml-16'}`}>
          {page === 'home' && HomePage()}
          {page === 'calendar' && CalendarPage()}
          {page === 'forum' && ForumPage()}
          {page === 'documents' && DocumentsPage()}
          {page === 'plants' && PlantsPage()}
          {page === 'profile' && ProfilePage()}
          {page === 'privacy' && PrivacyPage()}
          {page === 'cookies' && CookiePage()}
          {viewingDoc && <DocumentViewer doc={viewingDoc} onClose={() => setViewingDoc(null)} />}
          {/* ── Footer ── */}
          <footer className="mt-10 pt-6 border-t border-gray-200 text-center text-sm text-gray-400">
            <div className="flex items-center justify-center gap-4">
              <button onClick={() => { setPage('privacy'); setSelectedPost(null); }} className="hover:text-teal-600">Privacy Policy</button>
              <span>•</span>
              <button onClick={() => { setPage('cookies'); setSelectedPost(null); }} className="hover:text-teal-600">Cookie Policy</button>
            </div>
            <p className="mt-2">© {new Date().getFullYear()} WatershedCrew</p>
          </footer>
        </div>
      </div>
      {showAuthModal && AuthModal()}
      {showRsvpModal && RsvpModal()}
      {selectedEventMap && EventMapModal()}
      {showNewPostModal && NewPostModal()}
    </div>
  );

  // ── Admin Pages ───────────────────────────────────────────────────────
   const AdminVolunteers = () => (
    <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
      <div className="px-6 py-4 border-b flex items-center gap-3"><Users className="text-teal-600" /><h2 className="text-xl font-bold text-gray-800">Volunteers ({volunteers.length})</h2></div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-gray-50 text-gray-600 text-sm"><tr><th className="px-6 py-3 text-left">Name</th><th className="px-6 py-3 text-left">Email</th><th className="px-6 py-3 text-left">Phone</th><th className="px-6 py-3 text-left">Joined</th><th className="px-6 py-3 text-right">Actions</th></tr></thead>
          <tbody className="divide-y">{volunteers.map(u => (
            <tr
              key={u.id}
              onClick={() => editingId !== u.id && openProfileForVolunteer(u)}
              className={`hover:bg-gray-50 ${editingId !== u.id ? 'cursor-pointer' : ''}`}
            >
              {editingId === u.id ? (<>
                <td className="px-6 py-3"><input value={editForm.name||''} onChange={e=>setEditForm({...editForm,name:e.target.value})} className="border rounded px-2 py-1 w-full"/></td>
                <td className="px-6 py-3"><input value={editForm.email||''} onChange={e=>setEditForm({...editForm,email:e.target.value})} className="border rounded px-2 py-1 w-full"/></td>
                <td className="px-6 py-3"><input value={editForm.phone||''} onChange={e=>setEditForm({...editForm,phone:e.target.value})} className="border rounded px-2 py-1 w-full"/></td>
                <td className="px-6 py-3 text-gray-500 text-sm">{u.joinDate?.toDate?.()?.toLocaleDateString()||'—'}</td>
                <td className="px-6 py-3 text-right space-x-2">
                  <button onClick={saveEdit} className="text-emerald-600 hover:bg-emerald-50 p-2 rounded-lg"><Check size={18}/></button>
                  <button onClick={()=>setEditingId(null)} className="text-gray-400 hover:bg-gray-100 p-2 rounded-lg"><X size={18}/></button>
                </td>
              </>) : (<>
                <td className="px-6 py-3 font-medium text-gray-800">{u.name}</td>
                <td className="px-6 py-3 text-gray-600">{u.email}</td>
                <td className="px-6 py-3 text-gray-600">{u.phone||'—'}</td>
                <td className="px-6 py-3 text-gray-500 text-sm">{u.joinDate?.toDate?.()?.toLocaleDateString()||'—'}</td>
                <td className="px-6 py-3 text-right space-x-2" onClick={e => e.stopPropagation()}>
                  <button onClick={()=>startEdit(u)} className="text-teal-600 hover:bg-teal-50 p-2 rounded-lg">
                    <Edit2 size={18}/>
                  </button>
                  <button onClick={()=>deleteVolunteer(u.id)} className="text-red-500 hover:bg-red-50 p-2 rounded-lg">
                    <Trash2 size={18}/>
                  </button>
                </td>
              </>)}
            </tr>
          ))}</tbody>
        </table>
        {volunteers.length===0 && <p className="text-gray-400 text-center py-12">No volunteers yet.</p>}
      </div>
    </div>
  );
  
  const AdminEvents = () => (
    <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
      <div className="px-6 py-4 border-b flex items-center justify-between">
        <div className="flex items-center gap-3"><Calendar className="text-teal-600" /><h2 className="text-xl font-bold text-gray-800">Events</h2></div>
        <button onClick={openNewEvent} className="flex items-center gap-2 px-4 py-2 bg-teal-500 text-white rounded-lg text-sm hover:bg-teal-600"><Plus size={18} />New Event</button>
      </div>
      <div className="p-6 space-y-4">{events.map(e=>(
        <div key={e.id} className="border rounded-xl p-4 hover:border-teal-200 flex items-start justify-between">
          <div className="flex gap-4">
            <div className="bg-gradient-to-br from-teal-500 to-cyan-500 text-white rounded-xl p-3 text-center min-w-14">
              <div className="text-xs">{new Date(e.date+'T12:00:00').toLocaleDateString('en-US',{month:'short'})}</div>
              <div className="text-xl font-bold">{new Date(e.date+'T12:00:00').getDate()}</div>
            </div>
            <div><h3 className="font-semibold text-gray-800">{e.title}</h3><p className="text-gray-500 text-sm">{e.location} • {e.time}</p>{e.description&&<p className="text-gray-400 text-sm">{e.description}</p>}</div>
          </div>
          <div className="flex gap-2">
            <button onClick={()=>openEditEvent(e)} className="text-teal-600 hover:bg-teal-50 p-2 rounded-lg"><Edit2 size={18}/></button>
            <button onClick={()=>deleteEvent(e.id)} className="text-red-500 hover:bg-red-50 p-2 rounded-lg"><Trash2 size={18}/></button>
          </div>
        </div>
      ))}
      {events.length===0 && <p className="text-gray-400 text-center py-8">No events yet.</p>}
      </div>
    </div>
  );

  // ★ Admin Overlays — new section
  const AdminOverlays = () => (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
        <div className="px-6 py-4 border-b flex items-center justify-between">
          <div className="flex items-center gap-3"><Layers className="text-teal-600" /><h2 className="text-xl font-bold text-gray-800">Map Overlays ({overlayGroups.length})</h2></div>
          <button onClick={() => setShowImportModal(true)} className="flex items-center gap-2 px-4 py-2 bg-teal-500 text-white rounded-lg text-sm hover:bg-teal-600"><Upload size={18} />Import GeoJSON</button>
        </div>
        <div className="px-6 py-3 bg-slate-50 border-b text-sm text-gray-500">
          Use the <strong>Overlay Builder</strong> to design map overlays, export as GeoJSON, then import here. Users can toggle overlay groups on and off from the map.
        </div>

        {/* Preview map */}
        {overlayGroups.length > 0 && (
          <div className="px-6 pt-4">
            <div className="relative">
              <MapView center={[30.244, -97.712]} zoom={14} height="250px"
                overlayGroups={overlayGroups} visibleGroupIds={effectiveVisibleIds} />
              <OverlayPanel groups={overlayGroups} visibleIds={effectiveVisibleIds} onToggle={toggleOverlayGroup} />
            </div>
          </div>
        )}

        <div className="p-6 space-y-4">
          {overlayGroups.map(g => {
            const legendItems = g.geojson?.context?.legend?.items || [];
            return (
              <div key={g.id} className="border rounded-xl p-4 hover:border-teal-200">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <span className="w-5 h-5 rounded-md border border-white shadow-sm" style={{ backgroundColor: g.color || '#3366ff' }} />
                    <div>
                      <h3 className="font-semibold text-gray-800">{g.name}</h3>
                      {g.description && <p className="text-gray-500 text-sm">{g.description}</p>}
                      <p className="text-gray-400 text-xs mt-1">
                        {g.geojson?.features?.length || 0} features • Added {g.createdAt?.toDate?.()?.toLocaleDateString() || '—'}
                      </p>
                    </div>
                  </div>
                  <button onClick={() => deleteOverlayGroup(g.id)} className="text-red-500 hover:bg-red-50 p-2 rounded-lg"><Trash2 size={18} /></button>
                </div>
                {legendItems.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
                    {legendItems.map((it, i) => (
                      <div key={i} className="flex items-center gap-1.5 text-xs text-gray-500">
                        <span className="w-3.5 h-2 rounded-sm"
                          style={{ backgroundColor: it.fill || 'transparent', border: `1.5px solid ${it.stroke || '#999'}` }} />
                        {it.title}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {overlayGroups.length === 0 && (
            <div className="text-center py-12 border-2 border-dashed rounded-xl">
              <Layers size={40} className="mx-auto text-gray-300 mb-3" />
              <p className="text-gray-400">No overlay groups yet.</p>
              <p className="text-gray-400 text-sm mt-1">Import GeoJSON from the Overlay Builder to get started.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  const AdminDocuments = () => {
    const pending = allUserDocs.filter(d => d.status === 'pending');
    return (
      <div className="space-y-6">
        {pending.length > 0 && (
          <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
            <div className="px-6 py-4 border-b bg-orange-50 flex items-center gap-3"><AlertTriangle className="text-orange-500" /><h2 className="text-xl font-bold text-orange-800">Pending Review ({pending.length})</h2></div>
            <div className="p-4 space-y-3">{pending.map(d=>(
              <div key={d.id} className="flex items-center justify-between p-4 border border-orange-200 bg-orange-50/50 rounded-xl">
                <div className="flex items-center gap-4"><div><p className="font-medium text-gray-800">{d.userName}</p><p className="text-gray-500 text-sm">{d.userEmail}</p></div><div className="flex items-center gap-2"><span className="bg-red-100 text-red-600 px-2 py-0.5 rounded text-xs">{d.type}</span><span className="text-gray-700">{d.name}</span></div></div>
                <div className="flex gap-2">{d.storageUrl&&<a href={d.storageUrl} target="_blank" rel="noreferrer" className="text-teal-600 hover:bg-teal-50 p-2 rounded-lg"><Eye size={18}/></a>}<button onClick={()=>approveDoc(d.id)} className="text-emerald-600 hover:bg-emerald-50 p-2 rounded-lg"><CheckCircle size={18}/></button><button onClick={()=>rejectDoc(d.id)} className="text-red-500 hover:bg-red-50 p-2 rounded-lg"><XCircle size={18}/></button></div>
              </div>
            ))}</div>
          </div>
        )}
        <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
          <div className="px-6 py-4 border-b flex items-center gap-3"><Upload className="text-emerald-600" /><h2 className="text-xl font-bold text-gray-800">Upload Document</h2></div>
          <form onSubmit={handleAdminUpload} className="p-6 space-y-3">
            <div className="grid md:grid-cols-2 gap-3">
              <input type="text" placeholder="Title" maxLength={LIMITS.name} value={adminUploadForm.title}
                onChange={e => { setAdminUploadError(''); setAdminUploadForm({ ...adminUploadForm, title: e.target.value }); }}
                className="w-full px-4 py-2 rounded-lg border border-gray-200 focus:border-emerald-500 outline-none" />
              <input type="file" accept=".pdf,.jpg,.jpeg,.png"
                onChange={e => { setAdminUploadError(''); setAdminUploadForm({ ...adminUploadForm, file: e.target.files[0] || null }); }}
                className="block w-full text-sm text-gray-500 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100" />
            </div>
            <textarea placeholder="Notes / description (optional)" maxLength={LIMITS.comment} rows={2} value={adminUploadForm.notes}
              onChange={e => { setAdminUploadError(''); setAdminUploadForm({ ...adminUploadForm, notes: e.target.value }); }}
              className="w-full px-4 py-2 rounded-lg border border-gray-200 focus:border-emerald-500 outline-none" />
            <label className="flex items-center gap-2 text-sm text-gray-600">
              <input type="checkbox" checked={adminUploadForm.publish}
                onChange={e => setAdminUploadForm({ ...adminUploadForm, publish: e.target.checked })} />
              Publish to public Documents tab immediately
            </label>
            {adminUploadError && <p className="text-red-500 text-sm bg-red-50 px-4 py-2 rounded-lg">{adminUploadError}</p>}
            <button type="submit" disabled={adminUploadLoading}
              className={`px-6 py-2 rounded-lg font-medium text-white ${adminUploadLoading ? 'bg-gray-300' : 'bg-emerald-500 hover:bg-emerald-600'}`}>
              {adminUploadLoading ? <span className="flex items-center gap-2"><Loader size={16} className="animate-spin" />Uploading…</span> : 'Upload'}
            </button>
          </form>
        </div>
        <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
          <div className="px-6 py-4 border-b flex items-center gap-3"><FileText className="text-teal-600" /><h2 className="text-xl font-bold text-gray-800">All Uploads ({allUserDocs.length})</h2></div>
          <table className="w-full"><thead className="bg-gray-50 text-gray-600 text-sm"><tr><th className="px-6 py-3 text-left">User</th><th className="px-6 py-3 text-left">Document</th><th className="px-6 py-3 text-left">Status</th><th className="px-6 py-3 text-right">Actions</th></tr></thead>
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
                <button onClick={() => setViewingDoc(d)}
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
                <button onClick={() => deleteDocRecord(d)} className="text-red-500 hover:bg-red-50 p-2 rounded-lg">
                  <Trash2 size={16}/>
                </button>
              </td>
            </tr>  
          ))}</tbody></table>
          {allUserDocs.length===0 && <p className="text-gray-400 text-center py-8">No uploads yet.</p>}
        </div>
      </div>
    );
  };

  const AdminForum = () => {
    const flaggedPosts = forumPosts.filter(p => p.flagged || p.status === 'pending');
    const flaggedReplies = forumPosts.flatMap(p => (p.replies || []).filter(r => r.flagged).map(r => ({ ...r, postId: p.id, postTitle: p.title })));
    const allAuthors = [...new Map(forumPosts.flatMap(p => [{ id: p.authorId, name: p.author }, ...(p.replies || []).map(r => ({ id: r.authorId, name: r.author }))]).map(a => [a.id, a])).values()];

    if (adminViewUser) {
      const userComments = getAllUserComments(adminViewUser.id);
      return (
        <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
          <div className="px-6 py-4 border-b flex items-center gap-3">
            <button onClick={()=>setAdminViewUser(null)} className="text-teal-600 hover:bg-teal-50 p-2 rounded-lg"><ArrowLeft size={18}/></button>
            <User className="text-teal-600"/><h2 className="text-xl font-bold text-gray-800">{adminViewUser.name}'s Activity</h2>
          </div>
          <div className="p-6 space-y-3">{userComments.length===0?<p className="text-gray-400 text-center py-8">No activity found.</p>:userComments.map((c,i)=>(
            <div key={i} className="p-4 border rounded-xl">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2 text-sm">{c.type==='post'?<span className="bg-teal-100 text-teal-700 px-2 py-0.5 rounded text-xs">Post: {c.title}</span>:<span className="bg-gray-100 text-gray-600 px-2 py-0.5 rounded text-xs">Reply on "{c.postTitle}"</span>}<span className="text-gray-400">{c.date}</span></div>
                <div className="flex items-center gap-3"><div className="flex items-center gap-1 text-sm"><ThumbsUp size={12} className="text-emerald-500"/>{c.upvotes||0}<ThumbsDown size={12} className="text-red-400 ml-2"/>{c.downvotes||0}</div><button onClick={()=>c.type==='post'?deletePost(c.id):deleteReply(c.postId,c.id)} className="text-red-500 hover:bg-red-50 p-1 rounded"><Trash2 size={16}/></button></div>
              </div>
              <p className="text-gray-700">{c.type==='post'?c.content:c.text}</p>
            </div>
          ))}</div>
        </div>
      );
    }
    if (adminViewThread) {
      const live = forumPosts.find(p=>p.id===adminViewThread.id)||adminViewThread;
      return (
        <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
          <div className="px-6 py-4 border-b flex items-center gap-3">
            <button onClick={()=>setAdminViewThread(null)} className="text-teal-600 hover:bg-teal-50 p-2 rounded-lg"><ArrowLeft size={18}/></button>
            <MessageSquare className="text-teal-600"/><h2 className="text-xl font-bold text-gray-800">{live.title}</h2>
          </div>
          <div className="p-6">
            <div className="p-4 border rounded-xl mb-4 bg-teal-50/30">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2 text-sm"><span className="bg-teal-100 text-teal-700 px-2 py-0.5 rounded text-xs">Original Post</span><button onClick={()=>setAdminViewUser({id:live.authorId,name:live.author})} className="text-teal-600 hover:underline">{live.author}</button><span className="text-gray-400">{live.date}</span></div>
                <div className="flex items-center gap-2"><span className={`px-2 py-0.5 rounded text-xs ${live.status==='approved'?'bg-emerald-100 text-emerald-700':'bg-orange-100 text-orange-700'}`}>{live.status}</span>{live.status!=='approved'&&<button onClick={()=>approvePost(live.id)} className="text-emerald-600 hover:bg-emerald-50 p-1 rounded"><CheckCircle size={16}/></button>}<button onClick={()=>deletePost(live.id)} className="text-red-500 hover:bg-red-50 p-1 rounded"><Trash2 size={16}/></button></div>
              </div>
              <p className="text-gray-700">{live.content}</p>
            </div>
            <h3 className="font-semibold text-gray-800 mb-3">{(live.replies||[]).length} Replies</h3>
            <div className="space-y-3">{(live.replies||[]).map(r=>(
              <div key={r.id} className={`p-4 border rounded-xl ${r.flagged?'border-red-200 bg-red-50/30':''}`}>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2 text-sm"><button onClick={()=>setAdminViewUser({id:r.authorId,name:r.author})} className="font-medium text-teal-600 hover:underline">{r.author}</button><span className="text-gray-400">{r.date}</span>{r.flagged&&<span className="bg-red-100 text-red-600 px-2 py-0.5 rounded text-xs">Flagged</span>}</div>
                  <div className="flex items-center gap-2">{r.flagged&&<button onClick={()=>unflagReply(live.id,r.id)} className="text-emerald-600 hover:bg-emerald-50 p-1 rounded"><CheckCircle size={16}/></button>}<button onClick={()=>deleteReply(live.id,r.id)} className="text-red-500 hover:bg-red-50 p-1 rounded"><Trash2 size={16}/></button></div>
                </div>
                <p className="text-gray-700">{r.text}</p>
              </div>
            ))}</div>
          </div>
        </div>
      );
    }
    return (
      <div className="space-y-6">
        {(flaggedPosts.length>0||flaggedReplies.length>0)&&(
          <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
            <div className="px-6 py-4 border-b bg-red-50 flex items-center gap-3"><Flag className="text-red-500"/><h2 className="text-xl font-bold text-red-800">Needs Attention ({flaggedPosts.length+flaggedReplies.length})</h2></div>
            <div className="p-4 space-y-3">
              {flaggedPosts.map(p=>(<div key={p.id} className="p-4 border border-red-200 bg-red-50/50 rounded-xl flex justify-between items-start"><div><div className="flex items-center gap-2 mb-1"><span className="bg-red-100 text-red-600 px-2 py-0.5 rounded text-xs">{p.status==='pending'?'Pending':'Flagged'}</span><span className="text-gray-500 text-sm">{p.author}</span></div><h3 className="font-semibold text-gray-800">{p.title}</h3><p className="text-gray-600 text-sm">{p.content}</p></div><div className="flex gap-2 ml-4 shrink-0"><button onClick={()=>setAdminViewThread(p)} className="text-teal-600 hover:bg-teal-50 p-2 rounded-lg"><Eye size={18}/></button><button onClick={()=>approvePost(p.id)} className="text-emerald-600 hover:bg-emerald-50 p-2 rounded-lg"><CheckCircle size={18}/></button><button onClick={()=>deletePost(p.id)} className="text-red-500 hover:bg-red-50 p-2 rounded-lg"><Trash2 size={18}/></button></div></div>))}
              {flaggedReplies.map((r,i)=>(<div key={i} className="p-4 border border-orange-200 bg-orange-50/50 rounded-xl flex justify-between items-start"><div><div className="flex items-center gap-2 mb-1"><span className="bg-orange-100 text-orange-600 px-2 py-0.5 rounded text-xs">Flagged Reply</span><span className="text-gray-500 text-sm">on "{r.postTitle}"</span></div><p className="text-gray-600">"{r.text}" — <span className="font-medium">{r.author}</span></p></div><div className="flex gap-2 ml-4 shrink-0"><button onClick={()=>setAdminViewThread(forumPosts.find(p=>p.id===r.postId))} className="text-teal-600 hover:bg-teal-50 p-2 rounded-lg"><Eye size={18}/></button><button onClick={()=>unflagReply(r.postId,r.id)} className="text-emerald-600 hover:bg-emerald-50 p-2 rounded-lg"><CheckCircle size={18}/></button><button onClick={()=>deleteReply(r.postId,r.id)} className="text-red-500 hover:bg-red-50 p-2 rounded-lg"><Trash2 size={18}/></button></div></div>))}
            </div>
          </div>
        )}
        <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
          <div className="px-6 py-4 border-b flex items-center gap-3"><MessageSquare className="text-teal-600"/><h2 className="text-xl font-bold text-gray-800">All Posts ({forumPosts.length})</h2></div>
          <div className="divide-y">{forumPosts.map(p=>(
            <div key={p.id} className="p-4 hover:bg-gray-50 flex justify-between items-center">
              <div className="flex-1"><div className="flex items-center gap-2 mb-1"><span className={`px-2 py-0.5 rounded text-xs ${p.status==='approved'?'bg-emerald-100 text-emerald-700':'bg-orange-100 text-orange-700'}`}>{p.status}</span><button onClick={()=>setAdminViewUser({id:p.authorId,name:p.author})} className="text-sm text-teal-600 hover:underline">{p.author}</button><span className="text-gray-400 text-sm">{p.date}</span></div><h3 className="font-semibold text-gray-800">{p.title}</h3><p className="text-gray-500 text-sm">{(p.replies||[]).length} replies • {p.upvotes||0}↑ {p.downvotes||0}↓</p></div>
              <div className="flex gap-2"><button onClick={()=>setAdminViewThread(p)} className="text-teal-600 hover:bg-teal-50 p-2 rounded-lg"><Eye size={18}/></button>{p.status!=='approved'&&<button onClick={()=>approvePost(p.id)} className="text-emerald-600 hover:bg-emerald-50 p-2 rounded-lg"><CheckCircle size={18}/></button>}<button onClick={()=>deletePost(p.id)} className="text-red-500 hover:bg-red-50 p-2 rounded-lg"><Trash2 size={18}/></button></div>
            </div>
          ))}</div>
          {forumPosts.length===0 && <p className="text-gray-400 text-center py-8">No posts yet.</p>}
        </div>
        <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
          <div className="px-6 py-4 border-b flex items-center gap-3"><Users className="text-cyan-600"/><h2 className="text-xl font-bold text-gray-800">Forum Users</h2></div>
          <div className="p-4 flex flex-wrap gap-2">{allAuthors.map((a,i)=>(<button key={i} onClick={() => openProfileForUser(a.id)} className="px-3 py-2 bg-gray-100 hover:bg-teal-100 rounded-lg text-sm flex items-center gap-2"><User size={14}/>{a.name}<ChevronRight size={14}/></button>))}{allAuthors.length===0&&<p className="text-gray-400">No forum activity yet.</p>}</div>
        </div>
      </div>
    );
  };

  const AdminMailing = () => (
    <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
      <div className="px-6 py-4 border-b flex items-center gap-3"><Mail className="text-emerald-600" /><h2 className="text-xl font-bold text-gray-800">Mailing List ({mailingList.length})</h2></div>
      <div className="p-6 flex flex-wrap gap-3">
        {mailingList.map((item,i) => (<div key={i} className="bg-emerald-50 text-emerald-700 px-4 py-2 rounded-full flex items-center gap-2 text-sm">{item.email}<button onClick={()=>removeMail(item)} className="hover:bg-emerald-200 rounded-full p-1"><X size={14}/></button></div>))}
        {mailingList.length===0 && <p className="text-gray-400">No subscribers yet.</p>}
      </div>
    </div>
  );

  // ── Admin Layout ──────────────────────────────────────────────────────
  const AdminDashboard = () => {
    const today = new Date();
    const upcomingEvents = [...events]
      .filter(e => new Date(e.date + 'T12:00:00') >= new Date(today.toDateString()))
      .slice(0, 5);
    const recentPosts = forumPosts.slice(0, 5);
    const recentRsvps = adminRsvps.slice(0, 5);
    const recentUploads = allUserDocs.slice(0, 5);

    // Naive weekly forum activity for the last 4 weeks
    const weeks = [3, 2, 1, 0].map(w => {
      const end = new Date(); end.setDate(end.getDate() - w * 7);
      const start = new Date(end); start.setDate(start.getDate() - 7);
      const count = forumPosts.reduce((n, p) => {
        const created = p.createdAt?.toDate?.();
        let total = (created && created >= start && created < end) ? 1 : 0;
        total += (p.replies || []).filter(r => {
          const d = new Date(r.date);
          return !isNaN(d) && d >= start && d < end;
        }).length;
        return n + total;
      }, 0);
      return {
        label: w === 0 ? 'This week' : `${w}w ago`,
        count,
      };
    });
    const peak = Math.max(1, ...weeks.map(w => w.count));

    return (
      <div className="space-y-6">
        {/* Summary tiles */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: 'Volunteers', count: volunteers.length, color: 'teal' },
            { label: 'Subscribers', count: mailingList.length, color: 'emerald' },
            { label: 'Forum Posts', count: forumPosts.length, color: 'cyan' },
            { label: 'RSVPs', count: adminRsvps.length, color: 'orange' },
          ].map(c => (
            <div key={c.label} className="bg-white rounded-2xl p-5 shadow-sm">
              <p className="text-sm text-gray-500">{c.label}</p>
              <p className={`text-3xl font-bold text-${c.color}-600`}>{c.count}</p>
            </div>
          ))}
        </div>

        {/* Needs attention */}
        <div className="grid md:grid-cols-3 gap-4">
          <div className="bg-orange-50 rounded-2xl p-5">
            <p className="text-sm text-orange-700">Pending documents</p>
            <p className="text-3xl font-bold text-orange-700">{pendingDocsCount}</p>
          </div>
          <div className="bg-red-50 rounded-2xl p-5">
            <p className="text-sm text-red-700">Forum needs review</p>
            <p className="text-3xl font-bold text-red-700">{flaggedPostsCount + flaggedRepliesCount}</p>
          </div>
          <div className="bg-cyan-50 rounded-2xl p-5">
            <p className="text-sm text-cyan-700">Moderated users</p>
            <p className="text-3xl font-bold text-cyan-700">
              {allUsers.filter(u => u.moderated).length}
            </p>
          </div>
        </div>

        {/* Forum trend */}
        <div className="bg-white rounded-2xl p-5 shadow-sm">
          <h3 className="font-bold text-gray-800 mb-3">Forum activity (last 4 weeks)</h3>
          <div className="flex items-end gap-4 h-32">
            {weeks.map((w, i) => (
              <div key={i} className="flex-1 flex flex-col items-center gap-1">
                <div className="text-xs text-gray-500">{w.count}</div>
                <div className="w-full bg-teal-100 rounded-t" style={{ height: `${(w.count / peak) * 100}%` }} />
                <div className="text-xs text-gray-400">{w.label}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Two-column feeds */}
        <div className="grid md:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl p-5 shadow-sm">
            <h3 className="font-bold text-gray-800 mb-3">Upcoming Events</h3>
            {upcomingEvents.length === 0 ? <p className="text-sm text-gray-400">None scheduled.</p>
              : upcomingEvents.map(e => (
                <div key={e.id} className="py-2 border-b last:border-0 text-sm">
                  <p className="font-medium">{e.title}</p>
                  <p className="text-gray-500">{e.date} • {e.location}</p>
                  <p className="text-gray-400 text-xs">
                    {adminRsvps.filter(r => r.eventId === e.id).length} RSVPs
                  </p>
                </div>
              ))}
          </div>
          <div className="bg-white rounded-2xl p-5 shadow-sm">
            <h3 className="font-bold text-gray-800 mb-3">Recent Forum Posts</h3>
            {recentPosts.length === 0 ? <p className="text-sm text-gray-400">No posts yet.</p>
              : recentPosts.map(p => (
                <button key={p.id}
                  onClick={() => { setAdminTab('forum'); setAdminViewThread(p); }}
                  className="w-full text-left py-2 border-b last:border-0 text-sm hover:bg-gray-50">
                  <p className="font-medium truncate">{p.title}</p>
                  <p className="text-gray-500">{p.author} • {p.date} • {p.status}</p>
                </button>
              ))}
          </div>
          <div className="bg-white rounded-2xl p-5 shadow-sm">
            <h3 className="font-bold text-gray-800 mb-3">Recent RSVPs</h3>
            {recentRsvps.length === 0 ? <p className="text-sm text-gray-400">None yet.</p>
              : recentRsvps.map(r => {
                const evt = events.find(e => e.id === r.eventId);
                return (
                  <div key={r.id} className="py-2 border-b last:border-0 text-sm">
                    <p className="font-medium">{r.name}</p>
                    <p className="text-gray-500">{evt?.title || 'Event'} • {evt?.date}</p>
                  </div>
                );
              })}
          </div>
          <div className="bg-white rounded-2xl p-5 shadow-sm">
            <h3 className="font-bold text-gray-800 mb-3">Recent Uploads</h3>
            {recentUploads.length === 0 ? <p className="text-sm text-gray-400">No uploads.</p>
              : recentUploads.map(d => (
                <button key={d.id}
                  onClick={() => setViewingDoc(d)}
                  className="w-full text-left py-2 border-b last:border-0 text-sm hover:bg-gray-50">
                  <p className="font-medium truncate">{d.title || d.name}</p>
                  <p className="text-gray-500">{d.userName} • {d.status}</p>
                </button>
              ))}
          </div>
        </div>

        {/* Error log */}
        <div className="bg-white rounded-2xl p-5 shadow-sm">
          <h3 className="font-bold text-gray-800 mb-3">Error Log (latest 50)</h3>
          <div className="text-xs font-mono max-h-80 overflow-auto space-y-1">
            {errorLogs.length === 0
              ? <p className="text-gray-400 font-sans">No errors logged 🎉</p>
              : errorLogs.map(l => (
                  <div key={l.id} className="border-b py-1">
                    <span className="text-gray-400">
                      {l.at?.toDate?.()?.toLocaleString() || '—'}
                    </span>{' '}
                    <span className="text-red-600">{l.context || 'unknown'}</span>:{' '}
                    <span className="text-gray-700">{l.message || JSON.stringify(l)}</span>
                  </div>
                ))}
          </div>
        </div>
      </div>
    );
  };
  
  const AdminView = () => (
    <div className="min-h-screen bg-gray-100">
      <div className="bg-gradient-to-r from-slate-800 to-slate-700 text-white px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3"><Droplets size={28} className="text-teal-400" /><h1 className="text-xl font-bold">Admin Panel</h1><Shield size={16} className="text-teal-400" /></div>
          <div className="flex gap-3 text-sm">
            <span className="bg-teal-500/20 text-teal-300 px-3 py-1 rounded-full">{volunteers.length} Volunteers</span>
            <span className="bg-orange-500/20 text-orange-300 px-3 py-1 rounded-full">{allUserDocs.filter(d=>d.status==='pending').length} Pending</span>
            <span className="bg-red-500/20 text-red-300 px-3 py-1 rounded-full">{forumPosts.filter(p=>p.flagged||p.status==='pending').length} Flagged</span>
            <span className="bg-cyan-500/20 text-cyan-300 px-3 py-1 rounded-full">{overlayGroups.length} Overlays</span>
          </div>
        </div>
      </div>
      <div className="max-w-7xl mx-auto px-6 py-6">
        <div className="flex gap-2 mb-6 bg-white rounded-xl p-1.5 shadow-sm overflow-x-auto">
          {adminTabs.map(t => (
            <button
              key={t.id}
              onClick={() => { setAdminTab(t.id); setAdminViewThread(null); setAdminViewUser(null); }}
              className={`relative flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap ${
                adminTab === t.id ? 'bg-teal-500 text-white' : 'text-gray-600 hover:bg-gray-100'}`}
            >
              <t.icon size={18} />{t.label}
              <TabBadge count={adminBadges[t.id] || 0} />
            </button>
          ))}
        </div>
        {adminTab === 'events' && AdminEvents()}
        {adminTab === 'overlays' && AdminOverlays()}
        {adminTab === 'documents' && AdminDocuments()}
        {adminTab === 'forum' && AdminForum()}
        {adminTab === 'mailing' && AdminMailing()}
        {adminTab === 'dashboard' && AdminDashboard()}
        {adminTab === 'volunteers' && AdminVolunteers()}
      </div>
      {showEventModal && EventFormModal()}
      {showImportModal && ImportOverlayModal()}
      {adminProfileUser && UserProfileModal()}
    </div>
  );

  // ── Loading Screen ────────────────────────────────────────────────────
  if (authLoading) return (
    <div className="min-h-screen bg-gradient-to-br from-teal-50 to-emerald-50 flex items-center justify-center">
      <div className="text-center"><Droplets size={48} className="text-teal-600 mx-auto mb-4 animate-pulse" /><p className="text-gray-500 text-lg">Loading...</p></div>
    </div>
  );

  // ── Root ──────────────────────────────────────────────────────────────
  return (
    <div>
      <AccountMenu />
      {view === 'user' || !isAdmin ? UserView() : AdminView()}
    </div>
  );
}

