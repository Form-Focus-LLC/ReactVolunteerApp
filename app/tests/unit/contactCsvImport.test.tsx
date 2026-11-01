import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
const mocks = vi.hoisted(() => ({ importCsv: vi.fn() }));
vi.mock('../../src/libs/callables', () => ({ importContactsCsvFn: mocks.importCsv, callableErrorMessage: (_err: unknown, fallback: string) => fallback }));
import ContactCsvImport from '../../src/components/admin/ContactCsvImport';

function csvFile(text: string) {
  const file = new File([text], 'contacts.csv', { type: 'text/csv' });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode(text).buffer });
  return file;
}
beforeEach(() => { mocks.importCsv.mockReset(); });
describe('ContactCsvImport', () => {
  it('requires a review then confirmation, and reports the result', async () => {
    mocks.importCsv.mockResolvedValueOnce({ data: { added: 1, existing: 0, duplicates: 0, excluded: 0, dryRun: true } })
      .mockResolvedValueOnce({ data: { added: 1, existing: 0, duplicates: 0, excluded: 0, dryRun: false } });
    render(<ContactCsvImport target="volunteers" />);
    const user = userEvent.setup();
    await user.upload(screen.getByLabelText('Contact CSV file'), csvFile('Email,Name\na@test.org,Ana'));
    await user.click(await screen.findByRole('button', { name: 'Check import' }));
    await waitFor(() => expect(mocks.importCsv).toHaveBeenCalledWith(expect.objectContaining({ dryRun: true, target: 'volunteers' })));
    await user.click(await screen.findByRole('button', { name: 'Confirm import of 1 contacts' }));
    expect(mocks.importCsv).toHaveBeenLastCalledWith(expect.objectContaining({ dryRun: false }));
    expect(await screen.findByText(/Imported 1 contacts/)).toHaveTextContent('No email was sent.');
  });
  it('requires newsletter permission and invalidates a changed review', async () => {
    mocks.importCsv.mockResolvedValue({ data: { added: 1, existing: 0, duplicates: 0, excluded: 0, dryRun: true } });
    render(<ContactCsvImport target="mailingList" />);
    const user = userEvent.setup();
    await user.upload(screen.getByLabelText('Contact CSV file'), csvFile('Email\na@test.org'));
    expect(screen.getByRole('button', { name: 'Check import' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox'));
    await user.type(screen.getByLabelText('Where was permission collected?'), 'Cleanup opt-in sheet');
    await user.click(screen.getByRole('button', { name: 'Check import' }));
    await screen.findByRole('button', { name: 'Confirm import of 1 contacts' });
    await user.type(screen.getByLabelText('Where was permission collected?'), ' revised');
    expect(screen.getByRole('button', { name: 'Check import' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Confirm import/ })).not.toBeInTheDocument();
  });
  it('blocks invalid contacts before any backend mutation', async () => {
    render(<ContactCsvImport target="volunteers" />);
    await userEvent.setup().upload(screen.getByLabelText('Contact CSV file'), csvFile('Email,Name\ninvalid,Ana'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Row 2/);
    expect(screen.getByRole('button', { name: 'Check import' })).toBeDisabled();
    expect(mocks.importCsv).not.toHaveBeenCalled();
  });
});
