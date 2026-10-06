// hooks/useAuth.js
import { useState, useEffect } from 'react';
import { onIdTokenChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { logError } from '../utils/logError';
import { syncUserEmail } from '../services/accountService';
import { adminMfaSessionFromToken } from '../auth/adminMfa';

export function useAuth() {
  const [currentUser, setCurrentUser] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [hasAdminClaim, setHasAdminClaim] = useState(false);
  const [hasAdminMfaSession, setHasAdminMfaSession] = useState(false);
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
          const adminClaim = token.claims.admin === true;
          const adminMfaSession = adminClaim && adminMfaSessionFromToken(token);
          setHasAdminClaim(adminClaim);
          setHasAdminMfaSession(adminMfaSession);
          setIsAdmin(adminMfaSession);
          setUserVotes(data.votes || {});
        } else {
          setCurrentUser(null);
          setHasAdminClaim(false);
          setHasAdminMfaSession(false);
          setIsAdmin(false);
          setUserVotes({});
        }
      } catch (err) {
        logError(err, 'auth-listener');
        setHasAdminClaim(false);
        setHasAdminMfaSession(false);
        setIsAdmin(false);
      } finally { setAuthLoading(false); }
    });
    return unsub;
  }, []);

  return {
    currentUser,
    setCurrentUser,
    isAdmin,
    hasAdminClaim,
    hasAdminMfaSession,
    adminEnrollmentRequired: hasAdminClaim && !hasAdminMfaSession,
    authLoading,
    userVotes,
    setUserVotes,
  };
}
