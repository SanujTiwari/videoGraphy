import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api';
import { uploadToCloudinarySigned } from '../utils/cloudinaryUpload';
import { notifyLiveSync } from '../utils/liveSync';
import { BookOpen, Plus, Trash2, Edit2, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Images, ExternalLink, Eye, EyeOff, Upload } from 'lucide-react';

const box = 'bg-white border border-gold-300/40 rounded-3xl p-6 shadow-sm space-y-5';
const inputClass = 'rounded-xl border border-gold-300/60 bg-white px-3.5 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold-400';
const labelClass = 'text-xs font-semibold text-charcoal-700 block mb-1';

export const AlbumManager = () => {
  const [albums, setAlbums] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [selectedAlbumId, setSelectedAlbumId] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);

  const [form, setForm] = useState({
    title: '',
    category: 'Wedding',
    event_date: '',
    description: '',
    external_url: '',
    cover_image_url: '',
    cover_public_id: '',
    is_active: 1,
  });

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiRequest('/albums/admin/all');
      setAlbums(data.albums || []);
    } catch (err) {
      setError(err.message || 'Failed to load albums.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setForm({
      title: '',
      description: '',
      external_url: '',
      cover_image_url: '',
      cover_public_id: '',
      is_active: 1,
    });
  };

  const handleCoverUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const uploaded = await uploadToCloudinarySigned({
        file,
        category: 'Albums',
        mediaType: 'image',
        folderPrefix: 'anmol_albums',
        onProgress: setUploadProgress,
      });
      setForm((prev) => ({
        ...prev,
        cover_image_url: uploaded.image_url,
        cover_public_id: uploaded.public_id,
      }));
      setMessage('Cover image uploaded.');
    } catch (err) {
      setError(err.message || 'Cover upload failed. You can also paste an image URL.');
    } finally {
      setBusy(false);
      setUploadProgress(0);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (editingId) {
        await apiRequest(`/albums/admin/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(form),
        });
        setMessage('Album updated successfully.');
      } else {
        await apiRequest('/albums/admin', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        setMessage('Album created successfully.');
      }
      resetForm();
      notifyLiveSync('albums:updated');
      load();
    } catch (err) {
      setError(err.message || 'Failed to save album.');
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (album) => {
    setEditingId(album.id);
    setForm({
      title: album.title || '',
      category: album.category || 'Wedding',
      event_date: album.event_date || '',
      description: album.description || '',
      external_url: album.external_url || '',
      cover_image_url: album.cover_image_url || '',
      cover_public_id: album.cover_public_id || '',
      is_active: album.is_active ?? 1,
    });
  };

  const toggleActive = async (album) => {
    setError('');
    try {
      await apiRequest(`/albums/admin/${album.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: album.is_active ? 0 : 1 }),
      });
      notifyLiveSync('albums:updated');
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const removeAlbum = async (album) => {
    if (!window.confirm(`Delete album "${album.title}" and all its uploaded images?`)) return;
    setError('');
    try {
      await apiRequest(`/albums/admin/${album.id}`, { method: 'DELETE' });
      if (selectedAlbumId === album.id) setSelectedAlbumId(null);
      setMessage('Album deleted.');
      notifyLiveSync('albums:updated');
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const moveAlbum = async (index, direction) => {
    const target = index + direction;
    if (target < 0 || target >= albums.length) return;
    const reordered = [...albums];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    setAlbums(reordered);
    try {
      await apiRequest('/albums/admin/reorder', {
        method: 'PATCH',
        body: JSON.stringify({ ids: reordered.map((a) => a.id) }),
      });
      notifyLiveSync('albums:updated');
    } catch (err) {
      setError(err.message);
      load();
    }
  };

  const moveAlbumImage = async (album, index, direction) => {
    const imgs = album.images || [];
    const target = index + direction;
    if (target < 0 || target >= imgs.length) return;
    const reordered = [...imgs];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    try {
      await apiRequest(`/albums/admin/${album.id}/images/reorder`, {
        method: 'PATCH',
        body: JSON.stringify({ ids: reordered.map((img) => img.id) }),
      });
      notifyLiveSync('albums:updated');
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAlbumImagesUpload = async (albumId, filesList) => {
    const files = Array.from(filesList || []);
    if (!files.length) return;
    setBusy(true);
    setError('');
    setMessage('');
    const uploadedImages = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const uploaded = await uploadToCloudinarySigned({
          file: files[i],
          category: `Album_${albumId}`,
          mediaType: 'image',
          folderPrefix: 'anmol_albums',
          onProgress: (pct) => setUploadProgress(Math.round(((i + pct / 100) / files.length) * 100)),
        });
        uploadedImages.push({
          image_url: uploaded.image_url,
          public_id: uploaded.public_id,
          caption: files[i].name.replace(/\.[^.]+$/, ''),
        });
      }
      await apiRequest(`/albums/admin/${albumId}/images`, {
        method: 'POST',
        body: JSON.stringify({ images: uploadedImages }),
      });
      setMessage(`${uploadedImages.length} photo(s) added to album.`);
      notifyLiveSync('albums:updated');
      load();
    } catch (err) {
      setError(err.message || 'Failed to upload album photos.');
    } finally {
      setBusy(false);
      setUploadProgress(0);
    }
  };

  const removeAlbumImage = async (albumId, imageId) => {
    try {
      await apiRequest(`/albums/admin/${albumId}/images/${imageId}`, { method: 'DELETE' });
      notifyLiveSync('albums:updated');
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const selectedAlbum = albums.find((a) => a.id === selectedAlbumId);

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className={box}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gold-200/60 pb-3">
          <h3 className="font-serif text-xl font-bold text-charcoal-900 flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-gold-600" />
            {editingId ? 'Edit Wedding Album' : 'Create Wedding Album'}
          </h3>
          {editingId && (
            <button type="button" onClick={resetForm} className="text-xs font-semibold text-charcoal-600 hover:underline">
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={labelClass}>Album Title *</label>
            <input
              required
              className={inputClass}
              placeholder="e.g. Aarav & Meera Royal Udaipur Wedding"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </div>
          <div>
            <label className={labelClass}>External Album Link (Optional)</label>
            <input
              type="url"
              className={inputClass}
              placeholder="https://..."
              value={form.external_url}
              onChange={(e) => setForm({ ...form, external_url: e.target.value })}
            />
          </div>
          <div>
            <label className={labelClass}>Event Category</label>
            <select
              className={inputClass}
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            >
              {['Wedding', 'Pre-Wedding', 'Engagement', 'Haldi', 'Mehendi', 'Reception', 'Birthday'].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Event Date (Optional)</label>
            <input
              type="date"
              className={inputClass}
              value={form.event_date}
              onChange={(e) => setForm({ ...form, event_date: e.target.value })}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass}>Short Description</label>
            <textarea
              rows={2}
              className={inputClass}
              placeholder="Highlights from the ceremony, sangeet, and reception..."
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>
          <div>
            <label className={labelClass}>Upload Cover Image</label>
            <label className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-gold-400 bg-gold-50/40 px-4 py-2.5 text-xs font-semibold text-charcoal-800 cursor-pointer hover:bg-gold-50">
              <Upload className="w-4 h-4 text-gold-600" />
              {busy && uploadProgress > 0 ? `Uploading (${uploadProgress}%)` : 'Choose Cover Photo'}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleCoverUpload} />
            </label>
          </div>
          <div>
            <label className={labelClass}>Or Cover Image URL</label>
            <input
              type="url"
              className={inputClass}
              placeholder="https://..."
              value={form.cover_image_url}
              onChange={(e) => setForm({ ...form, cover_image_url: e.target.value })}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <label className="flex items-center gap-2 text-xs font-semibold text-charcoal-700 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(form.is_active)}
              onChange={(e) => setForm({ ...form, is_active: e.target.checked ? 1 : 0 })}
              className="rounded border-gold-400"
            />
            Visible on public Albums page
          </label>
          <button disabled={busy} className="gold-gradient-bg text-white px-6 py-2.5 rounded-full text-xs font-bold flex items-center gap-1.5 disabled:opacity-60">
            <Plus className="w-4 h-4" /> {editingId ? 'Save Album Changes' : 'Add Wedding Album'}
          </button>
        </div>

        {message && <p className="text-xs font-semibold text-emerald-700">{message}</p>}
        {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
      </form>

      <div className={box}>
        <div className="flex items-center justify-between border-b border-gold-200/60 pb-3">
          <h3 className="font-serif text-lg font-bold text-charcoal-900">Studio Albums ({albums.length})</h3>
        </div>

        {loading && <p className="text-xs text-charcoal-500">Loading albums...</p>}
        {!loading && albums.length === 0 && (
          <p className="text-xs text-charcoal-500 py-4 text-center">No wedding albums created yet.</p>
        )}

        <div className="space-y-3">
          {albums.map((album, idx) => (
            <div key={album.id} className="p-4 rounded-2xl border border-gold-200/70 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-20 h-16 rounded-xl bg-charcoal-900 overflow-hidden shrink-0 flex items-center justify-center">
                  {album.cover_image_url ? (
                    <img src={album.cover_image_url} alt={album.title} className="w-full h-full object-cover" />
                  ) : (
                    <BookOpen className="w-6 h-6 text-gold-400" />
                  )}
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-serif font-bold text-base text-charcoal-900 truncate">{album.title}</h4>
                    <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${album.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-charcoal-200 text-charcoal-700'}`}>
                      {album.is_active ? 'Active' : 'Hidden'}
                    </span>
                    <span className="text-[11px] text-charcoal-500">
                      {album.images?.length || 0} photos
                    </span>
                  </div>
                  {album.description && <p className="text-xs text-charcoal-600 line-clamp-1">{album.description}</p>}
                  {album.external_url && (
                    <a href={album.external_url} target="_blank" rel="noopener noreferrer" className="text-[11px] text-gold-700 hover:underline inline-flex items-center gap-1">
                      External Link <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button type="button" onClick={() => moveAlbum(idx, -1)} disabled={idx === 0} className="p-1.5 rounded-lg border border-gold-200 hover:bg-gold-50 disabled:opacity-40" title="Move Up">
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => moveAlbum(idx, 1)} disabled={idx === albums.length - 1} className="p-1.5 rounded-lg border border-gold-200 hover:bg-gold-50 disabled:opacity-40" title="Move Down">
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedAlbumId(selectedAlbumId === album.id ? null : album.id)}
                  className="px-3 py-1.5 rounded-lg border border-gold-300 bg-gold-50/60 hover:bg-gold-100 text-xs font-semibold text-charcoal-800 flex items-center gap-1"
                >
                  <Images className="w-3.5 h-3.5 text-gold-700" /> Photos
                </button>
                <button type="button" onClick={() => toggleActive(album)} className="p-1.5 rounded-lg border border-gold-200 hover:bg-gold-50" title={album.is_active ? 'Hide Album' : 'Show Album'}>
                  {album.is_active ? <Eye className="w-4 h-4 text-emerald-600" /> : <EyeOff className="w-4 h-4 text-charcoal-500" />}
                </button>
                <button type="button" onClick={() => startEdit(album)} className="p-1.5 rounded-lg border border-gold-200 hover:bg-gold-50" title="Edit Album">
                  <Edit2 className="w-4 h-4 text-charcoal-700" />
                </button>
                <button type="button" onClick={() => removeAlbum(album)} className="p-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-600" title="Delete Album">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {selectedAlbum && (
        <div className={box}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gold-200/60 pb-3">
            <div>
              <h3 className="font-serif text-lg font-bold text-charcoal-900">
                Album Photos: {selectedAlbum.title}
              </h3>
              <p className="text-xs text-charcoal-500">Upload multiple pages/images directly to Cloudinary.</p>
            </div>
            <label className="gold-gradient-bg text-white px-4 py-2 rounded-full text-xs font-bold cursor-pointer flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5" />
              {busy && uploadProgress > 0 ? `Uploading (${uploadProgress}%)` : 'Upload Album Images'}
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const files = e.target.files;
                  if (files?.length) handleAlbumImagesUpload(selectedAlbum.id, files);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          {(selectedAlbum.images || []).length === 0 ? (
            <p className="text-xs text-charcoal-500 py-4 text-center">No photos uploaded to this album yet.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
              {selectedAlbum.images.map((img, idx) => (
                <div key={img.id} className="relative group rounded-xl overflow-hidden border border-gold-200 aspect-[4/3] bg-charcoal-900">
                  <img src={img.image_url} alt={img.caption || 'Album page'} className="w-full h-full object-cover" />
                  <div className="absolute top-1.5 left-1.5 flex gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveAlbumImage(selectedAlbum, idx, -1)}
                      className="p-1 rounded-full bg-black/70 text-white disabled:opacity-40"
                      title="Move Left"
                    >
                      <ArrowLeft className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === selectedAlbum.images.length - 1}
                      onClick={() => moveAlbumImage(selectedAlbum, idx, 1)}
                      className="p-1 rounded-full bg-black/70 text-white disabled:opacity-40"
                      title="Move Right"
                    >
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeAlbumImage(selectedAlbum.id, img.id)}
                    className="absolute top-1.5 right-1.5 p-1.5 rounded-full bg-red-600/90 text-white opacity-90 hover:opacity-100"
                    title="Remove photo"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
