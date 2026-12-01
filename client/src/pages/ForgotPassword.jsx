import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { apiRequest } from '../api';

export const ForgotPassword = () => {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const data = await apiRequest('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      setMessage(data.message || 'If an account exists for this email, a password reset link has been sent.');
    } catch (err) {
      setError(err.message || 'Could not process request.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow="Account Recovery" title="Forgot Password" />
      <section className="max-w-md mx-auto px-4 py-12 sm:py-16">
        <div className="bg-white border border-gold-300/40 rounded-3xl p-6 sm:p-8 shadow-xl space-y-5">
          <p className="text-sm text-charcoal-600 leading-relaxed">
            Enter your account email address and we will send you a secure, single-use link to reset your password.
          </p>
          <form onSubmit={handleSubmit} className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-charcoal-600 uppercase tracking-wider">Email Address</span>
              <div className="relative">
                <Mail className="w-4 h-4 text-charcoal-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  required
                  type="email"
                  placeholder="name@example.com"
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-gold-300/60 focus:border-gold-500 focus:outline-none text-sm"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={busy}
                />
              </div>
            </label>
            {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5">{error}</p>}
            {message && <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded-xl px-4 py-2.5">{message}</p>}
            <button type="submit" disabled={busy} className="w-full gold-gradient-bg text-white py-3.5 rounded-full font-semibold shadow-md disabled:opacity-50">
              {busy ? 'Sending...' : 'Send Reset Link'}
            </button>
          </form>
          <div className="text-center">
            <Link to="/login" className="text-xs text-gold-700 hover:underline font-medium">Back to Sign In</Link>
          </div>
        </div>
      </section>
    </>
  );
};
