import { ArrowUpDown, ChevronRight, Search, SlidersHorizontal } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import type { AdBanner, BankOffer, LoanType, NavTab } from '../types.ts';
import {
  bankMatchesCategory,
  getAvailableLoanCategories,
  getBankProducts,
  getDisplayRateForBank,
} from '../utils/clientStore.ts';
import { formatPercent } from '../utils/finance.ts';
import { AdBannerCard, isBannerActive } from './AdBannerCard.tsx';
import { BankDetailSheet } from './BankDetailSheet.tsx';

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
  const [search, setSearch] = useState('');
  const [activeBank, setActiveBank] = useState<BankOffer | null>(null);

  const dynamicCategories = useMemo<Array<'Barchasi' | LoanType>>(() => {
    return ['Barchasi', ...getAvailableLoanCategories(banks)];
  }, [banks]);

  // Reset filter gracefully if a custom category disappears after an update
  useEffect(() => {
    if (selectedCategory !== 'Barchasi' && !dynamicCategories.includes(selectedCategory)) {
      setSelectedCategory('Barchasi');
    }
  }, [dynamicCategories, selectedCategory]);

  const activeBanners = useMemo(() => banners.filter(isBannerActive), [banners]);
  const topBanner = activeBanners[0];
  const inlineBanners = activeBanners.slice(1);

  const filteredBanks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return banks
      .filter((bank) => {
        if (!bankMatchesCategory(bank, selectedCategory)) {
          return false;
        }
        if (q) {
          const products = getBankProducts(bank);
          const matchBank =
            bank.name.toLowerCase().includes(q) || bank.shortCode.toLowerCase().includes(q);
          const matchProduct = products.some(
            (p) =>
              p.name.toLowerCase().includes(q) ||
              p.category.toLowerCase().includes(q) ||
              p.eligibility.toLowerCase().includes(q),
          );
          if (!matchBank && !matchProduct) return false;
        }
        return true;
      })
      .map((bank) => {
        const { rate, maxRate, loanType } = getDisplayRateForBank(bank, selectedCategory);
        const productCount = getBankProducts(bank).length;
        return { bank, displayRate: rate, displayMaxRate: maxRate, displayLoanType: loanType, productCount };
      })
      .sort((a, b) => a.displayRate - b.displayRate);
  }, [banks, search, selectedCategory]);

  const lowestRate = filteredBanks[0]?.displayRate ?? 0;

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

      {/* Search + Dynamic Category Filter Bar */}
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
            <ArrowUpDown className="h-3.5 w-3.5 text-[#1E3A8A]" />
            <span>
              Tartib: eng past yillik foizdan · {filteredBanks.length} ta natija
              {lowestRate > 0 ? ` · ${formatPercent(lowestRate)} dan` : ''}
            </span>
          </div>
        </div>

        {/* Dynamic interactive segmented filter buttons */}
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
      </section>

      {/* Banks Grid with inline ad banners distributed nicely */}
      {filteredBanks.length === 0 ? (
        <div className="kr-card p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF2F6] text-slate-500">
            <SlidersHorizontal className="h-6 w-6" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-[#0F172A]">Hech qanday bank topilmadi</h3>
          <p className="mt-1 text-sm text-slate-500">
            Qidiruv so‘zini o‘zgartiring yoki kredit turini “Barchasi” ga qaytaring.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setSelectedCategory('Barchasi');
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
