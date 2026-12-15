import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, ChevronLeft, ChevronRight, ExternalLink, RotateCcw, X, ImageOff } from 'lucide-react';

function PageImage({ src, alt, caption }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-[#f5efe4] text-charcoal-400 p-4 text-center">
        <ImageOff className="w-8 h-8 opacity-50" />
        <span className="text-xs">Photo unavailable</span>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col items-center justify-between p-3 sm:p-5 bg-[#fcfaf5]">
      <div className="flex-1 w-full min-h-0 flex items-center justify-center overflow-hidden rounded-lg bg-[#f3ede1]/60 border border-gold-200/50 p-1.5 sm:p-2">
        <img
          src={src}
          alt={alt}
          loading="lazy"
          onError={() => setFailed(true)}
          className="max-w-full max-h-full w-auto h-auto object-contain rounded shadow-sm select-none pointer-events-none"
          draggable={false}
        />
      </div>
      {caption && (
        <p className="mt-2 text-[11px] sm:text-xs font-serif italic text-charcoal-600 truncate max-w-full text-center">
          {caption}
        </p>
      )}
    </div>
  );
}

export const AlbumBookViewer = ({ album, onClose }) => {
  const images = useMemo(() => (Array.isArray(album?.images) ? album.images : []), [album]);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  // Desktop: sheet 0 = Front Cover; sheets 1..N pair (front = odd photo, back = even photo)
  // Mobile: page 0 = Front Cover; pages 1..images.length = individual photos
  const [flippedCount, setFlippedCount] = useState(0);
  const [isOpening, setIsOpening] = useState(true);
  const touchStartX = useRef(null);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    setFlippedCount(0);
    setIsOpening(true);
    const t = setTimeout(() => setIsOpening(false), 40);
    return () => clearTimeout(t);
  }, [album?.id]);

  // Build physical 3D sheets depending on Desktop (2-page spread) vs Mobile (1-page)
  const sheets = useMemo(() => {
    if (isMobile) {
      // Sheet 0: Front = Cover, Back = empty back
      // Sheet 1..K: Front = Photo i
      const list = [
        {
          id: 'cover',
          front: { type: 'cover' },
          back: { type: 'blank' },
        },
        ...images.map((img, idx) => ({
          id: `m-${img.id ?? idx}`,
          front: { type: 'photo', image: img, pageNum: idx + 1 },
          back: { type: 'blank' },
        })),
      ];
      return list;
    }

    // Desktop two-page book:
    // Sheet 0: Front = Hardcover Front Cover, Back = Inside Left Title/Intro Page
    // Sheet 1..: Front = Photo[0], Back = Photo[1]; Front = Photo[2], Back = Photo[3]...
    const list = [
      {
        id: 'cover',
        front: { type: 'cover' },
        back: { type: 'intro' },
      },
    ];
    for (let i = 0; i < images.length; i += 2) {
      const rightPhoto = images[i];
      const nextLeftPhoto = images[i + 1] || null;
      list.push({
        id: `spread-${i}`,
        front: { type: 'photo', image: rightPhoto, pageNum: i + 1 },
        back: nextLeftPhoto
          ? { type: 'photo', image: nextLeftPhoto, pageNum: i + 2 }
          : { type: 'end' },
      });
    }
    return list;
  }, [images, isMobile]);

  const maxFlips = isMobile ? Math.max(1, sheets.length - 1) : sheets.length;

  // Preload nearby photos for instant page turns
  useEffect(() => {
    if (!images.length) return;
    const baseIdx = isMobile ? Math.max(0, flippedCount - 1) : Math.max(0, (flippedCount - 1) * 2);
    [baseIdx, baseIdx + 1, baseIdx + 2, baseIdx + 3].forEach((idx) => {
      if (images[idx]?.image_url) {
        const pre = new Image();
        pre.src = images[idx].image_url;
      }
    });
  }, [flippedCount, images, isMobile]);

  const goNext = () => setFlippedCount((c) => Math.min(maxFlips, c + 1));
  const goPrev = () => setFlippedCount((c) => Math.max(0, c - 1));

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') goNext();
      if (e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [maxFlips, onClose]);

  const handleTouchStart = (e) => {
    touchStartX.current = e.touches?.[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches?.[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 40) return;
    if (delta < 0) goNext();
    else goPrev();
  };

  const coverUrl = album?.cover_image_url || images[0]?.image_url || null;

  const renderFace = (face, side) => {
    if (!face || face.type === 'blank') {
      return <div className="w-full h-full bg-[#fcfaf5]" />;
    }

    if (face.type === 'cover') {
      return (
        <div className="relative w-full h-full bg-gradient-to-br from-[#1f1b16] via-[#2b241c] to-[#17130f] text-white flex flex-col justify-between p-5 sm:p-8 overflow-hidden select-none">
          {/* Gold foil border */}
          <div className="absolute inset-3 sm:inset-4 border border-gold-400/50 rounded-xl pointer-events-none" />
          <div className="relative z-10 flex items-center justify-between text-[10px] uppercase tracking-[0.22em] text-gold-300 font-semibold">
            <span>{album?.category || 'Wedding Album'}</span>
            {album?.event_date && <span>{album.event_date}</span>}
          </div>

          <div className="relative z-10 flex-1 my-4 rounded-xl overflow-hidden border border-gold-400/40 bg-black/40 flex items-center justify-center">
            {coverUrl ? (
              <img
                src={coverUrl}
                alt={album?.title || 'Wedding Album Cover'}
                className="w-full h-full object-cover"
                draggable={false}
              />
            ) : (
              <BookOpen className="w-12 h-12 text-gold-300 opacity-70" />
            )}
          </div>

          <div className="relative z-10 text-center space-y-1.5">
            <h3 className="font-serif text-xl sm:text-2xl font-bold text-gold-200 leading-snug">
              {album?.title}
            </h3>
            {album?.description && (
              <p className="text-[11px] text-white/75 line-clamp-2 max-w-sm mx-auto">
                {album.description}
              </p>
            )}
            <p className="pt-1 text-[10px] uppercase tracking-widest text-gold-400 font-bold">
              Click or Swipe to Open Album →
            </p>
          </div>
        </div>
      );
    }

    if (face.type === 'intro') {
      return (
        <div className="w-full h-full bg-[#fcfaf5] p-6 sm:p-10 flex flex-col items-center justify-center text-center space-y-4 select-none">
          <span className="text-[10px] font-bold uppercase tracking-[0.24em] text-gold-600">
            Anmol VideoGraphy
          </span>
          <h4 className="font-serif text-2xl sm:text-3xl font-bold text-charcoal-900">
            {album?.title}
          </h4>
          {album?.event_date && (
            <p className="text-xs font-semibold text-gold-700">{album.event_date}</p>
          )}
          {album?.description && (
            <p className="text-xs text-charcoal-600 max-w-xs leading-relaxed">
              {album.description}
            </p>
          )}
          <div className="pt-3 text-[11px] text-charcoal-400">
            {images.length} Curated Photographs
          </div>
        </div>
      );
    }

    if (face.type === 'end') {
      return (
        <div className="w-full h-full bg-[#fcfaf5] p-6 sm:p-10 flex flex-col items-center justify-center text-center space-y-3 select-none">
          <BookOpen className="w-8 h-8 text-gold-600 opacity-80" />
          <h4 className="font-serif text-xl font-bold text-charcoal-900">End of Album</h4>
          <p className="text-xs text-charcoal-500 max-w-xs">
            Thank you for exploring {album?.title}.
          </p>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setFlippedCount(0);
            }}
            className="mt-2 px-4 py-2 rounded-full border border-gold-300 text-xs font-semibold text-charcoal-800 hover:bg-gold-50 flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Back to Cover
          </button>
        </div>
      );
    }

    return (
      <div className="relative w-full h-full">
        <PageImage
          src={face.image?.image_url}
          alt={face.image?.caption || `${album?.title} page ${face.pageNum}`}
          caption={face.image?.caption}
        />
        <span
          className={`absolute bottom-2.5 text-[10px] font-mono text-charcoal-400 ${
            side === 'back' ? 'left-4' : 'right-4'
          }`}
        >
          {face.pageNum}
        </span>
      </div>
    );
  };

  const pageLabel = useMemo(() => {
    if (flippedCount === 0) return 'Cover';
    if (isMobile) return `Page ${flippedCount} of ${images.length}`;
    if (flippedCount >= maxFlips) return 'Back Cover';
    const leftNum = flippedCount === 1 ? 0 : (flippedCount - 1) * 2;
    const rightNum = Math.min(images.length, leftNum + 1);
    if (leftNum === 0) return `Page 1 of ${images.length}`;
    return `Pages ${leftNum}–${rightNum} of ${images.length}`;
  }, [flippedCount, isMobile, images.length, maxFlips]);

  if (!album || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${album.title} Wedding Album`}
      onClick={onClose}
      className={`fixed inset-0 z-50 bg-charcoal-950/92 backdrop-blur-md flex flex-col items-center justify-between p-3 sm:p-6 transition-opacity duration-300 ${
        isOpening ? 'opacity-0' : 'opacity-100'
      }`}
    >
      {/* Top Bar */}
      <div
        className="w-full max-w-6xl flex items-center justify-between gap-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <span className="text-[10px] uppercase tracking-widest text-gold-400 font-bold">
            {album.category || 'Wedding Album'}
          </span>
          <h3 className="font-serif text-lg sm:text-2xl font-bold truncate">{album.title}</h3>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {album.external_url && (
            <a
              href={album.external_url}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5"
            >
              External Link <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close album"
            className="p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* 3D Book Stage */}
      <div
        className="flex-1 w-full max-w-6xl flex items-center justify-center my-3 sm:my-4 min-h-0"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {images.length === 0 ? (
          <div className="bg-[#fcfaf5] text-charcoal-800 rounded-2xl p-8 max-w-md text-center space-y-3 border border-gold-300/60 shadow-2xl">
            <BookOpen className="w-10 h-10 text-gold-600 mx-auto" />
            <h4 className="font-serif text-xl font-bold">{album.title}</h4>
            <p className="text-xs text-charcoal-600">
              No photographs have been added to this album yet.
            </p>
            {album.external_url && (
              <a
                href={album.external_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 gold-gradient-bg text-white px-5 py-2 rounded-full text-xs font-bold"
              >
                View External Album <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        ) : isMobile ? (
          /* MOBILE: Single-Page 3D Flip Book */
          <div
            className="relative w-full max-w-[360px] h-[64vh] max-h-[540px]"
            style={{ perspective: '1800px' }}
          >
            <div className="relative w-full h-full rounded-r-2xl rounded-l-md bg-[#231d17] p-1.5 shadow-[0_24px_60px_rgba(0,0,0,0.65)]">
              <div className="relative w-full h-full rounded-r-xl rounded-l-sm overflow-hidden bg-[#fcfaf5]">
                {sheets.map((sheet, idx) => {
                  const isFlipped = idx < flippedCount;
                  const zIndex = isFlipped ? idx + 1 : sheets.length - idx;
                  return (
                    <div
                      key={sheet.id}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const clickX = e.clientX - rect.left;
                        if (clickX < rect.width * 0.35) goPrev();
                        else goNext();
                      }}
                      style={{
                        zIndex,
                        transformOrigin: 'left center',
                        transform: isFlipped ? 'rotateY(-180deg)' : 'rotateY(0deg)',
                        transformStyle: 'preserve-3d',
                      }}
                      className="absolute inset-0 transition-transform duration-700 ease-[cubic-bezier(0.645,0.045,0.355,1)] motion-reduce:duration-0 cursor-pointer"
                    >
                      {/* Front face */}
                      <div
                        style={{ backfaceVisibility: 'hidden' }}
                        className="absolute inset-0 bg-[#fcfaf5] shadow-[inset_14px_0_24px_-14px_rgba(0,0,0,0.32)]"
                      >
                        {renderFace(sheet.front, 'front')}
                      </div>
                      {/* Back face */}
                      <div
                        style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
                        className="absolute inset-0 bg-[#fcfaf5]"
                      >
                        {renderFace(sheet.back, 'back')}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          /* DESKTOP: Two-Page Open 3D Book */
          <div
            className="relative w-full max-w-5xl h-[68vh] min-h-[400px] max-h-[600px] flex items-center justify-center"
            style={{ perspective: '2400px' }}
          >
            {/* Hardcover Leather/Wood Desk Frame */}
            <div
              className="relative w-full h-full rounded-2xl bg-gradient-to-b from-[#2b2219] to-[#1a140f] p-2.5 sm:p-3.5 shadow-[0_30px_80px_rgba(0,0,0,0.75)] border border-gold-400/25 transition-transform duration-700"
              style={{
                transform: flippedCount === 0 ? 'translateX(-25%)' : 'translateX(0%)',
              }}
            >
              {/* Left Static Base Underlay */}
              <div className="relative w-full h-full flex rounded-xl overflow-hidden">
                <div className="w-1/2 h-full bg-[#e9e2d4]/20" />
                <div className="w-1/2 h-full bg-[#fcfaf5] shadow-[inset_18px_0_32px_-16px_rgba(0,0,0,0.28)]">
                  {renderFace({ type: 'end' }, 'front')}
                </div>

                {/* Center Spine Shadow */}
                {flippedCount > 0 && (
                  <div className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-10 z-40 bg-gradient-to-r from-black/20 via-black/35 to-black/15 opacity-55" />
                )}

                {/* Flipping 3D Sheets anchored at center spine (left: 50%) */}
                {sheets.map((sheet, idx) => {
                  const isFlipped = idx < flippedCount;
                  const zIndex = isFlipped ? idx + 1 : sheets.length - idx;
                  return (
                    <div
                      key={sheet.id}
                      style={{
                        left: '50%',
                        width: '50%',
                        zIndex,
                        transformOrigin: 'left center',
                        transform: isFlipped ? 'rotateY(-180deg)' : 'rotateY(0deg)',
                        transformStyle: 'preserve-3d',
                      }}
                      className="absolute inset-y-0 transition-transform duration-700 ease-[cubic-bezier(0.645,0.045,0.355,1)] motion-reduce:duration-0"
                    >
                      {/* Front Face (Right-Hand Page) */}
                      <div
                        onClick={goNext}
                        title="Next page"
                        style={{ backfaceVisibility: 'hidden' }}
                        className="absolute inset-0 bg-[#fcfaf5] cursor-pointer shadow-[inset_16px_0_28px_-14px_rgba(0,0,0,0.25),6px_0_18px_rgba(0,0,0,0.18)] border-l border-charcoal-900/10"
                      >
                        {renderFace(sheet.front, 'front')}
                      </div>

                      {/* Back Face (Becomes Left-Hand Page after flip) */}
                      <div
                        onClick={goPrev}
                        title="Previous page"
                        style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
                        className="absolute inset-0 bg-[#fcfaf5] cursor-pointer shadow-[inset_-16px_0_28px_-14px_rgba(0,0,0,0.25),-6px_0_18px_rgba(0,0,0,0.18)] border-r border-charcoal-900/10"
                      >
                        {renderFace(sheet.back, 'back')}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Navigation Controls */}
      <div
        className="w-full max-w-xl flex items-center justify-between gap-3 bg-white/10 backdrop-blur-md border border-white/15 rounded-full px-4 py-2 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={goPrev}
          disabled={flippedCount === 0}
          className="px-4 py-1.5 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-35 text-xs font-semibold flex items-center gap-1 transition"
        >
          <ChevronLeft className="w-4 h-4" /> Prev
        </button>

        <span className="text-xs font-semibold tracking-wide text-gold-200">{pageLabel}</span>

        <button
          type="button"
          onClick={goNext}
          disabled={flippedCount >= maxFlips}
          className="px-4 py-1.5 rounded-full gold-gradient-bg disabled:opacity-35 text-xs font-bold flex items-center gap-1 transition"
        >
          Next <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>,
    document.body
  );
};
