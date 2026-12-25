import {
  AlertTriangle,
  Calculator,
  ExternalLink,
  FileText,
  Phone,
  X,
} from 'lucide-react';
import { useEffect } from 'react';
import type { BankOffer, LoanType } from '../types.ts';
import { formatPercent } from '../utils/finance.ts';

interface BankDetailSheetProps {
  bank: BankOffer;
  selectedCategory: LoanType | 'Barchasi';
  onClose: () => void;
  onCalculate: (rate: number, bankName: string, loanType: LoanType) => void;
}

export function BankDetailSheet({
  bank,
  selectedCategory,
  onClose,
  onCalculate,
}: BankDetailSheetProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const activeLoanType: LoanType =
    selectedCategory !== 'Barchasi' && bank.rates[selectedCategory]
      ? selectedCategory
      : bank.categories[0] ?? 'Mikroqarz';

  const activeRate = bank.rates[activeLoanType] ?? bank.minRate;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 backdrop-blur-sm md:items-center md:p-4 animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="sheet-bank-name"
    >
      <div
        className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl md:rounded-2xl animate-sheet-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle on mobile */}
        <div className="mx-auto mt-3 h-1.5 w-10 rounded-full bg-slate-300 md:hidden" />

        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 pb-4 pt-4 md:pt-5">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-sm font-bold text-white shadow-sm"
              style={{ backgroundColor: bank.accentColor }}
            >
              {bank.shortCode}
            </div>
            <div className="min-w-0">
              <h2 id="sheet-bank-name" className="truncate text-lg font-bold text-[#0F172A]">
                {bank.name}
              </h2>
              <p className="text-xs text-slate-500">
                {bank.orgType} · Yangilangan: {bank.updatedAt}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto px-6 py-5 space-y-5">
          <p className="text-sm leading-relaxed text-slate-600">{bank.description}</p>

          {/* Key limits */}
          <div className="grid grid-cols-3 gap-3 rounded-2xl bg-[#EEF2F6] p-4">
            <div>
              <p className="text-[11px] font-medium text-slate-500">Eng past foiz</p>
              <p className="mt-1 font-mono text-lg font-bold text-[#1E3A8A] tabular-nums">
                {formatPercent(activeRate)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-500">Maksimal summa</p>
              <p className="mt-1 font-mono text-lg font-bold text-[#0F172A] tabular-nums">
                {bank.maxAmountMln} mln
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-500">Maksimal muddat</p>
              <p className="mt-1 font-mono text-lg font-bold text-[#0F172A] tabular-nums">
                {bank.maxTermMonths} oy
              </p>
            </div>
          </div>

          {/* Rates per credit type */}
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A]">Kredit turlari bo‘yicha foiz stavkalari</h3>
            <div className="mt-2.5 divide-y divide-slate-100 rounded-2xl bg-slate-50/70 px-4">
              {bank.categories.map((cat) => {
                const rate = bank.rates[cat] ?? bank.minRate;
                return (
                  <div key={cat} className="flex items-center justify-between py-3">
                    <span className="text-sm font-medium text-slate-700">{cat}</span>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                        {formatPercent(rate)} dan
                      </span>
                      <button
                        type="button"
                        onClick={() => onCalculate(rate, bank.name, cat)}
                        className="text-xs font-semibold text-[#1E3A8A] transition-colors hover:text-[#0F172A] whitespace-nowrap"
                      >
                        Hisoblash
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            {bank.graceMonths > 0 && (
              <p className="mt-2 text-xs text-slate-500">
                Imtiyozli davr: {bank.graceMonths} oygacha (dastur turiga bog‘liq).
              </p>
            )}
          </div>

          {/* Required documents */}
          <div>
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-[#1E3A8A]" />
              <h3 className="text-sm font-semibold text-[#0F172A]">Kerakli hujjatlar</h3>
            </div>
            <ul className="mt-2.5 space-y-2 text-sm text-slate-600">
              {bank.documents.map((doc, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1E3A8A]" />
                  <span>{doc}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Extra costs warning */}
          <div className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-950">
            <div className="flex items-center gap-2 font-semibold text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>Qo‘shimcha xarajatlar ogohlantiruv</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-900/90">{bank.extraCostsWarning}</p>
          </div>

          {/* Official contact links */}
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <a
              href={`tel:${bank.phone.replace(/[^\d+]/g, '')}`}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#EEF2F6] px-3.5 py-2 font-semibold text-[#0F172A] transition-colors hover:bg-slate-200"
            >
              <Phone className="h-3.5 w-3.5 text-[#1E3A8A]" />
              <span className="font-mono tabular-nums">{bank.phone}</span>
            </a>
            {bank.website && (
              <a
                href={bank.website}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#EEF2F6] px-3.5 py-2 font-semibold text-[#0F172A] transition-colors hover:bg-slate-200"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[#1E3A8A]" />
                <span>Rasmiy sayt</span>
              </a>
            )}
          </div>
        </div>

        {/* Sticky bottom CTA */}
        <div className="border-t border-slate-100 bg-white px-6 py-4 pb-safe">
          <button
            type="button"
            onClick={() => onCalculate(activeRate, bank.name, activeLoanType)}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-5 text-sm font-semibold text-white transition-all hover:bg-[#1E3A8A] active:scale-[0.99]"
          >
            <Calculator className="h-4 w-4" />
            <span>Shu foizda hisoblash ({formatPercent(activeRate)})</span>
          </button>
        </div>
      </div>
    </div>
  );
}
