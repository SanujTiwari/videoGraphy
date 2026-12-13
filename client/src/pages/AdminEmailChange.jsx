import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageHeader } from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../api';

const ACTION_COPY = {
  approve: {
    title: 'Approve Administrator Email Change?',
    description: 'Confirming will approve this change from your current email and send a verification link to your new administrator email.',
    buttonLabel: 'Confirm YES — Approve Change',
    buttonClass: 'bg-green-700 hover:bg-green-800 text-white',
  },
  reject: {
    title: 'Reject Administrator Email Change?',
    description: 'Confirming will cancel the pending email change request and keep your current administrator email unchanged.',
    buttonLabel: 'Confirm NO — Reject Change',
    buttonClass: 'bg-red-700 hover:bg-red-800 text-white',
  },
  'verify-new': {
    title: 'Verify New Administrator Email',
    description: 'Click below to complete your administrator email change. All active admin sessions will be signed out.',
    buttonLabel: 'Verify & Complete Email Change',
    buttonClass: 'gold-gradient-bg text-white',
  },
};

export const AdminEmailChange = () => {
  const [params] = useSearchParams();
  const { logout } = useAuth();
  const action = params.get('action') || '';
  const token = params.get('token') || '';
  const meta = ACTION_COPY[action];

  const [state, setState] = useState({ busy: false, message: '', error: '', completed: false });

  const handleConfirm = async () => {
    if (!token || !meta) return;
    setState({ busy: true, message: '', error: '', completed: false });
    try {
      if (action === 'verify-new') {
        const data = await apiRequest('/auth/admin/email-change/verify-new', {
          method: 'POST',
          body: JSON.stringify({ token }),
        });
        await logout();
        setState({ busy: false, message: data.message, error: '', completed: true });
      } else {
        const data = await apiRequest('/auth/admin/email-change/respond', {
          method: 'POST',
          body: JSON.stringify({ action, token }),
        });
        setState({ busy: false, message: data.message, error: '', completed: false });
      }
    } catch (err) {
      setState({ busy: false, message: '', error: err.message || 'Verification failed.', completed: false });
    }
  };

  return (
    <>
      <PageHeader eyebrow="Admin Security" title="Administrator Email Change" />
      <section className="max-w-md mx-auto px-4 py-12 sm:py-16">
        <div className="bg-white border border-gold-300/40 rounded-3xl p-6 sm:p-8 shadow-xl space-y-5 text-center">
          {!token || !meta ? (
            <>
              <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
                Invalid or incomplete email change link.
              </p>
              <Link to="/login" className="inline-block gold-gradient-bg text-white px-6 py-3 rounded-full text-sm font-semibold">
                Go to Sign In
              </Link>
            </>
          ) : state.message ? (
            <>
              <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded-xl px-4 py-3">
                {state.message}
              </p>
              <Link to="/login" className="inline-block gold-gradient-bg text-white px-6 py-3 rounded-full text-sm font-semibold">
                {state.completed ? 'Sign In with New Email' : 'Go to Sign In'}
              </Link>
            </>
          ) : (
            <>
              <h2 className="font-serif text-xl font-bold text-charcoal-900">{meta.title}</h2>
              <p className="text-sm text-charcoal-600 leading-relaxed">{meta.description}</p>
              {state.error && (
                <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
                  {state.error}
                </p>
              )}
              <button
                type="button"
                disabled={state.busy}
                onClick={handleConfirm}
                className={`w-full py-3.5 px-6 rounded-full text-sm font-semibold shadow-md disabled:opacity-50 ${meta.buttonClass}`}
              >
                {state.busy ? 'Processing…' : meta.buttonLabel}
              </button>
            </>
          )}
        </div>
      </section>
    </>
  );
};
