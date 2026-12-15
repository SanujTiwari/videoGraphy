import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api';
import { subscribeLiveSync } from '../utils/liveSync';
import { Star, Send, CheckCircle, ChevronLeft, ChevronRight, MessageSquareQuote } from 'lucide-react';

export const FeedbackSection = () => {
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageIndex, setPageIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [showForm, setShowForm] = useState(false);

  const [form, setForm] = useState({
    customer_name: '',
    event_type: '',
    rating: 5,
    comment: '',
    website: '', // honeypot
  });
  const [submitting, setSubmitting] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');
  const [feedbackSuccess, setFeedbackSuccess] = useState('');

  const fetchReviews = useCallback(async () => {
    try {
      const data = await apiRequest(`/reviews?t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      setReviews(Array.isArray(data?.reviews) ? data.reviews : []);
      setPageIndex(0);
    } catch {
      // Keep existing reviews on transient network failure
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReviews();
    return subscribeLiveSync('reviews:updated', fetchReviews);
  }, [fetchReviews]);

  const pageSize = 3;
  const totalPages = Math.max(1, Math.ceil(reviews.length / pageSize));
  const safePage = pageIndex % totalPages;
  const visibleReviews = reviews.slice(safePage * pageSize, safePage * pageSize + pageSize);

  useEffect(() => {
    if (totalPages <= 1 || isPaused) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const timer = setInterval(() => {
      setPageIndex((p) => (p + 1) % totalPages);
    }, 5500);
    return () => clearInterval(timer);
  }, [totalPages, isPaused]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFeedbackError('');
    setFeedbackSuccess('');

    if (form.customer_name.trim().length < 2) {
      return setFeedbackError('Please enter your name (at least 2 characters).');
    }
    if (form.comment.trim().length < 10) {
      return setFeedbackError('Please write at least 10 characters of feedback.');
    }

    setSubmitting(true);
    try {
      const res = await apiRequest('/reviews', {
        method: 'POST',
        body: JSON.stringify({
          customer_name: form.customer_name.trim(),
          event_type: form.event_type.trim() || 'Wedding Event',
          rating: Number(form.rating),
          comment: form.comment.trim(),
          website: form.website,
        }),
      });
      setFeedbackSuccess(res.message || 'Thank you! Your review has been submitted for studio approval.');
      setForm({ customer_name: '', event_type: '', rating: 5, comment: '', website: '' });
    } catch (err) {
      setFeedbackError(err.message || 'Could not submit feedback.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="reviews"
      className="scroll-animate max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <span className="text-xs font-bold uppercase tracking-widest text-gold-600 gold-gradient-text">
            Happy Couples &amp; Clients
          </span>
          <h2 className="font-serif text-3xl sm:text-4xl font-bold text-charcoal-900">
            Client Feedback &amp; Reviews
          </h2>
          <p className="text-xs sm:text-sm text-charcoal-600">
            Real stories from couples and families who trusted Anmol VideoGraphy with their memories.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPageIndex((p) => (p - 1 + totalPages) % totalPages)}
                className="p-2 rounded-full border border-gold-300 bg-white text-charcoal-800 hover:bg-gold-50 transition"
                aria-label="Previous reviews"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setPageIndex((p) => (p + 1) % totalPages)}
                className="p-2 rounded-full border border-gold-300 bg-white text-charcoal-800 hover:bg-gold-50 transition"
                aria-label="Next reviews"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowForm((s) => !s)}
            className="gold-gradient-bg text-white px-5 py-2.5 rounded-full text-xs font-bold shadow-sm hover:opacity-95 transition flex items-center gap-1.5"
          >
            <MessageSquareQuote className="w-4 h-4" />
            {showForm ? 'Close Review Form' : 'Write a Review'}
          </button>
        </div>
      </div>

      {/* Public Feedback Form (no login required) */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-gold-300/50 rounded-3xl p-6 sm:p-8 shadow-sm space-y-4 max-w-2xl"
        >
          <h3 className="font-serif text-xl font-bold text-charcoal-900">Share Your Experience</h3>

          {/* Honeypot */}
          <input
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={form.website}
            onChange={(e) => setForm({ ...form, website: e.target.value })}
            className="hidden"
            aria-hidden="true"
          />

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-charcoal-700 block mb-1">Your Name *</label>
              <input
                required
                minLength={2}
                maxLength={80}
                className="rounded-xl border border-gold-300/70 bg-white px-3.5 py-2 text-sm w-full"
                placeholder="e.g. Rohan & Priya"
                value={form.customer_name}
                onChange={(e) => setForm({ ...form, customer_name: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-charcoal-700 block mb-1">Event Type (Optional)</label>
              <select
                className="rounded-xl border border-gold-300/70 bg-white px-3.5 py-2 text-sm w-full"
                value={form.event_type}
                onChange={(e) => setForm({ ...form, event_type: e.target.value })}
              >
                <option value="">Select Event Type (Optional)</option>
                <option value="Wedding">Wedding</option>
                <option value="Pre-Wedding">Pre-Wedding</option>
                <option value="Engagement">Engagement</option>
                <option value="Haldi & Mehendi">Haldi &amp; Mehendi</option>
                <option value="Reception">Reception</option>
                <option value="Birthday">Birthday</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-charcoal-700 block mb-1.5">Your Rating *</label>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setForm({ ...form, rating: star })}
                  className="p-1 rounded-lg hover:scale-110 transition-transform"
                  aria-label={`Rate ${star} stars`}
                >
                  <Star
                    className={`w-6 h-6 ${
                      star <= form.rating ? 'text-amber-500 fill-amber-400' : 'text-charcoal-300'
                    }`}
                  />
                </button>
              ))}
              <span className="text-xs font-semibold text-charcoal-600 ml-2">{form.rating} / 5</span>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-charcoal-700 block mb-1">Your Feedback *</label>
            <textarea
              required
              minLength={10}
              maxLength={1500}
              rows={3}
              className="rounded-xl border border-gold-300/70 bg-white px-3.5 py-2 text-sm w-full"
              placeholder="Tell us about our photography, cinematography, team behavior, and delivery..."
              value={form.comment}
              onChange={(e) => setForm({ ...form, comment: e.target.value })}
            />
          </div>

          {feedbackError && <p className="text-xs font-semibold text-red-600">{feedbackError}</p>}
          {feedbackSuccess && (
            <p className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
              <CheckCircle className="w-4 h-4 shrink-0" /> {feedbackSuccess}
            </p>
          )}

          <button
            disabled={submitting}
            type="submit"
            className="gold-gradient-bg text-white px-6 py-2.5 rounded-full text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
          >
            <Send className="w-3.5 h-3.5" /> {submitting ? 'Submitting...' : 'Submit Review'}
          </button>
        </form>
      )}

      {/* Published Reviews Carousel Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[1, 2, 3].map((n) => (
            <div key={n} className="bg-white p-6 rounded-3xl border border-gold-200 animate-pulse space-y-3">
              <div className="h-4 bg-gold-100 rounded w-24" />
              <div className="h-16 bg-gold-100/70 rounded w-full" />
              <div className="h-4 bg-gold-100 rounded w-1/2" />
            </div>
          ))}
        </div>
      ) : reviews.length === 0 ? (
        <div className="bg-white p-8 rounded-3xl border border-gold-300/40 text-center text-xs text-charcoal-500">
          No published reviews yet. Be the first couple to share your experience!
        </div>
      ) : (
        <div className="space-y-4">
          <div key={safePage} className="grid grid-cols-1 md:grid-cols-3 gap-6 page-transition-enter">
            {visibleReviews.map((rev) => (
              <div
                key={rev.id}
                className="bg-white p-6 rounded-3xl border border-gold-300/40 shadow-sm hover:shadow-md transition flex flex-col justify-between space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1 text-amber-500">
                      {[...Array(Math.min(5, Math.max(1, Number(rev.rating || 5))))].map((_, i) => (
                        <Star key={i} className="w-4 h-4 fill-amber-400" />
                      ))}
                    </div>
                    {rev.created_at && (
                      <span className="text-[10px] text-charcoal-400">
                        {String(rev.created_at).slice(0, 10)}
                      </span>
                    )}
                  </div>

                  {rev.title && rev.title !== 'Client Experience' && (
                    <h4 className="font-serif font-bold text-base text-charcoal-900">"{rev.title}"</h4>
                  )}
                  <p className="text-xs text-charcoal-600 leading-relaxed">"{rev.comment}"</p>

                  {rev.reply && (
                    <div className="p-2.5 rounded-xl bg-gold-50/70 border border-gold-200/70 text-[11px] text-charcoal-700">
                      <span className="font-bold text-gold-800">Studio Reply: </span>
                      {rev.reply}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-gold-100 flex items-center justify-between text-xs">
                  <span className="font-bold text-charcoal-900">{rev.customer_name}</span>
                  {rev.event_type && <span className="text-gold-700 font-semibold">{rev.event_type}</span>}
                </div>
              </div>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex justify-center gap-1.5 pt-1">
              {Array.from({ length: totalPages }).map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setPageIndex(idx)}
                  aria-label={`Review page ${idx + 1}`}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === safePage ? 'w-6 bg-gold-500' : 'w-2 bg-gold-200 hover:bg-gold-300'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
