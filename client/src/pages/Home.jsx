import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, Play, CheckCircle, ChevronRight, HelpCircle, ArrowRight, Calendar } from 'lucide-react';
import { PackageGrid } from '../components/PackageCard';
import { ServiceCard } from '../components/ServiceCard';
import { LightboxModal } from '../components/LightboxModal';
import { HeroSlider } from '../components/HeroSlider';
import { FeedbackSection } from '../components/FeedbackSection';
import { AlbumsSection } from '../components/AlbumsSection';
import { useBooking } from '../context/BookingContext';
import { apiRequest, SERVER_URL } from '../api';
import { subscribeLiveSync } from '../utils/liveSync';

export const Home = () => {
  const { openWizard } = useBooking();
  const [packages, setPackages] = useState([]);
  const [services, setServices] = useState([]);
  const [activeLightboxItem, setActiveLightboxItem] = useState(null);
  const [latestGalleryItem, setLatestGalleryItem] = useState(null);
  const [galleryLoading, setGalleryLoading] = useState(true);

  const fetchLatestGallery = useCallback(async () => {
    try {
      const d = await apiRequest(`/gallery?t=${Date.now()}`, { cache: 'no-store' });
      const first = (d.photos || [])[0];
      if (first) {
        setLatestGalleryItem({
          id: first.id,
          title: first.title,
          category: first.category,
          description: first.description || '',
          published_at: first.published_at || first.created_at || '',
          media_type: first.media_type === 'video' ? 'video' : 'photo',
          url: first.image_url?.startsWith('http') ? first.image_url : SERVER_URL + first.image_url,
        });
      } else {
        setLatestGalleryItem(null);
      }
    } catch (err) {
      console.error('Could not load gallery:', err.message);
    } finally {
      setGalleryLoading(false);
    }
  }, []);

  useEffect(() => {
    apiRequest('/packages').then((d) => setPackages(d.packages || [])).catch(() => {});
    apiRequest('/services').then((d) => setServices(d.services || [])).catch(() => {});
    fetchLatestGallery();
    return subscribeLiveSync('gallery:updated', fetchLatestGallery);
  }, [fetchLatestGallery]);

  return (
    <div className="space-y-24 pb-16">

      {/* 1. HERO SECTION */}
      <section className="relative min-h-[92vh] flex items-center justify-start overflow-hidden text-white">
        <div className="absolute inset-0 z-0">
          <img
            src="https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=2000&q=90"
            alt="Wedding Cinematography"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-charcoal-950/90 via-charcoal-900/75 to-charcoal-900/50"></div>
        </div>

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full space-y-6 pt-16 sm:pt-24 pb-12">
          <h1 className="font-serif text-4xl sm:text-6xl md:text-7xl max-w-4xl font-normal leading-[1.1] text-white">
            Capturing Eternal Memories with{' '}
            <span className="gold-gradient-text italic font-serif">Cinematic Elegance</span>
          </h1>

          <p className="max-w-xl text-white/90 text-sm sm:text-base leading-relaxed font-light">
            From grand royal Baraats to intimate pre-wedding films, we craft timeless visual masterpieces tailored to your wedding story.
          </p>

          <div className="flex flex-col sm:flex-row items-center gap-4 pt-4">
            <button
              type="button"
              onClick={() => openWizard()}
              className="w-full sm:w-auto gold-gradient-bg text-white font-bold text-xs sm:text-sm tracking-wider uppercase px-8 py-4 rounded-full transition-all shadow-gold-glow flex items-center justify-center gap-2.5 hover:scale-105 active:scale-95"
            >
              <Sparkles className="w-4 h-4 fill-white" />
              <span>Book Your Event Now</span>
            </button>

            <Link
              to="/packages"
              className="w-full sm:w-auto bg-white/10 backdrop-blur-md hover:bg-white/20 border border-white/30 text-white font-semibold text-xs sm:text-sm tracking-wider uppercase px-8 py-4 rounded-full transition-all flex items-center justify-center gap-2 hover:scale-105"
            >
              <span>Explore Packages</span>
              <ChevronRight className="w-4 h-4" />
            </Link>

            <Link
              to="/gallery"
              className="w-full sm:w-auto bg-white/5 hover:bg-white/15 text-gold-200 hover:text-white border border-gold-400/20 font-semibold text-xs sm:text-sm tracking-wider uppercase px-6 py-4 rounded-full transition-all flex items-center justify-center gap-2"
            >
              <span>View Gallery</span>
            </Link>
          </div>
        </div>
      </section>

      {/* 2. GALLERY - ONLY LATEST ONE ITEM + EXPLORE MORE */}
      <section id="gallery" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 scroll-mt-24">
        <div className="text-center max-w-2xl mx-auto space-y-3 mb-12">
          <span className="text-xs font-bold uppercase tracking-widest text-gold-600 gold-gradient-text">Visual Masterpieces</span>
          <h2 className="font-serif text-3xl sm:text-4xl font-bold text-charcoal-900">Featured Wedding Gallery</h2>
          <p className="text-xs sm:text-sm text-charcoal-600">Click the photo or video below to view in full quality.</p>
        </div>

        {galleryLoading ? (
          <div className="max-w-[300px] sm:max-w-[320px] mx-auto h-80 rounded-3xl bg-gold-100/50 animate-pulse" />
        ) : latestGalleryItem ? (
          <div className="max-w-[300px] sm:max-w-[320px] mx-auto">
            <div
              onClick={() => setActiveLightboxItem(latestGalleryItem)}
              className="group cursor-pointer relative h-80 rounded-3xl overflow-hidden shadow-md hover:shadow-2xl transition-all duration-500"
            >
              {latestGalleryItem.media_type === 'video' ? (
                <video
                  src={latestGalleryItem.url}
                  muted
                  playsInline
                  preload="metadata"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                />
              ) : (
                <img
                  src={latestGalleryItem.url}
                  alt={latestGalleryItem.title}
                  className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-charcoal-900/90 via-charcoal-900/30 to-transparent opacity-80 group-hover:opacity-95 transition-opacity"></div>

              <div className="absolute inset-0 p-6 flex flex-col justify-between text-white">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-widest gold-gradient-bg px-3 py-1 rounded-full w-max shadow-md">
                    {latestGalleryItem.category}
                  </span>
                  {latestGalleryItem.media_type === 'video' && (
                    <span className="w-9 h-9 rounded-full bg-white/20 backdrop-blur-md border border-white/30 flex items-center justify-center">
                      <Play className="w-4 h-4 fill-white text-white" />
                    </span>
                  )}
                </div>
                <div>
                  {latestGalleryItem.published_at && (
                    <p className="text-[11px] text-gold-300 font-semibold flex items-center gap-1 mb-1">
                      <Calendar className="w-3 h-3" /> {String(latestGalleryItem.published_at).slice(0, 10)}
                    </p>
                  )}
                  <h4 className="font-serif text-lg font-bold group-hover:text-gold-300 transition-colors">{latestGalleryItem.title}</h4>
                  {latestGalleryItem.description && (
                    <p className="text-xs opacity-80 mt-1 line-clamp-2">{latestGalleryItem.description}</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-center text-sm text-charcoal-500">Our gallery will appear here once photos are added.</p>
        )}

        <div className="mt-10 text-center">
          <Link
            to="/gallery"
            className="inline-flex items-center gap-2 px-8 py-3.5 rounded-full border border-gold-400 text-charcoal-900 hover:text-white hover:gold-gradient-bg font-semibold text-xs tracking-wider uppercase transition-all shadow-sm"
          >
            <span>Explore More</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>

      {/* 3. FEATURED WEDDING ALBUMS (ONLY LATEST ONE ALBUM + EXPLORE MORE) */}
      <AlbumsSection compactHeading limit={1} />

      {/* 4. POPULAR PACKAGES SHOWCASE */}
      <section id="packages" className="scroll-animate max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto space-y-3 mb-12">
          <span className="text-xs font-bold uppercase tracking-widest text-gold-600 gold-gradient-text">Transparent Pricing</span>
          <h2 className="font-serif text-3xl sm:text-4xl font-bold text-charcoal-900">Popular Wedding Packages</h2>
          <p className="text-xs sm:text-sm text-charcoal-600">Choose from our Silver, Gold or Diamond packages and customize freely.</p>
        </div>

        <PackageGrid packages={packages.slice(0, 3)} />
      </section>

      {/* 5. SERVICES OVERVIEW */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto space-y-3 mb-12">
          <span className="text-xs font-bold uppercase tracking-widest text-gold-600 gold-gradient-text">Full Spectrum Coverage</span>
          <h2 className="font-serif text-3xl sm:text-4xl font-bold text-charcoal-900">Dedicated Photography &amp; Video Services</h2>
          <p className="text-xs sm:text-sm text-charcoal-600">From 4K drones to multi-cam live coverage and handcrafted wedding albums.</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
          {services.slice(0, 6).map((srv) => (
            <ServiceCard
              key={srv.id}
              id={srv.id}
              title={srv.title}
              category={srv.category}
              description={srv.description}
              starting_price={srv.starting_price}
              duration_hours={srv.duration_hours}
              image_url={srv.image_url}
              features={srv.features || []}
            />
          ))}
        </div>
      </section>

      {/* 6. WHY CHOOSE ANMOL VIDEOGRAPHY & HERO SLIDER */}
      <section className="scroll-animate bg-charcoal-900 text-white py-20 rounded-3xl max-w-7xl mx-auto px-6 sm:px-12 border border-gold-400/30 shadow-2xl">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          <div className="space-y-6">
            <span className="text-xs font-bold uppercase tracking-widest text-gold-400">Why Anmol VideoGraphy</span>
            <h2 className="font-serif text-3xl sm:text-4xl font-bold leading-tight">
              Uncompromising Quality for Your <span className="gold-gradient-text">Once-in-a-Lifetime</span> Wedding
            </h2>
            <p className="text-xs sm:text-sm text-charcoal-300 leading-relaxed">
              We combine state-of-the-art cinema gear with deep cultural understanding to capture every emotion, smile, and ritual tear flawlessly.
            </p>

            <div className="space-y-4 pt-2">
              {[
                { title: '4K Cinema Optics & Drones', desc: 'Sony FX3 cinema bodies, prime lenses, and DJI Mavic 3 Cine drones.' },
                { title: 'Instant Booking Updates', desc: 'Get quick email and WhatsApp confirmation for every wedding inquiry.' },
                { title: 'Clear Package Pricing', desc: 'Honest, transparent pricing with customizable coverage options.' },
                { title: 'Handmade Velvet Flush Albums', desc: 'Archival metallic paper albums designed to last generations.' },
              ].map((item, idx) => (
                <div key={idx} className="flex items-start gap-3">
                  <div className="w-6 h-6 rounded-full gold-gradient-bg flex items-center justify-center text-white shrink-0 mt-0.5">
                    <CheckCircle className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="font-semibold text-sm text-gold-300">{item.title}</h5>
                    <p className="text-xs text-charcoal-400">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <HeroSlider />
        </div>
      </section>

      {/* 7. CLIENT FEEDBACK - ONLY LATEST ONE FEEDBACK + VIEW MORE */}
      <FeedbackSection limit={1} />

      {/* 8. FREQUENTLY ASKED QUESTIONS */}
      <section className="scroll-animate max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center space-y-3 mb-12">
          <span className="text-xs font-bold uppercase tracking-widest text-gold-600 gold-gradient-text">Got Questions?</span>
          <h2 className="font-serif text-3xl sm:text-4xl font-bold text-charcoal-900">Frequently Asked Questions</h2>
        </div>

        <div className="space-y-4">
          {[
            { q: 'How early should we book Anmol VideoGraphy for our wedding?', a: 'We recommend booking 3 to 6 months in advance for auspicious wedding dates to guarantee date availability and crew allocation.' },
            { q: 'What is the required advance deposit to confirm a booking?', a: 'A 30% advance deposit is required to lock your wedding date in our official calendar. The remaining balance is payable on or before event completion.' },
            { q: 'Can we customize our selected package with extra drone or albums?', a: 'Yes! Our booking form allows complete customization with optional add-ons like extra candid photographers, drones, Jimmy Jib cranes, or parent albums.' },
            { q: 'How do we track our booking request after submission?', a: 'You receive a unique Booking Reference Code. You can track live status, payment receipts, and download PDF invoices anytime on our Track Booking page.' },
          ].map((faq, i) => (
            <div key={i} className="bg-white p-6 rounded-2xl border border-gold-200 shadow-sm space-y-2">
              <h4 className="font-serif font-bold text-base text-charcoal-900 flex items-center gap-2">
                <HelpCircle className="w-5 h-5 text-gold-500 shrink-0" /> {faq.q}
              </h4>
              <p className="text-xs text-charcoal-600 leading-relaxed pl-7">{faq.a}</p>
            </div>
          ))}
        </div>
      </section>

      {/* LIGHTBOX MODAL */}
      <LightboxModal item={activeLightboxItem} onClose={() => setActiveLightboxItem(null)} />
    </div>
  );
};
