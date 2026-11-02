import { useState } from 'react';
import { fieldNotesLabels, type FieldNotesDocument, type FieldNotesField, type FieldNotesSectionType } from '../../../../shared/src/fieldNotes';
import { fieldNotesStarter } from '../../../../shared/src/fieldNotesStarter';

const common = [['eyebrow', 'Small section label'], ['title', 'Section heading']];
const button = 'rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-semibold disabled:opacity-40';
function fieldsFor(type: FieldNotesSectionType) {
  if (type === 'impact') return [...common, ['body', 'Short explanation', 'area'], ['period', 'Reporting period'], ...[1, 2, 3].flatMap(i => [[`value${i}`, `Figure ${i}`], [`label${i}`, `Figure ${i} label`]])];
  if (type === 'photo') return [...common, ['image', 'Photo URL'], ['alt', 'Photo description'], ['caption', 'Caption and credit', 'area']];
  if (type === 'resources') return [...common, ...[1, 2, 3].flatMap(i => [[`label${i}`, `Link ${i} text`], [`url${i}`, `Link ${i} URL`]])];
  return [...common, ['body', 'Section text', 'area'], ...(type === 'event' ? [['date', 'Date and time'], ['location', 'Meeting location'], ['bring', 'What to bring', 'area']] : []), ['button', 'Button text'], ['url', 'Button URL']];
}
export default function FieldNotesEditor({ value, onChange, disabled }: { value: FieldNotesDocument; onChange: (value: FieldNotesDocument) => void; disabled: boolean }) {
  const [newType, setNewType] = useState<FieldNotesSectionType>('event');
  const update = (key: FieldNotesField, text: string) => onChange({ ...value, [key]: text });
  function fields(entries: string[][], object: Record<string, any>, change: (key: string, text: string) => void) {
    return entries.map(([key, label, kind]) => <label key={key} className="block text-sm font-medium text-stone-700">{label}{kind === 'area'
      ? <textarea className="mt-1 w-full rounded-lg border border-stone-300 bg-white p-3 text-sm" rows={3} maxLength={2000} disabled={disabled} value={object[key] || ''} onChange={event => change(key, event.target.value)} />
      : <input className="mt-1 w-full rounded-lg border border-stone-300 bg-white p-3 text-sm" maxLength={2000} disabled={disabled} value={object[key] || ''} onChange={event => change(key, event.target.value)} />}</label>);
  }
  function move(index: number, delta: number) { const sections = [...value.sections]; [sections[index], sections[index + delta]] = [sections[index + delta], sections[index]]; onChange({ ...value, sections }); }
  return <div className="space-y-4">
    <p className="text-sm text-stone-600">Your Field Notes starter. Edit the sections, hide anything you don’t need, and review the live email preview. Replace bracketed prompts before sending.</p>
    {([
      ['Identity and masthead', [['organization', 'Organization name'], ['publication', 'Newsletter name'], ['tagline', 'Tagline'], ['issue', 'Issue date / volume'], ['website', 'Website URL'], ['logo', 'Logo URL'], ['logoAlt', 'Logo description']]],
      ['Opening and closing', [['headline', 'Main headline', 'area'], ['deck', 'Header description', 'area'], ['greeting', 'Greeting'], ['intro', 'Opening note', 'area'], ['closing', 'Closing note', 'area'], ['signature', 'Sign-off']]],
      ['Footer', [['mailingAddress', 'Organization mailing address', 'area'], ['subscriptionReason', 'Why readers receive this', 'area'], ['contact', 'Contact URL'], ['preferences', 'Preferences URL'], ['archive', 'Past issues URL']]],
    ] as [string, string[][]][]).map(([title, entries]) => <details key={title} className="rounded-xl border border-stone-300 bg-stone-50"><summary className="cursor-pointer p-4 font-semibold text-emerald-900">{title}</summary><div className="space-y-3 border-t p-4">{fields(entries, value, (key, text) => update(key as FieldNotesField, text))}{title === 'Footer' && <p className="text-xs text-stone-600">Unsubscribe links are supplied automatically for each subscriber.</p>}</div></details>)}
    <div className="flex items-center justify-between"><h4 className="font-semibold">Your sections</h4><span className="text-xs text-stone-500">{value.sections.filter(section => section.enabled).length} included</span></div>
    {value.sections.map((section, index) => <details key={section.id} className="rounded-xl border border-stone-300 bg-stone-50"><summary className="cursor-pointer p-4 font-semibold text-emerald-900">{fieldNotesLabels[section.type]}{!section.enabled && <span className="ml-2 text-xs font-normal text-stone-500">Hidden</span>}</summary><div className="space-y-4 border-t p-4">
      <div className="flex flex-wrap items-center gap-2"><label className="mr-auto flex items-center gap-2 text-sm"><input type="checkbox" disabled={disabled} checked={section.enabled} aria-label={`Include ${fieldNotesLabels[section.type]} ${index + 1}`} onChange={event => onChange({ ...value, sections: value.sections.map((item, i) => i === index ? { ...item, enabled: event.target.checked } : item) })} />Include</label>
        <button type="button" className={button} aria-label={`Move up section ${index + 1}`} disabled={disabled || index === 0} onClick={() => move(index, -1)}>↑</button><button type="button" className={button} aria-label={`Move down section ${index + 1}`} disabled={disabled || index === value.sections.length - 1} onClick={() => move(index, 1)}>↓</button>
        <button type="button" className={button} disabled={disabled || value.sections.length >= 12} onClick={() => onChange({ ...value, sections: [...value.sections.slice(0, index + 1), { ...section, id: crypto.randomUUID() }, ...value.sections.slice(index + 1)] })}>Duplicate</button>
        <button type="button" className={button} disabled={disabled} aria-label={`Remove section ${index + 1}`} onClick={() => onChange({ ...value, sections: value.sections.filter((_, i) => i !== index) })}>Remove</button></div>
      {fields(fieldsFor(section.type), section, (key, text) => onChange({ ...value, sections: value.sections.map((item, i) => i === index ? { ...item, [key]: text } : item) }))}
      {section.type === 'photo' && <p className="text-xs text-stone-600">Use an image published on tillerystreetvolunteers.org and add a description.</p>}
    </div></details>)}
    <div className="flex flex-wrap items-end gap-3"><label className="text-sm font-medium">New section<select className="mt-1 block rounded-lg border bg-white p-3" value={newType} disabled={disabled} onChange={event => setNewType(event.target.value as FieldNotesSectionType)}>{Object.entries(fieldNotesLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label><button type="button" className={button} disabled={disabled || value.sections.length >= 12} onClick={() => { const section = fieldNotesStarter.sections.find(item => item.type === newType)!; onChange({ ...value, sections: [...value.sections, { ...section, id: crypto.randomUUID(), type: newType, enabled: true }] }); }}>Add section</button></div>
  </div>;
}
