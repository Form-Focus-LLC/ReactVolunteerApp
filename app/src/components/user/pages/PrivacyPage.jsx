// components/user/pages/PrivacyPage.jsx
import { ArrowLeft } from 'lucide-react';
import { useApp } from '../../../context/AppContext';

export default function PrivacyPage() {
  const { setPage } = useApp();
  return (
    <div className="bg-white rounded-2xl p-8 shadow-sm border border-gray-100 max-w-3xl mx-auto">
      <button onClick={() => setPage('home')} className="flex items-center gap-2 text-teal-600 hover:text-teal-700 mb-4"><ArrowLeft size={18} />Back</button>
      <h1 className="text-2xl font-bold text-gray-800 mb-4">Privacy Policy</h1>
      <div className="prose text-gray-600 space-y-3 text-sm leading-relaxed">
        <p>We collect the information you provide when you volunteer, subscribe, or create an account (name, email, and any documents you upload).</p>
        <p>We use this data only to coordinate volunteer activities and communicate with you. We do not sell your data.</p>
        <p>Contact us to request deletion of your account or data.</p>
        {/* TODO: replace with your group's reviewed policy */}
      </div>
    </div>
  );
}