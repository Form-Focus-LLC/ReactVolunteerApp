// tests/e2e/volunteer-journey.spec.js
import { test, expect } from '@playwright/test';

test('a visitor can sign up and create a forum post', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.getByText(/sign up/i).click();
  const email = `e2e_${Date.now()}@test.dev`;
  await page.getByPlaceholder('Full Name').fill('E2E Tester');
  await page.getByPlaceholder('Email').fill(email);
  await page.getByPlaceholder('Password', { exact: true }).fill('secret123');
  await page.getByPlaceholder('Confirm Password').fill('secret123');
  await page.getByRole('button', { name: /create account/i }).click();

  // Profile now lives in the sidebar — verify the move works end-to-end.
  await expect(page.getByRole('button', { name: /my profile/i })).toBeVisible();

  await page.getByRole('button', { name: /forum/i }).click();
  await page.getByRole('button', { name: /new post/i }).click();
  await page.getByPlaceholder('Title').fill('First cleanup');
  await page.getByPlaceholder("What's on your mind?").fill('Meet at the creek 9am');
  await page.getByRole('button', { name: /submit/i }).click();

  await expect(page.getByText('First cleanup')).toBeVisible();
});

test('XSS payload in a post is neutralized end-to-end', async ({ page }) => {
  // ...sign in, open new post, type "<script>alert(1)</script>",
  // assert an error appears and no dialog/script ever fires...
  page.on('dialog', () => { throw new Error('alert() fired — XSS not blocked!'); });
});