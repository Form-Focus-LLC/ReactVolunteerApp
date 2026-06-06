// components/admin/AdminMailing.jsx
import { Mail, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export default function AdminMailing() {
  const { mailingList, removeMail } = useApp();

  return (
    <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
      <div className="px-6 py-4 border-b flex items-center gap-3"><Mail className="text-emerald-600" /><h2 className="text-xl font-bold text-gray-800">Mailing List ({mailingList.length})</h2></div>
      <div className="p-6 flex flex-wrap gap-3">
        {mailingList.map((item,i) => (<div key={i} className="bg-emerald-50 text-emerald-700 px-4 py-2 rounded-full flex items-center gap-2 text-sm">{item.email}<button onClick={()=>removeMail(item)} className="hover:bg-emerald-200 rounded-full p-1"><X size={14}/></button></div>))}
        {mailingList.length===0 && <p className="text-gray-400">No subscribers yet.</p>}
      </div>
    </div>
  );
}