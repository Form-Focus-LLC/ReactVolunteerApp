import '@testing-library/jest-dom';
import { vi, afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

afterEach(() => { cleanup(); vi.clearAllMocks(); });

// jsdom doesn't implement these; Leaflet/maps touch them.
global.ResizeObserver = class { observe(){} unobserve(){} disconnect(){} };
if (!window.matchMedia) {
  window.matchMedia = () => ({ matches: false, addListener(){}, removeListener(){}, addEventListener(){}, removeEventListener(){} });
}