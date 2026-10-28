# Forum thread reliability: routing, loading, replies, and removals

_The original forum fixes were verified in the public checkout. The follow-up changes below were integrated into private `dev` on 2026-10-27; they have not been run against the private build or a deployed project._

Members reported that the forum URL and the visible discussion did not always
match, that threads vanished during navigation, that notification links opened
to "no discussion", that reply drafts disappeared while typing, and that the
page sometimes crashed mid-reply. This document records what was changed, how
it was verified, and what was found along the way but deliberately left for
later.

---

## 1. What changed

| Problem | Cause | Fix |
| --- | --- | --- |
| URL and open thread drift apart; threads reappear or vanish on Back/Forward/refresh | The open thread lived in React state only; the URL stayed `/forum` | `/forum/:postId` route is the source of truth (`router/routes.ts`, `AppContext.tsx`). Legacy `/forum?post=<id>` links are canonicalized by `useRoute`. Notification links now use `/forum/<id>`. |
| Notification link says the thread does not exist | The page showed "No posts yet" before the forum listener answered; a failed listener stayed dead for the session; an empty offline cache read as "missing" | `usePublicData` exposes `forumSynced` (server-confirmed, via `includeMetadataChanges`), `forumError`, and `retryForum`. `ForumPage` shows cached content immediately but only declares a thread missing, or the forum empty, after the server answers. |
| Page swapped for "Account unavailable" mid-reply | A transient profile read failure during a background token refresh (which a callable such as `submitReply` can trigger) cleared the signed-in user | `useAuth` keeps the profile already on screen for background refreshes; explicit retries still report errors. |
| Duplicate or half-written replies | Repeated Enter while sending; Enter confirming an IME composition | One in-flight reply at a time; IME Enter ignored. |
| Draft in thread B wiped after a reply in thread A finished sending | `handleReply` cleared the reply box unconditionally on completion | Completion removes only the sent text, and only in the thread it was sent from. Pending/failure notices are scoped to that thread. |
| Thread removed by a moderator while open | Page fell back silently | "This discussion has been removed" with focus moved to it and a **Back to forum** link. Links to threads that are already gone say "This discussion isn't available". Reply drafts and reply errors reset when leaving a thread, so they cannot resurface in the New Post dialog. |
| Admin forum icon buttons had no accessible names | Icon-only buttons | View/Approve/Delete post buttons are labelled, e.g. `Delete post: <title>`. |

### Verification in the public checkout

- Unit and integration (`npm run test:run --workspace app`): routes, listener sync/retry, auth refresh, thread removal, cross-thread reply completion, IME/double Enter.
- Emulator e2e (`npm run test:e2e --workspace app`, 53 tests):
  - `forum-admin-delete.spec.ts` — an MFA admin deletes a reported thread through the admin panel while a member is replying; covers the member's recovery path, non-admin denial, server cleanup (pending replies, anonymous author records, anonymous thread record), the audit log, and late replies being refused.
  - `forum-live-thread.spec.ts` — the open thread and draft survive live replies, votes, reports, reply removal, account deletion scrubs, other threads changing, focus changes, and a 12-second network outage; then the thread is removed.
  - `volunteer-journey.spec.ts` — thread URLs, legacy links, refresh, Back/Forward, nav links, missing threads, and a double-Enter reply.

Several fixes (token-refresh failure, offline cache, IME) came from code analysis
and were proven with unit tests, not reproduced against production. Watch the
`auth-listener` and `forum-listener` error logs after deploying.

---

## 2. Follow-up findings

The first seven findings below are addressed in private `dev`. The last two
depend on delivered browser notifications or Firebase console settings.

### 2.1 Deleted content in daily digest — addressed

Post deletion purges queued items for both current and legacy thread links.
Reply items now store `replyId`, so reply deletion purges the matching items;
legacy reply items for that thread are purged because they cannot be identified
individually. The digest sender also checks that each forum post or identified
reply still exists before including it in an email. Already delivered email
cannot be recalled.

### 2.2 Orphaned reports and reporter details — addressed

Deleting a thread or reply deletes its `forumReports` records. The audit log
keeps the deletion action, without copying report text or reporter
details. This chooses removal over retaining a redacted moderation record.

### 2.3 Stale admin thread — addressed

The admin thread view requires a live post. If another admin removes it, the
view explains that the discussion is gone and offers a return to the forum.

### 2.4 Account switch carries a draft — addressed

Once a different signed-in uid settles, the app clears the reply and New Post
forms and tab drafts, then explains the change in the forum. Poll drafts are
scoped to an identity. Guest choices can still carry into an initial sign-in.

### 2.5 Typing while a reply sends — addressed

Replies use an inline sending state. The text field stays editable, the send
button is disabled, and completion removes only the submitted text for the
same thread and account.

### 2.6 Permanent admin deletion — addressed

Post and reply delete buttons open an in-page confirmation that names the
content and states that deletion cannot be undone. Deletion still writes an
audit record. No soft-delete state was added.

### 2.7 Orphaned per-user markers — addressed

Moderation deletion removes matching vote and report markers from user maps.
`castVote` now rejects votes for a missing reply. The cleanup reads user
profiles in pages, so moderation deletion may take longer for large groups.

### 2.8 Delivered push notifications cannot be recalled — operational note

A push notification already on a device keeps the deleted thread's title and
excerpt. This cannot be withdrawn server-side; tapping it now lands on the
"isn't available" page. The notification trigger rechecks content before
starting delivery, and the in-page delete confirmation tells moderators.

### 2.9 Forum unavailable when App Check blocks Firestore — external watch

If App Check is enforced for Firestore in production (a console setting, not in
this repo), members whose reCAPTCHA is blocked (privacy extensions, some
networks) get a permanent listener error. The forum now shows a "Could not load
the forum" message with Try again instead of an empty page, but retries will
keep failing. Check the enforcement setting and the `forum-listener` error rate.

---

## 3. Test and tooling notes

### 3.1 `markdownRender.test.tsx` fails to load — addressed in dev

The test now mocks `AppLink`, so importing `Markdown` no longer initializes
Firebase. This fix has not been run in the private checkout.

### 3.2 E2E on machines with an HTTP proxy and gcloud credentials

On a machine where `HTTPS_PROXY` points at a local proxy and
`~/.config/gcloud/application_default_credentials.json` exists, the Firebase CLI
hangs before starting the emulators. Its credential lookup asks the GCE metadata
server for a project ID through the proxy and never gets an answer.
`METADATA_SERVER_DETECTION=none` does not cover that request. This works:

```
GOOGLE_CLOUD_PROJECT=demo-watershed NO_PROXY=127.0.0.1,localhost,::1 npm run test:e2e --workspace app
```

`app/scripts/run-e2e.mjs` now sets both variables for the emulator child
process, since the suite always uses the `demo-watershed` project.
