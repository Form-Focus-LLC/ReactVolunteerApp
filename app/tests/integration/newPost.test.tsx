// tests/integration/newPost.test.js
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Mock the Firestore surface the provider uses.
const addDoc = vi.hoisted(() => vi.fn(() => Promise.resolve({ id: 'new' })));
vi.mock('firebase/firestore', async (orig) => ({
  ...(await orig()),
  addDoc,
  collection: vi.fn(() => ({})),
  doc: vi.fn(() => ({})),
  updateDoc: vi.fn(() => Promise.resolve()),
  onSnapshot: vi.fn(() => () => {}),       // listeners are no-ops in this test
  serverTimestamp: vi.fn(() => 'ts'),
  query: vi.fn(() => ({})),
  orderBy: vi.fn(), where: vi.fn(), getDoc: vi.fn(() => Promise.resolve({ exists: () => false })),
  increment: vi.fn(),
}));
vi.mock('firebase/auth', () => ({
  onAuthStateChanged: vi.fn(() => () => {}),
  signOut: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  updateProfile: vi.fn(() => Promise.resolve()),
  sendPasswordResetEmail: vi.fn(() => Promise.resolve()),
  verifyBeforeUpdateEmail: vi.fn(() => Promise.resolve()),
  reauthenticateWithCredential: vi.fn(() => Promise.resolve()),
  updatePassword: vi.fn(() => Promise.resolve()),
  deleteUser: vi.fn(() => Promise.resolve()),
  EmailAuthProvider: { credential: vi.fn(() => ({})) },
}));
vi.mock('../../src/firebase', () => ({ auth: {}, db: {}, storage: {} }));
vi.mock('lucide-react', async () => {
  const React = await import('react');
  const Icon = React.forwardRef((props, ref) => React.createElement('svg', { ...props, ref }));
  return { __esModule: true, X: Icon };
});

import { AppProvider, useApp } from '../../src/context/AppContext';
import NewPostModal from '../../src/components/modals/NewPostModal';

// Tiny harness that injects a signed-in, moderated user and opens the modal.
function Harness({ moderated }) {
  const ctx = useApp();
  return (
    <>
      <button onClick={() => { ctx.setCurrentUser({ id: 'u1', name: 'Jane', email: 'j@x.com', moderated }); ctx.setShowNewPostModal(true); }}>open</button>
      {ctx.showNewPostModal && <NewPostModal />}
    </>
  );
}

beforeEach(() => addDoc.mockClear());

describe('New post submission (integration)', () => {
  it('blocks a script payload before it reaches Firestore', async () => {
    render(<AppProvider><Harness moderated={false} /></AppProvider>);
    await userEvent.click(screen.getByText('open'));
    await userEvent.type(screen.getByPlaceholderText('Title'), 'Hi');
    await userEvent.type(screen.getByPlaceholderText("What's on your mind?"), '<script>alert(1)</script>');
    await userEvent.click(screen.getByText('Submit for Review'));

    expect(await screen.findByText(/blocked/i)).toBeInTheDocument();
    expect(addDoc).not.toHaveBeenCalled();   // ← the critical assertion
  });

  it('marks a moderated user\'s clean post as pending', async () => {
    render(<AppProvider><Harness moderated={true} /></AppProvider>);
    await userEvent.click(screen.getByText('open'));
    await userEvent.type(screen.getByPlaceholderText('Title'), 'Cleanup');
    await userEvent.type(screen.getByPlaceholderText("What's on your mind?"), 'See you Saturday');
    await userEvent.click(screen.getByText('Submit for Review'));

    await waitFor(() => expect(addDoc).toHaveBeenCalled());
    expect((addDoc as any).mock.calls[0][1]).toMatchObject({ status: 'pending' });
  });

  it('auto-approves a non-moderated user\'s clean post', async () => {
    render(<AppProvider><Harness moderated={false} /></AppProvider>);
    await userEvent.click(screen.getByText('open'));
    await userEvent.type(screen.getByPlaceholderText('Title'), 'Cleanup');
    await userEvent.type(screen.getByPlaceholderText("What's on your mind?"), 'See you Saturday');
    await userEvent.click(screen.getByText('Submit for Review'));

    await waitFor(() => expect(addDoc).toHaveBeenCalled());
    expect((addDoc as any).mock.calls[0][1]).toMatchObject({ status: 'approved' });
  });
});
