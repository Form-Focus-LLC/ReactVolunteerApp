// hooks/useUserData.js
import { useState, useEffect } from 'react';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { logError } from '../utils/logError';

export function useUserData(currentUser) {
  const [rsvps, setRsvps] = useState([]);
  useEffect(() => {
    if (!currentUser) { setRsvps([]); return; }
    const unsub = onSnapshot(query(collection(db, 'rsvps'), where('userId', '==', currentUser.id)),
      s => setRsvps(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'rsvps-listener'));
    return unsub;
  }, [currentUser?.id]);
  return { rsvps };
}