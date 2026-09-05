import { useState } from 'react';
import { Vote, Plus, Edit2, Trash2, CheckCircle2, Lock, Archive, Eye, Users } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export default function AdminPolls() {
  const {
    polls = [],
    openNewPoll,
    openEditPoll,
    handleSetPollStatus,
    handleDeletePoll,
    events,
  } = useApp();

  const [filter, setFilter] = useState<string>('all');

  const filteredPolls = polls.filter((p: any) => {
    if (filter === 'all') return true;
    return p.status === filter;
  });

  const getEventTitle = (eventId?: string) => {
    if (!eventId) return null;
    const evt = events.find((e: any) => e.id === eventId);
    return evt ? evt.title : 'Linked Event';
  };

  return (
    <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
      {/* Header */}
      <div className="px-6 py-4 border-b flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Vote className="text-teal-600" size={24} />
          <h2 className="text-xl font-bold text-gray-800">Polls & Opinions</h2>
        </div>
        <button
          onClick={openNewPoll}
          className="flex items-center gap-2 px-4 py-2 bg-teal-500 text-white rounded-lg text-sm hover:bg-teal-600 font-medium"
        >
          <Plus size={18} />
          <span>New Poll</span>
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="px-6 py-3 bg-gray-50/70 border-b flex gap-2 overflow-x-auto text-xs font-medium">
        {['all', 'published', 'draft', 'closed', 'archived'].map(tab => (
          <button
            key={tab}
            onClick={() => setFilter(tab)}
            className={`px-3 py-1.5 rounded-lg capitalize transition-colors ${
              filter === tab ? 'bg-teal-600 text-white' : 'text-gray-600 hover:bg-gray-200'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Polls List */}
      <div className="p-6 space-y-4">
        {filteredPolls.map((poll: any) => {
          const linkedEventTitle = getEventTitle(poll.eventId);
          const totalVotes = poll.totalVotes || 0;

          return (
            <div
              key={poll.id}
              className="border border-gray-100 rounded-xl p-5 hover:border-teal-200 transition-all space-y-3 bg-white shadow-sm"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-bold text-gray-800 text-base">{poll.title}</h3>
                    {/* Status Badge */}
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wider ${
                        poll.status === 'published'
                          ? 'bg-emerald-100 text-emerald-800'
                          : poll.status === 'draft'
                          ? 'bg-amber-100 text-amber-800'
                          : poll.status === 'closed'
                          ? 'bg-gray-100 text-gray-700'
                          : 'bg-purple-100 text-purple-700'
                      }`}
                    >
                      {poll.status}
                    </span>
                    {linkedEventTitle && (
                      <span className="bg-cyan-50 text-cyan-700 border border-cyan-200 px-2 py-0.5 rounded text-xs font-medium">
                        Linked: {linkedEventTitle}
                      </span>
                    )}
                    {poll.isParticipation && (
                      <span className="bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded text-xs font-medium">
                        Participation
                      </span>
                    )}
                  </div>
                  {poll.description && (
                    <p className="text-gray-500 text-xs whitespace-pre-wrap">{poll.description}</p>
                  )}
                  {poll.notes && (
                    <p className="text-gray-400 text-xs italic">Notes: {poll.notes}</p>
                  )}
                </div>

                {/* Action buttons */}
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <button
                    onClick={() => openEditPoll(poll)}
                    className="p-2 text-teal-600 hover:bg-teal-50 rounded-lg"
                    title="Edit Poll"
                    aria-label="Edit poll"
                  >
                    <Edit2 size={16} />
                  </button>
                  <button
                    onClick={() => handleDeletePoll(poll.id)}
                    className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                    title="Delete Poll"
                    aria-label="Delete poll"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>

              {/* Status quick toggles */}
              <div className="flex items-center justify-between border-t border-gray-100 pt-3 text-xs text-gray-500">
                <div className="flex items-center gap-4">
                  <span className="flex items-center gap-1 font-medium text-gray-700">
                    <Users size={14} className="text-teal-600" />
                    {totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}
                  </span>
                  <span>{poll.options?.length || 0} options</span>
                  <span>Audience: {poll.targetAudience || 'both'}</span>
                </div>

                <div className="flex items-center gap-1">
                  {poll.status !== 'published' && (
                    <button
                      onClick={() => handleSetPollStatus(poll.id, 'published')}
                      className="px-2.5 py-1 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded text-xs font-medium flex items-center gap-1"
                    >
                      <CheckCircle2 size={12} /> Publish
                    </button>
                  )}
                  {poll.status === 'published' && (
                    <button
                      onClick={() => handleSetPollStatus(poll.id, 'closed')}
                      className="px-2.5 py-1 text-amber-700 bg-amber-50 hover:bg-amber-100 rounded text-xs font-medium flex items-center gap-1"
                    >
                      <Lock size={12} /> Close
                    </button>
                  )}
                  {poll.status !== 'archived' && (
                    <button
                      onClick={() => handleSetPollStatus(poll.id, 'archived')}
                      className="px-2.5 py-1 text-gray-600 bg-gray-100 hover:bg-gray-200 rounded text-xs font-medium flex items-center gap-1"
                    >
                      <Archive size={12} /> Archive
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {filteredPolls.length === 0 && (
          <p className="text-gray-400 text-center py-10 text-sm">
            No polls found matching the filter.
          </p>
        )}
      </div>
    </div>
  );
}
