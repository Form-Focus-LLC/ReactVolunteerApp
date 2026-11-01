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
  it('imports reminders-only consent without implicitly opting people into newsletters', async () => {
    mocks.importCsv.mockResolvedValue({ data: { added: 1, existing: 0, duplicates: 0, excluded: 0, dryRun: true } });
    render(<ContactCsvImport target="mailingList" />); const user = userEvent.setup();
    await user.upload(screen.getByLabelText('Contact CSV file'), csvFile('Email\na@test.org'));
    await user.selectOptions(screen.getByLabelText('Import permission type'), 'reminders');
    await user.click(screen.getByRole('checkbox'));
    await user.type(screen.getByLabelText('Where was permission collected?'), 'Reminder opt-in sheet');
    await user.click(screen.getByRole('button', { name: 'Check import' }));
    expect(mocks.importCsv).toHaveBeenCalledWith(expect.objectContaining({ preferences: { newsletters: false, reminders: true }, consentConfirmed: true }));
    await user.selectOptions(screen.getByLabelText('Import permission type'), 'both');
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Check import' })).toBeDisabled();
  });
  it('cancels a review, clears the file and ignores a late preview response', async () => {
    let finish!: (value: unknown) => void;
    mocks.importCsv.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce({ data: { cancelled: true, completed: false } });
    render(<ContactCsvImport target="volunteers" />);
    const user = userEvent.setup();
    const input = screen.getByLabelText('Contact CSV file') as HTMLInputElement;
    await user.upload(input, csvFile('Email,Name\na@test.org,Ana'));
    await user.click(await screen.findByRole('button', { name: 'Check import' }));
    await user.click(screen.getByRole('button', { name: 'Cancel import' }));
    await screen.findByText('Import cancelled. No contacts were saved by this request.');
    expect(input.value).toBe('');
    expect(mocks.importCsv).toHaveBeenCalledTimes(1);
    expect(mocks.importCsv).toHaveBeenLastCalledWith(expect.objectContaining({ dryRun: true }));
    finish({ data: { added: 1, existing: 0, dryRun: true } });
    await waitFor(() => expect(screen.queryByRole('button', { name: /Confirm import/ })).not.toBeInTheDocument());
  });
  it('cancels a selected CSV before import without contacting an older or offline backend', async () => {
    mocks.importCsv.mockRejectedValue(new Error('Choose mailing list or volunteers and supply a CSV.'));
    render(<ContactCsvImport target="mailingList" />);
    const user = userEvent.setup();
    const input = screen.getByLabelText('Contact CSV file') as HTMLInputElement;
    await user.upload(input, csvFile('Email\na@test.org'));
    await user.click(screen.getByRole('button', { name: 'Cancel import' }));
    expect(await screen.findByText('Import cancelled. No contacts were saved by this request.')).toBeInTheDocument();
    expect(input.value).toBe('');
    expect(mocks.importCsv).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  it('still asks the server to resolve an uncertain commit before claiming cancellation', async () => {
    mocks.importCsv.mockResolvedValueOnce({ data: { added: 1, existing: 0, dryRun: true } })
      .mockRejectedValueOnce(new Error('Lost save response'))
      .mockResolvedValueOnce({ data: { completed: true, cancelled: false } });
    render(<ContactCsvImport target="volunteers" />);
    const user = userEvent.setup();
    await user.upload(screen.getByLabelText('Contact CSV file'), csvFile('Email,Name\na@test.org,Ana'));
    await user.click(await screen.findByRole('button', { name: 'Check import' }));
    await user.click(await screen.findByRole('button', { name: 'Confirm import of 1 contacts' }));
    await screen.findByRole('alert');
    const id = mocks.importCsv.mock.calls[1][0].requestId;
    await user.click(screen.getByRole('button', { name: 'Cancel import' }));
    expect(mocks.importCsv).toHaveBeenLastCalledWith({ action: 'cancel', target: 'volunteers', requestId: id });
    expect(await screen.findByText(/already completed before cancellation/)).toBeInTheDocument();
  });
  it('reports when a cancellation loses to an already committed import', async () => {
    mocks.importCsv.mockResolvedValueOnce({ data: { added: 1, existing: 0, dryRun: true } })
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce({ data: { completed: true, cancelled: false, added: 1 } });
    render(<ContactCsvImport target="volunteers" />);
    const user = userEvent.setup();
    await user.upload(screen.getByLabelText('Contact CSV file'), csvFile('Email,Name\na@test.org,Ana'));
    await user.click(await screen.findByRole('button', { name: 'Check import' }));
    await user.click(await screen.findByRole('button', { name: 'Confirm import of 1 contacts' }));
    await user.click(screen.getByRole('button', { name: 'Cancel import' }));
    expect(await screen.findByText(/already completed before cancellation/)).toBeInTheDocument();
    expect(screen.queryByText('Import cancelled. No contacts were saved by this request.')).not.toBeInTheDocument();
  });
});
