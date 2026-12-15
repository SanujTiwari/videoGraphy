import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Lock, Mail, User } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../api';
import { BrandLogo } from '../components/BrandLogo';

export const Login = () => {
  const { saveLogin } = useAuth();
  const navigate = useNavigate();

  const [who, setWho] = useState('user'); // 'user' | 'admin'
  const [mode, setMode] = useState('login'); // 'login' | 'signup' (customer only)
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const chooseWho = (nextWho) => {
    setWho(nextWho);
    if (nextWho === 'admin') setMode('login');
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Please enter your email and password.');
      return;
    }

    if (who === 'user' && mode === 'signup') {
      if (fullName.trim().length < 2) {
        setError('Please enter your full name.');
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
    }

    setBusy(true);
    try {
      let data;
      if (who === 'admin') {
        data = await apiRequest('/auth/admin/login', {
          method: 'POST',
          body: JSON.stringify({ email: trimmedEmail, password, remember_me: rememberMe }),
        });
      } else if (mode === 'signup') {
        data = await apiRequest('/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            full_name: fullName.trim(),
            mobile: mobile.trim(),
            email: trimmedEmail,
            password,
            confirm_password: confirmPassword,
          }),
        });
      } else {
        data = await apiRequest('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email: trimmedEmail, password, remember_me: rememberMe }),
        });
      }

      const loggedUser = saveLogin(data, rememberMe);
      navigate(loggedUser.role === 'customer' ? '/portal' : '/admin/dashboard');
    } catch (err) {
      setError(err.message || 'Authentication failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const isSignup = who === 'user' && mode === 'signup';

  return (
    <>
      <PageHeader
        eyebrow="Authentication"
        title={who === 'admin' ? 'Admin Sign In' : isSignup ? 'Customer Sign Up' : 'Customer Sign In'}
      />
      <section className="max-w-md mx-auto px-4 py-12 sm:py-16">
        <div className="bg-white border border-gold-300/40 rounded-3xl p-6 sm:p-8 shadow-xl space-y-6">
          <div className="flex flex-col items-center gap-2 text-center">
            <BrandLogo size="lg" />
            <p className="text-[11px] font-bold uppercase tracking-widest text-gold-700">Anmol VideoGraphy</p>
          </div>
          {/* Role Switcher */}
          <div className="grid grid-cols-2 bg-ivory-100 p-1 rounded-full border border-gold-300/30">
            <button
              type="button"
              onClick={() => chooseWho('user')}
              className={`py-2.5 rounded-full text-sm font-semibold transition-all ${
                who === 'user' ? 'gold-gradient-bg text-white shadow-sm' : 'text-charcoal-700 hover:text-charcoal-900'
              }`}
            >
              Customer
            </button>
            <button
              type="button"
              onClick={() => chooseWho('admin')}
              className={`py-2.5 rounded-full text-sm font-semibold transition-all ${
                who === 'admin' ? 'gold-gradient-bg text-white shadow-sm' : 'text-charcoal-700 hover:text-charcoal-900'
              }`}
            >
              Admin / Studio Owner
            </button>
          </div>

          {/* Customer Login / Signup Toggle */}
          {who === 'user' && (
            <div className="flex justify-center gap-6 border-b border-gold-200/50 pb-2 text-sm">
              <button
                type="button"
                onClick={() => { setMode('login'); setError(''); }}
                className={`pb-1 font-semibold transition-colors ${
                  mode === 'login' ? 'text-gold-700 border-b-2 border-gold-600' : 'text-charcoal-500 hover:text-charcoal-800'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => { setMode('signup'); setError(''); }}
                className={`pb-1 font-semibold transition-colors ${
                  mode === 'signup' ? 'text-gold-700 border-b-2 border-gold-600' : 'text-charcoal-500 hover:text-charcoal-800'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {isSignup && (
              <>
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-charcoal-600 uppercase tracking-wider">Full Name</span>
                  <div className="relative">
                    <User className="w-4 h-4 text-charcoal-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      required
                      type="text"
                      placeholder="Your full name"
                      className="w-full pl-10 pr-4 py-3 rounded-xl border border-gold-300/60 focus:border-gold-500 focus:outline-none text-sm"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      disabled={busy}
                    />
                  </div>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-charcoal-600 uppercase tracking-wider">Mobile (Optional)</span>
                  <input
                    type="tel"
                    placeholder="+91 98765 43210"
                    className="w-full px-4 py-3 rounded-xl border border-gold-300/60 focus:border-gold-500 focus:outline-none text-sm"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    disabled={busy}
                  />
                </label>
              </>
            )}

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-charcoal-600 uppercase tracking-wider">
                {who === 'admin' ? 'Registered Admin Email' : 'Email Address'}
              </span>
              <div className="relative">
                <Mail className="w-4 h-4 text-charcoal-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  required
                  type="email"
                  autoComplete="email"
                  placeholder="name@example.com"
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-gold-300/60 focus:border-gold-500 focus:outline-none text-sm"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={busy}
                />
              </div>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-charcoal-600 uppercase tracking-wider">Password</span>
              <div className="relative">
                <Lock className="w-4 h-4 text-charcoal-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  required
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isSignup ? 'new-password' : 'current-password'}
                  placeholder={isSignup ? 'At least 8 characters' : 'Enter your password'}
                  className="w-full pl-10 pr-10 py-3 rounded-xl border border-gold-300/60 focus:border-gold-500 focus:outline-none text-sm"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-charcoal-400 hover:text-charcoal-700"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </label>

            {isSignup && (
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-charcoal-600 uppercase tracking-wider">Confirm Password</span>
                <div className="relative">
                  <Lock className="w-4 h-4 text-charcoal-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Re-enter your password"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-gold-300/60 focus:border-gold-500 focus:outline-none text-sm"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={busy}
                  />
                </div>
              </label>
            )}

            {!isSignup && (
              <div className="flex items-center justify-between text-xs pt-1">
                <label className="inline-flex items-center gap-2 text-charcoal-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded border-gold-300 text-gold-600 focus:ring-gold-500"
                  />
                  <span>Remember me</span>
                </label>
                <Link to="/forgot-password" className="text-gold-700 hover:underline font-medium">
                  Forgot password?
                </Link>
              </div>
            )}

            {error && (
              <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5" role="alert">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full gold-gradient-bg text-white py-3.5 rounded-full font-semibold shadow-md disabled:opacity-50 transition-opacity"
            >
              {busy ? 'Please wait...' : who === 'admin' ? 'Sign In as Admin' : isSignup ? 'Create Account' : 'Sign In'}
            </button>
          </form>

          {who === 'admin' && (
            <p className="text-xs text-center text-charcoal-500 leading-relaxed">
              Administrator sign-in is restricted to the registered studio administrator email. Public admin registration is disabled.
            </p>
          )}
        </div>
      </section>
    </>
  );
};
