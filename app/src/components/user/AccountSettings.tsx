import { useState } from 'react';
import { KeyRound, Mail, Trash2, User, Check, Loader2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { requestPasswordReset, updateDisplayName } from '../../services/accountService';
import { AccountError } from '../../services/accountErrors';
import { logError } from '../../utils/logError';
import ChangeEmailModal from '../modals/ChangeEmailModal';
import DeleteAccountModal from '../modals/DeleteAccountModal';

export default function AccountSettings() {
  const { currentUser } = useApp();

  // Name editing
  const [editingName, setEditingName] = useState(false);
  const [nameValue, setNameValue] = useState('');
  const [nameSaving, setNameSaving] = useState(false);
  const [nameError, setNameError] = useState('');
  const [nameSaved, setNameSaved] = useState(false);

  // Password reset
  const [resetStatus, setResetStatus] = useState('idle');    // idle | sending | sent | error
  const [resetError, setResetError] = useState('');

  // Modals
  const [showChangeEmail, setShowChangeEmail] = useState(false);
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);

  if (!currentUser) return null;

  const handleStartEditName = () => {
    setNameValue(currentUser.name || '');
    setEditingName(true);
    setNameError('');
    setNameSaved(false);
  };

  const handleSaveName = async () => {
    setNameError('');
    setNameSaving(true);
    try {
      await updateDisplayName(nameValue);
      setEditingName(false);
      setNameSaved(true);
      setTimeout(() => setNameSaved(false), 3000);
    } catch (err) {
      setNameError(err instanceof AccountError ? err.message : 'Could not update name.');
      logError(err, 'AccountSettings-saveName');
    } finally {
      setNameSaving(false);
    }
  };

  const handlePasswordReset = async () => {
    if (!currentUser.email) return;
    setResetStatus('sending');
    setResetError('');
    try {
      await requestPasswordReset(currentUser.email);
      setResetStatus('sent');
    } catch (err) {
      setResetStatus('error');
      setResetError(err instanceof AccountError ? err.message : 'Could not send reset email.');
      logError(err, 'AccountSettings-passwordReset');
    }
  };

  return (
    <>
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-100">
          <h3 className="text-lg font-bold text-gray-800">Account Settings</h3>
        </div>

        <div className="divide-y divide-gray-50">
          {/* ── Display Name ── */}
          <div className="px-6 py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <User size={18} className="text-gray-400" />
                <div>
                  <p className="text-xs text-gray-500">Display Name</p>
                  {editingName ? (
                    <div className="flex items-center gap-2 mt-1">
                      <input type="text" value={nameValue} onChange={e => setNameValue(e.target.value)}
                        maxLength={100}
                        className="px-3 py-1.5 rounded-lg border border-gray-200 focus:border-teal-500 outline-none text-sm w-56" />
                      <button onClick={handleSaveName} disabled={nameSaving || !nameValue.trim()}
                        className="px-3 py-1.5 bg-teal-500 text-white rounded-lg text-xs font-semibold hover:bg-teal-600 disabled:opacity-50">
                        {nameSaving ? <Loader2 size={14} className="animate-spin" /> : 'Save'}
                      </button>
                      <button onClick={() => setEditingName(false)} className="text-xs text-gray-400 hover:text-gray-600">Cancel</button>
                    </div>
                  ) : (
                    <p className="text-sm font-medium text-gray-800">
                      {currentUser.name || 'Not set'}
                      {nameSaved && <span className="ml-2 text-emerald-500 text-xs"><Check size={12} className="inline" /> Saved</span>}
                    </p>
                  )}
                  {nameError && <p className="text-xs text-red-500 mt-1">{nameError}</p>}
                </div>
              </div>
              {!editingName && (
                <button onClick={handleStartEditName} className="text-xs text-teal-600 hover:text-teal-700 font-medium">Edit</button>
              )}
            </div>
          </div>

          {/* ── Email ── */}
          <div className="px-6 py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Mail size={18} className="text-gray-400" />
                <div>
                  <p className="text-xs text-gray-500">Email Address</p>
                  <p className="text-sm font-medium text-gray-800">{currentUser.email}</p>
                </div>
              </div>
              <button onClick={() => setShowChangeEmail(true)}
                className="text-xs text-teal-600 hover:text-teal-700 font-medium">
                Change
              </button>
            </div>
          </div>

          {/* ── Password ── */}
          <div className="px-6 py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <KeyRound size={18} className="text-gray-400" />
                <div>
                  <p className="text-xs text-gray-500">Password</p>
                  <p className="text-sm text-gray-600">••••••••</p>
                  {resetStatus === 'sent' && <p className="text-xs text-emerald-600 mt-0.5">✓ Reset email sent — check your inbox.</p>}
                  {resetStatus === 'error' && <p className="text-xs text-red-500 mt-0.5">{resetError}</p>}
                </div>
              </div>
              <button onClick={handlePasswordReset} disabled={resetStatus === 'sending'}
                className="text-xs text-teal-600 hover:text-teal-700 font-medium disabled:opacity-50">
                {resetStatus === 'sending' ? 'Sending…' : 'Reset Password'}
              </button>
            </div>
          </div>
        </div>

        {/* ── Danger Zone ── */}
        <div className="px-6 py-5 bg-red-50/50 border-t border-red-100">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Trash2 size={18} className="text-red-400" />
              <div>
                <p className="text-sm font-semibold text-red-700">Delete Account</p>
                <p className="text-xs text-red-500">Permanently remove your account and all associated data.</p>
              </div>
            </div>
            <button onClick={() => setShowDeleteAccount(true)}
              className="px-4 py-2 bg-red-100 text-red-700 rounded-xl text-xs font-semibold hover:bg-red-200 transition-colors">
              Delete Account
            </button>
          </div>
        </div>
      </div>

      <ChangeEmailModal open={showChangeEmail} currentEmail={currentUser.email} onClose={() => setShowChangeEmail(false)} />
      <DeleteAccountModal open={showDeleteAccount} onClose={() => setShowDeleteAccount(false)} />
    </>
  );
}