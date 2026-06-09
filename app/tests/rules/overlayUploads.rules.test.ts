import { describe, it, beforeAll, afterAll } from 'vitest';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const PROJECT_ID = 'demo-watershed';
const rules = readFileSync(resolve(__dirname, '../../../firebase_rules/firestore.rules'), 'utf8');

let testEnv;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules, host: '127.0.0.1', port: 8080 },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

function adminDb() {
  return testEnv.authenticatedContext('admin1', { admin: true }).firestore();
}
function userDb() {
  return testEnv.authenticatedContext('user1', {}).firestore();
}
function anonDb() {
  return testEnv.unauthenticatedContext().firestore();
}

describe('overlayUploads rules', () => {
  it('allows admin to create an upload', async () => {
    const db = adminDb();
    await assertSucceeds(
      db.collection('overlayUploads').add({ name: 'Test', status: 'pending', geojson: '{}', featureCount: 1, uploadedBy: 'admin1', uploadedByEmail: 'a@b.com', uploadedAt: new Date(), color: '#fff', description: '' })
    );
  });

  it('denies non-admin user from creating an upload', async () => {
    const db = userDb();
    await assertFails(
      db.collection('overlayUploads').add({ name: 'Test', status: 'pending', geojson: '{}', featureCount: 1, uploadedBy: 'user1', uploadedByEmail: 'u@b.com', uploadedAt: new Date(), color: '#fff', description: '' })
    );
  });

  it('denies anonymous from creating an upload', async () => {
    const db = anonDb();
    await assertFails(
      db.collection('overlayUploads').add({ name: 'Test', status: 'pending', geojson: '{}', featureCount: 1, uploadedBy: '', uploadedByEmail: '', uploadedAt: new Date(), color: '#fff', description: '' })
    );
  });

  it('allows admin to read uploads', async () => {
    // Seed a doc with the test admin context first.
    const adb = adminDb();
    const ref = adb.doc('overlayUploads/readtest');
    await ref.set({ name: 'R', status: 'pending', geojson: '{}', featureCount: 0, uploadedBy: 'admin1', uploadedByEmail: '', uploadedAt: new Date(), color: '#000', description: '' });
    await assertSucceeds(adminDb().doc('overlayUploads/readtest').get());
  });

  it('denies non-admin from reading uploads', async () => {
    await assertFails(userDb().doc('overlayUploads/readtest').get());
  });

  it('allows admin to update upload status', async () => {
    const adb = adminDb();
    const ref = adb.doc('overlayUploads/updatetest');
    await ref.set({ name: 'U', status: 'pending', geojson: '{}', featureCount: 0, uploadedBy: 'admin1', uploadedByEmail: '', uploadedAt: new Date(), color: '#000', description: '' });
    await assertSucceeds(adminDb().doc('overlayUploads/updatetest').update({ status: 'approved' }));
  });

  it('allows admin to delete upload', async () => {
    const adb = adminDb();
    const ref = adb.doc('overlayUploads/deltest');
    await ref.set({ name: 'D', status: 'rejected', geojson: '{}', featureCount: 0, uploadedBy: 'admin1', uploadedByEmail: '', uploadedAt: new Date(), color: '#000', description: '' });
    await assertSucceeds(adminDb().doc('overlayUploads/deltest').delete());
  });

  it('denies non-admin from deleting upload', async () => {
    await assertFails(userDb().doc('overlayUploads/deltest').delete());
  });
});
