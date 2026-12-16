import React from 'react';
import { Globe, Share2 } from 'lucide-react';

export const SocialPlatformIcon = ({ platform, className = 'w-4 h-4' }) => {
  const key = String(platform || '').toLowerCase();

  if (key === 'instagram') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
        <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
      </svg>
    );
  }

  if (key === 'facebook') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="currentColor">
        <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
      </svg>
    );
  }

  if (key === 'youtube') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="currentColor">
        <path d="M22.54 6.42a2.78 2.78 0 0 0-1.94-2C18.88 4 12 4 12 4s-6.88 0-8.6.46a2.78 2.78 0 0 0-1.94 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.4 19c1.72.46 8.6.46 8.6.46s6.88 0 8.6-.46a2.78 2.78 0 0 0 1.94-2 29 29 0 0 0 .46-5.25 29 29 0 0 0-.46-5.33z" />
        <polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02" fill="#18181b" />
      </svg>
    );
  }

  if (key === 'x' || key === 'twitter') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="currentColor">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
    );
  }

  if (key === 'website') return <Globe className={className} />;
  return <Share2 className={className} />;
};

export function getPlatformMeta(platform) {
  const key = String(platform || '').toLowerCase();
  if (key === 'instagram') {
    return {
      name: 'Instagram',
      hoverBg: 'hover:bg-gradient-to-tr hover:from-amber-600 hover:via-rose-600 hover:to-purple-600',
      badgeCls: 'bg-rose-50 text-rose-700 border-rose-200',
    };
  }
  if (key === 'youtube') {
    return {
      name: 'YouTube',
      hoverBg: 'hover:bg-[#FF0000]',
      badgeCls: 'bg-red-50 text-red-700 border-red-200',
    };
  }
  if (key === 'facebook') {
    return {
      name: 'Facebook',
      hoverBg: 'hover:bg-[#1877F2]',
      badgeCls: 'bg-blue-50 text-blue-700 border-blue-200',
    };
  }
  return {
    name: key ? key.charAt(0).toUpperCase() + key.slice(1) : 'Social',
    hoverBg: 'hover:bg-gold-600',
    badgeCls: 'bg-gold-50 text-gold-800 border-gold-200',
  };
}
