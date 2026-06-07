// components/user/pages/CookiePage.jsx
import { ArrowLeft } from 'lucide-react';
import { useApp } from '../../../context/AppContext';

export default function CookiePage() {
  const { setPage } = useApp();
  return (
    <div className="bg-white rounded-2xl p-8 shadow-sm border border-gray-100 max-w-3xl mx-auto">
      <button onClick={() => setPage('home')} className="flex items-center gap-2 text-teal-600 hover:text-teal-700 mb-4"><ArrowLeft size={18} />Back</button>
      <h1 className="text-2xl font-bold text-gray-800 mb-4">Cookie Policy</h1>
      <div className="text-gray-600 space-y-3 text-sm leading-relaxed">
        <p>We use cookies for authentication (keeping you signed in), security (Firebase App Check / reCAPTCHA), and anonymous usage analytics.</p>
        <p>You can block cookies in your browser, though some features (like signing in) may stop working.</p>
        {/* TODO: replace with your group's reviewed policy */}
      </div>
    </div>
  );
}