import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageHeader } from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../api';

export const AdminEmailChange = () => {
  const [params] = useSearchParams();
  const { logout } = useAuth();
  const action = params.get('action') || '';
  const token = params.get('token') || '';
  const ranRef = useRef(false);

  const [state, setState] = useState({ loading: true, message: '', error: '', completed: false });

  useEffect(() => {
    if (ranRef.current) return;
    ranRef.current = true;

    const run = async () => {
      if (!token || !['approve', 'reject', 'verify-new'].includes(action)) {
        setState({ loading: false, message: '', error: 'Invalid or incomplete email change link.', completed: false });
        return;
      }
      try {
        let data;
        if (action === 'verify-new') {
          data = await apiRequest('/auth/admin/email-change/verify-new', {
            method: 'POST',
            body: JSON.stringify({ token }),
          });
          await logout();
          setState({ loading: false, message: data.message, error: '', completed: true });
        } else {
          data = await apiRequest('/auth/admin/email-change/respond', {
            method: 'POST',
            body: JSON.stringify({ action, token }),
          });
          setState({ loading: false, message: data.message, error: '', completed: false });
        }
      } catch (err) {
        setState({ loading: false, message: '', error: err.message || 'Verification failed.', completed: false });
      }
    };
    run();
  }, [action, token, logout]);

  return (
    <>
      <PageHeader eyebrow="Admin Security" title="Administrator Email Change" />
      <section className="max-w-md mx-auto px-4 py-12 sm:py-16">
        <div className="bg-white border border-gold-300/40 rounded-3xl p-6 sm:p-8 shadow-xl space-y-5 text-center">
          {state.loading && <p className="text-sm text-charcoal-600">Verifying your request…</p>}
          {state.message && (
            <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded-xl px-4 py-3">
              {state.message}
            </p>
          )}
          {state.error && (
            <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
              {state.error}
            </p>
          )}
          {!state.loading && (
            <Link to="/login" className="inline-block gold-gradient-bg text-white px-6 py-3 rounded-full text-sm font-semibold">
              {state.completed ? 'Sign In with New Email' : 'Go to Sign In'}
            </Link>
          )}
        </div>
      </section>
    </>
  );
};
