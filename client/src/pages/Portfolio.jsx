import React, { useState, useEffect } from 'react';
import { apiRequest, SERVER_URL } from '../api';
import { LightboxModal } from '../components/LightboxModal';
import { PageHeader } from '../components/PageHeader';
import { AlbumsSection } from '../components/AlbumsSection';
import { Play } from 'lucide-react';

export const Portfolio = () => {
    const [filter, setFilter] = useState('All');
    const [active, setActive] = useState(null);
    const [uploaded, setUploaded] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        apiRequest('/gallery')
            .then((data) => setUploaded((data.photos || []).map((p) => ({
                id: 'u' + p.id,
                title: p.title,
                category: p.category,
                media_type: p.media_type === 'video' ? 'video' : 'photo',
                url: p.image_url?.startsWith('http') ? p.image_url : (SERVER_URL + p.image_url)
            }))))
            .catch((err) => setError(err.message))
            .finally(() => setLoading(false));
    }, []);

    const allItems = uploaded;
    const CATEGORIES = ['All', ...Array.from(new Set(allItems.map((i) => i.category)))];
    const shown = filter === 'All' ? allItems : allItems.filter((i) => i.category === filter);

    return (<>
      <PageHeader eyebrow="Visual Masterpieces" title="Portfolio & Films" subtitle="Browse our work by event category."/>
      <section className="max-w-7xl mx-auto px-4 py-16">
        {loading && <p className="text-center text-sm">Loading portfolio...</p>}
        {error && <p className="text-center text-sm text-red-600">{error}</p>}
        {!loading && !error && allItems.length === 0 && <p className="text-center text-sm text-charcoal-500">Our portfolio will appear here once photos are added.</p>}
        <div className="flex flex-wrap justify-center gap-2 mb-10">
          {CATEGORIES.map((c) => (<button key={c} onClick={() => setFilter(c)} className={`px-4 py-2 rounded-full text-xs font-semibold border transition-colors ${filter === c ? 'gold-gradient-bg text-white border-transparent' : 'bg-white text-charcoal-700 border-gold-300 hover:bg-gold-50'}`}>
              {c}
            </button>))}
        </div>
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
                <div className="absolute inset-0 bg-gradient-to-t from-charcoal-900/80 via-charcoal-900/20 to-transparent"/>
                {isVideo && (
                  <div className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center text-white border border-white/30 group-hover:scale-110 transition-transform">
                    <Play className="w-4 h-4 fill-white" />
                  </div>
                )}
                <div className="absolute bottom-0 p-5 text-white">
                  <span className="text-[10px] uppercase tracking-widest text-gold-300 font-bold">{item.category}</span>
                  <h3 className="font-serif font-bold text-lg">{item.title}</h3>
                </div>
              </button>
            );
          })}
        </div>
      </section>
      <div className="pb-16">
        <AlbumsSection />
      </div>
      <LightboxModal item={active} onClose={() => setActive(null)}/>
    </>);
};
