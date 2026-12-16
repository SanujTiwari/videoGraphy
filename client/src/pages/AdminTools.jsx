import React, { useEffect, useState } from 'react';
import { apiRequest, SERVER_URL } from '../api';
import { useAuth } from '../context/AuthContext';
import { Cloud, Upload, Trash2, Video, Image, RefreshCw } from 'lucide-react';
import { uploadToCloudinarySigned, MAX_VIDEO_BYTES, MAX_IMAGE_BYTES } from '../utils/cloudinaryUpload';
import { notifyLiveSync } from '../utils/liveSync';

// Admin tools used by AdminDashboard: chart, rates, photos, availability, settings.
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const box = 'bg-white border border-gold-300/40 rounded-2xl p-5 shadow-sm';
const input = 'rounded-xl border border-gold-300 bg-white px-3 py-2 text-sm w-full';
const button = 'gold-gradient-bg text-white px-5 py-2 rounded-full text-sm font-semibold disabled:opacity-60';

// ---------- Bookings per month (bar chart) ----------
export const MonthlyChart = () => {
    const [data, setData] = useState(null);
    const [error, setError] = useState('');

    useEffect(() => {
        apiRequest('/reports/monthly').then(setData).catch((err) => setError(err.message));
    }, []);

    if (error) return <p className="text-sm text-red-600">Could not load monthly bookings: {error}</p>;
    if (!data) return <p className="text-sm text-charcoal-500">Loading monthly bookings...</p>;
    const biggest = Math.max(1, ...data.months.map((m) => m.bookings));

    return (<div className={box}>
      <div className="flex flex-wrap justify-between gap-2 mb-4">
        <h3 className="font-serif font-bold">Bookings per month</h3>
        <p className="text-sm text-charcoal-600">
          This month: <b>{data.this_month.bookings}</b> bookings · Booked: <b>{money(data.this_month.revenue)}</b> · Earned: <b className="text-emerald-700">{money(data.this_month.earned)}</b>
        </p>
      </div>
      <div className="flex items-end gap-2 h-48">
        {data.months.map((m) => (<div key={m.month} className="flex-1 flex flex-col items-center justify-end h-full" title={`${m.month}: ${m.bookings} bookings, ${money(m.revenue)}`}>
            <span className="text-[10px] text-charcoal-500 mb-1">{m.bookings}</span>
            <div className="w-full rounded-t-md bg-gold-500" style={{ height: `${(m.bookings / biggest) * 100}%`, minHeight: m.bookings ? 4 : 2 }}/>
            <span className="text-[10px] text-charcoal-500 mt-1">{m.label}</span>
          </div>))}
      </div>
    </div>);
};

// ---------- Package rates ----------
const RateRow = ({ pkg, onSaved }) => {
    const [form, setForm] = useState({
        price: pkg.price ?? '',
        price_max: pkg.price_max ?? '',
        original_price: pkg.original_price ?? '',
        discount_amount: pkg.discount_amount ?? '',
        discount_percent: pkg.discount_percent ?? '',
    });
    const [message, setMessage] = useState('');

    const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

    const save = async () => {
        setMessage('');
        try {
            await apiRequest(`/packages/admin/${pkg.id}/rates`, { method: 'PATCH', body: JSON.stringify(form) });
            setMessage('Saved ✓');
            onSaved();
        } catch (err) {
            setMessage(err.message);
        }
    };

    const field = (key, text) => (<label className="text-xs text-charcoal-500 space-y-1 block">
        {text}
        <input type="number" min="0" className={input} value={form[key]} onChange={set(key)}/>
      </label>);

    return (<div className={box}>
      <h4 className="font-serif font-bold text-lg mb-3">{pkg.name}</h4>
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
        {field('price', 'Final price (₹)')}
        {field('price_max', 'Final price up to (₹, optional)')}
        {field('original_price', 'Original price (₹, optional)')}
        {field('discount_amount', 'Discount amount (₹, optional)')}
        {field('discount_percent', 'Discount % (optional)')}
      </div>
      <div className="flex items-center gap-4 mt-4">
        <button onClick={save} className={button}>Save rates</button>
        <span className="text-sm text-charcoal-600">{message}</span>
      </div>
    </div>);
};

export const PackageRates = () => {
    const [packages, setPackages] = useState([]);
    const load = () => apiRequest('/packages').then((d) => setPackages(d.packages || [])).catch(() => {});
    useEffect(() => { load(); }, []);

    return (<div className="space-y-4">
      <p className="text-sm text-charcoal-600">Leave optional boxes empty if they do not apply. The website card updates automatically.</p>
      {packages.map((p) => <RateRow key={`${p.id}-${p.price}`} pkg={p} onSaved={load}/>)}
    </div>);
};

// ---------- Photos ----------
// ---------- Media & Gallery (Cloudinary Integration) ----------
export const Photos = () => {
    const [photos, setPhotos] = useState([]);
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [category, setCategory] = useState('Wedding');
    const [mediaType, setMediaType] = useState('image'); // 'image' | 'video'
    const [file, setFile] = useState(null);
    const [previewUrl, setPreviewUrl] = useState(null);
    const [message, setMessage] = useState('');
    const [storageStatus, setStorageStatus] = useState(null);
    const [selectedCategory, setSelectedCategory] = useState('All');
    const [busy, setBusy] = useState(false);
    const [uploadProgress, setUploadProgress] = useState(0);
    const [replacingId, setReplacingId] = useState(null);
    const [editingItem, setEditingItem] = useState(null);

    const load = () => {
        apiRequest('/gallery/admin/all').then((d) => setPhotos(d.photos || [])).catch(() => {});
        apiRequest('/gallery/storage-status').then(setStorageStatus).catch(() => {});
    };

    useEffect(() => { load(); }, []);

    const handleFileChange = (e) => {
        const selected = e.target.files[0];
        if (!selected) {
            setFile(null);
            setPreviewUrl(null);
            return;
        }
        const isVideo = selected.type.startsWith('video/');
        const allowedImage = ['image/jpeg', 'image/png', 'image/webp'].includes(selected.type);
        const allowedVideo = ['video/mp4', 'video/webm', 'video/quicktime'].includes(selected.type);
        if (!allowedImage && !allowedVideo) {
            setMessage('Unsupported file type. Choose JPG, PNG, WebP, MP4, WebM, or MOV.');
            e.target.value = '';
            setFile(null);
            setPreviewUrl(null);
            return;
        }
        setMessage('');
        setMediaType(isVideo ? 'video' : 'image');
        setFile(selected);
        setPreviewUrl(URL.createObjectURL(selected));
    };

    const upload = async (e) => {
        e.preventDefault();
        if (!file) return setMessage('Please select a photo or video to upload.');
        setBusy(true);
        setUploadProgress(0);
        setMessage('');

        // Prefer signed direct upload to Cloudinary when configured (bypasses server/Vercel body limits for 100 MB videos)
        if (storageStatus?.isConfigured) {
            let uploaded = null;
            try {
                uploaded = await uploadToCloudinarySigned({
                    file,
                    category,
                    mediaType,
                    folderPrefix: 'anmol_videography',
                    onProgress: setUploadProgress,
                });
                const res = await apiRequest('/gallery/admin', {
                    method: 'POST',
                    body: JSON.stringify({
                        title,
                        category,
                        description,
                        media_type: uploaded.media_type,
                        image_url: uploaded.image_url,
                        public_id: uploaded.public_id,
                        bytes: uploaded.bytes,
                    })
                });
                setTitle('');
                setDescription('');
                setFile(null);
                setPreviewUrl(null);
                setUploadProgress(0);
                e.target.reset();
                setMessage(res.message || 'Added to Gallery.');
                notifyLiveSync('gallery:updated');
                load();
            } catch (err) {
                if (uploaded?.public_id) {
                    apiRequest('/gallery/admin/cleanup', {
                        method: 'POST',
                        body: JSON.stringify({ public_id: uploaded.public_id, media_type: uploaded.media_type }),
                    }).catch(() => {});
                }
                setMessage(err.message || 'Upload failed.');
            } finally {
                setBusy(false);
            }
            return;
        }

        if (mediaType === 'video') {
            setBusy(false);
            return setMessage('Video upload requires Cloudinary. Please configure Cloudinary in Settings.');
        }

        const reader = new FileReader();
        reader.onload = async () => {
            try {
                const res = await apiRequest('/gallery/admin', {
                    method: 'POST',
                    body: JSON.stringify({
                        title,
                        category,
                        description,
                        media_type: mediaType,
                        image_data: reader.result
                    })
                });
                setTitle('');
                setDescription('');
                setFile(null);
                setPreviewUrl(null);
                e.target.reset();
                setMessage(res.message || 'Added to Gallery.');
                notifyLiveSync('gallery:updated');
                load();
            } catch (err) {
                setMessage(err.message || 'Upload failed.');
            } finally {
                setBusy(false);
            }
        };
        reader.readAsDataURL(file);
    };

    const handleReplaceMedia = async (item, newFile) => {
        if (!newFile) return;
        const isVideo = newFile.type.startsWith('video/');
        if (!storageStatus?.isConfigured) {
            setMessage('Media replacement requires Cloudinary Storage to be configured in Settings.');
            return;
        }
        setReplacingId(item.id);
        setUploadProgress(0);
        setMessage('');
        let uploaded = null;
        try {
            uploaded = await uploadToCloudinarySigned({
                file: newFile,
                category: item.category || 'Wedding',
                mediaType: isVideo ? 'video' : 'image',
                folderPrefix: 'anmol_videography',
                onProgress: setUploadProgress,
            });
            await apiRequest(`/gallery/admin/${item.id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                    image_url: uploaded.image_url,
                    public_id: uploaded.public_id,
                    media_type: uploaded.media_type,
                    bytes: uploaded.bytes,
                }),
            });
            setMessage(`Replaced "${item.title}" successfully.`);
            notifyLiveSync('gallery:updated');
            load();
        } catch (err) {
            if (uploaded?.public_id) {
                apiRequest('/gallery/admin/cleanup', {
                    method: 'POST',
                    body: JSON.stringify({ public_id: uploaded.public_id, media_type: uploaded.media_type }),
                }).catch(() => {});
            }
            setMessage(err.message || 'Failed to replace media.');
        } finally {
            setReplacingId(null);
            setUploadProgress(0);
        }
    };

    const toggleGalleryVisibility = async (item) => {
        try {
            await apiRequest(`/gallery/admin/${item.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ is_active: item.is_active === 0 ? 1 : 0 }),
            });
            notifyLiveSync('gallery:updated');
            load();
        } catch (err) {
            setMessage(err.message || 'Could not update visibility.');
        }
    };

    const saveGalleryEdit = async (e) => {
        e.preventDefault();
        if (!editingItem) return;
        try {
            await apiRequest(`/gallery/admin/${editingItem.id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                    title: editingItem.title,
                    category: editingItem.category,
                    description: editingItem.description || '',
                }),
            });
            setEditingItem(null);
            setMessage('Gallery item updated.');
            notifyLiveSync('gallery:updated');
            load();
        } catch (err) {
            setMessage(err.message || 'Could not update item.');
        }
    };

    const remove = async (id, itemTitle) => {
        if (!window.confirm(`Are you sure you want to delete "${itemTitle}"? This will permanently remove it.`)) return;
        try {
            await apiRequest(`/gallery/admin/${id}`, { method: 'DELETE' });
            notifyLiveSync('gallery:updated');
            load();
        } catch (err) {
            alert(err.message || 'Failed to delete');
        }
    };

    const CATEGORIES = ['Wedding', 'Haldi', 'Mehendi', 'Pre-wedding', 'Reception', 'Drone / Films'];

    const filteredPhotos = selectedCategory === 'All'
        ? photos
        : selectedCategory === 'Videos'
        ? photos.filter(p => p.media_type === 'video')
        : photos.filter(p => p.category === selectedCategory);

    return (
        <div className="space-y-6">
            {/* Upload Form */}
            <form onSubmit={upload} className={`${box} space-y-4`}>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gold-200/60 pb-3">
                    <h3 className="font-serif text-lg font-bold text-charcoal-900 flex items-center gap-2">
                        <Upload className="w-4 h-4 text-gold-600" /> Add Photos or Videos
                    </h3>
                    <div className="flex items-center gap-2 text-xs">
                        <label className="font-semibold text-charcoal-700">Type:</label>
                        <div className="flex bg-gold-50 p-1 rounded-lg border border-gold-300/60">
                            <button
                                type="button"
                                onClick={() => setMediaType('image')}
                                className={`px-3 py-1 rounded font-semibold transition ${
                                    mediaType === 'image' ? 'gold-gradient-bg text-white' : 'text-charcoal-600 hover:text-charcoal-900'
                                }`}
                            >
                                Photo
                            </button>
                            <button
                                type="button"
                                onClick={() => setMediaType('video')}
                                className={`px-3 py-1 rounded font-semibold transition ${
                                    mediaType === 'video' ? 'gold-gradient-bg text-white' : 'text-charcoal-600 hover:text-charcoal-900'
                                }`}
                            >
                                Video
                            </button>
                        </div>
                    </div>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                    <div>
                        <label className="text-xs font-semibold text-charcoal-700 block mb-1">Title</label>
                        <input
                            required
                            className={input}
                            placeholder="e.g. Royal Haldi Moments"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                        />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-charcoal-700 block mb-1">Event Category</label>
                        <select
                            className={input}
                            value={category}
                            onChange={(e) => setCategory(e.target.value)}
                        >
                            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                    </div>
                    <div className="sm:col-span-2">
                        <label className="text-xs font-semibold text-charcoal-700 block mb-1">
                            Select File {mediaType === 'video' ? '(MP4, WebM, MOV)' : '(JPG, PNG, WebP)'}
                        </label>
                        <input
                            required
                            type="file"
                            accept={mediaType === 'video' ? 'video/mp4,video/webm,video/quicktime' : 'image/jpeg,image/png,image/webp'}
                            className={input}
                            onChange={handleFileChange}
                        />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-4">
                        <label className="text-xs font-semibold text-charcoal-700 block mb-1">Caption / Description (Optional)</label>
                        <input
                            className={input}
                            placeholder="Short story or details about this photo or video"
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                        />
                    </div>
                </div>

                {/* File Preview */}
                {previewUrl && (
                    <div className="p-3 bg-gold-50/40 border border-gold-200/60 rounded-xl flex flex-col sm:flex-row sm:items-center gap-4">
                        <div className="w-full sm:w-44 h-28 rounded-lg overflow-hidden bg-black shrink-0 flex items-center justify-center">
                            {mediaType === 'video' ? (
                                <video src={previewUrl} className="w-full h-full object-contain" controls playsInline />
                            ) : (
                                <img src={previewUrl} alt="Preview" className="w-full h-full object-cover" />
                            )}
                        </div>
                        <div className="min-w-0 text-xs space-y-1 flex-1">
                            <p className="font-semibold text-charcoal-900 truncate">{file?.name}</p>
                            <p className="text-charcoal-500">{(file?.size / (1024 * 1024)).toFixed(2)} MB · {mediaType.toUpperCase()} (Ready to publish)</p>
                            {busy && uploadProgress > 0 && (
                                <div className="pt-1 space-y-1">
                                    <div className="w-full h-2 rounded-full bg-gold-100 overflow-hidden">
                                        <div className="h-full gold-gradient-bg transition-all duration-200" style={{ width: `${uploadProgress}%` }} />
                                    </div>
                                    <p className="text-[11px] font-semibold text-gold-700">Uploading: {uploadProgress}%</p>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <button disabled={busy} className={button}>
                        {busy ? 'Uploading...' : mediaType === 'video' ? 'Add Video' : 'Add Photo'}
                    </button>
                    {message && (
                        <p className={`text-xs font-semibold ${message.toLowerCase().includes('failed') || message.toLowerCase().includes('error') ? 'text-red-600' : 'text-emerald-700'}`}>
                            {message}
                        </p>
                    )}
                </div>
            </form>

            {/* Filter Tabs & Gallery Count */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex flex-wrap gap-1.5 text-xs">
                    {['All', 'Wedding', 'Haldi', 'Mehendi', 'Pre-wedding', 'Reception', 'Videos'].map((cat) => (
                        <button
                            key={cat}
                            type="button"
                            onClick={() => setSelectedCategory(cat)}
                            className={`px-3 py-1.5 rounded-full font-semibold border transition ${
                                selectedCategory === cat
                                    ? 'gold-gradient-bg text-white border-transparent'
                                    : 'bg-white text-charcoal-700 border-gold-200 hover:bg-gold-50'
                            }`}
                        >
                            {cat}
                        </button>
                    ))}
                </div>
                <span className="text-xs text-charcoal-500 font-medium">
                    {filteredPhotos.length} Gallery items
                </span>
            </div>

            {editingItem && (
                <form onSubmit={saveGalleryEdit} className={`${box} space-y-3 border-gold-400`}>
                    <div className="flex items-center justify-between">
                        <h4 className="font-serif font-bold text-base text-charcoal-900">Edit Gallery Item</h4>
                        <button type="button" onClick={() => setEditingItem(null)} className="text-xs text-charcoal-500 hover:underline">Cancel</button>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3">
                        <input
                            required
                            className={input}
                            value={editingItem.title}
                            onChange={(e) => setEditingItem({ ...editingItem, title: e.target.value })}
                            placeholder="Title"
                        />
                        <select
                            className={input}
                            value={editingItem.category || 'Wedding'}
                            onChange={(e) => setEditingItem({ ...editingItem, category: e.target.value })}
                        >
                            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                        <input
                            className={`${input} sm:col-span-2`}
                            value={editingItem.description || ''}
                            onChange={(e) => setEditingItem({ ...editingItem, description: e.target.value })}
                            placeholder="Caption / Description"
                        />
                    </div>
                    <button type="submit" className={button}>Save Changes</button>
                </form>
            )}

            {/* Media Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {filteredPhotos.map((p) => {
                    const mediaSrc = p.image_url?.startsWith('http') ? p.image_url : (SERVER_URL + p.image_url);
                    const isVideo = p.media_type === 'video';

                    return (
                        <div key={p.id} className="bg-white border border-gold-300/40 rounded-2xl overflow-hidden shadow-xs hover:shadow-md transition flex flex-col justify-between">
                            <div className="relative h-44 bg-charcoal-900 flex items-center justify-center overflow-hidden">
                                {isVideo ? (
                                    <video src={mediaSrc} controls className="w-full h-full object-cover" />
                                ) : (
                                    <img src={mediaSrc} alt={p.title} className="w-full h-full object-cover" loading="lazy" />
                                )}
                                <span className="absolute top-2 left-2 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-charcoal-900/80 text-white backdrop-blur-xs flex items-center gap-1">
                                    {isVideo ? <Video className="w-3 h-3 text-gold-400" /> : <Image className="w-3 h-3 text-gold-400" />}
                                    {p.category}
                                </span>
                            </div>

                            <div className="p-3.5 flex items-center justify-between gap-2 border-t border-gold-100">
                                <div className="min-w-0">
                                    <p className="text-xs font-bold text-charcoal-900 truncate">{p.title}</p>
                                    <p className="text-[10px] text-charcoal-400">
                                        {isVideo ? 'Video' : 'Photo'} · {p.is_active === 0 ? 'Hidden' : 'Public'}
                                    </p>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => toggleGalleryVisibility(p)}
                                        className={`px-2 py-1 rounded-lg text-[10px] font-semibold border transition ${
                                            p.is_active === 0
                                                ? 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                                : 'border-amber-200 text-amber-700 hover:bg-amber-50'
                                        }`}
                                    >
                                        {p.is_active === 0 ? 'Make Public' : 'Hide'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setEditingItem({ ...p })}
                                        className="px-2 py-1 rounded-lg border border-gold-200 text-charcoal-700 hover:bg-gold-50 text-[10px] font-semibold"
                                    >
                                        Edit
                                    </button>
                                    <label
                                        title="Replace photo or video"
                                        className="p-1.5 rounded-lg text-charcoal-600 hover:bg-gold-50 hover:text-gold-700 transition cursor-pointer"
                                    >
                                        <RefreshCw className={`w-4 h-4 ${replacingId === p.id ? 'animate-spin text-gold-600' : ''}`} />
                                        <input
                                            type="file"
                                            className="hidden"
                                            accept={isVideo ? 'video/mp4,video/webm,video/quicktime' : 'image/jpeg,image/png,image/webp'}
                                            disabled={replacingId === p.id}
                                            onChange={(e) => {
                                                const nextFile = e.target.files?.[0];
                                                e.target.value = '';
                                                if (nextFile) handleReplaceMedia(p, nextFile);
                                            }}
                                        />
                                    </label>
                                    <button
                                        type="button"
                                        onClick={() => remove(p.id, p.title)}
                                        title="Delete Photo/Video"
                                        className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 hover:text-red-700 transition"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>

            {filteredPhotos.length === 0 && (
                <div className="p-8 text-center bg-white border border-gold-200/60 rounded-2xl text-charcoal-400 text-xs">
                    No media items found in this category. Upload photos or videos using the form above.
                </div>
            )}
        </div>
    );
};

// ---------- Availability ----------
export const AvailabilityManager = () => {
    const [data, setData] = useState({ blocked_dates: [], booked_events: [] });
    const [date, setDate] = useState('');
    const [reason, setReason] = useState('');
    const [message, setMessage] = useState('');

    const load = () => apiRequest('/availability/admin/overview').then((result) => setData({
        blocked_dates: result.blocks,
        booked_events: result.bookings.filter((booking) => ['confirmed', 'in_progress', 'editing', 'album_production', 'ready_for_delivery', 'completed'].includes(booking.booking_status)),
    })).catch((err) => setMessage(err.message));
    useEffect(() => { load(); }, []);

    const block = async (e) => {
        e.preventDefault();
        setMessage('');
        try {
            await apiRequest('/availability/admin/blocks', { method: 'POST', body: JSON.stringify({ date, reason }) });
            setDate('');
            setReason('');
            load();
        } catch (err) {
            setMessage(err.message);
        }
    };

    const unblock = async (id) => {
        try {
            await apiRequest(`/availability/admin/blocks/${id}`, { method: 'DELETE' });
            load();
        } catch (err) {
            setMessage(err.message);
        }
    };

    const booked = [...data.booked_events].sort((a, b) => a.event_date.localeCompare(b.event_date));

    return (<div className="grid lg:grid-cols-2 gap-6">
      <div className={`${box} space-y-4`}>
        <h3 className="font-serif font-bold">Block a date (holiday / closed)</h3>
        <form onSubmit={block} className="flex flex-wrap gap-3">
          <input required type="date" className={`${input} !w-auto`} value={date} onChange={(e) => setDate(e.target.value)}/>
          <input className={`${input} flex-1 min-w-40`} placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)}/>
          <button className={button}>Block</button>
        </form>
        {message && <p className="text-sm text-red-600">{message}</p>}
        {data.blocked_dates.length === 0 && <p className="text-sm text-charcoal-500">No blocked dates.</p>}
        {data.blocked_dates.map((b) => (<div key={b.id} className="flex justify-between text-sm py-1.5 border-b border-gold-100">
            <span>{b.date} <span className="text-charcoal-500">- {b.reason}</span></span>
            <button onClick={() => unblock(b.id)} className="text-xs text-red-600 hover:underline">Unblock</button>
          </div>))}
      </div>

      <div className={`${box} space-y-2`}>
        <h3 className="font-serif font-bold">Approved bookings (locked dates &amp; times)</h3>
        <p className="text-xs text-charcoal-500">Customers cannot book these dates at the same time. To free a slot, change the booking status in the Bookings tab.</p>
        {booked.length === 0 && <p className="text-sm text-charcoal-500">No approved bookings yet.</p>}
        {booked.map((b) => (<div key={b.booking_ref} className="flex justify-between text-sm py-1.5 border-b border-gold-100">
            <span>{b.event_date} · {b.event_start_time} - {b.event_end_time}</span>
            <span className="text-charcoal-500">{b.booking_ref} ({b.event_type})</span>
          </div>))}
      </div>
    </div>);
};

// ---------- Admin settings: Admin Account, Change Email (5-step), Change Password, Studio & Cloudinary ----------
const AdminAccountSection = () => {
    const { user, saveLogin, logout } = useAuth();
    const [newEmail, setNewEmail] = useState('');
    const [currentPasswordForEmail, setCurrentPasswordForEmail] = useState('');
    const [pending, setPending] = useState(null);
    const [emailMsg, setEmailMsg] = useState('');
    const [emailErr, setEmailErr] = useState('');
    const [busyEmail, setBusyEmail] = useState(false);

    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [pwMsg, setPwMsg] = useState('');
    const [pwErr, setPwErr] = useState('');

    useEffect(() => {
        if (user?.role === 'owner') {
            apiRequest('/auth/admin/email-change/status')
                .then((d) => setPending(d.pending || null))
                .catch(() => {});
        }
    }, [user?.role]);

    const requestEmailChange = async (e) => {
        e.preventDefault();
        setEmailMsg('');
        setEmailErr('');
        setBusyEmail(true);
        try {
            const data = await apiRequest('/auth/admin/email-change/request', {
                method: 'POST',
                body: JSON.stringify({ new_email: newEmail.trim(), current_password: currentPasswordForEmail }),
            });
            setPending(data.pending || null);
            setNewEmail('');
            setCurrentPasswordForEmail('');
            setEmailMsg(data.message);
        } catch (err) {
            setEmailErr(err.message);
        } finally {
            setBusyEmail(false);
        }
    };

    const cancelEmailChange = async () => {
        setEmailMsg('');
        setEmailErr('');
        try {
            const data = await apiRequest('/auth/admin/email-change/cancel', { method: 'POST' });
            setPending(null);
            setEmailMsg(data.message);
        } catch (err) {
            setEmailErr(err.message);
        }
    };

    const changePassword = async (e) => {
        e.preventDefault();
        setPwMsg('');
        setPwErr('');
        if (newPassword.length < 8) return setPwErr('New password must be at least 8 characters.');
        if (newPassword !== confirmPassword) return setPwErr('Passwords do not match.');
        try {
            const data = await apiRequest('/auth/change-password', {
                method: 'POST',
                body: JSON.stringify({ current_password: currentPassword, new_password: newPassword, confirm_password: confirmPassword }),
            });
            saveLogin(data);
            setCurrentPassword('');
            setNewPassword('');
            setConfirmPassword('');
            setPwMsg(data.message);
        } catch (err) {
            setPwErr(err.message);
        }
    };

    return (
        <div className="grid lg:grid-cols-2 gap-6">
            <div className={`${box} space-y-4`}>
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h3 className="font-serif font-bold text-lg">Admin Account</h3>
                        <p className="text-xs text-charcoal-500">Role: <span className="capitalize font-semibold">{user.role}</span> &bull; {user.full_name}</p>
                    </div>
                    <button type="button" onClick={logout} className="px-3.5 py-1.5 rounded-full border border-red-300 text-red-600 text-xs font-semibold hover:bg-red-50">
                        Logout
                    </button>
                </div>
                <div className="rounded-xl bg-ivory-100 border border-gold-200 px-4 py-3 text-sm">
                    <p className="text-xs uppercase tracking-wider text-charcoal-500 font-semibold">Registered Admin Email</p>
                    <p className="font-semibold text-charcoal-900 mt-0.5">{user.email}</p>
                </div>

                {user.role === 'owner' && (
                    <form onSubmit={requestEmailChange} className="space-y-3 pt-2 border-t border-gold-200/60">
                        <h4 className="font-serif font-bold text-sm">Change Admin Email</h4>
                        <p className="text-xs text-charcoal-600">
                            Requires your current password, approval from your current email (YES/NO), and verification of the new email.
                        </p>
                        {pending ? (
                            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs space-y-2">
                                <p className="font-semibold text-amber-900">
                                    Pending change to <span className="underline">{pending.new_email}</span> ({pending.status === 'pending_old_approval' ? 'awaiting current-email YES/NO approval' : 'awaiting new-email verification'})
                                </p>
                                <button type="button" onClick={cancelEmailChange} className="px-3 py-1.5 rounded-full border border-amber-400 text-amber-900 font-semibold hover:bg-amber-100">
                                    Cancel Pending Request
                                </button>
                            </div>
                        ) : (
                            <>
                                <input required type="email" className={input} placeholder="New administrator email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} disabled={busyEmail}/>
                                <input required type="password" className={input} placeholder="Current administrator password" value={currentPasswordForEmail} onChange={(e) => setCurrentPasswordForEmail(e.target.value)} disabled={busyEmail}/>
                                <button disabled={busyEmail} className={button}>{busyEmail ? 'Sending confirmation...' : 'Request Email Change'}</button>
                            </>
                        )}
                        {emailErr && <p className="text-xs text-red-600">{emailErr}</p>}
                        {emailMsg && <p className="text-xs text-green-700">{emailMsg}</p>}
                    </form>
                )}
            </div>

            <form onSubmit={changePassword} className={`${box} space-y-3`}>
                <h3 className="font-serif font-bold text-lg">Change Password</h3>
                <p className="text-xs text-charcoal-600">Updating your password revokes all other active administrator sessions.</p>
                <input required type="password" className={input} placeholder="Current password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)}/>
                <input required type="password" className={input} placeholder="New password (at least 8 characters)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)}/>
                <input required type="password" className={input} placeholder="Confirm new password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)}/>
                <button className={button}>Update Password</button>
                {pwErr && <p className="text-xs text-red-600">{pwErr}</p>}
                {pwMsg && <p className="text-xs text-green-700">{pwMsg}</p>}
            </form>
        </div>
    );
};

export const CloudinarySettings = () => {
    const [cloudName, setCloudName] = useState('');
    const [apiKey, setApiKey] = useState('');
    const [apiSecret, setApiSecret] = useState('');
    const [status, setStatus] = useState(null);
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);

    const load = async () => {
        try {
            const st = await apiRequest('/gallery/storage-status');
            setStatus(st);
        } catch (err) { setMessage(err.message); }
    };

    useEffect(() => { load(); }, []);

    const save = async (e) => {
        e.preventDefault();
        setBusy(true);
        setMessage('');
        try {
            await apiRequest('/studio/cloudinary', {
                method: 'PATCH',
                body: JSON.stringify({
                    cloud_name: cloudName,
                    api_key: apiKey,
                    api_secret: apiSecret
                })
            });
            setMessage('Cloudinary credentials saved successfully.');
            setApiKey('');
            setApiSecret('');
            load();
        } catch (err) {
            setMessage(err.message || 'Failed to save credentials.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <form onSubmit={save} className={`${box} lg:col-span-2 space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gold-200/60 pb-3">
                <div className="flex items-center gap-2">
                    <Cloud className="w-5 h-5 text-gold-600" />
                    <div>
                        <h3 className="font-serif font-bold text-base text-charcoal-900">Cloudinary Cloud Storage Setup</h3>
                        <p className="text-xs text-charcoal-500">Connect Cloudinary so all wedding photos &amp; videos upload to your cloud storage directly.</p>
                    </div>
                </div>
                {status?.isConfigured ? (
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                        Connected: {status.cloud_name}
                    </span>
                ) : (
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                        Not Configured (Using Local Storage)
                    </span>
                )}
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
                <div>
                    <label className="text-xs font-semibold text-charcoal-700 block mb-1">Cloud Name</label>
                    <input
                        required
                        className={input}
                        placeholder="e.g. anmol-studio"
                        value={cloudName}
                        onChange={(e) => setCloudName(e.target.value)}
                    />
                </div>
                <div>
                    <label className="text-xs font-semibold text-charcoal-700 block mb-1">API Key</label>
                    <input
                        required
                        className={input}
                        placeholder="e.g. 123456789012345"
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                    />
                </div>
                <div>
                    <label className="text-xs font-semibold text-charcoal-700 block mb-1">API Secret</label>
                    <input
                        required
                        type="password"
                        className={input}
                        placeholder="••••••••••••••••"
                        value={apiSecret}
                        onChange={(e) => setApiSecret(e.target.value)}
                    />
                </div>
            </div>

            <div className="p-3.5 bg-gold-50/60 border border-gold-200 rounded-xl text-xs text-charcoal-700 space-y-1">
                <p className="font-bold text-charcoal-900">How to get these credentials (Free &amp; Easy):</p>
                <ol className="list-decimal list-inside space-y-0.5 text-charcoal-600">
                    <li>Create a free account on <a href="https://cloudinary.com" target="_blank" rel="noreferrer" className="text-gold-700 underline font-semibold">cloudinary.com</a> (Free tier provides 25GB cloud storage).</li>
                    <li>Go to your Cloudinary Dashboard and find <b>Cloud Name</b>, <b>API Key</b>, and <b>API Secret</b>.</li>
                    <li>Paste them into the fields above and click Save. All media uploads and deletions will now sync directly with your Cloudinary cloud!</li>
                </ol>
            </div>

            <div className="flex items-center justify-between pt-1">
                <button disabled={busy} className={button}>
                    {busy ? 'Saving...' : 'Save Cloudinary Credentials'}
                </button>
                {message && (
                    <p className={`text-xs font-semibold ${message.includes('fail') ? 'text-red-600' : 'text-emerald-700'}`}>
                        {message}
                    </p>
                )}
            </div>
        </form>
    );
};

const StudioSettings = () => {
    const fields = [
        ['name', 'Studio name'], ['tagline', 'Tagline'], ['email', 'Public email'],
        ['mobile', 'Phone'], ['whatsapp_number', 'WhatsApp number'],
        ['address', 'Address'], ['manager_email', 'Booking notification email'],
    ];
    const [form, setForm] = useState(null);
    const [message, setMessage] = useState('');
    useEffect(() => {
        apiRequest('/studio/settings/admin').then((data) => setForm(data.settings)).catch((err) => setMessage(err.message));
    }, []);
    const save = async (e) => {
        e.preventDefault();
        try {
            const result = await apiRequest('/studio/settings', { method: 'PATCH', body: JSON.stringify(form) });
            setMessage(result.message);
        } catch (err) {
            setMessage(err.message);
        }
    };
    return <form onSubmit={save} className={`${box} space-y-4`}>
        <h3 className="font-serif font-bold">Studio details</h3>
        {form && <div className="grid sm:grid-cols-2 gap-3">
            {fields.map(([key, title]) => <label key={key} className="text-sm space-y-1">
                <span>{title}</span>
                <input className={input} type={key.includes('email') ? 'email' : 'text'} value={form[key] || ''} onChange={(e) => setForm({ ...form, [key]: e.target.value })}/>
            </label>)}
        </div>}
        {form && <button className={button}>Save studio details</button>}
        {message && <p className="text-sm" role="status">{message}</p>}
    </form>;
};

export const AdminSettings = () => {
    const { user } = useAuth();
    if (!['owner', 'manager'].includes(user?.role)) return <p className="text-sm text-charcoal-600">Only studio administrators can view settings.</p>;
    return (
        <div className="space-y-6">
            <AdminAccountSection />
            {user.role === 'owner' && (
                <>
                    <StudioSettings />
                    <div className="grid grid-cols-1">
                        <CloudinarySettings />
                    </div>
                </>
            )}
        </div>
    );
};
