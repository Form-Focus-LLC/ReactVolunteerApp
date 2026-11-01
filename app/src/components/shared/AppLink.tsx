import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import { useApp } from '@runtime/app-context';

type AppLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  to: string;
};

export default function AppLink({ to, onClick, target, ...props }: AppLinkProps) {
  const { navigate, resolveAppHref } = useApp();
  const href = resolveAppHref ? resolveAppHref(to) : to;
  const linkTarget = target || (typeof navigate !== 'function' ? '_blank' : undefined);

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (
      event.defaultPrevented
      || typeof navigate !== 'function'
      || event.button !== 0
      || event.metaKey
      || event.ctrlKey
      || event.shiftKey
      || event.altKey
      || (linkTarget && linkTarget !== '_self')
    ) return;

    event.preventDefault();
    navigate(to);
  };

  return <a {...props} href={href} target={linkTarget} rel={props.rel || (linkTarget === '_blank' ? 'noopener noreferrer' : undefined)} onClick={handleClick} />;
}
