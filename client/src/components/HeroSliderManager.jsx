import React, { useEffect, useState } from 'react';
import { apiRequest, SERVER_URL } from '../api';
import { uploadToCloudinarySigned } from '../utils/cloudinaryUpload';
import { notifyLiveSync } from '../utils/liveSync';
import { Sliders, Upload, Image as ImageIcon, Trash2, Edit2, Eye, EyeOff, GripVertical, ArrowUp, ArrowDown, Crop } from 'lucide-react';

const box = 'bg-white border border-gold-300/40 rounded-3xl p-6 shadow-sm space-y-5';
const inputClass = 'rounded-xl border border-gold-300/60 bg-white px-3.5 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold-400';
const labelClass = 'text-xs font-semibold text-charcoal-700 block mb-1';

export const HeroSliderManager = () => {
  const [slides, setSlides] = useState([]);
  const [libraryImages, setLibraryImages] = useState([]);
  const [showLibrary, setShowLibrary] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [dragIndex, setDragIndex] = useState(null);

  const [form, setForm] = useState({
    title: '',
    subtitle: '',
    image_url: '',
    public_id: '',
    is_active: 1,
    crop: { x: 50, y: 50, zoom: 1, aspect: '16/9' },
  });

  const load = async () => {
    setLoading(true);
    try {
      const [slideData, galleryData] = await Promise.all([
        apiRequest('/slider/admin/all'),
        apiRequest('/gallery').catch(() => ({ photos: [] })),
      ]);
      setSlides(slideData.slides || []);
      setLibraryImages((galleryData.photos || []).filter((p) => p.media_type !== 'video'));
    } catch (err) {
      setError(err.message || 'Failed to load hero slider.');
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
      subtitle: '',
      image_url: '',
      public_id: '',
      is_active: 1,
      crop: { x: 50, y: 50, zoom: 1, aspect: '16/9' },
    });
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const uploaded = await uploadToCloudinarySigned({
        file,
        category: 'Hero_Slider',
        mediaType: 'image',
        folderPrefix: 'anmol_hero_slider',
        onProgress: setUploadProgress,
      });
      setForm((prev) => ({
        ...prev,
        image_url: uploaded.image_url,
        public_id: uploaded.public_id,
      }));
      setMessage('Slider image uploaded. Adjust crop & position below, then save.');
    } catch (err) {
      setError(err.message || 'Upload failed. Ensure Cloudinary is configured or pick from Media Library.');
    } finally {
      setBusy(false);
      setUploadProgress(0);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.image_url) return setError('Please upload an image, choose from library, or enter an image URL.');
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (editingId) {
        await apiRequest(`/slider/admin/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(form),
        });
        setMessage('Hero slide updated.');
      } else {
        await apiRequest('/slider/admin', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        setMessage('Hero slide added.');
      }
      resetForm();
      notifyLiveSync('slider:updated');
      load();
    } catch (err) {
      setError(err.message || 'Failed to save slide.');
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (slide) => {
    setEditingId(slide.id);
    setForm({
      title: slide.title || '',
      subtitle: slide.subtitle || '',
      image_url: slide.image_url || '',
      public_id: slide.public_id || '',
      is_active: slide.is_active ?? 1,
      crop: slide.crop || { x: 50, y: 50, zoom: 1, aspect: '4/3' },
    });
  };

  const toggleActive = async (slide) => {
    try {
      await apiRequest(`/slider/admin/${slide.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: slide.is_active ? 0 : 1 }),
      });
      notifyLiveSync('slider:updated');
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const removeSlide = async (slide) => {
    if (!window.confirm(`Remove slide "${slide.title || 'Untitled'}"?`)) return;
    try {
      await apiRequest(`/slider/admin/${slide.id}`, { method: 'DELETE' });
      if (editingId === slide.id) resetForm();
      notifyLiveSync('slider:updated');
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const commitOrder = async (reordered) => {
    setSlides(reordered);
    try {
      await apiRequest('/slider/admin/reorder', {
        method: 'PATCH',
        body: JSON.stringify({ ids: reordered.map((s) => s.id) }),
      });
      notifyLiveSync('slider:updated');
    } catch (err) {
      setError(err.message);
      load();
    }
  };

  const moveSlide = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= slides.length) return;
    const reordered = [...slides];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(target, 0, moved);
    commitOrder(reordered);
  };

  const handleDrop = (dropIdx) => {
    if (dragIndex === null || dragIndex === dropIdx) return;
    const reordered = [...slides];
    const [moved] = reordered.splice(dragIndex, 1);
    reordered.splice(dropIdx, 0, moved);
    setDragIndex(null);
    commitOrder(reordered);
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSave} className={box}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gold-200/60 pb-3">
          <h3 className="font-serif text-xl font-bold text-charcoal-900 flex items-center gap-2">
            <Sliders className="w-5 h-5 text-gold-600" />
            {editingId ? 'Edit Hero Slide & Crop' : 'Add Hero Slider Image'}
          </h3>
          {editingId && (
            <button type="button" onClick={resetForm} className="text-xs font-semibold text-charcoal-600 hover:underline">
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid lg:grid-cols-2 gap-6 items-start">
          {/* Left: Details & Source */}
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <label className="flex-1 min-w-[160px] flex items-center justify-center gap-2 rounded-xl border border-dashed border-gold-400 bg-gold-50/40 px-4 py-2.5 text-xs font-semibold text-charcoal-800 cursor-pointer hover:bg-gold-50">
                <Upload className="w-4 h-4 text-gold-600" />
                {busy && uploadProgress > 0 ? `Uploading (${uploadProgress}%)` : 'Upload New Image'}
                <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleImageUpload} />
              </label>
              <button
                type="button"
                onClick={() => setShowLibrary((s) => !s)}
                className="px-4 py-2.5 rounded-xl border border-gold-300 bg-white hover:bg-gold-50 text-xs font-semibold text-charcoal-800 flex items-center gap-1.5"
              >
                <ImageIcon className="w-4 h-4 text-gold-600" />
                {showLibrary ? 'Hide Media Library' : 'Pick from Media Library'}
              </button>
            </div>

            {showLibrary && (
              <div className="p-3 rounded-2xl border border-gold-200 bg-gold-50/30 max-h-48 overflow-y-auto grid grid-cols-3 sm:grid-cols-4 gap-2">
                {libraryImages.length === 0 ? (
                  <p className="col-span-full text-xs text-charcoal-500 text-center py-4">No photos in Portfolio library yet.</p>
                ) : (
                  libraryImages.map((item) => {
                    const src = item.image_url?.startsWith('http') ? item.image_url : `${SERVER_URL}${item.image_url}`;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setForm((prev) => ({
                            ...prev,
                            image_url: src,
                            public_id: item.public_id || '',
                            title: prev.title || item.title || '',
                          }));
                          setShowLibrary(false);
                        }}
                        className="aspect-[4/3] rounded-lg overflow-hidden border border-gold-200 hover:ring-2 hover:ring-gold-500"
                      >
                        <img src={src} alt={item.title} className="w-full h-full object-cover" />
                      </button>
                    );
                  })
                )}
              </div>
            )}

            <div>
              <label className={labelClass}>Image URL *</label>
              <input
                required
                type="url"
                className={inputClass}
                placeholder="https://..."
                value={form.image_url}
                onChange={(e) => setForm({ ...form, image_url: e.target.value })}
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>Slide Title (Optional)</label>
                <input
                  className={inputClass}
                  placeholder="e.g. Royal Udaipur Baraat"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                />
              </div>
              <div>
                <label className={labelClass}>Subtitle (Optional)</label>
                <input
                  className={inputClass}
                  placeholder="e.g. 4K Cinema & Drone Coverage"
                  value={form.subtitle}
                  onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                />
              </div>
            </div>

            {/* Crop, Aspect Ratio & Focal Point Controls */}
            <div className="p-4 rounded-2xl bg-gold-50/40 border border-gold-200/60 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-charcoal-800 flex items-center gap-1.5">
                  <Crop className="w-3.5 h-3.5 text-gold-600" /> Ratio, Crop &amp; Focal Point
                </p>
                <div className="flex items-center gap-1.5 text-[11px]">
                  {[
                    { value: '16/9', label: '16:9' },
                    { value: '9/16', label: '9:16' },
                    { value: '4/3', label: '4:3' },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setForm({ ...form, crop: { ...form.crop, aspect: opt.value } })}
                      className={`px-2.5 py-1 rounded-lg font-bold border transition ${
                        (form.crop.aspect || '16/9') === opt.value
                          ? 'gold-gradient-bg text-white border-transparent'
                          : 'bg-white text-charcoal-700 border-gold-300 hover:bg-gold-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="font-semibold text-charcoal-700 block mb-1">
                    Zoom: {Number(form.crop.zoom || 1).toFixed(2)}x
                  </label>
                  <input
                    type="range"
                    min="1"
                    max="2.2"
                    step="0.05"
                    value={form.crop.zoom ?? 1}
                    onChange={(e) => setForm({ ...form, crop: { ...form.crop, zoom: Number(e.target.value) } })}
                    className="w-full accent-amber-600"
                  />
                </div>
                <div>
                  <label className="font-semibold text-charcoal-700 block mb-1">
                    Horizontal (X): {form.crop.x ?? 50}%
                  </label>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={form.crop.x ?? 50}
                    onChange={(e) => setForm({ ...form, crop: { ...form.crop, x: Number(e.target.value) } })}
                    className="w-full accent-amber-600"
                  />
                </div>
                <div>
                  <label className="font-semibold text-charcoal-700 block mb-1">
                    Vertical (Y): {form.crop.y ?? 50}%
                  </label>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={form.crop.y ?? 50}
                    onChange={(e) => setForm({ ...form, crop: { ...form.crop, y: Number(e.target.value) } })}
                    className="w-full accent-amber-600"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-charcoal-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.is_active)}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked ? 1 : 0 })}
                />
                Show on homepage slider
              </label>
              <button disabled={busy} className="gold-gradient-bg text-white px-6 py-2.5 rounded-full text-xs font-bold disabled:opacity-60">
                {editingId ? 'Save Slide Changes' : 'Add to Hero Slider'}
              </button>
            </div>
          </div>

          {/* Right: Live Aspect-Ratio Preview */}
          <div className="space-y-2">
            <span className="text-xs font-semibold text-charcoal-700 block">
              Live Homepage Preview ({(form.crop.aspect || '16/9').replace('/', ':')})
            </span>
            <div
              className={`relative rounded-2xl overflow-hidden border border-gold-400/40 bg-charcoal-900 flex items-center justify-center ${
                form.crop.aspect === '9/16'
                  ? 'aspect-[9/16] max-w-[240px] mx-auto w-full'
                  : form.crop.aspect === '4/3'
                  ? 'aspect-[4/3] w-full'
                  : 'aspect-[16/9] w-full'
              }`}
            >
              {form.image_url ? (
                <>
                  <img
                    src={form.image_url}
                    alt={form.title || 'Preview'}
                    className="w-full h-full object-cover"
                    style={{
                      objectPosition: `${form.crop.x ?? 50}% ${form.crop.y ?? 50}%`,
                      transform: `scale(${form.crop.zoom ?? 1})`,
                      transformOrigin: `${form.crop.x ?? 50}% ${form.crop.y ?? 50}%`,
                    }}
                  />
                  {(form.title || form.subtitle) && (
                    <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/80 to-transparent text-white">
                      {form.title && <p className="font-serif font-bold text-sm text-gold-200">{form.title}</p>}
                      {form.subtitle && <p className="text-[11px] text-white/80">{form.subtitle}</p>}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-xs text-charcoal-400">Upload or pick an image to preview crop &amp; framing</p>
              )}
            </div>
          </div>
        </div>

        {message && <p className="text-xs font-semibold text-emerald-700">{message}</p>}
        {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
      </form>

      {/* Existing Slides with Drag-and-Drop Reorder */}
      <div className={box}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gold-200/60 pb-3">
          <div>
            <h3 className="font-serif text-lg font-bold text-charcoal-900">Hero Slider Images ({slides.length})</h3>
            <p className="text-xs text-charcoal-500">Drag rows (or use arrows) to reorder. Active slides auto-fade every 3 seconds.</p>
          </div>
        </div>

        {loading && <p className="text-xs text-charcoal-500">Loading slides...</p>}
        {!loading && slides.length === 0 && (
          <p className="text-xs text-charcoal-500 py-4 text-center">No custom slides yet. Homepage shows the default studio image.</p>
        )}

        <div className="space-y-2.5">
          {slides.map((slide, idx) => (
            <div
              key={slide.id}
              draggable
              onDragStart={() => setDragIndex(idx)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => handleDrop(idx)}
              className="p-3 rounded-2xl border border-gold-200/70 bg-white flex flex-wrap items-center justify-between gap-3 cursor-grab active:cursor-grabbing"
            >
              <div className="flex items-center gap-3 min-w-0">
                <GripVertical className="w-4 h-4 text-charcoal-400 shrink-0" />
                <div className="w-20 h-14 rounded-xl overflow-hidden bg-charcoal-900 shrink-0">
                  <img
                    src={slide.image_url}
                    alt={slide.title || 'Slide'}
                    className="w-full h-full object-cover"
                    style={{
                      objectPosition: `${slide.crop?.x ?? 50}% ${slide.crop?.y ?? 50}%`,
                      transform: `scale(${slide.crop?.zoom ?? 1})`,
                      transformOrigin: `${slide.crop?.x ?? 50}% ${slide.crop?.y ?? 50}%`,
                    }}
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-bold text-xs text-charcoal-900 truncate">{slide.title || `Slide #${idx + 1}`}</p>
                    <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${slide.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-charcoal-200 text-charcoal-700'}`}>
                      {slide.is_active ? 'Active' : 'Disabled'}
                    </span>
                  </div>
                  {slide.subtitle && <p className="text-[11px] text-charcoal-500 truncate">{slide.subtitle}</p>}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button type="button" onClick={() => moveSlide(idx, -1)} disabled={idx === 0} className="p-1.5 rounded-lg border border-gold-200 hover:bg-gold-50 disabled:opacity-40" title="Move Up">
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => moveSlide(idx, 1)} disabled={idx === slides.length - 1} className="p-1.5 rounded-lg border border-gold-200 hover:bg-gold-50 disabled:opacity-40" title="Move Down">
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => toggleActive(slide)} className="p-1.5 rounded-lg border border-gold-200 hover:bg-gold-50" title={slide.is_active ? 'Disable' : 'Enable'}>
                  {slide.is_active ? <Eye className="w-4 h-4 text-emerald-600" /> : <EyeOff className="w-4 h-4 text-charcoal-500" />}
                </button>
                <button type="button" onClick={() => startEdit(slide)} className="p-1.5 rounded-lg border border-gold-200 hover:bg-gold-50" title="Edit / Crop">
                  <Edit2 className="w-4 h-4 text-charcoal-700" />
                </button>
                <button type="button" onClick={() => removeSlide(slide)} className="p-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-600" title="Remove">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
