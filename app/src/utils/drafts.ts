// Unsent work (poll selections, admin replies) is kept in sessionStorage so a
// data refresh, remount, sign-in, or reload does not throw it away. Drafts are
// tab-scoped and cleared on sign-out so a shared browser does not hand one
// person's drafts to the next.

const PREFIX = 'watershed:draft:';

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function readDraft<T>(key: string): T | null {
  try {
    const raw = storage()?.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeDraft(key: string, value: unknown): void {
  try {
    storage()?.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Quota exceeded / blocked storage: the draft still lives in component state.
  }
}

export function clearDraft(key: string): void {
  try {
    storage()?.removeItem(PREFIX + key);
  } catch {
    // Ignore blocked storage.
  }
}

export function clearAllDrafts(): void {
  const store = storage();
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key?.startsWith(PREFIX)) keys.push(key);
    }
    keys.forEach(key => store.removeItem(key));
  } catch {
    // Ignore blocked storage.
  }
}
