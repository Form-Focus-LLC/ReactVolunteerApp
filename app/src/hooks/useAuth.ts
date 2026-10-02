// hooks/useAuth.js
import { useState, useEffect } from 'react';
import { onIdTokenChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { logError } from '../utils/logError';
import { syncUserEmail } from '../services/accountService';

export function useAuth() {
  const [currentUser, setCurrentUser] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [userVotes, setUserVotes] = useState({});

  useEffect(() => {
    const unsub = onIdTokenChanged(auth, async (user) => {
      try {
        if (user) {
          const token = await user.getIdTokenResult();
          const snap = await getDoc(doc(db, 'users', user.uid));
          const data = snap.exists() ? snap.data() : {};
          if (user.email && data.email && data.email !== user.email) {
            syncUserEmail(user.uid, user.email);
          }
          setCurrentUser({
            id: user.uid,
            name: data.name || user.displayName || '',
            userName: data.userName || '',
            email: user.email || data.email || '',
            emailVerified: user.emailVerified === true,
            moderated: data.moderated === true,
            reportedContent: data.reportedContent || {},
          });
          setIsAdmin(token.claims.admin === true);
          setUserVotes(data.votes || {});
        } else {
          setCurrentUser(null); setIsAdmin(false); setUserVotes({});
        }
      } catch (err) {
        logError(err, 'auth-listener'); setIsAdmin(false);
      } finally { setAuthLoading(false); }
    });
    return unsub;
  }, []);

  return { currentUser, setCurrentUser, isAdmin, authLoading, userVotes, setUserVotes };
}
