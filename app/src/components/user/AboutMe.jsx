// components/user/AboutMe.jsx
import { User } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import Markdown from '../shared/Markdown';

export default function AboutMe() {
  const { siteContent } = useApp();
  const { name, bio, imageUrl } = siteContent.about || {};
  return (
    <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100 lg:sticky lg:top-6">
      <h2 className="text-lg font-bold text-gray-800 mb-4">About Me</h2>
      <div className="flex flex-col items-center text-center mb-4">
        {imageUrl
          ? <img src={imageUrl} alt={name || 'Profile'} className="w-28 h-28 rounded-full object-cover ring-4 ring-teal-50" />
          : <div className="w-28 h-28 rounded-full bg-teal-100 flex items-center justify-center text-teal-500"><User size={40} /></div>}
        {name && <h3 className="mt-3 font-bold text-gray-800">{name}</h3>}
      </div>
      {bio ? <Markdown>{bio}</Markdown> : <p className="text-gray-400 text-sm text-center">Introduction coming soon.</p>}
    </div>
  );
}