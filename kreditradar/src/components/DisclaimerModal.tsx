import { useState } from 'react';
import { BrandLogo } from './BrandLogo.tsx';

interface DisclaimerModalProps {
  brandName: string;
  logoUrl?: string;
  onAccept: () => void;
}

export function DisclaimerModal({ brandName, logoUrl, onAccept }: DisclaimerModalProps) {
  const [imgError, setImgError] = useState(false);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="disclaimer-title"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl animate-pop-in">
        <div className="relative h-36 w-full overflow-hidden bg-[#0F172A]">
          {!imgError ? (
            <img
              src="/src/assets/images/fintech_hero_banner_1798143844339.jpg"
              alt="Toshkent moliya markazi"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="h-full w-full object-cover opacity-75"
            />
          ) : (
            <div className="h-full w-full bg-gradient-to-br from-[#0F172A] via-[#1E3A8A] to-[#0B1220]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0F172A] via-[#0F172A]/45 to-transparent" />
          <div className="absolute bottom-4 left-5 right-5 flex items-center gap-3">
            <BrandLogo src={logoUrl} alt={brandName} className="h-11 w-11 rounded-xl ring-2 ring-white/25" />
            <div className="min-w-0">
              <h2 id="disclaimer-title" className="text-lg font-bold tracking-tight text-white">
                {brandName}
              </h2>
              <p className="text-xs text-slate-200">Xolis moliyaviy axborot va himoya platformasi</p>
            </div>
          </div>
        </div>

        <div className="p-6">
          <div className="rounded-xl bg-[#EEF2F6] p-4 text-sm leading-relaxed text-[#0F172A]">
            <p className="font-semibold text-[#1E3A8A]">Diqqat!</p>
            <p className="mt-1.5 text-slate-700">
              KreditRadar bank yoki mikromoliya tashkiloti emas, kredit bermaydi va vositachilik haqi olmaydi.
              Barcha ma’lumotlar faqat axborot va moliyaviy himoya uchun bepul taqdim etiladi.
            </p>
          </div>

          <p className="mt-4 text-xs leading-relaxed text-slate-500">
            Banklar foiz stavkalari o‘zgaruvchan bo‘lishi mumkin. Yakuniy shartnoma imzolashdan oldin tegishli bank
            yoki Markaziy bank rasmiy manbalaridan (cbu.uz) qayta tekshiring.
          </p>

          <button
            type="button"
            onClick={onAccept}
            className="mt-5 flex h-12 w-full items-center justify-center rounded-xl bg-[#0F172A] px-5 text-sm font-semibold text-white transition-all hover:bg-[#1E3A8A] active:scale-[0.99]"
          >
            Tushundim, davom etish
          </button>
        </div>
      </div>
    </div>
  );
}
