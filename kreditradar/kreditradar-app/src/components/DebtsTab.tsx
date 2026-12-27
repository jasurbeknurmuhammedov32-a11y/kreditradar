import { Bell, Camera, Loader2, Plus, Trash2, Wallet, X } from 'lucide-react';
import { type ChangeEvent, type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { getTelegramWebAppUser, type TelegramWebAppUser } from '../App.tsx';
import type { UserDebt } from '../types.ts';
import { scanScheduleOcrClient, sendTelegramReminderClient } from '../utils/clientAi.ts';
import { formatPercent, formatSom } from '../utils/finance.ts';

const STORAGE_KEY = 'kreditradar_user_debts_v1';

interface DebtsTabProps {
  telegramUser?: TelegramWebAppUser | null;
  onToast: (message: string) => void;
}

function loadDebts(): UserDebt[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function DebtsTab({ telegramUser, onToast }: DebtsTabProps) {
  const [debts, setDebts] = useState<UserDebt[]>(loadDebts);
  const [showForm, setShowForm] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrError, setOcrError] = useState('');
  const [reminderLoading, setReminderLoading] = useState(false);
  const [reminderNotice, setReminderNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Form fields
  const [title, setTitle] = useState('');
  const [lenderName, setLenderName] = useState('');
  const [principal, setPrincipal] = useState('');
  const [annualRate, setAnnualRate] = useState('22');
  const [termMonths, setTermMonths] = useState('24');
  const [monthlyPayment, setMonthlyPayment] = useState('');
  const [paymentDay, setPaymentDay] = useState('15');
  const [remainingMonths, setRemainingMonths] = useState('24');
  const [remind3Days, setRemind3Days] = useState(true);
  const [remind1Day, setRemind1Day] = useState(true);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(debts));
    } catch {
      // Ignore storage quota issues
    }
  }, [debts]);

  const summary = useMemo(() => {
    const totalMonthly = debts.reduce((acc, d) => acc + d.monthlyPayment, 0);
    const totalEstRemaining = debts.reduce((acc, d) => acc + d.monthlyPayment * d.remainingMonths, 0);
    const today = new Date().getDate();
    let nearestDay: number | null = null;
    let minDiff = 99;
    for (const d of debts) {
      const diff = d.paymentDay >= today ? d.paymentDay - today : 30 - today + d.paymentDay;
      if (diff < minDiff) {
        minDiff = diff;
        nearestDay = d.paymentDay;
      }
    }
    return { totalMonthly, totalEstRemaining, nearestDay, minDiff };
  }, [debts]);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setOcrError('Faqat JPG, PNG yoki WEBP rasm fayllarini yuklash mumkin.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setOcrError('Rasm hajmi 5 MB dan oshmasligi kerak.');
      return;
    }

    setOcrError('');
    setOcrLoading(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          const commaIdx = result.indexOf(',');
          resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
        };
        reader.onerror = () => reject(new Error('Faylni o‘qib bo‘lmadi.'));
        reader.readAsDataURL(file);
      });

      const ex = await scanScheduleOcrClient(base64, file.type);
      if (ex.title) setTitle(String(ex.title));
      if (ex.lenderName) setLenderName(String(ex.lenderName));
      if (Number(ex.principal) > 0) setPrincipal(String(Math.round(Number(ex.principal))));
      if (Number(ex.annualRate) > 0) setAnnualRate(String(ex.annualRate));
      if (Number(ex.termMonths) > 0) setTermMonths(String(ex.termMonths));
      if (Number(ex.monthlyPayment) > 0) setMonthlyPayment(String(Math.round(Number(ex.monthlyPayment))));
      if (Number(ex.paymentDay) >= 1 && Number(ex.paymentDay) <= 28) setPaymentDay(String(ex.paymentDay));
      if (Number(ex.remainingMonths) > 0) setRemainingMonths(String(ex.remainingMonths));
      setShowForm(true);
      onToast('Jadval ma’lumotlari rasmdan ajratildi. Tekshirib saqlang.');
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : 'Rasmdan jadvalni o‘qib bo‘lmadi.');
    } finally {
      setOcrLoading(false);
    }
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    const pVal = Number(principal) || 0;
    const mVal = Number(monthlyPayment) || 0;
    const tVal = Math.max(1, Number(termMonths) || 12);
    if (!title.trim() || mVal <= 0) {
      onToast('Qarz nomi va oylik to‘lov summasini kiriting.');
      return;
    }

    const entry: UserDebt = {
      id: `debt-${Date.now()}`,
      title: title.trim(),
      lenderName: lenderName.trim() || 'Bank / MMT',
      principal: pVal,
      annualRate: Math.max(0, Number(annualRate) || 0),
      termMonths: tVal,
      monthlyPayment: mVal,
      paymentDay: Math.max(1, Math.min(28, Number(paymentDay) || 15)),
      remainingMonths: Math.max(1, Math.min(tVal, Number(remainingMonths) || tVal)),
      remind3Days,
      remind1Day,
      createdAt: new Date().toISOString().slice(0, 10),
    };

    setDebts((prev) => [entry, ...prev]);
    setTitle('');
    setLenderName('');
    setPrincipal('');
    setMonthlyPayment('');
    setShowForm(false);
    onToast('Qarz ro‘yxatga qo‘shildi.');
  };

  const toggleReminder = (id: string, field: 'remind3Days' | 'remind1Day') => {
    setDebts((prev) =>
      prev.map((d) => {
        if (d.id !== id) return d;
        const nextVal = !d[field];
        onToast(
          nextVal
            ? `Telegram eslatma (${field === 'remind3Days' ? '3 kun' : '1 kun'} oldin) yoqildi.`
            : 'Eslatma o‘chirildi.',
        );
        return { ...d, [field]: nextVal };
      }),
    );
  };

  const handleSendTestReminder = async () => {
    setReminderNotice(null);
    const resolvedTgUser = telegramUser ?? getTelegramWebAppUser();
    if (!resolvedTgUser?.id) {
      const msg =
        'Telegram foydalanuvchi ID aniqlanmadi. Eslatma olish uchun KreditRadar ilovasini Telegram Mini App ichidan oching.';
      setReminderNotice({ kind: 'err', text: msg });
      onToast(msg);
      return;
    }

    setReminderLoading(true);
    try {
      const activeSummary =
        debts.length > 0
          ? debts
              .slice(0, 5)
              .map(
                (d, idx) =>
                  `${idx + 1}) ${d.title} (${d.lenderName}): ${formatSom(d.monthlyPayment)} — har oyning ${d.paymentDay}-kuni`,
              )
              .join('\n')
          : 'Hozircha faol qarzlar ro‘yxatga kiritilmagan.';

      const text = `🔔 KreditRadar — To‘lov eslatmalari yoqildi!\n\nAssalomu alaykum${resolvedTgUser.firstName ? `, ${resolvedTgUser.firstName}` : ''}!\nFaol qarzlaringiz: ${debts.length} ta\nOylik jami yuk: ${formatSom(summary.totalMonthly)}\n\n${activeSummary}\n\nTo‘lov kunidan oldin o‘z vaqtida eslatib boramiz.`;

      await sendTelegramReminderClient({ userId: resolvedTgUser.id, message: text });
      const okMsg = 'Sinov eslatma xabari Telegram botingizga yuborildi!';
      setReminderNotice({ kind: 'ok', text: okMsg });
      onToast(okMsg);
    } catch (err) {
      const status = (err as { status?: number; code?: string })?.status;
      const code = (err as { code?: string })?.code;
      const errMsg = err instanceof Error ? err.message : 'Telegram xabar yuborib bo‘lmadi.';
      if (status === 403 || code === 'TELEGRAM_FORBIDDEN' || /403|forbidden|can't initiate/i.test(errMsg)) {
        const botLink = 'https://t.me/kredit_radar_bot?start=reminders';
        const redirectMsg =
          'Eslatmalarni yoqish uchun Telegram botda /start tugmasini bosing — botga yo‘naltirilmoqdasiz.';
        setReminderNotice({ kind: 'err', text: redirectMsg });
        onToast(redirectMsg);
        const tgWebApp = (
          window as unknown as {
            Telegram?: { WebApp?: { openTelegramLink?: (url: string) => void } };
          }
        ).Telegram?.WebApp;
        if (tgWebApp?.openTelegramLink) {
          tgWebApp.openTelegramLink(botLink);
        } else {
          window.location.href = botLink;
        }
        return;
      }
      setReminderNotice({ kind: 'err', text: errMsg });
      onToast(errMsg);
    } finally {
      setReminderLoading(false);
    }
  };

  const removeDebt = (id: string) => {
    setDebts((prev) => prev.filter((d) => d.id !== id));
    onToast('Qarz o‘chirildi.');
  };

  return (
    <div className="space-y-5 pb-28">
      {/* Top summary KPIs */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-[#0F172A] p-5 text-white shadow-sm">
          <p className="text-xs text-blue-200">Oylik jami to‘lov</p>
          <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums">
            {formatSom(summary.totalMonthly)}
          </p>
          <p className="mt-1 text-xs text-slate-300">{debts.length} ta faol qarz</p>
        </div>
        <div className="kr-card p-5">
          <p className="text-xs text-slate-500">Taxminiy qoldiq yuk</p>
          <p className="mt-1.5 font-mono text-xl font-bold text-[#0F172A] tabular-nums">
            {formatSom(summary.totalEstRemaining)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Qolgan oylar × oylik to‘lov</p>
        </div>
        <div className="kr-card p-5">
          <p className="text-xs text-slate-500">Yaqinlashayotgan to‘lov kuni</p>
          <p className="mt-1.5 font-mono text-xl font-bold text-[#1E3A8A] tabular-nums">
            {summary.nearestDay ? `Har oyning ${summary.nearestDay}-kuni` : 'Belgilanmagan'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {summary.nearestDay ? `${summary.minDiff} kun qoldi` : 'Yangi qarz qo‘shing'}
          </p>
        </div>
      </section>

      {/* Primary actions */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => setShowForm((prev) => !prev)}
          className="inline-flex h-12 items-center gap-2 rounded-xl bg-[#0F172A] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] active:scale-[0.98]"
        >
          <Plus className="h-4 w-4" />
          <span>Qo‘lda qarz kiritish</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture="environment"
          onChange={handleFileChange}
          className="hidden"
        />
        <button
          type="button"
          disabled={ocrLoading}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex h-12 items-center gap-2 rounded-xl bg-white px-5 text-sm font-semibold text-[#1E3A8A] shadow-sm transition-colors hover:bg-blue-50 disabled:opacity-60"
        >
          {ocrLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
          <span>
            {ocrLoading ? 'Jadval o‘qilmoqda...' : 'Qog‘oz grafikni rasmga olib kiritish (OCR)'}
          </span>
        </button>

        <button
          type="button"
          disabled={reminderLoading}
          onClick={handleSendTestReminder}
          className="inline-flex h-12 items-center gap-2 rounded-xl bg-amber-500 px-5 text-sm font-semibold text-slate-950 shadow-sm transition-colors hover:bg-amber-600 active:scale-[0.98] disabled:opacity-60"
        >
          {reminderLoading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Bell className="h-4 w-4" />
          )}
          <span>{reminderLoading ? 'Xabar yuborilmoqda...' : '🔔 Eslatmalarni yoqish'}</span>
        </button>
      </div>

      {reminderNotice && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-medium ${
            reminderNotice.kind === 'ok'
              ? 'bg-emerald-50 text-emerald-800'
              : 'bg-amber-50 text-amber-800'
          }`}
        >
          {reminderNotice.text}
        </div>
      )}

      {ocrError && (
        <div className="rounded-xl bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
          {ocrError}
        </div>
      )}

      {/* Add debt form */}
      {showForm && (
        <form onSubmit={handleSave} className="kr-card p-5 space-y-4 animate-pop-in">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0F172A]">Yangi qarz qo‘shish</h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-medium text-slate-600">Qarz nomi *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Masalan, Avtokredit Onix"
                className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3.5 text-sm text-[#0F172A] outline-none focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600">Bank yoki MMT</label>
              <input
                type="text"
                value={lenderName}
                onChange={(e) => setLenderName(e.target.value)}
                placeholder="Masalan, Asakabank"
                className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3.5 text-sm text-[#0F172A] outline-none focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600">Oylik to‘lov (so‘m) *</label>
              <input
                type="number"
                required
                min={1}
                value={monthlyPayment}
                onChange={(e) => setMonthlyPayment(e.target.value)}
                placeholder="2 400 000"
                className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3.5 font-mono text-sm text-[#0F172A] outline-none focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600">Asosiy kredit summasi (so‘m)</label>
              <input
                type="number"
                min={0}
                value={principal}
                onChange={(e) => setPrincipal(e.target.value)}
                placeholder="50 000 000"
                className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3.5 font-mono text-sm text-[#0F172A] outline-none focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>
            <div className="grid grid-cols-3 gap-2 sm:col-span-2">
              <div>
                <label className="text-xs font-medium text-slate-600">Foiz (%)</label>
                <input
                  type="number"
                  step="0.1"
                  value={annualRate}
                  onChange={(e) => setAnnualRate(e.target.value)}
                  className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3 font-mono text-sm text-[#0F172A] outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">Qolgan oy</label>
                <input
                  type="number"
                  min={1}
                  value={remainingMonths}
                  onChange={(e) => setRemainingMonths(e.target.value)}
                  className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3 font-mono text-sm text-[#0F172A] outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">To‘lov kuni</label>
                <input
                  type="number"
                  min={1}
                  max={28}
                  value={paymentDay}
                  onChange={(e) => setPaymentDay(e.target.value)}
                  className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3 font-mono text-sm text-[#0F172A] outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-medium text-slate-700">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={remind3Days}
                onChange={(e) => setRemind3Days(e.target.checked)}
                className="h-4 w-4 rounded accent-[#1E3A8A]"
              />
              <span>Telegram eslatma: 3 kun oldin</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={remind1Day}
                onChange={(e) => setRemind1Day(e.target.checked)}
                className="h-4 w-4 rounded accent-[#1E3A8A]"
              />
              <span>Telegram eslatma: 1 kun oldin</span>
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="h-11 rounded-xl bg-[#EEF2F6] px-4 text-sm font-semibold text-slate-700"
            >
              Bekor qilish
            </button>
            <button
              type="submit"
              className="h-11 rounded-xl bg-[#0F172A] px-5 text-sm font-semibold text-white hover:bg-[#1E3A8A]"
            >
              Saqlash
            </button>
          </div>
        </form>
      )}

      {/* Debt list */}
      {debts.length === 0 ? (
        <div className="kr-card p-10 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EEF2F6] text-[#1E3A8A]">
            <Wallet className="h-7 w-7" />
          </div>
          <h3 className="mt-3 text-base font-bold text-[#0F172A]">Hozircha qarzlar kiritilmagan</h3>
          <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">
            Kredit yoki nasiya to‘lovlaringizni qo‘lda kiriting yoki qog‘oz jadvalni rasmga olib OCR orqali
            avtomatik qo‘shing.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {debts.map((debt) => (
            <div key={debt.id} className="kr-card p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-[15px] font-bold text-[#0F172A]">{debt.title}</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {debt.lenderName} · {formatPercent(debt.annualRate)} · Har oyning {debt.paymentDay}-kuni
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removeDebt(debt.id)}
                  aria-label="Qarzni o‘chirish"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl bg-[#EEF2F6] p-3.5">
                <div>
                  <p className="text-[11px] text-slate-500">Oylik to‘lov</p>
                  <p className="mt-0.5 font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                    {formatSom(debt.monthlyPayment)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Qolgan muddat</p>
                  <p className="mt-0.5 font-mono text-sm font-bold text-[#1E3A8A] tabular-nums">
                    {debt.remainingMonths} oy
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                <Bell className="h-4 w-4 text-slate-400" />
                <span className="text-xs text-slate-500 mr-1">Telegram eslatma:</span>
                <button
                  type="button"
                  onClick={() => toggleReminder(debt.id, 'remind3Days')}
                  className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors ${
                    debt.remind3Days
                      ? 'bg-[#1E3A8A] text-white'
                      : 'bg-[#EEF2F6] text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  3 kun oldin
                </button>
                <button
                  type="button"
                  onClick={() => toggleReminder(debt.id, 'remind1Day')}
                  className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors ${
                    debt.remind1Day
                      ? 'bg-[#1E3A8A] text-white'
                      : 'bg-[#EEF2F6] text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  1 kun oldin
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
