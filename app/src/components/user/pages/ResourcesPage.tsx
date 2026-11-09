import { BookOpen, ExternalLink, FileText, Leaf, Map, MapPin, Play, Trees, Waves } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { foundingDocuments, getFoundingDocument } from '../../../foundingDocuments';
import { pathForPage } from '../../../router/routes';
import AppLink from '../../shared/AppLink';
import FoundingDocumentPage from './FoundingDocumentPage';
import PlantsPage from './PlantsPage';

const resources = [
  {
    title: 'Native & Adapted Landscape Planting Guide',
    description: 'A comprehensive guide to choosing and caring for native and adapted plants.',
    href: 'https://txmg.org/milam/files/2023/09/Native-and-adapted-Landscape-Plants.pdf',
    type: 'PDF guide', icon: Leaf, color: 'bg-emerald-50 text-emerald-700',
  },
  {
    title: "Creekside Homeowner’s Guide",
    description: 'Landscaping resources for creekside homeowners and creek adopters.',
    href: 'https://shoalcreekconservancy.org/get-involved/creekside-neighbors/',
    type: 'Guide', icon: Waves, color: 'bg-teal-50 text-teal-700',
  },
  {
    title: 'ATX Watersheds',
    description: 'Find your watershed and learn about ecological health in your neighborhood.',
    href: 'https://www.atxwatersheds.com/findyourwatershed/',
    type: 'Interactive map', icon: Map, color: 'bg-sky-50 text-sky-800',
  },
  {
    title: 'Austin Property Profile',
    description: 'A GIS map of Austin and surrounding areas to learn about the properties along your creek.',
    href: 'https://maps.austintexas.gov/PropertyProfile/',
    type: 'Interactive map', icon: MapPin, color: 'bg-amber-50 text-amber-800',
  },
  {
    title: 'Trash in Creeks Study Takeaways',
    description: 'A video about findings from Austin’s 2022 trash in creeks characterization study.',
    href: 'https://www.youtube.com/watch?v=LE73Obd4H84',
    type: 'Video', icon: Play, color: 'bg-orange-50 text-orange-800',
  },
  {
    title: 'Texas Tree ID Guide',
    description: 'A tree identification guide with tips to help you recognize trees around Texas.',
    href: 'https://texastreeid.tfs.tamu.edu/index.aspx',
    type: 'Identification guide', icon: Trees, color: 'bg-lime-50 text-lime-800',
  },
];

export default function ResourcesPage() {
  const { route } = useApp();
  const document = getFoundingDocument(route.params.foundingDocumentId);
  if (document) return <FoundingDocumentPage document={document} />;

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <header className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-800">
          <BookOpen className="text-teal-600" aria-hidden="true" />Resources
        </h1>
        <p className="mt-2 max-w-3xl text-gray-600">Our founding documents, guides, maps, and a few things to help us learn about the plants, creeks, and land around us.</p>
        <a href="#plant-id" className="mt-3 inline-block rounded text-sm font-medium text-teal-700 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4">Jump to local plant identification</a>
      </header>

      <section aria-labelledby="founding-documents-heading">
        <h2 id="founding-documents-heading" className="mb-4 text-xl font-bold text-gray-800">Founding documents</h2>
        <ul className="grid gap-5 sm:grid-cols-2">
          {foundingDocuments.map(({ id, title, description }) => (
            <li key={id}>
              <AppLink to={pathForPage('resources', { foundingDocumentId: id })}
                className="group flex h-full items-start gap-4 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm hover:border-teal-600 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-700">
                <FileText className="mt-1 shrink-0 text-teal-600" aria-hidden="true" />
                <div>
                  <p className="text-xs font-medium text-gray-500">PDF</p>
                  <h3 className="mt-1 flex items-start gap-3 font-semibold text-teal-700 group-hover:underline underline-offset-4">
                    {title}<ExternalLink size={16} className="mt-1 shrink-0" aria-hidden="true" />
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-gray-600">{description}</p>
                </div>
              </AppLink>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="resource-links-heading">
        <h2 id="resource-links-heading" className="mb-4 text-xl font-bold text-gray-800">Useful links</h2>
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {resources.map(({ title, description, href, type, icon: Icon, color }) => (
            <li key={href}>
              <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
                className="group flex h-full flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm hover:border-teal-600 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-700">
                <div className={`relative flex h-32 items-center justify-center overflow-hidden ${color}`} aria-hidden="true">
                  <svg viewBox="0 0 320 128" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" fill="none">
                    <path d="M-20 96C55 28 95 146 180 79S284 39 340 70M-20 117C55 49 95 167 180 100S284 60 340 91" stroke="currentColor" strokeWidth="2" opacity="0.15" />
                    <circle cx="275" cy="25" r="46" stroke="currentColor" strokeWidth="2" opacity="0.1" />
                  </svg>
                  <Icon size={48} strokeWidth={1.5} className="relative" />
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <p className="text-xs font-medium text-gray-500">{type}</p>
                  <h3 className="mt-2 flex items-start justify-between gap-3 font-semibold text-teal-700 group-hover:underline underline-offset-4">
                    {title}<ExternalLink size={16} className="mt-1 shrink-0" aria-hidden="true" />
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-gray-600">{description}</p>
                  <span className="sr-only">Opens in a new tab</span>
                </div>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <PlantsPage />
    </div>
  );
}
