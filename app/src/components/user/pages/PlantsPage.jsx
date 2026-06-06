// components/user/pages/PlantsPage.jsx
import { Leaf } from 'lucide-react';

export default function PlantsPage() {
  return (
    <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
      <h2 className="text-2xl font-bold text-gray-800 mb-4 flex items-center gap-2"><Leaf className="text-emerald-600" />Plant ID Guide</h2>
      <p className="text-gray-600 mb-6">Learn to identify native and invasive species.</p>
      <div className="grid md:grid-cols-2 gap-4">
        <div className="p-4 border border-emerald-200 rounded-xl bg-emerald-50"><h3 className="font-semibold text-emerald-800 mb-2">🌿 Native</h3><p className="text-emerald-700 text-sm">Willows, sedges, rushes supporting local wildlife.</p></div>
        <div className="p-4 border border-orange-200 rounded-xl bg-orange-50"><h3 className="font-semibold text-orange-800 mb-2">⚠️ Invasive</h3><p className="text-orange-700 text-sm">Knotweed, loosestrife crowding out native plants.</p></div>
      </div>
    </div>
  );
}