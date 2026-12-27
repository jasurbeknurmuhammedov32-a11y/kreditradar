import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import type { AdBanner, NavTab } from '../types.ts';
import { formatPercent } from '../utils/finance.ts';

interface AdBannerCardProps {
  banner: AdBanner;
  metaLine?: string;
  policyRate?: number;
  compact?: boolean;
  onNavigate?: (tab: NavTab) => void;
}

export function isBannerActive(banner: AdBanner): boolean {
  if (!banner.enabled) return false;
  if (!banner.expiresAt) return true;
  const today = new Date().toISOString().slice(0, 10);
  return banner.expiresAt >= today;
}

export function AdBannerCard({
  banner,
  metaLine,
  policyRate,
  compact = false,
  onNavigate,
}: AdBannerCardProps) {
  const [imgErr, setImgErr] = useState(false);

  const handleAction = () => {
    if (banner.ctaUrl.startsWith('internal:') && onNavigate) {
      const target = banner.ctaUrl.replace('internal:', '') as NavTab;
      onNavigate(target);
      return;
    }
    if (/^https?:\/\//i.test(banner.ctaUrl)) {
      const link = document.createElement('a');
      link.href = banner.ctaUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
    }
  };

  if (compact) {
    return (
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#0F172A] via-[#172554] to-[#1E3A8A] p-4 text-white shadow-sm md:p-5">
        {banner.imageUrl && !imgErr && (
          <img
            src={banner.imageUrl}
            alt={banner.title}
            referrerPolicy="no-referrer"
            onError={() => setImgErr(true)}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-22"
          />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0F172A]/95 via-[#0F172A]/80 to-[#1E3A8A]/65" />
        <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 max-w-xl">
            <h3 className="text-base font-bold leading-snug text-white">{banner.title}</h3>
            {banner.subtitle && (
              <p className="mt-1 text-xs leading-relaxed text-slate-200">{banner.subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={handleAction}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 self-start rounded-xl bg-white px-4 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-blue-50 active:scale-[0.98] sm:self-center whitespace-nowrap"
          >
            <span>{banner.ctaLabel || 'Batafsil'}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <section className="relative overflow-hidden rounded-2xl bg-[#0F172A] p-5 text-white shadow-sm md:p-6">
      {banner.imageUrl && !imgErr ? (
        <img
          src={banner.imageUrl}
          alt={banner.title}
          referrerPolicy="no-referrer"
          onError={() => setImgErr(true)}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-28"
        />
      ) : (
        <img
          src="/src/assets/images/fintech_hero_banner_1798143844339.jpg"
          alt="O‘zbekiston moliyaviy tahlili"
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-22"
        />
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0F172A] via-[#0F172A]/90 to-[#1E3A8A]/70" />
      <div className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="max-w-xl">
          {(metaLine || typeof policyRate === 'number') && (
            <p className="text-xs font-medium text-blue-200">
              {metaLine ?? `Markaziy bank asosiy stavkasi: ${formatPercent(policyRate ?? 0)}`}
            </p>
          )}
          <h1 className="mt-1.5 text-xl font-bold tracking-tight text-white text-balance md:text-2xl">
            {banner.title}
          </h1>
          {banner.subtitle && (
            <p className="mt-1.5 text-sm leading-relaxed text-slate-300">{banner.subtitle}</p>
          )}
        </div>
        <button
          type="button"
          onClick={handleAction}
          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 self-start rounded-xl bg-white px-5 text-sm font-semibold text-[#0F172A] transition-colors hover:bg-blue-50 active:scale-[0.98] md:self-center whitespace-nowrap"
        >
          <span>{banner.ctaLabel || 'Batafsil'}</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}
