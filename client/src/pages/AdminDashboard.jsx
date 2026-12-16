import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiRequest } from '../api';
import { useNotifications } from '../context/NotificationContext';
import { MonthlyChart, Photos, AdminSettings } from './AdminTools';
import { PackageManagement } from '../components/PackageManagement';
import { AvailabilityManager } from '../components/AvailabilityManager';
import { AlbumManager } from '../components/AlbumManager';
import { HeroSliderManager } from '../components/HeroSliderManager';
import { FeedbackManager } from '../components/FeedbackManager';
import { SocialMediaManager } from '../components/SocialMediaManager';
const STATUSES = ['pending', 'under_review', 'awaiting_advance', 'confirmed', 'in_progress', 'editing', 'album_production', 'ready_for_delivery', 'completed', 'rejected', 'cancelled'];
const TABS = ['overview', 'bookings', 'packages', 'photos', 'albums', 'slider', 'social', 'feedback', 'availability', 'notifications', 'inquiries', 'settings'];
const TAB_LABELS = {
    overview: 'Overview',
    bookings: 'Bookings',
    packages: 'Packages',
    photos: 'Gallery',
    albums: 'Albums',
    slider: 'Hero Images',
    social: 'Social Media Links',
    feedback: 'Client Feedback',
    availability: 'Availability',
    notifications: 'Notifications',
    inquiries: 'Inquiries',
    settings: 'Website Details',
};
const money = (n) => `₹${Number(n || 0).toLocaleString()}`;
const label = (s) => String(s).replace(/_/g, ' ');
export const AdminDashboard = () => {
    const [params, setParams] = useSearchParams();
    const tab = TABS.includes(params.get('tab') || '') ? params.get('tab') : 'overview';
    return (<div className="max-w-7xl mx-auto px-4 py-10 space-y-6">
      <div>
        <h1 className="font-serif text-xl sm:text-2xl font-bold text-charcoal-900">Studio Admin</h1>
        <p className="text-xs text-charcoal-500">Manage bookings, gallery, albums, client feedback, hero images, and website details.</p>
      </div>
      <div className="flex flex-wrap gap-2 border-b border-gold-300/40 pb-3">
        {TABS.map((t) => (<button key={t} onClick={() => setParams({ tab: t })} className={`px-5 py-2 rounded-full text-sm font-semibold ${tab === t ? 'bg-charcoal-900 text-gold-300' : 'text-charcoal-700 hover:bg-gold-50'}`}>
            {TAB_LABELS[t] || t}
          </button>))}
      </div>
      {tab === 'overview' && <Overview />}
      {tab === 'bookings' && <Bookings />}
      {tab === 'packages' && <PackageManagement />}
      {tab === 'photos' && <Photos />}
      {tab === 'albums' && <AlbumManager />}
      {tab === 'slider' && <HeroSliderManager />}
      {tab === 'social' && <SocialMediaManager />}
      {tab === 'feedback' && <FeedbackManager />}
      {tab === 'availability' && <AvailabilityManager />}
      {tab === 'settings' && <AdminSettings />}
      {tab === 'notifications' && <Notifications />}
      {tab === 'inquiries' && <Inquiries />}
    </div>);
};
const Overview = () => {
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    useEffect(() => {
        apiRequest('/reports/dashboard').then(setData).catch((e) => setError(e.message));
    }, []);
    if (error)
        return <p className="text-red-600 text-sm">{error}</p>;
    if (!data)
        return <p className="text-sm text-charcoal-500">Loading...</p>;
    const k = data.kpis;
    const cards = [
        ['Total Bookings', k.total_bookings],
        ['Pending Requests', k.pending_bookings],
        ['Confirmed', k.confirmed_bookings],
        ['Completed', k.completed_bookings],
        ['Earned This Month', money(k.this_month_earned)],
        ['Total Money Received', money(k.total_received_payments)],
        ['Total Booked Value', money(k.total_booked_revenue)],
        ['Pending Balance', money(k.outstanding_balance)],
    ];
    return (<div className="space-y-8">
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map(([t, v]) => (<div key={t} className="bg-white border border-gold-300/40 rounded-2xl p-5 shadow-sm">
            <p className="text-xs uppercase tracking-wider text-charcoal-400">{t}</p>
            <p className="font-serif text-2xl font-bold text-charcoal-900 mt-1">{v}</p>
          </div>))}
      </div>
      <MonthlyChart />
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white border border-gold-300/40 rounded-2xl p-5">
          <h3 className="font-serif font-bold mb-3">Popular packages</h3>
          {data.popular_packages.map((p) => (<div key={p.package_name} className="flex justify-between text-sm py-1.5 border-b border-gold-100">
              <span>{p.package_name}</span><span>{p.booking_count} bookings - {money(p.total_revenue)}</span>
            </div>))}
        </div>
        <div className="bg-white border border-gold-300/40 rounded-2xl p-5">
          <h3 className="font-serif font-bold mb-3">Upcoming events</h3>
          {data.upcoming_events.length === 0 && <p className="text-sm text-charcoal-500">No upcoming confirmed events.</p>}
          {data.upcoming_events.map((b) => (<div key={b.id} className="flex justify-between text-sm py-1.5 border-b border-gold-100">
              <span>{b.customer_name} ({b.event_type})</span><span>{b.event_date}</span>
            </div>))}
        </div>
      </div>
    </div>);
};
const Bookings = () => {
    const [bookings, setBookings] = useState([]);
    const [trashCount, setTrashCount] = useState(0);
    const [viewMode, setViewMode] = useState('active'); // 'active' | 'trash'
    const [search, setSearch] = useState('');
    const [status, setStatus] = useState('all');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [selectedBooking, setSelectedBooking] = useState(null);
    const [loadingDetails, setLoadingDetails] = useState(false);

    const load = () => {
        const q = new URLSearchParams({ status });
        if (search) q.set('search', search);
        if (viewMode === 'trash') q.set('deleted', 'only');
        apiRequest(`/bookings/admin/all?${q}`)
            .then((d) => {
                setBookings(d.bookings || []);
                setTrashCount(Number(d.trash_count || 0));
            })
            .catch((e) => setError(e.message));
    };

    useEffect(() => {
        load();
    }, [status, viewMode]);

    const updateStatus = async (id, next) => {
        setError('');
        setNotice('');
        try {
            const result = await apiRequest(`/bookings/admin/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status: next }) });
            if (result.notification_warning) alert(result.notification_warning);
            if (selectedBooking && selectedBooking.id === id) {
                setSelectedBooking(prev => ({ ...prev, booking_status: next }));
            }
            load();
        }
        catch (e) {
            setError(e.message);
        }
    };

    const markPaid = async (b) => {
        if (!window.confirm(`Mark full payment (${money(b.total_amount)}) as received for #${b.booking_ref}?`)) return;
        setError('');
        setNotice('');
        try {
            const res = await apiRequest(`/bookings/admin/${b.id}/payment`, {
                method: 'PATCH',
                body: JSON.stringify({ payment_status: 'completed', amount: b.total_amount }),
            });
            setNotice(res.message || 'Payment marked as received.');
            if (selectedBooking && selectedBooking.id === b.id) {
                setSelectedBooking((prev) => ({ ...prev, payment_status: 'completed' }));
            }
            load();
        } catch (e) {
            setError(e.message);
        }
    };

    const moveToTrash = async (b) => {
        if (!window.confirm(`Move booking #${b.booking_ref} to Recycle Bin? Its history will be saved and graphs will not be affected.`)) return;
        setError('');
        setNotice('');
        try {
            const res = await apiRequest(`/bookings/admin/${b.id}`, { method: 'DELETE' });
            setNotice(res.message || 'Moved to Recycle Bin.');
            if (selectedBooking?.id === b.id) setSelectedBooking(null);
            load();
        } catch (e) {
            setError(e.message);
        }
    };

    const restoreBooking = async (b) => {
        setError('');
        setNotice('');
        try {
            const res = await apiRequest(`/bookings/admin/${b.id}/restore`, { method: 'POST' });
            setNotice(res.message || 'Booking restored.');
            load();
        } catch (e) {
            setError(e.message);
        }
    };

    const permanentDelete = async (b) => {
        if (!window.confirm(`Permanently delete booking #${b.booking_ref}? This cannot be undone.`)) return;
        setError('');
        setNotice('');
        try {
            const res = await apiRequest(`/bookings/admin/${b.id}/permanent`, { method: 'DELETE' });
            setNotice(res.message || 'Booking permanently deleted.');
            if (selectedBooking?.id === b.id) setSelectedBooking(null);
            load();
        } catch (e) {
            setError(e.message);
        }
    };

    const openDetails = async (b) => {
        setLoadingDetails(true);
        setSelectedBooking(b);
        try {
            const data = await apiRequest(`/bookings/admin/${b.id}`);
            setSelectedBooking(data.booking);
        } catch (err) {
            console.error('Failed to load full booking details:', err);
        } finally {
            setLoadingDetails(false);
        }
    };

    return (<div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode('active')}
            className={`px-4 py-2 rounded-full text-xs font-bold border transition ${viewMode === 'active' ? 'bg-charcoal-900 text-gold-300 border-transparent' : 'bg-white text-charcoal-700 border-gold-300 hover:bg-gold-50'}`}
          >
            Active Bookings
          </button>
          <button
            type="button"
            onClick={() => setViewMode('trash')}
            className={`px-4 py-2 rounded-full text-xs font-bold border transition ${viewMode === 'trash' ? 'bg-red-700 text-white border-transparent' : 'bg-white text-charcoal-700 border-gold-300 hover:bg-red-50'}`}
          >
            Recycle Bin ({trashCount})
          </button>
        </div>
      </div>

      {viewMode === 'trash' && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
          Bookings in Recycle Bin are hidden from your revenue graphs and calendar dates. You can restore them anytime or delete them permanently.
        </div>
      )}

      <form onSubmit={(e) => { e.preventDefault(); load(); }} className="flex flex-wrap gap-3">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, mobile, ref, or venue" className="flex-1 min-w-60 rounded-full border border-gold-300 bg-white px-4 py-2 text-sm"/>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-full border border-gold-300 bg-white px-4 py-2 text-sm capitalize">
          <option value="all">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </select>
        <button className="gold-gradient-bg text-white px-5 py-2 rounded-full text-sm font-semibold">Search</button>
      </form>
      {error && <p className="text-red-600 text-sm">{error}</p>}
      {notice && <p className="text-emerald-700 text-sm font-semibold">{notice}</p>}
      
      <div className="overflow-x-auto bg-white border border-gold-300/40 rounded-2xl shadow-sm">
        <table className="w-full text-sm text-left">
          <thead className="bg-charcoal-900 text-gold-300 text-xs uppercase">
            <tr>{['Ref', 'Customer', 'Mobile', 'Event', 'Package', 'Date', 'Amount', 'Payment', 'Status', 'Action'].map((h) => <th key={h} className="p-3">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-gold-100">
            {bookings.map((b) => (<tr key={b.id} className="hover:bg-gold-50/60 transition-colors">
                <td className="p-3 font-semibold text-charcoal-900">
                  <button onClick={() => openDetails(b)} className="text-gold-700 hover:text-gold-800 underline font-mono font-bold">
                    {b.booking_ref}
                  </button>
                </td>
                <td className="p-3 cursor-pointer" onClick={() => openDetails(b)}>
                  <div className="font-medium text-charcoal-900">{b.customer_name}</div>
                  <div className="text-xs text-charcoal-400">{b.customer_email}</div>
                </td>
                <td className="p-3">{b.customer_mobile}</td>
                <td className="p-3">{b.event_type}</td>
                <td className="p-3">
                  <button onClick={() => openDetails(b)} className="text-left font-medium text-charcoal-800 hover:text-gold-700 underline decoration-dotted">
                    {b.package_name}
                  </button>
                </td>
                <td className="p-3 whitespace-nowrap">{b.event_date}</td>
                <td className="p-3 font-semibold text-charcoal-900">{money(b.total_amount)}</td>
                <td className="p-3 capitalize">
                  <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${b.payment_status === 'completed' ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'}`}>
                    {label(b.payment_status)}
                  </span>
                </td>
                <td className="p-3">
                  <select value={b.booking_status} onChange={(e) => updateStatus(b.id, e.target.value)} className="rounded-lg border border-gold-300 px-2 py-1 text-xs capitalize bg-white">
                    {STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
                  </select>
                </td>
                <td className="p-3 whitespace-nowrap">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {viewMode === 'active' ? (
                      <>
                        {b.booking_status !== 'confirmed' ? (
                          <button onClick={() => updateStatus(b.id, 'confirmed')} className="px-2.5 py-1 bg-green-600 hover:bg-green-700 text-white rounded-lg text-xs font-semibold shadow-sm transition">
                            ✓ Approve
                          </button>
                        ) : (
                          <button onClick={() => openDetails(b)} className="px-2.5 py-1 border border-gold-400 text-gold-700 hover:bg-gold-50 rounded-lg text-xs font-semibold transition">
                            Details
                          </button>
                        )}
                        {b.payment_status !== 'completed' && b.booking_status !== 'cancelled' && (
                          <button onClick={() => markPaid(b)} className="px-2.5 py-1 bg-amber-50 border border-amber-300 text-amber-800 hover:bg-amber-100 rounded-lg text-xs font-semibold transition">
                            Mark Paid
                          </button>
                        )}
                        <button onClick={() => moveToTrash(b)} className="px-2.5 py-1 border border-red-200 text-red-600 hover:bg-red-50 rounded-lg text-xs font-semibold transition">
                          Delete
                        </button>
                      </>
                    ) : (
                      <>
                        <button onClick={() => openDetails(b)} className="px-2.5 py-1 border border-gold-300 text-charcoal-700 hover:bg-gold-50 rounded-lg text-xs font-semibold transition">
                          History
                        </button>
                        <button onClick={() => restoreBooking(b)} className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition">
                          Restore
                        </button>
                        <button onClick={() => permanentDelete(b)} className="px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-semibold transition">
                          Delete Forever
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>))}
            {bookings.length === 0 && <tr><td colSpan={10} className="p-6 text-center text-charcoal-500">No bookings found.</td></tr>}
          </tbody>
        </table>
      </div>

      {/* Booking Detail Modal */}
      {selectedBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => setSelectedBooking(null)}>
          <div className="bg-white border border-gold-300/50 rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 md:p-8 shadow-2xl space-y-6" onClick={(e) => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="flex justify-between items-start border-b border-gold-200 pb-4">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-gold-100 text-gold-800">
                  {selectedBooking.booking_ref}
                </span>
                <h2 className="font-serif text-2xl font-bold text-charcoal-900 mt-2">
                  Booking Breakdown & Details
                </h2>
                <p className="text-xs text-charcoal-500 mt-0.5">
                  Booked on {selectedBooking.created_at || 'Recent'}
                </p>
              </div>
              <button onClick={() => setSelectedBooking(null)} className="text-charcoal-400 hover:text-charcoal-700 p-2 text-xl font-bold rounded-full hover:bg-gold-50">
                ✕
              </button>
            </div>

            {/* Customer & Event Details */}
            <div className="grid sm:grid-cols-2 gap-4 bg-gold-50/50 p-4 rounded-2xl border border-gold-200/60 text-sm">
              <div>
                <p className="text-xs uppercase font-bold text-charcoal-400">Customer Info</p>
                <p className="font-bold text-charcoal-900 mt-1">{selectedBooking.customer_name}</p>
                <p className="text-charcoal-600">{selectedBooking.customer_mobile}</p>
                <p className="text-charcoal-600">{selectedBooking.customer_email}</p>
              </div>
              <div>
                <p className="text-xs uppercase font-bold text-charcoal-400">Event Details</p>
                <p className="font-bold text-charcoal-900 mt-1">{selectedBooking.event_type}</p>
                <p className="text-charcoal-600">📅 {selectedBooking.event_date} ({selectedBooking.event_start_time || '10:00'} - {selectedBooking.event_end_time || '22:00'})</p>
                <p className="text-charcoal-600">📍 {selectedBooking.venue}, {selectedBooking.city}</p>
                {selectedBooking.guest_count && <p className="text-charcoal-500 text-xs">👥 Guests: {selectedBooking.guest_count}</p>}
              </div>
            </div>

            {/* Package & Addons Breakdown (The Price Reason) */}
            <div className="space-y-3">
              <h3 className="font-serif font-bold text-lg text-charcoal-900 flex items-center justify-between">
                <span>Selected Package & Add-ons Breakdown</span>
                {loadingDetails && <span className="text-xs text-gold-600 font-normal">Loading item details...</span>}
              </h3>
              
              <div className="border border-gold-300/40 rounded-2xl overflow-hidden divide-y divide-gold-100">
                {/* Items list */}
                {selectedBooking.items && selectedBooking.items.length > 0 ? (
                  selectedBooking.items.map((item) => (
                    <div key={item.id} className="p-3.5 flex justify-between items-center bg-white hover:bg-gold-50/30">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${item.item_type === 'package' ? 'bg-gold-100 text-gold-800' : 'bg-purple-100 text-purple-800'}`}>
                            {item.item_type === 'package' ? 'Base Package' : 'Add-on'}
                          </span>
                          <span className="font-semibold text-charcoal-900">{item.item_name}</span>
                        </div>
                        {item.quantity > 1 && <span className="text-xs text-charcoal-500">Qty: {item.quantity}</span>}
                      </div>
                      <span className="font-bold text-charcoal-900">{money(item.total_price)}</span>
                    </div>
                  ))
                ) : (
                  <div className="p-4 bg-white space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="font-semibold text-charcoal-900">{selectedBooking.package_name}</span>
                      <span className="font-bold text-charcoal-900">{money(selectedBooking.total_amount)}</span>
                    </div>
                  </div>
                )}

                {/* Total Summary Rows */}
                <div className="bg-gold-50 p-4 space-y-1.5 text-sm">
                  <div className="flex justify-between text-charcoal-600">
                    <span>Total Booking Cost</span>
                    <span className="font-bold text-charcoal-900 text-base">{money(selectedBooking.total_amount)}</span>
                  </div>
                  <div className="flex justify-between text-charcoal-600">
                    <span>Required Advance (30%)</span>
                    <span className="font-semibold text-charcoal-800">{money(selectedBooking.advance_amount)}</span>
                  </div>
                  <div className="flex justify-between text-charcoal-600">
                    <span>Remaining Amount</span>
                    <span className="font-semibold text-charcoal-800">{money(selectedBooking.remaining_amount)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Special notes if any */}
            {selectedBooking.special_requirements && (
              <div className="bg-charcoal-50 p-3.5 rounded-xl border border-charcoal-200/50 text-xs text-charcoal-700">
                <span className="font-bold">Special Requests: </span>{selectedBooking.special_requirements}
              </div>
            )}

            {/* Action Bar inside modal */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-gold-200">
              <div className="flex items-center gap-2">
                <span className="text-xs text-charcoal-500 font-medium">Status:</span>
                <select
                  value={selectedBooking.booking_status}
                  onChange={(e) => updateStatus(selectedBooking.id, e.target.value)}
                  className="rounded-lg border border-gold-300 px-3 py-1.5 text-xs font-semibold capitalize bg-white focus:outline-none focus:ring-2 focus:ring-gold-400"
                >
                  {STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
                </select>
              </div>

              <div className="flex items-center gap-2">
                {selectedBooking.booking_status !== 'confirmed' && (
                  <button
                    onClick={() => updateStatus(selectedBooking.id, 'confirmed')}
                    className="px-5 py-2 bg-green-600 hover:bg-green-700 text-white rounded-full text-xs font-bold shadow-md transition"
                  >
                    ✓ Approve Booking
                  </button>
                )}
                <button
                  onClick={() => setSelectedBooking(null)}
                  className="px-5 py-2 border border-gold-300 hover:bg-gold-50 text-charcoal-700 rounded-full text-xs font-semibold transition"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>);
};
const Notifications = () => {
    const { notifications, markAsRead, markAllAsRead, deleteNotification, refreshNotifications } = useNotifications();
    useEffect(() => { refreshNotifications(); }, []);

    const getTypeBadge = (type) => {
        if (type === 'booking_request') return { text: 'New Booking', cls: 'bg-blue-100 text-blue-800' };
        if (type === 'status_update') return { text: 'Status Update', cls: 'bg-amber-100 text-amber-800' };
        if (type === 'payment') return { text: 'Payment Received', cls: 'bg-emerald-100 text-emerald-800' };
        return { text: 'Alert', cls: 'bg-gold-100 text-gold-800' };
    };

    return (<div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-serif text-xl font-bold text-charcoal-900">Recent Alerts</h3>
          <p className="text-xs text-charcoal-500">Quick updates about new bookings, status changes, and customer messages.</p>
        </div>
        {notifications.length > 0 && (
          <button onClick={markAllAsRead} className="px-4 py-1.5 rounded-full border border-gold-300 text-xs font-semibold text-gold-800 hover:bg-gold-50">
            Mark all as read
          </button>
        )}
      </div>

      {notifications.length === 0 && (
        <div className="bg-white border border-gold-200 rounded-2xl p-8 text-center text-sm text-charcoal-500">
          No alerts right now.
        </div>
      )}

      {notifications.map((n) => {
          const badge = getTypeBadge(n.type);
          const customerLine = n.payload
            ? [n.payload.customer_name, n.payload.customer_mobile, n.payload.venue].filter(Boolean).join(' · ')
            : '';
          const headerSummary = n.payload?.customer_name && n.payload?.event_date
            ? `${n.payload.customer_name} · ${n.payload.event_date}${n.payload.booking_ref ? ` (#${n.payload.booking_ref})` : ''}`
            : n.title;
          const emailSent = (n.deliveries || []).some((d) => d.status === 'sent' && !String(d.last_error || '').includes('Simulated'));
          const emailFailed = (n.deliveries || []).some((d) => d.status === 'failed' || String(d.last_error || '').includes('Simulated'));

          return (
            <div key={n.id} className={`rounded-2xl border p-4 sm:p-5 transition ${n.is_read ? 'bg-white border-gold-200' : 'bg-gold-50/70 border-gold-400 shadow-xs'}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${badge.cls}`}>
                    {badge.text}
                  </span>
                  {!n.is_read && <span className="w-2 h-2 rounded-full bg-gold-600" title="Unread" />}
                  <h4 className="font-bold text-sm text-charcoal-900">{headerSummary}</h4>
                </div>
                <div className="flex items-center gap-3 text-xs text-charcoal-400">
                  {n.created_at && <span>{String(n.created_at).slice(0, 16)}</span>}
                  {!n.is_read && (
                    <button onClick={() => markAsRead(n.id)} className="text-xs font-semibold text-gold-700 hover:underline">
                      Mark read
                    </button>
                  )}
                  <button onClick={() => deleteNotification(n.id)} className="text-xs font-semibold text-red-600 hover:underline">
                    Delete
                  </button>
                </div>
              </div>

              <p className="text-sm text-charcoal-800 mt-2 leading-relaxed">{n.message}</p>

              <div className="mt-3 pt-2.5 border-t border-gold-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-charcoal-600 font-medium">
                  {customerLine || 'Studio notification'}
                </span>
                {(emailSent || emailFailed) && (
                  <span className={`px-2.5 py-0.5 rounded-full font-semibold ${emailSent ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'}`}>
                    {emailSent ? 'Email Sent' : 'Email Not Sent'}
                  </span>
                )}
              </div>
            </div>
          );
      })}
    </div>);
};
const Inquiries = () => {
    const [items, setItems] = useState([]);
    const load = () => apiRequest('/inquiries/admin').then((d) => setItems(d.inquiries || [])).catch(() => { });
    useEffect(() => { load(); }, []);
    const setStatus = async (id, status) => {
        await apiRequest(`/inquiries/admin/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
        load();
    };
    return (<div className="space-y-3">
      {items.length === 0 && <p className="text-sm text-charcoal-500">No inquiries yet.</p>}
      {items.map((i) => (<div key={i.id} className="bg-white border border-gold-300/40 rounded-2xl p-4 flex flex-wrap justify-between gap-3">
          <div className="text-sm">
            <p className="font-semibold">{i.name} <span className="text-charcoal-400 font-normal">({i.event_type})</span></p>
            <p className="text-xs text-charcoal-500">{i.mobile} - {i.email}</p>
            <p className="text-xs mt-2">{i.message}</p>
          </div>
          <select value={i.status} onChange={(e) => setStatus(i.id, e.target.value)} className="self-start rounded-lg border border-gold-300 px-2 py-1 text-xs capitalize">
            {['new', 'contacted', 'quotation_sent', 'converted', 'closed'].map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
        </div>))}
    </div>);
};
