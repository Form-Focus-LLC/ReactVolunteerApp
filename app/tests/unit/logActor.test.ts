import { beforeEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ get: vi.fn(), doc: vi.fn() }));
vi.mock('../../../functions/src/lib/firebaseAdmin', () => ({ db: { doc: h.doc } }));
import { resolveLogActor } from '../../../functions/src/lib/logActor';
import { sanitizeLogActorName } from '../../../shared/src/adminLogs';
beforeEach(() => {
  h.get.mockReset().mockResolvedValue({ data: () => ({ userName: 'river-admin', role: 'admin' }) });
  h.doc.mockReset().mockReturnValue({ get: h.get });
});
it('uses the verified UID-linked username and verified role, independent of profile role', async () => {
  const auth = { uid: 'verified-admin', token: { admin: true, email: 'river@example.test', name: 'Old Name' } } as any;
  expect(await resolveLogActor(auth)).toEqual({ actorUid: auth.uid, actorName: '@river-admin', actorEmail: 'river@example.test', actorIsAdmin: true });
  expect(h.doc).toHaveBeenCalledWith('users/verified-admin');
  const member = await resolveLogActor({ uid: 'member', token: { admin: false } } as any);
  expect(member.actorIsAdmin).toBe(false);
});
it('snapshots a request identity and does not rename past events after profile changes', async () => {
  const auth = { uid: 'admin', token: { admin: true } } as any;
  const first = await resolveLogActor(auth);
  h.get.mockResolvedValue({ data: () => ({ userName: 'renamed-admin' }) });
  expect(await resolveLogActor(auth)).toEqual(first);
  expect((await resolveLogActor({ ...auth })).actorName).toBe('@renamed-admin');
});
it('falls back to a sanitized verified token name when the profile cannot be read', async () => {
  h.get.mockRejectedValue(new Error('database unavailable'));
  const actor = await resolveLogActor({ uid: 'admin', token: { admin: true, name: '<b>Michael</b>\n J.\u202e', email: 'michael@example.test' } } as any);
  expect(actor.actorName).toBe('Michael J.');
  expect((await resolveLogActor({ uid: 'other', token: { email: 'river@example.test' } } as any)).actorName).toBe('river');
});
it('keeps anonymous and background work unassigned and bounds control-free labels', async () => {
  expect(await resolveLogActor(undefined)).toMatchObject({ actorUid: '', actorName: '', actorIsAdmin: false });
  expect(h.doc).not.toHaveBeenCalled();
  expect(sanitizeLogActorName('<script>name</script>\n\u202ePerson admin@example.test')).toBe('name Person admin');
  expect(sanitizeLogActorName('x'.repeat(200))).toHaveLength(120);
});
it('does not delay an operation indefinitely when profile lookup stalls', async () => {
  vi.useFakeTimers();
  try {
    h.get.mockImplementation(() => new Promise(() => {}));
    const pending = resolveLogActor({ uid: 'admin', token: { name: 'Known Admin' } } as any);
    await vi.advanceTimersByTimeAsync(751);
    expect((await pending).actorName).toBe('Known Admin');
  } finally { vi.useRealTimers(); }
});
it('never treats a custom UID containing a path as another profile location', async () => {
  expect((await resolveLogActor({ uid: 'other/nested/profile', token: { name: 'Verified Admin' } } as any)).actorName).toBe('Verified Admin');
  expect(h.doc).not.toHaveBeenCalled();
});
