import { useState } from 'react';
import { sendEmailVerification } from 'firebase/auth';
import { auth } from '../../firebase';
import { useApp } from '../../context/AppContext';
import { PUBLIC_DOCUMENTS_ENABLED } from '../../features';

export default function VerifyEmailBanner() {
  const { currentUser, setCurrentUser, setAuthMode, setAuthForm, setShowAuthModal } = useApp();
  const [message, setMessage] = useState('');
  if (!currentUser || currentUser.emailVerified === true) return null;

  const refresh = async () => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      await user.reload();
      await user.getIdToken(true);
      setCurrentUser({ ...currentUser, emailVerified: user.emailVerified === true });
      setMessage(user.emailVerified ? 'Email verified. You can now participate.' : 'Your email is not verified yet.');
    } catch {
      setMessage('Could not check verification. Please try again.');
    }
  };

  const resend = async () => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      await sendEmailVerification(user);
      setMessage('Verification email sent. Check your inbox and spam folder.');
    } catch {
      setMessage('Could not send the email right now. Please try again later.');
    }
  };

  const completeSetup = () => {
    setAuthForm((previous: Record<string, string>) => ({ ...previous, email: currentUser.email || '' }));
    setAuthMode('signup');
    setShowAuthModal(true);
  };

  return (
    <div className="mx-6 mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950" role="status">
      <p>{currentUser.userName
        ? PUBLIC_DOCUMENTS_ENABLED
          ? 'Verify your email address before posting, commenting, voting, RSVPing, or uploading documents.'
          : 'Verify your email address before posting, commenting, voting, or RSVPing.'
        : 'Your account setup is incomplete. Complete your profile before participating.'}</p>
      <div className="mt-2 flex flex-wrap gap-3">
        {!currentUser.userName && <button type="button" className="underline" onClick={completeSetup}>Complete profile</button>}
        <button type="button" className="underline" onClick={resend}>Resend verification email</button>
        <button type="button" className="underline" onClick={refresh}>I verified my email</button>
      </div>
      {message && <p className="mt-2">{message}</p>}
    </div>
  );
}
