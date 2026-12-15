import React, { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api';
import { subscribeLiveSync } from '../utils/liveSync';
import { Camera, ChevronLeft, ChevronRight } from 'lucide-react';

const ASPECT_CLASSES = {
  '16/9': 'aspect-[16/9] w-full',
  '9/16': 'aspect-[9/16] max-w-[300px] sm:max-w-[340px] mx-auto w-full',
  '4/3': 'aspect-[4/3] w-full',
};

export const HeroSlider = () => {
  const [slides, setSlides] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failedIds, setFailedIds] = useState(() => new Set());
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const resumeTimerRef = useRef(null);

  const fetchSlides = useCallback(async () => {
    try {
      const data = await apiRequest(`/slider?t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      const nextSlides = Array.isArray(data?.slides) ? data.slides : [];
      setSlides(nextSlides);
      setFailedIds(new Set());
      setActiveIndex((prev) => (nextSlides.length > 0 ? prev % nextSlides.length : 0));
    } catch {
      // Keep current slides on transient network error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSlides();
    return subscribeLiveSync('slider:updated', fetchSlides);
  }, [fetchSlides]);

  const displaySlides = slides.filter((s) => !failedIds.has(s.id));
  const safeIndex = displaySlides.length > 0 ? activeIndex % displaySlides.length : 0;
  const activeSlide = displaySlides[safeIndex] || null;
  const activeAspect = activeSlide?.crop?.aspect || '16/9';
  const containerAspectClass = ASPECT_CLASSES[activeAspect] || ASPECT_CLASSES['16/9'];

  useEffect(() => {
    if (displaySlides.length <= 1 || isPaused) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % displaySlides.length);
    }, 3000);
    return () => clearInterval(timer);
  }, [displaySlides.length, isPaused]);

  useEffect(() => {
    return () => {
      if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
    };
  }, []);

  const pauseTemporarily = () => {
    setIsPaused(true);
    if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
    resumeTimerRef.current = setTimeout(() => setIsPaused(false), 5000);
  };

  const goPrev = () => {
    pauseTemporarily();
    setActiveIndex((prev) => (prev - 1 + displaySlides.length) % displaySlides.length);
  };

  const goNext = () => {
    pauseTemporarily();
    setActiveIndex((prev) => (prev + 1) % displaySlides.length);
  };

  if (loading && displaySlides.length === 0) {
    return (
      <div className="relative rounded-2xl overflow-hidden border border-gold-400/40 bg-charcoal-800/70 aspect-[16/9] w-full animate-pulse" />
    );
  }

  if (displaySlides.length === 0) {
    return (
      <div className="relative rounded-2xl overflow-hidden border border-gold-400/40 bg-charcoal-950 aspect-[16/9] w-full flex flex-col items-center justify-center text-center p-6 gap-3">
        <div className="w-12 h-12 rounded-full bg-gold-500/15 border border-gold-400/40 flex items-center justify-center text-gold-300">
          <Camera className="w-6 h-6" />
        </div>
        <p className="font-serif text-base font-bold text-gold-200">Studio Showcase</p>
        <p className="text-xs text-charcoal-300 max-w-xs">
          No active slider images selected yet. Add slides from Admin Dashboard → Slider.
        </p>
      </div>
    );
  }

  return (
    <div
      className={`relative rounded-2xl overflow-hidden border border-gold-400/40 shadow-gold-glow bg-charcoal-950 select-none group transition-all duration-500 ${containerAspectClass}`}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {displaySlides.map((slide, idx) => {
        const isActive = idx === safeIndex;
        const crop = slide.crop || { x: 50, y: 50, zoom: 1 };
        const x = Number.isFinite(Number(crop.x)) ? Number(crop.x) : 50;
        const y = Number.isFinite(Number(crop.y)) ? Number(crop.y) : 50;
        const zoom = Number.isFinite(Number(crop.zoom)) ? Math.max(1, Number(crop.zoom)) : 1;

        return (
          <div
            key={`${slide.id}-${slide.image_url}`}
            className={`absolute inset-0 transition-opacity duration-700 ease-in-out ${
              isActive ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
            }`}
          >
            <img
              src={slide.image_url}
              alt={slide.title || 'Anmol Master Camera Crew'}
              loading={idx === 0 ? 'eager' : 'lazy'}
              onError={() => setFailedIds((prev) => new Set(prev).add(slide.id))}
              className="w-full h-full object-cover transition-transform duration-700"
              style={{
                objectPosition: `${x}% ${y}%`,
                transform: `scale(${zoom})`,
                transformOrigin: `${x}% ${y}%`,
              }}
            />
            {(slide.title || slide.subtitle) && (
              <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5 bg-gradient-to-t from-black/80 via-black/35 to-transparent text-white">
                {slide.title && <p className="font-serif font-bold text-sm sm:text-base text-gold-200">{slide.title}</p>}
                {slide.subtitle && <p className="text-[11px] text-white/80 line-clamp-1">{slide.subtitle}</p>}
              </div>
            )}
          </div>
        );
      })}

      {displaySlides.length > 1 && (
        <>
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous slide"
            className="absolute left-3 top-1/2 -translate-y-1/2 z-20 p-2 rounded-full bg-black/45 text-white hover:bg-black/70 opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label="Next slide"
            className="absolute right-3 top-1/2 -translate-y-1/2 z-20 p-2 rounded-full bg-black/45 text-white hover:bg-black/70 opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <div className="absolute bottom-3 right-3 z-20 flex items-center gap-1.5 bg-black/40 px-2.5 py-1 rounded-full backdrop-blur-xs">
            {displaySlides.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  pauseTemporarily();
                  setActiveIndex(idx);
                }}
                aria-label={`Slide ${idx + 1}`}
                className={`h-1.5 rounded-full transition-all ${
                  idx === safeIndex ? 'w-5 bg-gold-400' : 'w-1.5 bg-white/60 hover:bg-white'
                }`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
};
