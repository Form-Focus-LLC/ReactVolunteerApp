import { test, expect } from '@playwright/test';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const projectId = 'demo-watershed';
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const requestedFirestorePort = Number(process.env.E2E_FIRESTORE_PORT);
const firestorePort = Number.isInteger(requestedFirestorePort)
  && requestedFirestorePort > 0
  && requestedFirestorePort <= 65_535
  ? requestedFirestorePort
  : 8080;
let testEnv;

test.beforeAll(async () => {
  process.env.FIRESTORE_EMULATOR_HOST = `127.0.0.1:${firestorePort}`;
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: {
      host: '127.0.0.1',
      port: firestorePort,
      rules: readFileSync(path.join(repoRoot, 'firebase_rules/firestore.rules'), 'utf8'),
    },
  });
});

test.afterAll(async () => {
  await testEnv?.cleanup();
});

test.beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await db.doc('siteContent/main').set({
      mission: 'Keep the creek clean and the trail welcoming.',
      goals: 'Host monthly cleanups and share public resources.',
      about: {
        name: 'River Lead',
        bio: 'Local cleanup organizer.',
        imageUrl: '',
        imagePath: '',
      },
    });
    await db.doc('events/event-1').set({
      title: 'Trail Cleanup',
      date: '2026-06-15',
      time: '9:00 AM',
      location: 'Creek Park',
      description: 'Bring water and comfortable shoes.',
      lat: 30.244,
      lng: -97.712,
      createdAt: new Date(),
    });
    await db.doc('documents/doc-1').set({
      userId: 'public-owner',
      title: 'Cleanup Packet',
      name: 'cleanup-packet.pdf',
      type: 'PDF',
      size: '42 KB',
      notes: 'Public planning notes.',
      published: true,
      status: 'approved',
      visibility: 'public',
      storagePath: 'documents/public-owner/missing-cleanup-packet.pdf',
      thumbnailPath: '',
      uploadDate: new Date(),
    });
  });
});

test('visitor can use public navigation, forms, and graceful document/auth guards', async ({ page }) => {
  const suffix = Date.now();

  await page.goto('/');
  await expect(page.getByRole('navigation', { name: /primary navigation/i })).toBeVisible();
  await expect(page.getByRole('region', { name: /about me/i })).toContainText('River Lead');
  await expect(page.getByRole('heading', { name: /creek & watershed clean-up/i })).toBeVisible();
  await expect(page.getByText(/restoration plan priorities/i)).toBeVisible();

  await page.getByRole('link', { name: /remove invasive flora/i }).click();
  await expect(page).toHaveURL(/\/plants$/);
  await expect(page.getByText(/triadica sebifera/i)).toBeVisible();
  await expect(page.getByText('Warm-season growth', { exact: true })).toBeVisible();
  await expect(page.getByText('Fall color', { exact: true })).toBeVisible();
  await expect(page.getByText('Summer seed pods', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: /home/i }).click();

  await page.getByPlaceholder('Name').fill('Visitor Tester');
  await page.getByPlaceholder('Email').first().fill(`visitor_${suffix}@example.test`);
  await page.getByRole('button', { name: /sign up/i }).click();
  await expect(page.getByText(/thanks for signing up/i)).toBeVisible();

  await page.getByPlaceholder('Email').nth(1).fill(`newsletter_${suffix}@example.test`);
  await page.getByRole('button', { name: /subscribe/i }).click();
  await expect(page.getByText(/subscribed/i)).toBeVisible();

  await page.getByRole('link', { name: /documents/i }).click();
  await page.getByRole('link', { name: /cleanup packet/i }).click();
  await expect(page).toHaveURL(/\/documents\/doc-1$/);
  await expect(page.getByText(/could not load this document/i)).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/documents$/);
  await expect(page.getByRole('dialog', { name: /cleanup packet/i })).toHaveCount(0);

  await page.getByRole('link', { name: /events/i }).click();
  await expect(page.getByText('Trail Cleanup')).toBeVisible();
  await page.getByRole('button', { name: /rsvp/i }).click();
  await expect(page.getByRole('heading', { name: /sign in/i })).toBeVisible();
});

test('clean document URLs load directly and close to the document index', async ({ page }) => {
  await page.goto('/documents/doc-1');

  await expect(page).toHaveURL(/\/documents\/doc-1$/);
  await expect(page.getByRole('heading', { name: /documents/i })).toBeVisible();
  await expect(page.getByRole('dialog', { name: /cleanup packet/i })).toBeVisible();
  await expect(page.getByText(/could not load this document/i)).toBeVisible();

  await page.getByRole('button', { name: /close/i }).click();
  await expect(page).toHaveURL(/\/documents$/);
  await expect(page.getByRole('dialog', { name: /cleanup packet/i })).toHaveCount(0);
});

test('signed-in visitor can create an account, RSVP, and post safely', async ({ page }) => {
  const suffix = Date.now();
  page.on('dialog', dialog => {
    throw new Error(`Unexpected dialog fired: ${dialog.message()}`);
  });

  await page.goto('/');
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.getByRole('dialog', { name: /sign in/i }).getByRole('button', { name: /sign up/i }).click();
  const signupDialog = page.getByRole('dialog', { name: /create account/i });
  await signupDialog.getByPlaceholder('Full Name').fill('E2E Tester');
  await signupDialog.getByPlaceholder('User Name').fill(`e2e-tester-${suffix}`);
  await signupDialog.getByPlaceholder('Email').fill(`e2e_${suffix}@example.test`);
  await signupDialog.getByPlaceholder('Password', { exact: true }).fill('secret123');
  await signupDialog.getByPlaceholder('Confirm Password').fill('secret123');
  await signupDialog.getByRole('button', { name: /create account/i }).click();
  await expect(page.getByRole('button', { name: /account menu/i })).toBeVisible();

  await page.getByRole('link', { name: /events/i }).click();
  await page.getByRole('button', { name: /rsvp/i }).click();
  await page.getByRole('button', { name: /confirm rsvp/i }).click();
  await expect(page.getByRole('button', { name: /going/i })).toBeVisible();

  await page.getByRole('link', { name: /forum/i }).click();
  await page.getByRole('button', { name: /new post/i }).click();
  const newPostDialog = page.getByRole('dialog', { name: /new post/i });
  const safeTitle = `First cleanup ${suffix}`;
  await newPostDialog.getByPlaceholder('Title').fill(safeTitle);
  await newPostDialog.getByPlaceholder("What's on your mind?").fill('Meet at the creek at 9 AM.');
  await newPostDialog.getByRole('button', { name: /^create post$/i }).click();
  await expect(page.getByText(safeTitle)).toBeVisible();

  await page.getByRole('button', { name: /new post/i }).click();
  const unsafeDialog = page.getByRole('dialog', { name: /new post/i });
  await unsafeDialog.getByPlaceholder('Title').fill('Unsafe post');
  await unsafeDialog.getByPlaceholder("What's on your mind?").fill('<script>alert(1)</script>');
  await unsafeDialog.getByRole('button', { name: /^create post$/i }).click();
  await expect(page.getByText(/post blocked/i)).toBeVisible();
});

test('sign-in failures stay friendly and recoverable', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /sign in/i }).click();
  const signInDialog = page.getByRole('dialog', { name: /sign in/i });
  await signInDialog.getByPlaceholder('Email').fill('missing@example.test');
  await signInDialog.getByPlaceholder('Password').fill('wrong-password');
  await signInDialog.getByRole('button', { name: /^sign in$/i }).click();

  await expect(page.getByText(/invalid email or password/i)).toBeVisible();
  await expect(page.getByRole('heading', { name: /sign in/i })).toBeVisible();
});
