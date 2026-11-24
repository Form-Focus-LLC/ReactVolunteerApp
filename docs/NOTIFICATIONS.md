# Member notifications: browser push and deferred daily email digest

Members can opt in, per topic, to **push notifications** in their browser (Chrome, Edge, Firefox, Safari; Android; iPhone/iPad after **Add to Home Screen**). The daily digest email code is present, but member email controls and live email delivery are deferred until the sender setup is complete.

Public feedback is also retained in the MFA-admin message inbox. The `notifyFeedbackByEmail` Firestore trigger uses the project's Brevo API key to send a plain-text notification to `tilleryvolunteeradmin@gmail.com` from the verified site sender. If the visitor provides an email address, it is set as Reply-To. This path is independent of newsletter campaign sending and the SMTP digest switch. The feedback document records whether Brevo accepted the notification; if delivery is unavailable or unconfirmed, the admin inbox remains the source of the submission. The trigger does not automatically retry an uncertain provider outcome, avoiding duplicate notifications.

Topics: replies in threads the member started or replied in, new forum posts, and new volunteer events. Everything is off by default. Members manage push under **Profile → Notifications**.

For real-service preview testing, use the separate development project described in [DEVELOPMENT_FIREBASE.md](DEVELOPMENT_FIREBASE.md). Its email delivery stays disabled until its Brevo SMTP key and login are configured; browser push does not depend on email delivery.

## Cost

- Push goes through Firebase Cloud Messaging, which has no per-message charge.
- Three new Functions run on the Blaze plan's free invocation allowance at this site's volume.
- Brevo's free transactional plan currently allows 300 email sends per day. The digest stops at 250 emails per run to leave room for test messages, and holds the rest until the next day. The sender domain and Cloud DNS have separate costs.

## How it works

| Piece | Where |
| --- | --- |
| Topics, defaults, message and digest wording | `shared/src/notifications.ts` |
| Preferences, push-token, and admin email callables | `functions/src/callables/notifications.ts` |
| Forum/event triggers and the 7 PM digest | `functions/src/triggers/notifications.ts` |
| Push delivery, digest queue, dedupe markers | `functions/src/lib/notify.ts` |
| Transactional ownership and expired-worker checks | `functions/src/lib/notificationLease.ts` |
| Brevo SMTP and the `BREVO_SMTP_KEY` secret | `functions/src/lib/mailer.ts` |
| Member settings card | `app/src/components/user/NotificationSettings.tsx` |
| Admin digest settings (Mailing tab) | `app/src/components/admin/AdminEmailSettings.tsx` |
| Push-only service worker, install manifest, icons | `app/public/sw.js`, `app/public/manifest.webmanifest`, `app/public/icons/` |

- A reply notifies the thread starter and earlier repliers, never the replier. Anonymous authors are resolved server-side through `forumAuthors`, and the message shows only the public anonymous label.
- Replies from moderated members announce when an admin approves them. Posts announce when they first become approved, and `notificationDispatches` stops a re-approved post from being announced twice.
- Dispatch ownership is acquired in a Firestore transaction. Failed dispatches release their claim, and the forum/event triggers retry failures. Completed dispatches stay deduplicated; a crashed worker's claim can be reclaimed after ten minutes. The forum/event triggers and daily digest have a 540-second execution limit, shorter than the lease; `verify:runtime-identities` checks this boundary and the retry settings.
- A digest queue item and its delivery receipt commit in the same transaction. Retrying a partially completed dispatch cannot duplicate items or recreate ones already consumed by a digest. Acknowledged push tokens also retain receipts, so partial FCM failures retry only the remaining tokens.
- The daily digest takes a transactional lock before reading its queue. Overlapping runs skip sending; exceptions release the lock, and abandoned locks expire. Queue removal checks ownership in its transaction so an expired worker cannot delete another worker's work.
- Firestore rules deny all client access to `notificationSettings`, `notificationTokens`, `notificationDigestItems`, `notificationDispatches`, and `notificationConfig`. Clients go through the callables.
- The notification Functions run as the dedicated `tsv-notify` service account. Only it should read `BREVO_SMTP_KEY`, and only `sendDailyDigest`, `getEmailDeliverySettings`, and `sendTestEmail` bind that secret when email delivery is enabled. `npm run verify:runtime-identities` enforces the binding inventory.
- Signing out turns off push on that browser. Deleting an account removes the member's settings, push registrations, and queued digest lines.

### Delivery boundary and regression tests

Firestore ownership, receipts, and queue writes are atomic. Brevo SMTP and FCM are external services and cannot participate in those transactions: if a provider accepts a message and the process dies before recording the acknowledgement, a retry may send it again. This is not an exactly-once delivery guarantee. A failed digest retains its items for the next daily run; no automatic SMTP retry is configured. Delivery receipts contain hashed recipient identifiers and expire with the dispatch TTL policy.

`npm run test:e2e` includes `app/tests/e2e/notification-delivery.spec.ts`. These regression tests use real emulator transactions and replace only FCM/SMTP delivery. They cover overlapping dispatch/digest workers, failure recovery, expired-owner fencing, partial queue/FCM completion, consumed-item deduplication, and opt-out behavior.

## Why the Brevo SMTP key is not entered in the admin panel

The Brevo SMTP key can send mail for the account. If the panel accepted it, the key would pass through browsers and be stored in Firestore, where database exports, backups, and any future rules mistake could expose it. Instead it belongs in Google Secret Manager, readable only by `tsv-notify`.

The admin panel manages everything else:

- the sender address
- the sender name
- the on/off switch
- whether the SMTP login and key are configured (never their values)
- the last run result
- a **Send me a test email** button

## One-time setup

Do these in order. Domain/DNS and Brevo setup need their respective account owners; the final admin step needs an MFA administrator.

1. **Authenticate the sender domain.** In Brevo, add `tillerystreetvolunteers.org` under **Settings → Senders, Domains, IPs → Domains**. Add the exact ownership, DKIM, and DMARC records Brevo displays to the domain's Cloud DNS zone. Wait until Brevo reports the domain authenticated. Then create `no-reply@tillerystreetvolunteers.org` as a sender. Brevo [automatically verifies senders on an authenticated domain](https://help.brevo.com/hc/en-us/articles/208836149-Create-a-new-sender-From-name-and-From-email).

2. **Prepare SMTP access.** Under **Brevo → Settings → SMTP & API**, copy the SMTP **login** and generate an SMTP **key** (not an API key). Put the login in the Functions environment as `BREVO_SMTP_LOGIN`; it is not the no-reply sender address. Keep the key out of the repository, chat, browser settings, and Firestore. Brevo may require [transactional sending activation](https://help.brevo.com/hc/en-us/articles/115000188150-Troubleshooting-Issues-with-Brevo-SMTP) for a new account.

3. **Store the project-specific secret and review its access.** Each Firebase project needs its own `BREVO_SMTP_KEY` secret. Grant only that project's `tsv-notify` runtime identity `roles/secretmanager.secretAccessor` on that secret; the deployment identity may need metadata-only `roles/secretmanager.viewer`. These are persistent IAM changes and should be reviewed before applying. Never copy a production key into dev automatically. The backend deployment fails if it binds a missing secret.

4. **Deploy the dev backend first.** Keep `WATERSHED_EMAIL_ENABLED=false` in `functions/.env.tillerystreettrail-dev` until the dev secret exists. Set `BREVO_SMTP_LOGIN` there, then set the flag to `true` and deploy the dev Functions. Keep production email disabled until its own Brevo secret and `BREVO_SMTP_LOGIN` are ready; set the same flag to enable its secret binding. The existing push VAPID key is separate from SMTP.

5. **Send a test, then enable the digest.** Open **Admin → Mailing → Daily digest email** on dev, save `no-reply@tillerystreetvolunteers.org` as the verified sender, and choose **Send me a test email**. Confirm inbox receipt and Brevo's transaction log. Only then check **Send the daily digest** and save. Repeat for production after the dev flow works.

6. **Optional cleanup policies.** Each digest run already deletes digest lines older than three days. TTL policies also clear dedupe markers automatically:

   ```bash
   gcloud firestore fields ttls update expireAt --collection-group=notificationDigestItems --enable-ttl --project=tillerystreettrail
   gcloud firestore fields ttls update expireAt --collection-group=notificationDispatches --enable-ttl --project=tillerystreettrail
   ```

## Rotating the Brevo SMTP key

1. Generate a new SMTP key in Brevo and update the project's `BREVO_SMTP_KEY` secret.
2. Keep the same SMTP login unless Brevo changes it.
3. Redeploy `sendDailyDigest`, `getEmailDeliverySettings`, and `sendTestEmail` (deployed Functions keep the secret version they were deployed with).
4. Confirm a test message, then revoke the old SMTP key in Brevo.

## Member instructions

- **Computer or Android:** Profile → Notifications → **Turn on**, accept the browser prompt, then tick the topics to push.
- **iPhone/iPad (iOS 16.4+):** in Safari tap **Share → Add to Home Screen**, open WatershedCrew from the Home Screen, sign in, then **Turn on** in Profile → Notifications.
Daily email choices are currently hidden from members.

## Manual testing

### Local emulator preview

Run `npm run preview:local` and open the URL printed as **LOCAL TEST PREVIEW**. Keep that process running. It builds the app and Functions together, uses disposable demo data, and automatically verifies new test accounts. Use fake email addresses and test passwords.

- Open **Profile → Notifications**. New accounts should start with every topic off. Change one topic, wait for **Saved**, and reload to confirm it persists.
- Push reports that it is unavailable in emulator mode. Member email choices are hidden; the backend digest queue can still be exercised by the notification E2E tests.
- Forum and event triggers can queue digest items in the emulator, but the browser cannot read that server-only queue directly. Inspect `notificationDigestItems` through emulator admin tooling, or use the notification E2E tests to check delivery counts and retry behavior.
- This preview does **not** deliver real push or Brevo messages. The local mailer renders messages without sending them, and the daily schedule does not run automatically in the emulator.

### Real push delivery

Use two verified test members in separate normal browser profiles: **A** receives notifications and **B** creates activity. Use an MFA administrator for event creation and moderation.

1. As A, open **Profile → Notifications**, choose **Turn on**, allow browser notifications, and enable one **Push** topic at a time. Reload to check persistence. For iPhone/iPad, use the installed Home Screen app.
2. Test each topic with a clearly named item:
   - **Replies to my forum threads:** A starts a thread; B replies. A should receive one alert. A's own reply should not notify A.
   - **New forum posts:** B publishes a post. A should receive one alert; B's own post should not notify B for this topic.
   - **New volunteer events:** the administrator creates an event. A should receive one alert. Editing that existing event should not create another new-event alert.
3. Repeat with A's site tab closed but the browser running. Check the leaf-and-creek icon, click the notification, and confirm it opens the intended thread or event. Dismiss each alert before the next check: alerts for the same topic and link share a notification tag and may replace one another.
4. Turn a topic off and create another matching item. Expect no alert for that topic. Also verify that pending moderated posts/replies alert only after approval, and that signing out stops push on that browser.

After the one-time Brevo setup and member email controls are enabled, test the administrator's **Send me a test email** action and a member's 7 PM Central digest separately. Those live email checks are deferred for now.

The transactional race/retry checks belong in `npm run test:e2e`; manual clicks cannot reliably reproduce those timing windows. The external-provider acknowledgement limitation described above still applies.

## Troubleshooting

### Production newsletter rollout (2026-11-01)

The website uses single opt-in: new signups receive a persistent success message
after the backend accepts the request. The owner approved existing list consent;
the operator migration records that attestation without inventing mailbox
verification or overriding prior opt-outs, archives, deletion markers, or explicit
newsletter permission refusals. Event reminders retain their separate permission.

The production API key is separate from dev. Restricted permissions: Email
campaigns All, Contacts All, Webhooks Read/write, Account Read, Transactional email
Read, everything else None. Dev reminder-send tests additionally need
Transactional email All. Never paste keys into source or logs.

`WATERSHED_NEWSLETTERS_ENABLED=true` binds the API secret but does **not** enable
newsletter sending. The server-only `systemState/newsletterDelivery` record also
requires `enabled=true`, verified tracking settings, provider folder/list IDs,
and a hashed webhook secret. The switch applies to both subscriber sends and
immediate/scheduled newsletter test emails. Unresolved suppression synchronization
also blocks delivery. Deployment has 98 Functions; the API key is bound to
`getNewsletterDraft`, `sendNewsletterTest`, `dispatchScheduledEmails`,
`getMailingContactHistory`, `sendNewsletter`, `unsubscribeNewsletter`, and
`reconcileNewsletterContacts`. Only the notify identity receives secret access.

Run `FIREBASE_PROJECT_ID=tillerystreettrail node scripts/prepare-newsletter-production.mjs`
for a read-only preflight. After checking the output, `--apply --confirm-no-tracking
--approve-existing` prepares the isolated production folder/list, authenticated
suppression webhook, owner-approved legacy consent, and Cloud Monitoring failure
alerts to `m.johnsonatx@gmail.com`. It deliberately leaves sending **off**. The
operator uses existing ADC and Firebase CLI authentication; no JSON service-account
credential or copied development key is required.

Before enabling delivery, verify Brevo per-contact pixel tracking consent is
enabled and tracking for unknown consent is No. Sync always writes
`_PIXEL_TRACKING_CONSENT=false` and reads it back, failing closed if Brevo ignores
it. Open/click events are excluded from application delivery history; no analytics
webhook events are subscribed. Anonymous tracking is not equivalent to off.

An admin must save a draft, select Newsletter recipients, and explicitly confirm
the subscriber-send action. The server resolves canonical consent and suppression,
checks Brevo blocks without clearing them, and builds a new list per send attempt.
The rollout limit is 200 unique recipients. One revision cannot be submitted
twice; pending/unknown results block further sends even after draft edits.
`accepted` means provider acceptance, not confirmed inbox delivery. No automatic
retry of the irreversible send endpoint is allowed.

Unsubscribe links use random 256-bit bearer tokens in URL fragments. The public
`/newsletter/unsubscribe` page requires a deliberate click (not a GET side effect)
and shows persistent success only after the backend confirms the opt-out. It has
no analytics or reCAPTCHA initialization. Tokens and recipient mappings are
server-only; mailing/account deletion removes their local mappings. Newsletter
unsubscribes preserve reminders; hard-bounce blocks apply to both. Legacy/global
suppression always takes precedence. The authenticated webhook is replay-safe;
reconciliation checks up to 25 address-index records every 15 minutes.
It first retries up to 25 pending suppressions and clears their delivery block
only after a provider readback verifies the block (or the contact is absent).
Repeated or concurrent opt-outs cannot clear a newer pending synchronization.

Subscriber dispatch takes an exclusive preparation lease, rechecks/removes
ineligible provider-list members, then atomically authorizes dispatch only if the
suppression generation and delivery settings have not changed. Opt-outs committed
before that authorization invalidate the prepared campaign. An opt-out after the
dispatch authorization cannot recall mail already being submitted to the provider;
there is no distributed transaction with Brevo and no automatic resend after an
ambiguous result.

Completed test-attempt records are kept for 90 days. Completed subscriber-attempt
message copies and subjects are removed after 90 days, actor UIDs after 365 days;
minimal request/campaign outcome records remain to prevent replay. Pending/unknown
attempts retain reconciliation evidence until an operator resolves them. A bounded
50-record scan per history collection runs with reconciliation, including legacy
records. Administrator audit records expire after 365 days using Firestore TTL;
existing records need the reviewed `scripts/backfill-admin-audit-expiry.mjs` migration.
Reusable private templates remain until an administrator deletes them because
they are active reusable assets, not delivery logs.

Release gates: focused mailing unit/browser/emulator tests, runtime-identity and
development-isolation checks, full GitHub CI, production backend deployment, then
frontend deployment for the verified revision. Keep the sending switch off until
the live unsubscribe page, webhook authentication, provider synchronization, and
alert configuration are verified. Rollback uses the last known functioning
release; do not remove suppression records or clear unknown-send guards.
After deploying the backend and frontend, run the reconciliation Scheduler job,
then the same operator script with `--verify-live`. `--verify-live --enable`
checks the live HTTP boundaries, webhook, recent synchronization, no-tracking
attributes, unsubscribe links, and alert policy before enabling the send button.
It does not send a newsletter.

The owner authorized production newsletter delivery on November 2, 2026. Keep
`systemState/newsletterDelivery.enabled=false` through the backend and Hosting
deployments and live checks, then enable it through `--verify-live --enable`.
Enabling the switch does not itself send a newsletter or test email; those
remain deliberate administrator actions.

Local validation before CI: 473 application tests, 14 focused mailing browser/
emulator tests, and 27 desktop tests passed. The Linux AppImage was rebuilt with
Electron 44.10.1; its SHA-256 is
`058865bd7a290a3da84b06d2347e7b724ddf09607bb9ff08a9dbe526c5012629`.
Production dependency audits found zero vulnerabilities. Desktop packaging-only
dependencies retain moderate minimatch advisories; the packaging audit blocks
high/critical findings. The AppImage build is not evidence of distribution or
authenticated desktop use.

### Admin newsletter API (earlier test-only milestone)

Admin → Mailing → Newsletter editor uses Brevo's **campaign API**, independently
of the SMTP digest panel. It saves one shared current draft, renders plain text
as escaped HTML, and sends a test only to the authenticated MFA administrator's
verified email. Subject limit: 150 characters; message limit: 20,000 characters.
Saving does not contact Brevo. A stale draft revision cannot overwrite another
administrator's changes or be sent without reloading.

- Credential: `BREVO_API_KEY` in the target project's Secret Manager, bound only
  to `getNewsletterDraft`, `sendNewsletterTest`, `dispatchScheduledEmails`, and
  `getMailingContactHistory`. The `tsv-notify` runtime has
  secret-specific accessor permission. `saveNewsletterDraft` has no secret access.
- Enable declaration with `WATERSHED_NEWSLETTERS_ENABLED=true` only after that
  project's key exists. This is separate from `WATERSHED_EMAIL_ENABLED` (SMTP).
  Dev is configured; production is not enabled by this change.
- Restricted Brevo key permissions: Account Read, Email campaigns All, Contacts
  All for planned recipient integration, Transactional email All for event
  reminder tests; both SMS permissions None. The current
  sending implementation does not import or change Brevo contacts. The contact
  history refresh reads a matching contact's campaign statistics.
- Sender: Friends of Tillery Street <no-reply@tillerystreetvolunteers.org>.
- Tests create a clearly labeled Brevo draft **without recipients or schedule**,
  then call `sendTest` with exactly one explicit address. No `sendNow` endpoint,
  subscriber syncing or subscriber sends are implemented. Event reminder tests
  use the separate transactional API endpoint, not an SMTP credential.
- Emulators never contact Brevo, even if credentials are present. No emulator
  API-key override is needed: omit the enable flag when running demo suites.
- Test status `accepted` means Brevo accepted the request, **not** inbox delivery.
  `simulated` means no email was sent. Check inbox/spam manually after acceptance.
- `newsletterDrafts/current` and `newsletterTestAttempts/{requestId}` are
  server-only under the existing default-deny Firestore rules. Attempts are
  recorded before provider calls. The same request ID never triggers another
  send. Unknown/pending results block new tests even after editing the draft.
- If a request ends `unknown` or remains `pending`, an operator must reconcile
  its request ID/campaign ID against Brevo before changing the stored outcome.
  Never clear the guard merely to retry. No automatic resend or timeout reclaim.
- After rotating the API key, redeploy all four secret-bound newsletter Functions.
  Keep the key out of source, browser bundles, logs and Firestore documents.

Before production subscriber sends, finish provider opt-in and
suppression reconciliation, unsubscribe handling, final confirmation and campaign
status tracking. Verify a real test in the inbox and Brevo first.

### Formatted newsletter editing

The shared web/desktop editor uses Tiptap for bold, italic, underline,
strikethrough, headings, quotes, bullet/numbered lists, links and undo/redo.
The integration uses [Tiptap React](https://tiptap.dev/docs/editor/getting-started/install/react)
with [StarterKit](https://tiptap.dev/docs/editor/extensions/functionality/starterkit)
and the [Image extension](https://tiptap.dev/docs/editor/extensions/nodes/image).
Drafts and scheduled newsletter tests retain the structured `richDoc`; legacy
plain text is converted literally, never interpreted as HTML. Old clients must
refresh/restart before changing a formatted draft or schedule.

Images/graphics can be inserted using **Image URL** with a public HTTPS URL and
required descriptive alt text. Direct uploads and an image library are not yet
implemented. Do not use private documents or signed/expiring URLs. Image hosts
receive image requests, and recipients' email clients can block images.
Limits: eight images, 20,000 text characters, 2,000 nodes and 12 nesting levels.
The backend validates a bounded document vocabulary and renders whitelisted HTML
with inline email styles; arbitrary HTML/CSS/scripts are not accepted. The same
renderer powers the preview. Email-client rendering still needs inbox checks.

The Hosting configuration permits public HTTPS image sources for these previews.
For the requested production rollout, the same image-only policy is now included
in production configuration. Script, frame and style policies remain unchanged.

### Mailing recipients and groups (dev preview deployed; user acceptance pending)

- The shared web/desktop composer now has **To — mailing contacts and groups**.
  Choose a message type, select individuals and/or custom groups, remove selected
  chips, and **Review recipient count**. Save persists this audience with the
  draft revision. The reviewed count deduplicates normalized addresses and
  excludes deleted, archived, unsubscribed, suppressed and non-consenting rows.
  An explicit topic opt-out on any duplicate record excludes that address for
  the topic even if another duplicate says opted in.
  Selected groups are dynamic; a future send must resolve current membership and
  permissions again, not trust a previously displayed count. Up to 200 explicit
  contacts, 50 groups, and a bounded 10,000-contact review are supported.
- **Create group**, filter by group, then select contacts and use **Groups /
  permissions** to add/remove memberships. Membership is organizational, not
  consent. Newsletter and event-reminder permissions are independent. Enabling
  either requires the admin to attest permission and record its source; the
  change records actor/time. It never clears a global unsubscribe or archive.
- CSV import offers newsletters only, reminders only, or both. This applies only
  to new contacts, with explicit confirmation/source. Separate files are needed
  for different permission sets. Old contacts without explicit preferences are
  excluded until reviewed; no bulk backfill or inferred opt-in is performed.
  New public newsletter signups grant newsletter permission only.
- **Delete** / **Delete selected** is distinct from archive. A confirmation names
  the targets and requires a second checkbox. It permanently removes selected
  mailing records, cached reports, and local newsletter-test/schedule history
  for their normalized addresses, including pending scheduled jobs. It clears
  a matching last-test summary but never deletes Firebase Auth logins, profiles,
  RSVPs or Brevo-held records. It is not an all-system privacy-erasure request.
  Pending/dispatching/unknown provider attempts must be reconciled first.
- Deletion retains only `mailingSuppressions/{sha256-derived-id}` with reason
  `admin-deletion`; no raw address, name, user ID or email history is stored there.
  This hash is still pseudonymous data, not anonymous data. Import, signup,
  audience review, API test sends and scheduled dispatch consult the marker.
  Re-import, group membership and permission edits cannot clear it. An address
  cannot re-subscribe through the normal form after deletion; a future verified
  re-consent/reinstatement flow is required. Other user notification preferences
  and external/provider lists are separate systems.
- Deletion is resumable per record, not atomic across a whole selected batch;
  errors explicitly warn that earlier selected contacts may already be removed.
  Refresh and retry remaining records. Each address is limited to 200 test and
  200 schedule history records per removal; larger histories need managed cleanup.
- Groups and suppression records remain server-only with default-deny rules.
  The existing admin/MFA callable handles changes; no new IAM recipients,
  Function exports or client write permissions were added.

**Sending remains test-only.** The To field stores a real draft audience but does
not route the test to those people. Provider suppression synchronization,
unsubscribe handling and a final subscriber-send confirmation are still needed
before enabling subscriber campaigns. No real contacts were removed or emailed
while building these controls. The matching dev Functions and preview were
deployed November 1, 2026. Desktop renderer/Electron outputs were rebuilt against
the dev backend and preview URL; restart the desktop development process to load
them. No distributable installer was packaged.

Live readback: all 11 scoped Functions are ACTIVE on dev-owned identities,
including `managemailingcontacts-00002-yeh`, `manageemailschedule-00002-lom`, and
`dispatchscheduledemails-00003-kec`. The dispatcher scheduler is ENABLED, every
five minutes, America/Chicago. The preview is Hosting version `11430c5a289c4d68`,
released `2026-11-01T05:25:04.606Z`; its index and AdminView asset SHA-256 hashes
match the local build. Dev HTTPS-image CSP and dev-only Functions origin were
verified. Main dev Hosting remains `0703b60373d2deb9`; production was not deployed.
This verifies release/configuration, not a new real inbox delivery or deletion of
real contacts. Subscriber sending remains disabled.

Local validation (November 1): 459 app unit tests, 24 desktop tests, 19 focused
emulator/browser cases, lint and app/backend/desktop typechecks, web/desktop
builds, and the 94-Function identity/isolation checks passed. After the editor's
selection/save-state fix, all 11 directly affected unit cases and the 19 browser/
emulator cases passed again. The mailing browser flow covers
group creation/membership, recipient review, formatted draft/image reload, deletion confirmation,
Escape cancellation/focus return, and an automated WCAG A/AA scan with no detected
violations. This is scoped automated evidence, not a certification of the whole
site's accessibility or live subscriber delivery.
Known emulator credential-discovery and poll-secret lookup warnings remain on
the chore list; this run does not close those isolation/override chores.

### Mailing contact lifecycle (dev preview deployed; live acceptance pending)

Web and desktop share these controls in Admin → Mailing:

- **Cancel import** clears local file review/dry-run state without a server call.
  After a save has been attempted, it resolves cancellation using a server-side
  request ID. Completion and cancellation contend on the same
  transaction record. If saving already completed, the UI reports that outcome;
  cancellation cannot roll back an already committed import. A lost response
  can be retried with the same request ID. Closing the tab alone is not a
  confirmed cancellation.
- Select up to 200 contacts and **Archive selected**, then confirm. Archive
  retains the record, original consent, upload date and history. Archived entries
  are excluded from normal list views and exports, and cannot be revived by CSV
  re-import or public signup. This does not delete user accounts. Explicit
  account deletion remains a separate privacy workflow and removes linked data.
- **Link selected profiles** requires exact normalized email ownership verified
  by Firebase Auth and a matching existing profile. Names alone never match.
  New CSV entries link automatically when eligible; verified account setup/email
  sync also links normalized existing entries. Use manual linking for older
  mixed-case records. Conflicting prior user links remain unchanged.
- `contactId` equals the linked user's UID; standalone contacts use their mailing
  record ID. The underlying document ID stays stable to preserve history. The
  Users tab shows linkage, and Mailing links back to the user profile. Linking
  never grants access, creates a login, subscribes an account, or resets dates.
- Added/uploaded dates and import batch IDs are shown per entry. Unknown legacy
  dates remain unknown rather than being backfilled with an invented timestamp.
- **Email history** combines this backend's recorded newsletter tests and
  scheduled emails for the exact normalized address. Refresh reads only the
  stored message/campaign ID belonging to that address. Reports are cached under
  the contact and retained when archived; no message bodies or tracking IPs are
  copied. Views are bounded and visibly flag truncation. Historical SMTP digest
  sends and messages sent elsewhere are not included.
- Brevo [transactional events](https://developers.brevo.com/reference/get-email-event-report)
  and [contact campaign statistics](https://developers.brevo.com/reference/get-contact-info)
  provide a limited reporting window; refresh requests the available recent
  history, not an all-time delivery guarantee. Test recipients absent from Brevo
  Contacts may have no campaign statistics. Accepted is not delivered, and opens
  or clicks are not proof of readership. Reports refresh manually; no webhook or
  automatic subscriber sending is introduced here.

`manageMailingContacts` and `importContactsCsv` use the existing identity runtime
for verified Auth lookups. `getMailingContactHistory` uses the notify runtime and
API secret. All require a verified MFA admin. Import-run markers and cached
history stay server-only under existing default-deny rules. Emulators do not
contact Brevo. These changes are deployed to the dev backend and existing
`csv-pdf-review` preview; real-user acceptance remains pending.

Dev release verification (October 31 Central / November 1 UTC): all 12 affected
Functions read back ACTIVE with dev-owned identities. Scheduler revision
`dispatchscheduledemails-00002-xuv` checks current Auth admin claims rather than
the profile display role. The notify runtime already had Auth Viewer; no new IAM
grants were needed. Hosting preview version `47efddb10ea9b6e3` has matching local
HTML/admin-bundle hashes and dev CSP; the main dev channel remained at
`0703b60373d2deb9`. Production was not targeted. All three previously cancelled
tests retain their status and original timestamps; none were replayed.

Validation: 449 app unit tests, 23 desktop tests, 13 focused emulator cases,
lint/typechecks, web build and isolation checks passed. A **new** scheduled test
and inbox confirmation are still required; deploy success is not delivery proof.

### Scheduled newsletters and event reminders (dev-only tests)

Web and Electron desktop admin consoles share the newsletter editor and schedule
queue. An installed desktop executable needs a rebuilt release to include new UI.
Scheduling is restricted to `tillerystreettrail-dev` and local emulators;
production and subscriber sending remain disabled.

- Save a newsletter draft, choose a Central date/time, confirm your verified
  admin recipient, then schedule. Pending tests have independent content
  snapshots. Edit or cancel them in the same panel. DST-skipped/repeated hours
  are rejected rather than guessed. Scheduling supports up to one year ahead.
- The website's dev-admin RSVP flow has an unchecked reminder opt-in. It uses
  the verified account email, never the free-form RSVP address. Reminders are
  due at **9 AM America/Chicago the calendar day before** the event. Moving an
  event moves pending reminders; deleting/cancelling the event or RSVP stops
  them. Admins can cancel a reminder in the queue without cancelling the RSVP.
- `manageEmailSchedule` requires verified admin + MFA/App Check, including the
  desktop MFA handoff. `emailSchedules` is server-only under default-deny rules.
- `dispatchScheduledEmails` checks every five minutes, at most ten jobs per run.
  It rechecks the current Firebase Auth admin claim, verified address, enabled
  account, profile safety and event/RSVP consent. The profile's display `role`
  is not an authorization source. Auth lookup infrastructure failures leave the
  job pending; they do not cancel it or claim a send. Jobs more than
  30 minutes late become `missed`, without catch-up sends. Delivery is not
  guaranteed at the exact minute. `syncEventEmailSchedules` re-reads current
  events so retried/out-of-order triggers cannot restore outdated dates.
- A transaction claims each job before contacting Brevo. Overlapping workers
  cannot resend it. `dispatching` and `unknown` require manual Brevo reconciliation
  and are never automatically reclaimed. Cancellation cannot recall a claimed
  job. `accepted` means provider acceptance, not confirmed inbox delivery.
- Both message types use the API key; the older SMTP digest panel is separate.
  No SMTP setup is needed for these tests. Emulators never contact Brevo.
- Live acceptance: schedule a dev newsletter test at least five minutes ahead,
  refresh its status, and confirm inbox receipt. Separately test a future RSVP
  reminder. The user confirmed both the earlier immediate newsletter test and
  the scheduled newsletter test arrived on October 31, 2026. This verifies that
  dev test path, not subscriber delivery or a future RSVP reminder.

- **"Brevo rejected the SMTP login or key"**: use the SMTP login and SMTP key from Brevo's SMTP & API page, not the sender address or an API key. Check whether Brevo has activated transactional sending.
- **The admin panel says Brevo SMTP is not configured**: the deployed Functions are missing `BREVO_SMTP_LOGIN` or a nonempty `BREVO_SMTP_KEY`. Correct the missing setting and redeploy the three Functions that bind the secret.
- **Push button missing**: `VITE_FIREBASE_VAPID_KEY` was not set when Hosting was built, or the browser blocks notifications for the site.

### Newsletter workspace and template library (dev review)

Mailing now has Newsletter, Templates, Sent history, Contacts, Groups, and Email
settings sections. Newsletter uses Details, Content, and Review & send steps.
The current draft stays mounted when switching Mailing sections. Preview text
is persisted and included as an inbox preheader in outgoing email.

The Field Notes starter adapts the owner-supplied designs under
`docs/design/newsletter/`. It supports section visibility, ordering, duplication,
events, impact figures, stories, photos, resource links, and phone/desktop
preview. Unfinished starter prompts block subscriber sending. Test emails stay
restricted to the verified MFA administrator's address.

Templates can be imported from HTML or newsletter JSON and saved to a private
Storage library. Editable Field Notes HTML imports preserve its structured data;
other HTML is reduced to supported formatting. Scripts are never executed.
Templates are copied into drafts only after explicit replacement confirmation;
recipient selection is preserved. Image URLs retain the existing first-party
hosting and description requirements.

Sent history pages through server-recorded newsletter attempts and immediate
tests. It distinguishes provider acceptance from delivery and includes failed,
pending, and unknown outcomes. New attempts retain immutable content snapshots;
older records without snapshots show that limitation instead of borrowing the
current draft. Individual delivery reports remain under each contact's history.
All history calls use the existing MFA-admin newsletter callable; clients retain
no direct Firestore access to these server-only records.
