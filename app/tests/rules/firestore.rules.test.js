// tests/rules/firestore.rules.test.js
import { describe, it, beforeAll, afterAll, expect } from 'vitest';
import {
  initializeTestEnvironment, assertFails, assertSucceeds,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import { readFileSync } from 'fs';

let env;
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-watershed',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());

const admin = () => env.authenticatedContext('admin1', { admin: true }).firestore();
const user  = () => env.authenticatedContext('user1').firestore();
const other = () => env.authenticatedContext('user2').firestore();
const anon  = () => env.unauthenticatedContext().firestore();

describe('siteContent/main', () => {
  it('is world-readable', async () => {
    await assertSucceeds(getDoc(doc(anon(), 'siteContent/main')));
  });
  it('CANNOT be written by a normal user', async () => {
    await assertFails(setDoc(doc(user(), 'siteContent/main'), { mission: 'hacked' }));
  });
  it('CANNOT be written by an anonymous visitor', async () => {
    await assertFails(setDoc(doc(anon(), 'siteContent/main'), { mission: 'hacked' }));
  });
  it('CAN be written by an admin', async () => {
    await assertSucceeds(setDoc(doc(admin(), 'siteContent/main'), { mission: 'ok', goals: '', about: {} }));
  });
});

describe('rsvps', () => {
  it('a user can create their own RSVP', async () => {
    await assertSucceeds(setDoc(doc(user(), 'rsvps/r1'), { userId: 'user1', eventId: 'e1', name: 'A', email: 'a@b.com' }));
  });
  it('a user CANNOT create an RSVP impersonating someone else', async () => {
    await assertFails(setDoc(doc(user(), 'rsvps/r2'), { userId: 'user2', eventId: 'e1' }));
  });
  it('a user CANNOT delete another user\'s RSVP', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'rsvps/r3'), { userId: 'user1', eventId: 'e1' });
    });
    await assertFails(deleteDoc(doc(other(), 'rsvps/r3')));
  });
});

describe('forumPosts', () => {
  it('anyone signed-in can create a post, but not forge authorId', async () => {
    await assertFails(setDoc(doc(user(), 'forumPosts/p1'), { authorId: 'user2', title: 'x' }));
  });
  it('a normal user CANNOT approve a post (status flip)', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'forumPosts/p2'), { authorId: 'user1', status: 'pending' });
    });
    await assertFails(updateDoc(doc(user(), 'forumPosts/p2'), { status: 'approved' }));
    await assertSucceeds(updateDoc(doc(admin(), 'forumPosts/p2'), { status: 'approved' }));
  });
});