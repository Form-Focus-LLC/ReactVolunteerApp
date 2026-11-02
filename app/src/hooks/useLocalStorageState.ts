// hooks/useLocalStorageState.js
import { useState, useEffect } from 'react';
import { logError } from '../utils/logError';

export function useLocalStorageState(key, initial) {
  const [value, setValue] = useState(() => {
    try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : initial; }
    catch (e) { logError(e, `load-${key}`, { source: 'app/src/hooks/useLocalStorageState.ts' }); return initial; }
  });
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch (e) { logError(e, `save-${key}`, { source: 'app/src/hooks/useLocalStorageState.ts' }); }
  }, [key, value]);
  return [value, setValue];
}