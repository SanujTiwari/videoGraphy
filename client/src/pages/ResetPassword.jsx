import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { apiRequest } from '../api';

export const ResetPassword = () => {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    if (!token) {
      setError('Reset token is missing from the link.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const data = await apiRequest('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, password, confirm_password: confirmPassword }),
      });
      setMessage(data.message || 'Password reset successful.');
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err.message || 'Could not reset password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow="Account Recovery" title="Reset Password" />
      <section className="max-w-md mx-auto px-4 py-12 sm:py-16">
        <div className="bg-white border border-gold-300/40 rounded-3xl p-6 sm:p-8 shadow-xl space-y-5">
          {!message ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-charcoal-600 uppercase tracking-wider">New Password</span>
                <div className="relative">
                  <Lock className="w-4 h-4 text-charcoal-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type="password"
                    placeholder="At least 8 characters"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-gold-300/60 focus:border-gold-500 focus:outline-none text-sm"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={busy}
                  />
                </div>
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-charcoal-600 uppercase tracking-wider">Confirm New Password</span>
                <div className="relative">
                  <Lock className="w-4 h-4 text-charcoal-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type="password"
                    placeholder="Re-enter new password"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-gold-300/60 focus:border-gold-500 focus:outline-none text-sm"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={busy}
                  />
                </div>
              </label>
              {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5">{error}</p>}
              <button type="submit" disabled={busy} className="w-full gold-gradient-bg text-white py-3.5 rounded-full font-semibold shadow-md disabled:opacity-50">
                {busy ? 'Updating...' : 'Set New Password'}
              </button>
            </form>
          ) : (
            <div className="space-y-4 text-center">
              <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded-xl px-4 py-3">{message}</p>
              <Link to="/login" className="inline-block gold-gradient-bg text-white px-6 py-3 rounded-full text-sm font-semibold">
                Sign In
              </Link>
            </div>
          )}
        </div>
      </section>
    </>
  );
};
