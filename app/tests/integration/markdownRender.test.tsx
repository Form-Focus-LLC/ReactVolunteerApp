// tests/integration/markdownRender.test.jsx
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
vi.mock('../../src/components/shared/AppLink', () => ({
  default: ({ to, ...props }: { to: string }) => <a href={to} {...props} />,
}));
import Markdown from '../../src/components/shared/Markdown';

describe('<Markdown> output safety', () => {
  it('does not create a <script> element from injected text', () => {
    const { container } = render(<Markdown>{'**ok** <script>alert(1)</script>'}</Markdown>);
    expect(container.querySelector('script')).toBeNull();
  });
  it('renders emphasis as real markup', () => {
    const { container } = render(<Markdown>{'**bold**'}</Markdown>);
    expect(container.querySelector('strong')).not.toBeNull();
  });
  it('gives bullet and numbered lists explicit markers and indentation', () => {
    const { container } = render(<Markdown>{'- First goal\n  1. Nested step\n  2. Next step\n- Second goal\n\n3. Third step'}</Markdown>);
    expect(container.querySelector('ul')).toHaveClass('list-disc', 'list-outside', 'ps-6');
    for (const list of container.querySelectorAll('ol')) {
      expect(list).toHaveClass('list-decimal', 'list-outside', 'ps-6');
    }
    expect(container.querySelector('ul ol')).not.toBeNull();
    expect(container.querySelector('ol[start="3"]')).not.toBeNull();
    for (const item of container.querySelectorAll('li')) expect(item).toHaveClass('my-1');
  });
  it('forces external links to rel=noopener', () => {
    const { container } = render(<Markdown>{'[x](https://example.com)'}</Markdown>);
    const a = container.querySelector('a');
    expect(a.getAttribute('rel')).toContain('noopener');
  });
});
