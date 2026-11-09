import restorationPlanUrl from './assets/founding-documents/restoration-plan.pdf?url';
import adoptACreekAgreementUrl from './assets/founding-documents/adopt-a-creek-agreement.pdf?url';

export const foundingDocuments = [
  {
    id: 'restoration-plan',
    title: 'Restoration Plan',
    description: 'The approved restoration goals for Oak Springs Pond.',
    href: restorationPlanUrl,
  },
  {
    id: 'adopt-a-creek-agreement',
    title: 'Adopt A Creek Agreement',
    description: 'The signed Tillery Street volunteer agreement and the group’s responsibilities.',
    href: adoptACreekAgreementUrl,
  },
];

export type FoundingDocument = typeof foundingDocuments[number];

export function getFoundingDocument(id: string | undefined) {
  return foundingDocuments.find(document => document.id === id);
}
