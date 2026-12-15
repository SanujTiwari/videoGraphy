import React from 'react';

const SIZES = {
  sm: 'w-11 h-11 sm:w-12 sm:h-12',
  md: 'w-12 h-12 sm:w-16 sm:h-16',
  lg: 'w-20 h-20 sm:w-24 sm:h-24',
};

export const BrandLogo = ({ size = 'md', className = '' }) => {
  const sizeClass = SIZES[size] || SIZES.md;
  return (
    <div
      className={`${sizeClass} rounded-full overflow-hidden flex items-center justify-center shrink-0 shadow-md ring-2 ring-white/90 ${className}`}
    >
      <img
        src="/logo.jpg"
        alt="Anmol Videography"
        className="w-full h-full object-cover scale-[1.06] rounded-full"
        loading="eager"
      />
    </div>
  );
};
