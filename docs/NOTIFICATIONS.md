# Member notifications: browser push and the daily email digest

Members can opt in, per topic, to:

- **Push notifications** in their browser (Chrome, Edge, Firefox, Safari; Android; iPhone/iPad after **Add to Home Screen**).
- **A daily digest email** at **7 PM Central** (`America/Chicago`), sent only on days with something new.

Topics: replies in threads the member started or replied in, new forum posts, and new volunteer events. Everything is off by default. Members manage it under **Profile → Notifications**.

For real-service preview testing, use the separate development project described in [DEVELOPMENT_FIREBASE.md](DEVELOPMENT_FIREBASE.md). Its Gmail delivery stays disabled until a dev Gmail secret is configured; browser push does not depend on Gmail.

## Cost

- Push goes through Firebase Cloud Messaging, which has no per-message charge.
- Three new Functions run on the Blaze plan's free invocation allowance at this site's volume.
- The digest is sent by a Gmail account over SMTP at no cost. Gmail limits a consumer account to roughly 500 recipients a day, so the digest stops at 400 emails per run and holds the rest until the next day.

## How it works

| Piece | Where |
| --- | --- |
| Topics, defaults, message and digest wording | `shared/src/notifications.ts` |
| Preferences, push-token, and admin email callables | `functions/src/callables/notifications.ts` |
| Forum/event triggers and the 7 PM digest | `functions/src/triggers/notifications.ts` |
| Push delivery, digest queue, dedupe markers | `functions/src/lib/notify.ts` |
| Transactional ownership and expired-worker checks | `functions/src/lib/notificationLease.ts` |
| Gmail SMTP and the `GMAIL_APP_PASSWORD` secret | `functions/src/lib/mailer.ts` |
| Member settings card | `app/src/components/user/NotificationSettings.tsx` |
| Admin digest settings (Mailing tab) | `app/src/components/admin/AdminEmailSettings.tsx` |
| Push-only service worker, install manifest, icons | `app/public/sw.js`, `app/public/manifest.webmanifest`, `app/public/icons/` |

- A reply notifies the thread starter and earlier repliers, never the replier. Anonymous authors are resolved server-side through `forumAuthors`, and the message shows only the public anonymous label.
- Replies from moderated members announce when an admin approves them. Posts announce when they first become approved, and `notificationDispatches` stops a re-approved post from being announced twice.
- Dispatch ownership is acquired in a Firestore transaction. Failed dispatches release their claim, and the forum/event triggers retry failures. Completed dispatches stay deduplicated; a crashed worker's claim can be reclaimed after ten minutes. The forum/event triggers and daily digest have a 540-second execution limit, shorter than the lease; `verify:runtime-identities` checks this boundary and the retry settings.
- A digest queue item and its delivery receipt commit in the same transaction. Retrying a partially completed dispatch cannot duplicate items or recreate ones already consumed by a digest. Acknowledged push tokens also retain receipts, so partial FCM failures retry only the remaining tokens.
- The daily digest takes a transactional lock before reading its queue. Overlapping runs skip sending; exceptions release the lock, and abandoned locks expire. Queue removal checks ownership in its transaction so an expired worker cannot delete another worker's work.
- Firestore rules deny all client access to `notificationSettings`, `notificationTokens`, `notificationDigestItems`, `notificationDispatches`, and `notificationConfig`. Clients go through the callables.
- The notification Functions run as the dedicated `tsv-notify` service account. Only it can read `GMAIL_APP_PASSWORD`, and only `sendDailyDigest`, `getEmailDeliverySettings`, and `sendTestEmail` bind that secret. `npm run verify:runtime-identities` enforces this.
- Signing out turns off push on that browser. Deleting an account removes the member's settings, push registrations, and queued digest lines.

### Delivery boundary and regression tests

Firestore ownership, receipts, and queue writes are atomic. Gmail SMTP and FCM are external services and cannot participate in those transactions: if a provider accepts a message and the process dies before recording the acknowledgement, a retry may send it again. This is not an exactly-once delivery guarantee. A failed digest retains its items for the next daily run; no automatic SMTP retry is configured. Delivery receipts contain hashed recipient identifiers and expire with the dispatch TTL policy.

`npm run test:e2e` includes `app/tests/e2e/notification-delivery.spec.ts`. These regression tests use real emulator transactions and replace only FCM/SMTP delivery. They cover overlapping dispatch/digest workers, failure recovery, expired-owner fencing, partial queue/FCM completion, consumed-item deduplication, and opt-out behavior.

## Why the Gmail password is not entered in the admin panel

A Gmail app password can read and send mail as the whole account. If the panel accepted it, the password would pass through browsers and be stored in Firestore, where database exports, backups, and any future rules mistake could expose it. Instead it lives in Google Secret Manager, readable only by `tsv-notify`.

The admin panel manages everything else:

- the sender address
- the sender name
- the on/off switch
- whether the password is configured (present or missing, never the value)
- the last run result
- a **Send me a test email** button

## One-time setup

Do these in order. Steps 1–4 need a Firebase/Google Cloud owner; step 6 needs an MFA administrator.

1. **Create a Gmail app password.** Sign in to the sending Gmail account.
   - Turn on 2-Step Verification if it is off.
   - Open <https://myaccount.google.com/apppasswords>, create a password named "WatershedCrew digest", and copy the 16 letters.

2. **Store it as a Functions secret.** Paste the password when prompted. It is not echoed or saved to disk:

   ```bash
   npx firebase functions:secrets:set GMAIL_APP_PASSWORD --project tillerystreettrail
   ```

   The backend deploy fails until this secret exists, because three Functions bind it.

3. **Create the push key.**
   - In the Firebase console, go to **Project settings → Cloud Messaging → Web Push certificates** and choose **Generate key pair**.
   - Copy the public key into the GitHub Environment variable `VITE_FIREBASE_VAPID_KEY` for `production`, `staging`, and `development`.
   - For local builds, also put it in `app/.env.local`.
   - The key is public; without it the site simply reports that push is not available.

4. **Grant the runtime permissions.**
   - Run `node scripts/security-cloud.mjs provision --apply` to create `tsv-notify`. This grants Firestore access, Auth read access for verified email addresses, FCM sending, Eventarc delivery, and read access to the Gmail secret.
   - If the deploy service account's *Service Account User* role is granted per account rather than project-wide, also grant it on `tsv-notify`.

5. **Deploy.**
   - Run **Deploy Firebase Backend** (this adds 10 Functions, for 84 total).
   - Run `node scripts/security-cloud.mjs provision --apply` once more so the three new Cloud Run services accept the `tsv-notify` identity.
   - Then run **Deploy Firebase Hosting**.

6. **Turn on the digest.**
   - Open **Admin → Mailing → Daily digest email**.
   - Enter the sending Gmail address (it must match the account from step 1), check **Send the daily digest**, and **Save settings**.
   - Then choose **Send me a test email**.

7. **Optional cleanup policies.** Each digest run already deletes digest lines older than three days. TTL policies also clear dedupe markers automatically:

   ```bash
   gcloud firestore fields ttls update expireAt --collection-group=notificationDigestItems --enable-ttl --project=tillerystreettrail
   gcloud firestore fields ttls update expireAt --collection-group=notificationDispatches --enable-ttl --project=tillerystreettrail
   ```

## Replacing the Gmail password

1. Create a new app password.
2. Rerun step 2.
3. Redeploy `sendDailyDigest`, `getEmailDeliverySettings`, and `sendTestEmail` (deployed Functions keep the secret version they were deployed with).
4. Revoke the old app password in the Google account.

## Member instructions

- **Computer or Android:** Profile → Notifications → **Turn on**, accept the browser prompt, then tick the topics to push.
- **iPhone/iPad (iOS 16.4+):** in Safari tap **Share → Add to Home Screen**, open WatershedCrew from the Home Screen, sign in, then **Turn on** in Profile → Notifications.
- **Daily email:** tick the **Daily email** boxes. It goes to the account's verified email address.

## Manual testing

### Local emulator preview

Run `npm run preview:local` and open the URL printed as **LOCAL TEST PREVIEW**. Keep that process running. It builds the app and Functions together, uses disposable demo data, and automatically verifies new test accounts. Use fake email addresses and test passwords.

- Open **Profile → Notifications**. New accounts should start with every topic off. Change one topic, wait for **Saved**, and reload to confirm it persists.
- Push reports that it is unavailable in emulator mode. Daily email choices are available only when the emulator's `notificationConfig/email` has a valid sender address and `digestEnabled: true`; this is separate from live admin settings.
- Forum and event triggers can queue digest items in the emulator, but the browser cannot read that server-only queue directly. Inspect `notificationDigestItems` through emulator admin tooling, or use the notification E2E tests to check delivery counts and retry behavior.
- This preview does **not** deliver real push or Gmail messages. The local mailer renders messages without sending them, and the daily schedule does not run automatically in the emulator.

### Real push and email delivery

Complete the one-time setup above first. Use two verified test members in separate normal browser profiles: **A** receives notifications and **B** creates activity. Use an MFA administrator for event creation and moderation.

1. As A, open **Profile → Notifications**, choose **Turn on**, allow browser notifications, and enable one **Push** topic at a time. Reload to check persistence. For iPhone/iPad, use the installed Home Screen app.
2. Test each topic with a clearly named item:
   - **Replies to my forum threads:** A starts a thread; B replies. A should receive one alert. A's own reply should not notify A.
   - **New forum posts:** B publishes a post. A should receive one alert; B's own post should not notify B for this topic.
   - **New volunteer events:** the administrator creates an event. A should receive one alert. Editing that existing event should not create another new-event alert.
3. Repeat with A's site tab closed but the browser running. Check the leaf-and-creek icon, click the notification, and confirm it opens the intended thread or event. Dismiss each alert before the next check: alerts for the same topic and link share a notification tag and may replace one another.
4. Turn a topic off and create another matching item. Expect no alert for that topic. Also verify that pending moderated posts/replies alert only after approval, and that signing out stops push on that browser.
5. Under **Admin → Mailing → Daily digest email**, use **Send me a test email** and check the administrator's inbox and spam folder. This verifies SMTP delivery, not the member digest queue.
6. As A, enable **Daily email** for the desired topics; then create several matching items as B/admin. At **7 PM Central**, expect one combined email with those updates and working links. A day with no new items should produce no email. Turning a topic off before the run should exclude its queued updates.

The transactional race/retry checks belong in `npm run test:e2e`; manual clicks cannot reliably reproduce those timing windows. The external-provider acknowledgement limitation described above still applies.

## Troubleshooting

- **"Gmail rejected the sign-in"**: the sender address does not match the app password's account, or the app password was revoked.
- **The admin panel says the password is not set up**: the secret's latest version is empty. Set it again (step 2) and redeploy the three Functions that bind it.
- **Push button missing**: `VITE_FIREBASE_VAPID_KEY` was not set when Hosting was built, or the browser blocks notifications for the site.
