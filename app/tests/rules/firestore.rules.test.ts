// tests/rules/firestore.rules.test.js
import { describe, it, beforeAll, afterAll } from 'vitest';
import {
  initializeTestEnvironment, assertFails, assertSucceeds,
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';

let env;
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-watershed',
    firestore: { rules: readFileSync(new URL('../../../firebase_rules/firestore.rules', import.meta.url), 'utf8') },
  });
});
afterAll(() => env.cleanup());

const admin = () => env.authenticatedContext('admin1', { admin: true }).firestore();
const user  = () => env.authenticatedContext('user1').firestore();
const other = () => env.authenticatedContext('user2').firestore();
const anon  = () => env.unauthenticatedContext().firestore();

describe('public create endpoints', () => {
  it('allows a bounded anonymous volunteer signup', async () => {
    await assertSucceeds(anon().doc('volunteers/v1').set({
      name: 'Jane Walker',
      email: 'jane@example.com',
      phone: '555-0100',
      joinDate: new Date(),
    }));
  });

  it('rejects volunteer signups with unexpected fields or invalid lengths', async () => {
    await assertFails(anon().doc('volunteers/v2').set({
      name: 'Jane Walker',
      email: 'jane@example.com',
      phone: '555-0100',
      joinDate: new Date(),
      role: 'admin',
    }));
    await assertFails(anon().doc('volunteers/v3').set({
      name: 'a'.repeat(81),
      email: 'jane@example.com',
      phone: '555-0100',
      joinDate: new Date(),
    }));
  });

  it('allows only a bounded email and timestamp for mailing list signup', async () => {
    await assertSucceeds(anon().doc('mailingList/m1').set({
      email: 'trail@example.com',
      addedAt: new Date(),
    }));
    await assertFails(anon().doc('mailingList/m2').set({
      email: 'not-an-email',
      addedAt: new Date(),
    }));
    await assertFails(anon().doc('mailingList/m3').set({
      email: 'trail@example.com',
      addedAt: new Date(),
      source: 'form',
    }));
  });

  it('allows bounded client error logs but rejects arbitrary payloads', async () => {
    await assertSucceeds(anon().doc('errorLogs/e1').set({
      context: 'DocumentViewer-load',
      message: 'Could not load this document.',
      stack: '',
      url: 'https://example.com/documents',
      userAgent: 'Vitest',
      uid: null,
      extra: { docId: 'doc-1' },
      createdAt: new Date(),
    }));
    await assertFails(anon().doc('errorLogs/e2').set({
      context: 'DocumentViewer-load',
      message: 'x'.repeat(1001),
      stack: '',
      url: 'https://example.com/documents',
      userAgent: 'Vitest',
      uid: null,
      extra: {},
      createdAt: new Date(),
    }));
    await assertFails(anon().doc('errorLogs/e3').set({
      context: 'DocumentViewer-load',
      message: 'Could not load this document.',
      stack: '',
      url: 'https://example.com/documents',
      userAgent: 'Vitest',
      uid: null,
      extra: {},
      createdAt: new Date(),
      arbitrary: true,
    }));
  });
});

describe('siteContent/main', () => {
  it('is world-readable', async () => {
    await assertSucceeds(anon().doc('siteContent/main').get());
  });
  it('CANNOT be written by a normal user', async () => {
    await assertFails(user().doc('siteContent/main').set({ mission: 'hacked' }));
  });
  it('CANNOT be written by an anonymous visitor', async () => {
    await assertFails(anon().doc('siteContent/main').set({ mission: 'hacked' }));
  });
  it('CAN be written by an admin', async () => {
    await assertSucceeds(admin().doc('siteContent/main').set({ mission: 'ok', goals: '', about: {} }));
  });
});

describe('rsvps', () => {
  it('a user can create their own RSVP', async () => {
    await assertSucceeds(user().doc('rsvps/r1').set({ userId: 'user1', eventId: 'e1', name: 'A', email: 'a@b.com' }));
  });
  it('a user CANNOT create an RSVP impersonating someone else', async () => {
    await assertFails(user().doc('rsvps/r2').set({ userId: 'user2', eventId: 'e1' }));
  });
  it('a user CANNOT delete another user\'s RSVP', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('rsvps/r3').set({ userId: 'user1', eventId: 'e1' });
    });
    await assertFails(other().doc('rsvps/r3').delete());
  });
});

describe('users', () => {
  it('a user can create their own profile with a user name', async () => {
    await assertSucceeds(user().doc('users/user1').set({
      name: 'Jane Walker',
      userName: 'jane-walker',
      email: 'jane@example.com',
      joinDate: new Date(),
      role: 'user',
      votes: {},
      moderated: false,
    }));
  });

  it('a user can update their own profile name and user name', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('users/user1').set({
        name: 'Jane Walker',
        userName: 'jane-walker',
        email: 'jane@example.com',
        joinDate: new Date(),
        role: 'user',
        votes: {},
        moderated: false,
      });
    });

    await assertSucceeds(user().doc('users/user1').update({ name: 'Jane W.', userName: 'jane-w' }));
    await assertFails(user().doc('users/user1').update({ userName: 'jw' }));
  });
});

describe('forumPosts', () => {
  it('anyone signed-in can create a post, but not forge authorId', async () => {
    await assertFails(user().doc('forumPosts/p1').set({ authorId: 'user2', title: 'x' }));
  });
  it('a normal user CANNOT approve a post (status flip)', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('forumPosts/p2').set({ authorId: 'user1', status: 'pending' });
    });
    await assertFails(user().doc('forumPosts/p2').update({ status: 'approved' }));
    await assertSucceeds(admin().doc('forumPosts/p2').update({ status: 'approved' }));
  });

  it('allows replies that include the author user name', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('forumPosts/p3').set({ authorId: 'user2', status: 'approved', replies: [] });
    });

    await assertSucceeds(user().doc('forumPosts/p3').update({
      replies: [{
        id: 'r1',
        author: 'Jane Walker',
        authorUserName: 'jane-walker',
        authorId: 'user1',
        text: 'I can bring bags.',
        date: 'today',
        flagged: false,
        upvotes: 0,
        downvotes: 0,
      }],
    }));
  });

  it('allows an author to anonymize their own post', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('forumPosts/p4').set({
        author: 'Jane Walker',
        authorUserName: 'jane-walker',
        authorId: 'user1',
        status: 'approved',
        replies: [],
      });
    });

    await assertSucceeds(user().doc('forumPosts/p4').update({
      author: '[Deleted User]',
      authorId: 'deleted',
      authorUserName: 'deleted-user',
    }));
  });
});
