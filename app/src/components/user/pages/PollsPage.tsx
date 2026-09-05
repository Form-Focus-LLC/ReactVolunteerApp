import { useState, useEffect, useCallback } from 'react';
import { Vote, CheckCircle, Clock, AlertCircle, BarChart3, Lock, Loader, Calendar } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { getPollResultsFn, castPollVoteFn, callableErrorMessage } from '../../../libs/callables';
import { getVisitorId } from '../../../utils/visitor';
import { logError } from '../../../utils/logError';

interface PollOption {
  id: string;
  text: string;
}

interface PollItem {
  id: string;
  title: string;
  description?: string;
  options: PollOption[];
  targetAudience?: string;
  resultVisibility?: string;
  isParticipation?: boolean;
  allowVoteChange?: boolean;
  isAnonymous?: boolean;
  eventId?: string;
  opensAt?: string;
  closesAt?: string;
  status?: string;
}

interface PollResultData {
  canViewResults: boolean;
  hasVoted: boolean;
  votedOptionId: string | null;
  totalVotes: number | null;
  optionVotes: Record<string, number> | null;
}

function SinglePollCard({
  poll,
  isHighlighted,
  onNavigateToEvent,
}: {
  poll: PollItem;
  isHighlighted?: boolean;
  onNavigateToEvent?: (eventId: string) => void;
}) {
  const { currentUser, setShowAuthModal, events = [] } = useApp();

  const [selectedOptionId, setSelectedOptionId] = useState<string>('');
  const [results, setResults] = useState<PollResultData | null>(null);
  const [loadingResults, setLoadingResults] = useState(true);
  const [voting, setVoting] = useState(false);
  const [voteError, setVoteError] = useState('');
  const [voteSuccess, setVoteSuccess] = useState(false);

  const visitorId = getVisitorId();

  // Voting totals must ALWAYS be pulled from a Firebase callable, never client side!
  const loadResults = useCallback(async () => {
    try {
      const res: any = await getPollResultsFn({
        pollId: poll.id,
        visitorId,
      });
      const data: PollResultData = res?.data || {
        canViewResults: false,
        hasVoted: false,
        votedOptionId: null,
        totalVotes: null,
        optionVotes: null,
      };
      setResults(data);
      if (data.votedOptionId) {
        setSelectedOptionId(data.votedOptionId);
      }
    } catch (err) {
      logError(err, 'SinglePollCard-loadResults', { pollId: poll.id });
    } finally {
      setLoadingResults(false);
    }
  }, [poll.id, visitorId]);

  useEffect(() => {
    loadResults();
  }, [loadResults]);

  // Determine state
  const [now] = useState(() => Date.now());
  const opensAtTime = poll.opensAt ? new Date(poll.opensAt).getTime() : null;
  const closesAtTime = poll.closesAt ? new Date(poll.closesAt).getTime() : null;

  const isUpcoming = opensAtTime !== null && !isNaN(opensAtTime) && now < opensAtTime;
  const isClosed = poll.status === 'closed' || (closesAtTime !== null && !isNaN(closesAtTime) && now > closesAtTime);
  const isOpen = poll.status === 'published' && !isUpcoming && !isClosed;

  const requiresAuth = poll.targetAudience === 'users';
  const canVoteNow = isOpen && (!requiresAuth || !!currentUser);

  const handleVote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOptionId) return;

    if (requiresAuth && !currentUser) {
      setShowAuthModal(true);
      return;
    }

    setVoting(true);
    setVoteError('');

    try {
      await castPollVoteFn({
        pollId: poll.id,
        optionId: selectedOptionId,
        visitorId,
      });
      setVoteSuccess(true);
      setTimeout(() => setVoteSuccess(false), 3000);
      await loadResults();
    } catch (err) {
      setVoteError(callableErrorMessage(err, 'Failed to submit vote. Please try again.'));
      logError(err, 'SinglePollCard-vote', { pollId: poll.id });
    } finally {
      setVoting(false);
    }
  };

  const linkedEvent = poll.eventId ? events.find((e: any) => e.id === poll.eventId) : null;

  return (
    <article
      id={`poll-${poll.id}`}
      className={`border rounded-2xl p-6 transition-all bg-white shadow-sm space-y-4 ${
        isHighlighted ? 'ring-2 ring-teal-500 border-teal-300' : 'border-gray-100 hover:border-teal-200'
      }`}
      aria-label={`Poll: ${poll.title}`}
    >
      {/* Header & Badges */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-1 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-lg font-bold text-gray-800">{poll.title}</h3>
            {/* Communication of States */}
            {isOpen && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                <CheckCircle size={12} /> Voting Open
              </span>
            )}
            {isUpcoming && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800">
                <Clock size={12} /> Upcoming (Opens {new Date(poll.opensAt!).toLocaleDateString()})
              </span>
            )}
            {isClosed && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700">
                <Lock size={12} /> Closed
              </span>
            )}
            {results?.hasVoted && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-100 text-purple-800">
                <CheckCircle size={12} /> Voted
              </span>
            )}
          </div>
          {poll.description && (
            <p className="text-gray-600 text-sm whitespace-pre-wrap">{poll.description}</p>
          )}
        </div>

        {linkedEvent && onNavigateToEvent && (
          <button
            onClick={() => onNavigateToEvent(linkedEvent.id)}
            className="flex items-center gap-1.5 text-xs text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200 px-3 py-1 rounded-lg transition-colors"
          >
            <Calendar size={13} />
            <span>Event: {linkedEvent.title}</span>
          </button>
        )}
      </div>

      {/* Date indicators */}
      {(poll.opensAt || poll.closesAt) && (
        <div className="flex items-center gap-4 text-xs text-gray-500 pt-1">
          {poll.opensAt && (
            <span>Opens: {new Date(poll.opensAt).toLocaleDateString()}</span>
          )}
          {poll.closesAt && (
            <span>Closes: {new Date(poll.closesAt).toLocaleDateString()}</span>
          )}
        </div>
      )}

      {/* Voting Form */}
      {canVoteNow && (!results?.hasVoted || poll.allowVoteChange) && (
        <form onSubmit={handleVote} className="space-y-3 pt-2">
          <p className="text-xs font-semibold text-gray-700">
            {results?.hasVoted ? 'Change your vote:' : 'Select an option to cast your vote:'}
          </p>
          <div className="space-y-2" role="radiogroup" aria-label={`Options for ${poll.title}`}>
            {poll.options.map((opt) => (
              <label
                key={opt.id}
                className={`flex items-center gap-3 p-3 rounded-xl border text-sm cursor-pointer transition-all ${
                  selectedOptionId === opt.id
                    ? 'border-teal-500 bg-teal-50/50 text-teal-900 font-medium'
                    : 'border-gray-200 hover:border-gray-300 text-gray-700'
                }`}
              >
                <input
                  type="radio"
                  name={`poll-${poll.id}`}
                  value={opt.id}
                  checked={selectedOptionId === opt.id}
                  onChange={() => setSelectedOptionId(opt.id)}
                  className="w-4 h-4 text-teal-600 focus:ring-teal-500"
                />
                <span>{opt.text}</span>
              </label>
            ))}
          </div>

          {voteError && (
            <p role="alert" className="text-xs text-red-600 bg-red-50 p-2.5 rounded-lg flex items-center gap-1.5">
              <AlertCircle size={14} />
              {voteError}
            </p>
          )}

          <div className="flex items-center justify-between pt-1">
            {voteSuccess && (
              <span className="text-xs text-emerald-600 font-medium flex items-center gap-1">
                <CheckCircle size={14} /> Vote recorded!
              </span>
            )}
            <button
              type="submit"
              disabled={voting || !selectedOptionId}
              className="ml-auto px-5 py-2 bg-teal-600 text-white rounded-xl text-xs font-semibold hover:bg-teal-700 disabled:opacity-50 transition-colors flex items-center gap-2"
            >
              {voting ? <Loader size={14} className="animate-spin" /> : null}
              <span>{results?.hasVoted ? 'Update Vote' : 'Submit Vote'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Auth requirement reminder */}
      {isOpen && requiresAuth && !currentUser && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-3 text-xs flex items-center justify-between gap-3">
          <span>This poll is for registered volunteer members only.</span>
          <button
            onClick={() => setShowAuthModal(true)}
            className="px-3 py-1 bg-amber-600 text-white rounded-lg font-medium hover:bg-amber-700 whitespace-nowrap"
          >
            Sign In to Vote
          </button>
        </div>
      )}

      {/* Results Section */}
      <div className="border-t border-gray-100 pt-4">
        {loadingResults ? (
          <div className="flex items-center gap-2 text-xs text-gray-400 py-2">
            <Loader size={14} className="animate-spin text-teal-600" />
            <span>Loading totals from server...</span>
          </div>
        ) : results?.canViewResults ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs text-gray-600 font-medium">
              <span className="flex items-center gap-1">
                <BarChart3 size={14} className="text-teal-600" />
                Results
              </span>
              <span>Total Votes: {results.totalVotes || 0}</span>
            </div>

            <div className="space-y-2">
              {poll.options.map((opt) => {
                const count = results.optionVotes?.[opt.id] || 0;
                const total = results.totalVotes || 0;
                const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                const isSelected = results.votedOptionId === opt.id;

                return (
                  <div key={opt.id} className="space-y-1">
                    <div className="flex justify-between text-xs text-gray-700">
                      <span className={isSelected ? 'font-bold text-teal-800' : ''}>
                        {opt.text} {isSelected && '(Your vote)'}
                      </span>
                      <span className="font-medium text-gray-500">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full bg-gray-100 h-2.5 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          isSelected ? 'bg-teal-600' : 'bg-teal-400/80'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <p className="text-xs text-gray-400 italic">
            {poll.resultVisibility === 'after_voting'
              ? 'Results will be visible after you vote.'
              : poll.resultVisibility === 'after_closing'
              ? 'Results will be published after the poll closes.'
              : poll.resultVisibility === 'users_only'
              ? 'Results are visible to registered members only.'
              : 'Results are currently hidden.'}
          </p>
        )}
      </div>
    </article>
  );
}

export default function PollsPage() {
  const { polls = [], setPage, setSelectedEventId } = useApp();

  // Find pollId from window.location.pathname if present
  const [selectedPollId, setSelectedPollId] = useState<string | null>(null);

  useEffect(() => {
    const match = window.location.pathname.match(/^\/polls\/([^/]+)$/);
    if (match) {
      setSelectedPollId(match[1]);
    }
  }, []);

  const handleNavigateToEvent = (eventId: string) => {
    if (setSelectedEventId) setSelectedEventId(eventId);
    setPage('calendar');
    window.history.pushState(null, '', `/events/${eventId}`);
  };

  // Only published or closed polls are shown to users
  const publicPolls = polls.filter((p: any) => p.status === 'published' || p.status === 'closed');

  return (
    <div className="bg-white rounded-2xl p-6 sm:p-8 shadow-sm border border-gray-100 space-y-6">
      <div className="flex items-center gap-3">
        <Vote className="text-teal-600" size={28} />
        <div>
          <h2 className="text-2xl font-bold text-gray-800">Community Polls</h2>
          <p className="text-sm text-gray-500">Share your opinion on local projects and events.</p>
        </div>
      </div>

      {publicPolls.length === 0 ? (
        <div className="text-center py-12 text-gray-400 space-y-2">
          <Vote size={40} className="mx-auto text-gray-300" />
          <p className="text-base">No active polls right now.</p>
          <p className="text-xs">Check back soon for upcoming community votes!</p>
        </div>
      ) : (
        <div className="space-y-6">
          {publicPolls.map((poll: any) => (
            <SinglePollCard
              key={poll.id}
              poll={poll}
              isHighlighted={selectedPollId === poll.id}
              onNavigateToEvent={handleNavigateToEvent}
            />
          ))}
        </div>
      )}
    </div>
  );
}
