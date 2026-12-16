import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api';
import { useAuth } from '../context/AuthContext';
import { subscribeLiveSync } from '../utils/liveSync';
import { SocialPlatformIcon, getPlatformMeta } from './SocialPlatformIcon';
import { BrandLogo } from './BrandLogo';
import { Heart, MessageCircle, ExternalLink, Play, Send, Flag, Sparkles, ArrowRight } from 'lucide-react';

function getGuestId() {
  if (typeof window === 'undefined') return 'guest';
  let id = localStorage.getItem('anmol_guest_id');
  if (!id) {
    id = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `g-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem('anmol_guest_id', id);
  }
  return id;
}

function SocialPostCard({ post, user, guestId, onPostMutated }) {
  const meta = getPlatformMeta(post.platform);
  const [showEmbed, setShowEmbed] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [liked, setLiked] = useState(Boolean(post.liked_by_me));
  const [likeCount, setLikeCount] = useState(Number(post.like_count || 0));
  const [likeBusy, setLikeBusy] = useState(false);

  const [comments, setComments] = useState(post.comments || []);
  const [commentCount, setCommentCount] = useState(Number(post.comment_count || 0));
  const [loadingMore, setLoadingMore] = useState(false);
  const [guestName, setGuestName] = useState(() => (typeof localStorage !== 'undefined' ? localStorage.getItem('anmol_guest_name') || '' : ''));
  const [commentText, setCommentText] = useState('');
  const [commentError, setCommentError] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [reportedIds, setReportedIds] = useState(() => new Set());

  useEffect(() => {
    setLiked(Boolean(post.liked_by_me));
    setLikeCount(Number(post.like_count || 0));
    setComments(post.comments || []);
    setCommentCount(Number(post.comment_count || 0));
  }, [post]);

  const toggleLike = async () => {
    if (likeBusy) return;
    setLikeBusy(true);
    try {
      const res = await apiRequest(`/social/posts/${post.id}/like`, {
        method: 'POST',
        headers: { 'X-Guest-Id': guestId },
        body: JSON.stringify({ guest_id: guestId }),
      });
      setLiked(Boolean(res.liked));
      setLikeCount(Number(res.like_count || 0));
      onPostMutated?.();
    } catch {
      // Ignore transient network errors
    } finally {
      setLikeBusy(false);
    }
  };

  const loadMoreComments = async () => {
    setLoadingMore(true);
    try {
      const res = await apiRequest(`/social/posts/${post.id}/comments?limit=10&offset=${comments.length}`);
      const next = res.comments || [];
      setComments((prev) => [...prev, ...next]);
      setCommentCount(Number(res.total ?? commentCount));
    } catch {
      // Ignore
    } finally {
      setLoadingMore(false);
    }
  };

  const submitComment = async (e) => {
    e.preventDefault();
    setCommentError('');
    const resolvedName = user?.full_name && user.full_name !== 'Customer' ? user.full_name : guestName.trim();
    if (resolvedName.length < 2) {
      return setCommentError('Please enter your name.');
    }
    if (commentText.trim().length < 2) {
      return setCommentError('Please enter a comment.');
    }
    if (!user && typeof localStorage !== 'undefined') {
      localStorage.setItem('anmol_guest_name', resolvedName);
    }

    setCommentBusy(true);
    try {
      const res = await apiRequest(`/social/posts/${post.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ guest_name: resolvedName, comment_text: commentText.trim() }),
      });
      if (res.comment) {
        setComments((prev) => [res.comment, ...prev]);
      }
      setCommentCount(Number(res.comment_count ?? commentCount + 1));
      setCommentText('');
      setShowComments(true);
    } catch (err) {
      setCommentError(err.message || 'Could not post comment.');
    } finally {
      setCommentBusy(false);
    }
  };

  const reportComment = async (commentId) => {
    if (reportedIds.has(commentId)) return;
    try {
      await apiRequest(`/social/comments/${commentId}/report`, { method: 'POST' });
      setReportedIds((prev) => new Set(prev).add(commentId));
    } catch {
      // Ignore
    }
  };

  return (
    <article className="bg-white rounded-3xl border border-gold-300/40 shadow-sm hover:shadow-xl transition-all duration-300 overflow-hidden flex flex-col justify-between">
      <div>
        {/* Card Header */}
        <div className="p-4 flex items-center justify-between gap-2 border-b border-gold-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo size="sm" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-charcoal-900 truncate">Anmol VideoGraphy</p>
              <p className="text-[11px] text-charcoal-400">
                {post.published_at || String(post.created_at || '').slice(0, 10)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {Boolean(post.is_featured) && (
              <span className="px-2 py-0.5 rounded-full bg-gold-100 text-gold-800 text-[10px] font-bold flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> Pinned
              </span>
            )}
            <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border flex items-center gap-1 ${meta.badgeCls}`}>
              <SocialPlatformIcon platform={post.platform} className="w-3.5 h-3.5" />
              {meta.name}
            </span>
          </div>
        </div>

        {/* Media / Lazy Embed Preview */}
        <div className="relative bg-charcoal-950 aspect-[16/10] overflow-hidden">
          {showEmbed && post.embed_url ? (
            <iframe
              src={post.embed_url}
              title={post.caption}
              className="w-full h-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              loading="lazy"
            />
          ) : (
            <button
              type="button"
              onClick={() => (post.embed_url ? setShowEmbed(true) : window.open(post.post_url, '_blank', 'noopener,noreferrer'))}
              className="group relative w-full h-full flex items-center justify-center text-left"
            >
              {post.thumbnail_url ? (
                <img
                  src={post.thumbnail_url}
                  alt={post.caption}
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-charcoal-900 via-charcoal-800 to-charcoal-950 flex flex-col items-center justify-center gap-2 text-gold-300 p-6 text-center">
                  <SocialPlatformIcon platform={post.platform} className="w-10 h-10" />
                  <span className="text-xs font-semibold text-white/90">
                    Click to load {meta.name} {post.embed_type || 'post'}
                  </span>
                </div>
              )}
              <div className="absolute inset-0 bg-black/25 group-hover:bg-black/40 transition flex items-center justify-center">
                <span className="w-12 h-12 rounded-full bg-white/90 text-charcoal-900 shadow-lg flex items-center justify-center group-hover:scale-110 transition-transform">
                  <Play className="w-5 h-5 fill-charcoal-900 ml-0.5" />
                </span>
              </div>
            </button>
          )}
        </div>

        {/* Caption & Description */}
        <div className="p-4 space-y-1.5">
          <h3 className="font-serif font-bold text-base text-charcoal-900 leading-snug">
            {post.caption}
          </h3>
          {post.description && (
            <p className="text-xs text-charcoal-600 leading-relaxed line-clamp-3">
              {post.description}
            </p>
          )}
        </div>
      </div>

      {/* Actions & Comments */}
      <div className="px-4 pb-4 space-y-3">
        <div className="pt-2.5 border-t border-gold-100 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleLike}
              disabled={likeBusy}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-semibold transition ${
                liked
                  ? 'bg-rose-50 border-rose-200 text-rose-600'
                  : 'bg-white border-gold-200 text-charcoal-700 hover:bg-gold-50'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-rose-500 text-rose-500' : ''}`} />
              <span>{likeCount}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowComments((s) => !s)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-gold-200 bg-white text-charcoal-700 hover:bg-gold-50 font-semibold transition"
            >
              <MessageCircle className="w-3.5 h-3.5 text-gold-600" />
              <span>{commentCount}</span>
            </button>
          </div>

          <a
            href={post.post_url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-semibold text-gold-700 hover:text-gold-800 hover:underline inline-flex items-center gap-1"
          >
            Watch on {meta.name} <ExternalLink className="w-3 h-3" />
          </a>
        </div>

        {/* Comments Drawer */}
        {showComments && (
          <div className="pt-3 border-t border-gold-100 space-y-3">
            {post.comments_enabled === 0 ? (
              <p className="text-[11px] text-charcoal-400 italic">Comments are turned off for this post.</p>
            ) : (
              <form onSubmit={submitComment} className="space-y-2">
                {!user && (
                  <input
                    required
                    minLength={2}
                    maxLength={60}
                    placeholder="Your name"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    className="w-full rounded-xl border border-gold-200 bg-white px-3 py-1.5 text-xs"
                  />
                )}
                <div className="flex gap-2">
                  <input
                    required
                    minLength={2}
                    maxLength={800}
                    placeholder={user ? `Comment as ${user.full_name}...` : 'Write a comment...'}
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    className="flex-1 rounded-xl border border-gold-200 bg-white px-3 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={commentBusy}
                    className="px-3.5 py-1.5 rounded-xl gold-gradient-bg text-white text-xs font-bold flex items-center gap-1 disabled:opacity-60"
                  >
                    <Send className="w-3 h-3" />
                  </button>
                </div>
                {commentError && <p className="text-[11px] text-red-600">{commentError}</p>}
              </form>
            )}

            <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
              {comments.length === 0 ? (
                <p className="text-[11px] text-charcoal-400">No comments yet. Be the first!</p>
              ) : (
                comments.map((c) => (
                  <div key={c.id} className="p-2.5 rounded-xl bg-gold-50/40 border border-gold-100 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-charcoal-900">{c.guest_name}</span>
                      <div className="flex items-center gap-2 text-[10px] text-charcoal-400">
                        <span>{c.created_at ? String(c.created_at).slice(0, 10) : ''}</span>
                        <button
                          type="button"
                          onClick={() => reportComment(c.id)}
                          title={reportedIds.has(c.id) ? 'Reported' : 'Report comment'}
                          className={`hover:text-red-600 ${reportedIds.has(c.id) ? 'text-red-500' : ''}`}
                        >
                          <Flag className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <p className="text-charcoal-700 leading-relaxed">{c.comment_text}</p>
                  </div>
                ))
              )}
            </div>

            {comments.length < commentCount && (
              <button
                type="button"
                onClick={loadMoreComments}
                disabled={loadingMore}
                className="w-full py-1.5 rounded-xl border border-gold-200 text-[11px] font-semibold text-gold-700 hover:bg-gold-50"
              >
                {loadingMore ? 'Loading...' : `Load more comments (${commentCount - comments.length} remaining)`}
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

export const SocialFootprintsSection = ({ limit = null }) => {
  const { user } = useAuth();
  const guestId = useMemo(() => getGuestId(), []);
  const [posts, setPosts] = useState([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchPosts = useCallback(async () => {
    try {
      const q = new URLSearchParams({ t: String(Date.now()) });
      if (filter !== 'all') q.set('platform', filter);
      const data = await apiRequest(`/social/posts?${q}`, {
        cache: 'no-store',
        headers: { 'X-Guest-Id': guestId },
      });
      setPosts(Array.isArray(data?.posts) ? data.posts : []);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load Social Footprints.');
    } finally {
      setLoading(false);
    }
  }, [filter, guestId]);

  useEffect(() => {
    fetchPosts();
    return subscribeLiveSync('social:updated', fetchPosts);
  }, [fetchPosts]);

  return (
    <section id="social-footprints" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10 scroll-mt-24">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <span className="text-xs font-bold uppercase tracking-widest text-gold-600 gold-gradient-text">
            Behind The Lens &amp; Reels
          </span>
          <h2 className="font-serif text-3xl sm:text-4xl font-bold text-charcoal-900">
            Social Footprints
          </h2>
          <p className="text-xs sm:text-sm text-charcoal-600">
            Latest wedding reels, highlight films, and stories published by Anmol VideoGraphy.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          {[
            { id: 'all', label: 'All Platforms' },
            { id: 'instagram', label: 'Instagram' },
            { id: 'youtube', label: 'YouTube' },
            { id: 'facebook', label: 'Facebook' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-4 py-2 rounded-full font-semibold border transition flex items-center gap-1.5 ${
                filter === tab.id
                  ? 'gold-gradient-bg text-white border-transparent shadow-sm'
                  : 'bg-white text-charcoal-700 border-gold-300 hover:bg-gold-50'
              }`}
            >
              {tab.id !== 'all' && <SocialPlatformIcon platform={tab.id} className="w-3.5 h-3.5" />}
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((n) => (
            <div key={n} className="rounded-3xl border border-gold-200 bg-white overflow-hidden animate-pulse">
              <div className="h-14 bg-gold-50" />
              <div className="h-52 bg-gold-100/60" />
              <div className="p-4 space-y-2">
                <div className="h-4 bg-gold-100 rounded w-3/4" />
                <div className="h-3 bg-gold-100/70 rounded w-1/2" />
              </div>
            </div>
          ))}
        </div>
      )}

      {error && <p className="text-center text-sm text-red-600">{error}</p>}

      {!loading && !error && posts.length === 0 && (
        <div className="max-w-lg mx-auto text-center bg-white border border-gold-300/40 rounded-3xl p-10 shadow-sm space-y-2">
          <h3 className="font-serif text-xl font-bold text-charcoal-900">No Social Posts Yet</h3>
          <p className="text-xs text-charcoal-500">
            Our latest Instagram reels, YouTube films, and Facebook highlights will appear here once published.
          </p>
        </div>
      )}

      {!loading && posts.length > 0 && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-start">
            {(limit ? posts.slice(0, limit) : posts).map((post) => (
              <SocialPostCard
                key={post.id}
                post={post}
                user={user}
                guestId={guestId}
              />
            ))}
          </div>

          {limit && (
            <div className="text-center mt-10">
              <Link
                to="/social-footprints"
                className="inline-flex items-center gap-2 px-8 py-3.5 rounded-full border border-gold-400 text-charcoal-900 hover:text-white hover:gold-gradient-bg font-semibold text-xs tracking-wider uppercase transition-all shadow-sm"
              >
                Explore More Social Footprints <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          )}
        </>
      )}
    </section>
  );
};
