import { ArrowUpDown, ChevronRight, Search, SlidersHorizontal } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import type { AdBanner, BankOffer, LoanProduct, LoanType, NavTab } from '../types.ts';
import {
  canonicalizeLoanCategory,
  getAvailableLoanCategories,
  getBankProducts,
  getProductDownPaymentMin,
  getProductIncomeProofRequired,
  isEducationalCategory,
} from '../utils/clientStore.ts';
import { formatPercent } from '../utils/finance.ts';
import { AdBannerCard, isBannerActive } from './AdBannerCard.tsx';
import { BankDetailSheet } from './BankDetailSheet.tsx';

type DownPaymentFilter = 'all' | '0-20' | '25-30' | '30+';
type IncomeProofFilter = 'all' | 'no-proof' | 'proof';

const DOWN_PAYMENT_OPTIONS: Array<{ id: DownPaymentFilter; label: string }> = [
  { id: 'all', label: 'Barchasi' },
  { id: '0-20', label: '0%–20%' },
  { id: '25-30', label: '25%–30%' },
  { id: '30+', label: '30%+' },
];

const INCOME_PROOF_OPTIONS: Array<{ id: IncomeProofFilter; label: string }> = [
  { id: 'all', label: 'Barchasi' },
  { id: 'no-proof', label: 'Daromad tasdig‘isiz' },
  { id: 'proof', label: 'Rasmiy daromad bilan' },
];

function categorySupportsDownPayment(category: 'Barchasi' | LoanType): boolean {
  if (category === 'Barchasi') return false;
  const lower = category.trim().toLowerCase().replace(/[‘’`]/g, "'");
  return (
    lower === 'avtokredit' ||
    lower === 'ipoteka' ||
    lower === 'ipoteka (birlamchi)' ||
    lower === 'ipoteka (ikkilamchi)'
  );
}

function matchesDownPayment(product: LoanProduct, filter: DownPaymentFilter): boolean {
  if (filter === 'all') return true;
  const dp = getProductDownPaymentMin(product);
  if (filter === '0-20') return dp >= 0 && dp <= 20;
  if (filter === '25-30') return dp >= 25 && dp <= 30;
  return dp >= 30;
}

function matchesIncomeProof(product: LoanProduct, filter: IncomeProofFilter): boolean {
  if (filter === 'all') return true;
  const req = getProductIncomeProofRequired(product);
  return filter === 'proof' ? req : !req;
}

function pickDisplayProduct(
  matchingProducts: LoanProduct[],
  selectedCategory: 'Barchasi' | LoanType,
): LoanProduct {
  if (selectedCategory !== 'Barchasi') {
    return [...matchingProducts].sort((a, b) => a.minRate - b.minRate)[0];
  }
  const priorityOrder: LoanType[] = ['Mikroqarz', 'Onlayn mikroqarz', "Iste'mol krediti"];
  for (const lt of priorityOrder) {
    const found = matchingProducts
      .filter((p) => canonicalizeLoanCategory(p.category) === lt && p.minRate > 0)
      .sort((a, b) => a.minRate - b.minRate);
    if (found.length > 0) return found[0];
  }
  const nonEdu = matchingProducts
    .filter(
      (p) =>
        p.minRate > 0 &&
        !isEducationalCategory(p.category) &&
        canonicalizeLoanCategory(p.category) !== 'Tadbirkorlik',
    )
    .sort((a, b) => a.minRate - b.minRate);
  if (nonEdu.length > 0) return nonEdu[0];
  return [...matchingProducts].sort((a, b) => a.minRate - b.minRate)[0];
}

interface BanksTabProps {
  banks: BankOffer[];
  banners: AdBanner[];
  policyRate: number;
  onNavigate: (tab: NavTab) => void;
  onCalculateWithRate: (rate: number, bankName: string, loanType: LoanType) => void;
}

export function BanksTab({
  banks,
  banners,
  policyRate,
  onNavigate,
  onCalculateWithRate,
}: BanksTabProps) {
  const [selectedCategory, setSelectedCategory] = useState<'Barchasi' | LoanType>('Barchasi');
  const [downPaymentFilter, setDownPaymentFilter] = useState<DownPaymentFilter>('all');
  const [incomeProofFilter, setIncomeProofFilter] = useState<IncomeProofFilter>('all');
  const [search, setSearch] = useState('');
  const [activeBank, setActiveBank] = useState<BankOffer | null>(null);

  const dynamicCategories = useMemo<Array<'Barchasi' | LoanType>>(() => {
    return ['Barchasi', ...getAvailableLoanCategories(banks)];
  }, [banks]);

  const showDownPaymentFilter = categorySupportsDownPayment(selectedCategory);

  // Reset down payment filter whenever switching to a category that does not require a down payment
  useEffect(() => {
    if (!showDownPaymentFilter && downPaymentFilter !== 'all') {
      setDownPaymentFilter('all');
    }
  }, [showDownPaymentFilter, downPaymentFilter]);

  // Reset filter gracefully if a custom category disappears after an update
  useEffect(() => {
    if (selectedCategory !== 'Barchasi' && !dynamicCategories.includes(selectedCategory)) {
      setSelectedCategory('Barchasi');
    }
  }, [dynamicCategories, selectedCategory]);

  const activeBanners = useMemo(() => banners.filter(isBannerActive), [banners]);
  const topBanner = activeBanners[0];
  const inlineBanners = activeBanners.slice(1);

  const { filteredBanks, totalMatchingTariffs } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const targetCat =
      selectedCategory !== 'Barchasi' ? canonicalizeLoanCategory(selectedCategory) : null;

    let tariffsSum = 0;
    const rows = banks
      .map((bank) => {
        const allProducts = getBankProducts(bank);
        const matchBankName =
          q.length > 0 &&
          (bank.name.toLowerCase().includes(q) || bank.shortCode.toLowerCase().includes(q));

        const matchingProducts = allProducts.filter((p) => {
          if (targetCat && canonicalizeLoanCategory(p.category) !== targetCat) return false;
          if (!matchesDownPayment(p, downPaymentFilter)) return false;
          if (!matchesIncomeProof(p, incomeProofFilter)) return false;
          if (q && !matchBankName) {
            const hit =
              p.name.toLowerCase().includes(q) ||
              p.category.toLowerCase().includes(q) ||
              p.eligibility.toLowerCase().includes(q);
            if (!hit) return false;
          }
          return true;
        });

        if (matchingProducts.length === 0) return null;

        tariffsSum += matchingProducts.length;
        const primary = pickDisplayProduct(matchingProducts, selectedCategory);
        return {
          bank,
          displayRate: primary.minRate,
          displayMaxRate: primary.maxRate,
          displayLoanType: primary.category,
          productCount: matchingProducts.length,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .sort((a, b) => a.displayRate - b.displayRate);

    return { filteredBanks: rows, totalMatchingTariffs: tariffsSum };
  }, [banks, search, selectedCategory, downPaymentFilter, incomeProofFilter]);

  const lowestRate = filteredBanks[0]?.displayRate ?? 0;
  const hasActiveFilters =
    search.trim().length > 0 ||
    selectedCategory !== 'Barchasi' ||
    downPaymentFilter !== 'all' ||
    incomeProofFilter !== 'all';

  return (
    <div className="space-y-5">
      {/* Top Featured Banner */}
      {topBanner && (
        <AdBannerCard
          banner={topBanner}
          metaLine={`Markaziy bank asosiy stavkasi: ${formatPercent(policyRate)} · Jami ${banks.length} ta tashkilot`}
          onNavigate={onNavigate}
        />
      )}

      {/* Search + Dynamic Category Filter Bar + Smart Aggregator Filters */}
      <section className="space-y-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1 max-w-lg">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Bank, kredit nomi yoki turini qidirish (masalan, NBU, quyosh, overdraft)..."
              className="h-12 w-full rounded-xl bg-white pl-10 pr-4 text-sm text-[#0F172A] shadow-sm outline-none ring-1 ring-slate-200/80 transition-all placeholder:text-slate-400 focus:ring-2 focus:ring-[#1E3A8A]"
            />
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500">
            <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-[#1E3A8A]" />
            <span>
              <strong className="font-semibold text-[#0F172A]">
                {filteredBanks.length} ta bankdan {totalMatchingTariffs} ta kredit taklifi
              </strong>
              {lowestRate > 0 ? ` · ${formatPercent(lowestRate)} dan` : ''}
            </span>
          </div>
        </div>

        {/* Dynamic interactive segmented category filter buttons */}
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
          {dynamicCategories.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[42px] shrink-0 rounded-xl px-4 text-sm font-semibold transition-all whitespace-nowrap ${
                  active
                    ? 'bg-[#0F172A] text-white shadow-sm'
                    : 'bg-white text-slate-600 shadow-sm hover:bg-slate-50 hover:text-[#0F172A]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        {/* Compact Smart Aggregator Filters */}
        <div className="rounded-2xl bg-white/95 px-3 py-2.5 shadow-sm ring-1 ring-slate-200/70 space-y-2">
          {/* Rasmiy daromad — compact single-row layout */}
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
            <span className="mr-1 shrink-0 text-[11px] font-semibold text-slate-500 whitespace-nowrap">
              Rasmiy daromad:
            </span>
            {INCOME_PROOF_OPTIONS.map((opt) => {
              const active = incomeProofFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setIncomeProofFilter(opt.id)}
                  className={`h-8 shrink-0 rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#047857] text-white shadow-sm'
                      : 'bg-[#EEF2F6] text-slate-600 hover:bg-slate-200 hover:text-[#0F172A]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setSelectedCategory('Barchasi');
                  setDownPaymentFilter('all');
                  setIncomeProofFilter('all');
                }}
                className="ml-auto h-8 shrink-0 rounded-lg px-2.5 text-xs font-semibold text-[#1E3A8A] hover:bg-blue-50 whitespace-nowrap"
              >
                Tozalash
              </button>
            )}
          </div>

          {/* Dastlabki to'lov — shown ONLY for Avtokredit & Ipoteka categories */}
          {showDownPaymentFilter && (
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-t border-slate-100 pt-2">
              <span className="mr-1 shrink-0 text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                Dastlabki to‘lov:
              </span>
              {DOWN_PAYMENT_OPTIONS.map((opt) => {
                const active = downPaymentFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDownPaymentFilter(opt.id)}
                    className={`h-8 shrink-0 rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#1E3A8A] text-white shadow-sm'
                        : 'bg-[#EEF2F6] text-slate-600 hover:bg-slate-200 hover:text-[#0F172A]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Banks Grid with inline ad banners distributed nicely */}
      {filteredBanks.length === 0 ? (
        <div className="kr-card p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF2F6] text-slate-500">
            <SlidersHorizontal className="h-6 w-6" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-[#0F172A]">Hech qanday kredit taklifi topilmadi</h3>
          <p className="mt-1 text-sm text-slate-500">
            Qidiruv so‘zini yoki dastlabki to‘lov / rasmiy daromad filtrlarini o‘zgartiring.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setSelectedCategory('Barchasi');
              setDownPaymentFilter('all');
              setIncomeProofFilter('all');
            }}
            className="mt-4 inline-flex h-10 items-center justify-center rounded-xl bg-[#0F172A] px-4 text-xs font-semibold text-white"
          >
            Filtrni tozalash
          </button>
        </div>
      ) : (
        <section className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
          {filteredBanks.map(({ bank, displayRate, displayMaxRate, displayLoanType, productCount }, index) => {
            const inlineSlotIndex =
              (index + 1) % 6 === 0 ? Math.floor((index + 1) / 6) - 1 : -1;
            const slotBanner =
              inlineSlotIndex >= 0 && inlineBanners[inlineSlotIndex]
                ? inlineBanners[inlineSlotIndex]
                : null;
            const hasRange =
              typeof displayMaxRate === 'number' && displayMaxRate > displayRate;

            return (
              <Fragment key={bank.id}>
                <button
                  type="button"
                  onClick={() => setActiveBank(bank)}
                  className="kr-card kr-card-hover flex w-full flex-col justify-between p-4 text-left"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xs font-bold tracking-wide text-white"
                        style={{ backgroundColor: bank.accentColor }}
                      >
                        {bank.shortCode}
                      </div>
                      <div className="min-w-0">
                        <h2 className="truncate text-[15px] font-bold text-[#0F172A]">{bank.name}</h2>
                        <p className="truncate text-xs text-slate-500">
                          #{index + 1} · {productCount} ta dastur · {bank.maxTermMonths} oygacha
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono text-lg font-bold leading-none text-[#1E3A8A] tabular-nums">
                        {formatPercent(displayRate)}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {hasRange
                          ? `${formatPercent(displayMaxRate)} gacha`
                          : selectedCategory === 'Barchasi'
                            ? `${displayLoanType} dan`
                            : 'yillik dan'}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
                    <span className="truncate">
                      {bank.categories.slice(0, 2).join(' · ')}
                      {bank.categories.length > 2 ? ` +${bank.categories.length - 2}` : ''}
                    </span>
                    <span className="ml-2 inline-flex shrink-0 items-center gap-0.5 font-semibold text-[#0F172A]">
                      <span>{bank.maxAmountMln} mln</span>
                      <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                    </span>
                  </div>
                </button>

                {slotBanner && (
                  <div className="col-span-full py-1">
                    <AdBannerCard banner={slotBanner} compact onNavigate={onNavigate} />
                  </div>
                )}
              </Fragment>
            );
          })}
        </section>
      )}

      {activeBank && (
        <BankDetailSheet
          bank={activeBank}
          selectedCategory={selectedCategory}
          onClose={() => setActiveBank(null)}
          onCalculate={(rate, bankName, loanType) => {
            setActiveBank(null);
            onCalculateWithRate(rate, bankName, loanType);
          }}
        />
      )}
    </div>
  );
}
