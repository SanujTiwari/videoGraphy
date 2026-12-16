import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api';
import { uploadToCloudinarySigned } from '../utils/cloudinaryUpload';
import { notifyLiveSync } from '../utils/liveSync';
import { SocialPlatformIcon, getPlatformMeta } from './SocialPlatformIcon';
import {
  Share2,
  Plus,
  Trash2,
  Edit2,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  Star,
  MessageCircle,
  Heart,
  ExternalLink,
  Upload,
  Check,
} from 'lucide-react';

const box = 'bg-white border border-gold-300/40 rounded-3xl p-6 shadow-sm space-y-5';
const inputClass = 'rounded-xl border border-gold-300/60 bg-white px-3.5 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold-400';
const labelClass = 'text-xs font-semibold text-charcoal-700 block mb-1';

export const SocialMediaManager = () => {
  const [subTab, setSubTab] = useState('footprints'); // 'profiles' | 'footprints' | 'comments'
  const [links, setLinks] = useState([]);
  const [posts, setPosts] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [comments, setComments] = useState([]);
  const [commentFilter, setCommentFilter] = useState('all');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Profile link form
  const [editingLinkId, setEditingLinkId] = useState(null);
  const [linkForm, setLinkForm] = useState({
    platform: 'instagram',
    label: '',
    profile_url: '',
    is_active: 1,
  });
  const [quickUrls, setQuickUrls] = useState({
    instagram: '',
    facebook: '',
    youtube: '',
  });

  // Social Footprints post form
  const [editingPostId, setEditingPostId] = useState(null);
  const [postForm, setPostForm] = useState({
    platform: 'instagram',
    post_url: '',
    caption: '',
    description: '',
    thumbnail_url: '',
    thumbnail_public_id: '',
    published_at: new Date().toISOString().slice(0, 10),
    status: 'published',
    is_featured: 0,
    comments_enabled: 1,
  });

  const loadAll = async () => {
    try {
      const [linksRes, postsRes, analyticsRes, commentsRes] = await Promise.all([
        apiRequest('/social/admin/links'),
        apiRequest('/social/admin/posts'),
        apiRequest('/social/admin/analytics'),
        apiRequest(`/social/admin/comments${commentFilter !== 'all' ? `?status=${commentFilter}` : ''}`),
      ]);
      const loadedLinks = linksRes.links || [];
      setLinks(loadedLinks);
      setQuickUrls({
        instagram: loadedLinks.find((l) => l.platform === 'instagram')?.profile_url || '',
        facebook: loadedLinks.find((l) => l.platform === 'facebook')?.profile_url || '',
        youtube: loadedLinks.find((l) => l.platform === 'youtube')?.profile_url || '',
      });
      setPosts(postsRes.posts || []);
      setAnalytics(analyticsRes.analytics || null);
      setComments(commentsRes.comments || []);
    } catch (err) {
      setError(err.message || 'Failed to load social media data.');
    }
  };

  useEffect(() => {
    loadAll();
  }, [commentFilter]);

  const saveQuickProfiles = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      for (const platform of ['instagram', 'facebook', 'youtube']) {
        const url = String(quickUrls[platform] || '').trim();
        const existing = links.find((l) => l.platform === platform);
        if (!url) continue;
        if (existing) {
          if (existing.profile_url !== url || !existing.is_active) {
            await apiRequest(`/social/admin/links/${existing.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ profile_url: url, is_active: 1 }),
            });
          }
        } else {
          await apiRequest('/social/admin/links', {
            method: 'POST',
            body: JSON.stringify({ platform, profile_url: url, is_active: 1 }),
          });
        }
      }
      setMessage('Footer social media profile links updated.');
      notifyLiveSync('social:updated');
      loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  // --- Profile Links Handlers ---
  const saveLink = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (editingLinkId) {
        await apiRequest(`/social/admin/links/${editingLinkId}`, {
          method: 'PATCH',
          body: JSON.stringify(linkForm),
        });
        setMessage('Social profile updated.');
      } else {
        await apiRequest('/social/admin/links', {
          method: 'POST',
          body: JSON.stringify(linkForm),
        });
        setMessage('Social profile added to footer.');
      }
      setEditingLinkId(null);
      setLinkForm({ platform: 'instagram', label: '', profile_url: '', is_active: 1 });
      notifyLiveSync('social:updated');
      loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleLinkActive = async (link) => {
    try {
      await apiRequest(`/social/admin/links/${link.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: link.is_active ? 0 : 1 }),
      });
      notifyLiveSync('social:updated');
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const deleteLink = async (link) => {
    if (!window.confirm(`Remove ${link.platform} profile link from footer?`)) return;
    try {
      await apiRequest(`/social/admin/links/${link.id}`, { method: 'DELETE' });
      notifyLiveSync('social:updated');
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const moveLink = async (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= links.length) return;
    const next = [...links];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    setLinks(next);
    try {
      await apiRequest('/social/admin/links/reorder', {
        method: 'PATCH',
        body: JSON.stringify({ ids: next.map((l) => l.id) }),
      });
      notifyLiveSync('social:updated');
    } catch (err) {
      setError(err.message);
      loadAll();
    }
  };

  // --- Social Footprints Post Handlers ---
  const handleThumbUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const uploaded = await uploadToCloudinarySigned({
        file,
        category: 'Social_Footprints',
        mediaType: 'image',
        folderPrefix: 'anmol_videography',
      });
      setPostForm((prev) => ({
        ...prev,
        thumbnail_url: uploaded.image_url,
        thumbnail_public_id: uploaded.public_id,
      }));
      setMessage('Thumbnail uploaded.');
    } catch (err) {
      setError(err.message || 'Thumbnail upload failed.');
    } finally {
      setBusy(false);
    }
  };

  const savePost = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (editingPostId) {
        await apiRequest(`/social/admin/posts/${editingPostId}`, {
          method: 'PATCH',
          body: JSON.stringify(postForm),
        });
        setMessage('Social post updated.');
      } else {
        await apiRequest('/social/admin/posts', {
          method: 'POST',
          body: JSON.stringify(postForm),
        });
        setMessage('Social post saved.');
      }
      setEditingPostId(null);
      setPostForm({
        platform: 'instagram',
        post_url: '',
        caption: '',
        description: '',
        thumbnail_url: '',
        thumbnail_public_id: '',
        published_at: new Date().toISOString().slice(0, 10),
        status: 'published',
        is_featured: 0,
        comments_enabled: 1,
      });
      notifyLiveSync('social:updated');
      loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const updatePostQuick = async (id, patch) => {
    try {
      await apiRequest(`/social/admin/posts/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      notifyLiveSync('social:updated');
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const deletePost = async (post) => {
    if (!window.confirm(`Delete post "${post.caption}"?`)) return;
    try {
      await apiRequest(`/social/admin/posts/${post.id}`, { method: 'DELETE' });
      notifyLiveSync('social:updated');
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const movePost = async (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= posts.length) return;
    const next = [...posts];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    setPosts(next);
    try {
      await apiRequest('/social/admin/posts/reorder', {
        method: 'PATCH',
        body: JSON.stringify({ ids: next.map((p) => p.id) }),
      });
      notifyLiveSync('social:updated');
    } catch (err) {
      setError(err.message);
      loadAll();
    }
  };

  const moderateComment = async (commentId, status) => {
    try {
      await apiRequest(`/social/admin/comments/${commentId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notifyLiveSync('social:updated');
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const deleteComment = async (commentId) => {
    if (!window.confirm('Delete this comment permanently?')) return;
    try {
      await apiRequest(`/social/admin/comments/${commentId}`, { method: 'DELETE' });
      notifyLiveSync('social:updated');
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'footprints', label: 'Social Footprints Manager' },
            { id: 'profiles', label: 'Footer Profile Links' },
            { id: 'comments', label: `Comments (${comments.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-4 py-2 rounded-full text-xs font-bold border transition ${
                subTab === t.id
                  ? 'gold-gradient-bg text-white border-transparent'
                  : 'bg-white text-charcoal-700 border-gold-300 hover:bg-gold-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {message && <p className="text-xs font-semibold text-emerald-700">{message}</p>}
      {error && <p className="text-xs font-semibold text-red-600">{error}</p>}

      {/* Engagement Analytics Summary */}
      {analytics && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            ['Published Posts', analytics.total_published],
            ['Total Likes', analytics.total_likes],
            ['Total Comments', analytics.total_comments],
            ['Instagram', analytics.instagram_count],
            ['YouTube', analytics.youtube_count],
            ['Facebook', analytics.facebook_count],
          ].map(([k, v]) => (
            <div key={k} className="bg-white border border-gold-300/40 rounded-2xl p-4 shadow-xs">
              <p className="text-[11px] uppercase tracking-wider text-charcoal-400">{k}</p>
              <p className="font-serif text-xl font-bold text-charcoal-900 mt-0.5">{v}</p>
            </div>
          ))}
        </div>
      )}

      {(analytics?.most_liked_post || analytics?.most_commented_post) && (
        <div className="grid sm:grid-cols-2 gap-3 text-xs">
          {analytics.most_liked_post && (
            <div className="bg-white border border-gold-200 rounded-2xl p-4 flex items-center justify-between gap-2">
              <span className="text-charcoal-500 font-semibold">Most Liked Post:</span>
              <span className="font-bold text-charcoal-900 truncate">
                {analytics.most_liked_post.caption} ({analytics.most_liked_post.like_count} likes)
              </span>
            </div>
          )}
          {analytics.most_commented_post && (
            <div className="bg-white border border-gold-200 rounded-2xl p-4 flex items-center justify-between gap-2">
              <span className="text-charcoal-500 font-semibold">Most Commented Post:</span>
              <span className="font-bold text-charcoal-900 truncate">
                {analytics.most_commented_post.caption} ({analytics.most_commented_post.comment_count} comments)
              </span>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 1: FOOTER PROFILE LINKS */}
      {subTab === 'profiles' && (
        <div className="space-y-6">
          <form onSubmit={saveQuickProfiles} className={box}>
            <div className="border-b border-gold-200/60 pb-3">
              <h3 className="font-serif text-xl font-bold text-charcoal-900 flex items-center gap-2">
                <Share2 className="w-5 h-5 text-gold-600" />
                Footer Social Media Profiles (Instagram, Facebook &amp; YouTube)
              </h3>
              <p className="text-xs text-charcoal-500 mt-1">
                Clients can click these icons in the website footer to visit your official profiles directly.
              </p>
            </div>
            <div className="grid md:grid-cols-3 gap-4">
              {[
                { key: 'instagram', label: 'Instagram Profile URL', placeholder: 'https://instagram.com/anmolvideography' },
                { key: 'facebook', label: 'Facebook Profile / Page URL', placeholder: 'https://facebook.com/anmolvideography' },
                { key: 'youtube', label: 'YouTube Channel URL', placeholder: 'https://youtube.com/@anmolvideography' },
              ].map((item) => (
                <div key={item.key}>
                  <label className={labelClass}>{item.label}</label>
                  <input
                    type="url"
                    className={inputClass}
                    placeholder={item.placeholder}
                    value={quickUrls[item.key]}
                    onChange={(e) => setQuickUrls({ ...quickUrls, [item.key]: e.target.value })}
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <button disabled={busy} className="gold-gradient-bg text-white px-6 py-2.5 rounded-full text-xs font-bold flex items-center gap-1.5">
                <Check className="w-4 h-4" /> Save Footer Profile Links
              </button>
            </div>
          </form>

          <form onSubmit={saveLink} className={box}>
            <div className="flex items-center justify-between border-b border-gold-200/60 pb-3">
              <h3 className="font-serif text-xl font-bold text-charcoal-900 flex items-center gap-2">
                <Share2 className="w-5 h-5 text-gold-600" />
                {editingLinkId ? 'Edit Footer Social Profile' : 'Add Footer Social Profile'}
              </h3>
              {editingLinkId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingLinkId(null);
                    setLinkForm({ platform: 'instagram', label: '', profile_url: '', is_active: 1 });
                  }}
                  className="text-xs font-semibold text-charcoal-600 hover:underline"
                >
                  Cancel
                </button>
              )}
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <label className={labelClass}>Platform *</label>
                <select
                  className={inputClass}
                  value={linkForm.platform}
                  onChange={(e) => setLinkForm({ ...linkForm, platform: e.target.value })}
                >
                  <option value="instagram">Instagram</option>
                  <option value="youtube">YouTube</option>
                  <option value="facebook">Facebook</option>
                  <option value="x">X (Twitter)</option>
                  <option value="website">Website / Other</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass}>Profile URL *</label>
                <input
                  required
                  type="url"
                  className={inputClass}
                  placeholder="https://instagram.com/anmolvideography"
                  value={linkForm.profile_url}
                  onChange={(e) => setLinkForm({ ...linkForm, profile_url: e.target.value })}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-charcoal-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(linkForm.is_active)}
                  onChange={(e) => setLinkForm({ ...linkForm, is_active: e.target.checked ? 1 : 0 })}
                />
                Show in website footer
              </label>
              <button disabled={busy} className="gold-gradient-bg text-white px-6 py-2.5 rounded-full text-xs font-bold flex items-center gap-1.5">
                <Plus className="w-4 h-4" /> {editingLinkId ? 'Save Profile' : 'Add Profile'}
              </button>
            </div>
          </form>

          <div className={box}>
            <h3 className="font-serif text-lg font-bold text-charcoal-900">Footer Social Links ({links.length})</h3>
            {links.length === 0 ? (
              <p className="text-xs text-charcoal-500 py-4 text-center">No social profile links configured yet.</p>
            ) : (
              <div className="space-y-2.5">
                {links.map((link, idx) => {
                  const meta = getPlatformMeta(link.platform);
                  return (
                    <div key={link.id} className="p-3.5 rounded-2xl border border-gold-200 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-9 h-9 rounded-full bg-charcoal-900 text-gold-400 flex items-center justify-center shrink-0">
                          <SocialPlatformIcon platform={link.platform} className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-charcoal-900">{meta.name}</span>
                            <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${link.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-charcoal-200 text-charcoal-700'}`}>
                              {link.is_active ? 'Active' : 'Hidden'}
                            </span>
                          </div>
                          <a href={link.profile_url} target="_blank" rel="noopener noreferrer" className="text-xs text-gold-700 hover:underline truncate block">
                            {link.profile_url}
                          </a>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button type="button" onClick={() => moveLink(idx, -1)} disabled={idx === 0} className="p-1.5 rounded-lg border border-gold-200 disabled:opacity-40"><ArrowUp className="w-3.5 h-3.5" /></button>
                        <button type="button" onClick={() => moveLink(idx, 1)} disabled={idx === links.length - 1} className="p-1.5 rounded-lg border border-gold-200 disabled:opacity-40"><ArrowDown className="w-3.5 h-3.5" /></button>
                        <button type="button" onClick={() => toggleLinkActive(link)} className="p-1.5 rounded-lg border border-gold-200">{link.is_active ? <Eye className="w-4 h-4 text-emerald-600" /> : <EyeOff className="w-4 h-4 text-charcoal-500" />}</button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingLinkId(link.id);
                            setLinkForm({ platform: link.platform, label: link.label || '', profile_url: link.profile_url, is_active: link.is_active });
                          }}
                          className="p-1.5 rounded-lg border border-gold-200"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button type="button" onClick={() => deleteLink(link)} className="p-1.5 rounded-lg border border-red-200 text-red-600"><Trash2 className="w-4 h-4" /></button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 2: SOCIAL FOOTPRINTS PUBLISHER */}
      {subTab === 'footprints' && (
        <div className="space-y-6">
          <form onSubmit={savePost} className={box}>
            <div className="flex items-center justify-between border-b border-gold-200/60 pb-3">
              <h3 className="font-serif text-xl font-bold text-charcoal-900">
                {editingPostId ? 'Edit Social Footprints Post' : 'Publish to Social Footprints'}
              </h3>
              {editingPostId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingPostId(null);
                    setPostForm({
                      platform: 'instagram', post_url: '', caption: '', description: '', thumbnail_url: '',
                      thumbnail_public_id: '', published_at: new Date().toISOString().slice(0, 10),
                      status: 'published', is_featured: 0, comments_enabled: 1,
                    });
                  }}
                  className="text-xs font-semibold text-charcoal-600 hover:underline"
                >
                  Cancel
                </button>
              )}
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className={labelClass}>Platform *</label>
                <select
                  className={inputClass}
                  value={postForm.platform}
                  onChange={(e) => setPostForm({ ...postForm, platform: e.target.value })}
                >
                  <option value="instagram">Instagram (Post / Reel)</option>
                  <option value="youtube">YouTube (Video / Short)</option>
                  <option value="facebook">Facebook (Video / Post)</option>
                </select>
              </div>
              <div className="lg:col-span-2">
                <label className={labelClass}>Public Post / Video URL *</label>
                <input
                  required
                  type="url"
                  className={inputClass}
                  placeholder={postForm.platform === 'youtube' ? 'https://www.youtube.com/watch?v=...' : postForm.platform === 'instagram' ? 'https://www.instagram.com/reel/...' : 'https://www.facebook.com/...'}
                  value={postForm.post_url}
                  onChange={(e) => setPostForm({ ...postForm, post_url: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass}>Caption / Title *</label>
                <input
                  required
                  className={inputClass}
                  placeholder="e.g. Royal Haldi & Baraat Highlights in Udaipur"
                  value={postForm.caption}
                  onChange={(e) => setPostForm({ ...postForm, caption: e.target.value })}
                />
              </div>
              <div>
                <label className={labelClass}>Publication Date</label>
                <input
                  type="date"
                  className={inputClass}
                  value={postForm.published_at}
                  onChange={(e) => setPostForm({ ...postForm, published_at: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className={labelClass}>Description (Optional)</label>
                <textarea
                  rows={2}
                  className={inputClass}
                  placeholder="Short story or highlights..."
                  value={postForm.description}
                  onChange={(e) => setPostForm({ ...postForm, description: e.target.value })}
                />
              </div>
              <div>
                <label className={labelClass}>Status</label>
                <select
                  className={inputClass}
                  value={postForm.status}
                  onChange={(e) => setPostForm({ ...postForm, status: e.target.value })}
                >
                  <option value="published">Published (Live on Website)</option>
                  <option value="draft">Draft (Hidden)</option>
                  <option value="unpublished">Unpublished (Hidden)</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Custom Thumbnail (Optional)</label>
                <label className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-gold-400 bg-gold-50/40 px-4 py-2 text-xs font-semibold cursor-pointer">
                  <Upload className="w-4 h-4 text-gold-600" /> Upload Thumbnail
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleThumbUpload} />
                </label>
              </div>
              <div>
                <label className={labelClass}>Or Thumbnail URL</label>
                <input
                  type="url"
                  className={inputClass}
                  placeholder="Auto-fetched for YouTube if empty"
                  value={postForm.thumbnail_url}
                  onChange={(e) => setPostForm({ ...postForm, thumbnail_url: e.target.value })}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex flex-wrap gap-4 text-xs font-semibold text-charcoal-700">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(postForm.is_featured)}
                    onChange={(e) => setPostForm({ ...postForm, is_featured: e.target.checked ? 1 : 0 })}
                  />
                  Pin / Feature post
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(postForm.comments_enabled)}
                    onChange={(e) => setPostForm({ ...postForm, comments_enabled: e.target.checked ? 1 : 0 })}
                  />
                  Allow comments
                </label>
              </div>
              <button disabled={busy} className="gold-gradient-bg text-white px-6 py-2.5 rounded-full text-xs font-bold">
                {editingPostId ? 'Save Post Changes' : 'Save Social Post'}
              </button>
            </div>
          </form>

          <div className={box}>
            <h3 className="font-serif text-lg font-bold text-charcoal-900">Published &amp; Saved Posts ({posts.length})</h3>
            {posts.length === 0 ? (
              <p className="text-xs text-charcoal-500 py-4 text-center">No social posts created yet.</p>
            ) : (
              <div className="space-y-3">
                {posts.map((post, idx) => {
                  const meta = getPlatformMeta(post.platform);
                  return (
                    <div key={post.id} className="p-4 rounded-2xl border border-gold-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-20 h-14 rounded-xl bg-charcoal-900 overflow-hidden shrink-0 flex items-center justify-center text-gold-400">
                          {post.thumbnail_url ? (
                            <img src={post.thumbnail_url} alt={post.caption} className="w-full h-full object-cover" />
                          ) : (
                            <SocialPlatformIcon platform={post.platform} className="w-6 h-6" />
                          )}
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${meta.badgeCls}`}>{meta.name}</span>
                            <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${post.status === 'published' ? 'bg-emerald-100 text-emerald-800' : 'bg-charcoal-200 text-charcoal-700'}`}>
                              {post.status}
                            </span>
                            {Boolean(post.is_featured) && <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-gold-100 text-gold-800">Pinned</span>}
                          </div>
                          <p className="font-bold text-sm text-charcoal-900 truncate">{post.caption}</p>
                          <div className="flex items-center gap-3 text-[11px] text-charcoal-500">
                            <span className="flex items-center gap-1"><Heart className="w-3 h-3 text-rose-500" /> {post.like_count}</span>
                            <span className="flex items-center gap-1"><MessageCircle className="w-3 h-3 text-gold-600" /> {post.comment_count}</span>
                            <a href={post.post_url} target="_blank" rel="noopener noreferrer" className="text-gold-700 hover:underline inline-flex items-center gap-1">
                              Source <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button type="button" onClick={() => movePost(idx, -1)} disabled={idx === 0} className="p-1.5 rounded-lg border border-gold-200 disabled:opacity-40"><ArrowUp className="w-3.5 h-3.5" /></button>
                        <button type="button" onClick={() => movePost(idx, 1)} disabled={idx === posts.length - 1} className="p-1.5 rounded-lg border border-gold-200 disabled:opacity-40"><ArrowDown className="w-3.5 h-3.5" /></button>
                        <button
                          type="button"
                          onClick={() => updatePostQuick(post.id, { status: post.status === 'published' ? 'unpublished' : 'published' })}
                          className="px-2.5 py-1 rounded-lg border border-gold-200 text-xs font-semibold"
                        >
                          {post.status === 'published' ? 'Unpublish' : 'Publish'}
                        </button>
                        <button
                          type="button"
                          onClick={() => updatePostQuick(post.id, { is_featured: post.is_featured ? 0 : 1 })}
                          className="p-1.5 rounded-lg border border-gold-200"
                          title="Pin / Unpin"
                        >
                          <Star className={`w-4 h-4 ${post.is_featured ? 'fill-amber-400 text-amber-500' : 'text-charcoal-400'}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPostId(post.id);
                            setPostForm({
                              platform: post.platform,
                              post_url: post.post_url,
                              caption: post.caption,
                              description: post.description || '',
                              thumbnail_url: post.thumbnail_url || '',
                              thumbnail_public_id: post.thumbnail_public_id || '',
                              published_at: post.published_at || new Date().toISOString().slice(0, 10),
                              status: post.status,
                              is_featured: post.is_featured,
                              comments_enabled: post.comments_enabled ?? 1,
                            });
                          }}
                          className="p-1.5 rounded-lg border border-gold-200"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button type="button" onClick={() => deletePost(post)} className="p-1.5 rounded-lg border border-red-200 text-red-600"><Trash2 className="w-4 h-4" /></button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: COMMENT MODERATION */}
      {subTab === 'comments' && (
        <div className={box}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gold-200/60 pb-3">
            <h3 className="font-serif text-lg font-bold text-charcoal-900">Comment Moderation</h3>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {['all', 'reported', 'approved', 'hidden'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setCommentFilter(st)}
                  className={`px-3 py-1 rounded-full font-semibold capitalize border ${
                    commentFilter === st ? 'gold-gradient-bg text-white border-transparent' : 'bg-white border-gold-200 text-charcoal-700'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {comments.length === 0 ? (
            <p className="text-xs text-charcoal-500 py-6 text-center">No comments match this filter.</p>
          ) : (
            <div className="space-y-2.5">
              {comments.map((c) => (
                <div key={c.id} className="p-3.5 rounded-2xl border border-gold-200 flex flex-wrap items-start justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-charcoal-900">{c.guest_name}</span>
                      <span className="text-charcoal-400">on "{c.post_caption}"</span>
                      <span className={`px-2 py-0.5 rounded-full font-bold uppercase text-[10px] ${
                        c.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : c.status === 'reported' ? 'bg-red-100 text-red-700' : 'bg-charcoal-200 text-charcoal-700'
                      }`}>
                        {c.status}
                      </span>
                    </div>
                    <p className="text-charcoal-700">{c.comment_text}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {c.status !== 'approved' && (
                      <button type="button" onClick={() => moderateComment(c.id, 'approved')} className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 font-semibold flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> Approve
                      </button>
                    )}
                    {c.status !== 'hidden' && (
                      <button type="button" onClick={() => moderateComment(c.id, 'hidden')} className="px-2.5 py-1 rounded-lg border border-amber-200 text-amber-700 font-semibold">
                        Hide
                      </button>
                    )}
                    <button type="button" onClick={() => deleteComment(c.id)} className="p-1.5 rounded-lg border border-red-200 text-red-600">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
