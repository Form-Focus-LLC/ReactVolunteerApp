import { describe, it, beforeAll, afterAll } from 'vitest';
import {
  initializeTestEnvironment, assertFails, assertSucceeds,
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';

let env;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-watershed',
    storage: { rules: readFileSync(new URL('../../../firebase_rules/storage.rules', import.meta.url), 'utf8') },
  });
});

afterAll(() => env.cleanup());

const adminStorage = () => env.authenticatedContext('admin1', { admin: true }).storage();
const userStorage = () => env.authenticatedContext('user1').storage();
const otherStorage = () => env.authenticatedContext('user2').storage();
const anonStorage = () => env.unauthenticatedContext().storage();

const pdf = new Uint8Array([37, 80, 68, 70]);
const jpeg = new Uint8Array([255, 216, 255, 224]);
const text = new Uint8Array([104, 101, 108, 108, 111]);

describe('document storage rules', () => {
  it('allows users to upload their own unpublished documents', async () => {
    const ref = userStorage().ref('documents/user1/permit.pdf');
    await assertSucceeds(ref.put(pdf, {
      contentType: 'application/pdf',
      customMetadata: { published: 'false' },
    }));
  });

  it('rejects anonymous, cross-user, public, and unsupported document uploads', async () => {
    await assertFails(anonStorage().ref('documents/user1/anon.pdf').put(pdf, {
      contentType: 'application/pdf',
      customMetadata: { published: 'false' },
    }));
    await assertFails(userStorage().ref('documents/user2/wrong-user.pdf').put(pdf, {
      contentType: 'application/pdf',
      customMetadata: { published: 'false' },
    }));
    await assertFails(userStorage().ref('documents/user1/public.pdf').put(pdf, {
      contentType: 'application/pdf',
      customMetadata: { published: 'true' },
    }));
    await assertFails(userStorage().ref('documents/user1/readme.txt').put(text, {
      contentType: 'text/plain',
      customMetadata: { published: 'false' },
    }));
  });

  it('limits document reads to owners, admins, or published files', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.storage().ref('documents/user1/private.pdf').put(pdf, {
        contentType: 'application/pdf',
        customMetadata: { published: 'false' },
      });
      await ctx.storage().ref('documents/user1/public.pdf').put(pdf, {
        contentType: 'application/pdf',
        customMetadata: { published: 'true' },
      });
    });

    await assertSucceeds(userStorage().ref('documents/user1/private.pdf').getMetadata());
    await assertSucceeds(adminStorage().ref('documents/user1/private.pdf').getMetadata());
    await assertFails(otherStorage().ref('documents/user1/private.pdf').getMetadata());
    await assertSucceeds(anonStorage().ref('documents/user1/public.pdf').getMetadata());
  });

  it('allows admins to publish documents through metadata updates', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.storage().ref('documents/user1/to-publish.pdf').put(pdf, {
        contentType: 'application/pdf',
        customMetadata: { published: 'false' },
      });
    });

    await assertFails(userStorage().ref('documents/user1/to-publish.pdf').updateMetadata({
      customMetadata: { published: 'true' },
    }));
    await assertSucceeds(adminStorage().ref('documents/user1/to-publish.pdf').updateMetadata({
      customMetadata: { published: 'true' },
    }));
  });

  it('prevents owners from deleting published documents while preserving private cleanup', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.storage().ref('documents/user1/private-delete.pdf').put(pdf, {
        contentType: 'application/pdf',
        customMetadata: { published: 'false' },
      });
      await ctx.storage().ref('documents/user1/published-delete.pdf').put(pdf, {
        contentType: 'application/pdf',
        customMetadata: { published: 'true' },
      });
    });

    await assertSucceeds(userStorage().ref('documents/user1/private-delete.pdf').delete());
    await assertFails(userStorage().ref('documents/user1/published-delete.pdf').delete());
    await assertSucceeds(adminStorage().ref('documents/user1/published-delete.pdf').delete());
  });
});

describe('site content profile image storage rules', () => {
  it('allows admins to upload public profile images under the expected path', async () => {
    await assertSucceeds(adminStorage().ref('siteContent/profile_123_jane.jpg').put(jpeg, {
      contentType: 'image/jpeg',
    }));
    await assertSucceeds(anonStorage().ref('siteContent/profile_123_jane.jpg').getMetadata());
  });

  it('rejects non-admin, unexpected path, and unsupported profile image writes', async () => {
    await assertFails(userStorage().ref('siteContent/profile_123_jane.jpg').put(jpeg, {
      contentType: 'image/jpeg',
    }));
    await assertFails(adminStorage().ref('siteContent/banner_123_jane.jpg').put(jpeg, {
      contentType: 'image/jpeg',
    }));
    await assertFails(adminStorage().ref('siteContent/profile_123_jane.gif').put(text, {
      contentType: 'image/gif',
    }));
  });
});
