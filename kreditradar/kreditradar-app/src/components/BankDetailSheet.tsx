import {
  AlertTriangle,
  Calculator,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  FileText,
  Phone,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { useEffect, useMemo } from 'react';
import type { BankOffer, LoanProduct, LoanType } from '../types.ts';
import {
  canonicalizeLoanCategory,
  getBankProducts,
  getDisplayRateForBank,
  getProductDownPaymentMin,
  getProductIncomeProofRequired,
  getProductMarketType,
} from '../utils/clientStore.ts';
import { formatPercent } from '../utils/finance.ts';
import { openExternalLink } from './VideoCover.tsx';

interface BankDetailSheetProps {
  bank: BankOffer;
  selectedCategory: LoanType | 'Barchasi';
  onClose: () => void;
  onCalculate: (rate: number, bankName: string, loanType: LoanType) => void;
}

function formatRateRange(product: LoanProduct): string {
  if (typeof product.maxRate === 'number' && product.maxRate > product.minRate) {
    return `${formatPercent(product.minRate)} – ${formatPercent(product.maxRate)}`;
  }
  return formatPercent(product.minRate);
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

  const { rate: activeRate, loanType: activeLoanType } = getDisplayRateForBank(
    bank,
    selectedCategory,
  );

  const products = useMemo(() => {
    const list = [...getBankProducts(bank)];
    if (selectedCategory !== 'Barchasi') {
      const target = canonicalizeLoanCategory(selectedCategory);
      list.sort((a, b) => {
        const aMatch = canonicalizeLoanCategory(a.category) === target ? 0 : 1;
        const bMatch = canonicalizeLoanCategory(b.category) === target ? 0 : 1;
        if (aMatch !== bMatch) return aMatch - bMatch;
        return a.minRate - b.minRate;
      });
    }
    return list;
  }, [bank, selectedCategory]);

  const targetCat =
    selectedCategory !== 'Barchasi' ? canonicalizeLoanCategory(selectedCategory) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 backdrop-blur-sm md:items-center md:p-4 animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="sheet-bank-name"
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl md:rounded-2xl animate-sheet-up"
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
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                <span>{bank.orgType}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  {bank.verifiedAt ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      <span className="font-medium text-emerald-700">
                        Tasdiqlangan: {bank.verifiedAt}
                      </span>
                    </>
                  ) : (
                    <>
                      <CalendarClock className="h-3.5 w-3.5 text-slate-400" />
                      <span>Yangilangan: {bank.updatedAt}</span>
                    </>
                  )}
                </span>
              </div>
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
              <p className="text-[11px] font-medium text-slate-500">
                {selectedCategory === 'Barchasi' ? 'Asosiy stavka' : selectedCategory}
              </p>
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

          {/* ALL Active Loan Products with exact conditions & eligibility */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0F172A]">
                Barcha faol kredit mahsulotlari ({products.length})
              </h3>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-[#1E3A8A]" />
                <span>Haqiqiy diapazon va shartlar</span>
              </span>
            </div>

            <div className="space-y-2.5">
              {products.map((product) => {
                const isHighlighted =
                  targetCat !== null && canonicalizeLoanCategory(product.category) === targetCat;
                const dpMin = getProductDownPaymentMin(product);
                const incomeReq = getProductIncomeProofRequired(product);
                const marketType = getProductMarketType(product);
                const isPublicForAll = !incomeReq || /barcha jismoniy/i.test(product.eligibility);

                return (
                  <div
                    key={product.id}
                    className={`rounded-2xl border p-4 transition-colors ${
                      isHighlighted
                        ? 'border-[#1E3A8A]/40 bg-blue-50/40'
                        : 'border-slate-200/80 bg-slate-50/60'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-bold text-[#0F172A]">{product.name}</h4>
                          <span className="rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200">
                            {product.category}
                          </span>
                          {marketType !== 'Barchasi' && (
                            <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-[#1E3A8A]">
                              {marketType}
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                          <span className="font-semibold text-[#0F172A]">
                            {product.maxAmountMln} mln so‘mgacha
                          </span>
                          <span>·</span>
                          <span>{product.maxTermMonths} oygacha</span>
                          <span>·</span>
                          <span>Boshlang‘ich: {dpMin}%</span>
                          <span>·</span>
                          <span className={incomeReq ? 'text-slate-600' : 'font-medium text-emerald-700'}>
                            {incomeReq ? 'Rasmiy daromad bilan' : 'Daromad tasdig‘isiz'}
                          </span>
                          {typeof product.graceMonths === 'number' && product.graceMonths > 0 && (
                            <>
                              <span>·</span>
                              <span>Imtiyozli: {product.graceMonths} oy</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="font-mono text-[15px] font-bold text-[#1E3A8A] tabular-nums">
                          {formatRateRange(product)}
                        </p>
                        <button
                          type="button"
                          onClick={() => onCalculate(product.minRate, `${bank.name} — ${product.name}`, product.category)}
                          className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#0F172A] hover:text-[#1E3A8A] whitespace-nowrap"
                        >
                          <Calculator className="h-3 w-3" />
                          <span>Hisoblash</span>
                        </button>
                      </div>
                    </div>

                    <div
                      className={`mt-2.5 flex items-start gap-2 rounded-xl px-3 py-2 text-xs leading-snug ${
                        isPublicForAll
                          ? 'bg-emerald-50/80 text-emerald-900'
                          : 'bg-white text-slate-700 ring-1 ring-slate-200/70'
                      }`}
                    >
                      <UserCheck
                        className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                          isPublicForAll ? 'text-emerald-600' : 'text-[#1E3A8A]'
                        }`}
                      />
                      <span className="flex-1">
                        <span className="font-semibold">Shart: </span>
                        {product.eligibility}
                        {product.sourceNote && (
                          product.sourceUrl ? (
                            <button
                              type="button"
                              onClick={() => openExternalLink(product.sourceUrl!)}
                              className="ml-1.5 inline-flex items-center gap-0.5 text-[11px] font-medium text-[#1E3A8A] hover:underline"
                            >
                              <span>({product.sourceNote})</span>
                            </button>
                          ) : (
                            <span className="ml-1.5 text-[11px] text-slate-400">
                              ({product.sourceNote})
                            </span>
                          )
                        )}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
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
              <button
                type="button"
                onClick={() => openExternalLink(bank.website)}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#EEF2F6] px-3.5 py-2 font-semibold text-[#0F172A] transition-colors hover:bg-slate-200"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[#1E3A8A]" />
                <span>Rasmiy sayt</span>
              </button>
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
