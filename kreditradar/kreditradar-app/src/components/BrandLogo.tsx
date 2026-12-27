import { useState } from 'react';
import { DEFAULT_LOGO_URL } from '../types.ts';

interface BrandLogoProps {
  src?: string;
  alt: string;
  fallbackText?: string;
  className?: string;
}

export function BrandLogo({
  src,
  alt,
  fallbackText = 'KR',
  className = 'h-9 w-9 rounded-xl',
}: BrandLogoProps) {
  const [failed, setFailed] = useState(false);
  const logoSrc = src || DEFAULT_LOGO_URL;
  const isDefaultLogo = logoSrc === DEFAULT_LOGO_URL;

  if (!logoSrc || failed) {
    return (
      <span
        className={`flex shrink-0 items-center justify-center bg-[#0F172A] font-mono text-xs font-bold tracking-wider text-white shadow-sm ${className}`}
      >
        {fallbackText}
      </span>
    );
  }

  return (
    <span
      className={`relative block shrink-0 overflow-hidden bg-[#1D4ED8] shadow-sm ${className}`}
    >
      <img
        src={logoSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`h-full w-full object-cover ${isDefaultLogo ? 'scale-[1.28]' : ''}`}
      />
    </span>
  );
}
