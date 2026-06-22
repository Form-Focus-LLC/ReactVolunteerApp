# ReactVolunteerApp Source Map

Generated on 2026-06-09 from the live repository tree. This map covers project-owned source, configuration, tests, rules, scripts, and local admin utilities. It intentionally omits generated/vendor/local-secret artifacts such as `.git/`, `node_modules/`, `app/dist/`, Firebase local caches, test reports, logs, coverage output, and environment files.

## Root

- `.firebaserc` - Defines Firebase project aliases used by the Firebase CLI.
- `.gitignore` - Controls ignored local files, generated outputs, secrets, dependency folders, and Firebase rule tracking exceptions.
- `cors.json` - Defines Firebase Storage CORS origins, methods, headers, and max age.
- `firebase.json` - Configures Firestore and Storage rule paths, emulators, Hosting output, headers, rewrites, and app predeploy build.
- `firestore.indexes.json` - Declares Firestore composite indexes for ordered and filtered queries.
- `package.json` - Defines root-level dev tooling dependencies for Firebase rules, Firebase CLI, Vitest, and Playwright workflows.
- `package-lock.json` - Locks the root dependency graph for reproducible installs.
- `SOURCE_MAP.md` - Provides this one-line-per-file project map.
- `volunteer_page.txt` - Preserves an older single-file volunteer page implementation/reference.

## `.claude/`

- `.claude/settings.local.json` - Stores local Claude workspace permissions and settings.

## `admin-tools/`

- `admin-tools/deleteUser.cjs` - Uses Firebase Admin SDK to delete a Firebase Auth user by email.
- `admin-tools/package.json` - Defines the CommonJS admin-tools package and Firebase Admin dependency.
- `admin-tools/package-lock.json` - Locks the admin-tools dependency graph.
- `admin-tools/serviceAccountKey.json` - Local Firebase Admin service account credential; treat as secret material.
- `admin-tools/setAdmin.cjs` - Sets the Firebase Auth custom admin claim for a supplied user email.

## `firebase_rules/`

- `firebase_rules/firestore.rules` - Enforces Firestore access, schema bounds, roles, public content reads, public form creates, and admin-only management paths.
- `firebase_rules/storage.rules` - Enforces Firebase Storage access for documents, backgrounds, and site-content profile images.

## `app/`

- `app/.gitignore` - Excludes app-local logs, env files, dependency folders, build output, Firebase caches, and test reports.
- `app/eslint.config.js` - Configures ESLint for JavaScript, TypeScript, React Hooks, globals, and Vite React Refresh rules.
- `app/index.html` - Provides the Vite HTML shell and mounts `src/main.tsx` into `#root`.
- `app/package.json` - Defines app scripts, runtime dependencies, dev dependencies, and build/test commands.
- `app/package-lock.json` - Locks the app dependency graph for reproducible installs.
- `app/playwright.config.ts` - Runs Playwright E2E tests against the Vite dev server inside Firebase emulators.
- `app/README.md` - Contains Vite React starter notes retained with the app package.
- `app/tsconfig.json` - Configures TypeScript for app source, tests, and config files.
- `app/vite.config.ts` - Configures Vite React/Tailwind plugins and production minification without sourcemaps.
- `app/vitest.config.ts` - Configures jsdom Vitest tests, React aliases, setup files, exclusions, and coverage.
- `app/vitest.rules.config.ts` - Configures Node-based Vitest execution for Firebase rules tests.

## `app/.vscode/`

- `app/.vscode/settings.json` - Stores app-local VS Code settings and disables selected Copilot/chat agent behavior.

## `app/public/`

- `app/public/favicon.svg` - Browser favicon served directly by Vite.
- `app/public/icons.svg` - Public SVG icon asset copied into production builds.

## `app/scripts/`

- `app/scripts/verify-production-build.mjs` - Fails the build if emitted JS/CSS assets include sourcemaps or do not look minified.

## `app/src/`

- `app/src/App.css` - App-specific stylesheet retained from the React UI.
- `app/src/App.tsx` - Wraps the app in `AppProvider` and switches between user and admin shells.
- `app/src/firebase.ts` - Initializes Firebase App, Auth, Firestore, Storage, App Check, Analytics, and emulator wiring.
- `app/src/index.css` - Global Tailwind/CSS entrypoint and shared visual styling.
- `app/src/main.tsx` - Creates the React root, installs global error logging, and renders the app under `StrictMode`.
- `app/src/vite-env.d.ts` - Provides Vite client TypeScript declarations.

## `app/src/assets/`

- `app/src/assets/hero.png` - Hero image asset used by the application UI.
- `app/src/assets/react.svg` - React logo asset retained from the original Vite template.
- `app/src/assets/vite.svg` - Vite logo asset retained from the original Vite template.

## `app/src/context/`

- `app/src/context/AppContext.tsx` - Central provider for auth state, Firestore/Storage actions, forms, modal state, derived counts, and shared app workflows.

## `app/src/hooks/`

- `app/src/hooks/useAdminData.ts` - Subscribes admins to users, RSVPs, error logs, volunteers, documents, mailing list entries, and overlay uploads.
- `app/src/hooks/useAuth.ts` - Tracks Firebase Auth state and loads the current user's Firestore profile and admin status.
- `app/src/hooks/useLocalStorageState.ts` - Persists React state to `localStorage` with guarded parsing and write failures.
- `app/src/hooks/usePublicData.ts` - Subscribes public visitors to events, forum posts, published documents, and overlays.
- `app/src/hooks/useSiteContent.ts` - Subscribes to editable public site content such as mission, goals, and about-me copy.
- `app/src/hooks/useUserData.ts` - Subscribes a signed-in user to their RSVPs, posts, replies, comments, and uploaded documents.

## `app/src/utils/`

- `app/src/utils/geojson.ts` - Sanitizes uploaded GeoJSON feature collections, geometry, properties, and collection size.
- `app/src/utils/logError.ts` - Writes client error events to Firestore with context, stack, URL, user agent, uid, and extra metadata.
- `app/src/utils/overlayLegend.ts` - Builds grouped overlay legend data for map overlay display.
- `app/src/utils/safeExternalPlantUrls.ts` - Allows only trusted plant-reference URLs to leave the app.
- `app/src/utils/sanitize.ts` - Sanitizes text, markdown, email, phone, URLs, forms, and malicious input patterns.
- `app/src/utils/thumbnail.ts` - Generates compressed thumbnails for image and PDF uploads.

## `app/src/types/`

- `app/src/types/overlayUpload.ts` - Defines the Firestore-backed overlay upload data shape used by admin overlay workflows.

## `app/src/services/`

- `app/src/services/accountCleanup.ts` - Deletes or anonymizes user-owned Firestore and Storage data during account deletion.
- `app/src/services/accountErrors.ts` - Defines typed account-management errors and user-safe messages.
- `app/src/services/accountService.ts` - Handles password reset, email change, profile updates, password changes, deletion, and email sync.
- `app/src/services/forumAnonymization.ts` - Removes or anonymizes forum authorship data for deleted users.
- `app/src/services/overlayApprovalService.ts` - Approves, rejects, deletes, and persists sanitized overlay uploads.

## `app/src/components/`

- `app/src/components/DocumentViewer.tsx` - Fetches Firebase Storage blobs and previews or downloads published documents.
- `app/src/components/ErrorBoundary.tsx` - Catches render errors, logs them, and shows a recoverable fallback UI.
- `app/src/components/htmlEscape.ts` - Escapes HTML-sensitive characters for safe attribute and markup interpolation.
- `app/src/components/Map.tsx` - Renders Leaflet maps, sanitized overlays, labels, patterns, and popups.
- `app/src/components/mapSafe.ts` - Sanitizes map colors, numeric values, labels, and image URLs before rendering map data.
- `app/src/components/OverlayPanel.tsx` - Displays overlay group toggles and legend swatches for map layers.

## `app/src/components/admin/`

- `app/src/components/admin/AdminContent.tsx` - Lets admins edit public mission/goals/about content and upload site profile imagery.
- `app/src/components/admin/AdminDashboard.tsx` - Shows admin summary counts and dashboard entry points.
- `app/src/components/admin/AdminDocuments.tsx` - Lets admins upload, publish/unpublish, preview, reject, approve, and delete documents.
- `app/src/components/admin/AdminEvents.tsx` - Lists events and opens event create/edit/delete flows.
- `app/src/components/admin/AdminForum.tsx` - Lets admins moderate forum posts, replies, flags, votes, and user context.
- `app/src/components/admin/AdminMailing.tsx` - Shows mailing-list information for admin outreach.
- `app/src/components/admin/AdminOverlays.tsx` - Lets admins import, preview, approve, reject, toggle, and delete GeoJSON overlay groups.
- `app/src/components/admin/AdminView.tsx` - Provides the admin shell, tabs, account menu, dashboard routing, and shared admin modals.
- `app/src/components/admin/AdminVolunteers.tsx` - Lets admins review, edit, remove, and inspect volunteers.
- `app/src/components/admin/OverlayPreviewModal.tsx` - Previews sanitized overlay upload geometry and metadata before admin approval.

## `app/src/components/modals/`

- `app/src/components/modals/AuthModal.tsx` - Handles sign-in and account creation forms.
- `app/src/components/modals/ChangeEmailModal.tsx` - Handles verified email-change requests with current-password confirmation.
- `app/src/components/modals/ChangePasswordModal.tsx` - Handles password changes with reauthentication.
- `app/src/components/modals/DeleteAccountModal.tsx` - Handles account deletion confirmation and password reauthentication.
- `app/src/components/modals/EventFormModal.tsx` - Handles admin event creation/editing with optional map preview.
- `app/src/components/modals/EventMapModal.tsx` - Shows a selected event map with overlay controls.
- `app/src/components/modals/ImportOverlayModal.tsx` - Handles admin overlay import/upload form UI.
- `app/src/components/modals/NewPostModal.tsx` - Handles forum post creation.
- `app/src/components/modals/RsvpModal.tsx` - Handles event RSVP submission.
- `app/src/components/modals/UserProfileModal.tsx` - Lets admins inspect users, toggle moderation/admin flags, and delete users.

## `app/src/components/shared/`

- `app/src/components/shared/AccountMenu.tsx` - Shows account, admin, and sign-out controls.
- `app/src/components/shared/Markdown.tsx` - Renders GitHub-flavored markdown without raw HTML.
- `app/src/components/shared/MarkdownEditor.tsx` - Provides markdown editing controls and preview mode.
- `app/src/components/shared/OverlaySwatch.tsx` - Renders compact overlay color/pattern swatches.
- `app/src/components/shared/TabBadge.tsx` - Displays compact counts on navigation tabs.
- `app/src/components/shared/VoteButtons.tsx` - Renders upvote and downvote controls for posts and replies.

## `app/src/components/user/`

- `app/src/components/user/AboutMe.tsx` - Renders editable about-me content in card or inline variants.
- `app/src/components/user/AccountSettings.tsx` - Provides user-facing account settings for email, password, profile, and deletion flows.
- `app/src/components/user/UserView.tsx` - Provides the volunteer shell, page switching, auth/profile actions, and shared user modals.

## `app/src/components/user/pages/`

- `app/src/components/user/pages/CalendarPage.tsx` - Lists upcoming volunteer events and opens RSVP or map actions.
- `app/src/components/user/pages/CookiePage.tsx` - Displays the cookie policy page.
- `app/src/components/user/pages/DocumentsPage.tsx` - Lists published documents and opens the document viewer.
- `app/src/components/user/pages/ForumPage.tsx` - Displays forum posts, replies, voting, flagging, and new-post entry points.
- `app/src/components/user/pages/HomePage.tsx` - Renders the home page with mission content, map overlays, FAQ, and signup calls to action.
- `app/src/components/user/pages/PlantsPage.tsx` - Shows invasive plant guidance and guarded external reference links.
- `app/src/components/user/pages/PrivacyPage.tsx` - Displays the privacy policy page.
- `app/src/components/user/pages/ProfilePage.tsx` - Shows and edits the signed-in user's profile, RSVPs, documents, comments, and account settings.

## `app/tests/`

- `app/tests/setup.ts` - Installs jest-dom matchers, cleanup behavior, browser API mocks, and shared test setup.

## `app/tests/e2e/`

- `app/tests/e2e/volunteer-journey.spec.ts` - Runs Playwright visitor and signed-in volunteer journeys against local Firebase emulators.

## `app/tests/integration/`

- `app/tests/integration/markdownRender.test.tsx` - Verifies markdown rendering safety and external-link attributes.
- `app/tests/integration/newPost.test.tsx` - Tests forum post creation behavior through context and modal UI.
- `app/tests/integration/recovery.test.tsx` - Tests graceful UI recovery when Firestore operations fail.
- `app/tests/integration/userFlows.test.tsx` - Exercises visitor navigation, plant URL guards, signup, auth, event/forum, document, and profile flows.

## `app/tests/rules/`

- `app/tests/rules/firestore.rules.test.ts` - Tests Firestore rules for public creates, site content, RSVPs, users, forum posts, and moderation.
- `app/tests/rules/overlayUploads.rules.test.ts` - Tests Firestore overlay upload rules for admin-only read/write access.
- `app/tests/rules/storage.rules.test.ts` - Tests Storage rules for document uploads, document reads, metadata publishing, and site profile images.

## `app/tests/unit/`

- `app/tests/unit/forumAnonymization.test.ts` - Unit tests forum anonymization behavior for deleted user data.
- `app/tests/unit/geojson.test.ts` - Unit tests GeoJSON sanitization and property pruning.
- `app/tests/unit/htmlEscape.test.ts` - Unit tests HTML escaping and attribute breakout defense.
- `app/tests/unit/mapSafe.test.ts` - Unit tests map color, number, label, and image URL safety helpers.
- `app/tests/unit/overlayApprovalService.test.ts` - Unit tests overlay approval, rejection, deletion, and sanitized persistence behavior.
- `app/tests/unit/sanitize.test.ts` - Unit tests input limits, sanitizers, malicious-pattern detection, markdown safety, and site-content shape.
