# Investigating failures in Admin → Logs

Click a log row, or focus it and press Enter/Space, to expand its recorded data.
The panel shows the operation, source module, error code, original cause chain,
stack, bounded breadcrumbs, build/service revision, occurrence count, last-seen
time and additional context. Search and CSV include diagnostic details. Old
records show only what was actually captured; breadcrumbs cannot be recovered
retroactively. Client reports are diagnostic claims; administrator audit identity
continues to come from verified server authentication.

For a server failure, copy its operation correlation value into Cloud Logging:
`jsonPayload.diagnostics.correlationId="THE_VALUE_FROM_THE_ROW"`.
The service/revision and source module identify the deployed code to inspect.

Admin actions and authenticated failures snapshot a human-readable actor label
from the verified UID's server profile: username first, then display name, with
verified token name/email alias as a fallback. Markup, controls and bidirectional
override characters are removed. Rows show the name and short account ID;
expanded details retain the full ID and verified email for disambiguation.
Administrator status comes from verified Auth claims, never profile roles or
submitted actor fields. Background jobs remain labelled as services. Profile
lookups are bounded to 750 ms and cannot block the operation when unavailable.
Older entries without a recorded name can display the UID-linked profile already
loaded by the admin panel. These are explicitly marked “current profile”; the
original stored event and historical CSV are not rewritten.

## Reporting contract

- `app/src/utils/logError.ts` is the never-throwing client transport. It retains
  up to 20 recent source-owned operation breadcrumbs and three original causes.
  Calls are deduplicated across catch/rethrow chains. Global browser/desktop
  rejections and React's component stack use this transport.
- Every app callable uses `observedCallable`, so a rejected request is captured
  even if its consuming catch only displays a toast. The logger transport itself
  is excluded to prevent recursion. UI action catches add their source module
  and handler name; direct Storage template failures therefore remain visible.
- Every server callable except the client logger uses `observedOnCall`.
  Scheduler, document-trigger and HTTP entrypoints use `observedTask`.
  Unexpected errors are recorded before Firebase masks their server stack.
  Handler options, identities, auth guards, retry settings and error responses
  remain in place. Expected validation/authorization denials and intentional
  parsing fallbacks remain normal control flow, rather than server crashes.
- Recoverable operational catches (SMTP sends, scheduled mail, newsletter
  lifecycle, audit persistence and partial account cleanup) explicitly call
  `reportOperationalError`. Preserve `cause` when replacing an exception with a
  safe public error. Do not throw a fresh generic error and discard its cause.
- Server reports are written to Cloud Logging and the existing admin-only
  `errorLogs` collection. The diagnostic write has a two-second waiting budget;
  if persistence fails, Cloud Logging retains the original structured event.
  Logging never retries the user's mutation or changes its result.
- Use `data-log-action` only for fixed, source-owned interaction labels. Never
  copy DOM text, input values or user-authored titles into breadcrumbs.

Both client and server enforce bounded, allowlisted diagnostics. Form values,
request bodies, provider response bodies, email recipients, private file names,
auth headers, credentials, and arbitrary nested extras are not attached as diagnostic fields. URLs lose
credentials, query strings and fragments. Error text is bounded and redacts
credentials/email addresses. Authenticated actor UID remains server-owned.
Client rate limits and 15-minute deduplication remain in force; diagnostic records
carry the existing 90-day expiration policy. Browser telemetry is best effort
when offline or App Check/transport is unavailable. A breadcrumb is not proof
that a write or message delivery succeeded.

For new operations, use the common boundary and report any caught operational
failure that is converted into a fallback result. Supply an operation, real
source module and stage; allow only safe identifiers/counts. Pure validation,
normal cancellation, already-deleted resources and local upload preview parsing
are intentionally separate from operational failures.

## Production incident: 2026-11-02 newsletter reconciliation

Read-only inspection found the 15:07:03Z scheduled request returned HTTP 500 after
17.1066 seconds on `reconcilenewslettercontacts-00001-nub`, with trace
`df38935182190c186c43cc1eed378bd8`. The previous code discarded the exception and
logged only the alert marker and a generic scheduler error. Its original cause
cannot be established from those records. The duration is consistent with the
provider's 15-second timeout, but does not prove that was the cause.

The subsequent 15:22, 15:37, 15:52 and 16:07 UTC scheduled requests all returned
HTTP 200 (approximately six seconds each). No manual invocation, email send,
consent change, IAM change or production deployment was performed to investigate.

The owner subsequently confirmed that the supplied `incorrect Metadata-Flavor`
entries were dated October 15 (5:54 and 6:04 PM local time). These historical
entries are separate from the November 2 reconciliation failure. No matching
stack was found in the recent production/dev logs inspected. Metadata header
validation remains enabled.

New reconciliation failures retain the original cause, exact phase, processed
count, provider status/definiteness, redacted provider operation and runtime
revision. The operational alert's `newsletterDeliveryFailure` marker is retained.
Deployment of these changes is restricted to dev for review.
