# Retrying browser CI

CI builds and checks the source once in `Build and checks`, then saves the demo
app bundle, compiled Functions, generated configuration, and a build manifest.
Each `Browser / <suite>` job restores that artifact from the same workflow run.
The runner verifies the tracked source, compiled outputs, Node 22, demo project,
and emulator ports before starting; it does not compile the app again.

Browser jobs run one at a time, using a fresh Firebase emulator session for each
test file. The shared `ci-emulator-checks` queue also prevents overlap with rules
tests, other push/PR runs, and tagged-release emulator tests. Firebase emulator
and Chromium binaries are cached independently of the build artifact.

When a browser job fails, use **Re-run failed jobs** or rerun that specific job
on the existing run. Successful build/check jobs and browser jobs are reused;
dependent gate/deployment jobs are reevaluated. Do not rerun the entire workflow
unless the saved build expired (seven days), is missing, or source changed.
Changing source requires a new run so its validation matches the deployed commit.

The `Quality gate` succeeds only when checks and every required browser file
succeed. The isolated mailing admin UI check runs separately after the callable
suite and is the sole non-blocking test. Its failure reports are still uploaded.
Other browser failures and flaky retries continue to block release.

To exercise the same artifact flow locally on Node 22:

```sh
node app/scripts/run-e2e.mjs --prepare-only
CI=true E2E_FILE=volunteer-journey.spec.ts node app/scripts/run-e2e.mjs --use-prepared
```

These artifacts use only the disposable `demo-watershed` emulator project. They
are test builds; production deployment builds use their own reviewed workflow.
