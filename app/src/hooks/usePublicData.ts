// hooks/usePublicData.js
import { useState, useEffect } from 'react';
import { collection, query, orderBy, where, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { logError } from '../utils/logError';

export function usePublicData() {
  const [events, setEvents] = useState([]);
  const [forumPosts, setForumPosts] = useState([]);
  const [publicDocs, setPublicDocs] = useState([]);
  const [overlayGroups, setOverlayGroups] = useState([]);

  useEffect(() => {
    const unsubEvents = onSnapshot(query(collection(db, 'events'), orderBy('date', 'asc')),
      s => setEvents(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'events-listener'));
    const unsubForum = onSnapshot(query(collection(db, 'forumPosts'), orderBy('createdAt', 'desc')),
      s => setForumPosts(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'forum-listener'));
    const unsubPublicDocs = onSnapshot(query(collection(db, 'documents'), where('published', '==', true)),
      s => setPublicDocs(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'publicDocs-listener'));
    const unsubOverlays = onSnapshot(query(collection(db, 'overlays'), orderBy('createdAt', 'asc')),
      s => setOverlayGroups(s.docs.map(d => {
        const data = d.data();
        let geojson = data.geojson;
        if (typeof geojson === 'string') {
          try { geojson = JSON.parse(geojson); }
          catch (e) { logError(e, 'overlay-parse', { id: d.id }); geojson = null; }
        }
        return { id: d.id, ...data, geojson };
      })), e => logError(e, 'overlays-listener'));
    return () => { unsubEvents(); unsubForum(); unsubPublicDocs(); unsubOverlays(); };
  }, []);

  return { events, forumPosts, publicDocs, overlayGroups };
}