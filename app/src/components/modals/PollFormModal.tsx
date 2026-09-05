import { useState } from 'react';
import { X, Plus, Trash2, Calendar, Vote, HelpCircle } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { LIMITS } from '../../utils/sanitize';

export default function PollFormModal() {
  const {
    editingPoll,
    showPollModal,
    setShowPollModal,
    handleSavePoll,
    events,
  } = useApp();

  const [form, setForm] = useState({
    title: editingPoll?.title || '',
    description: editingPoll?.description || '',
    notes: editingPoll?.notes || '',
    options: editingPoll?.options?.length
      ? editingPoll.options.map((o: any, idx: number) => (typeof o === 'string' ? { id: `opt_${idx + 1}`, text: o } : { id: o.id || `opt_${idx + 1}`, text: o.text }))
      : [
          { id: 'opt_1', text: '' },
          { id: 'opt_2', text: '' },
        ],
    targetAudience: editingPoll?.targetAudience || 'both',
    resultVisibility: editingPoll?.resultVisibility || 'after_voting',
    isParticipation: editingPoll?.isParticipation === true,
    allowVoteChange: editingPoll?.allowVoteChange === true,
    isAnonymous: editingPoll?.isAnonymous !== false,
    eventId: editingPoll?.eventId || '',
    opensAt: editingPoll?.opensAt || '',
    closesAt: editingPoll?.closesAt || '',
    status: editingPoll?.status || 'published',
  });

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!showPollModal) return null;

  const handleAddOption = () => {
    if (form.options.length >= 15) {
      setError('A poll can have at most 15 options.');
      return;
    }
    setError('');
    const newId = `opt_${form.options.length + 1}_${Math.random().toString(36).slice(2, 6)}`;
    setForm(prev => ({ ...prev, options: [...prev.options, { id: newId, text: '' }] }));
  };

  const handleRemoveOption = (index: number) => {
    if (form.options.length <= 2) {
      setError('A poll must have at least 2 options.');
      return;
    }
    setError('');
    setForm(prev => ({
      ...prev,
      options: prev.options.filter((_, i) => i !== index),
    }));
  };

  const handleOptionChange = (index: number, text: string) => {
    setForm(prev => {
      const next = [...prev.options];
      next[index] = { ...next[index], text };
      return { ...prev, options: next };
    });
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!form.title.trim()) {
      setError('Please enter a poll title/question.');
      return;
    }

    const filledOptions = form.options.filter(o => o.text.trim().length > 0);
    if (filledOptions.length < 2) {
      setError('Please provide at least 2 non-empty options (choice range 2 - 15).');
      return;
    }
    if (filledOptions.length > 15) {
      setError('Maximum 15 options allowed.');
      return;
    }

    setSubmitting(true);
    try {
      await handleSavePoll({
        id: editingPoll?.id,
        ...form,
        options: filledOptions,
      });
      setShowPollModal(false);
    } catch (err: any) {
      setError(err?.message || 'Failed to save poll.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="poll-modal-title" className="fixed inset-0 bg-black/50 z-[2000] flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl p-6 sm:p-8 max-w-2xl w-full shadow-2xl my-8">
        <div className="flex justify-between items-center mb-6">
          <div className="flex items-center gap-2.5">
            <Vote className="text-teal-600" size={24} />
            <h2 id="poll-modal-title" className="text-2xl font-bold text-gray-800">
              {editingPoll ? 'Edit Poll' : 'Create New Poll'}
            </h2>
          </div>
          <button
            onClick={() => setShowPollModal(false)}
            className="text-gray-400 hover:text-gray-600"
            aria-label="Close modal"
          >
            <X size={24} />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">
              Poll Title / Question *
            </label>
            <input
              type="text"
              required
              maxLength={LIMITS.pollTitle}
              placeholder="e.g. Which project should we prioritize next month?"
              value={form.title}
              onChange={e => setForm({ ...form, title: e.target.value })}
              className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:border-teal-500 outline-none text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Description (optional)
            </label>
            <textarea
              rows={2}
              maxLength={LIMITS.pollDescription}
              placeholder="Add background context or instructions..."
              value={form.description}
              onChange={e => setForm({ ...form, description: e.target.value })}
              className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:border-teal-500 outline-none text-sm resize-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Internal Admin Notes (optional)
            </label>
            <input
              type="text"
              maxLength={LIMITS.pollNotes}
              placeholder="Notes for organizers / steering committee..."
              value={form.notes}
              onChange={e => setForm({ ...form, notes: e.target.value })}
              className="w-full px-4 py-2 rounded-xl border border-gray-200 focus:border-teal-500 outline-none text-sm"
            />
          </div>

          {/* Options (2 to 15) */}
          <div className="bg-gray-50/70 p-4 rounded-xl border border-gray-200/80 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-sm font-semibold text-gray-800 flex items-center gap-1.5">
                <span>Poll Options (2 – 15)</span>
                <span className="text-xs text-gray-500 font-normal">({form.options.length}/15)</span>
              </label>
              <button
                type="button"
                onClick={handleAddOption}
                disabled={form.options.length >= 15}
                className="flex items-center gap-1 text-xs text-teal-600 hover:text-teal-700 font-semibold disabled:opacity-50"
              >
                <Plus size={14} /> Add Choice
              </button>
            </div>

            <div className="space-y-2">
              {form.options.map((opt, idx) => (
                <div key={opt.id || idx} className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-gray-400 w-5">{idx + 1}.</span>
                  <input
                    type="text"
                    required
                    maxLength={LIMITS.pollOption}
                    placeholder={`Option ${idx + 1}`}
                    value={opt.text}
                    onChange={e => handleOptionChange(idx, e.target.value)}
                    className="flex-1 px-3 py-1.5 rounded-lg border border-gray-200 focus:border-teal-500 outline-none text-sm bg-white"
                  />
                  {form.options.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveOption(idx)}
                      className="text-gray-400 hover:text-red-500 p-1 rounded"
                      aria-label={`Remove option ${idx + 1}`}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Configuration Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Target Audience
              </label>
              <select
                value={form.targetAudience}
                onChange={e => setForm({ ...form, targetAudience: e.target.value as any })}
                className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:border-teal-500 outline-none text-xs bg-white"
              >
                <option value="both">Both / Anyone (Members & Visitors)</option>
                <option value="users">Registered Members Only</option>
                <option value="non-users">Non-Members Only</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Result Visibility
              </label>
              <select
                value={form.resultVisibility}
                onChange={e => setForm({ ...form, resultVisibility: e.target.value as any })}
                className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:border-teal-500 outline-none text-xs bg-white"
              >
                <option value="after_voting">After Voting</option>
                <option value="always">Always Visible (Before & After Voting)</option>
                <option value="after_closing">Only After Poll Closes</option>
                <option value="users_only">Registered Members Only</option>
                <option value="public">Public</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Opening Date (optional)
              </label>
              <input
                type="datetime-local"
                value={form.opensAt}
                onChange={e => setForm({ ...form, opensAt: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:border-teal-500 outline-none text-xs bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Closing Date (optional)
              </label>
              <input
                type="datetime-local"
                value={form.closesAt}
                onChange={e => setForm({ ...form, closesAt: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:border-teal-500 outline-none text-xs bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Link to Event (optional)
              </label>
              <select
                value={form.eventId}
                onChange={e => setForm({ ...form, eventId: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:border-teal-500 outline-none text-xs bg-white"
              >
                <option value="">No linked event</option>
                {events.map((evt: any) => (
                  <option key={evt.id} value={evt.id}>
                    {evt.title} ({evt.date})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Status
              </label>
              <select
                value={form.status}
                onChange={e => setForm({ ...form, status: e.target.value as any })}
                className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:border-teal-500 outline-none text-xs bg-white"
              >
                <option value="published">Published</option>
                <option value="draft">Draft</option>
                <option value="closed">Closed</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>

          {/* Toggles */}
          <div className="pt-2 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.allowVoteChange}
                onChange={e => setForm({ ...form, allowVoteChange: e.target.checked })}
                className="rounded border-gray-300 text-teal-600 focus:ring-teal-500"
              />
              <span className="font-medium text-gray-700">Allow vote change</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.isParticipation}
                onChange={e => setForm({ ...form, isParticipation: e.target.checked })}
                className="rounded border-gray-300 text-teal-600 focus:ring-teal-500"
              />
              <span className="font-medium text-gray-700">Participation poll</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.isAnonymous}
                onChange={e => setForm({ ...form, isAnonymous: e.target.checked })}
                className="rounded border-gray-300 text-teal-600 focus:ring-teal-500"
              />
              <span className="font-medium text-gray-700">Private / Anon votes</span>
            </label>
          </div>

          {error && <p role="alert" className="text-red-500 text-sm bg-red-50 px-4 py-2 rounded-lg">{error}</p>}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowPollModal(false)}
              className="flex-1 py-2.5 border border-gray-200 rounded-xl hover:bg-gray-50 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 bg-teal-500 text-white py-2.5 rounded-xl font-semibold hover:bg-teal-600 text-sm disabled:opacity-50"
            >
              {submitting ? 'Saving...' : editingPoll ? 'Update Poll' : 'Create Poll'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
