import { AlertTriangle, BarChart3, KeyRound, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CoverTemplateId } from '../types.ts';

export interface VideoCoverTemplateMeta {
  id: CoverTemplateId;
  label: string;
  subtitle: string;
  bgClass: string;
  accentClass: string;
  ringClass: string;
  Icon: typeof ShieldCheck;
}

export const VIDEO_COVER_TEMPLATES: VideoCoverTemplateMeta[] = [
  {
    id: 'protection',
    label: 'Huquqiy himoya',
    subtitle: 'Qonun, ariza va iste’molchi huquqi',
    bgClass: 'from-[#0B1220] via-[#0F2447] to-[#1E3A8A]',
    accentClass: 'bg-blue-400/20 text-blue-200 ring-blue-300/35',
    ringClass: 'border-blue-300/20',
    Icon: ShieldCheck,
  },
  {
    id: 'secrets',
    label: 'Kredit sirlari',
    subtitle: 'Foiz, nasiya va tejash usullari',
    bgClass: 'from-[#052E22] via-[#064E3B] to-[#047857]',
    accentClass: 'bg-emerald-300/20 text-emerald-100 ring-emerald-200/35',
    ringClass: 'border-emerald-200/20',
    Icon: KeyRound,
  },
  {
    id: 'analysis',
    label: 'Bank tahlili',
    subtitle: 'Bozor, reyting va raqamlar sharhi',
    bgClass: 'from-[#1E103B] via-[#311B69] to-[#5B21B6]',
    accentClass: 'bg-violet-300/20 text-violet-100 ring-violet-200/35',
    ringClass: 'border-violet-200/20',
    Icon: BarChart3,
  },
  {
    id: 'warning',
    label: 'Muhim ogohlantirish',
    subtitle: 'Xavf, firibgarlik va jarimalar',
    bgClass: 'from-[#2A0810] via-[#5C1119] to-[#991B1B]',
    accentClass: 'bg-amber-300/25 text-amber-100 ring-amber-200/40',
    ringClass: 'border-amber-200/20',
    Icon: AlertTriangle,
  },
];

export function getCoverTemplateMeta(id?: CoverTemplateId): VideoCoverTemplateMeta {
  return VIDEO_COVER_TEMPLATES.find((t) => t.id === id) ?? VIDEO_COVER_TEMPLATES[0];
}

export function extractYouTubeId(url?: string): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id && /^[A-Za-z0-9_-]{6,15}$/.test(id) ? id : null;
    }
    if (host.endsWith('youtube.com')) {
      const v = parsed.searchParams.get('v');
      if (v && /^[A-Za-z0-9_-]{6,15}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      const markerIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live' || p === 'v');
      if (markerIdx !== -1 && parts[markerIdx + 1] && /^[A-Za-z0-9_-]{6,15}$/.test(parts[markerIdx + 1])) {
        return parts[markerIdx + 1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function getYouTubeThumbnail(url?: string): string | null {
  const id = extractYouTubeId(url);
  return id ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : null;
}

export function openExternalLink(url: string): void {
  const safe = url.trim();
  if (!/^https?:\/\//i.test(safe)) return;
  const tg = (
    window as unknown as {
      Telegram?: { WebApp?: { openLink?: (href: string) => void } };
    }
  ).Telegram?.WebApp;
  if (tg && typeof tg.openLink === 'function') {
    tg.openLink(safe);
    return;
  }
  window.open(safe, '_blank', 'noopener,noreferrer');
}

interface VideoCoverProps {
  title: string;
  videoUrl?: string;
  thumbnailUrl?: string;
  coverTemplate?: CoverTemplateId;
  topic?: string;
  compact?: boolean;
}

export function VideoCover({
  title,
  videoUrl,
  thumbnailUrl,
  coverTemplate,
  topic,
  compact = false,
}: VideoCoverProps) {
  const ytThumb = getYouTubeThumbnail(videoUrl);
  const customThumb =
    thumbnailUrl &&
    (thumbnailUrl.startsWith('https://') ||
      thumbnailUrl.startsWith('http://') ||
      thumbnailUrl.startsWith('data:image/'))
      ? thumbnailUrl
      : null;

  const resolvedImg = customThumb || ytThumb;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedImg]);

  if (resolvedImg && !imgFailed) {
    return (
      <img
        src={resolvedImg}
        alt={title}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="h-full w-full object-cover"
      />
    );
  }

  const meta = getCoverTemplateMeta(coverTemplate);
  const Icon = meta.Icon;

  return (
    <div
      className={`relative flex h-full w-full flex-col justify-between overflow-hidden bg-gradient-to-br ${meta.bgClass} ${compact ? 'p-3' : 'p-4'} text-white`}
    >
      {/* Decorative concentric rings */}
      <div
        className={`pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full border ${meta.ringClass}`}
      />
      <div
        className={`pointer-events-none absolute -right-4 -top-4 h-24 w-24 rounded-full border ${meta.ringClass}`}
      />

      <div className="relative z-10 flex items-center gap-2">
        <span
          className={`inline-flex items-center justify-center rounded-lg ring-1 ${meta.accentClass} ${compact ? 'h-7 w-7' : 'h-8 w-8'}`}
        >
          <Icon className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
        </span>
        <span className="truncate text-[10px] font-bold uppercase tracking-wider text-white/85">
          {meta.label}
        </span>
      </div>

      <div className="relative z-10 min-w-0 pr-6">
        <p className={`line-clamp-2 font-extrabold leading-snug text-white ${compact ? 'text-xs' : 'text-sm'}`}>
          {title}
        </p>
        {!compact && topic && (
          <p className="mt-1 truncate text-[11px] font-medium text-white/70">{topic}</p>
        )}
      </div>
    </div>
  );
}
