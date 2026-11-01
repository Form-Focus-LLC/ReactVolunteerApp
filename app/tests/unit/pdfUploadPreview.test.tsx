import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ makeThumbnail: vi.fn(), preview: vi.fn() }));
vi.mock('../../src/utils/thumbnail', () => ({ makeThumbnail: h.makeThumbnail }));
vi.mock('../../src/components/PdfPreview', () => ({ default: (props: any) => {
  h.preview(props);
  return <div>Expanded PDF content</div>;
} }));
import PdfUploadPreview from '../../src/components/PdfUploadPreview';

const pdf = (name = 'plan.pdf') => new File(['%PDF-test'], name, { type: 'application/pdf' });
beforeEach(() => {
  h.makeThumbnail.mockReset().mockResolvedValue(new Blob(['thumbnail'], { type: 'image/jpeg' }));
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:thumbnail');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});

describe('local PDF upload preview', () => {
  it('does not render or generate thumbnails for missing files or CSVs', () => {
    const { rerender } = render(<PdfUploadPreview file={null} />);
    rerender(<PdfUploadPreview file={new File(['email'], 'list.csv', { type: 'text/csv' })} />);
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(h.makeThumbnail).not.toHaveBeenCalled();
  });

  it('shows a first-page thumbnail and expands the same local file without submitting', async () => {
    const file = pdf();
    const submit = vi.fn(e => e.preventDefault());
    render(<form onSubmit={submit}><PdfUploadPreview file={file} /></form>);
    expect(await screen.findByRole('img', { name: 'First page of plan.pdf' })).toHaveAttribute('src', 'blob:thumbnail');
    const opener = screen.getByRole('button', { name: 'Expand PDF preview for plan.pdf' });
    opener.focus();
    fireEvent.click(opener);
    expect(await screen.findByText('Expanded PDF content')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'PDF upload preview: plan.pdf' })).toBeInTheDocument();
    expect(h.preview).toHaveBeenCalledWith(expect.objectContaining({ blob: file, reportErrors: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Close PDF upload preview' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    expect(submit).not.toHaveBeenCalled();
  });

  it('closes with native Escape cancellation and releases the thumbnail on clear', async () => {
    const { rerender } = render(<PdfUploadPreview file={pdf()} />);
    await screen.findByRole('img');
    fireEvent.click(screen.getByRole('button', { name: /expand pdf/i }));
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    rerender(<PdfUploadPreview file={null} />);
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:thumbnail');
  });

  it('does not show a late thumbnail for a previously selected file', async () => {
    let resolveFirst!: (blob: Blob) => void;
    h.makeThumbnail.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }));
    const { rerender } = render(<PdfUploadPreview file={pdf('first.pdf')} />);
    await waitFor(() => expect(h.makeThumbnail).toHaveBeenCalledTimes(1));
    rerender(<PdfUploadPreview file={pdf('second.pdf')} />);
    await screen.findByRole('img', { name: 'First page of second.pdf' });
    await act(async () => resolveFirst(new Blob(['old thumbnail'])));
    expect(screen.queryByRole('img', { name: /first.pdf/ })).not.toBeInTheDocument();
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });

  it('closes a stale expanded preview when a different file is selected', async () => {
    const { rerender } = render(<PdfUploadPreview file={pdf()} />);
    await screen.findByRole('img');
    fireEvent.click(screen.getByRole('button', { name: /expand pdf/i }));
    rerender(<PdfUploadPreview file={pdf('replacement.pdf')} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await screen.findByRole('img', { name: 'First page of replacement.pdf' });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:thumbnail');
  });

  it('does not allocate an object URL after unmount', async () => {
    let resolve!: (blob: Blob) => void;
    h.makeThumbnail.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const { unmount } = render(<PdfUploadPreview file={pdf()} />);
    await waitFor(() => expect(h.makeThumbnail).toHaveBeenCalled());
    unmount();
    await act(async () => resolve(new Blob(['late thumbnail'])));
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it.each([null, new Error('failed')])('offers a fallback when thumbnail generation fails (%s)', async result => {
    if (result instanceof Error) h.makeThumbnail.mockRejectedValueOnce(result);
    else h.makeThumbnail.mockResolvedValueOnce(null);
    render(<PdfUploadPreview file={pdf()} />);
    expect(await screen.findByText(/thumbnail unavailable/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /expand pdf/i })).toBeEnabled();
  });

  it.each([0, 10 * 1024 * 1024 + 1])('does not parse an invalid file size (%s)', size => {
    const file = pdf();
    Object.defineProperty(file, 'size', { value: size });
    render(<PdfUploadPreview file={file} />);
    expect(screen.getByRole('alert')).toHaveTextContent(/no larger than 10 MB/);
    expect(h.makeThumbnail).not.toHaveBeenCalled();
  });
});
