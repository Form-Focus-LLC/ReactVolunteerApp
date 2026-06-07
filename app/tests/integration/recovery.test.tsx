// tests/integration/recovery.test.js
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const addDoc = vi.hoisted(() => vi.fn(() => Promise.reject(new Error('network down'))));
const logError = vi.hoisted(() => vi.fn());

vi.mock('firebase/firestore', async (orig) => ({
  ...(await orig()),
  addDoc, collection: vi.fn(() => ({})), doc: vi.fn(() => ({})),
  onSnapshot: vi.fn(() => () => {}), serverTimestamp: vi.fn(), query: vi.fn(() => ({})),
  orderBy: vi.fn(), where: vi.fn(), getDoc: vi.fn(() => Promise.resolve({ exists: () => false })),
}));
vi.mock('firebase/auth', () => ({ onAuthStateChanged: vi.fn(() => () => {}), signOut: vi.fn() }));
vi.mock('../../src/firebase', () => ({ auth: {}, db: {}, storage: {} }));
vi.mock('../../src/utils/logError', () => ({ logError }));

import { AppProvider, useApp } from '../../src/context/AppContext';

function MailHarness() {
  const { handleMailingList, mailForm, setMailForm } = useApp();
  return (
    <form onSubmit={handleMailingList}>
      <input aria-label="email" value={mailForm} onChange={e => setMailForm(e.target.value)} />
      <button>subscribe</button>
    </form>
  );
}

describe('Graceful recovery when Firestore throws', () => {
  it('logs the error and does not crash on a failed subscribe', async () => {
    render(<AppProvider><MailHarness /></AppProvider>);
    await userEvent.type(screen.getByLabelText('email'), 'a@b.com');
    await userEvent.click(screen.getByText('subscribe'));

    // It tried, it failed, it logged — and the component is still mounted.
    await vi.waitFor(() => expect(logError).toHaveBeenCalledWith(expect.any(Error), 'handleMailingList'));
    expect(screen.getByText('subscribe')).toBeInTheDocument();
  });
});
