// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
const h = vi.hoisted(() => ({ ctx: {} as any }));
vi.mock('@runtime/app-context', () => ({ useApp: () => h.ctx }));
import AppLink from '@app/components/shared/AppLink';
beforeEach(() => { h.ctx = {}; });
afterEach(cleanup);
it('uses the desktop runtime and resolves public links for the system browser', () => {
  h.ctx.resolveAppHref = (to: string) => new URL(to, 'https://tillerystreettrail-dev.web.app').href;
  render(<AppLink to="/events/cleanup">Cleanup</AppLink>);
  const link = screen.getByRole('link', { name: 'Cleanup' });
  expect(link.getAttribute('href')).toBe('https://tillerystreettrail-dev.web.app/events/cleanup');
  expect(link.getAttribute('target')).toBe('_blank');
  expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  const click = new MouseEvent('click', { bubbles: true, cancelable: true });
  link.dispatchEvent(click);
  expect(click.defaultPrevented).toBe(false);
});
it('preserves website client-side navigation and modifier clicks', () => {
  h.ctx.navigate = vi.fn();
  render(<AppLink to="/events/cleanup">Cleanup</AppLink>);
  const link = screen.getByRole('link', { name: 'Cleanup' });
  fireEvent.click(link);
  expect(h.ctx.navigate).toHaveBeenCalledExactlyOnceWith('/events/cleanup');
  fireEvent.click(link, { ctrlKey: true });
  expect(h.ctx.navigate).toHaveBeenCalledTimes(1);
});
