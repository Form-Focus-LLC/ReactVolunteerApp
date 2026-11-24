import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { createHash, randomUUID } from 'node:crypto';
import { initializeApp as initializeAdminApp, deleteApp as deleteAdminApp } from 'firebase-admin/app';
import { getStorage as getAdminStorage } from 'firebase-admin/storage';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { forumAuthorKey, sanitizeCsvDocument, GUEST_CONSENT_VERSION, APF_WAIVER_SHA256 } from '@watershed/shared';
import AxeBuilder from '@axe-core/playwright';
import { fileURLToPath } from 'node:url';
import { signInThroughUi } from './helpers/auth';
import { failCallableOnce } from './helpers/guest-events';
import {
  deleteApp,
  initializeApp as initializeClientApp,
  type FirebaseApp,
} from 'firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth as getClientAuth,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import {
  connectStorageEmulator,
  getStorage as getClientStorage,
  ref as storageRef,
  uploadBytes as uploadStorageBytes,
  type FirebaseStorage,
} from 'firebase/storage';

const projectId = 'demo-watershed';
const region = 'us-central1';
const emulatorHost = '127.0.0.1';

function emulatorPort(name: string, fallback: number): number {
  const port = Number(process.env[name]);
  return Number.isInteger(port) && port > 0 && port <= 65_535 ? port : fallback;
}

const appPort = emulatorPort('E2E_APP_PORT', 5173);
const authPort = emulatorPort('E2E_AUTH_PORT', 9099);
const firestorePort = emulatorPort('E2E_FIRESTORE_PORT', 8080);
const storagePort = emulatorPort('E2E_STORAGE_PORT', 9199);
const functionsPort = emulatorPort('E2E_FUNCTIONS_PORT', 5001);
const appOrigin = `http://${emulatorHost}:${appPort}`;
const authEmulatorUrl = `http://${emulatorHost}:${authPort}`;
const callableBaseUrl = `http://${emulatorHost}:${functionsPort}/${projectId}/${region}`;
const firestoreClearUrl = `http://${emulatorHost}:${firestorePort}/emulator/v1/projects/${projectId}/databases/(default)/documents`;
const authClearUrl = `${authEmulatorUrl}/emulator/v1/projects/${projectId}/accounts`;
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

process.env.FIRESTORE_EMULATOR_HOST = `${emulatorHost}:${firestorePort}`;
process.env.FIREBASE_AUTH_EMULATOR_HOST = `${emulatorHost}:${authPort}`;
process.env.FIREBASE_STORAGE_EMULATOR_HOST = `${emulatorHost}:${storagePort}`;
process.env.GCLOUD_PROJECT = projectId;
process.env.GOOGLE_CLOUD_PROJECT = projectId;

const clientConfig = {
  apiKey: 'demo-api-key',
  authDomain: `${projectId}.firebaseapp.com`,
  projectId,
  storageBucket: `${projectId}.appspot.com`,
  appId: '1:000000000000:web:0000000000000000000000',
};

type CallablePayload<T> = {
  result?: T;
  error?: {
    status?: string;
    message?: string;
  };
};

type TestUser = {
  uid: string;
  email: string;
  password: string;
  token: string;
  storage: FirebaseStorage;
};

let testEnv: any;
const clientApps: FirebaseApp[] = [];

function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${randomUUID()}@example.test`;
}

function createClientAuth() {
  const app = initializeClientApp(clientConfig, `callable-e2e-${randomUUID()}`);
  clientApps.push(app);
  const auth = getClientAuth(app);
  connectAuthEmulator(auth, authEmulatorUrl, { disableWarnings: true });
  return auth;
}

async function parseCallableResponse<T>(response: APIResponse): Promise<CallablePayload<T>> {
  const text = await response.text();
  return text ? JSON.parse(text) : {};
}

async function callFunction<T>(
  request: APIRequestContext,
  name: string,
  data: Record<string, unknown> = {},
  token?: string,
): Promise<T> {
  const response = await request.post(`${callableBaseUrl}/${name}`, {
    data: { data },
    headers: {
      Origin: appOrigin,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const payload = await parseCallableResponse<T>(response);
  if (!response.ok() || payload.error) {
    throw new Error(payload.error?.message || `${name} failed with ${response.status()}`);
  }
  return payload.result as T;
}

async function expectCallableError(
  request: APIRequestContext,
  name: string,
  data: Record<string, unknown>,
  token: string | undefined,
  message: RegExp,
): Promise<void> {
  const response = await request.post(`${callableBaseUrl}/${name}`, {
    data: { data },
    headers: {
      Origin: appOrigin,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const payload = await parseCallableResponse<unknown>(response);
  expect(payload.error?.message || '').toMatch(message);
}

async function withAdminDb<T>(fn: (firestore: any) => Promise<T>): Promise<T> {
  let result!: T;
  await testEnv.withSecurityRulesDisabled(async (context: any) => {
    result = await fn(context.firestore());
  });
  return result;
}

async function withAdminStorage<T>(fn: (bucket: any) => Promise<T>): Promise<T> {
  const app = initializeAdminApp({ projectId, storageBucket: clientConfig.storageBucket }, `storage-test-${randomUUID()}`);
  try { return await fn(getAdminStorage(app).bucket()); }
  finally { await deleteAdminApp(app); }
}

async function setDoc(docPath: string, data: Record<string, unknown>): Promise<void> {
  await withAdminDb(async (firestore) => {
    await firestore.doc(docPath).set(data);
  });
}

async function addDoc(collectionPath: string, data: Record<string, unknown>): Promise<string> {
  return withAdminDb(async (firestore) => {
    const ref = await firestore.collection(collectionPath).add(data);
    return ref.id;
  });
}

async function getDocData(docPath: string): Promise<Record<string, any> | undefined> {
  return withAdminDb(async (firestore) => {
    const snap = await firestore.doc(docPath).get();
    return snap.exists ? snap.data() : undefined;
  });
}

async function expectDocExists(docPath: string, exists: boolean): Promise<void> {
  await withAdminDb(async (firestore) => {
    const snap = await firestore.doc(docPath).get();
    expect(snap.exists).toBe(exists);
  });
}

async function collectionData(collectionPath: string): Promise<Array<Record<string, any>>> {
  return withAdminDb(async (firestore) => {
    const snap = await firestore.collection(collectionPath).get();
    return snap.docs.map((doc: any) => ({ id: doc.id, ...doc.data() }));
  });
}

async function setCustomClaims(uid: string, claims: Record<string, unknown>): Promise<void> {
  const response = await fetch(`${authEmulatorUrl}/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-api-key`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer owner',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      localId: uid,
      customAttributes: JSON.stringify(claims),
    }),
  });
  if (!response.ok) {
    throw new Error(`Could not set custom claims: ${await response.text()}`);
  }
}

async function setEmailVerified(uid: string): Promise<void> {
  const response = await fetch(`${authEmulatorUrl}/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-api-key`, {
    method: 'POST',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ localId: uid, emailVerified: true }),
  });
  if (!response.ok) throw new Error(`Could not verify test email: ${await response.text()}`);
}

async function createSignedInUser(options: {
  email?: string;
  password?: string;
  name?: string;
  userName?: string;
  admin?: boolean;
  adminMfa?: boolean;
  unverified?: boolean;
} = {}): Promise<TestUser> {
  const password = options.password ?? 'secret123';
  const email = options.email ?? uniqueEmail(options.admin ? 'admin' : 'user');
  const auth = createClientAuth();
  const credential = await createUserWithEmailAndPassword(auth, email, password);
  const uid = credential.user.uid;
  if (!options.unverified) await setEmailVerified(uid);
  const userName = options.userName ?? (options.admin ? 'admin-tester' : 'user-tester');

  await setDoc(`users/${uid}`, {
    name: options.name ?? (options.admin ? 'Admin Tester' : 'User Tester'),
    userName,
    email,
    role: options.admin ? 'admin' : 'user',
    votes: {},
    moderated: false,
    joinDate: new Date(),
  });
  await setDoc(`userNames/${userName}`, {
    uid,
    userName,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  if (options.admin) {
    await setCustomClaims(uid, {
      admin: true,
      ...(options.adminMfa === false ? {} : { desktop_admin_mfa: true }),
    });
    await signOut(auth);
    await signInWithEmailAndPassword(auth, email, password);
  }

  const token = await auth.currentUser!.getIdToken(true);
  const storage = getClientStorage(auth.app);
  connectStorageEmulator(storage, emulatorHost, storagePort);
  return { uid, email, password, token, storage };
}

async function uploadDocumentForUser(
  request: APIRequestContext,
  user: TestUser,
  options: {
    title: string;
    visibility?: 'public' | 'private';
    notes?: string;
    publish?: boolean;
    admin?: boolean;
    thumbnail?: boolean;
  },
): Promise<{ id: string; ticketId: string; storagePath: string; thumbnailPath: string }> {
  const bytes = new Uint8Array([37, 80, 68, 70]);
  const ticket = await callFunction<{ ticketId: string; storagePath: string; thumbnailPath: string }>(
    request,
    'createDocumentUploadTicket',
    { name: `${options.title}.pdf`, contentType: 'application/pdf', sizeBytes: bytes.length, wantsThumbnail: options.thumbnail === true },
    user.token,
  );
  await uploadStorageBytes(storageRef(user.storage, ticket.storagePath), bytes, {
    contentType: 'application/pdf',
    customMetadata: { published: 'false', ticketId: ticket.ticketId, role: 'document' },
  });
  if (ticket.thumbnailPath) {
    await uploadStorageBytes(storageRef(user.storage, ticket.thumbnailPath), new Uint8Array([255, 216, 255, 217]), {
      contentType: 'image/jpeg',
      customMetadata: { published: 'false', ticketId: ticket.ticketId, role: 'thumbnail' },
    });
  }
  const result = await callFunction<{ id: string }>(
    request,
    options.admin ? 'createAdminDocumentRecord' : 'createDocumentRecord',
    {
      ticketId: ticket.ticketId,
      title: options.title,
      notes: options.notes || '',
      visibility: options.visibility || 'private',
      publish: options.publish === true,
      // These forged legacy fields must be ignored by the server.
      storageUrl: 'https://attacker.example/forged',
      storagePath: 'documents/another-user/forged.pdf',
      contentType: 'text/html',
      size: '999 GB',
    },
    user.token,
  );
  return { id: result.id, ticketId: ticket.ticketId, storagePath: ticket.storagePath, thumbnailPath: ticket.thumbnailPath };
}

async function tokenFor(email: string, password: string): Promise<string> {
  const auth = createClientAuth();
  const credential = await signInWithEmailAndPassword(auth, email, password);
  return credential.user.getIdToken(true);
}

async function clearEmulators(request: APIRequestContext): Promise<void> {
  const firestoreResponse = await request.delete(firestoreClearUrl);
  expect(firestoreResponse.ok()).toBe(true);
  const authResponse = await request.delete(authClearUrl);
  expect(authResponse.ok()).toBe(true);
  await setDoc('systemState/mailingAddressIndex', { complete: true, completedAt: new Date() });
}

function sampleGeojson(): string {
  return JSON.stringify({
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-97.712, 30.244] },
      properties: { stroke: '#ff0000', text: 'Trail marker', unsafe: '<script>x</script>' },
    }],
  });
}

// Tests reset emulator state before each case. This enables test-level CI
// sharding while the Playwright worker limit keeps each shard sequential.
test.describe.configure({ mode: 'parallel' });

test('admin diagnostic logs expand with original causes, breadcrumbs and keyboard access', async ({ request, page }, testInfo) => {
  const admin = await createSignedInUser({ admin: true });
  await callFunction(request, 'logClientError', {
    context: 'AdminNewsletter-save', message: 'Could not save the newsletter draft.', stack: 'Error: offline\n at saveDraft (AdminNewsletter.tsx:75)',
    actorName: 'Impostor', actorUid: 'some-other-admin', actorIsAdmin: false,
    url: `${appOrigin}/admin/mailing-list?token=private#secret`,
    extra: { componentStack: 'at AdminNewsletter', body: 'PRIVATE MESSAGE' },
    diagnostics: { operation: 'saveNewsletterDraft', source: 'app/src/components/admin/AdminNewsletter.tsx',
      error: { name: 'FirebaseError', code: 'functions/unavailable' },
      causes: [{ name: 'TimeoutError', message: 'Timed out Bearer private-token' }],
      breadcrumbs: [{ at: new Date().toISOString(), category: 'callable', action: 'saveNewsletterDraft', status: 'failed', route: `${appOrigin}/admin/mailing-list?token=private` }],
      requestBody: 'PRIVATE MESSAGE',
    },
  }, admin.token);
  const stored = (await collectionData('errorLogs'))[0];
  expect(JSON.stringify(stored)).not.toMatch(/PRIVATE MESSAGE|private-token|token=private|#secret/);
  expect(stored.actorUid).toBe(admin.uid);
  expect(stored).toMatchObject({ actorName: '@admin-tester', actorIsAdmin: true });
  expect(JSON.stringify(stored)).not.toContain('Impostor');
  await page.goto('/admin/logs'); await signInThroughUi(page, admin); await page.goto('/admin/logs');
  const summary = page.locator('summary').filter({ hasText: 'Could not save the newsletter draft.' });
  await expect(summary).toBeVisible();
  await expect(summary).toContainText('Admin: @admin-tester');
  await summary.focus(); await page.keyboard.press('Enter');
  const row = summary.locator('..');
  await expect(row.getByRole('heading', { name: 'Stack trace' })).toBeVisible();
  await expect(row.getByRole('heading', { name: 'Original causes' })).toBeVisible();
  await expect(row.getByText('app/src/components/admin/AdminNewsletter.tsx', { exact: true })).toBeVisible();
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(axe.violations.map(item => ({ id: item.id, nodes: item.nodes.map(node => node.target) }))).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath('admin-expanded-diagnostic-log.png'), fullPage: true });
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await summary.focus(); await page.keyboard.press('Space');
  await expect(row.getByRole('heading', { name: 'Stack trace' })).not.toBeVisible();
});

test('newsletter workflow imports Field Notes into private Storage and browses sent history', async ({ page }, testInfo) => {
  test.slow();
  const admin = await createSignedInUser({ admin: true });
  await setDoc('newsletterSendAttempts/recorded-issue', { subject: 'Recorded issue', revision: 1, status: 'simulated', count: 2, at: '2026-11-01T12:00:00.000Z', content: { subject: 'Recorded issue', body: 'The original recorded newsletter.' } });
  await page.goto('/admin/mailing-list'); await signInThroughUi(page, admin); await page.goto('/admin/mailing-list');
  await expect(page.getByRole('heading', { name: 'Newsletter editor' })).toBeVisible();
  const sections = page.getByRole('navigation', { name: 'Mailing sections' });
  await sections.getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByRole('button', { name: 'Use Field Notes starter' }).click();
  await page.getByRole('dialog', { name: 'Use newsletter template' }).getByRole('button', { name: 'Replace draft content' }).click();
  await expect(page.getByText('Your sections', { exact: true })).toBeVisible();
  await expect(page.getByTitle('Field Notes email preview')).toHaveAttribute('sandbox', '');
  await expect(page.frameLocator('iframe[title="Field Notes email preview"]').getByRole('heading', { name: /A little care/ })).toBeVisible();
  await page.getByTitle('Field Notes email preview').screenshot({ path: testInfo.outputPath('newsletter-email-preview.png') });
  await page.screenshot({ path: testInfo.outputPath('newsletter-field-notes-desktop.png'), fullPage: true });
  await page.getByRole('button', { name: /^1\. Details/ }).click();
  await page.getByLabel('Newsletter subject').fill('Neighborhood Field Notes');
  await page.getByLabel('Preview text', { exact: true }).fill('Updates from the creek');
  await page.getByRole('button', { name: 'Save newsletter draft' }).click();
  await expect(page.getByText('Draft saved. No email was sent.')).toBeVisible();
  await page.getByRole('button', { name: /^2\. Content/ }).click();
  await page.getByRole('button', { name: 'Save as template', exact: true }).click();
  await page.getByRole('dialog', { name: 'Save newsletter template' }).getByLabel('Template name').fill('Our first Field Notes');
  await page.getByRole('dialog', { name: 'Save newsletter template' }).getByRole('button', { name: 'Save template', exact: true }).click();
  await expect(page.getByText('Template saved in Templates. No email was sent.')).toBeVisible();
  await sections.getByRole('button', { name: 'Templates', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Use template Our first Field Notes', exact: true })).toBeVisible();
  await page.getByLabel('Template file', { exact: true }).setInputFiles(new URL('../../../docs/design/newsletter/newsletter-editor.html', import.meta.url).pathname);
  await page.getByLabel('Imported template name').fill('Imported Field Notes');
  await page.getByRole('button', { name: 'Import template', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Use template Imported Field Notes', exact: true })).toBeVisible();
  await page.reload();
  await sections.getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByRole('button', { name: 'Use template Our first Field Notes', exact: true }).click();
  await page.getByRole('dialog', { name: 'Use newsletter template' }).getByRole('button', { name: 'Replace draft content' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Phone', exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath('newsletter-field-notes-mobile.png'), fullPage: true });
  await sections.getByRole('button', { name: 'Sent history', exact: true }).click();
  await page.getByRole('button', { name: 'View newsletter Recorded issue', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Newsletter history details' })).toContainText('The original recorded newsletter.');
  await page.getByRole('dialog', { name: 'Newsletter history details' }).getByRole('button', { name: 'Close', exact: true }).click();
  await sections.getByRole('button', { name: 'Groups', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mailing groups', exact: true })).toBeVisible();
});


test('newsletter drafts and tests enforce MFA, revisions and recipient isolation', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true, userName: 'newsletter-admin' });
  const noMfa = await createSignedInUser({ admin: true, adminMfa: false, userName: 'newsletter-no-mfa' });
  const unverified = await createSignedInUser({ admin: true, unverified: true, userName: 'newsletter-unverified' });
  const member = await createSignedInUser({ userName: 'newsletter-member' });
  for (const name of ['getNewsletterDraft', 'saveNewsletterDraft', 'sendNewsletterTest', 'sendNewsletter']) {
    await expectCallableError(request, name, {}, undefined, /signed in/i);
    await expectCallableError(request, name, {}, noMfa.token, /two-step/i);
    await expectCallableError(request, name, {}, member.token, /admin access/i);
    await expectCallableError(request, name, {}, unverified.token, /admin access/i);
  }
  const content = { subject: 'Creek cleanup', body: 'Saturday at 9.', revision: 0 };
  expect(await callFunction(request, 'getNewsletterDraft', {}, admin.token)).toMatchObject({ revision: 0, subscriberSendingEnabled: false, testRecipient: admin.email });
  expect(await callFunction(request, 'saveNewsletterDraft', content, admin.token)).toMatchObject({ revision: 1 });
  await expectCallableError(request, 'saveNewsletterDraft', content, admin.token, /another administrator/i);
  await expectCallableError(request, 'saveNewsletterDraft', { ...content, revision: 1, subject: 'bad\nheader' }, admin.token, /control characters/i);
  const attempt = { revision: 1, requestId: randomUUID(), confirmed: true, to: 'someone-else@example.test', recipients: ['someone-else@example.test'] };
  await expectCallableError(request, 'sendNewsletterTest', { ...attempt, confirmed: false }, admin.token, /confirm/i);
  await expectCallableError(request, 'sendNewsletterTest', attempt, admin.token, /paused/i);
  expect(await collectionData('newsletterTestAttempts')).toHaveLength(0);
  await setDoc('systemState/newsletterDelivery', { enabled: true, trackingDisabledVerified: true, folderId: 1, listId: 2, webhookTokenHash: 'a'.repeat(64) });
  await expectCallableError(request, 'sendNewsletterTest', { ...attempt, revision: 0 }, admin.token, /save or reload/i);
  const first = await callFunction<Record<string, unknown>>(request, 'sendNewsletterTest', attempt, admin.token);
  expect(first).toMatchObject({ status: 'simulated', to: admin.email, revision: 1 });
  expect(await callFunction(request, 'sendNewsletterTest', attempt, admin.token)).toMatchObject(first);
  expect(await collectionData('newsletterTestAttempts')).toHaveLength(1);
  expect(await callFunction(request, 'getNewsletterDraft', {}, admin.token)).toMatchObject({ subject: content.subject, body: content.body, revision: 1, lastTest: { status: 'simulated' } });
});

test('newsletter formatting is validated and preserved in drafts and schedule snapshots', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const richDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cleanup details', marks: [{ type: 'underline' }] }] }] };
  await callFunction(request, 'saveNewsletterDraft', { subject: 'Formatted', body: 'Untrusted fallback', richDoc, revision: 0 }, admin.token);
  expect(await callFunction(request, 'getNewsletterDraft', {}, admin.token)).toMatchObject({ richDoc, body: 'Cleanup details' });
  await expectCallableError(request, 'saveNewsletterDraft', { subject: 'Old client', body: 'Plain', revision: 1 }, admin.token, /refresh or restart/i);
  await expectCallableError(request, 'saveNewsletterDraft', { subject: 'Unsafe', body: 'Plain', richDoc: { type: 'doc', content: [{ type: 'iframe' }] }, revision: 1 }, admin.token, /unsupported/i);
  const id = randomUUID();
  const centralTime = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) + 'T09:00';
  await callFunction(request, 'manageEmailSchedule', { action: 'create', id, centralTime, draftRevision: 1, confirmed: true }, admin.token);
  expect(await getDocData(`emailSchedules/${id}`)).toMatchObject({ richDoc, body: 'Cleanup details' });
});

test('newsletter uncertain send results block further sends even after editing', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true, userName: 'newsletter-uncertain' });
  await setDoc('systemState/newsletterDelivery', { enabled: true, trackingDisabledVerified: true, folderId: 1, listId: 2, webhookTokenHash: 'a'.repeat(64) });
  await setDoc('newsletterDrafts/current', { subject: 'Cleanup', body: 'Details', revision: 1, lastTest: { status: 'unknown', requestId: randomUUID(), revision: 1 } });
  await callFunction(request, 'saveNewsletterDraft', { subject: 'Edited', body: 'Details', revision: 1 }, admin.token);
  await expectCallableError(request, 'sendNewsletterTest', { revision: 2, requestId: randomUUID(), confirmed: true }, admin.token, /unconfirmed result/i);
  expect(await collectionData('newsletterTestAttempts')).toHaveLength(0);
});

test('newsletter subscriber send is gated, idempotent and preserves topic opt-outs', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  await callFunction(request, 'subscribeMailingList', { email: 'newsletter@example.test' });
  const contact = (await collectionData('mailingList'))[0];
  await callFunction(request, 'saveNewsletterDraft', { subject: 'Cleanup', body: 'Details', revision: 0,
    audience: { topic: 'newsletters', contactIds: [contact.id], groupIds: [] } }, admin.token);
  const attempt = { revision: 1, requestId: randomUUID(), confirmed: true };
  await expectCallableError(request, 'sendNewsletter', attempt, admin.token, /setup is not complete/i);
  await setDoc('systemState/newsletterDelivery', { enabled: true, trackingDisabledVerified: true, folderId: 1, listId: 2, webhookTokenHash: 'a'.repeat(64) });
  const first = await callFunction<Record<string, unknown>>(request, 'sendNewsletter', attempt, admin.token);
  expect(first).toMatchObject({ status: 'simulated', count: 1 });
  expect(await callFunction(request, 'sendNewsletter', attempt, admin.token)).toMatchObject(first);
  await expectCallableError(request, 'sendNewsletter', { ...attempt, requestId: randomUUID() }, admin.token, /already submitted/i);
  expect(await collectionData('newsletterSendAttempts')).toHaveLength(1);
  const detail = await callFunction<any>(request, 'getNewsletterDraft', { view: 'history-detail', kind: 'newsletters', id: attempt.requestId }, admin.token);
  expect(detail.content).toMatchObject({ subject: 'Cleanup', body: 'Details' });
});

test('newsletter history paginates tied dates and retains immutable sent copies', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const member = await createSignedInUser({});
  const at = '2026-11-01T12:00:00.000Z';
  for (let i = 0; i < 21; i++) await setDoc(`newsletterSendAttempts/history-${String(i).padStart(2, '0')}`, {
    at, status: 'accepted', revision: i + 1, count: 2, campaignId: i + 1,
    content: { subject: `Issue ${i}`, body: `Original message ${i}`, previewText: 'Original preview' },
  });
  await setDoc('newsletterSendAttempts/legacy', { at: '2025-01-01T00:00:00.000Z', status: 'failed', revision: 1 });
  await expectCallableError(request, 'getNewsletterDraft', { view: 'history', kind: 'newsletters' }, member.token, /admin access/i);
  const first = await callFunction<any>(request, 'getNewsletterDraft', { view: 'history', kind: 'newsletters' }, admin.token);
  expect(first.items).toHaveLength(20);
  const second = await callFunction<any>(request, 'getNewsletterDraft', { view: 'history', kind: 'newsletters', cursor: first.nextCursor }, admin.token);
  expect(second.items).toHaveLength(2); expect(second.nextCursor).toBeNull();
  expect(new Set([...first.items, ...second.items].map(item => item.id)).size).toBe(22);
  await callFunction(request, 'saveNewsletterDraft', { subject: 'A new draft', body: 'Current text', revision: 0 }, admin.token);
  expect(await callFunction(request, 'getNewsletterDraft', { view: 'history-detail', kind: 'newsletters', id: 'history-20' }, admin.token)).toMatchObject({ content: { subject: 'Issue 20', body: 'Original message 20' } });
  expect(await callFunction(request, 'getNewsletterDraft', { view: 'history-detail', kind: 'newsletters', id: 'legacy' }, admin.token)).toMatchObject({ content: null });
  await expectCallableError(request, 'getNewsletterDraft', { view: 'history', kind: 'otherCollection' }, admin.token, /choose/i);
  await expectCallableError(request, 'getNewsletterDraft', { view: 'history', kind: 'newsletters', cursor: { at, id: '../private' } }, admin.token, /invalid history/i);
});

test('public updates require admin publication and expose only published newsletter text', async ({ request, page }) => {
  const admin = await createSignedInUser({ admin: true });
  const noMfa = await createSignedInUser({ admin: true, adminMfa: false });
  const member = await createSignedInUser();
  expect(await callFunction<any>(request, 'listPublicUpdates')).toMatchObject({ items: [], nextCursor: null });
  await expectCallableError(request, 'publishAnnouncement', { requestId: randomUUID(), title: 'No', body: 'Access' }, member.token, /admin access/i);
  await expectCallableError(request, 'publishAnnouncement', { requestId: randomUUID(), title: 'No', body: 'Access' }, noMfa.token, /two-step verification/i);
  const requestId = randomUUID();
  const announcement = await callFunction<{ id: string }>(request, 'publishAnnouncement', { requestId, title: '  Cleanup day  ', body: '  Bring gloves.  ' }, admin.token);
  expect(announcement.id).toBe(`announcement-${requestId}`);
  expect(await callFunction(request, 'publishAnnouncement', { requestId, title: 'Cleanup day', body: 'Bring gloves.' }, admin.token)).toEqual(announcement);
  await expectCallableError(request, 'publishAnnouncement', { requestId, title: 'Changed', body: 'Bring gloves.' }, admin.token, /already used/i);
  await setDoc('newsletterSendAttempts/not-sent', { status: 'simulated', content: { subject: 'Private draft', body: 'Do not publish' } });
  await expectCallableError(request, 'publishNewsletterToSite', { attemptId: 'not-sent' }, admin.token, /confirmed subscriber newsletter/i);
  await setDoc('newsletterSendAttempts/sent-issue', { status: 'accepted', at: '2026-11-01T12:00:00.000Z', revision: 1,
    subject: 'Field notes', count: 2, to: 'private@example.test', content: { subject: 'Field notes', body: 'The original newsletter.', previewText: 'This week' } });
  await expectCallableError(request, 'publishNewsletterToSite', { attemptId: 'sent-issue' }, member.token, /admin access/i);
  expect((await callFunction<any>(request, 'listPublicUpdates')).items.map((item: any) => item.title)).toEqual(['Cleanup day']);
  const newsletter = await callFunction<{ id: string }>(request, 'publishNewsletterToSite', { attemptId: 'sent-issue' }, admin.token);
  expect(newsletter.id).toBe('newsletter-sent-issue');
  const published = await callFunction<any>(request, 'listPublicUpdates');
  expect(published.items).toHaveLength(2);
  expect(published.items.find((item: any) => item.id === newsletter.id)).toMatchObject({ kind: 'newsletter', title: 'Field notes', body: 'The original newsletter.', previewText: 'This week' });
  expect(JSON.stringify(published)).not.toContain('private@example.test');
  const client = testEnv.unauthenticatedContext().firestore();
  await expect(client.collection('publicUpdates').get()).rejects.toThrow();
  await expect(client.collection('publicUpdates').doc(newsletter.id).set({ visible: true })).rejects.toThrow();
  for (let i = 0; i < 8; i++) await setDoc(`publicUpdates/announcement-seed-${i}`, {
    kind: 'announcement', title: `Seed ${i}`, body: 'Public text', previewText: '', visible: true,
    publishedAt: '2026-11-01T12:00:00.000Z',
  });
  const first = await callFunction<any>(request, 'listPublicUpdates');
  const second = await callFunction<any>(request, 'listPublicUpdates', { cursor: first.nextCursor });
  expect(first.items).toHaveLength(8);
  expect(second.items).toHaveLength(2);
  expect(new Set([...first.items, ...second.items].map((item: any) => item.id)).size).toBe(10);
  await expectCallableError(request, 'unpublishPublicUpdate', { id: newsletter.id }, member.token, /admin access/i);
  await callFunction(request, 'unpublishPublicUpdate', { id: newsletter.id }, admin.token);
  expect((await callFunction<any>(request, 'listPublicUpdates')).items.map((item: any) => item.id)).not.toContain(newsletter.id);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Friends of Tillery Fields', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Announcements & newsletters' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Cleanup day' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Field notes' })).toHaveCount(0);
  await page.goto('/admin'); await signInThroughUi(page, admin); await page.goto('/admin');
  await page.getByRole('navigation', { name: 'Administration' }).getByRole('button', { name: 'Site Content' }).click();
  await page.getByLabel('Announcement title').fill('From the admin page');
  await page.getByLabel('Announcement text').fill('See you Saturday.');
  await page.getByRole('button', { name: 'Publish announcement' }).click();
  await expect(page.getByText('Announcement published on the website. No email was sent.')).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'From the admin page' })).toBeVisible();
  await page.goto('/admin');
  await page.getByRole('navigation', { name: 'Administration' }).getByRole('button', { name: 'Mailing' }).click();
  await page.getByRole('navigation', { name: 'Mailing sections' }).getByRole('button', { name: 'Sent history' }).click();
  await page.getByRole('button', { name: 'View newsletter Field notes' }).click();
  const history = page.getByRole('dialog', { name: 'Newsletter history details' });
  await history.getByRole('button', { name: 'Post to website' }).click();
  await expect(history.getByRole('button', { name: 'Posted to website' })).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Field notes' })).toBeVisible();
});

test('newsletter unsubscribe and authenticated webhooks are replay-safe and keep reminders', async ({ request, page }) => {
  const email = 'unsubscribe@example.test', token = 'b'.repeat(64), secret = 'c'.repeat(64);
  const hash = (value: string) => createHash('sha256').update(value).digest('hex');
  await setDoc('mailingList/unsubscribe', { email, status: 'subscribed', preferences: { newsletters: true, reminders: true } });
  await setDoc(`mailingAddressIndex/csv-${hash(email)}`, { contactIds: ['unsubscribe'] });
  await setDoc(`newsletterUnsubscribeTokens/${hash(token)}`, { email });
  await setDoc('systemState/newsletterDelivery', { webhookTokenHash: hash(secret) });
  expect((await request.post(`${callableBaseUrl}/brevoNewsletterWebhook`, { data: { email, event: 'hard_bounce' } })).status()).toBe(401);
  expect((await request.get(`${callableBaseUrl}/unsubscribeNewsletter`)).status()).toBe(405);
  await page.goto(`/newsletter/unsubscribe#${token}`);
  await expect(page.getByRole('button', { name: 'Unsubscribe from newsletters' })).toBeVisible();
  expect(await getDocData('mailingList/unsubscribe')).toMatchObject({ preferences: { newsletters: true, reminders: true } });
  await page.getByRole('button', { name: 'Unsubscribe from newsletters' }).click();
  await expect(page.getByRole('status')).toContainText('unsubscribed from newsletters');
  for (let i = 0; i < 2; i++) expect((await request.post(`${callableBaseUrl}/unsubscribeNewsletter`, { data: { token } })).status()).toBe(200);
  expect(await getDocData('mailingList/unsubscribe')).toMatchObject({ status: 'subscribed', preferences: { newsletters: false, reminders: true } });
  expect(await getDocData(`mailingSuppressions/csv-${hash(email)}`)).toMatchObject({ scope: 'newsletters' });
  for (const event of ['hard_bounce', 'unsubscribed']) {
    expect((await request.post(`${callableBaseUrl}/brevoNewsletterWebhook`, { headers: { Authorization: `Bearer ${secret}` }, data: { email, event } })).status()).toBe(204);
  }
  expect(await getDocData('mailingList/unsubscribe')).toMatchObject({ preferences: { newsletters: false, reminders: false } });
  expect(await getDocData(`mailingSuppressions/csv-${hash(email)}`)).toMatchObject({ scope: 'all' });
  const client = testEnv.unauthenticatedContext().firestore();
  for (const collection of ['newsletterUnsubscribeTokens', 'newsletterPrivateAddresses', 'newsletterSendAttempts']) await expect(client.collection(collection).get()).rejects.toThrow();
});

test('email scheduling enforces MFA, saved revisions, recipient binding and cancellation', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true, userName: 'schedule-admin' });
  const noMfa = await createSignedInUser({ admin: true, adminMfa: false, userName: 'schedule-no-mfa' });
  const member = await createSignedInUser({ userName: 'schedule-member' });
  await expectCallableError(request, 'manageEmailSchedule', { action: 'list' }, undefined, /signed in/i);
  await expectCallableError(request, 'manageEmailSchedule', { action: 'list' }, noMfa.token, /two-step/i);
  await expectCallableError(request, 'manageEmailSchedule', { action: 'list' }, member.token, /admin access/i);
  await callFunction(request, 'saveNewsletterDraft', { subject: 'Saved', body: 'Snapshot', revision: 0 }, admin.token);
  const future = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) + 'T09:00';
  const job = { action: 'create', id: randomUUID(), centralTime: future, draftRevision: 1, confirmed: true, to: 'untrusted@example.test' };
  await expectCallableError(request, 'manageEmailSchedule', { ...job, confirmed: false }, admin.token, /confirm/i);
  await expectCallableError(request, 'manageEmailSchedule', { ...job, draftRevision: 0 }, admin.token, /save or reload/i);
  await callFunction(request, 'manageEmailSchedule', job, admin.token);
  await callFunction(request, 'manageEmailSchedule', job, admin.token);
  expect(await collectionData('emailSchedules')).toHaveLength(1);
  expect(await getDocData(`emailSchedules/${job.id}`)).toMatchObject({ to: admin.email, subject: 'Saved', body: 'Snapshot', status: 'scheduled', revision: 1 });
  await expectCallableError(request, 'manageEmailSchedule', { ...job, action: 'update', revision: 0, subject: 'Edit', body: 'New' }, admin.token, /refresh/i);
  await callFunction(request, 'manageEmailSchedule', { ...job, action: 'update', revision: 1, subject: 'Edit', body: 'New' }, admin.token);
  expect(await getDocData(`emailSchedules/${job.id}`)).toMatchObject({ subject: 'Edit', revision: 2 });
  await callFunction(request, 'manageEmailSchedule', { action: 'cancel', id: job.id }, admin.token);
  expect(await getDocData(`emailSchedules/${job.id}`)).toMatchObject({ status: 'cancelled' });
  expect((await getDocData(`emailSchedules/${job.id}`))?.dueAt).toBeUndefined();
});

test('email reminder RSVP consent uses verified admin address and cancels atomically', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true, userName: 'reminder-admin' });
  const member = await createSignedInUser({ userName: 'reminder-member' });
  const eventId = 'reminder-event';
  await setDoc(`events/${eventId}`, { title: 'Cleanup', date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) });
  const form = { eventId, name: 'Volunteer', email: 'other@example.test', comments: '', emailReminder: true };
  await expectCallableError(request, 'submitRsvp', form, member.token, /admin access/i);
  const rsvp = await callFunction<{ id: string }>(request, 'submitRsvp', form, admin.token);
  const schedules = await collectionData('emailSchedules');
  expect(schedules).toHaveLength(1);
  expect(schedules[0]).toMatchObject({ to: admin.email, rsvpId: rsvp.id, kind: 'event-reminder', status: 'scheduled' });
  await callFunction(request, 'cancelRsvp', { rsvpId: rsvp.id }, admin.token);
  expect((await collectionData('emailSchedules'))[0]).toMatchObject({ status: 'cancelled' });
});

test.beforeAll(async () => {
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

test.beforeEach(async ({ request }) => {
  await clearEmulators(request);
});

test.afterEach(async () => {
  await Promise.all(clientApps.splice(0).map((app) => deleteApp(app).catch(() => undefined)));
});

test('desktop browser handoff rejects members and signs only an authenticated administrator', async ({ request }) => {
  const user = await createSignedInUser();
  const denied = await request.post(`${callableBaseUrl}/issueDesktopSignInToken`, {
    headers: { Authorization: `Bearer ${user.token}` }, data: { data: null },
  });
  expect(denied.status()).toBe(403);
  const passwordOnlyAdmin = await createSignedInUser({ admin: true, adminMfa: false });
  const passwordOnlyDenied = await request.post(`${callableBaseUrl}/issueDesktopSignInToken`, {
    headers: { Authorization: `Bearer ${passwordOnlyAdmin.token}` }, data: { data: null },
  });
  expect(passwordOnlyDenied.status()).toBe(403);
  const adminCallableDenied = await request.post(`${callableBaseUrl}/deleteVolunteer`, {
    headers: { Authorization: `Bearer ${passwordOnlyAdmin.token}` }, data: { data: { id: 'not-used' } },
  });
  expect(adminCallableDenied.status()).toBe(403);
  const admin = await createSignedInUser({ admin: true });
  const { customToken } = await callFunction<{ customToken: string }>(request, 'issueDesktopSignInToken', null, admin.token);
  const signedIn = await request.post(`${authEmulatorUrl}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key`, {
    data: { token: customToken, returnSecureToken: true },
  });
  expect(signedIn.ok()).toBe(true);
  const result = await signedIn.json();
  const claims = JSON.parse(Buffer.from(result.idToken.split('.')[1], 'base64url').toString('utf8'));
  expect(claims.sub).toBe(admin.uid);
  expect(claims.admin).toBe(true);
  expect(claims.desktop_admin_mfa).toBe(true);
});

test('public signup, mailing list, and client-error callables write server-owned records', async ({ request }) => {
  await callFunction(request, 'submitVolunteerSignup', {
    name: ' Public Volunteer ',
    email: 'PUBLIC@example.TEST',
    phone: '(555) 123-4567',
  });

  const volunteers = await collectionData('volunteers');
  expect(volunteers).toHaveLength(1);
  expect(volunteers[0]).toMatchObject({
    name: 'Public Volunteer',
    email: 'public@example.test',
    phone: '(555) 123-4567',
  });

  await callFunction(request, 'subscribeMailingList', { email: 'NEWS@example.TEST' });
  await callFunction(request, 'subscribeMailingList', { email: 'news@example.test' });
  expect(await collectionData('mailingList')).toMatchObject([{
    email: 'news@example.test',
    status: 'subscribed',
    mailboxConfirmationRequired: false,
    consentMethod: 'single-opt-in',
  }]);
  expect(await collectionData('mailingAddressIndex')).toHaveLength(1);

  await callFunction(request, 'logClientError', {
    context: 'e2e-client-error<script>',
    message: 'Something broke at https://example.test/file?token=secret for private@example.test',
    stack: 'stack line access_token=secret Bearer abcdefgh.ijklmnop.qrstuvwx',
    url: `${appOrigin}/documents?token=secret#preview`,
    userAgent: 'Playwright',
    extra: { feature: 'crash', email: 'private@example.test', docId: 'secret-doc' },
  });
  const logs = await collectionData('errorLogs');
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatchObject({
    type: 'error',
    context: 'e2e-client-error',
    message: 'Something broke at https://example.test/file for [redacted-email]',
    stack: 'stack line access_token=[redacted] Bearer [redacted]',
    url: `${appOrigin}/documents`,
    uid: null,
    actorUid: null,
    surface: 'web',
    tags: ['error', 'e2e-client-error', 'web'],
    extra: { feature: 'crash' },
    count: 1,
  });
  expect(logs[0].expireAt).toBeTruthy();

  await callFunction(request, 'logClientError', {
    context: 'e2e-client-error<script>',
    message: 'Something broke at https://example.test/file?different=secret for private@example.test',
    stack: 'stack line access_token=other Bearer different.token.value',
    url: `${appOrigin}/documents?other=secret`,
    userAgent: 'Playwright',
    extra: { feature: 'crash' },
  });
  expect(await collectionData('errorLogs')).toMatchObject([{ count: 2 }]);
});

test('email usernames are assigned server-side and stay unique across domains and concurrent signups', async ({ request }) => {
  const base = `river.${Date.now()}`;
  const credentials = await Promise.all(['one', 'two', 'three', 'four'].map(domain =>
    createUserWithEmailAndPassword(createClientAuth(), `${base}@${domain}.test`, 'secret123456789')));
  await Promise.all(credentials.map(credential => setEmailVerified(credential.user.uid)));
  const tokens = await Promise.all(credentials.map(credential => credential.user.getIdToken(true)));
  const first = await callFunction<{ uid: string; userName: string }>(request, 'initializeAccountProfile', {
    email: 'spoofed@evil.test', name: 'Spoofed', role: 'admin',
  }, tokens[0]);
  expect(first).toMatchObject({ uid: credentials[0].user.uid, userName: base });
  expect(await getDocData(`users/${first.uid}`)).toMatchObject({ name: base, userName: base, email: `${base}@one.test`, role: 'user' });
  await credentials[0].user.reload();
  expect(credentials[0].user.displayName).toBe(base);
  const second = await callFunction<{ userName: string }>(request, 'initializeAccountProfile', {}, tokens[1]);
  expect(second.userName).toBe(`${base}-2`);
  const concurrent = await Promise.all(tokens.slice(2).map(token =>
    callFunction<{ uid: string; userName: string }>(request, 'initializeAccountProfile', {}, token)));
  expect(concurrent.map(profile => profile.userName).sort()).toEqual([`${base}-3`, `${base}-4`]);
  for (const profile of [first, ...concurrent]) {
    expect(await getDocData(`userNames/${profile.userName}`)).toMatchObject({ uid: profile.uid });
  }
  const retry = await callFunction<{ userName: string }>(request, 'initializeAccountProfile', {}, tokens[1]);
  expect(retry.userName).toBe(second.userName);
  expect(await collectionData('userNames')).toHaveLength(4);
  await callFunction(request, 'updateAccountProfile', { userName: 'chosen-later' }, tokens[0]);
  expect(await callFunction(request, 'initializeAccountProfile', {}, tokens[0])).toMatchObject({ userName: 'chosen-later' });
  expect(await getDocData(`users/${first.uid}`)).toMatchObject({ userName: 'chosen-later' });
});

test('automatic profile recovery preserves metadata, avoids legacy names, and handles crowded names', async ({ request }) => {
  const base = `legacy-${Date.now()}`;
  const credential = await createUserWithEmailAndPassword(createClientAuth(), `${base}@example.test`, 'secret123456789');
  await setEmailVerified(credential.user.uid);
  const token = await credential.user.getIdToken(true);
  await setDoc('users/legacy-owner', { userName: base }); // No reservation: old profile.
  await setDoc(`users/${credential.user.uid}`, { name: 'Old', moderated: true, role: 'user', votes: { kept: 'up' }, accountStatus: 'active' });
  expect(await callFunction(request, 'initializeAccountProfile', {}, token)).toMatchObject({ userName: `${base}-2` });
  expect(await getDocData(`users/${credential.user.uid}`)).toMatchObject({
    name: `${base}-2`, userName: `${base}-2`, moderated: true, role: 'user', votes: { kept: 'up' }, accountStatus: 'active',
  });
  await setDoc(`users/${credential.user.uid}`, { accountStatus: 'deleting', moderated: true });
  await expectCallableError(request, 'initializeAccountProfile', {}, token, /being deleted/i);

  const crowded = 'x'.repeat(30);
  for (let index = 0; index < 10; index++) {
    const suffix = index === 0 ? '' : `-${index + 1}`;
    await setDoc(`userNames/${crowded.slice(0, 30 - suffix.length)}${suffix}`, { uid: `owner-${index}` });
  }
  const next = await createUserWithEmailAndPassword(createClientAuth(), `${crowded}@example.test`, 'secret123456789');
  await setEmailVerified(next.user.uid);
  const result = await callFunction<{ userName: string }>(request, 'initializeAccountProfile', {}, await next.user.getIdToken(true));
  expect(result.userName).toMatch(/^x{21}-[a-z0-9]{8}$/);
  expect(await getDocData(`userNames/${result.userName}`)).toMatchObject({ uid: next.user.uid });
});

test('account callables create, update, sync, and remove owned user data', async ({ request }) => {
  const email = uniqueEmail('created-account');
  const password = 'secret1234567';
  const clientAuth = createClientAuth();
  const credential = await createUserWithEmailAndPassword(clientAuth, email, password);
  await setDoc('mailingList/pre-account', { email, status: 'unsubscribed', importedAt: '2026-01-01' });
  const unverifiedToken = await credential.user.getIdToken();
  await expectCallableError(request, 'initializeAccountProfile', { userName: 'Callable Account' }, unverifiedToken, /verify your email/i);
  await expectCallableError(request, 'updateAccountProfile', { userName: 'Callable Account' }, unverifiedToken, /verify your email/i);
  await expectDocExists(`users/${credential.user.uid}`, false);
  await expectDocExists('userNames/callable-account', false);
  expect((await getDocData('mailingList/pre-account'))?.userId).toBeUndefined();
  await setEmailVerified(credential.user.uid);
  await expectCallableError(request, 'initializeAccountProfile', { userName: 'Callable Account' }, unverifiedToken, /verify your email/i);
  const created = await callFunction<{ uid: string }>(request, 'initializeAccountProfile', {
    userName: 'Callable Account',
  }, await credential.user.getIdToken(true));

  await tokenFor(email, password);
  await expectDocExists(`users/${created.uid}`, true);
  await expectDocExists('userNames/callable-account', true);
  expect(await getDocData(`users/${created.uid}`)).toMatchObject({ name: 'callable-account', userName: 'callable-account' });
  await credential.user.reload();
  expect(credential.user.displayName).toBe('callable-account');

  const token = await tokenFor(email, password);
  const duplicateAuth = createClientAuth();
  const duplicateCredential = await createUserWithEmailAndPassword(duplicateAuth, uniqueEmail('duplicate-user-name'), password);
  await setEmailVerified(duplicateCredential.user.uid);
  await expectCallableError(request, 'initializeAccountProfile', {
    name: 'Duplicate Username',
    userName: 'Callable Account',
  }, await duplicateCredential.user.getIdToken(true), /user name is already taken/i);
  await expectCallableError(request, 'createAccount', {
    name: 'Old Client', email: uniqueEmail('old-client'), password,
  }, undefined, /update the app/i);

  await createSignedInUser({ name: 'Taken Account', userName: 'taken-account' });
  await expectCallableError(request, 'updateAccountProfile', {
    name: 'Updated Account',
    userName: 'taken-account',
  }, token, /user name is already taken/i);

  await callFunction(request, 'updateAccountProfile', {
    userName: 'updated-account',
  }, token);
  await callFunction(request, 'syncUserEmail', { email }, token);
  expect(await getDocData('mailingList/pre-account')).toMatchObject({ contactId: created.uid, userId: created.uid, status: 'unsubscribed', importedAt: '2026-01-01' });
  await expectDocExists('userNames/callable-account', false);
  await expectDocExists('userNames/updated-account', true);
  expect(await getDocData(`users/${created.uid}`)).toMatchObject({ name: 'updated-account', userName: 'updated-account' });
  // Cached clients may still send a separate name. It cannot change the single
  // public identity or bypass the username reservation.
  await callFunction(request, 'updateAccountProfile', { name: 'Ignored Legacy Name', userName: 'updated-account' }, token);
  expect(await getDocData(`users/${created.uid}`)).toMatchObject({ name: 'updated-account', userName: 'updated-account' });

  await setDoc('forumPosts/owned-post', {
    author: 'Updated Account',
    authorId: created.uid,
    authorUserName: 'updated-account',
    title: 'Personal title',
    content: 'Personal post body',
    replies: [{
      id: 'reply-1',
      author: 'Updated Account',
      authorId: created.uid,
      authorUserName: 'updated-account',
      text: 'Please remove me.',
    }],
  });
  await setDoc('forumPendingReplies/owned-pending', {
    authorId: created.uid,
    reply: { author: 'Updated Account', authorId: created.uid, text: 'Personal pending reply' },
  });
  await setDoc('rsvps/owned-rsvp', { userId: created.uid, eventId: 'event-1' });
  await setDoc('documents/owned-doc', { userId: created.uid, storagePath: `documents/${created.uid}/file.pdf` });
  const storageAuth = createClientAuth();
  await signInWithEmailAndPassword(storageAuth, email, password);
  const ownedStorage = getClientStorage(storageAuth.app);
  connectStorageEmulator(ownedStorage, emulatorHost, storagePort);
  const orphanTicket = await callFunction<{ storagePath: string; ticketId: string }>(request, 'createDocumentUploadTicket', {
    name: 'orphan.pdf', contentType: 'application/pdf', sizeBytes: 4, wantsThumbnail: false,
  }, token);
  const orphanPath = orphanTicket.storagePath;
  await uploadStorageBytes(storageRef(ownedStorage, orphanPath), new Uint8Array([37, 80, 68, 70]), {
    contentType: 'application/pdf',
    customMetadata: { published: 'false', ticketId: orphanTicket.ticketId, role: 'document' },
  });
  await setDoc('mailingList/owned-mail', { email });
  await setDoc('mailingList/owned-mail/emailHistory/receipt', { events: [{ status: 'delivered' }] });
  await setDoc('mailingList/linked-old-email', { email: 'old-address@example.test', userId: created.uid, status: 'archived' });
  await setDoc('mailingList/linked-old-email/emailHistory/receipt', { events: [] });
  await setDoc('newsletterTestAttempts/owned-email', { to: email, uid: created.uid });
  await setDoc('emailSchedules/owned-email', { to: email, ownerUid: created.uid });
  await setDoc('volunteers/owned-volunteer', { email, name: 'Updated Account' });
  await setDoc('profileMessages/owned-message', { userId: created.uid, userEmail: email, message: 'Personal support text' });
  await setDoc('pollVotes/owned-vote', { userId: created.uid, voterKey: `u:${created.uid}`, optionId: 'choice' });
  await setDoc('errorLogs/owned-error', { uid: created.uid, message: 'Personal error context' });
  await setDoc(`rateLimits/forumPost:${created.uid}`, { count: 1 });
  await setDoc('eventComments/owned-comment', { authorId: created.uid, authorName: 'Updated Account', body: 'Personal comment' });
  await setDoc('eventCommentReports/owned-report', { reporterId: created.uid, targetAuthorId: 'other-user', reporterEmail: email });
  await setDoc('eventCommentReports/target-report', { reporterId: 'other-user', targetAuthorId: created.uid, excerpt: 'Personal comment' });
  await setDoc('overlayUploads/owned-upload', { uploadedBy: created.uid, uploadedByEmail: email });
  await setDoc('forumReports/reporter-owned', {
    reporterId: created.uid,
    targetAuthorId: 'other-user',
    reporterName: 'Updated Account',
  });
  await setDoc('forumReports/target-owned', {
    reporterId: 'other-user',
    targetAuthorId: created.uid,
    targetAuthorName: 'Updated Account',
    targetAuthorUserName: 'updated-account',
  });

  await callFunction(request, 'deleteOwnAccountData', {}, token);

  await expect(tokenFor(email, password)).rejects.toThrow();
  await expectDocExists(`users/${created.uid}`, false);
  await expectDocExists('userNames/updated-account', false);
  await expectDocExists('rsvps/owned-rsvp', false);
  await expectDocExists('documents/owned-doc', false);
  await withAdminStorage(async bucket => {
    const [exists] = await bucket.file(orphanPath).exists();
    expect(exists).toBe(false);
  });
  await expectDocExists('mailingList/owned-mail', false);
  await expectDocExists('mailingList/owned-mail/emailHistory/receipt', false);
  await expectDocExists('mailingList/pre-account', false);
  await expectDocExists('mailingList/linked-old-email', false);
  await expectDocExists('mailingList/linked-old-email/emailHistory/receipt', false);
  await expectDocExists('newsletterTestAttempts/owned-email', false);
  await expectDocExists('emailSchedules/owned-email', false);
  await expectDocExists('volunteers/owned-volunteer', false);
  await expectDocExists('profileMessages/owned-message', false);
  await expectDocExists('pollVotes/owned-vote', false);
  await expectDocExists('errorLogs/owned-error', false);
  await expectDocExists(`rateLimits/forumPost:${created.uid}`, false);
  await expectDocExists('eventComments/owned-comment', false);
  await expectDocExists('eventCommentReports/owned-report', false);
  await expectDocExists('eventCommentReports/target-report', false);
  await expectDocExists('overlayUploads/owned-upload', false);
  await expectDocExists('forumReports/reporter-owned', false);

  const post = await getDocData('forumPosts/owned-post');
  expect(post?.authorId).toBe('deleted');
  expect(post?.content).toBe('[Removed after account deletion]');
  expect(post?.replies[0].text).toBe('[Removed after account deletion]');
  expect(post?.replies[0].authorId).toBe('deleted');
  expect(await getDocData('forumPendingReplies/owned-pending')).toMatchObject({
    authorId: 'deleted', reply: { text: '[Removed after account deletion]' },
  });
  expect(await getDocData('forumReports/target-owned')).toMatchObject({
    targetAuthorId: 'deleted',
    targetAuthorName: '[Deleted User]',
    targetAuthorUserName: 'deleted-user',
  });
});

test('unverified members cannot publish, vote, RSVP, report, or upload', async ({ request }) => {
  const user = await createSignedInUser({ unverified: true, name: 'Unverified User', userName: 'unverified-user' });
  await setDoc('polls/verification-poll', {
    question: 'Which day?', status: 'published', audience: 'members',
    options: [{ id: 'saturday', label: 'Saturday' }], tallies: { saturday: 0 }, totalVotes: 0,
  });

  const gated: Array<[string, Record<string, unknown>]> = [
    ['submitForumPost', { title: 'Unverified', content: 'Should be blocked.' }],
    ['submitReply', { postId: 'any', text: 'Should be blocked.' }],
    ['castVote', { postId: 'any', type: 'up' }],
    ['flagContent', { postId: 'any', reason: 'spam', details: 'Should be blocked.' }],
    ['submitEventComment', { eventId: 'any', body: 'Should be blocked.' }],
    ['editEventComment', { commentId: 'any', body: 'Should be blocked.' }],
    ['reportEventComment', { commentId: 'any', reason: 'spam', details: 'Should be blocked.' }],
    ['castPollVote', { pollId: 'verification-poll', optionId: 'saturday' }],
    ['submitRsvp', { eventId: 'any', name: 'Unverified', email: user.email }],
    ['createDocumentUploadTicket', { name: 'blocked.pdf', contentType: 'application/pdf', sizeBytes: 4 }],
    ['createDocumentRecord', { ticketId: 'none', title: 'Blocked' }],
  ];
  for (const [name, data] of gated) {
    await expectCallableError(request, name, data, user.token, /verify your email address/i);
  }
  expect(await collectionData('pollVotes')).toHaveLength(0);
  expect(await collectionData('forumPosts')).toHaveLength(0);
  expect(await collectionData('eventComments')).toHaveLength(0);
});

test('profile message callable requires auth and stores contact submissions', async ({ request }) => {
  await expectCallableError(request, 'submitProfileMessage', {
    topic: 'general',
    message: 'Hello',
  }, undefined, /signed in/i);

  const user = await createSignedInUser({ name: 'Message User', userName: 'message-user' });
  await callFunction(request, 'submitProfileMessage', {
    topic: 'technical',
    message: ' The map button is stuck. ',
  }, user.token);

  const messages = await collectionData('profileMessages');
  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({
    userId: user.uid,
    userName: 'message-user',
    userEmail: user.email,
    topic: 'technical',
    topicLabel: 'Technical issue',
    message: 'The map button is stuck.',
    status: 'new',
  });
});

test('RSVP and forum callables enforce auth and mutate event/forum state', async ({ request }) => {
  await expectCallableError(request, 'submitRsvp', {
    eventId: 'event-1',
    name: 'No Auth',
    email: 'no-auth@example.test',
  }, undefined, /signed in/i);

  const user = await createSignedInUser({ name: 'Forum User', userName: 'forum-user' });
  await setDoc('events/event-1', {
    title: 'Trail Cleanup',
    date: '2026-07-01',
    time: '9:00 AM',
    location: 'Creek Park',
    description: 'Bring water.',
  });

  const rsvp = await callFunction<{ id: string }>(request, 'submitRsvp', {
    eventId: 'event-1',
    name: 'Forum User',
    email: user.email,
    comments: 'See you there.',
  }, user.token);
  await expectDocExists(`rsvps/${rsvp.id}`, true);
  await expectCallableError(request, 'submitRsvp', {
    eventId: 'event-1',
    name: 'Forum User',
    email: user.email,
  }, user.token, /already RSVPed/i);
  await callFunction(request, 'cancelRsvp', { rsvpId: rsvp.id }, user.token);
  await expectDocExists(`rsvps/${rsvp.id}`, false);

  const post = await callFunction<{ id: string; status: string }>(request, 'submitForumPost', {
    title: 'Cleanup plan',
    content: 'Meet near the bridge.',
  }, user.token);
  expect(post.status).toBe('approved');
  expect(await getDocData(`forumPosts/${post.id}`)).toMatchObject({ author: 'forum-user', authorUserName: 'forum-user' });

  const replyResult = await callFunction<{ reply: { id: string } }>(request, 'submitReply', {
    postId: post.id,
    text: 'I can bring bags.',
  }, user.token);
  await callFunction(request, 'castVote', { postId: post.id, type: 'up' }, user.token);
  await callFunction(request, 'castVote', { postId: post.id, replyId: replyResult.reply.id, type: 'down' }, user.token);
  await expectCallableError(request, 'flagContent', {
    postId: post.id,
    reason: 'spam',
    details: 'Trying to report my own post.',
  }, user.token, /own post/i);

  const reporter = await createSignedInUser({ name: 'Forum Reporter', userName: 'forum-reporter' });
  await callFunction(request, 'flagContent', {
    postId: post.id,
    reason: 'privacy',
    details: 'This includes private information.',
  }, reporter.token);
  await expectCallableError(request, 'flagContent', {
    postId: post.id,
    reason: 'privacy',
    details: 'Trying to report the same post twice.',
  }, reporter.token, /already reported/i);
  await callFunction(request, 'flagContent', {
    postId: post.id,
    replyId: replyResult.reply.id,
    reason: 'harassment',
    details: 'This reply is abusive.',
  }, reporter.token);

  const savedPost = await getDocData(`forumPosts/${post.id}`);
  expect(savedPost).toMatchObject({ flagged: true, upvotes: 1, downvotes: 0 });
  expect(savedPost?.replies[0]).toMatchObject({ flagged: true, downvotes: 1 });
  const reports = await collectionData('forumReports');
  expect(reports).toHaveLength(2);
  expect(reports).toEqual(expect.arrayContaining([
    expect.objectContaining({
      postId: post.id,
      replyId: '',
      targetType: 'post',
      reporterId: reporter.uid,
      reason: 'privacy',
      details: 'This includes private information.',
    }),
    expect.objectContaining({
      postId: post.id,
      replyId: replyResult.reply.id,
      targetType: 'reply',
      reporterId: reporter.uid,
      reason: 'harassment',
      details: 'This reply is abusive.',
    }),
  ]));
  expect(await getDocData(`users/${reporter.uid}`)).toMatchObject({
    reportedContent: {
      [`${post.id}_post`]: true,
      [`${post.id}_${replyResult.reply.id}`]: true,
    },
  });
});

test('moderation is opt-in and consistently holds posts, replies, and event comments for approval', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true, name: 'Moderation Admin', userName: 'moderation-admin' });
  const user = await createSignedInUser({ name: 'Moderated User', userName: 'moderated-user' });
  await setDoc('forumPosts/reply-target', {
    author: 'Another User',
    authorId: 'another-user',
    title: 'Approved thread',
    content: 'Discussion',
    status: 'approved',
    replies: [],
  });
  await setDoc('events/moderation-event', { title: 'Moderation Event' });

  const ordinaryPost = await callFunction<{ id: string; status: string }>(request, 'submitForumPost', {
    title: 'Before moderation', content: 'This should appear normally.',
  }, user.token);
  expect(ordinaryPost.status).toBe('approved');

  await callFunction(request, 'toggleUserModeration', { uid: user.uid, moderated: true }, admin.token);
  const heldPost = await callFunction<{ id: string; status: string }>(request, 'submitForumPost', {
    title: 'Held post', content: 'Please review this post.',
  }, user.token);
  expect(heldPost.status).toBe('pending');

  const heldReply = await callFunction<{ reply: { id: string }; status: string }>(request, 'submitReply', {
    postId: 'reply-target', text: 'Please review this reply.',
  }, user.token);
  expect(heldReply.status).toBe('pending');
  expect((await getDocData('forumPosts/reply-target'))?.replies).toEqual([]);
  expect(await getDocData(`forumPendingReplies/${heldReply.reply.id}`)).toMatchObject({
    postId: 'reply-target', authorId: user.uid, status: 'pending',
  });

  const heldComment = await callFunction<{ status: string }>(request, 'submitEventComment', {
    eventId: 'moderation-event', body: 'Please review this comment.',
  }, user.token);
  expect(heldComment.status).toBe('pending');

  await callFunction(request, 'approvePendingForumReply', { replyId: heldReply.reply.id }, admin.token);
  expect((await getDocData('forumPosts/reply-target'))?.replies).toEqual([
    expect.objectContaining({ id: heldReply.reply.id, text: 'Please review this reply.', status: 'approved' }),
  ]);
  await expectDocExists(`forumPendingReplies/${heldReply.reply.id}`, false);

  await callFunction(request, 'toggleUserModeration', { uid: user.uid, moderated: false }, admin.token);
  expect(await getDocData(`users/${user.uid}`)).toMatchObject({ moderated: false });
});

test('content callables fail closed when an authenticated account profile is missing', async ({ request }) => {
  const user = await createSignedInUser({ name: 'Orphan Auth', userName: 'orphan-auth' });
  await setDoc('forumPosts/orphan-target', { title: 'Target', content: 'Body', status: 'approved', replies: [] });
  await setDoc('events/orphan-event', { title: 'Orphan Event' });
  await withAdminDb(async firestore => firestore.doc(`users/${user.uid}`).delete());

  await expectCallableError(request, 'submitForumPost', {
    title: 'Should fail', content: 'No active profile.',
  }, user.token, /profile is unavailable/i);
  await expectCallableError(request, 'submitReply', {
    postId: 'orphan-target', text: 'Should fail.',
  }, user.token, /profile is unavailable/i);
  await expectCallableError(request, 'submitEventComment', {
    eventId: 'orphan-event', body: 'Should fail.',
  }, user.token, /profile is unavailable/i);
  expect(await collectionData('forumPendingReplies')).toEqual([]);
});

test('anonymous forum handles are stable per thread, distinct, private, and server assigned', async ({ request }) => {
  const a = await createSignedInUser({ userName: 'private-alpha' });
  const b = await createSignedInUser({ userName: 'private-bravo' });
  const c = await createSignedInUser({ userName: 'private-charlie' });
  const post = await callFunction<any>(request, 'submitForumPost', {
    title: 'Anonymous thread', content: 'A question', anonymous: true,
    authorId: b.uid, authorUserName: 'forged', anonymousLabel: 'Anonymous 99',
  }, a.token);
  expect(await getDocData(`forumPosts/${post.id}`)).toMatchObject({ anonymousLabel: 'Anonymous 1' });
  expect(await getDocData(`forumAuthors/${forumAuthorKey(post.id)}`)).toMatchObject({ authorId: a.uid, authorUserName: 'private-alpha' });
  const reply = (user: TestUser, text: string, postId = post.id) => callFunction<any>(request, 'submitReply', {
    postId, text, anonymous: true, authorId: 'forged', anonymousLabel: 'Anonymous 99',
  }, user.token);
  expect((await reply(a, 'Following up')).reply.anonymousLabel).toBe('Anonymous 1');
  const [b1, b2, c1] = await Promise.all([reply(b, 'First thought'), reply(b, 'Second thought'), reply(c, 'Another view')]);
  expect(b1.reply.anonymousLabel).toBe(b2.reply.anonymousLabel);
  expect(new Set(['Anonymous 1', b1.reply.anonymousLabel, c1.reply.anonymousLabel]).size).toBe(3);
  await callFunction(request, 'updateAccountProfile', { userName: 'renamed-bravo' }, b.token);
  expect((await reply(b, 'Still me')).reply.anonymousLabel).toBe(b1.reply.anonymousLabel);

  const second = await callFunction<any>(request, 'submitForumPost', { title: 'Another thread', content: 'New topic', anonymous: true }, b.token);
  expect((await reply(b, 'Same new thread', second.id)).reply.anonymousLabel).toBe('Anonymous 1');
  expect((await reply(a, 'Joining here', second.id)).reply.anonymousLabel).toBe('Anonymous 2');

  const guest = testEnv.unauthenticatedContext().firestore();
  const publicData = (await guest.doc(`forumPosts/${post.id}`).get()).data();
  for (const content of [publicData, ...publicData.replies]) {
    expect(content).not.toHaveProperty('authorId');
    expect(content).not.toHaveProperty('authorUserName');
  }
  for (const privateValue of [a.uid, b.uid, c.uid, a.email, 'private-alpha', 'private-bravo', 'renamed-bravo']) {
    expect(JSON.stringify(publicData)).not.toContain(privateValue);
  }
  await expect(guest.doc(`forumAnonymousThreads/${post.id}`).get()).rejects.toThrow();
  await expect(testEnv.authenticatedContext(a.uid).firestore().collection('forumAuthors').get()).rejects.toThrow();
  const report = { postId: post.id, reason: 'other', details: 'Please review this content.' };
  await expectCallableError(request, 'flagContent', report, a.token, /own post/i);
  await expectCallableError(request, 'flagContent', { ...report, replyId: b1.reply.id }, b.token, /own reply/i);
  await callFunction(request, 'flagContent', report, c.token);
  await callFunction(request, 'flagContent', { ...report, replyId: b1.reply.id }, a.token);
  expect((await collectionData('forumReports')).map(r => r.targetAuthorId).sort()).toEqual([a.uid, b.uid].sort());
  await callFunction(request, 'castVote', { postId: post.id, replyId: b1.reply.id, type: 'up' }, a.token);
  expect((await guest.doc(`forumPosts/${post.id}`).get()).data().replies.find((r: any) => r.id === b1.reply.id)).not.toHaveProperty('authorId');
  await expectCallableError(request, 'submitForumPost', { title: 'Invalid', content: 'Choice', anonymous: 'yes' }, a.token, /true or false/i);
  await expectCallableError(request, 'submitReply', { postId: post.id, text: 'Choice', anonymous: 1 }, a.token, /true or false/i);
});

test('anonymous moderation, deletion and account cleanup retain privacy and never recycle handles', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const user = await createSignedInUser({ userName: 'held-anon' });
  const other = await createSignedInUser({ userName: 'next-anon' });
  await callFunction(request, 'toggleUserModeration', { uid: user.uid, moderated: true }, admin.token);
  const post = await callFunction<any>(request, 'submitForumPost', { title: 'Held thread', content: 'Review this', anonymous: true }, user.token);
  expect(post.status).toBe('pending');
  await callFunction(request, 'approveForumPost', { id: post.id }, admin.token);
  const held = await callFunction<any>(request, 'submitReply', { postId: post.id, text: 'Held answer', anonymous: true }, user.token);
  expect(held.reply).toMatchObject({ anonymousLabel: 'Anonymous 1', status: 'pending' });
  expect(held.reply).not.toHaveProperty('authorId');
  const adminDb = testEnv.authenticatedContext(admin.uid, { admin: true, email_verified: true, desktop_admin_mfa: true }).firestore();
  expect((await adminDb.doc(`forumAuthors/${forumAuthorKey(post.id, held.reply.id)}`).get()).data().authorId).toBe(user.uid);
  await callFunction(request, 'approvePendingForumReply', { replyId: held.reply.id }, admin.token);
  const publicPost = (await testEnv.unauthenticatedContext().firestore().doc(`forumPosts/${post.id}`).get()).data();
  expect(publicPost.replies[0]).toMatchObject({ anonymousLabel: 'Anonymous 1' });
  expect(publicPost.replies[0]).not.toHaveProperty('authorId');
  await callFunction(request, 'deleteForumReply', { postId: post.id, replyId: held.reply.id }, admin.token);
  await expectDocExists(`forumAuthors/${forumAuthorKey(post.id, held.reply.id)}`, false);
  const rejected = await callFunction<any>(request, 'submitReply', { postId: post.id, text: 'Rejected answer', anonymous: true }, user.token);
  expect(rejected.reply.anonymousLabel).toBe('Anonymous 1');
  await callFunction(request, 'deletePendingForumReply', { replyId: rejected.reply.id }, admin.token);
  await expectDocExists(`forumAuthors/${forumAuthorKey(post.id, rejected.reply.id)}`, false);
  await callFunction(request, 'submitReply', { postId: post.id, text: 'Pending at deletion', anonymous: true }, user.token);
  await callFunction(request, 'deleteOwnAccountData', {}, user.token);
  expect((await getDocData(`forumPosts/${post.id}`))?.content).toBe('[Removed after account deletion]');
  expect(await collectionData('forumAuthors')).toEqual([]);
  const mapping = await getDocData(`forumAnonymousThreads/${post.id}`);
  expect(mapping?.aliases).toEqual({});
  expect(mapping?.authorIds).toEqual([]);
  expect(mapping?.nextAlias).toBe(2);
  const next = await callFunction<any>(request, 'submitReply', { postId: post.id, text: 'New participant', anonymous: true }, other.token);
  expect(next.reply.anonymousLabel).toBe('Anonymous 2');
  await callFunction(request, 'deleteForumPost', { id: post.id }, admin.token);
  expect(await collectionData('forumAuthors')).toEqual([]);
  expect(await collectionData('forumAnonymousThreads')).toEqual([]);
  expect(await collectionData('forumPendingReplies')).toEqual([]);
});

test('explicit profile recovery preserves deletion and username safeguards', async ({ request }) => {
  const user = await createSignedInUser({ name: 'Recover Member', userName: 'recover-member' });
  await withAdminDb(async firestore => firestore.doc(`users/${user.uid}`).delete());
  await callFunction(request, 'initializeAccountProfile', { name: 'Recover Member', userName: 'recover-member' }, user.token);
  expect(await getDocData(`users/${user.uid}`)).toMatchObject({ name: 'recover-member', userName: 'recover-member', accountStatus: 'active', moderated: false });
  await setDoc(`users/${user.uid}`, { name: 'Recover Member', userName: 'recover-member', accountStatus: 'deleting', moderated: true });
  await expectCallableError(request, 'initializeAccountProfile', { name: 'Recover Member', userName: 'recover-member' }, user.token, /being deleted/i);
  await expectCallableError(request, 'updateAccountProfile', { name: 'Renamed', userName: 'renamed' }, user.token, /profile is unavailable/i);
  expect((await getDocData(`users/${user.uid}`))?.accountStatus).toBe('deleting');

  const app = initializeAdminApp({ projectId }, `deleted-profile-test-${randomUUID()}`);
  try {
    await withAdminDb(async firestore => firestore.doc(`users/${user.uid}`).delete());
    await getAdminAuth(app).updateUser(user.uid, { disabled: true });
    await expectCallableError(request, 'initializeAccountProfile', { name: 'Recover Member', userName: 'recover-member' }, user.token, /sign in again|unauthenticated/i);
    await expectDocExists(`users/${user.uid}`, false);
    await getAdminAuth(app).deleteUser(user.uid);
    await expectCallableError(request, 'initializeAccountProfile', { name: 'Recover Member', userName: 'recover-member' }, user.token, /no longer available|unauthenticated/i);
    await expectDocExists(`users/${user.uid}`, false);
  } finally { await deleteAdminApp(app); }
});

test('profile and forum client errors are stored with searchable categories', async ({ request }) => {
  const user = await createSignedInUser();
  for (const context of ['handleNewPost', 'AccountSettings-saveProfile']) {
    await callFunction(request, 'logClientError', { context, message: 'Your account profile is unavailable.' }, user.token);
  }
  const logs = await collectionData('errorLogs');
  expect(logs.find(log => log.context === 'handleNewPost')).toMatchObject({ actorEmail: user.email, tags: ['error', 'handlenewpost', 'forum-post', 'web'] });
  expect(logs.find(log => log.context === 'AccountSettings-saveProfile')).toMatchObject({ actorEmail: user.email, tags: ['error', 'accountsettings-saveprofile', 'account-profile', 'web'] });
});

test('admin can preview and confirm a volunteer CSV in the accessible admin form', async ({ page }) => {
  const admin = await createSignedInUser({ admin: true });
  await page.goto('/admin/volunteers');
  await signInThroughUi(page, admin);
  await page.goto('/admin/volunteers');
  await expect(page.getByRole('heading', { name: /import volunteers from CSV/i })).toBeVisible();
  await page.getByLabel('Contact CSV file').setInputFiles({ name: 'volunteers.csv', mimeType: 'text/csv', buffer: Buffer.from('Email,Name\nvolunteer-import@example.test,New Volunteer') });
  await expect(page.getByText('1 eligible contacts;', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Check import', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirm import of 1 contacts' })).toBeVisible();
  expect(await collectionData('volunteers')).toHaveLength(0);
  await page.getByRole('button', { name: 'Confirm import of 1 contacts' }).click();
  await expect(page.getByText(/Imported 1 contacts/i)).toBeVisible();
  expect(await collectionData('volunteers')).toHaveLength(1);
  const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa']).analyze();
  expect(audit.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => ({ target: n.target, summary: n.failureSummary })) }))).toEqual([]);
  await page.getByRole('navigation', { name: 'Administration' }).getByRole('button', { name: /^Documents/ }).click();
  await page.getByLabel('Document title').fill('Community resources');
  await page.getByLabel('Document file').setInputFiles({ name: 'resources.csv', mimeType: 'text/csv', buffer: Buffer.from('Resource,Notes\nCreek,  =1+1') });
  await page.getByLabel('Publish to public Documents tab immediately').uncheck();
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Preview resources.csv', exact: true })).toBeVisible({ timeout: 20_000 });
  const storageRequests: string[] = [];
  page.on('request', req => { if (/\/v0\/b\//.test(req.url())) storageRequests.push(req.url()); });
  await page.getByRole('button', { name: 'Preview resources.csv', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Community resources' })).toBeVisible();
  await expect(page.getByRole('cell', { name: "'  =1+1", exact: true })).toBeVisible();
  expect(storageRequests).toEqual([]);
  const previewAudit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa']).analyze();
  expect(previewAudit.violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('CSV imports require MFA, preview without writing, preserve unsubscribes, and retry safely', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const noMfa = await createSignedInUser({ admin: true, adminMfa: false, userName: 'no-mfa-import' });
  const member = await createSignedInUser({ userName: 'csv-member' });
  const csv = 'Email,Name,Status\nNEW@example.test,New Person,subscribed\nold@example.test,Old,subscribed\nx@example.test,X,unsubscribed\nNEW@example.test,New Person,active';
  const payload = { target: 'mailingList', csv, consentConfirmed: true, consentSource: 'Test opt-in sheet' };
  await setDoc('mailingList/legacy', { email: 'OLD@example.test', status: 'unsubscribed', unsubscribedAt: '2026-01-01' });
  await expectCallableError(request, 'importContactsCsv', payload, undefined, /signed in/i);
  await expectCallableError(request, 'importContactsCsv', payload, member.token, /admin access/i);
  await expectCallableError(request, 'importContactsCsv', payload, noMfa.token, /two-step/i);
  await expectCallableError(request, 'importContactsCsv', { ...payload, consentConfirmed: false }, admin.token, /permission/i);
  await expectCallableError(request, 'importContactsCsv', { ...payload, csv: 'Email\ninvalid' }, admin.token, /valid email/i);
  const preview = await callFunction(request, 'importContactsCsv', { ...payload, dryRun: true }, admin.token);
  expect(preview).toMatchObject({ added: 1, existing: 1, duplicates: 1, excluded: 1, dryRun: true });
  expect(await collectionData('mailingList')).toHaveLength(1);
  const imported = await callFunction(request, 'importContactsCsv', payload, admin.token);
  expect(imported).toMatchObject({ added: 1, existing: 1 });
  expect(await getDocData('mailingList/legacy')).toMatchObject({ email: 'OLD@example.test', status: 'unsubscribed' });
  expect(await callFunction(request, 'importContactsCsv', payload, admin.token)).toMatchObject({ added: 0, existing: 2 });
  expect(await collectionData('mailingList')).toHaveLength(2);
  await callFunction(request, 'importContactsCsv', { target: 'volunteers', csv: 'Email,Name,Phone\nhelper@example.test,Helper,5125550100' }, admin.token);
  expect(await collectionData('volunteers')).toMatchObject([{ email: 'helper@example.test', name: 'Helper', source: 'admin-csv' }]);
});

test('contact import cancellation and retry share an atomic completion boundary', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const payload = { target: 'mailingList', csv: 'Email\ncancel@example.test', consentConfirmed: true, consentSource: 'Test opt-in', requestId: randomUUID() };
  expect(await callFunction(request, 'importContactsCsv', { action: 'cancel', requestId: payload.requestId }, admin.token)).toMatchObject({ cancelled: true });
  await expectCallableError(request, 'importContactsCsv', payload, admin.token, /cancelled/i);
  expect(await collectionData('mailingList')).toHaveLength(0);
  const completed = { ...payload, requestId: randomUUID() };
  expect(await callFunction(request, 'importContactsCsv', completed, admin.token)).toMatchObject({ added: 1 });
  expect(await callFunction(request, 'importContactsCsv', completed, admin.token)).toMatchObject({ added: 1 });
  expect(await callFunction(request, 'importContactsCsv', { action: 'cancel', requestId: completed.requestId }, admin.token)).toMatchObject({ completed: true, cancelled: false });
  await expectCallableError(request, 'importContactsCsv', { ...completed, csv: 'Email\nchanged@example.test' }, admin.token, /different import/i);
  const race = { ...payload, requestId: randomUUID(), csv: 'Email\nrace@example.test' };
  const [commit, cancel] = await Promise.allSettled([
    callFunction(request, 'importContactsCsv', race, admin.token),
    callFunction<{ completed: boolean }>(request, 'importContactsCsv', { action: 'cancel', requestId: race.requestId }, admin.token),
  ]);
  expect(cancel.status).toBe('fulfilled');
  const outcome = cancel.status === 'fulfilled' && cancel.value.completed;
  expect(commit.status).toBe(outcome ? 'fulfilled' : 'rejected');
  expect((await collectionData('mailingList')).some(row => row.email === 'race@example.test')).toBe(outcome);
});

test('mailing admin UI selects recipients, manages groups, and confirms deletion accessibly', { tag: '@isolated-mailing' }, async ({ page }) => {
  await page.route('https://tillerystreetvolunteers.org/newsletter-test.png', route => route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1cAAAAASUVORK5CYII=', 'base64') }));
  const admin = await createSignedInUser({ admin: true });
  await setDoc('mailingList/ui-contact', { email: 'ui-contact@example.test', name: 'Test volunteer', status: 'subscribed', preferences: { newsletters: true, reminders: false } });
  await page.goto('/admin/mailing-list');
  await signInThroughUi(page, admin);
  await page.goto('/admin/mailing-list');
  await expect(page.getByRole('heading', { name: 'Newsletter editor' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Mailing sections' }).getByRole('button', { name: 'Groups', exact: true }).click();
  await page.getByLabel('Create a mailing group').fill('Creek team');
  const [createdGroup] = await Promise.all([
    page.waitForResponse(response => response.url() === `${callableBaseUrl}/manageMailingContacts`
      && response.request().method() === 'POST'
      && response.request().postDataJSON()?.data?.action === 'createGroup', { timeout: 30_000 }),
    page.getByRole('button', { name: 'Create group', exact: true }).click(),
  ]);
  expect(createdGroup.ok(), 'The createGroup callable must succeed before the UI confirms it.').toBe(true);
  const groupResult = await createdGroup.json();
  expect(groupResult.error).toBeUndefined();
  expect(groupResult.result).toMatchObject({ groups: expect.arrayContaining([expect.objectContaining({ name: 'Creek team' })]) });
  await expect(page.getByText('Group saved. Select contacts below to add members.')).toBeVisible();
  await page.getByLabel('Groups / permissions for ui-contact@example.test').click();
  const settings = page.getByRole('dialog', { name: 'Edit mailing groups and permissions' });
  await settings.getByLabel('Apply this group change to all selected contacts.').check();
  await settings.getByRole('button', { name: 'Save contact settings' }).click();
  await expect(settings).not.toBeVisible();
  await page.getByRole('navigation', { name: 'Mailing sections' }).getByRole('button', { name: 'Newsletter', exact: true }).click();
  await page.getByRole('button', { name: 'Preview & test', exact: true }).click();
  await page.getByText('Add people or groups', { exact: true }).click();
  await page.getByLabel('Creek team', { exact: true }).check();
  await page.getByRole('button', { name: 'Review recipient count' }).click();
  await expect(page.getByText(/1 eligible unique addresses/)).toBeVisible();
  await page.getByRole('button', { name: /^1\. Details/ }).click();
  await page.getByLabel('Newsletter subject').fill('Cleanup plans');
  await page.getByRole('button', { name: /^2\. Content/ }).click();
  await page.getByRole('textbox', { name: 'Newsletter message', exact: true }).fill('Meet us Saturday.');
  await page.getByRole('textbox', { name: 'Newsletter message', exact: true }).press('ControlOrMeta+a');
  await page.getByRole('button', { name: 'Underline', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Newsletter message', exact: true }).locator('u')).toHaveText('Meet us Saturday.');
  await page.getByRole('button', { name: 'Bullet list', exact: true }).click();
  // Inserting artwork must retain the selected, formatted message text.
  await page.getByRole('textbox', { name: 'Newsletter message', exact: true }).press('ControlOrMeta+a');
  await page.getByRole('button', { name: 'Image URL', exact: true }).click();
  await page.getByLabel('Public HTTPS image URL').fill('https://tillerystreetvolunteers.org/newsletter-test.png');
  await page.getByLabel('Image description (alt text)').fill('Volunteers caring for the creek');
  await page.getByRole('button', { name: 'Insert image', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Newsletter message', exact: true }).locator('u')).toHaveText('Meet us Saturday.');
  await expect(page.getByRole('textbox', { name: 'Newsletter message', exact: true }).locator('ul')).toHaveCount(1);
  await page.getByRole('button', { name: 'Save newsletter draft' }).click();
  await expect(page.getByText('Draft saved. No email was sent.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Newsletter subject')).toHaveValue('Cleanup plans');
  await page.getByRole('button', { name: /^2\. Content/ }).click();
  await expect(page.getByRole('textbox', { name: 'Newsletter message', exact: true }).locator('u')).toHaveText('Meet us Saturday.');
  await expect(page.getByRole('textbox', { name: 'Newsletter message', exact: true }).locator('ul')).toHaveCount(1);
  await expect(page.getByAltText('Volunteers caring for the creek').first()).toBeVisible();
  await expect(page.getByText('Unsaved changes. Save before sending a test.')).not.toBeVisible();
  await page.getByRole('button', { name: 'Preview & test', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Remove group Creek team' })).toBeVisible();
  const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(audit.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => ({ target: n.target, summary: n.failureSummary })) }))).toEqual([]);
  await page.screenshot({ path: 'test-results/mailing-editor.png', fullPage: true });
  await page.getByRole('navigation', { name: 'Mailing sections' }).getByRole('button', { name: 'Contacts', exact: true }).click();
  await page.getByLabel('Delete ui-contact@example.test', { exact: true }).click();
  const deletion = page.getByRole('dialog', { name: 'Confirm permanent mailing deletion' });
  await expect(deletion.getByRole('button', { name: 'Confirm selected contacts' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(deletion).not.toBeVisible();
  await expect(page.getByLabel('Delete ui-contact@example.test', { exact: true })).toBeFocused();
  await page.getByLabel('Delete ui-contact@example.test', { exact: true }).click();
  await deletion.getByLabel('Permanently delete these mailing contacts and their local email history.').check();
  await deletion.getByRole('button', { name: 'Confirm selected contacts' }).click();
  await expect(page.getByText(/Permanently deleted 1 mailing contacts/)).toBeVisible();
  await expectDocExists('mailingList/ui-contact', false);
});

test('mailing CSV import binds topic permissions to the reviewed request and preserves old consent', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const payload = { target: 'mailingList', csv: 'Email\nreminder-only@example.test', consentSource: 'Reminder sheet', consentConfirmed: true,
    preferences: { newsletters: false, reminders: true }, requestId: randomUUID() };
  await callFunction(request, 'importContactsCsv', payload, admin.token);
  expect(await collectionData('mailingList')).toMatchObject([{ preferences: payload.preferences }]);
  await expectCallableError(request, 'importContactsCsv', { ...payload, preferences: { newsletters: true, reminders: false } }, admin.token, /different import/i);
  expect(await callFunction(request, 'importContactsCsv', { ...payload, requestId: randomUUID(), preferences: { newsletters: true, reminders: false } }, admin.token)).toMatchObject({ added: 0, existing: 1 });
  expect(await collectionData('mailingList')).toMatchObject([{ preferences: payload.preferences }]);
  await expectCallableError(request, 'importContactsCsv', { ...payload, preferences: { newsletters: false, reminders: false } }, admin.token, /permitted email/i);
});

test('mailing contacts link verified profiles and archive without losing history or consent', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const member = await createSignedInUser({ userName: 'linked-member' });
  const unverified = await createSignedInUser({ unverified: true, userName: 'unverified-contact' });
  const noMfa = await createSignedInUser({ admin: true, adminMfa: false, userName: 'mailing-no-mfa' });
  const payload = { target: 'mailingList', csv: `Email\n${member.email}\n${unverified.email}`, consentConfirmed: true, consentSource: 'Opt-in sheet', requestId: randomUUID() };
  await callFunction(request, 'importContactsCsv', payload, admin.token);
  const rows = await collectionData('mailingList');
  const linked = rows.find(row => row.email === member.email)!;
  const standalone = rows.find(row => row.email === unverified.email)!;
  expect(linked).toMatchObject({ contactId: member.uid, userId: member.uid, importBatchId: payload.requestId });
  expect(linked.importedAt).toBeTruthy();
  expect(standalone.contactId).toBe(standalone.id);
  expect(standalone.userId).toBeUndefined();
  await setDoc('mailingList/legacy-link', { email: member.email.toUpperCase(), status: 'unsubscribed', importedAt: '2026-01-01', unsubscribedAt: '2026-02-01' });
  await setDoc('mailingList/conflict-link', { email: member.email, userId: 'different-user', contactId: 'different-user' });
  expect(await callFunction(request, 'manageMailingContacts', { action: 'link', ids: ['legacy-link', 'conflict-link'], confirmed: true }, admin.token)).toMatchObject({ linked: 1, conflicts: 1 });
  expect(await getDocData('mailingList/legacy-link')).toMatchObject({ contactId: member.uid, userId: member.uid, importedAt: '2026-01-01', status: 'unsubscribed' });
  await setDoc(`mailingList/${linked.id}/emailHistory/kept`, { events: [{ status: 'delivered', at: '2026-10-01' }] });
  const archive = { action: 'archive', ids: [linked.id, 'legacy-link'], confirmed: true };
  await expectCallableError(request, 'manageMailingContacts', archive, member.token, /admin access/i);
  await expectCallableError(request, 'manageMailingContacts', archive, noMfa.token, /two-step/i);
  await expectCallableError(request, 'manageMailingContacts', { ...archive, confirmed: false }, admin.token, /confirm/i);
  expect(await callFunction(request, 'manageMailingContacts', archive, admin.token)).toMatchObject({ archived: 2 });
  expect(await callFunction(request, 'manageMailingContacts', archive, admin.token)).toMatchObject({ archived: 0 });
  expect(await getDocData(`mailingList/${linked.id}`)).toMatchObject({ status: 'archived', contactId: member.uid, consentSource: 'Opt-in sheet' });
  expect(await getDocData('mailingList/legacy-link')).toMatchObject({ previousStatus: 'unsubscribed', unsubscribedAt: '2026-02-01' });
  await expectDocExists(`mailingList/${linked.id}/emailHistory/kept`, true);
  await callFunction(request, 'subscribeMailingList', { email: member.email.toUpperCase() });
  expect(await callFunction(request, 'importContactsCsv', { ...payload, requestId: randomUUID() }, admin.token)).toMatchObject({ added: 0, existing: 2 });
  expect(await getDocData(`mailingList/${linked.id}`)).toMatchObject({ status: 'archived' });
  const exported = await callFunction<{ csv: string }>(request, 'exportMailingListCsv', {}, admin.token);
  // The separately seeded identity-conflict record is still non-archived.
  expect(exported.csv).not.toContain('archived');
  expect(exported.csv).toContain(unverified.email);
  await expectDocExists(`users/${member.uid}`, true);
});

test('mailing groups and audience respect separate permissions, suppression, revisions and duplicate addresses', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const member = await createSignedInUser({ userName: 'group-member' });
  const noMfa = await createSignedInUser({ admin: true, adminMfa: false, userName: 'group-no-mfa' });
  const create = { action: 'createGroup', name: 'Creek cleanup', confirmed: true };
  await expectCallableError(request, 'manageMailingContacts', create, member.token, /admin access/i);
  await expectCallableError(request, 'manageMailingContacts', { action: 'listGroups' }, noMfa.token, /two-step/i);
  const { groups } = await callFunction<{ groups: Array<{ id: string; name: string }> }>(request, 'manageMailingContacts', create, admin.token);
  expect(groups).toHaveLength(1);
  expect(await callFunction(request, 'manageMailingContacts', { ...create, name: 'CREEK CLEANUP' }, admin.token)).toMatchObject({ groups });
  const groupId = groups[0].id;
  await setDoc('mailingList/news', { email: 'news@example.test', status: 'subscribed', preferences: { newsletters: true, reminders: false } });
  await setDoc('mailingList/duplicate', { email: 'NEWS@example.test', status: 'subscribed', preferences: { newsletters: true, reminders: false } });
  await setDoc('mailingList/reminder', { email: 'reminder@example.test', status: 'subscribed', preferences: { newsletters: false, reminders: true } });
  await setDoc('mailingList/unsubscribed', { email: 'unsubscribed@example.test', status: 'unsubscribed', unsubscribedAt: '2026-01-01' });
  await setDoc('mailingList/legacy', { email: 'legacy@example.test', status: 'subscribed' });
  const ids = ['news', 'duplicate', 'reminder', 'unsubscribed', 'legacy'];
  await callFunction(request, 'manageMailingContacts', { action: 'membership', groupId, operation: 'add', ids, confirmed: true }, admin.token);
  expect((await getDocData('mailingList/legacy'))?.preferences).toBeUndefined();
  const audience = { topic: 'newsletters', contactIds: ['news'], groupIds: [groupId] };
  const preview = () => callFunction(request, 'manageMailingContacts', { action: 'previewAudience', audience }, admin.token);
  expect(await preview()).toMatchObject({ eligible: 1, selected: 5, excluded: 3, duplicates: 1 });
  expect(await callFunction(request, 'manageMailingContacts', { action: 'previewAudience', audience: { ...audience, topic: 'reminders' } }, admin.token)).toMatchObject({ eligible: 1, excluded: 4 });
  const preferences = { action: 'preferences', ids: ['legacy', 'unsubscribed'], preferences: { newsletters: true, reminders: true }, confirmed: true };
  await expectCallableError(request, 'manageMailingContacts', preferences, admin.token, /confirm permission/i);
  await callFunction(request, 'manageMailingContacts', { ...preferences, consentSource: 'Signed signup', consentConfirmed: true }, admin.token);
  expect(await getDocData('mailingList/unsubscribed')).toMatchObject({ status: 'unsubscribed', unsubscribedAt: '2026-01-01' });
  expect(await preview()).toMatchObject({ eligible: 2, excluded: 2, duplicates: 1 });
  await callFunction(request, 'saveNewsletterDraft', { subject: 'Cleanup', body: 'Hello', revision: 0, audience }, admin.token);
  expect(await callFunction(request, 'getNewsletterDraft', {}, admin.token)).toMatchObject({ revision: 1, audience, subscriberSendingEnabled: false });
  await expectCallableError(request, 'saveNewsletterDraft', { subject: 'Stale', body: 'Hello', revision: 0, audience }, admin.token, /another administrator/i);
  await callFunction(request, 'saveNewsletterDraft', { subject: 'Old client', body: 'Hello', revision: 1 }, admin.token);
  expect(await callFunction(request, 'getNewsletterDraft', {}, admin.token)).toMatchObject({ audience });
  await setDoc('mailingList/topic-opt-out', { email: 'NEWS@example.test', status: 'subscribed', preferences: { newsletters: false } });
  expect(await preview()).toMatchObject({ eligible: 1, excluded: 4 });
  await setDoc('mailingList/legacy-opt-out', { email: 'NEWS@example.test', status: 'unsubscribed' });
  expect(await preview()).toMatchObject({ eligible: 1, excluded: 4 });
  await callFunction(request, 'manageMailingContacts', { action: 'membership', groupId, operation: 'remove', ids: ['legacy'], confirmed: true }, admin.token);
  expect(await preview()).toMatchObject({ eligible: 0, selected: 4 });
  await expectCallableError(request, 'manageMailingContacts', { action: 'previewAudience', audience: { ...audience, contactIds: ['../users'] } }, admin.token, /valid mailing/i);
  await expectCallableError(request, 'manageMailingContacts', { action: 'previewAudience', audience: { ...audience, groupIds: ['missing'] } }, admin.token, /no longer exists/i);
  const client = testEnv.authenticatedContext(admin.uid, { admin: true }).firestore();
  await expect(client.doc('mailingSettings/groups').set({ groups: [] })).rejects.toThrow();
  await expect(client.collection('mailingSuppressions').get()).rejects.toThrow();
});

test('mailing permanent deletion removes local history, keeps login accounts and blocks accidental re-import', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const member = await createSignedInUser({ userName: 'delete-mail-member' });
  await setDoc('mailingList/delete-contact', { email: member.email, userId: member.uid, status: 'subscribed' });
  await setDoc('mailingList/delete-contact/emailHistory/receipt', { events: [{ status: 'delivered' }] });
  await setDoc('newsletterTestAttempts/contact-test', { to: member.email, status: 'accepted' });
  await setDoc('newsletterDrafts/current', { revision: 1, subject: 'Hi', body: 'Hello', lastTest: { to: member.email, status: 'accepted' } });
  await setDoc('emailSchedules/contact-schedule', { to: member.email, status: 'scheduled' });
  await setDoc('emailSchedules/unrelated-schedule', { to: 'other@example.test', status: 'scheduled' });
  const payload = { action: 'delete', ids: ['delete-contact'], confirmed: true, deleteHistory: true };
  await expectCallableError(request, 'manageMailingContacts', payload, member.token, /admin access/i);
  await expectCallableError(request, 'manageMailingContacts', { ...payload, confirmed: false }, admin.token, /confirm/i);
  await expectCallableError(request, 'manageMailingContacts', { ...payload, deleteHistory: false }, admin.token, /supported/i);
  expect(await callFunction(request, 'manageMailingContacts', payload, admin.token)).toMatchObject({ deleted: 1 });
  expect(await callFunction(request, 'manageMailingContacts', payload, admin.token)).toMatchObject({ deleted: 0 });
  for (const path of ['mailingList/delete-contact', 'mailingList/delete-contact/emailHistory/receipt', 'newsletterTestAttempts/contact-test', 'emailSchedules/contact-schedule']) await expectDocExists(path, false);
  await expectDocExists(`users/${member.uid}`, true);
  await expectDocExists('emailSchedules/unrelated-schedule', true);
  expect((await getDocData('newsletterDrafts/current'))?.lastTest).toBeUndefined();
  const app = initializeAdminApp({ projectId }, `delete-mail-auth-${randomUUID()}`);
  try { expect((await getAdminAuth(app).getUser(member.uid)).email).toBe(member.email); }
  finally { await deleteAdminApp(app); }
  const suppressions = await collectionData('mailingSuppressions');
  expect(suppressions).toHaveLength(1);
  expect(Object.keys(suppressions[0]).sort()).toEqual(['id', 'reason', 'scope']);
  await callFunction(request, 'subscribeMailingList', { email: member.email.toUpperCase() });
  expect(await callFunction(request, 'importContactsCsv', { target: 'mailingList', csv: `Email\n${member.email}`, consentConfirmed: true, consentSource: 'Opt-in', requestId: randomUUID() }, admin.token)).toMatchObject({ added: 0, existing: 1 });
  expect(await collectionData('mailingList')).toHaveLength(0);
});

test('mailing deletion cannot erase in-flight or unknown sends and suppression excludes legacy duplicates', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  await setDoc('mailingList/contact', { email: admin.email, status: 'subscribed', preferences: { newsletters: true } });
  await setDoc('mailingList/duplicate', { email: admin.email, status: 'subscribed', preferences: { newsletters: true } });
  const payload = { action: 'delete', ids: ['contact'], deleteHistory: true, confirmed: true };
  for (const status of ['pending', 'dispatching', 'unknown']) {
    await setDoc('emailSchedules/in-flight', { to: admin.email, status });
    await expectCallableError(request, 'manageMailingContacts', payload, admin.token, /in progress or unconfirmed/i);
    expect((await getDocData('mailingList/contact'))?.status).toBe('subscribed');
    expect(await collectionData('mailingSuppressions')).toHaveLength(0);
  }
  await setDoc('emailSchedules/in-flight', { to: admin.email, status: 'failed' });
  await callFunction(request, 'manageMailingContacts', payload, admin.token);
  expect(await callFunction(request, 'manageMailingContacts', { action: 'previewAudience', audience: { topic: 'newsletters', contactIds: ['duplicate'], groupIds: [] } }, admin.token)).toMatchObject({ eligible: 0, excluded: 1 });
  await callFunction(request, 'saveNewsletterDraft', { subject: 'No override', body: 'Test', revision: 0 }, admin.token);
  await setDoc('systemState/newsletterDelivery', { enabled: true, trackingDisabledVerified: true, folderId: 1, listId: 2, webhookTokenHash: 'a'.repeat(64) });
  await expectCallableError(request, 'sendNewsletterTest', { revision: 1, requestId: randomUUID(), confirmed: true }, admin.token, /deleted and suppressed/i);
});

test('contact history is admin-only and refresh accepts only messages belonging to the contact', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const member = await createSignedInUser({ userName: 'history-member' });
  await setDoc('mailingList/history-contact', { email: member.email, status: 'archived' });
  await setDoc('emailSchedules/own-message', { to: member.email, subject: 'Cleanup reminder', status: 'accepted', at: '2026-10-31T12:00:00.000Z', providerMessageId: 'emulated-message' });
  await setDoc('emailSchedules/other-message', { to: 'other@example.test', subject: 'Private', providerMessageId: 'other-message' });
  await expectCallableError(request, 'getMailingContactHistory', { id: 'history-contact' }, member.token, /admin access/i);
  await expectCallableError(request, 'getMailingContactHistory', { id: 'history-contact', refresh: { source: 'emailSchedules', id: 'other-message' } }, admin.token, /does not belong/i);
  const history = await callFunction<{ messages: Array<Record<string, any>> }>(request, 'getMailingContactHistory', { id: 'history-contact', refresh: { source: 'emailSchedules', id: 'own-message' } }, admin.token);
  expect(history.messages).toHaveLength(1);
  expect(history.messages[0]).toMatchObject({ subject: 'Cleanup reminder', status: 'accepted', events: [] });
  expect(history.messages[0].checkedAt).toBeTruthy();
  expect(await collectionData('mailingList/history-contact/emailHistory')).toHaveLength(1);
  const client = testEnv.authenticatedContext(admin.uid, { admin: true }).firestore();
  await expect(client.doc('mailingList/history-contact/emailHistory/private').set({ events: [] })).rejects.toThrow();
  await expect(client.collection('contactImportRuns').get()).rejects.toThrow();
});

test('document content is served inline by record authorization, never by an untrusted public path', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const owner = await createSignedInUser({ userName: 'document-owner' });
  const stranger = await createSignedInUser({ userName: 'document-stranger' });
  const privateDoc = await uploadDocumentForUser(request, owner, { title: 'Private' });
  await expectCallableError(request, 'getDocumentContent', { id: privateDoc.id }, undefined, /not available/i);
  await expectCallableError(request, 'getDocumentContent', { id: privateDoc.id }, stranger.token, /not available/i);
  const result = await callFunction(request, 'getDocumentContent', { id: privateDoc.id }, owner.token);
  expect(result).toMatchObject({ contentType: 'application/pdf', base64: 'JVBERg==', sizeBytes: 4 });
  await expectCallableError(request, 'getDocumentContent', { storagePath: `documents/${owner.uid}/${privateDoc.id}.pdf` }, stranger.token, /admin/i);
  await expectCallableError(request, 'getDocumentContent', { storagePath: '../private.pdf' }, admin.token, /invalid.*path/i);
  await withAdminStorage(bucket => bucket.file('backgrounds/test.png').save(Buffer.from('image fixture'), { resumable: false, metadata: { contentType: 'image/png' } }));
  await expectCallableError(request, 'getDocumentContent', { storagePath: 'backgrounds/test.png' }, stranger.token, /admin/i);
  expect(await callFunction(request, 'getDocumentContent', { storagePath: 'backgrounds/test.png' }, admin.token)).toMatchObject({ contentType: 'image/png', sizeBytes: 13 });
  const publicDoc = await uploadDocumentForUser(request, admin, { title: 'Public', admin: true, publish: true });
  expect(await callFunction(request, 'getDocumentContent', { id: publicDoc.id })).toMatchObject({ base64: 'JVBERg==' });
  await callFunction(request, 'toggleDocumentPublished', { id: publicDoc.id, published: false }, admin.token);
  await expectCallableError(request, 'getDocumentContent', { id: publicDoc.id }, undefined, /not available/i);
});

test('CSV documents are admin-only and formula-safe before publication', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const member = await createSignedInUser({ userName: 'csv-doc-member' });
  const csv = sanitizeCsvDocument('Name,Value\nExample,  =1+1');
  const bytes = new TextEncoder().encode(csv);
  const data = { name: 'resources.csv', contentType: 'text/csv', sizeBytes: bytes.length };
  await expectCallableError(request, 'createDocumentUploadTicket', data, member.token, /admin/i);
  const ticket = await callFunction<{ ticketId: string; storagePath: string }>(request, 'createDocumentUploadTicket', data, admin.token);
  await uploadStorageBytes(storageRef(admin.storage, ticket.storagePath), bytes, {
    contentType: 'text/csv', customMetadata: { published: 'false', ticketId: ticket.ticketId, role: 'document' },
  });
  await expectCallableError(request, 'createDocumentRecord', { ticketId: ticket.ticketId }, admin.token, /administrator upload/i);
  const record = await callFunction<{ id: string }>(request, 'createAdminDocumentRecord', { ticketId: ticket.ticketId, title: 'Resources', publish: true }, admin.token);
  const response = await callFunction<{ base64: string }>(request, 'getDocumentContent', { id: record.id });
  expect(Buffer.from(response.base64, 'base64').toString('utf8')).toBe(csv);
  const raw = 'Name,Formula\nExample,=1+1';
  const rawBytes = new TextEncoder().encode(raw);
  const unsafe = await callFunction<{ ticketId: string; storagePath: string }>(request, 'createDocumentUploadTicket', { ...data, sizeBytes: rawBytes.length }, admin.token);
  await uploadStorageBytes(storageRef(admin.storage, unsafe.storagePath), rawBytes, {
    contentType: 'text/csv', customMetadata: { published: 'false', ticketId: unsafe.ticketId, role: 'document' },
  });
  await expectCallableError(request, 'createAdminDocumentRecord', { ticketId: unsafe.ticketId, publish: true }, admin.token, /sanitized CSV/i);
  await expectDocExists(`documents/${unsafe.ticketId}`, false);
});

test('document tickets verify stored metadata, derive records, and enforce admin lifecycle actions', async ({ request }) => {
  const user = await createSignedInUser({ name: 'Doc User', userName: 'doc-user' });
  const admin = await createSignedInUser({ admin: true, name: 'Doc Admin', userName: 'doc-admin' });

  await expectCallableError(request, 'setDocumentStatus', {
    id: 'missing',
    status: 'approved',
  }, user.token, /Admin access/i);

  await expectCallableError(request, 'createDocumentRecord', {
    title: 'Wrong path',
    ticketId: 'not-a-ticket',
    storagePath: 'documents/not-owner/file.pdf',
  }, user.token, /invalid upload ticket/i);

  const userDoc = await uploadDocumentForUser(request, user, {
    title: 'User Packet',
    notes: 'Needs review.',
    visibility: 'public',
  });
  await expectDocExists(`documents/${userDoc.id}`, true);

  const adminDoc = await uploadDocumentForUser(request, admin, {
    title: 'Admin Packet',
    notes: 'Published admin packet.',
    admin: true,
    publish: true,
  });

  await callFunction(request, 'setDocumentStatus', { id: userDoc.id, status: 'approved' }, admin.token);
  const published = await callFunction<{ published: boolean }>(request, 'toggleDocumentPublished', { id: userDoc.id }, admin.token);
  expect(published.published).toBe(true);

  const updatedUserDoc = await getDocData(`documents/${userDoc.id}`);
  expect(updatedUserDoc).toMatchObject({
    status: 'approved',
    published: true,
    contentType: 'application/pdf',
    sizeBytes: 4,
    storagePath: `documents/${user.uid}/${userDoc.ticketId}.pdf`,
  });
  expect(updatedUserDoc).not.toHaveProperty('storageUrl');
  expect(updatedUserDoc).not.toHaveProperty('thumbnailUrl');

  const publicList = await callFunction<{ documents: Array<Record<string, any>> }>(
    request,
    'listPublicDocuments',
  );
  expect(publicList.documents).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: userDoc.id, title: 'User Packet' }),
    expect.objectContaining({ id: adminDoc.id, title: 'Admin Packet' }),
  ]));
  for (const publicDoc of publicList.documents) {
    expect(publicDoc).not.toHaveProperty('userId');
    expect(publicDoc).not.toHaveProperty('userEmail');
    expect(publicDoc).not.toHaveProperty('userName');
    expect(publicDoc).not.toHaveProperty('storageUrl');
    expect(publicDoc).not.toHaveProperty('thumbnailUrl');
  }

  await callFunction(request, 'deleteDocumentRecord', { id: adminDoc.id }, admin.token);
  await expectDocExists(`documents/${adminDoc.id}`, false);
});

test('admin Storage inventory includes orphaned objects and can quarantine preserved originals', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true, name: 'Storage Admin', userName: 'storage-admin' });
  const member = await createSignedInUser({ name: 'Storage Member', userName: 'storage-member' });
  const suffix = randomUUID();
  const currentPath = `documents/${admin.uid}/${suffix}-redacted.pdf`;
  const originalPath = `documents/${admin.uid}/${suffix}-original-signed.pdf`;

  await withAdminStorage(async bucket => {
    await Promise.all([
      bucket.file(currentPath).save(Buffer.from('%PDF-current'), {
        resumable: false,
        metadata: { contentType: 'application/pdf', metadata: { published: 'true', role: 'document' } },
      }),
      bucket.file(originalPath).save(Buffer.from('%PDF-original'), {
        resumable: false,
        metadata: {
          contentType: 'application/pdf',
          metadata: { published: 'true', firebaseStorageDownloadTokens: 'legacy-token' },
        },
      }),
    ]);
  });
  await setDoc('documents/storage-inventory-doc', {
    userId: admin.uid,
    title: 'Sanitized plan',
    name: 'redacted.pdf',
    status: 'approved',
    visibility: 'public',
    published: true,
    storagePath: currentPath,
    thumbnailPath: '',
    originalStoragePath: originalPath,
    originalThumbnailPath: '',
    uploadDate: new Date(),
  });

  await expectCallableError(request, 'listAdminStorageObjects', {}, member.token, /Admin access/i);
  await expectCallableError(request, 'setAdminStorageObjectPublished', {
    path: originalPath,
    published: false,
  }, member.token, /Admin access/i);

  const inventory = await callFunction<{
    objects: Array<Record<string, any>>;
    nextPageToken: string;
  }>(request, 'listAdminStorageObjects', {}, admin.token);
  expect(inventory.objects).toEqual(expect.arrayContaining([
    expect.objectContaining({
      name: currentPath,
      published: true,
      linkRole: 'current-document',
      documentId: 'storage-inventory-doc',
    }),
    expect.objectContaining({
      name: originalPath,
      published: true,
      hasDownloadToken: true,
      linkRole: 'preserved-original',
      documentId: 'storage-inventory-doc',
    }),
  ]));

  await expectCallableError(request, 'setAdminStorageObjectPublished', {
    path: currentPath,
    published: false,
  }, admin.token, /document publish control/i);
  await expectCallableError(request, 'setAdminStorageObjectPublished', {
    path: `events/${suffix}/photo.jpg`,
    published: false,
  }, admin.token, /document Storage object path/i);

  const updated = await callFunction<{
    published: boolean;
    hasDownloadToken: boolean;
    downloadTokensRevoked: boolean;
    downloadTokenRotatedAt: string;
  }>(
    request,
    'setAdminStorageObjectPublished',
    { path: originalPath, published: false },
    admin.token,
  );
  expect(updated).toMatchObject({
    published: false,
    hasDownloadToken: true,
    downloadTokensRevoked: true,
    downloadTokenRotatedAt: expect.any(String),
  });
  await withAdminStorage(async bucket => {
    const [metadata] = await bucket.file(originalPath).getMetadata();
    expect(metadata.metadata).toMatchObject({
      published: 'false',
      downloadTokenRotatedAt: updated.downloadTokenRotatedAt,
    });
    expect(String(metadata.metadata?.firebaseStorageDownloadTokens || '').split(','))
      .not.toContain('legacy-token');
  });
  const oldDownloadUrl = `http://${emulatorHost}:${storagePort}/v0/b/${encodeURIComponent(clientConfig.storageBucket)}/o/${encodeURIComponent(originalPath)}?alt=media&token=legacy-token`;
  expect((await request.get(oldDownloadUrl)).status()).toBe(403);

  const auditLogs = await collectionData('adminAuditLogs');
  expect(auditLogs).toEqual(expect.arrayContaining([
    expect.objectContaining({
      action: 'storage-object.unpublish',
      actorUid: admin.uid,
      resourceId: originalPath,
      tags: expect.arrayContaining(['admin-action', 'storage', 'document']),
    }),
  ]));
});

test('document upload tickets cap concurrent uploads and reject forged Storage metadata', async ({ request }) => {
  const user = await createSignedInUser({ name: 'Quota User', userName: 'quota-user' });
  const issued: Array<{ ticketId: string; storagePath: string }> = [];
  for (let i = 0; i < 3; i += 1) {
    issued.push(await callFunction(request, 'createDocumentUploadTicket', {
      name: `packet-${i}.pdf`, contentType: 'application/pdf', sizeBytes: 4, wantsThumbnail: false,
    }, user.token));
  }
  await expectCallableError(request, 'createDocumentUploadTicket', {
    name: 'packet-4.pdf', contentType: 'application/pdf', sizeBytes: 4, wantsThumbnail: false,
  }, user.token, /already in progress/i);

  await expect(uploadStorageBytes(storageRef(user.storage, issued[0].storagePath), new Uint8Array([1, 2, 3, 4, 5]), {
    contentType: 'application/pdf',
    customMetadata: { published: 'false', ticketId: issued[0].ticketId, role: 'document' },
  })).rejects.toThrow();
  await expect(uploadStorageBytes(storageRef(user.storage, issued[1].storagePath), new Uint8Array([37, 80, 68, 70]), {
    contentType: 'application/pdf',
    customMetadata: { published: 'false', ticketId: issued[1].ticketId, role: 'document', extra: 'not allowed' },
  })).rejects.toThrow();
});

test('admin CRUD, content, and user-management callables are admin-only and update records', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const user = await createSignedInUser({ name: 'Managed User', userName: 'managed-user' });

  await expectCallableError(request, 'deleteVolunteer', { id: 'missing' }, user.token, /Admin access/i);

  const volunteerId = await addDoc('volunteers', { name: 'Old Volunteer', email: 'old@example.test', phone: '' });
  await callFunction(request, 'updateVolunteer', {
    id: volunteerId,
    name: 'New Volunteer',
    email: 'new@example.test',
    phone: '555-1000',
  }, admin.token);
  await expectDocExists(`volunteers/${volunteerId}`, true);
  expect(await getDocData(`volunteers/${volunteerId}`)).toMatchObject({ name: 'New Volunteer', email: 'new@example.test' });
  await callFunction(request, 'deleteVolunteer', { id: volunteerId }, admin.token);
  await expectDocExists(`volunteers/${volunteerId}`, false);

  const mailingId = await addDoc('mailingList', { email: 'subscriber@example.test' });
  await callFunction(request, 'removeMailingListEntry', { id: mailingId }, admin.token);
  expect(await getDocData(`mailingList/${mailingId}`)).toMatchObject({ status: 'archived', archivedBy: admin.uid });

  const savedEvent = await callFunction<{ id: string }>(request, 'saveEvent', {
    title: 'Admin Cleanup',
    date: '2026-08-01',
    time: '8:30 AM',
    location: 'Trailhead',
    description: 'Admin-created event.',
    lat: 30.24,
    lng: -97.71,
  }, admin.token);
  await callFunction(request, 'saveEvent', {
    id: savedEvent.id,
    title: 'Updated Admin Cleanup',
    date: '2026-08-01',
    time: '9:00 AM',
    location: 'Trailhead',
    description: 'Updated event.',
  }, admin.token);
  expect(await getDocData(`events/${savedEvent.id}`)).toMatchObject({ title: 'Updated Admin Cleanup' });
  await setDoc('rsvps/event-rsvp', { eventId: savedEvent.id, userId: 'event-user' });
  await setDoc('eventComments/event-comment', { eventId: savedEvent.id, authorId: 'event-user', body: 'Comment' });
  await setDoc('eventCommentReports/event-report', { eventId: savedEvent.id, commentId: 'event-comment', status: 'new' });
  await setDoc('polls/event-poll', { eventId: savedEvent.id, question: 'Linked poll' });
  const deletedEvent = await callFunction<{
    removedRsvps: number; removedComments: number; removedReports: number; unlinkedPolls: number;
  }>(request, 'deleteEvent', { id: savedEvent.id }, admin.token);
  expect(deletedEvent).toMatchObject({ removedRsvps: 1, removedComments: 1, removedReports: 1, unlinkedPolls: 1 });
  await expectDocExists(`events/${savedEvent.id}`, false);
  await expectDocExists('rsvps/event-rsvp', false);
  await expectDocExists('eventComments/event-comment', false);
  await expectDocExists('eventCommentReports/event-report', false);
  expect(await getDocData('polls/event-poll')).toMatchObject({ eventId: '' });

  await callFunction(request, 'saveSiteContent', {
    mission: '**Mission** text',
    goals: 'Goal text',
    about: {
      name: 'Admin Lead',
      bio: 'Lead bio',
      imageUrl: 'https://example.test/profile.png',
      imagePath: 'siteContent/profile_test.png',
    },
  }, admin.token);
  expect(await getDocData('siteContent/main')).toMatchObject({
    mission: '**Mission** text',
  });
  expect(await getDocData('siteContent/main')).not.toHaveProperty('updatedBy');

  const linkedVolunteerId = await addDoc('volunteers', { name: 'Linked Old', email: 'old-linked@example.test', phone: '' });
  await callFunction(request, 'toggleUserModeration', { uid: user.uid }, admin.token);
  await callFunction(request, 'saveAdminUserProfile', {
    uid: user.uid,
    volunteerId: linkedVolunteerId,
    name: 'Managed Renamed',
    userName: 'managed-renamed',
    email: 'managed-renamed@example.test',
    phone: '555-2222',
  }, admin.token);
  expect(await getDocData(`users/${user.uid}`)).toMatchObject({
    moderated: true,
    name: 'Managed User',
    userName: 'managed-user',
    email: user.email,
  });
  expect(await getDocData(`volunteers/${linkedVolunteerId}`)).toMatchObject({ name: 'Managed Renamed', email: 'managed-renamed@example.test' });

  await setDoc('forumPosts/managed-post', {
    author: 'Managed User',
    authorId: user.uid,
    authorUserName: 'managed-user',
    replies: [{ id: 'managed-reply', author: 'Managed User', authorId: user.uid, authorUserName: 'managed-user' }],
  });
  const anonymized = await callFunction<{ changed: number }>(request, 'adminAnonymizeForumPosts', { uid: user.uid }, admin.token);
  expect(anonymized.changed).toBe(1);

  await setDoc('rsvps/managed-rsvp', { userId: user.uid });
  await setDoc('documents/managed-doc', { userId: user.uid });
  await setDoc('mailingList/managed-mail', { email: user.email });
  await setDoc('profileMessages/managed-message', { userId: user.uid, userEmail: user.email });
  await setDoc('eventComments/managed-comment', { authorId: user.uid, body: 'Personal comment' });
  await setDoc('pollVotes/managed-vote', { userId: user.uid, voterKey: `u:${user.uid}` });
  await callFunction(request, 'adminDeleteUserData', { uid: user.uid, email: user.email }, admin.token);
  await expect(tokenFor(user.email, user.password)).rejects.toThrow();
  await expectDocExists(`users/${user.uid}`, false);
  await expectDocExists('userNames/managed-user', false);
  await expectDocExists('rsvps/managed-rsvp', false);
  await expectDocExists('documents/managed-doc', false);
  await expectDocExists('mailingList/managed-mail', false);
  await expectDocExists('profileMessages/managed-message', false);
  await expectDocExists('eventComments/managed-comment', false);
  await expectDocExists('pollVotes/managed-vote', false);

  const auditLogs = await collectionData('adminAuditLogs');
  const eventDeletion = auditLogs.find(log => log.action === 'event.delete');
  expect(eventDeletion).toMatchObject({
    type: 'admin-action',
    actorUid: admin.uid,
    actorEmail: admin.email,
    resourceType: 'event',
    resourceId: savedEvent.id,
    surface: 'desktop',
    status: 'succeeded',
    details: { removedRsvps: 1, removedComments: 1, removedReports: 1, unlinkedPolls: 1 },
  });
  expect(eventDeletion.tags).toEqual(expect.arrayContaining(['admin-action', 'action:event.delete', 'event', 'delete', 'desktop']));

  await callFunction(request, 'recordAdminLogsExport', {}, admin.token);
  expect((await collectionData('adminAuditLogs')).some(log => (
    log.action === 'admin-log.export' && log.actorUid === admin.uid
  ))).toBe(true);
});

test('administrator audit logs distinguish the verified account that performed each action', async ({ request }) => {
  const first = await createSignedInUser({ admin: true, name: 'First Admin', userName: 'first-admin' });
  const second = await createSignedInUser({ admin: true, name: 'Second Admin', userName: 'second-admin' });

  await callFunction(request, 'saveEvent', {
    title: 'First event', date: '2026-09-01', time: '8:00 AM', location: 'North gate', description: '',
  }, first.token);
  await callFunction(request, 'saveEvent', {
    title: 'Second event', date: '2026-09-02', time: '9:00 AM', location: 'South gate', description: '',
  }, second.token);

  const creates = (await collectionData('adminAuditLogs')).filter(log => log.action === 'event.create');
  expect(creates).toHaveLength(2);
  expect(creates.map(log => ({ uid: log.actorUid, email: log.actorEmail, name: log.actorName, admin: log.actorIsAdmin }))).toEqual(expect.arrayContaining([
    { uid: first.uid, email: first.email, name: '@first-admin', admin: true },
    { uid: second.uid, email: second.email, name: '@second-admin', admin: true },
  ]));
});

test('admin forum and overlay moderation callables publish, reject, and delete records', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });

  const forumId = await addDoc('forumPosts', {
    status: 'pending',
    flagged: true,
    replies: [
      { id: 'reply-1', text: 'Flagged reply', flagged: true },
      { id: 'reply-2', text: 'Second reply', flagged: false },
    ],
  });
  await callFunction(request, 'approveForumPost', { id: forumId }, admin.token);
  await callFunction(request, 'unflagForumReply', { postId: forumId, replyId: 'reply-1' }, admin.token);
  await callFunction(request, 'deleteForumReply', { postId: forumId, replyId: 'reply-2' }, admin.token);
  const forum = await getDocData(`forumPosts/${forumId}`);
  expect(forum).toMatchObject({ status: 'approved', flagged: false });
  expect(forum?.replies).toEqual([{ id: 'reply-1', text: 'Flagged reply', flagged: false }]);
  await callFunction(request, 'deleteForumPost', { id: forumId }, admin.token);
  await expectDocExists(`forumPosts/${forumId}`, false);

  const imported = await callFunction<{ id: string }>(request, 'importOverlay', {
    name: 'Imported Overlay',
    description: 'Imported from E2E.',
    color: '#00ff00',
    geojson: sampleGeojson(),
  }, admin.token);
  expect(await getDocData(`overlays/${imported.id}`)).toMatchObject({
    name: 'Imported Overlay',
    featureCount: 1,
    published: true,
  });
  const toggled = await callFunction<{ published: boolean }>(request, 'toggleOverlayPublished', { id: imported.id }, admin.token);
  expect(toggled.published).toBe(false);
  await callFunction(request, 'deleteOverlay', { id: imported.id }, admin.token);
  await expectDocExists(`overlays/${imported.id}`, false);

  const uploadId = await addDoc('overlayUploads', {
    name: 'Uploaded Overlay',
    description: 'Review me.',
    color: '#3366ff',
    geojson: sampleGeojson(),
    status: 'pending',
  });
  const approved = await callFunction<{ id: string }>(request, 'approveOverlayUpload', { uploadId }, admin.token);
  expect(await getDocData(`overlays/${approved.id}`)).toMatchObject({ sourceUploadId: uploadId });
  expect(await getDocData(`overlayUploads/${uploadId}`)).toMatchObject({ status: 'approved', deployedOverlayId: approved.id, reviewedBy: admin.uid });

  const rejectId = await addDoc('overlayUploads', {
    name: 'Rejected Overlay',
    description: 'Reject me.',
    color: '#3366ff',
    geojson: sampleGeojson(),
    status: 'pending',
  });
  await callFunction(request, 'rejectOverlayUpload', { uploadId: rejectId, note: 'Needs cleanup.' }, admin.token);
  expect(await getDocData(`overlayUploads/${rejectId}`)).toMatchObject({ status: 'rejected', reviewNote: 'Needs cleanup.', reviewedBy: admin.uid });

  const deleteId = await addDoc('overlayUploads', {
    name: 'Delete Overlay',
    description: 'Delete me.',
    color: '#3366ff',
    geojson: sampleGeojson(),
    status: 'pending',
  });
  await callFunction(request, 'deleteOverlayUpload', { uploadId: deleteId }, admin.token);
  await expectDocExists(`overlayUploads/${deleteId}`, false);
});

test('document moderation keeps rejected documents unpublished and blocks invalid publishes', async ({ request }) => {
  const user = await createSignedInUser({ name: 'Mod User', userName: 'mod-user' });
  const admin = await createSignedInUser({ admin: true, name: 'Mod Admin', userName: 'mod-admin' });

  const doc = await uploadDocumentForUser(request, user, {
    title: 'Field Report',
    visibility: 'public',
    thumbnail: true,
  });

  // A pending document cannot be published.
  await expectCallableError(request, 'toggleDocumentPublished', { id: doc.id }, admin.token, /approved/i);

  // Once approved and public it can be published.
  await callFunction(request, 'setDocumentStatus', { id: doc.id, status: 'approved' }, admin.token);
  const published = await callFunction<{ published: boolean }>(request, 'toggleDocumentPublished', { id: doc.id }, admin.token);
  expect(published.published).toBe(true);
  expect(await getDocData(`documents/${doc.id}`)).toMatchObject({ status: 'approved', published: true });

  const tokenUrl = (path: string, token: string) =>
    `http://${emulatorHost}:${storagePort}/v0/b/${encodeURIComponent(clientConfig.storageBucket)}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
  await withAdminStorage(async bucket => {
    await Promise.all([
      bucket.file(doc.storagePath).setMetadata({ metadata: { published: 'true', firebaseStorageDownloadTokens: 'toggle-token' } }),
      bucket.file(doc.thumbnailPath).setMetadata({ metadata: { published: 'true', firebaseStorageDownloadTokens: 'toggle-thumb-token' } }),
    ]);
  });
  expect((await request.get(tokenUrl(doc.storagePath, 'toggle-token'))).status()).toBe(200);
  expect((await request.get(tokenUrl(doc.thumbnailPath, 'toggle-thumb-token'))).status()).toBe(200);

  // Unpublishing must revoke retained capability URLs for both objects.
  await callFunction(request, 'toggleDocumentPublished', { id: doc.id }, admin.token);
  expect((await request.get(tokenUrl(doc.storagePath, 'toggle-token'))).status()).toBe(403);
  expect((await request.get(tokenUrl(doc.thumbnailPath, 'toggle-thumb-token'))).status()).toBe(403);

  // Re-publish, attach a second pair of known tokens, and prove rejection
  // routes through the same revocation boundary.
  await callFunction(request, 'toggleDocumentPublished', { id: doc.id }, admin.token);
  await withAdminStorage(async bucket => {
    await Promise.all([
      bucket.file(doc.storagePath).setMetadata({ metadata: { published: 'true', firebaseStorageDownloadTokens: 'reject-token' } }),
      bucket.file(doc.thumbnailPath).setMetadata({ metadata: { published: 'true', firebaseStorageDownloadTokens: 'reject-thumb-token' } }),
    ]);
  });

  // Rejecting must always unpublish (status:rejected + published:true can never persist).
  await callFunction(request, 'setDocumentStatus', { id: doc.id, status: 'rejected' }, admin.token);
  expect(await getDocData(`documents/${doc.id}`)).toMatchObject({ status: 'rejected', published: false });
  expect((await request.get(tokenUrl(doc.storagePath, 'reject-token'))).status()).toBe(403);
  expect((await request.get(tokenUrl(doc.thumbnailPath, 'reject-thumb-token'))).status()).toBe(403);

  // A rejected document can never be re-published.
  await expectCallableError(request, 'toggleDocumentPublished', { id: doc.id }, admin.token, /approved/i);

  // An approved but private document cannot be published either.
  const privateDoc = await uploadDocumentForUser(request, user, {
    title: 'Private Report',
    visibility: 'private',
  });
  await callFunction(request, 'setDocumentStatus', { id: privateDoc.id, status: 'approved' }, admin.token);
  await expectCallableError(request, 'toggleDocumentPublished', { id: privateDoc.id }, admin.token, /public/i);
});

test('members can delete their own documents but not documents owned by others', async ({ request }) => {
  const owner = await createSignedInUser({ name: 'Owner User', userName: 'owner-user' });
  const stranger = await createSignedInUser({ name: 'Stranger User', userName: 'stranger-user' });
  const admin = await createSignedInUser({ admin: true, name: 'Delete Admin', userName: 'delete-admin' });

  const doc = await uploadDocumentForUser(request, owner, {
    title: 'Owned Packet',
    visibility: 'public',
  });

  // Deletion works even after approval/publishing, not just while pending.
  await callFunction(request, 'setDocumentStatus', { id: doc.id, status: 'approved' }, admin.token);
  await callFunction(request, 'toggleDocumentPublished', { id: doc.id }, admin.token);

  await expectCallableError(request, 'deleteOwnDocument', { id: doc.id }, undefined, /signed in/i);
  await expectCallableError(request, 'deleteOwnDocument', { id: doc.id }, stranger.token, /your own/i);
  await expectDocExists(`documents/${doc.id}`, true);

  await callFunction(request, 'deleteOwnDocument', { id: doc.id }, owner.token);
  await expectDocExists(`documents/${doc.id}`, false);

  // Deleting an already-missing document is a graceful no-op.
  await callFunction(request, 'deleteOwnDocument', { id: 'missing-doc' }, owner.token);
});

test('event comment callables preserve anonymity, ownership, reporting, and moderation', async ({ request }) => {
  const author = await createSignedInUser({ name: 'Anonymous Author', userName: 'anonymous-author' });
  const reporter = await createSignedInUser({ name: 'Comment Reporter', userName: 'comment-reporter' });
  const admin = await createSignedInUser({ admin: true, name: 'Comment Admin', userName: 'comment-admin' });
  await setDoc('events/comment-event', {
    title: 'Comment Event',
    date: '2026-09-20',
    time: '9:00 AM',
    location: 'Trailhead',
    description: 'Discuss this event.',
  });

  await expectCallableError(request, 'submitEventComment', {
    eventId: 'comment-event',
    body: 'No authentication.',
  }, undefined, /signed in/i);

  const submitted = await callFunction<{ comment: Record<string, any> }>(request, 'submitEventComment', {
    eventId: 'comment-event',
    body: ' Where should we park? ',
    anonymous: true,
  }, author.token);
  const commentId = String(submitted.comment.id);
  expect(submitted.comment).toMatchObject({
    body: 'Where should we park?',
    authorLabel: 'Anonymous member',
    anonymous: true,
    isOwn: true,
  });

  const publicPage = await callFunction<{ comments: Array<Record<string, any>> }>(request, 'listEventComments', {
    eventId: 'comment-event',
    limit: 10,
  });
  expect(publicPage.comments).toHaveLength(1);
  expect(publicPage.comments[0]).not.toHaveProperty('authorId');
  expect(publicPage.comments[0]).not.toHaveProperty('authorName');

  await expectCallableError(request, 'editEventComment', {
    commentId,
    body: 'Someone else changed this.',
  }, reporter.token, /only edit your own/i);
  await callFunction(request, 'toggleUserModeration', { uid: author.uid, moderated: true }, admin.token);
  const edited = await callFunction<{ comment: Record<string, any> }>(request, 'editEventComment', {
    commentId,
    body: 'Parking is by the east gate.',
  }, author.token);
  expect(edited.comment).toMatchObject({ edited: true, anonymous: true, status: 'pending' });

  await callFunction(request, 'reportEventComment', {
    commentId,
    reason: 'privacy',
    details: 'This may disclose a private location.',
  }, reporter.token);
  await expectCallableError(request, 'reportEventComment', {
    commentId,
    reason: 'privacy',
    details: 'Duplicate report.',
  }, reporter.token, /already reported/i);

  const adminPage = await callFunction<{ comments: Array<Record<string, any>> }>(request, 'listEventComments', {
    eventId: 'comment-event',
  }, admin.token);
  expect(adminPage.comments[0]).toMatchObject({
    id: commentId,
    authorId: author.uid,
    authorName: 'anonymous-author',
    flagged: true,
  });

  await callFunction(request, 'moderateEventComment', { commentId, action: 'remove' }, admin.token);
  expect(await getDocData(`eventComments/${commentId}`)).toMatchObject({
    status: 'removed',
    flagged: false,
    moderatedBy: admin.uid,
  });
  expect(await collectionData('eventCommentReports')).toEqual([
    expect.objectContaining({ status: 'resolved', resolution: 'remove', resolvedBy: admin.uid }),
  ]);

  const afterRemoval = await callFunction<{ comments: Array<Record<string, any>> }>(request, 'listEventComments', {
    eventId: 'comment-event',
  }, reporter.token);
  expect(afterRemoval.comments).toHaveLength(0);
});

test('poll, event-image ticket, and mailing export callables enforce server-owned controls', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true, name: 'Feature Admin', userName: 'feature-admin' });
  const voter = await createSignedInUser({ name: 'Neighborhood Voter', userName: 'neighborhood-voter' });
  const secondVoter = await createSignedInUser({ name: 'Second Voter', userName: 'second-voter' });
  await setDoc('events/feature-event', {
    title: 'Feature Event',
    date: '2026-10-01',
    time: '10:00 AM',
    location: 'Creek Park',
    description: 'Linked feature event.',
  });

  await expectCallableError(request, 'createEventImageUploadTicket', {
    eventId: 'feature-event',
    contentType: 'image/jpeg',
    size: 1024,
  }, voter.token, /Admin access/i);
  await expectCallableError(request, 'createEventImageUploadTicket', {
    eventId: 'feature-event',
    contentType: 'image/gif',
    size: 1024,
  }, admin.token, /JPEG, PNG, or WebP/i);
  const ticket = await callFunction<{ imageId: string; storagePath: string; maxBytes: number }>(
    request,
    'createEventImageUploadTicket',
    { eventId: 'feature-event', contentType: 'image/jpeg', size: 5 * 1024 * 1024 },
    admin.token,
  );
  expect(ticket.storagePath).toBe(`events/feature-event/${ticket.imageId}.jpg`);
  expect(ticket.maxBytes).toBe(5 * 1024 * 1024);

  await expectCallableError(request, 'savePoll', {
    question: 'Unauthorized poll',
    options: ['One', 'Two'],
  }, voter.token, /Admin access/i);
  const created = await callFunction<{ id: string }>(request, 'savePoll', {
    question: 'Which cleanup day works?',
    description: 'Choose one day.',
    notes: 'Organizer-only scheduling note.',
    options: ['Saturday', 'Sunday'],
    audience: 'members',
    resultVisibility: 'afterVote',
    resultAudience: 'members',
    allowVoteChange: false,
    showParticipation: true,
    privateVotes: false,
    eventId: 'feature-event',
  }, admin.token);
  await callFunction(request, 'setPollStatus', { pollId: created.id, status: 'published' }, admin.token);

  const publicPoll = await callFunction<{ poll: Record<string, any> }>(request, 'getPoll', { pollId: created.id });
  expect(publicPoll.poll).toMatchObject({
    status: 'published',
    state: 'open',
    notes: '',
    results: null,
    canSeeResults: false,
  });
  await expectCallableError(request, 'castPollVote', {
    pollId: created.id,
    optionId: 'saturday',
    participantId: 'guest-participant-12345',
  }, undefined, /sign in/i);

  const voted = await callFunction<{ poll: Record<string, any> }>(request, 'castPollVote', {
    pollId: created.id,
    optionId: 'saturday',
  }, voter.token);
  expect(voted.poll).toMatchObject({ hasVoted: true, myVote: 'saturday', totalVotes: 1 });
  expect(voted.poll.results).toMatchObject({ saturday: 1, sunday: 0 });
  await expectCallableError(request, 'castPollVote', {
    pollId: created.id,
    optionId: 'sunday',
  }, voter.token, /already voted/i);

  const publicVotes = await callFunction<{ votes: Array<Record<string, any>> }>(request, 'listPublicPollVotes', {
    pollId: created.id,
  }, voter.token);
  expect(publicVotes.votes).toHaveLength(1);
  expect(publicVotes.votes[0]).toMatchObject({ voterLabel: '@neighborhood-voter', optionId: 'saturday' });
  expect(publicVotes.votes[0]).not.toHaveProperty('userId');
  expect(publicVotes.votes[0]).not.toHaveProperty('voterKey');
  expect(String(publicVotes.votes[0].id)).not.toContain(voter.uid);

  const adminVotes = await callFunction<{ votes: Array<Record<string, any>> }>(request, 'listPollVotes', {
    pollId: created.id,
  }, admin.token);
  expect(adminVotes.votes).toEqual([
    expect.objectContaining({ userId: voter.uid, optionId: 'saturday', voterType: 'member' }),
  ]);

  await callFunction(request, 'setPollStatus', { pollId: created.id, status: 'closed' }, admin.token);
  await expectCallableError(request, 'castPollVote', {
    pollId: created.id,
    optionId: 'sunday',
  }, secondVoter.token, /closed/i);

  await setDoc('mailingList/formula-entry', {
    email: '=HYPERLINK("https://malicious.invalid","click")',
    status: '@unsubscribed',
    addedAt: new Date('2026-09-01T12:00:00.000Z'),
  });
  await expectCallableError(request, 'exportMailingListCsv', {}, voter.token, /Admin access/i);
  const exported = await callFunction<{ csv: string; filename: string; count: number }>(
    request,
    'exportMailingListCsv',
    {},
    admin.token,
  );
  expect(exported.count).toBe(1);
  expect(exported.filename).toMatch(/^watershedcrew-mailing-list-\d{4}-\d{2}-\d{2}[.]csv$/);
  expect(exported.csv).toContain(`"'=HYPERLINK(""https://malicious.invalid"",""click"")"`);
  expect(exported.csv).toContain(`"'@unsubscribed"`);
});

test('admins can reply to member contact messages and the reply is stored on the thread', async ({ request }) => {
  const member = await createSignedInUser({ name: 'Msg Member', userName: 'msg-member' });
  const admin = await createSignedInUser({ admin: true, name: 'Reply Admin', userName: 'reply-admin' });

  await callFunction(request, 'submitProfileMessage', { topic: 'general', message: 'Any updates on the cleanup?' }, member.token);
  const messages = await collectionData('profileMessages');
  expect(messages).toHaveLength(1);
  const messageId = messages[0].id;

  await expectCallableError(request, 'replyToProfileMessage', { id: messageId, reply: 'Hi there' }, member.token, /Admin access/i);
  await expectCallableError(request, 'replyToProfileMessage', { id: messageId, reply: '   ' }, admin.token, /reply message/i);
  await expectCallableError(request, 'replyToProfileMessage', { id: 'missing-message', reply: 'Hello' }, admin.token, /not found/i);

  await callFunction(request, 'replyToProfileMessage', { id: messageId, reply: 'Thanks for reaching out!' }, admin.token);
  expect(await getDocData(`profileMessages/${messageId}`)).toMatchObject({
    adminReply: 'Thanks for reaching out!',
    adminReplyBy: admin.uid,
    adminReplyByName: 'reply-admin',
    status: 'replied',
  });
});

test('public feedback reaches the admin inbox with optional reply email and admin-only review', async ({ request }) => {
  const member = await createSignedInUser({ userName: 'feedback-member' });
  const admin = await createSignedInUser({ admin: true, userName: 'feedback-admin' });

  await expectCallableError(request, 'submitFeedback', {
    topic: 'bug', contactMode: 'anonymous', email: 'visitor@example.test', message: 'The map does not load.',
  }, undefined, /Anonymous feedback cannot include/i);
  await callFunction(request, 'submitFeedback', {
    topic: 'bug', contactMode: 'anonymous', message: 'The map does not load.',
  });
  await callFunction(request, 'submitFeedback', {
    topic: 'suggestion', contactMode: 'email', email: 'visitor@example.test', message: 'Please add another cleanup day.',
  });
  const messages = await collectionData('profileMessages');
  expect(messages).toHaveLength(2);
  const anonymous = messages.find(message => message.contactMode === 'anonymous')!;
  const withEmail = messages.find(message => message.contactMode === 'email')!;
  expect(anonymous).toMatchObject({ source: 'public-feedback', userId: null, userEmail: '', topic: 'bug' });
  expect(withEmail).toMatchObject({ source: 'public-feedback', userId: null, userEmail: 'visitor@example.test', topic: 'suggestion' });
  await expect.poll(async () => (await getDocData(`profileMessages/${anonymous.id}`))?.emailNotificationStatus)
    .toBe('emulated');
  await expect.poll(async () => (await getDocData(`profileMessages/${withEmail.id}`))?.emailNotificationStatus)
    .toBe('emulated');

  await expectCallableError(request, 'markFeedbackReviewed', { id: anonymous.id }, member.token, /Admin access/i);
  await expectCallableError(request, 'replyToProfileMessage', { id: anonymous.id, reply: 'Thanks.' }, admin.token, /Guest feedback must be answered/i);
  await callFunction(request, 'markFeedbackReviewed', { id: anonymous.id }, admin.token);
  expect(await getDocData(`profileMessages/${anonymous.id}`)).toMatchObject({ status: 'reviewed', reviewedBy: admin.uid });
});

test('multi-select polls atomically replace entire ballots and count respondents once', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const first = await createSignedInUser({ userName: 'availability-one' });
  const second = await createSignedInUser({ userName: 'availability-two' });
  const config = {
    question: 'Which dates work?', options: ['Saturday', 'Sunday', 'Monday'],
    votingMode: 'multiple', audience: 'members', allowVoteChange: true,
    resultVisibility: 'afterVote', privateVotes: false, status: 'published',
  };
  const { id } = await callFunction<{ id: string }>(request, 'savePoll', config, admin.token);
  for (const optionIds of [[], ['saturday', 'saturday'], ['unknown'], 'saturday']) {
    await expectCallableError(request, 'castPollVote', { pollId: id, optionIds }, first.token, /choose|option|ballot/i);
  }
  await Promise.all([
    callFunction(request, 'castPollVote', { pollId: id, optionIds: ['saturday', 'sunday'], tallies: { monday: 999 }, totalVotes: 999 }, first.token),
    callFunction(request, 'castPollVote', { pollId: id, optionIds: ['sunday', 'monday'] }, second.token),
    callFunction(request, 'savePoll', { ...config, id, description: 'Updated while voting.' }, admin.token),
  ]);
  expect(await getDocData(`polls/${id}`)).toMatchObject({ totalVotes: 2, tallies: { saturday: 1, sunday: 2, monday: 1 }, description: 'Updated while voting.' });
  const result = await callFunction<{ poll: Record<string, any> }>(request, 'castPollVote', { pollId: id, optionIds: ['monday'] }, first.token);
  expect(result.poll).toMatchObject({ myVotes: ['monday'], totalVotes: 2, results: { saturday: 0, sunday: 1, monday: 2 } });
  await callFunction(request, 'castPollVote', { pollId: id, optionIds: ['monday'] }, first.token);
  expect(await getDocData(`pollVotes/${id}__u:${first.uid}`)).toMatchObject({ optionIds: ['monday'], changeCount: 1 });
  await expectCallableError(request, 'savePoll', { ...config, id, votingMode: 'ranked', maxRankedChoices: 2 }, admin.token, /already has votes/i);
  await expectCallableError(request, 'savePoll', { ...config, id, options: ['Saturday', 'Sunday'] }, admin.token, /already has votes/i);
  const roster = await callFunction<{ votes: Array<Record<string, any>> }>(request, 'listPublicPollVotes', { pollId: id }, first.token);
  expect(roster.votes.find(vote => vote.voterLabel === '@availability-two')?.optionIds).toEqual(['sunday', 'monday']);
});

test('ranked polls preserve preference order, fixed-K scores, privacy, and replacement totals', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const first = await createSignedInUser({ userName: 'rank-one' });
  const second = await createSignedInUser({ userName: 'rank-two' });
  const config = {
    question: 'Rank the dates', options: ['Saturday', 'Sunday', 'Monday'], votingMode: 'ranked', maxRankedChoices: 2,
    audience: 'members', allowVoteChange: true, resultVisibility: 'afterClose', privateVotes: true, status: 'published',
  };
  const { id } = await callFunction<{ id: string }>(request, 'savePoll', config, admin.token);
  await expectCallableError(request, 'castPollVote', { pollId: id, optionIds: ['saturday', 'sunday', 'monday'] }, first.token, /at most 2/i);
  await expectCallableError(request, 'castPollVote', { pollId: id, optionIds: ['sunday', 'sunday'] }, first.token, /only once/i);
  await Promise.all([
    callFunction(request, 'castPollVote', { pollId: id, optionIds: ['sunday', 'saturday'] }, first.token),
    callFunction(request, 'castPollVote', { pollId: id, optionIds: ['saturday', 'sunday'] }, second.token),
  ]);
  expect(await getDocData(`polls/${id}`)).toMatchObject({ totalVotes: 2, tallies: { saturday: 3, sunday: 3, monday: 0 } });
  const hidden = await callFunction<{ poll: Record<string, any> }>(request, 'getPoll', { pollId: id }, first.token);
  expect(hidden.poll).toMatchObject({ myVotes: ['sunday', 'saturday'], results: null, canSeeResults: false, votingMode: 'ranked', maxRankedChoices: 2 });
  await expectCallableError(request, 'getPollResults', { pollId: id }, first.token, /not available/i);
  await expectCallableError(request, 'listPublicPollVotes', { pollId: id }, first.token, /private/i);
  await callFunction(request, 'castPollVote', { pollId: id, optionIds: ['monday'] }, first.token);
  expect(await getDocData(`polls/${id}`)).toMatchObject({ totalVotes: 2, tallies: { saturday: 2, sunday: 1, monday: 2 } });
  await expectCallableError(request, 'savePoll', { ...config, id, maxRankedChoices: 3 }, admin.token, /already has votes/i);
  await callFunction(request, 'setPollStatus', { pollId: id, status: 'closed' }, admin.token);
  const results = await callFunction<Record<string, any>>(request, 'getPollResults', { pollId: id }, first.token);
  expect(results).toMatchObject({ results: { saturday: 2, sunday: 1, monday: 2 }, myVotes: ['monday'], totalVotes: 2, votingMode: 'ranked', maxRankedChoices: 2 });
  await expectCallableError(request, 'castPollVote', { pollId: id, optionIds: ['saturday'] }, first.token, /closed/i);
});

test('legacy single-choice votes can be changed without corrupting totals', async ({ request }) => {
  const voter = await createSignedInUser();
  await setDoc('polls/legacy', {
    question: 'Old poll', status: 'published', audience: 'members', resultVisibility: 'afterVote', allowVoteChange: true,
    options: [{ id: 'old', label: 'Old', order: 0 }, { id: 'new', label: 'New', order: 1 }], tallies: { old: 1, new: 0 }, totalVotes: 1,
  });
  await setDoc(`pollVotes/legacy__u:${voter.uid}`, { pollId: 'legacy', userId: voter.uid, optionId: 'old', changeCount: 0 });
  const before = await callFunction<{ poll: Record<string, any> }>(request, 'getPoll', { pollId: 'legacy' }, voter.token);
  expect(before.poll).toMatchObject({ votingMode: 'single', myVote: 'old', myVotes: ['old'] });
  await expectCallableError(request, 'castPollVote', { pollId: 'legacy', optionIds: ['old', 'new'] }, voter.token, /exactly one/i);
  const changed = await callFunction<{ poll: Record<string, any> }>(request, 'castPollVote', { pollId: 'legacy', optionId: 'new' }, voter.token);
  expect(changed.poll).toMatchObject({ myVote: 'new', myVotes: ['new'], totalVotes: 1, results: { old: 0, new: 1 } });
});

test('simultaneous ranked edits from one voter leave one complete ballot', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const voter = await createSignedInUser();
  const { id } = await callFunction<{ id: string }>(request, 'savePoll', {
    question: 'Rank dates concurrently', options: ['Saturday', 'Sunday', 'Monday'], votingMode: 'ranked', maxRankedChoices: 2,
    audience: 'members', allowVoteChange: true, status: 'published',
  }, admin.token);
  await Promise.all([
    callFunction(request, 'castPollVote', { pollId: id, optionIds: ['saturday', 'sunday'] }, voter.token),
    callFunction(request, 'castPollVote', { pollId: id, optionIds: ['monday', 'saturday'] }, voter.token),
  ]);
  const ballot = await getDocData(`pollVotes/${id}__u:${voter.uid}`);
  const expected = ballot?.optionIds[0] === 'saturday' ? { saturday: 2, sunday: 1, monday: 0 } : { saturday: 1, sunday: 0, monday: 2 };
  expect(await getDocData(`polls/${id}`)).toMatchObject({ totalVotes: 1, tallies: expected });
  expect((await collectionData('pollVotes')).filter(vote => vote.pollId === id)).toHaveLength(1);
});

const guestFixture = () => ({
  title: 'Guest creek cleanup', date: '2099-06-15', time: '10:00', location: 'Tillery Fields', description: 'A single-date volunteer event.',
  registration: { guestEnabled: true, endTime: '12:00', participantsNeeded: 20, opensAt: '', closesAt: '', addressNotes: 'Meet by the pond.', givePulseUrl: 'https://www.givepulse.com/event/963134-test', cancelled: false },
});
const guestPayload = (eventId: string) => ({ eventId, requestId: randomUUID().replaceAll('-', ''), deletionToken: randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', ''), firstName: 'Jane', lastName: 'Neighbor', email: 'jane@example.test', platformLiability: true, apfWaiver: true, adultMinorRelease: true, consentVersion: GUEST_CONSENT_VERSION });

test('guest event signup is unauthenticated, idempotent, server dated, and private', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const event = await callFunction<{ id: string }>(request, 'saveEvent', guestFixture(), admin.token);
  const payload = guestPayload(event.id);
  await expectCallableError(request, 'submitGuestEventRegistration', { ...payload, platformLiability: false }, undefined, /agree/i);
  await expectCallableError(request, 'submitGuestEventRegistration', { ...payload, consentVersion: 'old' }, undefined, /current/i);
  await expectCallableError(request, 'submitGuestEventRegistration', { ...payload, firstName: '<script>x</script>' }, undefined, /name/i);
  const [first, retry] = await Promise.all([0, 1].map(() => callFunction<{ id: string; submittedAt: string }>(request, 'submitGuestEventRegistration', { ...payload, submittedAt: '1900-01-01', userId: 'forged', status: 'approved' })));
  expect(first).toEqual(retry);
  const record = await getDocData(`guestEventRegistrations/${first.id}`);
  expect(record).toMatchObject({ firstName: 'Jane', lastName: 'Neighbor', eventDate: '2099-06-15', status: 'registered', consent: { accepted: true, version: GUEST_CONSENT_VERSION, platformLiability: true, apfWaiver: true, adultMinorRelease: true, apfWaiverSha256: APF_WAIVER_SHA256 } });
  expect(record?.submittedAt).not.toBe('1900-01-01');
  expect(record).toHaveProperty('email', 'jane@example.test');
  expect(record).not.toHaveProperty('userId');
  expect(record).not.toHaveProperty('deletionToken');
  expect(record?.deletionTokenHash).toBe(createHash('sha256').update(payload.deletionToken).digest('hex'));
  expect((await collectionData('guestEventRegistrations'))).toHaveLength(1);
  expect(await getDocData(`guestEventRegistrationState/${event.id}`)).toMatchObject({ count: 1 });
  for (const context of [testEnv.unauthenticatedContext(), testEnv.authenticatedContext('member'), testEnv.authenticatedContext(admin.uid, { admin: true, email_verified: true, desktop_admin_mfa: true })]) {
    for (const collection of ['guestEventRegistrations', 'guestEventRegistrationState', 'guestEventRegistrationErased']) {
      await expect(context.firestore().collection(collection).get()).rejects.toBeTruthy();
      await expect(context.firestore().doc(`${collection}/${first.id}`).set({ firstName: 'forged' })).rejects.toBeTruthy();
    }
  }
  await expectCallableError(request, 'manageGuestEventRegistrations', { action: 'list', eventId: event.id }, undefined, /signed in|authentication/i);
  const passwordAdmin = await createSignedInUser({ admin: true, adminMfa: false, userName: 'password-admin' });
  await expectCallableError(request, 'manageGuestEventRegistrations', { action: 'list', eventId: event.id }, passwordAdmin.token, /multi.factor|MFA|two.step/i);
  const list = await callFunction<{ items: any[] }>(request, 'manageGuestEventRegistrations', { action: 'list', eventId: event.id }, admin.token);
  expect(list.items).toHaveLength(1);
  expect(list.items[0]).not.toHaveProperty('deletionTokenHash');
  const csv = await callFunction<{ csv: string }>(request, 'manageGuestEventRegistrations', { action: 'export', eventId: event.id }, admin.token);
  expect(csv.csv).toContain('Jane');
  expect(csv.csv).not.toContain(payload.deletionToken);
});

test('guest event capacity and cancellation gates hold under concurrent submissions', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const fixture = guestFixture(); fixture.registration.participantsNeeded = 1;
  const event = await callFunction<{ id: string }>(request, 'saveEvent', fixture, admin.token);
  const outcomes = await Promise.allSettled([0, 1].map(() => callFunction(request, 'submitGuestEventRegistration', guestPayload(event.id))));
  expect(outcomes.filter(result => result.status === 'fulfilled')).toHaveLength(1);
  expect((await collectionData('guestEventRegistrations'))).toHaveLength(1);
  const closed = guestFixture(); closed.registration.cancelled = true;
  const cancelledEvent = await callFunction<{ id: string }>(request, 'saveEvent', closed, admin.token);
  await expectCallableError(request, 'submitGuestEventRegistration', guestPayload(cancelledEvent.id), undefined, /cancelled/i);
  const future = guestFixture(); future.registration.opensAt = '2099-06-01T10:00';
  const futureEvent = await callFunction<{ id: string }>(request, 'saveEvent', future, admin.token);
  await expectCallableError(request, 'submitGuestEventRegistration', guestPayload(futureEvent.id), undefined, /not opened/i);
  const past = { ...guestFixture(), date: '2020-06-15' };
  const pastEvent = await callFunction<{ id: string }>(request, 'saveEvent', past, admin.token);
  await expectCallableError(request, 'submitGuestEventRegistration', guestPayload(pastEvent.id), undefined, /closed/i);
});

test('guest event deletion requires a private receipt, excludes exports, and blocks resurrection', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const event = await callFunction<{ id: string }>(request, 'saveEvent', guestFixture(), admin.token);
  const payload = guestPayload(event.id);
  const registration = await callFunction<{ id: string }>(request, 'submitGuestEventRegistration', payload);
  const deletion = { id: registration.id, deletionToken: payload.deletionToken, confirmed: true };
  await expectCallableError(request, 'requestGuestEventDeletion', { ...deletion, confirmed: false }, undefined, /confirm/i);
  const invalid = await callFunction(request, 'requestGuestEventDeletion', { ...deletion, deletionToken: '0'.repeat(64) });
  expect((await getDocData(`guestEventRegistrations/${registration.id}`))?.status).toBe('registered');
  const valid = await callFunction(request, 'requestGuestEventDeletion', deletion);
  expect(valid).toEqual(invalid);
  expect((await getDocData(`guestEventRegistrations/${registration.id}`))?.status).toBe('deletion-requested');
  const exported = await callFunction<{ csv: string; count: number }>(request, 'manageGuestEventRegistrations', { action: 'export', eventId: event.id }, admin.token);
  expect(exported.count).toBe(0); expect(exported.csv).not.toContain('Jane');
  await expectCallableError(request, 'manageGuestEventRegistrations', { action: 'delete', eventId: event.id, id: registration.id }, admin.token, /confirm/i);
  await callFunction(request, 'manageGuestEventRegistrations', { action: 'delete', eventId: event.id, id: registration.id, confirmed: true }, admin.token);
  await expectDocExists(`guestEventRegistrations/${registration.id}`, false);
  expect(await getDocData(`guestEventRegistrationErased/${registration.id}`)).toEqual({ erased: true });
  expect((await getDocData(`guestEventRegistrationState/${event.id}`))?.count).toBe(0);
  await expectCallableError(request, 'submitGuestEventRegistration', payload, undefined, /deleted/i);
  await callFunction(request, 'submitGuestEventRegistration', guestPayload(event.id));
  await callFunction(request, 'deleteEvent', { id: event.id }, admin.token);
  expect(await collectionData('guestEventRegistrations')).toHaveLength(0);
  await expectCallableError(request, 'submitGuestEventRegistration', guestPayload(event.id), undefined, /no longer available/i);
});

test('guest event families require every agreement, reserve all places, export minors, and erase the entire party', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const fixture = guestFixture(); fixture.registration.participantsNeeded = 2;
  const event = await callFunction<{ id: string }>(request, 'saveEvent', fixture, admin.token);
  const minor = { firstName: 'Young', lastName: 'Neighbor', email: 'jane@example.test', platformLiability: true, apfWaiver: true, adultMinorRelease: true };
  const payload = { ...guestPayload(event.id), minors: [minor] };
  for (const invalid of [
    { ...payload, email: '' },
    { ...payload, apfWaiver: false },
    { ...payload, adultMinorRelease: false },
    { ...payload, adultMinorRelease: undefined },
    { ...payload, minors: [{ ...minor, email: 'invalid' }] },
    { ...payload, minors: [{ ...minor, platformLiability: false }] },
    { ...payload, minors: [{ ...minor, apfWaiver: false }] },
    { ...payload, minors: [{ ...minor, adultMinorRelease: false }] },
  ]) await expectCallableError(request, 'submitGuestEventRegistration', invalid, undefined, /email|agree/i);
  await expectCallableError(request, 'submitGuestEventRegistration', { ...payload, minors: [minor, minor] }, undefined, /not enough/i);
  expect(await collectionData('guestEventRegistrations')).toHaveLength(0);
  const result = await callFunction<{ id: string; participantCount: number }>(request, 'submitGuestEventRegistration', payload);
  expect(result.participantCount).toBe(2);
  expect(await callFunction(request, 'submitGuestEventRegistration', payload)).toEqual(result);
  await expectCallableError(request, 'submitGuestEventRegistration', { ...payload, minors: [{ ...minor, email: 'changed@example.test' }] }, undefined, /receipt/i);
  expect(await getDocData(`guestEventRegistrationState/${event.id}`)).toMatchObject({ count: 2 });
  await expectCallableError(request, 'submitGuestEventRegistration', guestPayload(event.id), undefined, /not enough/i);
  const exported = await callFunction<{ csv: string; count: number }>(request, 'manageGuestEventRegistrations', { action: 'export', eventId: event.id }, admin.token);
  expect(exported.count).toBe(2);
  expect(exported.csv).toContain('Young');
  expect(exported.csv).toContain('jane@example.test');
  expect(exported.csv).toContain('Minor');
  await callFunction(request, 'requestGuestEventDeletion', { id: result.id, deletionToken: payload.deletionToken, confirmed: true });
  const excluded = await callFunction<{ count: number }>(request, 'manageGuestEventRegistrations', { action: 'export', eventId: event.id }, admin.token);
  expect(excluded.count).toBe(0);
  await callFunction(request, 'manageGuestEventRegistrations', { action: 'delete', eventId: event.id, id: result.id, confirmed: true }, admin.token);
  await expectDocExists(`guestEventRegistrations/${result.id}`, false);
  expect(await getDocData(`guestEventRegistrationState/${event.id}`)).toMatchObject({ count: 0 });
});

test('guest event management rejects anonymous, member, unverified, and non-MFA privileges for every action', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const member = await createSignedInUser();
  const passwordAdmin = await createSignedInUser({ admin: true, adminMfa: false });
  const unverifiedAdmin = await createSignedInUser({ admin: true, unverified: true });
  const event = await callFunction<{ id: string }>(request, 'saveEvent', guestFixture(), admin.token);
  const payload = guestPayload(event.id);
  await callFunction(request, 'submitGuestEventRegistration', payload);
  for (const token of [undefined, member.token, unverifiedAdmin.token, passwordAdmin.token]) {
    for (const action of ['list', 'export', 'delete']) {
      await expectCallableError(request, 'manageGuestEventRegistrations', { action, eventId: event.id, id: payload.requestId, confirmed: true, admin: true, desktop_admin_mfa: true }, token, /signed in|admin|two.step/i);
    }
  }
  await expectCallableError(request, 'submitRsvp', { eventId: event.id }, member.token, /guest registration/i);
  for (const context of [testEnv.unauthenticatedContext(), testEnv.authenticatedContext(member.uid), testEnv.authenticatedContext(admin.uid, { admin: true, email_verified: true, desktop_admin_mfa: true })]) {
    for (const collection of ['guestEventRegistrations', 'guestEventRegistrationState', 'guestEventRegistrationErased']) {
      const ref = context.firestore().doc(`${collection}/${collection === 'guestEventRegistrationState' ? event.id : payload.requestId}`);
      await expect(ref.get()).rejects.toBeTruthy();
      await expect(ref.update({ status: 'registered', count: 0 })).rejects.toBeTruthy();
      await expect(ref.delete()).rejects.toBeTruthy();
    }
  }
  expect(await getDocData(`guestEventRegistrationState/${event.id}`)).toMatchObject({ count: 1 });
});

test('guest event editor rejects unsafe links, malformed schedules, and forged settings on update', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const fixture = guestFixture();
  const event = await callFunction<{ id: string }>(request, 'saveEvent', fixture, admin.token);
  for (const patch of [
    { givePulseUrl: 'javascript:alert(1)' }, { givePulseUrl: 'https://www.givepulse.com.attacker.test/event/1' },
    { givePulseUrl: 'https://www.givepulse.com/event/1?redirect=https://attacker.test' },
    { participantsNeeded: 0 }, { participantsNeeded: 1001 }, { participantsNeeded: 1.5 },
    { guestEnabled: 'true' }, { endTime: '09:00' }, { opensAt: '2099-06-16T10:00' },
    { addressNotes: '<img src=x onerror=alert(1)>' },
  ]) {
    await expectCallableError(request, 'saveEvent', { ...fixture, id: event.id, registration: { ...fixture.registration, ...patch } }, admin.token, /link|registration|participants|end time|plain.text/i);
    expect((await getDocData(`events/${event.id}`))?.registration).toEqual(fixture.registration);
  }
});

test('guest event signup bounds participant input and requires literal agreement booleans', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const event = await callFunction<{ id: string }>(request, 'saveEvent', guestFixture(), admin.token);
  const payload = guestPayload(event.id);
  for (const patch of [
    { firstName: '' }, { lastName: '' }, { firstName: 'A'.repeat(81) }, { email: 'a'.repeat(255) },
    { platformLiability: 'true' }, { apfWaiver: 1 }, { adultMinorRelease: 'true' },
    { minors: Array.from({ length: 11 }, () => payload) }, { minors: 'not-an-array' },
    { minors: [{ ...payload, firstName: '' }] }, { minors: [{ ...payload, lastName: '' }] },
    { requestId: '../private' }, { deletionToken: 'short' }, { eventId: '../private' },
  ]) await expectCallableError(request, 'submitGuestEventRegistration', { ...payload, ...patch }, undefined, /name|email|agree|minors|receipt|code|reference/i);
  expect(await collectionData('guestEventRegistrations')).toHaveLength(0);
  expect(await getDocData(`guestEventRegistrationState/${event.id}`)).toBeUndefined();
});

test('guest event signup rate limit prevents repeated requests without creating extra registrations', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const event = await callFunction<{ id: string }>(request, 'saveEvent', guestFixture(), admin.token);
  const payload = guestPayload(event.id);
  for (let attempt = 0; attempt < 15; attempt++) await callFunction(request, 'submitGuestEventRegistration', payload);
  await expectCallableError(request, 'submitGuestEventRegistration', guestPayload(event.id), undefined, /too many requests/i);
  expect(await collectionData('guestEventRegistrations')).toHaveLength(1);
  expect(await getDocData(`guestEventRegistrationState/${event.id}`)).toMatchObject({ count: 1 });
  expect(JSON.stringify(await collectionData('rateLimits'))).not.toContain(payload.email);
});

test('guest event deletion is scoped, non-identifying, and safe during concurrent event removal', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const event = await callFunction<{ id: string }>(request, 'saveEvent', guestFixture(), admin.token);
  const other = await callFunction<{ id: string }>(request, 'saveEvent', guestFixture(), admin.token);
  const payload = guestPayload(event.id);
  await callFunction(request, 'submitGuestEventRegistration', payload);
  await expectCallableError(request, 'manageGuestEventRegistrations', { action: 'delete', eventId: other.id, id: payload.requestId, confirmed: true }, admin.token, /does not belong/i);
  const wrong = await callFunction(request, 'requestGuestEventDeletion', { id: payload.requestId, deletionToken: '0'.repeat(64), confirmed: true });
  const missing = await callFunction(request, 'requestGuestEventDeletion', { id: '0'.repeat(32), deletionToken: '0'.repeat(64), confirmed: true });
  expect(wrong).toEqual(missing);
  expect((await getDocData(`guestEventRegistrations/${payload.requestId}`))?.status).toBe('registered');
  const outcomes = await Promise.allSettled([
    callFunction(request, 'deleteEvent', { id: event.id }, admin.token),
    ...Array.from({ length: 4 }, () => callFunction(request, 'submitGuestEventRegistration', guestPayload(event.id))),
  ]);
  expect(outcomes[0].status).toBe('fulfilled');
  expect(await collectionData('guestEventRegistrations')).toHaveLength(0);
  expect(await getDocData(`guestEventRegistrationState/${event.id}`)).toMatchObject({ count: 0, closed: true });
  await expectDocExists(`events/${event.id}`, false);
});

test('guest event administrator edits registration, exports a family, and completes a deletion request in the UI', async ({ request, page }) => {
  const admin = await createSignedInUser({ admin: true });
  const event = await callFunction<{ id: string }>(request, 'saveEvent', guestFixture(), admin.token);
  await page.goto('/admin/events');
  await signInThroughUi(page, admin);
  await page.goto('/admin/events');
  await page.getByRole('button', { name: 'Edit Guest creek cleanup', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Event details' });
  await editor.getByLabel('GivePulse event link (optional)').fill('https://www.givepulse.com/event/171043-reviewed');
  await editor.getByLabel('Participants needed', { exact: true }).fill('12');
  await editor.getByRole('button', { name: 'Save Event', exact: true }).click();
  await expect.poll(async () => (await getDocData(`events/${event.id}`))?.registration.givePulseUrl).toBe('https://www.givepulse.com/event/171043-reviewed');
  await expect(editor).toBeHidden();
  const payload = { ...guestPayload(event.id), minors: [{ firstName: 'Young', lastName: 'Neighbor', email: 'guardian@example.test', platformLiability: true, apfWaiver: true, adultMinorRelease: true }] };
  await callFunction(request, 'submitGuestEventRegistration', payload);
  await page.getByRole('button', { name: 'Guest registrations', exact: true }).click();
  const roster = page.getByRole('region', { name: 'Guest registrations' });
  await expect(roster).toContainText('2 registered · 0 deletion requests');
  await expect(roster).toContainText('Young Neighbor (minor)');
  const downloadPending = page.waitForEvent('download');
  await roster.getByRole('button', { name: 'Export registrations CSV' }).click();
  const csv = readFileSync((await (await downloadPending).path())!, 'utf8');
  expect(csv).toContain('Young');
  expect(csv).toContain('guardian@example.test');
  expect(csv).not.toContain(payload.deletionToken);
  await callFunction(request, 'requestGuestEventDeletion', { id: payload.requestId, deletionToken: payload.deletionToken, confirmed: true });
  await roster.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(roster).toContainText('0 registered · 1 deletion request');
  await roster.getByRole('checkbox', { name: 'Show deletion requests only' }).check();
  await expect(roster.getByRole('button', { name: 'Export registrations CSV' })).toBeDisabled();
  await roster.getByRole('button', { name: 'Delete registration for Jane Neighbor' }).click();
  await expect(roster.getByRole('button', { name: 'Confirm deletion' })).toBeDisabled();
  await roster.getByRole('checkbox', { name: /I reviewed any exported/ }).check();
  await roster.getByRole('button', { name: 'Confirm deletion' }).click();
  await expect(roster.getByRole('status')).toHaveText('No deletion requests to review.');
  await expectDocExists(`guestEventRegistrations/${payload.requestId}`, false);
  expect(await getDocData(`guestEventRegistrationState/${event.id}`)).toMatchObject({ count: 0 });
});


test('guest event roster recovers from load, export, and deletion failures without losing records', async ({ request, page }) => {
  const admin = await createSignedInUser({ admin: true });
  const event = await callFunction<{ id: string }>(request, 'saveEvent', guestFixture(), admin.token);
  const payload = guestPayload(event.id);
  await callFunction(request, 'submitGuestEventRegistration', payload);
  await page.goto('/admin/events');
  await signInThroughUi(page, admin);
  await page.goto('/admin/events');
  await failCallableOnce(page, 'manageGuestEventRegistrations', 'list');
  await page.getByRole('button', { name: 'Guest registrations', exact: true }).click();
  const roster = page.getByRole('region', { name: 'Guest registrations' });
  await expect(roster.getByRole('alert')).toBeVisible();
  await expect(roster.getByText('No guest registrations yet.')).toHaveCount(0);
  await roster.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(roster).toContainText('1 registered');
  await failCallableOnce(page, 'manageGuestEventRegistrations', 'export');
  await roster.getByRole('button', { name: 'Export registrations CSV' }).click();
  await expect(roster.getByRole('alert')).toBeVisible();
  const download = page.waitForEvent('download');
  await roster.getByRole('button', { name: 'Export registrations CSV' }).click();
  expect(readFileSync((await (await download).path())!, 'utf8')).toContain('Jane');
  await roster.getByRole('button', { name: 'Delete registration for Jane Neighbor' }).click();
  await roster.getByRole('button', { name: 'Keep registration' }).click();
  await expectDocExists(`guestEventRegistrations/${payload.requestId}`, true);
  await roster.getByRole('button', { name: 'Delete registration for Jane Neighbor' }).click();
  await roster.getByRole('checkbox', { name: /I reviewed any exported/ }).check();
  await failCallableOnce(page, 'manageGuestEventRegistrations', 'delete');
  await roster.getByRole('button', { name: 'Confirm deletion' }).click();
  await expect(roster.getByRole('alert')).toBeVisible();
  await expectDocExists(`guestEventRegistrations/${payload.requestId}`, true);
  await roster.getByRole('button', { name: 'Confirm deletion' }).click();
  await expect(roster.getByRole('status')).toHaveText('No guest registrations yet.');
  await expectDocExists(`guestEventRegistrations/${payload.requestId}`, false);
  expect(await getDocData(`guestEventRegistrationState/${event.id}`)).toMatchObject({ count: 0 });
});

test('guest event editor preserves a failed draft, creates once, and reports deletion failures', async ({ page }) => {
  const admin = await createSignedInUser({ admin: true });
  await page.goto('/admin/events');
  await signInThroughUi(page, admin);
  await page.goto('/admin/events');
  await page.getByRole('button', { name: 'New Event', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Event details' });
  await editor.getByLabel('Title', { exact: true }).fill('New guest event');
  await editor.getByLabel('Location', { exact: true }).fill('Tillery Fields');
  await editor.getByLabel('Start date', { exact: true }).fill('2099-06-15');
  await editor.getByLabel('Start time (Central)', { exact: true }).fill('10:00');
  await editor.getByLabel('End time (same date)', { exact: true }).fill('09:00');
  await editor.getByRole('button', { name: 'Save Event', exact: true }).click();
  await expect(editor.getByRole('alert')).toContainText('after start');
  expect(await collectionData('events')).toHaveLength(0);
  await editor.getByLabel('End time (same date)', { exact: true }).fill('12:00');
  await failCallableOnce(page, 'saveEvent');
  await editor.getByRole('button', { name: 'Save Event', exact: true }).click();
  await expect(editor.getByRole('alert')).toContainText('Could not save event');
  await expect(editor.getByLabel('Title', { exact: true })).toHaveValue('New guest event');
  expect(await collectionData('events')).toHaveLength(0);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let attempts = 0;
  await page.route('**/saveEvent', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    attempts++;
    await gate;
    await route.continue();
  });
  await editor.getByRole('button', { name: 'Save Event', exact: true }).click();
  await expect(editor.getByRole('button', { name: 'Saving event…' })).toBeDisabled();
  await editor.locator('form').first().evaluate((element: HTMLFormElement) => element.requestSubmit());
  release();
  await expect(editor.getByRole('status').filter({ hasText: 'Event created' })).toBeVisible();
  expect(attempts).toBe(1);
  const events = await collectionData('events');
  expect(events).toHaveLength(1);
  expect(events[0].registration).toMatchObject({ guestEnabled: true, endTime: '12:00' });
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await failCallableOnce(page, 'deleteEvent');
  await page.getByRole('button', { name: 'Delete New guest event', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not delete event' })).toBeVisible();
  expect(await collectionData('events')).toHaveLength(1);
  await page.getByRole('button', { name: 'Delete New guest event', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Delete New guest event', exact: true })).toHaveCount(0);
  await expect.poll(async () => (await collectionData('events')).length).toBe(0);
});

test('guest event image manager retries upload, caption, cover, and removal failures', async ({ request, page }) => {
  const admin = await createSignedInUser({ admin: true });
  const event = await callFunction<{ id: string }>(request, 'saveEvent', guestFixture(), admin.token);
  await page.goto('/admin/events');
  await signInThroughUi(page, admin);
  await page.goto('/admin/events');
  await page.getByRole('button', { name: 'Images', exact: true }).click();
  const manager = page.getByRole('region', { name: 'Images for Guest creek cleanup' });
  const picker = manager.getByLabel(/Add an image/);
  await picker.setInputFiles({ name: 'bad.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
  await expect(manager.getByRole('alert')).toBeVisible();
  await expect(manager.getByRole('button', { name: 'Upload image', exact: true })).toBeDisabled();
  await picker.setInputFiles(path.join(repoRoot, 'app/public/icons/icon-512.png'));
  await manager.getByLabel('Caption (optional)', { exact: true }).fill('First image');
  await failCallableOnce(page, 'createEventImageUploadTicket');
  await manager.getByRole('button', { name: 'Upload image', exact: true }).click();
  await expect(manager.getByRole('alert')).toBeVisible();
  await manager.getByRole('button', { name: 'Upload image', exact: true }).click();
  await expect(manager.getByRole('img', { name: 'First image', exact: true })).toBeVisible();
  await expect.poll(async () => (await getDocData(`events/${event.id}`))?.images?.length).toBe(1);
  await picker.setInputFiles(path.join(repoRoot, 'app/public/icons/icon-192.png'));
  await manager.getByLabel('Caption (optional)', { exact: true }).fill('Second image');
  await manager.getByRole('button', { name: 'Upload image', exact: true }).click();
  await expect(manager.getByRole('img', { name: 'Second image', exact: true })).toBeVisible();
  const second = manager.getByRole('listitem').filter({ has: page.getByRole('img', { name: 'Second image', exact: true }) });
  await second.getByLabel('Caption', { exact: true }).fill('Updated image');
  await failCallableOnce(page, 'updateEventImage');
  await second.getByRole('button', { name: 'Save caption' }).click();
  await expect(manager.getByRole('alert')).toBeVisible();
  await second.getByRole('button', { name: 'Save caption' }).click();
  const updated = manager.getByRole('listitem').filter({ has: page.getByRole('img', { name: 'Updated image', exact: true }) });
  await expect(updated).toBeVisible();
  await failCallableOnce(page, 'updateEventImage');
  await updated.getByRole('button', { name: 'Make cover' }).click();
  await expect(manager.getByRole('alert')).toBeVisible();
  await updated.getByRole('button', { name: 'Make cover' }).click();
  await expect(updated.getByRole('button', { name: 'Cover', exact: true })).toBeDisabled();
  const saved = await getDocData(`events/${event.id}`);
  expect(saved?.images.find(image => image.id === saved.coverImageId).caption).toBe('Updated image');
  await failCallableOnce(page, 'deleteEventImage');
  await updated.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(manager.getByRole('alert')).toBeVisible();
  await updated.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(manager.getByRole('img', { name: 'Updated image', exact: true })).toHaveCount(0);
  const remaining = await getDocData(`events/${event.id}`);
  expect(remaining?.images).toHaveLength(1);
  expect(remaining?.coverImageId).toBe(remaining?.images[0].id);
});

test('guest event deletion retry after a lost response never decrements capacity twice', async ({ request, page }) => {
  const admin = await createSignedInUser({ admin: true });
  const event = await callFunction<{ id: string }>(request, 'saveEvent', guestFixture(), admin.token);
  const first = guestPayload(event.id), second = guestPayload(event.id);
  await callFunction(request, 'submitGuestEventRegistration', first);
  await callFunction(request, 'submitGuestEventRegistration', { ...second, firstName: 'Other' });
  await page.goto('/admin/events');
  await signInThroughUi(page, admin);
  await page.goto('/admin/events');
  await page.getByRole('button', { name: 'Guest registrations', exact: true }).click();
  const roster = page.getByRole('region', { name: 'Guest registrations' });
  await expect(roster).toContainText('2 registered');
  let interrupted = false;
  await page.route('**/manageGuestEventRegistrations', async route => {
    if (route.request().method() !== 'POST' || route.request().postDataJSON().data.action !== 'delete' || interrupted) return route.continue();
    interrupted = true;
    expect((await route.fetch()).ok()).toBe(true);
    await route.abort('failed');
  });
  await roster.getByRole('button', { name: 'Delete registration for Jane Neighbor' }).click();
  await roster.getByRole('checkbox', { name: /I reviewed any exported/ }).check();
  await roster.getByRole('button', { name: 'Confirm deletion' }).click();
  await expect(roster.getByRole('alert')).toBeVisible();
  await expectDocExists(`guestEventRegistrations/${first.requestId}`, false);
  await roster.getByRole('button', { name: 'Confirm deletion' }).click();
  await expect(roster).toContainText('1 registered');
  expect(await getDocData(`guestEventRegistrationState/${event.id}`)).toMatchObject({ count: 1 });
  await expectDocExists(`guestEventRegistrations/${second.requestId}`, true);
});


test('guest event stores the maximum family with server-owned consent dates and formula-safe exports', async ({ request }) => {
  const admin = await createSignedInUser({ admin: true });
  const event = await callFunction<{ id: string }>(request, 'saveEvent', guestFixture(), admin.token);
  const minor = { firstName: 'Young', lastName: 'Neighbor', email: '+guardian@example.test', platformLiability: true, apfWaiver: true, adultMinorRelease: true, acceptedAt: '1900-01-01', admin: true };
  const payload = { ...guestPayload(event.id), firstName: '  Zoë  ', email: '+guardian@example.test', minors: Array.from({ length: 10 }, () => minor), consent: { acceptedAt: '1900-01-01' }, submittedAt: '1900-01-01' };
  const before = Date.now();
  await callFunction(request, 'submitGuestEventRegistration', payload);
  const saved = (await getDocData(`guestEventRegistrations/${payload.requestId}`))!;
  expect(saved.firstName).toBe('Zoë');
  expect(saved.participantCount).toBe(11);
  expect(saved.minors).toHaveLength(10);
  for (const participant of saved.minors) {
    expect(Object.keys(participant).sort()).toEqual(['adultMinorRelease', 'apfWaiver', 'email', 'firstName', 'lastName', 'platformLiability']);
    expect(participant).toMatchObject({ platformLiability: true, apfWaiver: true, adultMinorRelease: true });
  }
  expect(saved.consent.acceptedAt).toBe(saved.submittedAt);
  expect(Date.parse(saved.submittedAt)).toBeGreaterThanOrEqual(before);
  expect(Date.parse(saved.submittedAt)).toBeLessThanOrEqual(Date.now());
  expect(saved.consent.apfWaiverSha256).toBe(APF_WAIVER_SHA256);
  const csv = await callFunction<{ csv: string; count: number }>(request, 'manageGuestEventRegistrations', { action: 'export', eventId: event.id }, admin.token);
  expect(csv.count).toBe(11);
  expect(csv.csv).toContain('"\'+guardian@example.test"');
  expect(csv.csv).not.toContain(payload.deletionToken);
  await expectCallableError(request, 'submitGuestEventRegistration', { ...payload, requestId: guestPayload(event.id).requestId, minors: [...payload.minors, minor] }, undefined, /10 minors/i);
  expect(await getDocData(`guestEventRegistrationState/${event.id}`)).toMatchObject({ count: 11 });
});
