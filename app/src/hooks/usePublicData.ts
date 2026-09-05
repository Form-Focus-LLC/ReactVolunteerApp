// hooks/usePublicData.js
import { useState, useEffect } from 'react';
import { collection, query, orderBy, where, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { logError } from '../utils/logError';

// Firestore rules only expose approved forum posts and published overlays to
// visitors and members. Because security rules are not filters, non-admin
// queries MUST include the matching constraints or the whole query is denied.
// Admins are allowed to read every document, so they use unconstrained queries
// to power the moderation views.
export function usePublicData(isAdmin = false) {
  const [events, setEvents] = useState([]);
  const [forumPosts, setForumPosts] = useState([]);
  const [publicDocs, setPublicDocs] = useState([]);
  const [overlayGroups, setOverlayGroups] = useState([]);
  const [polls, setPolls] = useState([]);

  useEffect(() => {
    const forumQuery = isAdmin
      ? query(collection(db, 'forumPosts'), orderBy('createdAt', 'desc'))
      : query(collection(db, 'forumPosts'), where('status', '==', 'approved'), orderBy('createdAt', 'desc'));
    const overlaysQuery = isAdmin
      ? query(collection(db, 'overlays'), orderBy('createdAt', 'asc'))
      : query(collection(db, 'overlays'), where('published', '==', true), orderBy('createdAt', 'asc'));
    const pollsQuery = isAdmin
      ? query(collection(db, 'polls'), orderBy('createdAt', 'desc'))
      : query(collection(db, 'polls'), where('status', '==', 'published'), orderBy('createdAt', 'desc'));

    const unsubEvents = onSnapshot(query(collection(db, 'events'), orderBy('date', 'asc')),
      s => setEvents(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'events-listener'));
    const unsubForum = onSnapshot(forumQuery,
      s => setForumPosts(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'forum-listener'));
    const unsubPublicDocs = onSnapshot(query(collection(db, 'documents'), where('published', '==', true)),
      s => setPublicDocs(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'publicDocs-listener'));
    const unsubOverlays = onSnapshot(overlaysQuery,
      s => setOverlayGroups(s.docs.map(d => {
        const data = d.data();
        let geojson = data.geojson;
        if (typeof geojson === 'string') {
          try { geojson = JSON.parse(geojson); }
          catch (e) { logError(e, 'overlay-parse', { id: d.id }); geojson = null; }
        }
        return { id: d.id, ...data, geojson };
      })), e => logError(e, 'overlays-listener'));
    const unsubPolls = onSnapshot(pollsQuery,
      s => setPolls(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'polls-listener'));

    return () => { unsubEvents(); unsubForum(); unsubPublicDocs(); unsubOverlays(); unsubPolls(); };
  }, [isAdmin]);

  return { events, forumPosts, publicDocs, overlayGroups, polls };
}
