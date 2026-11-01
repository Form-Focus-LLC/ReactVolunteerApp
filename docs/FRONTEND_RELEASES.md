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
