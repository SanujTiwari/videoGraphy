import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api';
import { subscribeLiveSync } from '../utils/liveSync';
import { AlbumBookViewer } from './AlbumBookViewer';
import { ArrowRight, BookOpen, Calendar, ExternalLink, Images } from 'lucide-react';

export const AlbumsSection = ({ compactHeading = false, limit = null }) => {
  const [albums, setAlbums] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeAlbum, setActiveAlbum] = useState(null);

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
            Curated digital storybooks from real weddings and celebrations—open any album and flip through its pages.
          </p>
        </div>

        {loading && (
          <div className={limit === 1 ? 'max-w-[300px] sm:max-w-[320px] mx-auto' : `grid grid-cols-1 sm:grid-cols-2 ${limit === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-6`}>
            {[1, 2, 3].map((n) => (
              <div key={n} className="rounded-3xl border border-gold-200/60 bg-white overflow-hidden animate-pulse">
                <div className="h-64 bg-gold-100/60" />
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
          <>
          <div className={limit === 1 ? 'max-w-[300px] sm:max-w-[320px] mx-auto' : `grid grid-cols-1 sm:grid-cols-2 ${limit === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-6`}>
            {(limit ? albums.slice(0, limit) : albums).map((album) => {
              const cover = album.cover_image_url || album.images?.[0]?.image_url;
              const hasImages = (album.images?.length || 0) > 0;

              return (
                <article
                  key={album.id}
                  onClick={() => {
                    if (hasImages || !album.external_url) {
                      setActiveAlbum(album);
                    } else {
                      window.open(album.external_url, '_blank', 'noopener,noreferrer');
                    }
                  }}
                  className="group cursor-pointer bg-white rounded-3xl border border-gold-300/40 overflow-hidden shadow-sm hover:shadow-2xl transition-all duration-500 flex flex-col justify-between"
                >
                  <div className="relative h-72 bg-charcoal-900 overflow-hidden">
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
                          onClick={() => setActiveAlbum(album)}
                          className="flex-1 gold-gradient-bg text-white text-xs font-semibold py-2 px-4 rounded-full shadow-sm hover:opacity-95 transition flex items-center justify-center gap-1.5"
                        >
                          <BookOpen className="w-3.5 h-3.5" /> Open Album Book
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
          {limit && (
            <div className="mt-8 text-center">
              <Link
                to="/albums"
                className="inline-flex items-center gap-2 px-8 py-3.5 rounded-full border border-gold-400 text-charcoal-900 hover:text-white hover:gold-gradient-bg font-semibold text-xs tracking-wider uppercase transition-all shadow-sm"
              >
                <span>Explore More</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          )}
          </>
        )}
      </section>

      {activeAlbum && (
        <AlbumBookViewer album={activeAlbum} onClose={() => setActiveAlbum(null)} />
      )}
    </>
  );
};
