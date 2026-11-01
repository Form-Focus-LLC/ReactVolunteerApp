# Frontend-only releases

Use **Actions → Deploy Frontend Only → Run workflow**:

1. Select **dev** for the development site, or **main** for production.
2. Enter **deploy-frontend** in the confirmation field.
3. Run the workflow. Existing GitHub Environment protection/approval rules still apply.

The workflow must first be merged into the default branch to appear in GitHub's manual workflow list. It is not available merely because the YAML exists locally.

It installs locked dependencies, audits production dependencies, runs release-helper tests, app lint/type checks/unit and integration tests, builds the app, and tests/builds the shared desktop renderer. These checks have no Google deployment credentials. Production additionally requires a successful normal CI push run for the exact selected main commit. It must also find either a successful protected backend deployment for that exact commit or prove that every change since the latest successful ancestral backend deployment is confined to the narrow frontend path allowlist. Missing history, force-pushed history, API failures, and mixed commits fail closed.

The deployment job checks out that exact SHA, rejects a stale branch tip or a mismatched environment project, validates its Hosting configuration, and then authenticates through the existing keyless GitHub identity. It rebuilds with the selected environment's Firebase settings and publishes **only Firebase Hosting**. Functions, Firestore/Storage rules, indexes, secrets, and database contents are not deployed or modified. No desktop installer is published.

React components are bundled together, so this builds a coherent website release rather than editing individual live component files. Hosting security headers and the existing build hook are retained. Development uses its own Firebase project and function CSP; emulator builds and local automatic email verification cannot be published.

## Automatic dev deployments

Normal CI retains its full quality gate. Its dev deployment now compares the commit against the most recent successful ancestral **CI push run on dev**, whose deploy job completed successfully. Only changes confined to `app/src/`, `app/public/`, `app/tests/unit/`, `app/tests/integration/`, or `app/index.html` select Hosting-only deployment.

Shared/backend code, dependencies, workflow/config changes, unknown paths, missing history, or failed history lookups take the existing full deployment path. Renames are treated as deletion plus addition. Comparing against successful deployment history, rather than the previous commit, prevents a failed backend release from being silently skipped by a later frontend edit. This workflow change itself takes the full path on its first dev release.

Push, pull-request, and tagged-release quality gates share one non-cancelling concurrency group, so only one emulator suite runs at a time across branches and workflows. Its `queue: max` setting keeps up to 100 waiting checks in order instead of replacing the previous pending check. Deployments use separate groups so they can finish independently of these checks.

Manual and automatic dev deployments share a non-cancelling deployment concurrency group. Both production Hosting workflows also share a group. Queued stale manual/dev deployments fail instead of overwriting newer branch contents. Staging's deployment scope is unchanged. GitHub documents these [environment and concurrency controls](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments).

For a frontend that depends on new backend APIs, deploy those backend changes first. The protected backend workflow checks out and deploys the exact selected main SHA and rejects stale branch tips, making its successful workflow run the immutable baseline consumed by the frontend gate. This action intentionally never provisions backend changes. **Deploy Production Hosting** is a deprecated compatibility workflow; use **Deploy Frontend Only**. If the legacy workflow is invoked, it now enforces the same exact-main CI and backend-attestation gates before publishing.

## CI runtimes and binary caches

Project commands use Node **22.23.1**, and deployed Functions use **nodejs22**. The GitHub actions for checkout, language setup, artifacts, caching, and Google authentication use their own **Node 24** runtime. Updating those actions removes their Node 20 deprecation warning without changing the project's Node version.

The shared `.github/actions/prepare-test-tools` action restores Firebase binaries from `~/.cache/firebase/emulators` and Chromium from `~/.cache/ms-playwright`. Cache keys include the OS, architecture, and installed tools' binary-version manifests. Firestore and Storage binaries are downloaded only on an emulator cache miss; Auth and Functions emulation ships with the locked Firebase CLI npm package. Caches are saved immediately after installation, before the emulator/browser suites, so a subsequent test failure still leaves a warm cache. Chromium system libraries are installed on each runner. Emulator data, credentials, local overrides, and application build outputs are excluded. See [Firebase's cache guidance](https://firebase.google.com/docs/emulator-suite/install_and_configure) and [Playwright's browser-cache guidance](https://playwright.dev/docs/ci#caching-browsers).

## Isolated mailing UI check

The mailing-admin UI journey runs in its own fresh emulator suite as a visible, non-blocking check at the owner's request. Three standalone runs with retries disabled passed in 7.2, 7.0, and 6.9 seconds. Its group-creation assertion now waits for and validates the exact callable response before checking the confirmation message. Run it directly with `CI=true E2E_ISOLATED_MAILING=true npm run test:e2e`. Other browser/callable tests remain required and fail CI on flaky retries. Separate report directories preserve both suites' artifacts, including failures in the non-blocking step.

## Tooling dependency maintenance (2026-11-01)

ESLint is updated to **10.14.0**, with a root workspace dependency keeping lint plugins on that same supported major. Firebase CLI is updated to **15.34.2** and Electron Builder to **26.18.0**. Compatible modern `glob@10` consumers now resolve to **14.0.3**; a focused test checks the real Firebase and archive file-selection APIs, including exclusion rules. The owner selected stable parent tools and compatible fixes rather than replacing or forking the toolchains for this release. Their current upstream dependency declarations still include the following deprecated packages:

| Parent tool | Remaining upstream dependency paths |
| --- | --- |
| Firebase CLI | `json-ptr` through `exegesis`; `node-domexception` through Google's `node-fetch` chain. |
| Electron Builder | `glob@7` and `inflight` through `@electron/asar`; `boolean` through `@electron/get`/`global-agent`; `rimraf@2` through the Windows packager's `electron-winstaller`/`temp` chain. |

These install warnings remain visible. Recheck the parent tools when upgrading; avoid forcing incompatible transitive major versions solely to silence deprecations. Verify the actual paths with `npm ls inflight rimraf glob boolean node-domexception json-ptr eslint --all`, and assess published advisories separately with the production and desktop release audits.

After this update, both production dependency audits report zero vulnerabilities. The desktop packaging audit passes its high/critical threshold and retains 15 moderate `minimatch` advisory paths. npm's proposed forced fix downgrades Electron Builder to an incompatible old major; those upstream packaging advisories remain tracked rather than applying that downgrade.
