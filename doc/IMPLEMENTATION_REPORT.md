# Watershed Volunteer Platform - Feature Implementation & Security Report

## 1. Executive Summary

This report documents the architectural extensions, defensive security implementations, and functional enhancements added to the Watershed Volunteer platform prior to the upcoming soft launch.

Key areas extended:
- **Events & Media**: Added full support for administrative image uploads, client-side & Storage rules validation (JPEG, PNG, WebP, max 5 MB), trusted scoped paths, cover thumbnails on cards, gallery view with captions, real-time upload progress with Crashlytics error logging, and cloud storage cleanup.
- **Event Questions & Discussion**: Embedded a mini-forum comments dropdown in each event card with member-only authoring, anonymous posting with administrative auditability, creator edit/delete, reporting flow, keyboard/screen-reader accessibility, batch pagination, and composite indexes.
- **Stand-Alone Polling**: Implemented complete polling infrastructure supporting 2–15 choices, target audience segmentation (members, visitors, both), granular result visibility, event linking, atomic one-vote-per-person enforcement via transactional document keys, vote change toggles, and server-side aggregation callable.
- **Mailing List CSV Export**: Built a secure CSV export facility equipped with CSV formula injection defense, predictable date-stamped filenames (`mailing-list-YYYY-MM-DD.csv`), empty-state guidance, and feedback notifications.
- **Conventional URL Routing**: Added synchronized routing for `/events`, `/events/:eventId`, `/polls`, `/polls/:pollId`, `/admin/events`, `/admin/polls`, and `/admin/mailing-list`.

---

## 2. Events Media & Image Management

### 2.1 File Validation & Storage Architecture
- **MIME Type Whitelist**: Client-side form handlers and Firebase Storage security rules restrict uploads strictly to `image/jpeg`, `image/png`, and `image/webp`.
- **File Size Ceiling**: A maximum limit of 5 MB (5,242,880 bytes) is enforced before upload begins, as well as in `storage.rules` under `/events/{eventId}/{fileName}`.
- **Trusted Scoped Paths**: Storage references avoid external or raw download URLs in database state. Image paths conform to:
  ```
  events/{eventId}/{imageId}.{extension}
  ```
  Thumbnails follow the predictable sub-path:
  ```
  events/{eventId}/thumb_{imageId}.jpg
  ```
- **Storage Rules (`firebase_rules/storage.rules`)**:
  - `read`: Permitted to all users (public event visibility).
  - `create`, `update`, `delete`: Strictly restricted to verified admins (`request.auth.token.admin == true`).

### 2.2 Cover Thumbnail & Gallery View
- **Event Card Thumbnail**: Displays the selected cover image thumbnail on each event card in `CalendarPage`.
- **Gallery Modal (`EventGalleryModal.tsx`)**: If an event contains multiple photos, users can open an accessible modal gallery featuring carousel navigation, thumbnail strips, and individual photo captions.
- **Admin Image Management (`EventFormModal.tsx`)**:
  - Live status indicators: `empty`, `loading`, `progress` (with visual percentage bar), and `failure`.
  - Failures trigger Crashlytics / remote error logging via `logError`.
  - Admins can re-designate the cover photo, update captions, or delete photos after publication.
  - Deletion triggers the backend callable `deleteEventImage` which cleans up the full image and thumbnail from Cloud Storage and updates the Firestore event record.

---

## 3. Event Questions & Discussion (Embedded Forum Section)

### 3.1 Interaction & Drop-Down UI
- **Embedded Accordion**: Each event card in `CalendarPage` contains a dropdown discussion trigger button (`aria-expanded`, `aria-controls`) revealing the embedded `EventComments` panel.
- **Authentication Guard**: Only authenticated members can post or edit comments; non-authenticated visitors see an inline prompt to sign in.

### 3.2 Author Transparency & Anonymity
- **Anonymous Toggle**: Comment authors can choose "Post anonymously".
- **Access Control & Auditing**:
  - Regular members see "Anonymous Member" or "You (Anonymous)".
  - Administrators see the actual user name and handle (`Author: Jane Doe (@jdoe)`), ensuring community safety without public exposure.

### 3.3 Defensive Measures & Moderation
- **Input Sanitization**: Comments pass `sanitizeMultiline` and `enforceLimit(LIMITS.eventComment)` (1,000 characters). Malicious scripting and SQL/prompt injection patterns are detected via `detectMalicious`.
- **User Moderation**: Comments from moderated users default to `status: 'pending'` until reviewed.
- **Rate Limiting**: Backend rate limiter allows up to 30 comments/hour per user.
- **Content Reporting**: A report flag icon opens the standard `ReportContentModal` and submits a report to `forumReports` via `flagEventComment`.
- **Batching & Pagination**: Comments load in batches of 10 with a "Load older comments" button using Firestore cursors.
- **Accessibility**: Keyboard navigable controls, ARIA feed and region roles, clear text labels, and color contrast compliance.

---

## 4. Stand-Alone Community Polling

### 4.1 Admin Control (`AdminPolls.tsx` & `PollFormModal.tsx`)
- **Lifecycle Management**: Create, edit, publish, close, and archive community polls.
- **Choice Limits**: Choice range strictly enforced between 2 and 15 options.
- **Configuration Options**:
  - Descriptions & internal notes.
  - Opening date (`opensAt`) and closing date (`closesAt`).
  - Target Audience: `both` (anyone), `users` (members only), or `non-users` (visitors only).
  - Result Visibility: `always`, `after_voting`, `after_closing`, `users_only`, `public`.
  - Participation toggle (`isParticipation`).
  - Vote changing toggle (`allowVoteChange`).
  - Anonymous submissions toggle (`isAnonymous`).
  - Link to specific volunteer events (`eventId`).

### 4.2 Member & Visitor Experience (`PollsPage.tsx`)
- **State Communication**: Clear badges denote "Voting Open", "Upcoming", "Closed", and "Voted".
- **One Vote Per Person**:
  - Deterministic document key `pollVotes/${pollId}_${voterId}` guarantees atomic uniqueness.
  - Registered members use `request.auth.uid`.
  - Non-registered visitors use a persistent visitor identifier (`visitorId`) backed by client IP checks.
- **Server-Side Voting Totals**: Totals and breakdown percentages are computed and served exclusively through the `getPollResults` callable. Raw client-side tallying is prevented.
- **Server-Side Security**: Expiration and start dates are validated inside backend transactions; tampering with option counts is rejected.

---

## 5. Mailing List CSV Export & Security Extension

### 5.1 Export Functionality (`AdminMailing.tsx`)
- **CSV Generation**: Extracts subscriber `Email`, `Subscription Date`, and `Subscription Status`.
- **Repeatable File Naming**: Formatted as `mailing-list-YYYY-MM-DD.csv` for predictable archiving.
- **User Feedback**: Inline success notification upon download; descriptive alerts if the list is empty or an error occurs.
- **Access Control**: Client component returns an access denial message if visited by a non-admin, and Firestore rules deny non-admin queries to `/mailingList`.

### 5.2 CSV Formula Injection Defense (`shared/src/sanitize.ts`)
- **Threat Vector**: Malicious inputs starting with `=`, `+`, `-`, `@`, `\t`, or `\r` can execute external commands (DDE) in Excel or Google Sheets.
- **Mitigation**: `sanitizeCsvCell` prepends a single quote (`'`) to neutralise formula interpretation and encapsulates values with double quotes (`"`).
- **Unit Testing**: Comprehensive test suite in `app/tests/unit/csvExport.test.ts` validates formula neutralisation across all vectors.

---

## 6. Conventional Routing

The application provides client and URL route synchronization for the requested conventional paths:
| Path | Component / Tab | Notes |
|---|---|---|
| `/events` | `CalendarPage` | Lists upcoming volunteer events. |
| `/events/:eventId` | `CalendarPage` | Highlights and expands comments on specific event. |
| `/polls` | `PollsPage` | Lists active and published community polls. |
| `/polls/:pollId` | `PollsPage` | Highlights specific poll. |
| `/admin/events` | `AdminEvents` | Admin event management. |
| `/admin/polls` | `AdminPolls` | Admin poll management. |
| `/admin/mailing-list` | `AdminMailing` | Subscriber management & CSV export. |

Browser back/forward navigation (`popstate`) and direct address bar inputs are supported without requiring third-party routing packages.

---

## 7. Composite Indexes (`firestore.indexes.json`)

The following composite indexes were added to support filtered, ordered queries:
1. `eventComments`:
   - `eventId` (ASC) + `createdAt` (ASC)
   - `eventId` (ASC) + `status` (ASC) + `createdAt` (ASC)
2. `polls`:
   - `status` (ASC) + `createdAt` (DESC)
   - `eventId` (ASC) + `createdAt` (DESC)
3. `pollVotes`:
   - `pollId` (ASC) + `userId` (ASC)
   - `pollId` (ASC) + `optionId` (ASC)
   - `pollId` (ASC) + `createdAt` (DESC)
   - `userId` (ASC) + `createdAt` (DESC)
   - `optionId` (ASC) + `createdAt` (DESC)

---

## 8. Ancillary Findings

1. **Emulator Harness Script (`scripts/run-managed-emulators.mjs`)**:
   - The test script `run-managed-emulators.mjs` referenced in `package.json` for `test:rules` and `test:e2e` was not present in the workspace `scripts/` directory.
   - Routine verification via `npm run test:fast` (which runs ESLint, TypeScript typecheck on `app` and `functions`, and all Vitest unit/integration tests) is fully functional and passes 17 test suites (190 tests) without requiring emulator ports.
2. **ESLint React 19 Rules**:
   - The React compiler rules (`react-hooks/purity`) flag calls to non-pure functions (such as `Date.now()` or `Math.random()`) during the render phase. All state initializers were adjusted to use lazy initializers (`useState(() => ...)`) or deterministic keys.
3. **Vitest Mocking Strategy**:
   - Tests mocking `lucide-react` require exports for newly introduced icons (`Vote`, `Archive`, `BarChart3`, etc.). A combined `importOriginal` wrapper was integrated into `userFlows.test.tsx` to ensure complete icon availability across integration tests.
