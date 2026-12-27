import { Calculator, Percent, Scale, Share2, ChevronDown, ChevronUp } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { AdBanner, CalcMode, NavTab } from '../types.ts';
import {
  calculateDebtBurden,
  calculateInstallmentIRR,
  calculateLoanSchedule,
  formatNumber,
  formatPercent,
  formatSom,
} from '../utils/finance.ts';
import { AdBannerCard, isBannerActive } from './AdBannerCard.tsx';

interface CalculatorTabProps {
  banners: AdBanner[];
  prefillRate?: number;
  prefillBankName?: string;
  prefillLoanType?: string;
  onNavigate: (tab: NavTab) => void;
  onShareText: (title: string, text: string) => void;
  onCalculationLogged: () => void;
}

export function CalculatorTab({
  banners,
  prefillRate,
  prefillBankName,
  prefillLoanType,
  onNavigate,
  onShareText,
  onCalculationLogged,
}: CalculatorTabProps) {
  const [mode, setMode] = useState<CalcMode>('jadval');

  // 1) Kredit jadvali state
  const [amount, setAmount] = useState(50_000_000);
  const [annualRate, setAnnualRate] = useState(prefillRate ?? 22.0);
  const [termMonths, setTermMonths] = useState(36);
  const [scheduleType, setScheduleType] = useState<'annuity' | 'differential'>('annuity');
  const [showAllRows, setShowAllRows] = useState(false);

  // 2) Nasiya tahlili (IRR) state
  const [cashPrice, setCashPrice] = useState(10_000_000);
  const [installmentPrice, setInstallmentPrice] = useState(13_500_000);
  const [installmentMonths, setInstallmentMonths] = useState(12);

  // 3) Qarz yuki (50% CBU rule) state
  const [monthlyIncome, setMonthlyIncome] = useState(8_000_000);
  const [existingDebts, setExistingDebts] = useState(1_200_000);
  const [newPayment, setNewPayment] = useState(2_100_000);

  useEffect(() => {
    if (typeof prefillRate === 'number' && prefillRate > 0) {
      setAnnualRate(prefillRate);
      setMode('jadval');
    }
  }, [prefillRate, prefillBankName, prefillLoanType]);

  const schedule = useMemo(
    () => calculateLoanSchedule(amount, annualRate, termMonths, scheduleType),
    [amount, annualRate, termMonths, scheduleType],
  );

  const irr = useMemo(
    () => calculateInstallmentIRR(cashPrice, installmentPrice, installmentMonths),
    [cashPrice, installmentPrice, installmentMonths],
  );

  const burden = useMemo(
    () => calculateDebtBurden(monthlyIncome, existingDebts, newPayment),
    [monthlyIncome, existingDebts, newPayment],
  );

  const principalShare =
    schedule.totalPayment > 0 ? Math.round((amount / schedule.totalPayment) * 100) : 100;
  const interestShare = 100 - principalShare;

  const visibleRows = showAllRows ? schedule.rows : schedule.rows.slice(0, 12);

  const handleShareSchedule = () => {
    onCalculationLogged();
    const text =
      `KreditRadar — Kredit jadvali hisobi\n` +
      (prefillBankName ? `Bank: ${prefillBankName} (${prefillLoanType ?? 'Kredit'})\n` : '') +
      `Summa: ${formatSom(amount)}\n` +
      `Yillik stavka: ${formatPercent(annualRate)}\n` +
      `Muddat: ${termMonths} oy (${scheduleType === 'annuity' ? 'Annuitet' : 'Differensial'})\n` +
      (scheduleType === 'annuity'
        ? `Oylik to‘lov: ${formatSom(schedule.firstMonthlyPayment)}\n`
        : `1-oy to‘lov: ${formatSom(schedule.firstMonthlyPayment)} → Oxirgi oy: ${formatSom(schedule.lastMonthlyPayment)}\n`) +
      `Bankka jami ortiqcha to‘lov: ${formatSom(schedule.totalInterest)}\n` +
      `Jami qaytarish: ${formatSom(schedule.totalPayment)}`;
    onShareText('Kredit jadvali hisobi', text);
  };

  const handleShareIrr = () => {
    onCalculationLogged();
    const text =
      `KreditRadar — Nasiya tahlili (IRR)\n` +
      `Naqd narx: ${formatSom(cashPrice)}\n` +
      `Nasiya narx: ${formatSom(installmentPrice)}\n` +
      `Muddat: ${installmentMonths} oy\n` +
      `Oylik to‘lov: ${formatSom(irr.monthlyPayment)}\n` +
      `Ustama summa: ${formatSom(irr.overpayment)} (+${formatPercent(irr.markupPct)})\n` +
      `Haqiqiy yillik foiz (IRR / YSF): ${formatPercent(irr.effectiveAnnualPct)}`;
    onShareText('Nasiya tahlili (IRR)', text);
  };

  const handleShareBurden = () => {
    onCalculationLogged();
    const text =
      `KreditRadar — Qarz yuki tahlili (Markaziy bank 50% me’yori)\n` +
      `Oylik daromad: ${formatSom(monthlyIncome)}\n` +
      `Jami oylik qarz to‘lovlari: ${formatSom(existingDebts + newPayment)}\n` +
      `Qarz yuki ko‘rsatkichi (DBR): ${formatPercent(burden.ratioPct)}\n` +
      `Holat: ${burden.statusLabel}\n` +
      `Qo‘lda qoladigan daromad: ${formatSom(burden.remainingIncome)}`;
    onShareText('Qarz yuki tahlili', text);
  };

  // Semicircle gauge math for Qarz yuki
  const gaugePct = Math.min(100, Math.max(0, burden.ratioPct));
  const arcLength = Math.PI * 84;
  const strokeDashoffset = arcLength - (arcLength * gaugePct) / 100;
  const gaugeColor =
    burden.status === 'danger' ? '#DC2626' : burden.status === 'warning' ? '#D97706' : '#15803D';

  return (
    <div className="space-y-5">
      {/* Mode segmented control */}
      <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-white p-1.5 shadow-sm">
        {(
          [
            { id: 'jadval', label: 'Kredit jadvali', Icon: Calculator },
            { id: 'nasiya', label: 'Nasiya tahlili', Icon: Percent },
            { id: 'qarzyuki', label: 'Qarz yuki', Icon: Scale },
          ] as const
        ).map(({ id, label, Icon }) => {
          const active = mode === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-all sm:text-sm whitespace-nowrap ${
                active ? 'bg-[#0F172A] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50 hover:text-[#0F172A]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. Kredit jadvali */}
      {mode === 'jadval' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
            {/* Inputs */}
            <div className="kr-card p-5 space-y-4 lg:col-span-5">
              <div>
                <h2 className="text-base font-bold text-[#0F172A]">Kredit parametrlari</h2>
                {prefillBankName && (
                  <p className="mt-0.5 text-xs font-medium text-[#1E3A8A]">
                    Tanlangan bank: {prefillBankName}
                    {prefillLoanType ? ` · ${prefillLoanType}` : ''}
                  </p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="calc-amount" className="font-medium text-slate-600">
                    Kredit summasi (so‘m)
                  </label>
                  <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                    {formatNumber(amount)}
                  </span>
                </div>
                <input
                  id="calc-amount"
                  type="number"
                  min={1_000_000}
                  max={2_000_000_000}
                  step={1_000_000}
                  value={amount}
                  onChange={(e) => setAmount(Math.max(0, Number(e.target.value)))}
                  className="mt-1.5 h-11 w-full rounded-xl bg-[#EEF2F6] px-3.5 font-mono text-sm font-semibold text-[#0F172A] outline-none tabular-nums focus:ring-2 focus:ring-[#1E3A8A]"
                />
                <input
                  type="range"
                  min={1_000_000}
                  max={500_000_000}
                  step={1_000_000}
                  value={Math.min(500_000_000, amount)}
                  onChange={(e) => setAmount(Number(e.target.value))}
                  className="mt-2 w-full accent-[#1E3A8A]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="calc-rate" className="text-xs font-medium text-slate-600">
                    Yillik foiz (%)
                  </label>
                  <input
                    id="calc-rate"
                    type="number"
                    min={0}
                    max={100}
                    step={0.1}
                    value={annualRate}
                    onChange={(e) => setAnnualRate(Math.max(0, Math.min(100, Number(e.target.value))))}
                    className="mt-1.5 h-11 w-full rounded-xl bg-[#EEF2F6] px-3.5 font-mono text-sm font-semibold text-[#0F172A] outline-none tabular-nums focus:ring-2 focus:ring-[#1E3A8A]"
                  />
                </div>
                <div>
                  <label htmlFor="calc-term" className="text-xs font-medium text-slate-600">
                    Muddat (oy)
                  </label>
                  <input
                    id="calc-term"
                    type="number"
                    min={1}
                    max={240}
                    step={1}
                    value={termMonths}
                    onChange={(e) => setTermMonths(Math.max(1, Math.min(240, Number(e.target.value))))}
                    className="mt-1.5 h-11 w-full rounded-xl bg-[#EEF2F6] px-3.5 font-mono text-sm font-semibold text-[#0F172A] outline-none tabular-nums focus:ring-2 focus:ring-[#1E3A8A]"
                  />
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-600">To‘lov turi</p>
                <div className="mt-1.5 grid grid-cols-2 gap-2 rounded-xl bg-[#EEF2F6] p-1">
                  <button
                    type="button"
                    onClick={() => setScheduleType('annuity')}
                    className={`h-10 rounded-lg text-xs font-semibold transition-all ${
                      scheduleType === 'annuity'
                        ? 'bg-white text-[#0F172A] shadow-sm'
                        : 'text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    Annuitet (bir xil)
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleType('differential')}
                    className={`h-10 rounded-lg text-xs font-semibold transition-all ${
                      scheduleType === 'differential'
                        ? 'bg-white text-[#0F172A] shadow-sm'
                        : 'text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    Differensial (kamayuvchi)
                  </button>
                </div>
              </div>
            </div>

            {/* Summary result */}
            <div className="space-y-4 lg:col-span-7">
              <div className="rounded-2xl bg-[#0F172A] p-5 text-white shadow-sm md:p-6">
                <p className="text-xs font-medium text-blue-200">
                  {scheduleType === 'annuity' ? 'Oylik to‘lov (bir xil)' : '1-oy to‘lov (oxirgi oyga kamayadi)'}
                </p>
                <p className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-white tabular-nums md:text-3xl">
                  {formatSom(schedule.firstMonthlyPayment)}
                </p>
                {scheduleType === 'differential' && (
                  <p className="mt-1 text-xs text-slate-300 font-mono tabular-nums">
                    Oxirgi oy to‘lovi: {formatSom(schedule.lastMonthlyPayment)}
                  </p>
                )}

                <div className="mt-5 rounded-xl bg-white/10 p-4 backdrop-blur-sm">
                  <p className="text-xs text-blue-100">Bankka jami necha so‘m ortiqcha berasiz</p>
                  <p className="mt-1 font-mono text-xl font-bold text-amber-300 tabular-nums md:text-2xl">
                    +{formatSom(schedule.totalInterest)}
                  </p>
                </div>

                {/* Principal vs Interest bar */}
                <div className="mt-5">
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span>Asosiy qarz ({principalShare}%)</span>
                    <span>Foiz ({interestShare}%)</span>
                  </div>
                  <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-full bg-white/15">
                    <div
                      className="h-full bg-blue-400 transition-all duration-300"
                      style={{ width: `${principalShare}%` }}
                    />
                    <div
                      className="h-full bg-amber-400 transition-all duration-300"
                      style={{ width: `${interestShare}%` }}
                    />
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
                  <div>
                    <p className="text-[11px] text-slate-300">Jami qaytariladigan summa</p>
                    <p className="font-mono text-sm font-bold text-white tabular-nums">
                      {formatSom(schedule.totalPayment)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleShareSchedule}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-blue-50 active:scale-[0.98]"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    <span>Do‘stimga ulashish</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Month-by-month payment schedule */}
          <div className="kr-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">Oyma-oy to‘lov jadvali</h3>
                <p className="text-xs text-slate-500">
                  Jami {schedule.rows.length} oy · Rasmiy bank formulasi bo‘yicha
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead className="bg-[#EEF2F6]/70 text-slate-600">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Oy</th>
                    <th className="px-4 py-3 font-semibold text-right">Oylik to‘lov</th>
                    <th className="px-4 py-3 font-semibold text-right">Asosiy qarz</th>
                    <th className="px-4 py-3 font-semibold text-right">Foiz</th>
                    <th className="px-5 py-3 font-semibold text-right">Qoldiq</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {visibleRows.map((row) => (
                    <tr key={row.month} className="hover:bg-slate-50/80">
                      <td className="px-5 py-2.5 font-semibold text-[#0F172A]">{row.month}</td>
                      <td className="px-4 py-2.5 text-right font-semibold text-[#0F172A]">
                        {formatNumber(row.payment)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-700">
                        {formatNumber(row.principalPart)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-amber-700">
                        {formatNumber(row.interestPart)}
                      </td>
                      <td className="px-5 py-2.5 text-right text-slate-500">
                        {formatNumber(row.balance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {schedule.rows.length > 12 && (
              <button
                type="button"
                onClick={() => setShowAllRows((prev) => !prev)}
                className="flex h-12 w-full items-center justify-center gap-1.5 border-t border-slate-100 text-xs font-semibold text-[#1E3A8A] transition-colors hover:bg-slate-50"
              >
                {showAllRows ? (
                  <>
                    <ChevronUp className="h-4 w-4" />
                    <span>Qisqartirish (dastlabki 12 oy)</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-4 w-4" />
                    <span>Barcha {schedule.rows.length} oyni ko‘rish</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* 2. Nasiya tahlili (IRR Newton-Raphson) */}
      {mode === 'nasiya' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
          <div className="kr-card p-5 space-y-4 lg:col-span-5">
            <div>
              <h2 className="text-base font-bold text-[#0F172A]">Nasiya (bo‘lib to‘lash) tahlili</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Newton-Raphson IRR usuli orqali yashirin yillik foiz stavkasini aniqlaydi.
              </p>
            </div>

            <div>
              <label htmlFor="irr-cash" className="text-xs font-medium text-slate-600">
                Tovarning naqd narxi (so‘m)
              </label>
              <input
                id="irr-cash"
                type="number"
                min={0}
                step={100_000}
                value={cashPrice}
                onChange={(e) => setCashPrice(Math.max(0, Number(e.target.value)))}
                className="mt-1.5 h-11 w-full rounded-xl bg-[#EEF2F6] px-3.5 font-mono text-sm font-semibold text-[#0F172A] outline-none tabular-nums focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>

            <div>
              <label htmlFor="irr-total" className="text-xs font-medium text-slate-600">
                Nasiya (jami) narxi (so‘m)
              </label>
              <input
                id="irr-total"
                type="number"
                min={0}
                step={100_000}
                value={installmentPrice}
                onChange={(e) => setInstallmentPrice(Math.max(0, Number(e.target.value)))}
                className="mt-1.5 h-11 w-full rounded-xl bg-[#EEF2F6] px-3.5 font-mono text-sm font-semibold text-[#0F172A] outline-none tabular-nums focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>

            <div>
              <label htmlFor="irr-months" className="text-xs font-medium text-slate-600">
                To‘lov muddati (oy)
              </label>
              <input
                id="irr-months"
                type="number"
                min={1}
                max={60}
                step={1}
                value={installmentMonths}
                onChange={(e) => setInstallmentMonths(Math.max(1, Math.min(60, Number(e.target.value))))}
                className="mt-1.5 h-11 w-full rounded-xl bg-[#EEF2F6] px-3.5 font-mono text-sm font-semibold text-[#0F172A] outline-none tabular-nums focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>
          </div>

          <div className="rounded-2xl bg-[#0F172A] p-5 text-white shadow-sm md:p-6 lg:col-span-7">
            <p className="text-xs font-medium text-blue-200">Haqiqiy yillik samarali stavka (IRR / YSF)</p>
            <p className="mt-1.5 font-mono text-3xl font-bold text-amber-300 tabular-nums md:text-4xl">
              {formatPercent(irr.effectiveAnnualPct)}
            </p>
            <p className="mt-1.5 text-xs text-slate-300">
              {irr.effectiveAnnualPct > 35
                ? 'Bu taklif o‘rtacha bank mikroqarzidan ancha qimmatroq. Naqd yoki arzonroq bank kreditini solishtiring.'
                : irr.effectiveAnnualPct > 0
                  ? 'Nasiya ustamasi bank kreditlari darajasiga yaqin yoki undan arzonroq.'
                  : 'Nasiya narxi naqd narx bilan bir xil — qo‘shimcha ustama yo‘q.'}
            </p>

            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-white/10 p-3.5">
                <p className="text-[11px] text-slate-300">Oylik to‘lov</p>
                <p className="mt-1 font-mono text-sm font-bold text-white tabular-nums">
                  {formatSom(irr.monthlyPayment)}
                </p>
              </div>
              <div className="rounded-xl bg-white/10 p-3.5">
                <p className="text-[11px] text-slate-300">Ortiqcha ustama</p>
                <p className="mt-1 font-mono text-sm font-bold text-amber-300 tabular-nums">
                  +{formatSom(irr.overpayment)}
                </p>
              </div>
              <div className="col-span-2 rounded-xl bg-white/10 p-3.5 sm:col-span-1">
                <p className="text-[11px] text-slate-300">Nominal yillik / oylik</p>
                <p className="mt-1 font-mono text-sm font-bold text-white tabular-nums">
                  {formatPercent(irr.nominalAnnualPct)} · {formatPercent(irr.monthlyRatePct, 2)}
                </p>
              </div>
            </div>

            <div className="mt-5 flex justify-end border-t border-white/10 pt-4">
              <button
                type="button"
                onClick={handleShareIrr}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-blue-50 active:scale-[0.98]"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>Do‘stimga ulashish</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Qarz yuki (50% Markaziy bank me’yori) */}
      {mode === 'qarzyuki' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
          <div className="kr-card p-5 space-y-4 lg:col-span-5">
            <div>
              <h2 className="text-base font-bold text-[#0F172A]">Qarz yuki ko‘rsatkichi (DBR)</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Markaziy bankning 50% lik me’yoriga nisbatan oilaviy to‘lov qobiliyatini tekshirish.
              </p>
            </div>

            <div>
              <label htmlFor="dbr-income" className="text-xs font-medium text-slate-600">
                Oylik rasmiy daromad (so‘m)
              </label>
              <input
                id="dbr-income"
                type="number"
                min={0}
                step={500_000}
                value={monthlyIncome}
                onChange={(e) => setMonthlyIncome(Math.max(0, Number(e.target.value)))}
                className="mt-1.5 h-11 w-full rounded-xl bg-[#EEF2F6] px-3.5 font-mono text-sm font-semibold text-[#0F172A] outline-none tabular-nums focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>

            <div>
              <label htmlFor="dbr-existing" className="text-xs font-medium text-slate-600">
                Mavjud kredit / nasiya oylik to‘lovlari (so‘m)
              </label>
              <input
                id="dbr-existing"
                type="number"
                min={0}
                step={100_000}
                value={existingDebts}
                onChange={(e) => setExistingDebts(Math.max(0, Number(e.target.value)))}
                className="mt-1.5 h-11 w-full rounded-xl bg-[#EEF2F6] px-3.5 font-mono text-sm font-semibold text-[#0F172A] outline-none tabular-nums focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>

            <div>
              <label htmlFor="dbr-new" className="text-xs font-medium text-slate-600">
                Yangi rejalashtirilgan oylik to‘lov (so‘m)
              </label>
              <input
                id="dbr-new"
                type="number"
                min={0}
                step={100_000}
                value={newPayment}
                onChange={(e) => setNewPayment(Math.max(0, Number(e.target.value)))}
                className="mt-1.5 h-11 w-full rounded-xl bg-[#EEF2F6] px-3.5 font-mono text-sm font-semibold text-[#0F172A] outline-none tabular-nums focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>
          </div>

          <div className="kr-card p-6 lg:col-span-7">
            <div className="flex flex-col items-center text-center">
              <svg viewBox="0 0 220 128" className="w-56 overflow-visible">
                <path
                  d="M 26 112 A 84 84 0 0 1 194 112"
                  fill="none"
                  stroke="#E2E8F0"
                  strokeWidth="16"
                  strokeLinecap="round"
                />
                <path
                  d="M 26 112 A 84 84 0 0 1 194 112"
                  fill="none"
                  stroke={gaugeColor}
                  strokeWidth="16"
                  strokeLinecap="round"
                  strokeDasharray={arcLength}
                  strokeDashoffset={strokeDashoffset}
                  style={{ transition: 'stroke-dashoffset 280ms cubic-bezier(0.16, 1, 0.3, 1)' }}
                />
                <text
                  x="110"
                  y="90"
                  textAnchor="middle"
                  className="fill-[#0F172A] font-mono text-3xl font-bold"
                >
                  {formatPercent(burden.ratioPct)}
                </text>
                <text x="110" y="114" textAnchor="middle" className="fill-slate-500 text-xs font-medium">
                  Markaziy bank me’yori: max 50%
                </text>
              </svg>

              <p
                className={`mt-2 text-sm font-bold ${
                  burden.status === 'danger'
                    ? 'text-red-700'
                    : burden.status === 'warning'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                }`}
              >
                {burden.statusLabel}
              </p>
              <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">
                {burden.status === 'danger'
                  ? 'Oylik to‘lovlar daromadingizning yarmidan oshgan. Yangi kredit olish bank tomonidan rad etilishi va oila byudjetiga og‘ir bosim berishi mumkin.'
                  : burden.status === 'warning'
                    ? 'Qarz yuki ruxsat etilgan chegarada, lekin kutilmagan xarajatlar uchun ehtiyot jamg‘arma saqlang.'
                    : 'Sizning qarz yukingiz xavfsiz darajada. Oylik daromadingizning asosiy qismi yashash va jamg‘arma uchun qolmoqda.'}
              </p>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 border-t border-slate-100 pt-5 sm:grid-cols-3">
              <div className="rounded-xl bg-[#EEF2F6] p-3.5">
                <p className="text-[11px] text-slate-500">50% chegara summasi</p>
                <p className="mt-1 font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                  {formatSom(burden.maxRecommendedMonthly)}
                </p>
              </div>
              <div className="rounded-xl bg-[#EEF2F6] p-3.5">
                <p className="text-[11px] text-slate-500">Qo‘lda qoladigan summa</p>
                <p className="mt-1 font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                  {formatSom(burden.remainingIncome)}
                </p>
              </div>
              <div className="rounded-xl bg-[#EEF2F6] p-3.5">
                <p className="text-[11px] text-slate-500">Qo‘shimcha xavfsiz limit</p>
                <p className="mt-1 font-mono text-sm font-bold text-[#1E3A8A] tabular-nums">
                  {formatSom(burden.availableCreditMonthly)}/oy
                </p>
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={handleShareBurden}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#0F172A] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] active:scale-[0.98]"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>Do‘stimga ulashish</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Promo Banner(s) below Calculator */}
      {banners.filter(isBannerActive).length > 0 && (
        <div className="space-y-3 pt-2">
          {banners
            .filter(isBannerActive)
            .slice(0, 2)
            .map((bnr) => (
              <AdBannerCard key={bnr.id} banner={bnr} compact onNavigate={onNavigate} />
            ))}
        </div>
      )}
    </div>
  );
}
