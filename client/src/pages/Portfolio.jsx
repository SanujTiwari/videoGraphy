import React, { useState, useEffect } from 'react';
import { apiRequest, SERVER_URL } from '../api';
import { LightboxModal } from '../components/LightboxModal';
import { PageHeader } from '../components/PageHeader';
import { subscribeLiveSync } from '../utils/liveSync';
import { Play, Calendar } from 'lucide-react';

const PAGE_SIZE = 9;

export const Portfolio = () => {
    const [filter, setFilter] = useState('All');
    const [active, setActive] = useState(null);
    const [uploaded, setUploaded] = useState([]);
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const loadGallery = () => {
        apiRequest(`/gallery?t=${Date.now()}`, { cache: 'no-store' })
            .then((data) => setUploaded((data.photos || []).map((p) => ({
                id: 'u' + p.id,
                title: p.title,
                category: p.category,
                description: p.description || '',
                published_at: p.published_at || p.created_at || '',
                media_type: p.media_type === 'video' ? 'video' : 'photo',
                url: p.image_url?.startsWith('http') ? p.image_url : (SERVER_URL + p.image_url)
            }))))
            .catch((err) => setError(err.message))
            .finally(() => setLoading(false));
    };

    useEffect(() => {
        loadGallery();
        return subscribeLiveSync('gallery:updated', loadGallery);
    }, []);

    const allItems = uploaded;
    const CATEGORIES = ['All', ...Array.from(new Set(allItems.map((i) => i.category)))];
    const filtered = filter === 'All' ? allItems : allItems.filter((i) => i.category === filter);
    const shown = filtered.slice(0, visibleCount);
    const hasMore = visibleCount < filtered.length;

    return (<>
      <PageHeader eyebrow="Visual Highlights" title="Gallery" subtitle="Browse our latest wedding photos and videos."/>
      <section className="max-w-7xl mx-auto px-4 py-16">
        {loading && <p className="text-center text-sm text-charcoal-500">Loading gallery...</p>}
        {error && <p className="text-center text-sm text-red-600">{error}</p>}
        {!loading && !error && allItems.length === 0 && (
          <p className="text-center text-sm text-charcoal-500">Our gallery will appear here once photos or videos are added.</p>
        )}

        {CATEGORIES.length > 1 && (
          <div className="flex flex-wrap justify-center gap-2 mb-10">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                onClick={() => { setFilter(c); setVisibleCount(PAGE_SIZE); }}
                className={`px-4 py-2 rounded-full text-xs font-semibold border transition-colors ${filter === c ? 'gold-gradient-bg text-white border-transparent' : 'bg-white text-charcoal-700 border-gold-300 hover:bg-gold-50'}`}
              >
                {c}
              </button>
            ))}
          </div>
        )}

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {shown.map((item) => {
            const isVideo = item.media_type === 'video';
            return (
              <button key={item.id} onClick={() => setActive(item)} className="group relative h-72 rounded-3xl overflow-hidden shadow-md text-left">
                {isVideo ? (
                  <video src={item.url} muted playsInline preload="metadata" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700" />
                ) : (
                  <img src={item.url} alt={item.title} loading="lazy" className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700"/>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-charcoal-900/85 via-charcoal-900/25 to-transparent"/>
                {isVideo && (
                  <div className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center text-white border border-white/30 group-hover:scale-110 transition-transform">
                    <Play className="w-4 h-4 fill-white" />
                  </div>
                )}
                <div className="absolute bottom-0 inset-x-0 p-5 text-white space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-widest text-gold-300 font-bold">
                    <span>{item.category}</span>
                    {item.published_at && (
                      <span className="flex items-center gap-1 font-normal text-white/80">
                        <Calendar className="w-3 h-3" /> {String(item.published_at).slice(0, 10)}
                      </span>
                    )}
                  </div>
                  <h3 className="font-serif font-bold text-lg">{item.title}</h3>
                  {item.description && (
                    <p className="text-xs text-white/80 line-clamp-2">{item.description}</p>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {hasMore && (
          <div className="mt-10 text-center">
            <button
              type="button"
              onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
              className="px-8 py-3 rounded-full border border-gold-400 text-charcoal-900 hover:text-white hover:gold-gradient-bg font-semibold text-xs tracking-wider uppercase transition-all shadow-sm"
            >
              Load More
            </button>
          </div>
        )}
      </section>
      <LightboxModal item={active} onClose={() => setActive(null)}/>
    </>);
};
