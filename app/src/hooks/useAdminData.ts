import { useState, useEffect } from 'react';
import { collection, query, orderBy, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { logError } from '../utils/logError';

export function useAdminData(isAdmin) {
  const [allUsers, setAllUsers] = useState([]);
  const [adminRsvps, setAdminRsvps] = useState([]);
  const [errorLogs, setErrorLogs] = useState([]);
  const [volunteers, setVolunteers] = useState([]);
  const [allUserDocs, setAllUserDocs] = useState([]);
  const [mailingList, setMailingList] = useState([]);
  const [profileMessages, setProfileMessages] = useState([]);
  const [forumReports, setForumReports] = useState([]);
  const [pendingForumReplies, setPendingForumReplies] = useState([]);
  const [overlayUploads, setOverlayUploads] = useState([]);
  const [eventCommentReports, setEventCommentReports] = useState([]);

  useEffect(() => {
    if (!isAdmin) {
      setAllUsers([]); setAdminRsvps([]); setErrorLogs([]);
      setVolunteers([]); setAllUserDocs([]); setMailingList([]);
      setProfileMessages([]);
      setForumReports([]);
      setPendingForumReplies([]);
      setOverlayUploads([]);
      setEventCommentReports([]);
      return;
    }
    const u = [
      onSnapshot(collection(db, 'users'),
        s => setAllUsers(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'users-listener')),
      onSnapshot(query(collection(db, 'rsvps'), orderBy('createdAt', 'desc')),
        s => setAdminRsvps(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'admin-rsvps-listener')),
      onSnapshot(query(collection(db, 'errorLogs'), orderBy('at', 'desc')),
        s => setErrorLogs(s.docs.slice(0, 50).map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'errorLogs-listener')),
      onSnapshot(query(collection(db, 'volunteers'), orderBy('joinDate', 'desc')),
        s => setVolunteers(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'volunteers-listener')),
      onSnapshot(query(collection(db, 'documents'), orderBy('uploadDate', 'desc')),
        s => setAllUserDocs(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'documents-listener')),
      onSnapshot(collection(db, 'mailingList'),
        s => setMailingList(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'mailing-listener')),
      onSnapshot(query(collection(db, 'profileMessages'), orderBy('createdAt', 'desc')),
        s => setProfileMessages(s.docs.map(d => ({ id: d.id, ...d.data() }))),
        e => logError(e, 'profileMessages-listener')),
      onSnapshot(query(collection(db, 'forumReports'), orderBy('createdAt', 'desc')),
        s => setForumReports(s.docs.map(d => ({ id: d.id, ...d.data() }))),
        e => logError(e, 'forumReports-listener')),
      onSnapshot(query(collection(db, 'forumPendingReplies'), orderBy('createdAt', 'desc')),
        s => setPendingForumReplies(s.docs.map(d => ({ id: d.id, ...d.data() }))),
        e => logError(e, 'forumPendingReplies-listener')),
      onSnapshot(query(collection(db, 'overlayUploads'), orderBy('uploadedAt', 'desc')),
        s => setOverlayUploads(s.docs.map(d => ({ id: d.id, ...d.data() }))),
        e => logError(e, 'overlayUploads-listener')),
      onSnapshot(query(collection(db, 'eventCommentReports'), orderBy('createdAt', 'desc')),
        s => setEventCommentReports(s.docs.map(d => ({ id: d.id, ...d.data() }))),
        e => logError(e, 'eventCommentReports-listener')),
    ];
    return () => u.forEach(fn => fn());
  }, [isAdmin]);

  return {
    allUsers, adminRsvps, errorLogs, volunteers, allUserDocs, mailingList,
    profileMessages, forumReports, pendingForumReplies, overlayUploads, eventCommentReports,
  };
}

// // hooks/useAdminData.js
// import { useState, useEffect } from 'react';
// import { collection, query, orderBy, onSnapshot } from 'firebase/firestore';
// import { db } from '../firebase';
// import { logError } from '../utils/logError';

// export function useAdminData(isAdmin) {
//   const [allUsers, setAllUsers] = useState([]);
//   const [adminRsvps, setAdminRsvps] = useState([]);
//   const [errorLogs, setErrorLogs] = useState([]);
//   const [volunteers, setVolunteers] = useState([]);
//   const [allUserDocs, setAllUserDocs] = useState([]);
//   const [mailingList, setMailingList] = useState([]);

//   useEffect(() => {
//     if (!isAdmin) {
//       setAllUsers([]); setAdminRsvps([]); setErrorLogs([]);
//       setVolunteers([]); setAllUserDocs([]); setMailingList([]);
//       return;
//     }
//     const u = [
//       onSnapshot(collection(db, 'users'),
//         s => setAllUsers(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'users-listener')),
//       onSnapshot(query(collection(db, 'rsvps'), orderBy('createdAt', 'desc')),
//         s => setAdminRsvps(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'admin-rsvps-listener')),
//       onSnapshot(query(collection(db, 'errorLogs'), orderBy('at', 'desc')),
//         s => setErrorLogs(s.docs.slice(0, 50).map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'errorLogs-listener')),
//       onSnapshot(query(collection(db, 'volunteers'), orderBy('joinDate', 'desc')),
//         s => setVolunteers(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'volunteers-listener')),
//       onSnapshot(query(collection(db, 'documents'), orderBy('uploadDate', 'desc')),
//         s => setAllUserDocs(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'documents-listener')),
//       onSnapshot(collection(db, 'mailingList'),
//         s => setMailingList(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => logError(e, 'mailing-listener')),
//     ];
//     return () => u.forEach(fn => fn());
//   }, [isAdmin]);

//   return { allUsers, adminRsvps, errorLogs, volunteers, allUserDocs, mailingList };
// }
