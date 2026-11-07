import { expect, type Locator, type Page } from '@playwright/test';

export async function fillGuestParticipant(group: Locator, firstName = 'Guest', lastName = 'Neighbor') {
  await group.getByRole('textbox', { name: 'First Name', exact: true }).fill(firstName);
  await group.getByRole('textbox', { name: 'Last Name', exact: true }).fill(lastName);
  await group.getByRole('textbox', { name: 'Email', exact: true }).fill('guest@example.test');
  for (const checkbox of await group.getByRole('checkbox').all()) await checkbox.check();
}

export async function openLocalGuestForm(page: Page, eventId = 'event-1') {
  await page.goto(`/events/${eventId}`);
  const options = page.getByRole('complementary', { name: 'Event registration' });
  await options.getByRole('button', { name: 'Register for this event' }).click();
  await options.getByRole('button', { name: 'Register here', exact: true }).click();
  const form = page.getByRole('region', { name: 'Register here' });
  await expect(form).toBeVisible();
  return form;
}

/** Inject one transport failure; every retry reaches the real emulator. */
export async function failCallableOnce(page: Page, name: string, action?: string) {
  let failed = false;
  await page.route(`**/${name}`, async route => {
    if (route.request().method() !== 'POST' || failed || (action && route.request().postDataJSON()?.data?.action !== action)) return route.continue();
    failed = true;
    await route.fulfill({ status: 503, contentType: 'application/json',
      headers: { 'access-control-allow-origin': route.request().headers().origin || '*' },
      body: JSON.stringify({ error: { status: 'UNAVAILABLE', message: 'Temporary test outage. Please retry.' } }) });
  });
}
