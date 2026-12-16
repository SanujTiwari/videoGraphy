import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, Phone, Mail, MapPin, MessageCircle, Heart } from 'lucide-react';
import { useStudioSettings } from '../context/useStudioSettings';
import { BrandLogo } from './BrandLogo';
import { SocialPlatformIcon, getPlatformMeta } from './SocialPlatformIcon';
import { apiRequest } from '../api';
import { subscribeLiveSync } from '../utils/liveSync';

export const Footer = () => {
    const studio = useStudioSettings();
    const whatsapp = studio?.whatsapp_number?.replace(/\D/g, '');
    const [socialLinks, setSocialLinks] = useState([]);
    const [hiddenPlatforms, setHiddenPlatforms] = useState([]);

    const fetchSocialLinks = useCallback(async () => {
      try {
        const d = await apiRequest(`/social/links?t=${Date.now()}`, { cache: 'no-store' });
        setSocialLinks(Array.isArray(d?.links) ? d.links : []);
        setHiddenPlatforms(Array.isArray(d?.hiddenPlatforms) ? d.hiddenPlatforms : []);
      } catch {
        // Keep current links on transient failure
      }
    }, []);

    useEffect(() => {
      fetchSocialLinks();
      return subscribeLiveSync('social:updated', fetchSocialLinks);
    }, [fetchSocialLinks]);
    return (
      <footer className="bg-charcoal-900 text-ivory-100 pt-16 pb-8 border-t border-gold-400/30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 sm:gap-12 mb-12">
            
            {/* Brand Info */}
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <BrandLogo size="md" />
                <div className="flex flex-col items-start text-left leading-none">
                  <span className="font-serif text-base font-semibold tracking-wide text-white leading-tight whitespace-nowrap">
                    Anmol
                  </span>
                  <span className="font-serif text-2xl font-bold tracking-tight text-[#fbbf24] leading-none mt-0.5 whitespace-nowrap">
                    Videography
                  </span>
                  <span className="mt-1 text-[9px] tracking-[0.18em] uppercase text-charcoal-400 font-sans leading-none whitespace-nowrap">
                    Wedding Studio &amp; Management
                  </span>
                </div>
              </div>
              <p className="text-charcoal-300 text-sm leading-relaxed">
                Capturing eternal wedding memories with cinematic film craft, grand aerial views, and candid photo storytelling across Jharkhand and India.
              </p>
              
              {/* Dynamic Social Media Links managed from Admin Dashboard */}
              {(() => {
                const activeMap = new Set(socialLinks.map((l) => String(l.platform || '').toLowerCase()));
                const hiddenSet = new Set(hiddenPlatforms.map((p) => String(p || '').toLowerCase()));
                const coreDefaults = ['instagram', 'facebook', 'youtube']
                  .filter((p) => !activeMap.has(p) && !hiddenSet.has(p))
                  .map((p) => ({ id: `unconfigured-${p}`, platform: p, profile_url: null }));
                const displayLinks = [...socialLinks, ...coreDefaults];
                if (displayLinks.length === 0) return null;

                return (
                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    {displayLinks.map((link) => {
                      const meta = getPlatformMeta(link.platform);
                      if (!link.profile_url) {
                        return (
                          <span
                            key={link.id}
                            aria-label={`${meta.name} profile link not set yet`}
                            title={`${meta.name} profile link can be added from Admin Dashboard → Social Media`}
                            className="w-10 h-10 rounded-full bg-charcoal-800/70 border border-gold-400/15 flex items-center justify-center text-charcoal-400 cursor-default opacity-70"
                          >
                            <SocialPlatformIcon platform={link.platform} className="w-5 h-5" />
                          </span>
                        );
                      }
                      return (
                        <a
                          key={link.id}
                          href={link.profile_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={link.label || meta.name}
                          title={link.label || `Visit Anmol VideoGraphy on ${meta.name}`}
                          className={`w-10 h-10 rounded-full bg-charcoal-800 border border-gold-400/20 flex items-center justify-center text-gold-400 hover:text-white ${meta.hoverBg} hover:border-transparent transition-all shadow-sm`}
                        >
                          <SocialPlatformIcon platform={link.platform} className="w-5 h-5" />
                        </a>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            {/* Quick Links */}
            <div className="space-y-4">
              <h4 className="font-serif text-lg font-semibold text-gold-400 border-b border-gold-400/20 pb-2">Quick Navigation</h4>
              <ul className="space-y-2.5 text-sm text-charcoal-300">
                <li><Link to="/" className="hover:text-gold-400 transition-colors">Home Page</Link></li>
                <li><Link to="/about" className="hover:text-gold-400 transition-colors">About Anmol Studio</Link></li>
                <li><Link to="/services" className="hover:text-gold-400 transition-colors">Wedding Services</Link></li>
                <li><Link to="/packages" className="hover:text-gold-400 transition-colors">Our Packages</Link></li>
                <li><Link to="/portfolio" className="hover:text-gold-400 transition-colors">Portfolio & Films</Link></li>
                <li><Link to="/albums" className="hover:text-gold-400 transition-colors">Wedding Albums</Link></li>
                <li><Link to="/track" className="hover:text-gold-400 transition-colors">Track Booking Status</Link></li>
              </ul>
            </div>

            {/* Dedicated Services */}
            <div className="space-y-4">
              <h4 className="font-serif text-lg font-semibold text-gold-400 border-b border-gold-400/20 pb-2">Our Specializations</h4>
              <ul className="space-y-2.5 text-sm text-charcoal-300">
                <li>Cinematic Wedding Films</li>
                <li>Candid Ritual Photography</li>
                <li>Pre-Wedding Storytelling</li>
                <li>4K Aerial Drone Shoots</li>
                <li>Multi-Cam Live Streaming</li>
                <li>Handcrafted Flush Mount Albums</li>
              </ul>
            </div>

            {/* Contact Details */}
            <div className="space-y-4">
              <h4 className="font-serif text-lg font-semibold text-gold-400 border-b border-gold-400/20 pb-2">Studio Contact</h4>
              <div className="space-y-3 text-sm text-charcoal-300">
                {studio?.address && <div className="flex items-start gap-3">
                  <MapPin className="w-5 h-5 text-gold-400 shrink-0 mt-0.5"/>
                  <span>{studio.address}</span>
                </div>}
                {studio?.mobile && <div className="flex items-center gap-3">
                  <Phone className="w-4 h-4 text-gold-400 shrink-0"/>
                  <a href={`tel:${studio.mobile}`} className="hover:text-gold-400 transition-colors">
                    {studio.mobile}
                  </a>
                </div>}
                {studio?.email && <div className="flex items-center gap-3">
                  <Mail className="w-4 h-4 text-gold-400 shrink-0"/>
                  <a href={`mailto:${studio.email}`} className="hover:text-gold-400 transition-colors">
                    {studio.email}
                  </a>
                </div>}
                {whatsapp && <a
                  href={`https://wa.me/${whatsapp}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 mt-2 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-semibold tracking-wider uppercase transition-all shadow-sm"
                >
                  <MessageCircle className="w-4 h-4"/>
                  <span>WhatsApp Direct Chat</span>
                </a>}
              </div>
            </div>

          </div>

          {/* Bottom copyright */}
          <div className="pt-8 border-t border-charcoal-800 text-center text-xs text-charcoal-400 flex flex-col sm:flex-row items-center justify-between gap-4">
            <p>© {new Date().getFullYear()} Anmol VideoGraphy. All Rights Reserved.</p>
            <p className="flex items-center gap-1">
              Crafted with <Heart className="w-3.5 h-3.5 text-red-500 fill-red-500"/> for Eternal Royal Weddings
            </p>
          </div>

        </div>
      </footer>
    );
};
