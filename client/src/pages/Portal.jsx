import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Bell, CalendarDays, Camera, LogOut, Package, Shield, User } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { useBooking } from '../context/BookingContext';
import { apiRequest } from '../api';

const TABS = ['bookings', 'notifications', 'profile'];

export const Portal = () => {
  const { user, updateUser, saveLogin, logout } = useAuth();
  const { openWizard } = useBooking();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TABS.includes(params.get('tab') || '') ? params.get('tab') : 'bookings';

  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Profile form
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [mobile, setMobile] = useState(user?.mobile || '');
  const [profileMsg, setProfileMsg] = useState('');
  const [profileErr, setProfileErr] = useState('');

  // Change password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwMsg, setPwMsg] = useState('');
  const [pwErr, setPwErr] = useState('');

  useEffect(() => {
    setFullName(user?.full_name || '');
    setMobile(user?.mobile || '');
  }, [user]);

  useEffect(() => {
    apiRequest('/bookings/my-bookings')
      .then((d) => setBookings(d.bookings || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const saveProfile = async (e) => {
    e.preventDefault();
    setProfileMsg('');
    setProfileErr('');
    try {
      const data = await apiRequest('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ full_name: fullName, mobile }),
      });
      updateUser(data.user);
      setProfileMsg(data.message || 'Profile updated.');
    } catch (err) {
      setProfileErr(err.message || 'Could not update profile.');
    }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    setPwMsg('');
    setPwErr('');
    if (newPassword.length < 8) {
      setPwErr('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwErr('Passwords do not match.');
      return;
    }
    try {
      const data = await apiRequest('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
          confirm_password: confirmPassword,
        }),
      });
      saveLogin(data);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwMsg(data.message || 'Password updated.');
    } catch (err) {
      setPwErr(err.message || 'Could not update password.');
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <>
      <PageHeader eyebrow="My Account" title={`Welcome, ${user?.full_name || 'Guest'}`} />
      <section className="max-w-4xl mx-auto px-4 py-10 sm:py-14 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gold-300/40 pb-3">
          <div className="flex flex-wrap gap-2">
            {[
              ['bookings', 'Bookings', CalendarDays],
              ['notifications', 'Updates', Bell],
              ['profile', 'Profile & Security', User],
            ].map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setParams({ tab: key })}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold transition-colors ${
                  tab === key ? 'bg-charcoal-900 text-gold-300' : 'text-charcoal-700 hover:bg-gold-50'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/packages"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-gold-300 text-charcoal-800 hover:bg-gold-50 text-sm font-semibold transition-colors"
            >
              <Package className="w-4 h-4 text-gold-600" />
              <span>Explore Packages</span>
            </Link>
            <Link
              to="/portfolio"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-gold-300 text-charcoal-800 hover:bg-gold-50 text-sm font-semibold transition-colors"
            >
              <Camera className="w-4 h-4 text-gold-600" />
              <span>View Gallery</span>
            </Link>
            <button
              type="button"
              onClick={() => openWizard()}
              className="gold-gradient-bg text-white px-5 py-2 rounded-full text-sm font-semibold"
            >
              New Booking
            </button>
          </div>
        </div>

        {tab === 'bookings' && (
          <div className="space-y-4">
            <h2 className="font-serif text-2xl font-bold">My Bookings</h2>
            {loading && <p className="text-sm text-charcoal-500">Loading...</p>}
            {error && <p className="text-sm text-red-600">{error}</p>}
            {!loading && !error && bookings.length === 0 && (
              <p className="text-sm text-charcoal-500">You have no bookings yet.</p>
            )}
            {bookings.map((b) => (
              <div
                key={b.id}
                className="bg-white border border-gold-300/40 rounded-2xl p-5 flex flex-wrap justify-between gap-4 shadow-sm"
              >
                <div>
                  <h3 className="font-serif font-bold">#{b.booking_ref} - {b.event_type}</h3>
                  <p className="text-xs text-charcoal-600">{b.package_name} on {b.event_date}</p>
                </div>
                <div className="text-right text-sm">
                  <p className="capitalize font-semibold text-gold-700">
                    {String(b.booking_status).replace(/_/g, ' ')}
                  </p>
                  <Link to={`/track?ref=${b.booking_ref}`} className="text-xs text-charcoal-600 hover:underline">
                    View details
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'notifications' && (
          <div className="space-y-4">
            <h2 className="font-serif text-2xl font-bold">Booking Updates</h2>
            {loading && <p className="text-sm text-charcoal-500">Loading...</p>}
            {!loading && bookings.length === 0 && (
              <p className="text-sm text-charcoal-500">No booking updates yet.</p>
            )}
            {bookings.map((b) => (
              <div key={b.id} className="bg-white border border-gold-300/40 rounded-2xl p-4 flex items-center justify-between gap-4 shadow-sm">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-charcoal-900">
                    Booking #{b.booking_ref} ({b.event_type})
                  </p>
                  <p className="text-xs text-charcoal-600">
                    Current status: <span className="capitalize font-semibold text-gold-700">{String(b.booking_status).replace(/_/g, ' ')}</span> &bull; Event date: {b.event_date}
                  </p>
                </div>
                <Link to={`/track?ref=${b.booking_ref}`} className="text-xs font-semibold text-gold-700 hover:underline shrink-0">
                  Track
                </Link>
              </div>
            ))}
          </div>
        )}

        {tab === 'profile' && (
          <div className="grid md:grid-cols-2 gap-6">
            <form onSubmit={saveProfile} className="bg-white border border-gold-300/40 rounded-2xl p-6 space-y-4 shadow-sm">
              <h2 className="font-serif text-xl font-bold flex items-center gap-2">
                <User className="w-5 h-5 text-gold-600" /> Profile Details
              </h2>
              <div className="text-xs text-charcoal-500">
                Email: <span className="font-semibold text-charcoal-800">{user?.email}</span>
              </div>
              <label className="block space-y-1 text-sm">
                <span className="text-xs font-semibold text-charcoal-600 uppercase">Full Name</span>
                <input
                  required
                  type="text"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gold-300/60 text-sm"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </label>
              <label className="block space-y-1 text-sm">
                <span className="text-xs font-semibold text-charcoal-600 uppercase">Mobile</span>
                <input
                  type="tel"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gold-300/60 text-sm"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                />
              </label>
              {profileErr && <p className="text-xs text-red-600">{profileErr}</p>}
              {profileMsg && <p className="text-xs text-green-700">{profileMsg}</p>}
              <button type="submit" className="gold-gradient-bg text-white px-5 py-2.5 rounded-full text-sm font-semibold">
                Save Profile
              </button>
            </form>

            <div className="space-y-6">
              <form onSubmit={changePassword} className="bg-white border border-gold-300/40 rounded-2xl p-6 space-y-4 shadow-sm">
                <h2 className="font-serif text-xl font-bold flex items-center gap-2">
                  <Shield className="w-5 h-5 text-gold-600" /> Change Password
                </h2>
                <input
                  required
                  type="password"
                  placeholder="Current password"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gold-300/60 text-sm"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
                <input
                  required
                  type="password"
                  placeholder="New password (min 8 chars)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gold-300/60 text-sm"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
                <input
                  required
                  type="password"
                  placeholder="Confirm new password"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gold-300/60 text-sm"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
                {pwErr && <p className="text-xs text-red-600">{pwErr}</p>}
                {pwMsg && <p className="text-xs text-green-700">{pwMsg}</p>}
                <button type="submit" className="bg-charcoal-900 text-white px-5 py-2.5 rounded-full text-sm font-semibold">
                  Update Password
                </button>
              </form>

              <div className="bg-white border border-red-200 rounded-2xl p-5 flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-charcoal-900">Sign out of your account</p>
                  <p className="text-xs text-charcoal-500">Revokes your active session token.</p>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-red-300 text-red-600 text-xs font-semibold hover:bg-red-50"
                >
                  <LogOut className="w-4 h-4" /> Logout
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </>
  );
};
