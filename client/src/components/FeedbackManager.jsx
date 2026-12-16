import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api';
import { notifyLiveSync } from '../utils/liveSync';
import { Star, Check, XCircle, EyeOff, Trash2, Award, MessageSquare, Edit2 } from 'lucide-react';

const box = 'bg-white border border-gold-300/40 rounded-3xl p-6 shadow-sm space-y-5';

export const FeedbackManager = () => {
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [replyDrafts, setReplyDrafts] = useState({});
  const [editingReview, setEditingReview] = useState(null);
  const pageSize = 20;

  const load = async (targetPage = page) => {
    setLoading(true);
    try {
      const data = await apiRequest(`/reviews/admin?page=${targetPage}&limit=${pageSize}`);
      setReviews(data.reviews || []);
    } catch (err) {
      setError(err.message || 'Failed to load reviews.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(page);
  }, [page]);

  const updateReview = async (id, patch) => {
    setError('');
    try {
      await apiRequest(`/reviews/admin/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      notifyLiveSync('reviews:updated');
      load(page);
    } catch (err) {
      setError(err.message || 'Failed to update review.');
    }
  };

  const deleteReview = async (id, name) => {
    if (!window.confirm(`Delete review by "${name}"?`)) return;
    setError('');
    try {
      await apiRequest(`/reviews/admin/${id}`, { method: 'DELETE' });
      notifyLiveSync('reviews:updated');
      load(page);
    } catch (err) {
      setError(err.message || 'Failed to delete review.');
    }
  };

  const shown = reviews.filter((r) => (filter === 'all' ? true : r.status === filter));

  return (
    <div className={box}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gold-200/60 pb-4">
        <div>
          <h3 className="font-serif text-xl font-bold text-charcoal-900 flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-gold-600" /> Customer Feedback &amp; Reviews
          </h3>
          <p className="text-xs text-charcoal-500">
            Approve reviews before they appear publicly, reject spam, or post a studio reply.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 text-xs">
          {['all', 'pending', 'approved', 'rejected', 'hidden'].map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 rounded-full font-semibold capitalize border transition ${
                filter === tab
                  ? 'gold-gradient-bg text-white border-transparent'
                  : 'bg-white text-charcoal-700 border-gold-200 hover:bg-gold-50'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
      {loading && <p className="text-xs text-charcoal-500">Loading feedback...</p>}
      {!loading && shown.length === 0 && (
        <p className="text-xs text-charcoal-500 py-6 text-center">No feedback items in this filter.</p>
      )}

      <div className="space-y-3">
        {shown.map((rev) => (
          <div key={rev.id} className="p-4 rounded-2xl border border-gold-200/70 bg-white space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-sm text-charcoal-900">{rev.customer_name}</span>
                  <span className="text-xs text-charcoal-500">· {rev.event_type}</span>
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                      rev.status === 'approved'
                        ? 'bg-emerald-100 text-emerald-800'
                        : rev.status === 'pending'
                        ? 'bg-amber-100 text-amber-800'
                        : rev.status === 'rejected'
                        ? 'bg-red-100 text-red-700'
                        : 'bg-charcoal-200 text-charcoal-700'
                    }`}
                  >
                    {rev.status}
                  </span>
                  {Boolean(rev.is_featured) && (
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-gold-100 text-gold-800">
                      Featured
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-0.5 text-amber-500">
                    {[...Array(Math.min(5, Math.max(1, Number(rev.rating || 5))))].map((_, i) => (
                      <Star key={i} className="w-3.5 h-3.5 fill-amber-400" />
                    ))}
                  </div>
                  <span className="text-[11px] text-charcoal-400">
                    {rev.created_at ? String(rev.created_at).slice(0, 16) : ''}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {rev.status !== 'approved' && (
                  <button
                    type="button"
                    onClick={() => updateReview(rev.id, { status: 'approved' })}
                    className="px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 text-xs font-semibold flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" /> Approve
                  </button>
                )}
                {rev.status !== 'rejected' && (
                  <button
                    type="button"
                    onClick={() => updateReview(rev.id, { status: 'rejected' })}
                    className="px-3 py-1 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold flex items-center gap-1"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </button>
                )}
                {rev.status !== 'hidden' && (
                  <button
                    type="button"
                    onClick={() => updateReview(rev.id, { status: 'hidden' })}
                    className="px-3 py-1 rounded-lg border border-amber-200 text-amber-700 hover:bg-amber-50 text-xs font-semibold flex items-center gap-1"
                  >
                    <EyeOff className="w-3.5 h-3.5" /> Hide
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => updateReview(rev.id, { is_featured: !rev.is_featured })}
                  className="px-3 py-1 rounded-lg border border-gold-300 text-charcoal-800 hover:bg-gold-50 text-xs font-semibold flex items-center gap-1"
                >
                  <Award className="w-3.5 h-3.5 text-gold-600" /> {rev.is_featured ? 'Unfeature' : 'Feature'}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingReview({ ...rev })}
                  className="px-3 py-1 rounded-lg border border-gold-300 text-charcoal-800 hover:bg-gold-50 text-xs font-semibold flex items-center gap-1"
                >
                  <Edit2 className="w-3.5 h-3.5 text-gold-600" /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => deleteReview(rev.id, rev.customer_name)}
                  className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                  title="Delete Review"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {editingReview?.id === rev.id ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await updateReview(rev.id, {
                    customer_name: editingReview.customer_name,
                    event_type: editingReview.event_type,
                    rating: Number(editingReview.rating),
                    comment: editingReview.comment,
                  });
                  setEditingReview(null);
                }}
                className="p-3 rounded-xl bg-gold-50/50 border border-gold-200 space-y-2"
              >
                <div className="grid sm:grid-cols-3 gap-2">
                  <input
                    required
                    className="rounded-lg border border-gold-300 bg-white px-2.5 py-1.5 text-xs"
                    value={editingReview.customer_name}
                    onChange={(e) => setEditingReview({ ...editingReview, customer_name: e.target.value })}
                    placeholder="Client Name"
                  />
                  <input
                    className="rounded-lg border border-gold-300 bg-white px-2.5 py-1.5 text-xs"
                    value={editingReview.event_type || ''}
                    onChange={(e) => setEditingReview({ ...editingReview, event_type: e.target.value })}
                    placeholder="Event Type"
                  />
                  <select
                    className="rounded-lg border border-gold-300 bg-white px-2.5 py-1.5 text-xs"
                    value={editingReview.rating}
                    onChange={(e) => setEditingReview({ ...editingReview, rating: Number(e.target.value) })}
                  >
                    {[5, 4, 3, 2, 1].map((r) => <option key={r} value={r}>{r} Stars</option>)}
                  </select>
                </div>
                <textarea
                  required
                  rows={2}
                  className="w-full rounded-lg border border-gold-300 bg-white px-2.5 py-1.5 text-xs"
                  value={editingReview.comment}
                  onChange={(e) => setEditingReview({ ...editingReview, comment: e.target.value })}
                />
                <div className="flex gap-2">
                  <button type="submit" className="px-4 py-1.5 rounded-lg gold-gradient-bg text-white text-xs font-semibold">Save Changes</button>
                  <button type="button" onClick={() => setEditingReview(null)} className="px-4 py-1.5 rounded-lg border border-gold-300 text-xs font-semibold">Cancel</button>
                </div>
              </form>
            ) : (
              <p className="text-xs text-charcoal-700 leading-relaxed bg-gold-50/30 p-3 rounded-xl border border-gold-100">
                "{rev.comment}"
              </p>
            )}

            <div className="flex flex-wrap gap-2 items-center">
              <input
                type="text"
                className="flex-1 min-w-[200px] rounded-xl border border-gold-200 bg-white px-3 py-1.5 text-xs"
                placeholder="Write a public studio reply..."
                value={replyDrafts[rev.id] ?? rev.reply ?? ''}
                onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [rev.id]: e.target.value }))}
              />
              <button
                type="button"
                onClick={() => updateReview(rev.id, { reply: replyDrafts[rev.id] ?? rev.reply ?? '' })}
                className="px-4 py-1.5 rounded-xl bg-charcoal-900 text-gold-300 text-xs font-semibold hover:opacity-90"
              >
                Save Reply
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Pagination Controls */}
      <div className="flex items-center justify-between pt-2 border-t border-gold-100 text-xs">
        <span className="text-charcoal-500">Page {page}</span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-3 py-1 rounded-lg border border-gold-200 disabled:opacity-40"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={reviews.length < pageSize}
            onClick={() => setPage((p) => p + 1)}
            className="px-3 py-1 rounded-lg border border-gold-200 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
};
