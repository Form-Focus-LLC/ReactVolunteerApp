import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import AppLink from './AppLink';

export default function Markdown({ children, className = '' }) {
  return (
    <div className={`prose prose-sm max-w-none prose-headings:text-gray-800 prose-a:text-teal-600 prose-strong:text-gray-800 ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          // Tailwind resets native markers; do not rely on the optional prose plugin.
          ul: ({ children, className = '' }) => <ul className={`list-disc list-outside ps-6 ${className}`}>{children}</ul>,
          ol: ({ children, start }) => <ol start={start} className="list-decimal list-outside ps-6">{children}</ol>,
          li: ({ children, className = '' }) => <li className={`my-1 ${className}`}>{children}</li>,
          a: ({ href = '', ...props }) => href.startsWith('/')
            ? <AppLink {...props} to={href} />
            : <a {...props} href={href} target="_blank" rel="noopener noreferrer" />,
        }}
      >
        {children || ''}
      </ReactMarkdown>
    </div>
  );
}
