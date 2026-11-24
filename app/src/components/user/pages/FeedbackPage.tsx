import { useRef, useState, type FormEvent } from 'react';
import { MessageCircle, Send } from 'lucide-react';
import { callableErrorMessage, submitFeedbackFn } from '../../../libs/callables';
import { logError } from '../../../utils/logError';

const topics = [
  { value: 'feedback', label: 'General feedback' },
  { value: 'complaint', label: 'Complaint' },
  { value: 'suggestion', label: 'Suggestion' },
  { value: 'bug', label: 'Bug or feature not working' },
  { value: 'group', label: 'Group feedback' },
];

export default function FeedbackPage() {
  const [topic, setTopic] = useState('feedback');
  const [contactMode, setContactMode] = useState<'anonymous' | 'email'>('anonymous');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const busyRef = useRef(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyRef.current) return;
    setError('');
    setSubmitted(false);
    if (message.trim().length < 10) {
      setError('Please enter at least 10 characters of feedback.');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      await submitFeedbackFn({
        topic,
        contactMode,
        email: contactMode === 'email' ? email.trim() : '',
        message: message.trim(),
      });
      setMessage('');
      setSubmitted(true);
    } catch (err) {
      setError(callableErrorMessage(err, 'Could not send your feedback. Please try again.'));
      void logError(err, 'submitFeedback', { source: 'app/src/components/user/pages/FeedbackPage.tsx' });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-gray-100 bg-white p-6 shadow-sm sm:p-8">
      <h1 className="flex items-center gap-3 text-2xl font-bold text-gray-800">
        <MessageCircle className="text-teal-600" aria-hidden="true" /> Feedback
      </h1>
      <p className="mt-3 text-gray-700">
        Use this form for feedback, complaints, suggestions, found bugs, features that are not working, or feedback about the group.
      </p>
      <p className="mt-2 text-sm text-gray-600">You can send feedback without an account. Choose whether to include an email address for a response.</p>

      <form onSubmit={submit} className="mt-6 space-y-5">
        <div>
          <label htmlFor="feedback-topic" className="mb-1 block text-sm font-semibold text-gray-800">What is this about?</label>
          <select id="feedback-topic" value={topic} onChange={event => setTopic(event.target.value)}
            className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 focus:border-teal-600 focus:outline-none">
            {topics.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </div>

        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-gray-800">How should we contact you?</legend>
          <div className="space-y-2">
            <label className="flex items-center gap-3 text-sm text-gray-700">
              <input type="radio" name="feedback-contact" checked={contactMode === 'anonymous'}
                onChange={() => { setContactMode('anonymous'); setEmail(''); }} className="accent-teal-700" />
              Submit anonymously
            </label>
            <label className="flex items-center gap-3 text-sm text-gray-700">
              <input type="radio" name="feedback-contact" checked={contactMode === 'email'}
                onChange={() => setContactMode('email')} className="accent-teal-700" />
              Include my email for a response
            </label>
          </div>
        </fieldset>

        {contactMode === 'email' && <div>
          <label htmlFor="feedback-email" className="mb-1 block text-sm font-semibold text-gray-800">Email address</label>
          <input id="feedback-email" type="email" autoComplete="email" required maxLength={254} value={email}
            onChange={event => setEmail(event.target.value)}
            className="w-full rounded-lg border border-gray-300 px-4 py-2.5 focus:border-teal-600 focus:outline-none" />
          <p className="mt-1 text-xs text-gray-600">We will use this address to reply to this feedback. It will not subscribe you to newsletters.</p>
        </div>}

        <div>
          <label htmlFor="feedback-message" className="mb-1 block text-sm font-semibold text-gray-800">Your feedback</label>
          <textarea id="feedback-message" required minLength={10} maxLength={2000} rows={7} value={message}
            onChange={event => setMessage(event.target.value)} placeholder="Tell us what happened or what you would like to see."
            className="w-full rounded-lg border border-gray-300 px-4 py-3 focus:border-teal-600 focus:outline-none" />
          <p className="mt-1 text-right text-xs text-gray-600">{message.length}/2,000 characters</p>
        </div>

        {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {submitted && <p role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Thank you. Your feedback was received by the team.</p>}
        <button type="submit" disabled={busy}
          className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
          <Send size={18} aria-hidden="true" />{busy ? 'Sending...' : 'Send feedback'}
        </button>
      </form>
    </div>
  );
}
