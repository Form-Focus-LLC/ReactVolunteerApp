import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export default function Markdown({ children, className = '' }) {
  return (
    <div className={`prose prose-sm max-w-none prose-headings:text-gray-800 prose-a:text-teal-600 prose-strong:text-gray-800 ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{ a: (props) => <a {...props} target="_blank" rel="noopener noreferrer" /> }}
      >
        {children || ''}
      </ReactMarkdown>
    </div>
  );
}