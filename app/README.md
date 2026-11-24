# React + Vite

## Disposable local preview

From the repository root, run `npm run preview:local`. Open the loopback URL
printed as **LOCAL TEST PREVIEW**. This builds the production-style interface
against the `demo-watershed` Auth, Firestore, Functions, and Storage emulators.
It does not use production accounts or data. Use fake addresses such as
`member-one@example.test` and test-only passwords (15–25 characters).

New local test accounts are automatically email-verified within a few seconds.
The page displays a local-test notice. This convenience requires all four
guards: the explicit local-preview flag, emulators enabled, the exact demo
project, and the loopback emulator host. Ordinary E2E tests keep verification
enabled and test its action-code flow. Hosted previews also keep verification
enabled because they share production Firebase services.

Keep the command running while testing; Ctrl+C stops the preview and emulators.
Test data is disposable and is not exported. The served local artifact lives in
ignored `.local-preview-dist`, separate from `dist` used for hosted deployment.

## Account profiles and forum previews

Signup creates the app profile automatically. The server derives the default
public username from the Auth email's part before `@`, normalizes it to the
existing lowercase 3–30 character username format, and reserves it atomically.
Duplicates get suffixes (`-2`, `-3`, etc.; a random suffix for crowded names).
Short local parts get `-user`. The email domain is never included. Signup needs
only email/password; usernames remain editable later in account settings.
Existing usernames are not changed, including when email changes. Old clients
may still submit an explicit username. Deploy `initializeAccountProfile` before
Hosting when releasing this change.
After email verification, accounts
missing a profile (or missing a username) are directed to complete
setup before entering the app. Failed profile reads do not trigger creation, and
accounts being deleted cannot use setup. Profile setup previews the public
username without exposing the email address. No separate display name is
collected. New profile writes mirror the username into legacy `name` and Auth
`displayName` fields for compatibility; existing records are not bulk-migrated.
Forum posts require a separate
preview step before publication, using the same renderer as published posts.

Forum posts and replies offer an opt-in anonymous checkbox (verified accounts
only). Public records omit the anonymous author's UID and username; a separate
`forumAuthors` record retains them for MFA-authorized web/desktop administrators.
Each thread assigns stable numbered handles (Anonymous 1, Anonymous 2, etc.)
using a private `forumAnonymousThreads` map. Handles are not linked across
threads and are never recycled after deletion; at most 1000 per thread.
Content and identity are written atomically. Reports resolve the real author on
the server; approval never copies private identity into public replies. Admin
deletion and account anonymization also clean up private identity records.
Deploy the Firestore rules and Functions before publishing the new frontend.
Older content stays unchanged; anonymity applies to new submissions only.

In Admin → Logs, profile failures appear under `account-profile`, and forum
posting/reply failures under `forum-post`, alongside the `error` tag. Older
`AccountSettings-saveProfile` and `handleNewPost` records get these categories
when displayed/exported; no migration of stored logs is required. Clear filters
and use **Load all** to search beyond the recent entries. New live entries keep
appearing after history is loaded.

## Founding documents

Resources links to site preview pages for the Restoration Plan and signed Adopt A
Creek Agreement. The original PDF bytes are copied into
`src/assets/founding-documents/`. Vite emits content-hashed PDF URLs in `/assets/`,
served by Firebase Hosting with a one-year immutable cache policy. The PDFs are
requested only when a visitor opens a preview; the preview fetches the PDF from
the same origin and renders it with the existing PDF.js component. It has no
download or print controls, and the preview is hidden in print layouts. This
hides the normal controls but cannot prevent saving a public PDF or taking a
screenshot. These previews do not use Firebase Storage or the document-content
callable. Serving the bytes still uses Hosting transfer.

`src/features.ts` disables the public Documents navigation, viewer, profile
uploads, and document listing requests in every build. Old document page URLs
redirect to Resources. Admin document and Storage maintenance remain available;
existing stored records, objects, and permissions are unchanged. Tests for
retained document functionality explicitly enable the legacy feature.

## Public navigation

The header uses one compact row. Below 1024px, the menu button opens a left-side
navigation drawer; wider windows show the links inline. The drawer closes on
link selection, Escape, backdrop click, or expansion to desktop width. Native
dialog behavior contains focus and restores it to the menu button on dismissal.
PDF previews retain page navigation without the retired text-extraction control.

## Browser coverage for public resources and navigation

| Area | Happy paths | Failure and recovery paths |
| --- | --- | --- |
| Founding documents | Both unchanged PDFs render, change pages, reload, and open from their hrefs in new tabs; desktop/mobile views and print hiding are checked. | HTTP 503, HTML fallback, and network failures recover through Try again; corrupt PDFs show an error and allow returning to another document; leaving a pending request aborts it without a stale error. |
| Document routes | Old collection/detail bookmarks reach Resources. | Unknown and encoded invalid document IDs render Resources without fetching arbitrary files. |
| Header and drawer | Compact desktop header; drawer at tablet/phone widths; active links, focus containment/restoration, Escape, close button, backdrop, and link selection. | A failed page backend does not block navigation; browser history and crossing the exact 1024px breakpoint close the drawer and release scroll locking. |
| Document controls and requests | PDF page navigation remains available. | Download, print, and retired text-extraction controls stay absent; no Storage or document-content/list callable requests occur in the resource recovery suite. |

The cases live in `tests/e2e/public-resources.spec.ts`,
`tests/e2e/volunteer-journey.spec.ts`, and `tests/e2e/accessibility.spec.ts`.
The `public-resources` suite is a required CI browser job and is included in the
successful-run attestation before a deployment can be reused.

Staging runs the blocking CI checks. Its automatic preview deployment is opt-in
through the repository variable `STAGING_AUTODEPLOY_ENABLED=true` and requires a
deployment identity authorized for the staging branch/environment. Authorized
operators can publish the tested revision with
`FIREBASE_PROJECT_ID=tillerystreettrail-dev node scripts/deploy-development.mjs --apply --hosting-only --preview-channel=staging`.
This targets only the isolated development project's Hosting preview channel.

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.
