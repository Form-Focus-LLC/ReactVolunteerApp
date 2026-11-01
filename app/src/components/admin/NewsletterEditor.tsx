import { useEffect, useId, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { emailUrl, emailDocumentText, validateEmailDocument, type EmailNode } from '../../../../shared/src/newsletterDocument';

// Tiptap supplies default attributes that the server intentionally omits. Compare
// the canonical document so harmless defaults cannot reset the user's selection.
function canonical(doc: EmailNode): EmailNode {
  try { return validateEmailDocument(doc); } catch { return doc; }
}

const SafeImage = Image.extend({
  parseHTML() { return [{ tag: 'img[src]', getAttrs: element => {
    try {
      const alt = element.getAttribute('alt')?.trim();
      if (!alt || alt.length > 300) return false;
      return { src: emailUrl(element.getAttribute('src'), true), alt };
    } catch { return false; }
  } }]; },
}).configure({ allowBase64: false, HTMLAttributes: { referrerpolicy: 'no-referrer', style: 'max-width:100%;height:auto' } });

export default function NewsletterEditor({ value, onChange, disabled, label = 'Newsletter message' }: {
  value: EmailNode; onChange: (value: EmailNode, text: string) => void; disabled: boolean; label?: string;
}) {
  const id = useId();
  const [insert, setInsert] = useState<'link' | 'image' | null>(null);
  const [url, setUrl] = useState('');
  const [alt, setAlt] = useState('');
  const [error, setError] = useState('');
  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [2, 3] }, code: false, codeBlock: false,
      link: { openOnClick: false, autolink: false, isAllowedUri: url => { try { emailUrl(url); return true; } catch { return false; } } } }), SafeImage],
    content: value, editable: !disabled, shouldRerenderOnTransaction: true,
    editorProps: { attributes: { role: 'textbox', 'aria-label': label, 'aria-multiline': 'true', 'aria-describedby': `${id}-help`,
      class: 'min-h-56 p-3 outline-none focus:ring-2 focus:ring-emerald-700 [&_p]:mb-3 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-6 [&_ol]:pl-6 [&_h2]:text-2xl [&_h2]:font-bold [&_h3]:text-xl [&_h3]:font-bold [&_blockquote]:border-l-4 [&_blockquote]:pl-4 [&_a]:underline [&_img]:max-w-full' },
      handleDrop: (_view, event) => { if (event.dataTransfer?.files.length) { event.preventDefault(); setError('Use Image URL to insert a publicly hosted image. File uploads are not supported yet.'); return true; } return false; },
      handlePaste: (_view, event) => { if (event.clipboardData?.files.length) { event.preventDefault(); setError('Use Image URL to insert a publicly hosted image.'); return true; } return false; },
    },
    onUpdate: ({ editor }) => { const doc = canonical(editor.getJSON() as EmailNode); onChange(doc, emailDocumentText(doc).trim()); },
  });
  useEffect(() => { editor?.setEditable(!disabled, false); }, [editor, disabled]);
  useEffect(() => {
    if (editor && JSON.stringify(canonical(editor.getJSON() as EmailNode)) !== JSON.stringify(canonical(value))) editor.commands.setContent(value, { emitUpdate: false });
  }, [editor, value]);
  if (!editor) return <p>Loading message editor…</p>;
  const button = 'rounded border border-gray-400 bg-white px-3 py-2 text-sm text-gray-900 disabled:opacity-50 aria-pressed:bg-emerald-100';
  const tools = [
    { name: 'Bold', active: editor.isActive('bold'), run: () => editor.chain().focus().toggleBold().run() },
    { name: 'Italic', active: editor.isActive('italic'), run: () => editor.chain().focus().toggleItalic().run() },
    { name: 'Underline', active: editor.isActive('underline'), run: () => editor.chain().focus().toggleUnderline().run() },
    { name: 'Strikethrough', active: editor.isActive('strike'), run: () => editor.chain().focus().toggleStrike().run() },
    { name: 'Bullet list', active: editor.isActive('bulletList'), run: () => editor.chain().focus().toggleBulletList().run() },
    { name: 'Numbered list', active: editor.isActive('orderedList'), run: () => editor.chain().focus().toggleOrderedList().run() },
    { name: 'Heading', active: editor.isActive('heading', { level: 2 }), run: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
    { name: 'Quote', active: editor.isActive('blockquote'), run: () => editor.chain().focus().toggleBlockquote().run() },
  ];
  function applyInsert() {
    try {
      const href = emailUrl(url.trim(), insert === 'image');
      if (insert === 'image') {
        if (!alt.trim() || alt.trim().length > 300) throw new Error('Describe the image with 1–300 characters of alt text.');
        // Adding artwork must not replace highlighted message text. Toolbar
        // focus can leave a range selected, so insert after that range instead.
        editor!.chain().focus().setTextSelection(editor!.state.selection.to)
          .setImage({ src: href, alt: alt.trim() }).run();
      } else editor!.chain().focus().extendMarkRange('link').setLink({ href }).run();
      setInsert(null); setError('');
    } catch (err) { setError((err as Error).message); }
  }
  return <div className="space-y-2">
    <p className="font-medium">{label}</p>
    <div role="group" aria-label={`${label} formatting`} className="flex flex-wrap gap-2">
      {tools.map(tool => <button type="button" key={tool.name} className={button} disabled={disabled} aria-pressed={tool.active} onClick={tool.run}>{tool.name}</button>)}
      <button type="button" className={button} disabled={disabled || !editor.can().undo()} onClick={() => editor.chain().focus().undo().run()}>Undo</button>
      <button type="button" className={button} disabled={disabled || !editor.can().redo()} onClick={() => editor.chain().focus().redo().run()}>Redo</button>
      <button type="button" className={button} disabled={disabled} onClick={() => { setInsert('link'); setUrl(editor.getAttributes('link').href || ''); setError(''); }}>Link</button>
      <button type="button" className={button} disabled={disabled || !editor.isActive('link')} onClick={() => editor.chain().focus().unsetLink().run()}>Remove link</button>
      <button type="button" className={button} disabled={disabled} onClick={() => { setInsert('image'); setUrl(''); setAlt(''); setError(''); }}>Image URL</button>
      <button type="button" className={button} disabled={disabled || !editor.isActive('image')} onClick={() => editor.chain().focus().deleteSelection().run()}>Remove image</button>
    </div>
    {insert && <div className="space-y-2 rounded border bg-stone-50 p-3">
      <label className="block">{insert === 'image' ? 'Public HTTPS image URL' : 'Link URL (HTTPS or mailto)'}<input className="mt-1 w-full rounded border p-2" value={url} disabled={disabled} onChange={e => setUrl(e.target.value)} /></label>
      {insert === 'image' ? <><label className="block">Image description (alt text)<input className="mt-1 w-full rounded border p-2" maxLength={300} value={alt} disabled={disabled} onChange={e => setAlt(e.target.value)} /></label>
        <p className="text-sm">Use a public PNG, JPEG or GIF you have permission to share. The image host receives requests when images load; email apps may block images. No private documents or signed/expiring URLs. Up to eight images.</p></>
        : <p className="text-sm">Select the text to link before opening this control.</p>}
      <button type="button" className={button} disabled={disabled || !url.trim() || (insert === 'image' && !alt.trim())} onClick={applyInsert}>Insert {insert}</button>{' '}
      <button type="button" className={button} onClick={() => { setInsert(null); setError(''); }}>Cancel insertion</button>
    </div>}
    {error && <p role="alert" className="text-red-800">{error}</p>}
    <div className="overflow-hidden rounded-lg border border-gray-400"><EditorContent editor={editor} /></div>
    <p id={`${id}-help`} className="text-sm text-gray-600">Formatting is preserved in the preview and test email. Use Ctrl/Cmd+B, I or U; Tab moves to the next control. HTML pasted here is limited to supported formatting.</p>
  </div>;
}
