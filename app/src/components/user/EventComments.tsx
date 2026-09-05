import { useState, useEffect, useCallback } from 'react';
import { MessageSquare, Send, Trash2, Edit2, Flag, Loader, Check, UserCheck, EyeOff } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  getEventCommentsFn,
  submitEventCommentFn,
  editEventCommentFn,
  deleteEventCommentFn,
  callableErrorMessage,
} from '../../libs/callables';
import { LIMITS, detectMalicious } from '../../utils/sanitize';
import { logError } from '../../utils/logError';

interface EventCommentsProps {
  eventId: string;
  eventTitle: string;
}

interface CommentItem {
  id: string;
  eventId: string;
  userId: string;
  author: string;
  authorUserName?: string;
  isAnonymous?: boolean;
  text: string;
  createdAt?: string | null;
  updatedAt?: string | null;
  isEdited?: boolean;
  flagged?: boolean;
  status?: string;
  isOwner?: boolean;
  realAuthor?: {
    name?: string;
    userName?: string;
    userId?: string;
  };
}

export default function EventComments({ eventId, eventTitle }: EventCommentsProps) {
  const { currentUser, isAdmin, setShowAuthModal, openReportDialog } = useApp();

  const [comments, setComments] = useState<CommentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);

  const [commentText, setCommentText] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState(false);

  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [editAnonymous, setEditAnonymous] = useState(false);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState('');

  const loadComments = useCallback(async (cursor?: string | null) => {
    try {
      const res: any = await getEventCommentsFn({
        eventId,
        limit: 10,
        startAfterId: cursor || undefined,
      });
      const data = res?.data || {};
      const fetched: CommentItem[] = data.comments || [];
      if (cursor) {
        setComments(prev => [...prev, ...fetched]);
      } else {
        setComments(fetched);
      }
      setHasMore(!!data.hasMore);
      setNextCursor(data.nextCursor || null);
    } catch (err) {
      logError(err, 'EventComments-load', { eventId });
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [eventId]);

  useEffect(() => {
    loadComments();
  }, [loadComments]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    await loadComments(nextCursor);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      setShowAuthModal(true);
      return;
    }

    const trimmed = commentText.trim();
    if (!trimmed) {
      setSubmitError('Please enter a comment.');
      return;
    }
    const check = detectMalicious(trimmed);
    if (check.blocked) {
      setSubmitError(`Comment blocked: ${check.reason}`);
      return;
    }

    setSubmitting(true);
    setSubmitError('');

    try {
      await submitEventCommentFn({
        eventId,
        text: trimmed,
        isAnonymous,
      });
      setCommentText('');
      setIsAnonymous(false);
      setSubmitSuccess(true);
      setTimeout(() => setSubmitSuccess(false), 2500);
      await loadComments();
    } catch (err) {
      setSubmitError(callableErrorMessage(err, 'Could not post comment. Please try again.'));
      logError(err, 'EventComments-submit', { eventId });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartEdit = (comment: CommentItem) => {
    setEditingCommentId(comment.id);
    setEditText(comment.text);
    setEditAnonymous(comment.isAnonymous === true);
    setEditError('');
  };

  const handleSaveEdit = async (commentId: string) => {
    const trimmed = editText.trim();
    if (!trimmed) {
      setEditError('Comment cannot be empty.');
      return;
    }
    const check = detectMalicious(trimmed);
    if (check.blocked) {
      setEditError(`Edit blocked: ${check.reason}`);
      return;
    }

    setEditSubmitting(true);
    setEditError('');

    try {
      await editEventCommentFn({
        commentId,
        text: trimmed,
        isAnonymous: editAnonymous,
      });
      setEditingCommentId(null);
      await loadComments();
    } catch (err) {
      setEditError(callableErrorMessage(err, 'Could not update comment. Please try again.'));
      logError(err, 'EventComments-edit', { commentId });
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleDelete = async (commentId: string) => {
    if (!window.confirm('Are you sure you want to delete this comment?')) return;
    try {
      await deleteEventCommentFn({ commentId });
      setComments(prev => prev.filter(c => c.id !== commentId));
    } catch (err) {
      logError(err, 'EventComments-delete', { commentId });
    }
  };

  const handleReport = (comment: CommentItem) => {
    openReportDialog({
      type: 'comment',
      commentId: comment.id,
      eventId,
      authorName: comment.author,
      text: comment.text,
    });
  };

  return (
    <div className="mt-4 pt-4 border-t border-gray-100 space-y-4" aria-label={`Comments for ${eventTitle}`}>
      <div className="flex items-center gap-2 text-sm font-semibold text-gray-700">
        <MessageSquare size={16} className="text-teal-600" />
        <span>Questions & Discussion ({comments.length})</span>
      </div>

      {/* New Comment Box */}
      {currentUser ? (
        <form onSubmit={handleSubmit} className="bg-gray-50/70 rounded-xl p-3 border border-gray-200/80 space-y-2">
          <label htmlFor={`comment-input-${eventId}`} className="sr-only">
            Add a question or comment
          </label>
          <textarea
            id={`comment-input-${eventId}`}
            rows={2}
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            maxLength={LIMITS.eventComment}
            placeholder="Ask a question or leave a comment for the organizers..."
            className="w-full px-3 py-2 text-sm bg-white rounded-lg border border-gray-200 focus:border-teal-500 outline-none resize-none"
            aria-describedby={`comment-limit-${eventId}`}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
            <label className="flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isAnonymous}
                onChange={(e) => setIsAnonymous(e.target.checked)}
                className="rounded border-gray-300 text-teal-600 focus:ring-teal-500"
              />
              <span className="flex items-center gap-1">
                <EyeOff size={13} />
                Post anonymously
              </span>
            </label>
            <span id={`comment-limit-${eventId}`}>
              {commentText.length} / {LIMITS.eventComment}
            </span>
          </div>
          {isAnonymous && (
            <p className="text-[11px] text-gray-400 italic">
              Your name will be hidden from members. Admins can see the author for moderation purposes.
            </p>
          )}

          {submitError && (
            <p role="alert" className="text-xs text-red-600 bg-red-50 p-2 rounded-md">
              {submitError}
            </p>
          )}

          <div className="flex items-center justify-between pt-1">
            {submitSuccess && (
              <span className="text-xs text-emerald-600 flex items-center gap-1" role="status">
                <Check size={14} /> Comment posted!
              </span>
            )}
            <div className="ml-auto">
              <button
                type="submit"
                disabled={submitting || !commentText.trim()}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 text-white text-xs font-medium rounded-lg hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                aria-label="Post comment"
              >
                {submitting ? <Loader size={13} className="animate-spin" /> : <Send size={13} />}
                <span>Post</span>
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="bg-teal-50/60 border border-teal-100 rounded-xl p-3 text-center text-xs text-teal-800 flex items-center justify-between gap-2">
          <span>Signed in members can post questions and comments.</span>
          <button
            onClick={() => setShowAuthModal(true)}
            className="px-3 py-1 bg-teal-600 text-white rounded-lg font-medium hover:bg-teal-700 whitespace-nowrap"
          >
            Sign In
          </button>
        </div>
      )}

      {/* Comments List */}
      {loading ? (
        <div className="py-4 text-center text-xs text-gray-400 flex items-center justify-center gap-2" role="status">
          <Loader size={14} className="animate-spin text-teal-600" />
          <span>Loading comments...</span>
        </div>
      ) : comments.length === 0 ? (
        <p className="text-center text-xs text-gray-400 py-3">No questions or comments yet.</p>
      ) : (
        <div className="space-y-2.5" role="feed" aria-label="Comment list">
          {comments.map((comment) => (
            <article
              key={comment.id}
              className="bg-white border border-gray-100 rounded-xl p-3 text-xs shadow-2xl/5 space-y-1.5"
              aria-label={`Comment by ${comment.author}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-semibold text-gray-800">{comment.author}</span>
                  {comment.authorUserName && (
                    <span className="text-gray-400">@{comment.authorUserName}</span>
                  )}
                  {comment.isAnonymous && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-600">
                      <EyeOff size={10} /> Anon
                    </span>
                  )}
                  {/* Admin transparency notice if anonymous */}
                  {isAdmin && comment.isAnonymous && comment.realAuthor?.name && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] bg-amber-50 text-amber-700 border border-amber-200">
                      <UserCheck size={10} /> Author: {comment.realAuthor.name}
                      {comment.realAuthor.userName ? ` (@${comment.realAuthor.userName})` : ''}
                    </span>
                  )}
                  {comment.createdAt && (
                    <time className="text-[10px] text-gray-400 ml-1">
                      {new Date(comment.createdAt).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </time>
                  )}
                  {comment.isEdited && (
                    <span className="text-[10px] text-gray-400 italic">(edited)</span>
                  )}
                  {comment.status === 'pending' && (
                    <span className="text-[10px] text-orange-600 bg-orange-50 px-1 rounded">Pending review</span>
                  )}
                </div>

                {/* Actions */}
                <div className="flex items-center gap-1">
                  {comment.isOwner && editingCommentId !== comment.id && (
                    <>
                      <button
                        onClick={() => handleStartEdit(comment)}
                        className="text-gray-400 hover:text-teal-600 p-1 rounded"
                        aria-label="Edit your comment"
                      >
                        <Edit2 size={13} />
                      </button>
                      <button
                        onClick={() => handleDelete(comment.id)}
                        className="text-gray-400 hover:text-red-600 p-1 rounded"
                        aria-label="Delete your comment"
                      >
                        <Trash2 size={13} />
                      </button>
                    </>
                  )}
                  {!comment.isOwner && (
                    <button
                      onClick={() => handleReport(comment)}
                      disabled={comment.flagged}
                      className={`p-1 rounded ${
                        comment.flagged ? 'text-red-400' : 'text-gray-400 hover:text-red-500'
                      }`}
                      aria-label="Report comment"
                      title={comment.flagged ? 'Reported' : 'Report this comment'}
                    >
                      <Flag size={13} className={comment.flagged ? 'fill-red-400' : ''} />
                    </button>
                  )}
                </div>
              </div>

              {/* Editing Form or Text */}
              {editingCommentId === comment.id ? (
                <div className="space-y-2 pt-1">
                  <textarea
                    rows={2}
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    maxLength={LIMITS.eventComment}
                    className="w-full px-2.5 py-1.5 text-xs bg-white rounded border border-gray-200 focus:border-teal-500 outline-none resize-none"
                    aria-label="Edit comment text"
                  />
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-1.5 text-[11px] text-gray-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editAnonymous}
                        onChange={(e) => setEditAnonymous(e.target.checked)}
                        className="rounded border-gray-300 text-teal-600 focus:ring-teal-500"
                      />
                      <span>Post anonymously</span>
                    </label>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setEditingCommentId(null)}
                        className="px-2 py-1 text-gray-600 hover:bg-gray-100 rounded text-[11px]"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => handleSaveEdit(comment.id)}
                        disabled={editSubmitting || !editText.trim()}
                        className="px-2.5 py-1 bg-teal-600 text-white rounded text-[11px] font-medium hover:bg-teal-700 disabled:opacity-50"
                      >
                        {editSubmitting ? 'Saving...' : 'Save'}
                      </button>
                    </div>
                  </div>
                  {editError && <p className="text-[11px] text-red-600">{editError}</p>}
                </div>
              ) : (
                <p className="text-gray-700 text-xs whitespace-pre-wrap leading-relaxed">{comment.text}</p>
              )}
            </article>
          ))}

          {/* Batch loading / Load more */}
          {hasMore && (
            <div className="text-center pt-2">
              <button
                onClick={handleLoadMore}
                disabled={loadingMore}
                className="text-xs text-teal-600 hover:text-teal-700 font-medium disabled:opacity-50"
              >
                {loadingMore ? 'Loading more comments...' : 'Load older comments'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
