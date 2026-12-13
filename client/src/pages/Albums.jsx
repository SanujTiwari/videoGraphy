import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api';
import { PageHeader } from '../components/PageHeader';
import { BookOpen, ExternalLink, Images, X, ChevronLeft, ChevronRight } from 'lucide-react';

export const Albums = () => {
  const [albums, setAlbums] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeAlbum, setActiveAlbum] = useState(null);
  const [lightboxIndex, setLightboxIndex] = useState(null);

  useEffect(() => {
    apiRequest('/albums')
      .then((d) => setAlbums(d.albums || []))
      .catch((err) => setError(err.message || 'Failed to load wedding albums.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (lightboxIndex === null || !activeAlbum?.images?.length) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setLightboxIndex(null);
      if (e.key === 'ArrowRight') setLightboxIndex((i) => (i + 1) % activeAlbum.images.length);
      if (e.key === 'ArrowLeft') setLightboxIndex((i) => (i - 1 + activeAlbum.images.length) % activeAlbum.images.length);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIndex, activeAlbum]);

  const currentLightboxImage =
    activeAlbum && lightboxIndex !== null ? activeAlbum.images?.[lightboxIndex] : null;

  return (
    <>
      <PageHeader
        eyebrow="Digital Keepsakes"
        title="Wedding Albums"
        subtitle="Explore our handcrafted digital wedding albums and curated storybooks."
      />

      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-8">
        {loading && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((n) => (
              <div key={n} className="rounded-3xl border border-gold-200/60 bg-white overflow-hidden animate-pulse">
                <div className="h-60 bg-gold-100/60" />
                <div className="p-6 space-y-3">
                  <div className="h-5 bg-gold-100 rounded w-2/3" />
                  <div className="h-3 bg-gold-100/70 rounded w-full" />
                  <div className="h-9 bg-gold-100 rounded-full w-36" />
                </div>
              </div>
            ))}
          </div>
        )}

        {error && <p className="text-center text-sm text-red-600">{error}</p>}

        {!loading && !error && albums.length === 0 && (
          <div className="max-w-lg mx-auto text-center bg-white border border-gold-300/40 rounded-3xl p-10 shadow-sm space-y-3">
            <div className="w-12 h-12 rounded-2xl gold-gradient-bg flex items-center justify-center text-white mx-auto">
              <BookOpen className="w-6 h-6" />
            </div>
            <h3 className="font-serif text-xl font-bold text-charcoal-900">Albums Coming Soon</h3>
            <p className="text-xs text-charcoal-600">
              Our curated digital wedding albums will appear here once published by the studio.
            </p>
          </div>
        )}

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-7">
          {albums.map((album) => {
            const cover = album.cover_image_url || album.images?.[0]?.image_url;
            const hasImages = (album.images?.length || 0) > 0;
            return (
              <article
                key={album.id}
                className="group bg-white rounded-3xl border border-gold-300/40 overflow-hidden shadow-sm hover:shadow-xl transition-all duration-300 flex flex-col justify-between"
              >
                <div>
                  <div className="relative h-64 bg-charcoal-900 overflow-hidden">
                    {cover ? (
                      <img
                        src={cover}
                        alt={album.title}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-gold-300">
                        <BookOpen className="w-12 h-12 opacity-60" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-charcoal-900/75 via-transparent to-transparent" />
                    {hasImages && (
                      <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-charcoal-900/80 text-white text-[11px] font-semibold backdrop-blur-xs flex items-center gap-1">
                        <Images className="w-3.5 h-3.5 text-gold-400" />
                        {album.images.length} Photos
                      </span>
                    )}
                  </div>

                  <div className="p-6 space-y-2">
                    <h3 className="font-serif text-xl font-bold text-charcoal-900">{album.title}</h3>
                    {album.description && (
                      <p className="text-xs text-charcoal-600 leading-relaxed line-clamp-3">
                        {album.description}
                      </p>
                    )}
                  </div>
                </div>

                <div className="px-6 pb-6 flex flex-wrap gap-2.5">
                  {hasImages && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveAlbum(album);
                        setLightboxIndex(null);
                      }}
                      className="flex-1 gold-gradient-bg text-white text-xs font-semibold py-2.5 px-4 rounded-full shadow-sm hover:opacity-95 transition flex items-center justify-center gap-1.5"
                    >
                      <Images className="w-3.5 h-3.5" /> Open Gallery
                    </button>
                  )}
                  {album.external_url && (
                    <a
                      href={album.external_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`text-xs font-semibold py-2.5 px-4 rounded-full border transition flex items-center justify-center gap-1.5 ${
                        hasImages
                          ? 'border-gold-300 text-charcoal-800 hover:bg-gold-50'
                          : 'flex-1 gold-gradient-bg text-white border-transparent shadow-sm'
                      }`}
                    >
                      View Album <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Album Gallery Viewer Modal */}
      {activeAlbum && (
        <div className="fixed inset-0 z-50 bg-charcoal-900/90 backdrop-blur-md overflow-y-auto p-4 sm:p-8">
          <div className="max-w-6xl mx-auto bg-white rounded-3xl border border-gold-300/40 shadow-2xl overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-gold-200/60 flex flex-wrap items-center justify-between gap-4">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-gold-600">Wedding Album</span>
                <h3 className="font-serif text-2xl font-bold text-charcoal-900">{activeAlbum.title}</h3>
                {activeAlbum.description && (
                  <p className="text-xs text-charcoal-600 mt-1">{activeAlbum.description}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {activeAlbum.external_url && (
                  <a
                    href={activeAlbum.external_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 rounded-full border border-gold-300 text-xs font-semibold text-charcoal-800 hover:bg-gold-50 flex items-center gap-1.5"
                  >
                    External Album <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActiveAlbum(null);
                    setLightboxIndex(null);
                  }}
                  className="p-2 rounded-full bg-gold-50 text-charcoal-800 hover:bg-gold-100"
                  aria-label="Close album"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-5 sm:p-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {(activeAlbum.images || []).map((img, idx) => (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => setLightboxIndex(idx)}
                  className="group relative aspect-[4/3] rounded-2xl overflow-hidden bg-charcoal-900 border border-gold-200/50 text-left"
                >
                  <img
                    src={img.image_url}
                    alt={img.caption || `${activeAlbum.title} photo ${idx + 1}`}
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                  {img.caption && (
                    <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/80 to-transparent text-white text-[11px] truncate">
                      {img.caption}
                    </div>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Image Lightbox with Prev / Next */}
      {currentLightboxImage && (
        <div className="fixed inset-0 z-[60] bg-black/95 flex items-center justify-center p-4">
          <button
            type="button"
            onClick={() => setLightboxIndex(null)}
            className="absolute top-5 right-5 p-2.5 rounded-full bg-white/10 text-white hover:bg-white/20"
            aria-label="Close fullscreen"
          >
            <X className="w-6 h-6" />
          </button>

          {activeAlbum.images.length > 1 && (
            <>
              <button
                type="button"
                onClick={() =>
                  setLightboxIndex((i) => (i - 1 + activeAlbum.images.length) % activeAlbum.images.length)
                }
                className="absolute left-3 sm:left-6 p-3 rounded-full bg-white/10 text-white hover:bg-white/20"
                aria-label="Previous image"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={() => setLightboxIndex((i) => (i + 1) % activeAlbum.images.length)}
                className="absolute right-3 sm:right-6 p-3 rounded-full bg-white/10 text-white hover:bg-white/20"
                aria-label="Next image"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            </>
          )}

          <div className="max-w-5xl w-full flex flex-col items-center gap-3">
            <img
              src={currentLightboxImage.image_url}
              alt={currentLightboxImage.caption || activeAlbum.title}
              className="max-h-[82vh] w-auto max-w-full object-contain rounded-xl"
            />
            <div className="text-center text-xs text-white/80">
              {currentLightboxImage.caption && <p className="font-medium text-white mb-0.5">{currentLightboxImage.caption}</p>}
              <p>
                {lightboxIndex + 1} / {activeAlbum.images.length}
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
