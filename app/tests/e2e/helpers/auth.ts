import { expect, type Page } from '@playwright/test';

// Initial Firebase Auth persistence can take longer on a cold hosted browser.
// Keep the wait bounded without relaxing the authenticated-profile assertion.
const DEFAULT_AUTH_READY_TIMEOUT_MS = process.env.CI ? 30_000 : 15_000;

type TestCredentials = {
  email: string;
  password: string;
};

type SignInOptions = {
  startAt?: string;
  timeoutMs?: number;
};

function remaining(deadline: number): number {
  return Math.max(1, deadline - Date.now());
}

export async function waitForAuthenticatedProfile(
  page: Page,
  timeoutMs = DEFAULT_AUTH_READY_TIMEOUT_MS,
): Promise<void> {
  // The account menu requires both Firebase Auth and the authoritative
  // server-only profile read, including after a persisted session reloads.
  await expect(
    page.getByRole('button', { name: /Account menu/ }),
    'The authenticated account profile did not become ready.',
  ).toBeVisible({ timeout: timeoutMs });
}

export async function signInThroughUi(
  page: Page,
  credentials: TestCredentials,
  options: SignInOptions = {},
): Promise<void> {
  if (options.startAt) await page.goto(options.startAt);

  const timeoutMs = options.timeoutMs ?? DEFAULT_AUTH_READY_TIMEOUT_MS;
  const startupTimeoutMs = timeoutMs;
  const opener = page.getByRole('button', { name: /sign in/i }).first();
  await expect(opener, 'The sign-in control did not become available.').toBeVisible({ timeout: startupTimeoutMs });
  await opener.click();

  const dialog = page.getByRole('dialog', { name: 'Sign In' });
  await expect(dialog, 'The sign-in dialog did not open.').toBeVisible({ timeout: timeoutMs });
  await dialog.getByPlaceholder('Email').fill(credentials.email);
  await dialog.getByPlaceholder('Password').fill(credentials.password);

  const deadline = Date.now() + timeoutMs;
  await dialog.getByRole('button', { name: 'Sign In', exact: true }).click();

  try {
    await waitForAuthenticatedProfile(page, remaining(deadline));
    await expect(
      dialog,
      'The authenticated account became ready, but the sign-in dialog stayed open.',
    ).toHaveCount(0, { timeout: remaining(deadline) });
  } catch (error) {
    const [dialogText, alerts] = await Promise.all([
      dialog.textContent({ timeout: 500 }).catch(() => ''),
      page.getByRole('alert').allTextContents().catch(() => []),
    ]);
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error([
      `Sign-in did not reach authenticated profile readiness within ${timeoutMs}ms at ${page.url()}.`,
      dialogText?.trim() ? `Dialog: ${dialogText.trim()}` : '',
      alerts.length ? `Alerts: ${alerts.join(' | ')}` : '',
      detail,
    ].filter(Boolean).join('\n'), { cause: error });
  }
}
