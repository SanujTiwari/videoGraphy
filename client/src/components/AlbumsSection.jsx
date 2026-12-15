import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiRequest } from '../api';
import { subscribeLiveSync } from '../utils/liveSync';
import { BookOpen, Calendar, ExternalLink, Images, X, ChevronLeft, ChevronRight } from 'lucide-react';

export const AlbumsSection = ({ compactHeading = false }) => {
  const [albums, setAlbums] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeAlbum, setActiveAlbum] = useState(null);
  const [lightboxIndex, setLightboxIndex] = useState(null);

  const fetchAlbums = useCallback(async () => {
    try {
      const d = await apiRequest(`/albums?t=${Date.now()}`, {
        cache: 'no-store',
      });
      setAlbums(Array.isArray(d?.albums) ? d.albums : []);
      setError('');
    } catch (err) {
      setError(err.message || 'Failed to load wedding albums.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAlbums();
    return subscribeLiveSync('albums:updated', fetchAlbums);
  }, [fetchAlbums]);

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
      <section id="albums" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10 scroll-mt-24">
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <span className="text-xs font-bold uppercase tracking-widest text-gold-600 gold-gradient-text">
            Editorial Collections
          </span>
          <h2 className="font-serif text-3xl sm:text-4xl font-bold text-charcoal-900">
            {compactHeading ? 'Featured Wedding Albums' : 'Our Wedding Albums'}
          </h2>
          <p className="text-xs sm:text-sm text-charcoal-600">
            Curated digital storybooks from real weddings and celebrations—open any album to explore the full gallery.
          </p>
        </div>

        {loading && (
          <div className="columns-1 sm:columns-2 lg:columns-3 gap-6 space-y-6">
            {[1, 2, 3].map((n) => (
              <div key={n} className="break-inside-avoid rounded-3xl border border-gold-200/60 bg-white overflow-hidden animate-pulse">
                <div className={n === 2 ? 'h-80 bg-gold-100/60' : 'h-60 bg-gold-100/60'} />
                <div className="p-6 space-y-3">
                  <div className="h-5 bg-gold-100 rounded w-2/3" />
                  <div className="h-3 bg-gold-100/70 rounded w-full" />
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

        {!loading && albums.length > 0 && (
          <div className="columns-1 sm:columns-2 lg:columns-3 gap-6 space-y-6">
            {albums.map((album, idx) => {
              const cover = album.cover_image_url || album.images?.[0]?.image_url;
              const hasImages = (album.images?.length || 0) > 0;
              const staggerHeights = ['aspect-[4/5]', 'aspect-[4/3]', 'aspect-[3/4]'];
              const aspectClass = staggerHeights[idx % staggerHeights.length];

              return (
                <article
                  key={album.id}
                  onClick={() => {
                    if (hasImages) {
                      setActiveAlbum(album);
                      setLightboxIndex(null);
                    } else if (album.external_url) {
                      window.open(album.external_url, '_blank', 'noopener,noreferrer');
                    }
                  }}
                  className="break-inside-avoid group cursor-pointer bg-white rounded-3xl border border-gold-300/40 overflow-hidden shadow-sm hover:shadow-2xl transition-all duration-500"
                >
                  <div className={`relative ${aspectClass} bg-charcoal-900 overflow-hidden`}>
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
                    <div className="absolute inset-0 bg-gradient-to-t from-charcoal-950/85 via-charcoal-900/20 to-transparent" />

                    <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                      <span className="px-3 py-1 rounded-full gold-gradient-bg text-white text-[10px] font-bold uppercase tracking-widest shadow-sm">
                        {album.category || 'Wedding'}
                      </span>
                      {hasImages && (
                        <span className="px-2.5 py-1 rounded-full bg-charcoal-900/80 text-white text-[11px] font-semibold backdrop-blur-xs flex items-center gap-1">
                          <Images className="w-3.5 h-3.5 text-gold-400" />
                          {album.images.length} Photos
                        </span>
                      )}
                    </div>

                    <div className="absolute inset-x-0 bottom-0 p-5 text-white space-y-1.5">
                      {album.event_date && (
                        <p className="text-[11px] text-gold-300 font-semibold flex items-center gap-1">
                          <Calendar className="w-3 h-3" /> {album.event_date}
                        </p>
                      )}
                      <h3 className="font-serif text-xl font-bold group-hover:text-gold-300 transition-colors">
                        {album.title}
                      </h3>
                      {album.description && (
                        <p className="text-xs text-white/80 line-clamp-2 leading-relaxed">
                          {album.description}
                        </p>
                      )}
                    </div>
                  </div>

                  {(hasImages || album.external_url) && (
                    <div
                      className="p-4 flex flex-wrap gap-2 bg-white border-t border-gold-100"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {hasImages && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveAlbum(album);
                            setLightboxIndex(null);
                          }}
                          className="flex-1 gold-gradient-bg text-white text-xs font-semibold py-2 px-4 rounded-full shadow-sm hover:opacity-95 transition flex items-center justify-center gap-1.5"
                        >
                          <Images className="w-3.5 h-3.5" /> Open Gallery
                        </button>
                      )}
                      {album.external_url && (
                        <a
                          href={album.external_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`text-xs font-semibold py-2 px-4 rounded-full border transition flex items-center justify-center gap-1.5 ${
                            hasImages
                              ? 'border-gold-300 text-charcoal-800 hover:bg-gold-50'
                              : 'flex-1 gold-gradient-bg text-white border-transparent shadow-sm'
                          }`}
                        >
                          View Album <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Album Gallery Viewer Modal */}
      {activeAlbum && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-50 bg-charcoal-900/90 backdrop-blur-md overflow-y-auto p-4 sm:p-8 flex items-start sm:items-center justify-center"
          onClick={() => {
            setActiveAlbum(null);
            setLightboxIndex(null);
          }}
        >
          <div
            className="max-w-6xl w-full my-auto bg-white rounded-3xl border border-gold-300/40 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 sm:p-6 border-b border-gold-200/60 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-gold-600">
                  <span>{activeAlbum.category || 'Wedding Album'}</span>
                  {activeAlbum.event_date && <span>· {activeAlbum.event_date}</span>}
                </div>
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
        </div>,
        document.body
      )}

      {/* Fullscreen Image Lightbox with Prev / Next */}
      {currentLightboxImage && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[60] bg-black/95 flex items-center justify-center p-4"
          onClick={() => setLightboxIndex(null)}
        >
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
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex((i) => (i - 1 + activeAlbum.images.length) % activeAlbum.images.length);
                }}
                className="absolute left-3 sm:left-6 p-3 rounded-full bg-white/10 text-white hover:bg-white/20"
                aria-label="Previous image"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex((i) => (i + 1) % activeAlbum.images.length);
                }}
                className="absolute right-3 sm:right-6 p-3 rounded-full bg-white/10 text-white hover:bg-white/20"
                aria-label="Next image"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            </>
          )}

          <div className="max-w-5xl w-full flex flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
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
        </div>,
        document.body
      )}
    </>
  );
};
