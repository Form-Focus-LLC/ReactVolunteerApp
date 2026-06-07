// components/user/AboutMe.jsx
import { User } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import Markdown from '../shared/Markdown';

export default function AboutMe({ variant = 'card' }) {
  const { siteContent } = useApp();
  const { name, bio, imageUrl } = siteContent.about || {};
  const sidebar = variant === 'sidebar';
  const topbar = variant === 'topbar';

  if (topbar) {
    return (
      <section
        aria-label="About Me"
        className="flex items-center gap-3 rounded-lg border border-teal-100 bg-teal-50/80 px-3 py-2 min-w-0 max-w-sm"
      >
        {imageUrl
          ? <img src={imageUrl} alt={name || 'Profile'} className="w-10 h-10 rounded-full object-cover ring-2 ring-white flex-shrink-0" />
          : <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center text-teal-500 ring-1 ring-teal-100 flex-shrink-0"><User size={20} /></div>}
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-wide text-teal-700 font-semibold">About Me</p>
          {name && <h2 className="text-sm font-bold text-gray-800 truncate">{name}</h2>}
          {bio
            ? <Markdown className="text-xs leading-snug line-clamp-2 prose-p:my-0 prose-ul:my-0 prose-li:my-0">{bio}</Markdown>
            : <p className="text-gray-400 text-xs truncate">Introduction coming soon.</p>}
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="About Me"
      className={sidebar
        ? 'rounded-lg border border-teal-100 bg-teal-50/70 p-4 shadow-sm'
        : 'bg-white rounded-lg p-6 shadow-sm border border-gray-100 lg:sticky lg:top-6'}
    >
      <h2 className={`${sidebar ? 'text-sm' : 'text-lg'} font-bold text-gray-800 mb-4`}>About Me</h2>
      <div className={`flex flex-col items-center text-center ${sidebar ? 'mb-3' : 'mb-4'}`}>
        {imageUrl
          ? <img src={imageUrl} alt={name || 'Profile'} className={`${sidebar ? 'w-16 h-16' : 'w-28 h-28'} rounded-full object-cover ring-4 ring-white`} />
          : <div className={`${sidebar ? 'w-16 h-16' : 'w-28 h-28'} rounded-full bg-teal-100 flex items-center justify-center text-teal-500`}><User size={sidebar ? 28 : 40} /></div>}
        {name && <h3 className={`${sidebar ? 'mt-2 text-sm' : 'mt-3'} font-bold text-gray-800`}>{name}</h3>}
      </div>
      {bio
        ? <Markdown className={sidebar ? 'text-xs leading-relaxed prose-p:my-1 prose-ul:my-1 prose-li:my-0' : ''}>{bio}</Markdown>
        : <p className="text-gray-400 text-sm text-center">Introduction coming soon.</p>}
    </section>
  );
}
