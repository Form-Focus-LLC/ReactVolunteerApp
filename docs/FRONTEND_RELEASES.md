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

For changes that require deployment, CI compares the commit against the most recent successful ancestral **CI push run on dev**. That run either completed its deployment or proved that deployment inputs had not changed since a fully tested successful ancestor. Changes confined to `app/src/`, `app/public/`, `app/tests/unit/`, `app/tests/integration/`, or `app/index.html`, together with project notes, select Hosting-only deployment.

Shared/backend code, dependencies, workflow/config changes mixed with runtime changes, unknown paths, missing history, or failed history lookups take the existing full deployment path. Renames are treated as deletion plus addition. Comparing against successful history, rather than the previous commit, prevents a failed backend release from being silently skipped by a later frontend edit.

## Skipping non-code updates

Push and pull-request CI always starts so protected branches receive the required `Quality gate`. When every changed path is project documentation (`docs/`, `doc/`, root Markdown, nested README/TODO/CHANGELOG files), agent notes, editor settings, or GitHub issue/PR templates, the change detector reports a successful lightweight gate without running the full suites. Mixed documentation and code updates still run. Markdown under application source/public directories remains an application input. The detector uses the policy in `scripts/ci-change-policy.mjs`, with a test keeping the behavior synchronized.

Source reformatting starts only a small change-detection job, installing a separate locked TypeScript parser rather than the app/Firebase toolchain. It compares parsed JavaScript/TypeScript/TSX and strict JSON against a successful fully tested ancestor. If only formatting and notes changed, builds, emulators, browser tests, and deployment are skipped. Strings, templates, JSX text, automatic semicolons, types, comments and compilation pragmas are preserved conservatively. Unknown formats (including CSS/YAML/HTML), additions/deletions, file mode changes, parsing failures, or unavailable history require full checks. There is no commit-message bypass.

The baseline must have successful build/checks and all seven required browser suites. Earlier formatting-only runs cannot become a substitute for that proof. Formatting after a failed code push therefore still tests the pending code. Partial retries combine the latest execution of each required job for the same commit, preserving previously successful stages without hiding a newer failed or skipped execution. When the exact commit already passed full CI on another branch, the checks may be reused when synchronizing branches. Explicit reruns of the detector request full checks; retrying failed browser jobs still uses the saved build. CI/test-only changes still validate but do not trigger an automatic Firebase deployment. The quality gate fails if detection or required suites fail/cancel.

Explicit `v*.*.*` release tags and manual deployment workflows remain deliberate requests and run normally. CI starts for every pull request and protected-branch push so the required `Quality gate` is always reported. The small comparison job skips the full suites for documentation-only or source-equivalent formatting changes; workflow-level path filters are intentionally avoided because GitHub can leave a required, entirely path-skipped workflow pending. See [GitHub's trigger filtering rules](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onpushpull_requestpull_request_targetpathspath-ignore).

Push, pull-request, and tagged-release quality gates share one non-cancelling concurrency group, so only one emulator suite runs at a time across branches and workflows. Its `queue: max` setting keeps up to 100 waiting checks in order instead of replacing the previous pending check. Deployments use separate groups so they can finish independently of these checks.

Manual and automatic dev deployments share a non-cancelling deployment concurrency group. Both production Hosting workflows also share a group. Queued stale manual/dev deployments fail instead of overwriting newer branch contents. Staging's deployment scope is unchanged. GitHub documents these [environment and concurrency controls](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments).

For a frontend that depends on new backend APIs, deploy those backend changes first. The protected backend workflow checks out and deploys the exact selected main SHA and rejects stale branch tips, making its successful workflow run the immutable baseline consumed by the frontend gate. This action intentionally never provisions backend changes. **Deploy Production Hosting** is a deprecated compatibility workflow; use **Deploy Frontend Only**. If the legacy workflow is invoked, it now enforces the same exact-main CI and backend-attestation gates before publishing.

The backend workflow validates the release, runs each of the 11 reviewed Functions batches as an ordered protected job, then verifies the deployed Functions and invoker policies before publishing Firestore/Storage policy. If a stage fails, inspect its log and fix the cause, then use **Re-run failed jobs** on that workflow run. GitHub retains successful earlier jobs and reruns the failed job and its dependent jobs on the original SHA. Each deploy job rejects a stale `main` tip, so start a new release if `main` has advanced.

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

Both production dependency audits report zero vulnerabilities. The desktop packaging audit retains 15 moderate `minimatch` advisory paths. `npm run audit:release --workspace @watershed/desktop` permits only the reviewed advisory graph in `desktop/security-exceptions.json`, with review due December 2, 2026; unknown advisories, high/critical issues, malformed audit results, and expired exceptions fail. npm's proposed forced fix downgrades Electron Builder to an incompatible old major; that downgrade is not applied. External workflow actions are pinned to full official-repository commits with version comments, with weekly Dependabot PRs for reviewed updates.
