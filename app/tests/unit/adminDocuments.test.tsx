import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ ctx: {} as any, useApp: vi.fn() }));

vi.mock('../../src/context/AppContext', () => ({ useApp: h.useApp }));
vi.mock('../../src/components/admin/AdminStorageInventory', () => ({
  default: () => <div>Storage bucket inventory</div>,
}));
vi.mock('../../src/components/PdfUploadPreview', () => ({
  default: ({ file }: { file: File | null }) => file?.type === 'application/pdf' ? <div>Selected PDF thumbnail</div> : null,
}));

import AdminDocuments from '../../src/components/admin/AdminDocuments';

function renderStatefulDocuments() {
  h.useApp.mockImplementation(function useTestContext() {
    const [form, setForm] = useState(h.ctx.adminUploadForm);
    const [error, setError] = useState(h.ctx.adminUploadError);
    return { ...h.ctx, adminUploadForm: form, setAdminUploadForm: setForm, adminUploadError: error, setAdminUploadError: setError };
  });
  return render(<AdminDocuments />);
}

beforeEach(() => {
  h.useApp.mockImplementation(() => h.ctx);
  h.ctx = {
    allUserDocs: [],
    handleAdminUpload: vi.fn((e) => e?.preventDefault?.()),
    adminUploadForm: { title: '', notes: '', publish: true, file: null },
    setAdminUploadForm: vi.fn(),
    adminUploadError: '',
    setAdminUploadError: vi.fn(),
    adminUploadLoading: false,
    approveDoc: vi.fn(),
    rejectDoc: vi.fn(),
    setViewingDoc: vi.fn(),
    togglePublishDoc: vi.fn(),
    deleteDocRecord: vi.fn(),
    docModerationError: '',
  };
});

describe('AdminDocuments upload draft controls', () => {
  it.each([['plan.pdf', 'application/pdf'], ['photo.png', 'image/png'], ['contacts.csv', 'text/csv']])(
    'removes only the selected %s and allows selecting the same file again', async (name, type) => {
      h.ctx.adminUploadForm = { title: 'Keep this title', notes: 'Keep these notes', publish: false, file: null };
      renderStatefulDocuments();
      const user = userEvent.setup();
      const picker = screen.getByLabelText('Document file') as HTMLInputElement;
      const file = new File(['test'], name, { type });
      await user.upload(picker, file);
      expect(screen.getByRole('group', { name: 'Selected document' })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: `Remove selected file ${name}` }));
      expect(screen.queryByRole('group', { name: 'Selected document' })).not.toBeInTheDocument();
      expect(screen.queryByText('Selected PDF thumbnail')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Document title')).toHaveValue('Keep this title');
      expect(screen.getByLabelText('Notes / description (optional)')).toHaveValue('Keep these notes');
      expect(picker.files).toHaveLength(0);
      expect(picker).toHaveFocus();
      expect(screen.getByRole('status')).toHaveTextContent('Selected file removed');
      expect(h.ctx.handleAdminUpload).not.toHaveBeenCalled();
      expect(h.ctx.deleteDocRecord).not.toHaveBeenCalled();
      await user.upload(picker, file);
      expect(screen.getByRole('button', { name: `Remove selected file ${name}` })).toBeInTheDocument();
      expect(picker.files).toHaveLength(1);
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
    },
  );

  it('Cancel clears the entire draft, resets publish to private, and does not delete or upload anything', async () => {
    h.ctx.adminUploadForm = { title: 'Draft title', notes: 'Draft notes', publish: true, file: null };
    renderStatefulDocuments();
    const user = userEvent.setup();
    const picker = screen.getByLabelText('Document file') as HTMLInputElement;
    await user.upload(picker, new File(['test'], 'draft.pdf', { type: 'application/pdf' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('Document title')).toHaveValue('');
    expect(screen.getByLabelText('Document title')).toHaveFocus();
    expect(screen.getByLabelText('Notes / description (optional)')).toHaveValue('');
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(picker.files).toHaveLength(0);
    expect(screen.queryByRole('group', { name: 'Selected document' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Upload canceled');
    expect(h.ctx.handleAdminUpload).not.toHaveBeenCalled();
    expect(h.ctx.deleteDocRecord).not.toHaveBeenCalled();
  });

  it('Cancel clears a previous upload error', async () => {
    h.ctx.adminUploadError = 'Upload failed';
    renderStatefulDocuments();
    expect(screen.getByRole('alert')).toHaveTextContent('Upload failed');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('prevents clearing or editing the draft during an in-flight upload', async () => {
    h.ctx.adminUploadLoading = true;
    h.ctx.adminUploadForm.file = new File(['test'], 'busy.pdf', { type: 'application/pdf' });
    render(<AdminDocuments />);
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    const remove = screen.getByRole('button', { name: 'Remove selected file busy.pdf' });
    expect(cancel).toBeDisabled();
    expect(remove).toBeDisabled();
    expect(screen.getByLabelText('Document file')).toBeDisabled();
    expect(screen.getByLabelText('Document title')).toBeDisabled();
    await userEvent.setup().click(cancel);
    await userEvent.setup().click(remove);
    expect(h.ctx.setAdminUploadForm).not.toHaveBeenCalled();
  });
});

describe('AdminDocuments moderation feedback', () => {
  it('surfaces a moderation failure message to the admin', () => {
    h.ctx.docModerationError = 'Only approved documents can be published.';
    render(<AdminDocuments />);
    expect(screen.getByRole('alert')).toHaveTextContent(/only approved documents can be published/i);
  });

  it('does not render an alert when there is no moderation error', () => {
    render(<AdminDocuments />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText(/storage bucket inventory/i)).toBeInTheDocument();
  });
});
