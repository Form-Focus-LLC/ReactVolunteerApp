// hooks/useUserData.js
import { useState, useEffect } from 'react';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { logError } from '../utils/logError';

export function useUserData(currentUser) {
  const [rsvps, setRsvps] = useState([]);
  const userId = currentUser?.id;

  useEffect(() => {
    if (!userId) { setRsvps([]); return; }
    const unsub = onSnapshot(query(collection(db, 'rsvps'), where('userId', '==', userId)),
      s => setRsvps(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'rsvps-listener'));
    return unsub;
  }, [userId]);
  return { rsvps };
}
