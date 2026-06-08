# ReactVolunteerApp Source Map

Generated on 2026-06-08 from the live repository tree. This map focuses on source, configuration, tests, and project-owned utility files. It intentionally omits generated/vendor/local outputs such as `.git/`, `node_modules/`, `app/dist/`, `app/test-results/`, log files, Firebase local cache folders, and environment files.

## Root

- `.firebaserc` - Defines Firebase project aliases for the CLI.
- `.gitignore` - Excludes local dependencies, build output, logs, environment files, and editor artifacts from Git.
- `cors.json` - Configures allowed origins, methods, and headers for Firebase Storage CORS.
- `firebase.json` - Defines Firestore/Storage rules paths, emulator ports, Hosting output, headers, rewrites, and the app build predeploy hook.
- `firestore.indexes.json` - Declares Firestore composite indexes for ordered collection queries.
- `package.json` - Holds root-level dev tooling dependencies shared by Firebase, Vitest, and Playwright workflows.
- `package-lock.json` - Locks the root dependency graph for reproducible installs.
- `SOURCE_MAP.md` - Maps project-owned directories and files with one-line descriptions.
- `volunteer_page.txt` - Preserves an older single-file React volunteer page implementation/reference.

## `.claude/`

- `.claude/settings.local.json` - Stores local Claude permissions/settings for this workspace.

## `admin-tools/`

Firebase Admin SDK helper scripts and credentials for privileged maintenance tasks.

- `admin-tools/package.json` - Defines the CommonJS admin-tools package and its `firebase-admin` dependency.
- `admin-tools/package-lock.json` - Locks the admin-tools dependency graph.
- `admin-tools/serviceAccountKey.json.json` - Local Firebase Admin service account credential JSON; treat as secret material and verify the filename before using the admin script.
- `admin-tools/setAdmin.cjs` - Sets the Firebase Auth custom claim `{ admin: true }` for a user email passed on the command line.

## `firebase_rules/`

Project-owned Firebase security rules.

- `firebase_rules/firestore.rules` - Enforces Firestore read/write access for volunteers, events, forum posts, documents, overlays, site content, and logs.
- `firebase_rules/storage.rules` - Enforces Firebase Storage access for uploaded documents, thumbnails, profile images, and site assets.

## `app/`

Vite, React, TypeScript, Tailwind, Firebase, Vitest, and Playwright application package.

- `app/.gitignore` - Excludes app-local logs, env files, dependency folders, build output, Firebase caches, and test reports.
- `app/eslint.config.js` - Configures ESLint for JavaScript, TypeScript, React Hooks, and Vite React Refresh rules.
- `app/index.html` - Provides the Vite HTML shell and mounts `src/main.tsx` into `#root`.
- `app/package.json` - Defines app scripts, runtime dependencies, dev dependencies, and the production build/minification verification chain.
- `app/package-lock.json` - Locks the app dependency graph for reproducible installs.
- `app/playwright.config.ts` - Runs E2E tests against the Vite dev server inside Firebase emulators.
- `app/README.md` - Contains the starter Vite React template notes.
- `app/tsconfig.json` - Configures TypeScript compilation for the app, tests, and build config files.
- `app/vite.config.ts` - Configures Vite plugins and explicit production minification without sourcemaps.
- `app/vitest.config.ts` - Configures jsdom Vitest tests, React aliases, setup files, exclusions, and coverage.
- `app/vitest.rules.config.ts` - Configures Node-based Vitest execution for Firebase rules tests.

## `app/.vscode/`

- `app/.vscode/settings.json` - Disables several Copilot/chat agent features and sets local editor behavior for this workspace.

## `app/public/`

Static assets copied directly into the production build.

- `app/public/favicon.svg` - Browser favicon used by `index.html`.
- `app/public/icons.svg` - SVG icon asset served from the public folder.

## `app/scripts/`

Build-time helper scripts.

- `app/scripts/verify-production-build.mjs` - Inspects `app/dist` after build and fails if JS/CSS assets look unminified or sourcemaps are emitted.

## `app/src/`

Main client application source.

- `app/src/App.css` - App-specific stylesheet carried by the React app.
- `app/src/App.tsx` - Wraps the app in `AppProvider` and switches between user and admin shells.
- `app/src/firebase.ts` - Initializes Firebase App, Auth, Firestore, Storage, App Check, Analytics, and local emulator connections.
- `app/src/index.css` - Global Tailwind/CSS entrypoint and shared visual styling.
- `app/src/main.tsx` - Creates the React root, installs global error logging, and renders the app under `StrictMode`.
- `app/src/vite-env.d.ts` - Provides Vite client TypeScript declarations.

## `app/src/assets/`

Bundled image/SVG assets imported by the app source.

- `app/src/assets/hero.png` - Hero image asset used by the application UI.
- `app/src/assets/react.svg` - React logo asset from the original Vite template.
- `app/src/assets/vite.svg` - Vite logo asset from the original Vite template.

## `app/src/context/`

Central state and action provider for the split app component tree.

- `app/src/context/AppContext.tsx` - Aggregates auth, Firestore/Storage handlers, modal state, derived counts, and shared actions behind `AppProvider`/`useApp`.

## `app/src/hooks/`

React hooks that subscribe to Firebase or manage reusable state.

- `app/src/hooks/useAdminData.ts` - Subscribes admins to volunteer, event, overlay, document, and forum collections.
- `app/src/hooks/useAuth.ts` - Tracks Firebase Auth state and loads the current user's Firestore profile/admin status.
- `app/src/hooks/useLocalStorageState.ts` - Persists React state to `localStorage` with guarded error logging.
- `app/src/hooks/usePublicData.ts` - Subscribes public visitors to events, overlays, documents, and forum content.
- `app/src/hooks/useSiteContent.ts` - Subscribes to editable site content such as mission, goals, and about-me copy.
- `app/src/hooks/useUserData.ts` - Subscribes a signed-in user to their RSVPs, posts, replies, and document metadata.

## `app/src/utils/`

Pure helpers and shared utility logic.

- `app/src/utils/geojson.ts` - Sanitizes uploaded GeoJSON features, geometries, properties, and collection size.
- `app/src/utils/logError.ts` - Writes client error events to Firestore with auth and user-agent context.
- `app/src/utils/safeExternalPlantUrls.ts` - Allows only trusted plant-reference URLs to leave the app.
- `app/src/utils/sanitize.ts` - Sanitizes text, markdown, email, phone, URLs, forms, and detects malicious input patterns.
- `app/src/utils/thumbnail.ts` - Generates compressed image/PDF thumbnails for uploaded files.

## `app/src/components/`

Reusable top-level UI components used by user and admin views.

- `app/src/components/DocumentViewer.tsx` - Opens published documents from Firebase Storage and displays loading/error/download states.
- `app/src/components/ErrorBoundary.tsx` - Catches render errors, logs them, and shows a recoverable fallback UI.
- `app/src/components/htmlEscape.ts` - Escapes HTML-sensitive characters for safe string rendering.
- `app/src/components/Map.tsx` - Renders Leaflet maps, sanitized GeoJSON overlays, labels, patterns, and popup content.
- `app/src/components/mapSafe.ts` - Sanitizes map colors, numeric values, and image URLs before rendering map data.
- `app/src/components/OverlayPanel.tsx` - Displays overlay group toggles and legend swatches for map layers.

## `app/src/components/admin/`

Admin dashboard, navigation, and management screens.

- `app/src/components/admin/AdminContent.tsx` - Lets admins edit site mission/goals/about content and upload related imagery.
- `app/src/components/admin/AdminDashboard.tsx` - Shows admin summary counts and dashboard entry points.
- `app/src/components/admin/AdminDocuments.tsx` - Lets admins upload, publish/unpublish, preview, and delete documents.
- `app/src/components/admin/AdminEvents.tsx` - Lists events and opens admin event create/edit/delete flows.
- `app/src/components/admin/AdminForum.tsx` - Lets admins moderate forum posts, replies, flags, votes, and user context.
- `app/src/components/admin/AdminMailing.tsx` - Shows mailing-list volunteer information for admin outreach.
- `app/src/components/admin/AdminOverlays.tsx` - Lets admins import, preview, toggle, and delete GeoJSON overlay groups.
- `app/src/components/admin/AdminView.tsx` - Provides the admin shell, tabs, account menu, and shared admin modals.
- `app/src/components/admin/AdminVolunteers.tsx` - Lets admins review, approve, edit, remove, and inspect volunteers.

## `app/src/components/modals/`

Dialog components for authentication, events, maps, imports, posts, RSVPs, and profiles.

- `app/src/components/modals/AuthModal.tsx` - Handles sign-in and account creation form UI.
- `app/src/components/modals/EventFormModal.tsx` - Handles admin event creation/editing with optional map preview.
- `app/src/components/modals/EventMapModal.tsx` - Shows a selected event map and overlay controls.
- `app/src/components/modals/ImportOverlayModal.tsx` - Handles admin overlay upload/import form UI.
- `app/src/components/modals/NewPostModal.tsx` - Handles forum post creation.
- `app/src/components/modals/RsvpModal.tsx` - Handles event RSVP form submission.
- `app/src/components/modals/UserProfileModal.tsx` - Lets admins inspect users, toggle admin/moderation flags, and delete users.

## `app/src/components/shared/`

Small reusable UI building blocks.

- `app/src/components/shared/AccountMenu.tsx` - Shows current account/admin controls and sign-out actions.
- `app/src/components/shared/Markdown.tsx` - Renders markdown with GitHub-flavored markdown support.
- `app/src/components/shared/MarkdownEditor.tsx` - Provides markdown editing controls and preview mode.
- `app/src/components/shared/TabBadge.tsx` - Displays compact counts on navigation tabs.
- `app/src/components/shared/VoteButtons.tsx` - Renders post/reply upvote and downvote controls.

## `app/src/components/user/`

Public and signed-in volunteer-facing UI.

- `app/src/components/user/AboutMe.tsx` - Renders editable about-me content in card or inline variants.
- `app/src/components/user/UserView.tsx` - Provides the volunteer shell, navigation, page switching, auth/profile actions, and shared user modals.

## `app/src/components/user/pages/`

User-facing route/page components.

- `app/src/components/user/pages/CalendarPage.tsx` - Lists upcoming volunteer events and opens RSVP/map actions.
- `app/src/components/user/pages/CookiePage.tsx` - Displays the cookie policy page.
- `app/src/components/user/pages/DocumentsPage.tsx` - Lists published documents and opens the document viewer.
- `app/src/components/user/pages/ForumPage.tsx` - Displays forum posts, replies, voting, flagging, and post creation entry points.
- `app/src/components/user/pages/HomePage.tsx` - Renders the landing/home experience with mission content, map overlays, FAQ, and signup calls to action.
- `app/src/components/user/pages/PlantsPage.tsx` - Shows invasive plant guidance and guarded external reference links.
- `app/src/components/user/pages/PrivacyPage.tsx` - Displays the privacy policy page.
- `app/src/components/user/pages/ProfilePage.tsx` - Shows and edits the signed-in user's profile, RSVPs, documents, and sign-out controls.

## `app/tests/`

Vitest and Playwright test suites.

- `app/tests/setup.ts` - Installs jest-dom matchers, test cleanup, and browser API mocks.

## `app/tests/e2e/`

- `app/tests/e2e/volunteer-journey.spec.ts` - Runs Playwright visitor and signed-in volunteer journeys against local Firebase emulators.

## `app/tests/integration/`

- `app/tests/integration/markdownRender.test.tsx` - Verifies markdown rendering safety.
- `app/tests/integration/newPost.test.tsx` - Tests new forum post submission behavior through context and modal UI.
- `app/tests/integration/recovery.test.tsx` - Tests graceful UI recovery when Firestore operations fail.
- `app/tests/integration/userFlows.test.tsx` - Exercises visitor navigation, plant URL guards, signup, auth, event/forum, document, and profile flows.

## `app/tests/rules/`

- `app/tests/rules/firestore.rules.test.ts` - Tests Firestore security rules for site content, RSVPs, forum posts, and user roles.

## `app/tests/unit/`

- `app/tests/unit/geojson.test.ts` - Unit tests GeoJSON sanitization behavior.
- `app/tests/unit/htmlEscape.test.ts` - Unit tests HTML escaping helpers.
- `app/tests/unit/mapSafe.test.ts` - Unit tests map color, number, and image URL safety helpers.
- `app/tests/unit/sanitize.test.ts` - Unit tests input limits, sanitizers, malicious-pattern detection, markdown safety, and site-content form shape.
