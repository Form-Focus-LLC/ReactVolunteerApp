import { test, expect } from '@playwright/test';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { initializeApp as initializeAdminApp, deleteApp as deleteAdminApp, type App as AdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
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
let adminApp: AdminApp;

test.beforeAll(async () => {
  process.env.FIRESTORE_EMULATOR_HOST = `127.0.0.1:${firestorePort}`;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = `127.0.0.1:${Number(process.env.E2E_AUTH_PORT || 9099)}`;
  adminApp = initializeAdminApp({ projectId }, 'volunteer-journey-e2e');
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
  if (adminApp) await deleteAdminApp(adminApp);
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

test('visitor can use public navigation and forms without the gated document feature', async ({ page }) => {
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

  await expect(page.getByRole('link', { name: /documents/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /documents/i })).toHaveCount(0);

  await page.getByRole('link', { name: 'Events', exact: true }).click();
  await expect(page.getByText('Trail Cleanup')).toBeVisible();
  await page.getByRole('button', { name: /rsvp/i }).click();
  await expect(page.getByRole('heading', { name: /sign in/i })).toBeVisible();
});

test('production document gate removes desktop/mobile entrypoints and redirects bookmarks without fetching PDFs', async ({ page }) => {
  const documentRequests: string[] = [];
  page.on('request', request => {
    if (/listPublicDocuments|missing-cleanup-packet|PdfPreview-|pdf\.worker/.test(request.url())) {
      documentRequests.push(request.url());
    }
  });

  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    for (const path of ['/documents', '/documents/doc-1?from=bookmark', '/documentDetail']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole('heading', { name: /creek & watershed clean-up/i })).toBeVisible();
      await expect(page.getByRole('link', { name: /documents/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /documents/i })).toHaveCount(0);
      await expect(page.getByRole('dialog', { name: /cleanup packet/i })).toHaveCount(0);
      await page.getByRole('link', { name: 'Events', exact: true }).click();
      await expect(page.getByText('Trail Cleanup')).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(/\/$/);
    }
  }
  expect(documentRequests).toEqual([]);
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
  await signupDialog.getByPlaceholder('Password', { exact: true }).fill('secret123456789');
  await signupDialog.getByPlaceholder('Confirm Password').fill('secret123456789');
  await signupDialog.getByRole('button', { name: /create account/i }).click();
  await expect(page.getByRole('button', { name: /account menu/i })).toBeVisible();
  await expect(signupDialog).toHaveCount(0);
  const email = `e2e_${suffix}@example.test`;
  const authPort = Number(process.env.E2E_AUTH_PORT || 9099);
  const uid = (await getAdminAuth(adminApp).getUserByEmail(email)).uid;
  const verification = await page.request.post(`http://127.0.0.1:${authPort}/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-api-key`, {
    headers: { Authorization: 'Bearer owner' },
    data: { localId: uid, emailVerified: true },
  });
  expect(verification.ok()).toBe(true);
  await page.getByRole('button', { name: /i verified my email/i }).click();
  await expect(page.getByText(/verify your email address before posting/i)).toHaveCount(0);

  await page.getByRole('link', { name: 'Events', exact: true }).click();
  await page.getByRole('button', { name: /rsvp/i }).click();
  await page.getByRole('button', { name: /confirm rsvp/i }).click();
  await expect(page.getByRole('button', { name: /going/i })).toBeVisible();

  await page.getByRole('link', { name: /forum/i }).click();
  await page.getByRole('button', { name: /new post/i }).click();
  const newPostDialog = page.getByRole('dialog', { name: /new post/i });
  const safeTitle = `First cleanup ${suffix}`;
  await newPostDialog.getByPlaceholder('Title').fill(safeTitle);
  await newPostDialog.getByPlaceholder("What's on your mind?").fill('Meet at the creek at 9 AM.');
  await newPostDialog.getByRole('button', { name: /^preview post$/i }).click();
  await expect(newPostDialog.getByRole('region', { name: 'Post preview' })).toContainText('E2E Tester');
  await newPostDialog.getByRole('button', { name: /^create post$/i }).click();
  await expect(page.getByText(safeTitle)).toBeVisible();

  await page.getByRole('button', { name: /new post/i }).click();
  const unsafeDialog = page.getByRole('dialog', { name: /new post/i });
  await unsafeDialog.getByPlaceholder('Title').fill('Unsafe post');
  await unsafeDialog.getByPlaceholder("What's on your mind?").fill('<script>alert(1)</script>');
  await unsafeDialog.getByRole('button', { name: /^preview post$/i }).click();
  await expect(page.getByText(/post blocked/i)).toBeVisible();
});

test('an Auth-only account verifies email, completes its profile, and previews before posting', async ({ page }, testInfo) => {
  const suffix = Date.now();
  const email = `incomplete_${suffix}@example.test`;
  const password = 'secret123456789';
  const account = await getAdminAuth(adminApp).createUser({ email, password, emailVerified: false });
  const userName = `river-friend-${suffix}`;
  await page.goto('/forum');
  await page.getByRole('button', { name: /sign in/i }).click();
  const signIn = page.getByRole('dialog', { name: /sign in/i });
  await signIn.getByPlaceholder('Email').fill(email);
  await signIn.getByPlaceholder('Password').fill(password);
  await signIn.getByRole('button', { name: /^sign in$/i }).click();
  await expect(signIn).toHaveCount(0);
  await expect(page.getByText(/verify your email address first/i)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Complete your public profile' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Resend verification email' }).click();
  await expect(page.getByText(/verification email sent/i)).toBeVisible();

  // Consume the emulator's actual verification action code, without a real inbox.
  const authOrigin = `http://127.0.0.1:${Number(process.env.E2E_AUTH_PORT || 9099)}`;
  const codes = await page.request.get(`${authOrigin}/emulator/v1/projects/${projectId}/oobCodes`);
  const code = (await codes.json()).oobCodes.find((item: any) => item.email === email && item.requestType === 'VERIFY_EMAIL');
  expect(code?.oobCode).toBeTruthy();
  const verified = await page.request.post(`${authOrigin}/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-api-key`, { data: { oobCode: code.oobCode } });
  expect(verified.ok()).toBe(true);
  await page.getByRole('button', { name: 'I verified my email' }).click();
  await expect(page.getByRole('heading', { name: 'Complete your public profile' })).toBeVisible();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.getByLabel('Display name').fill('River Friend');
  await page.getByLabel('User name', { exact: true }).fill(userName);
  const identityPreview = page.getByRole('region', { name: 'Public profile preview' });
  await expect(identityPreview).toContainText(`River Friend @${userName}`);
  await expect(identityPreview).not.toContainText(email);
  await page.screenshot({ path: testInfo.outputPath('profile-setup-desktop.png'), fullPage: true });
  await page.getByRole('button', { name: 'Save profile and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Complete your public profile' })).toHaveCount(0);
  await testEnv.withSecurityRulesDisabled(async context => {
    expect((await context.firestore().doc(`users/${account.uid}`).get()).data()).toMatchObject({ name: 'River Friend', userName, accountStatus: 'active' });
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Forum', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'New Post', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'New Post' });
  await modal.getByPlaceholder('Title').fill('A first post');
  await modal.getByPlaceholder("What's on your mind?").fill('Line one\nLine two');
  await modal.getByRole('button', { name: 'Preview post' }).click();
  await expect(modal.getByRole('region', { name: 'Post preview' })).toContainText(`River Friend @${userName}`);
  await testEnv.withSecurityRulesDisabled(async context => {
    expect((await context.firestore().collection('forumPosts').get()).empty).toBe(true);
  });
  await page.screenshot({ path: testInfo.outputPath('post-preview-mobile.png'), fullPage: true });
  await modal.getByRole('button', { name: 'Edit post' }).click();
  await modal.getByPlaceholder('Title').fill('A reviewed first post');
  await modal.getByRole('button', { name: 'Preview post' }).click();
  await modal.getByRole('button', { name: 'Create Post' }).click();
  await expect(modal).toHaveCount(0);
  await page.getByRole('heading', { name: 'A reviewed first post' }).click();
  await expect(page.getByText(`River Friend @${userName}`)).toBeVisible();
  await expect(page.getByText('Line one\nLine two')).toBeVisible();
  await page.getByPlaceholder('Write a reply...').fill('I can bring cleanup supplies.');
  await page.getByPlaceholder('Write a reply...').press('Enter');
  await expect(page.getByText('I can bring cleanup supplies.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '1 Replies', exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('heading', { name: 'A reviewed first post' }).click();
  await expect(page.getByText('I can bring cleanup supplies.', { exact: true })).toBeVisible();
});

test('account auth enforces password limits and supports reset, change, and fresh sign-in', async ({ page }) => {
  test.slow();
  const suffix = Date.now();
  const email = `auth_${suffix}@example.test`;
  const originalPassword = 'secret123456789';
  const updatedPassword = 'updated12345678';

  await page.goto('/');
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.getByRole('dialog', { name: /sign in/i }).getByRole('button', { name: /sign up/i }).click();
  const signupDialog = page.getByRole('dialog', { name: /create account/i });
  const password = signupDialog.getByPlaceholder('Password', { exact: true });
  const confirmPassword = signupDialog.getByPlaceholder('Confirm Password');

  await expect(password).toHaveAttribute('minlength', '15');
  await expect(password).toHaveAttribute('maxlength', '25');
  await expect(confirmPassword).toHaveAttribute('minlength', '15');
  await expect(confirmPassword).toHaveAttribute('maxlength', '25');

  await signupDialog.getByPlaceholder('Full Name').fill('Auth Tester');
  await signupDialog.getByPlaceholder('User Name').fill(`auth-tester-${suffix}`);
  await signupDialog.getByPlaceholder('Email').fill(email);
  await password.pressSequentially('x'.repeat(26));
  await expect(password).toHaveValue('x'.repeat(25));
  await password.fill('x'.repeat(14));
  await confirmPassword.fill('x'.repeat(14));
  expect(await password.evaluate(input => (input as HTMLInputElement).validity.tooShort)).toBe(true);
  await signupDialog.getByRole('button', { name: /create account/i }).click();
  await expect(signupDialog).toBeVisible();
  await expect(page.getByRole('button', { name: /account menu/i })).toHaveCount(0);

  await password.fill(originalPassword);
  await confirmPassword.fill(originalPassword);
  await signupDialog.getByRole('button', { name: /create account/i }).click();
  await expect(page.getByRole('button', { name: /account menu/i })).toBeVisible();

  await page.getByRole('button', { name: /account menu/i }).click();
  await page.getByRole('button', { name: /my profile/i }).click();
  await expect(page.getByRole('heading', { name: /account settings/i })).toBeVisible();
  await expect(page.getByRole('heading', { name: /upload a document|my documents/i })).toHaveCount(0);
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /documents/i })).toHaveCount(0);

  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(page.getByText(/reset email sent\. check your inbox/i)).toBeVisible();

  await page.getByRole('button', { name: 'Change', exact: true }).last().click();
  await expect(page.getByRole('heading', { name: /change password/i })).toBeVisible();
  await page.locator('input[name="currentPassword"]').fill(originalPassword);
  await page.locator('input[name="newPassword"]').fill(updatedPassword);
  await page.locator('input[name="confirmPassword"]').fill(updatedPassword);
  await page.getByRole('button', { name: /save password/i }).click();
  await expect(page.getByRole('heading', { name: /password updated/i })).toBeVisible();
  await page.getByRole('button', { name: /done/i }).click();

  await page.getByRole('button', { name: 'Sign Out', exact: true }).click();
  await expect(page.getByRole('button', { name: /sign in/i })).toBeVisible();

  await page.getByRole('button', { name: /sign in/i }).click();
  const signInDialog = page.getByRole('dialog', { name: /sign in/i });
  await signInDialog.getByPlaceholder('Email').fill(email);
  await signInDialog.getByPlaceholder('Password').fill(originalPassword);
  await signInDialog.getByRole('button', { name: /^sign in$/i }).click();
  await expect(signInDialog.getByText(/invalid email or password/i)).toBeVisible();

  await signInDialog.getByPlaceholder('Password').fill(updatedPassword);
  await signInDialog.getByRole('button', { name: /^sign in$/i }).click();
  await expect(page.getByRole('button', { name: /account menu/i })).toBeVisible();
  await expect(signInDialog).toHaveCount(0);
});

test('home shows current activity and supports voting and RSVP on desktop and mobile', async ({ page }, testInfo) => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await db.doc('events/upcoming').set({
      title: 'Neighborhood Creek Cleanup', date: '2099-09-20', time: '9:00 AM',
      location: 'Tillery Fields', description: 'Help restore the creek with your neighbors.',
    });
    const poll = {
      question: 'Where should we plant native trees?', status: 'published',
      options: [{ id: 'pond', label: 'By the pond', order: 0 }, { id: 'trail', label: 'Along the trail', order: 1 }],
      audience: 'anyone', resultVisibility: 'afterVote', resultAudience: 'public',
      privateVotes: true, allowVoteChange: false, showParticipation: true,
      opensAt: null, closesAt: null, tallies: { pond: 0, trail: 0 }, totalVotes: 0, createdAt: new Date(),
    };
    await db.doc('polls/home-poll').set(poll);
    await db.doc('polls/closed-poll').set({ ...poll, question: 'An old community question', status: 'closed' });
  });

  await page.setViewportSize({ width: 1871, height: 1000 });
  await page.goto('/');
  const events = page.getByRole('region', { name: 'Upcoming events' });
  const polls = page.getByRole('region', { name: 'Current polls' });
  const mission = page.getByRole('region', { name: 'Our Mission' });
  const join = page.getByRole('region', { name: 'Join the effort' });
  const goals = page.getByRole('region', { name: 'Our Goals' });
  const area = page.getByRole('region', { name: 'Service Area' });
  await expect(join.locator('form')).toHaveCount(2);
  await expect.poll(async () => {
    const [missionBox, eventsBox, pollsBox, goalsBox, areaBox, joinBox] = await Promise.all(
      [mission, events, polls, goals, area, join].map(locator => locator.boundingBox()),
    );
    if (!missionBox || !eventsBox || !pollsBox || !goalsBox || !areaBox || !joinBox) return false;
    return eventsBox.x > missionBox.x
      && pollsBox.x === eventsBox.x
      && pollsBox.y > eventsBox.y
      && areaBox.x === missionBox.x
      && goalsBox.x > areaBox.x
      && joinBox.y > goalsBox.y
      && areaBox.y - (missionBox.y + missionBox.height) < 80;
  }).toBe(true);
  await expect(events.getByRole('heading', { name: 'Neighborhood Creek Cleanup' })).toBeVisible();
  await expect(events.getByText('Trail Cleanup', { exact: true })).toHaveCount(0);
  await expect(polls.getByRole('radio', { name: 'By the pond' })).toBeVisible();
  await expect(polls.getByText('An old community question')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('home-desktop.png'), fullPage: true });

  await page.setViewportSize({ width: 1280, height: 900 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => {
    const [eventsBox, pollsBox, areaBox] = await Promise.all([events, polls, area].map(locator => locator.boundingBox()));
    return Boolean(eventsBox && pollsBox && areaBox && eventsBox.y < pollsBox.y && pollsBox.y < areaBox.y);
  }).toBe(true);
  await polls.getByRole('radio', { name: 'By the pond' }).check();
  await polls.getByRole('button', { name: 'Submit vote' }).click();
  await expect(polls.getByText('You voted', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath('home-mobile.png'), fullPage: true });

  await events.getByRole('button', { name: 'RSVP', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Sign In', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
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
