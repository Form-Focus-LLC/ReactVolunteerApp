// hooks/useSiteContent.js   ← NEW
import { useState, useEffect } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { logError } from '../utils/logError';

const EMPTY = { mission: '', goals: '', about: { name: '', bio: '', imageUrl: '', imagePath: '' } };

export function useSiteContent() {
  const [siteContent, setSiteContent] = useState(EMPTY);
  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'siteContent', 'main'),
      snap => { if (snap.exists()) setSiteContent({ ...EMPTY, ...snap.data(), about: { ...EMPTY.about, ...(snap.data().about || {}) } }); },
      err => logError(err, 'siteContent-listener'));
    return unsub;
  }, []);
  return siteContent;
}