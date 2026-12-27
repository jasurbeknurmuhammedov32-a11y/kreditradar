import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  MessageSquareWarning,
  PhoneCall,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';
import { getTelegramUserId, getTelegramWebAppUser, type TelegramWebAppUser } from '../App.tsx';
import { COLLECTOR_SCRIPTS, SOS_CONTACTS } from '../data/protection.ts';
import type { CollectorScript } from '../types.ts';
import { sendAdminInquiryAlertClient } from '../utils/clientAi.ts';
import { addAppealLocally } from '../utils/clientStore.ts';
import { openExternalLink } from './VideoCover.tsx';

interface SosTabProps {
  customScripts: CollectorScript[];
  telegramUser?: TelegramWebAppUser | null;
  onCopy: (text: string, label: string) => void;
  onAppealSubmitted: () => void;
}

export function SosTab({
  customScripts,
  telegramUser,
  onCopy,
  onAppealSubmitted,
}: SosTabProps) {
  const allScripts = useMemo(() => [...customScripts, ...COLLECTOR_SCRIPTS], [customScripts]);
  const [showAllScripts, setShowAllScripts] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const visibleScripts = showAllScripts ? allScripts : allScripts.slice(0, 4);

  // Appeal form state
  const [appealType, setAppealType] = useState<'Kredit muammosi' | 'Ilova taklifi'>('Kredit muammosi');
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [bankName, setBankName] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formStatus, setFormStatus] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  );

  const handleCopyScript = (id: string, text: string) => {
    onCopy(text, 'Javob skripti nusxalandi');
    setCopiedId(id);
    setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormStatus(null);
    setSubmitting(true);
    try {
      const resolvedTgUser = telegramUser ?? getTelegramWebAppUser();
      const resolvedTgId = resolvedTgUser?.id || getTelegramUserId() || undefined;
      const result = addAppealLocally({
        type: appealType,
        name,
        contact,
        telegramId: resolvedTgId,
        bankName: appealType === 'Kredit muammosi' ? bankName : '',
        message,
      });
      if (!result.ok) {
        setFormStatus({ kind: 'error', text: result.error || 'Yuborishda xatolik yuz berdi.' });
        return;
      }
      void sendAdminInquiryAlertClient({
        type: appealType,
        name,
        contact,
        telegramId: resolvedTgId,
        bankName: appealType === 'Kredit muammosi' ? bankName : '',
        message,
      });
      setName('');
      setContact('');
      setBankName('');
      setMessage('');
      setFormStatus({
        kind: 'success',
        text: 'Murojaatingiz qabul qilindi. Admin panel orqali ko‘rib chiqiladi.',
      });
      onAppealSubmitted();
    } catch {
      setFormStatus({ kind: 'error', text: 'Murojaatni saqlashda xatolik yuz berdi.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Urgent CBU Call Hero */}
      <section className="rounded-2xl bg-[#0F172A] p-5 text-white shadow-sm md:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-xs font-medium text-blue-200">Tezkor yordam markazi · SOS</p>
            <h1 className="mt-1 text-xl font-bold text-white md:text-2xl">
              Muammoga duch keldingizmi? Qonuniy murojaat qiling
            </h1>
            <p className="mt-1.5 max-w-xl text-sm text-slate-300">
              Bank xodimi bosim o‘tkazganda, yashirin komissiya ushlanganda yoki nomingizga ruxsatsiz kredit
              rasmiylashtirilganda quyidagi rasmiy kanallarga darhol murojaat qiling.
            </p>
          </div>
          <a
            href="tel:712000044"
            className="inline-flex h-12 shrink-0 items-center justify-center gap-2.5 rounded-xl bg-white px-5 text-sm font-bold text-[#0F172A] transition-colors hover:bg-blue-50 active:scale-[0.98] whitespace-nowrap"
          >
            <PhoneCall className="h-4 w-4 text-[#1E3A8A]" />
            <span className="font-mono tabular-nums">71 200-00-44</span>
          </a>
        </div>
      </section>

      {/* Official organizations grid */}
      <section className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        {SOS_CONTACTS.map((item) => (
          <div key={item.id} className="kr-card flex flex-col justify-between p-5">
            <div>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-bold text-[#0F172A]">{item.name}</h2>
                  <p className="mt-0.5 text-xs text-slate-500">{item.role}</p>
                </div>
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
                  style={{ backgroundColor: item.accent }}
                >
                  <ShieldCheck className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">{item.description}</p>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3.5">
              {item.phone && (
                <a
                  href={`tel:${item.phone}`}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#0F172A] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A]"
                >
                  <PhoneCall className="h-3.5 w-3.5" />
                  <span className="font-mono tabular-nums">{item.phoneDisplay}</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => openExternalLink(item.url)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#EEF2F6] px-4 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-slate-200"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[#1E3A8A]" />
                <span>{item.urlLabel}</span>
              </button>
            </div>
          </div>
        ))}
      </section>

      {/* Ready scripts (compact: max 4 initially + Barchasini ko‘rish button) */}
      <section className="space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#991B1B] text-white">
            <MessageSquareWarning className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#0F172A]">
              Bank xodimiga / kollektorga nima deyish kerak?
            </h2>
            <p className="text-xs text-slate-500">
              1 bosishda nusxa olinadigan tayyor xotirjam va qonuniy javoblar · Jami {allScripts.length} ta
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {visibleScripts.map((item) => {
            const copied = copiedId === item.id;
            return (
              <div key={item.id} className="kr-card flex flex-col justify-between p-4">
                <div>
                  <h3 className="text-sm font-bold text-[#0F172A]">{item.situation}</h3>
                  <p className="mt-0.5 text-[11px] text-[#1E3A8A]">{item.legalNote}</p>
                  <p className="mt-3 rounded-xl bg-[#EEF2F6] p-3 text-xs leading-relaxed text-slate-700">
                    “{item.script}”
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyScript(item.id, item.script)}
                  className="mt-3 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F172A] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A]"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? 'Nusxalandi' : 'Skriptni nusxa olish'}</span>
                </button>
              </div>
            );
          })}
        </div>

        {allScripts.length > 4 && (
          <button
            type="button"
            onClick={() => setShowAllScripts((prev) => !prev)}
            className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-white text-xs font-semibold text-[#1E3A8A] shadow-sm transition-colors hover:bg-blue-50"
          >
            {showAllScripts ? (
              <>
                <ChevronUp className="h-4 w-4" />
                <span>Qisqartirish (dastlabki 4 ta)</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-4 w-4" />
                <span>Barchasini ko‘rish ({allScripts.length})</span>
              </>
            )}
          </button>
        )}
      </section>

      {/* 2-direction Appeal Form */}
      <section className="kr-card p-5 md:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-[#0F172A]">Murojaat yoki taklif yuborish</h2>
            <p className="text-xs text-slate-500">
              Yo‘nalishni tanlang va holatni qisqacha yozing
            </p>
          </div>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#EEF2F6] p-1">
            {(['Kredit muammosi', 'Ilova taklifi'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setAppealType(t)}
                className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition-all whitespace-nowrap ${
                  appealType === t
                    ? 'bg-white text-[#0F172A] shadow-sm'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="sos-name" className="text-xs font-medium text-slate-600">
                Ismingiz
              </label>
              <input
                id="sos-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Masalan, Jasurbek"
                className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3.5 text-sm text-[#0F172A] outline-none focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>
            <div>
              <label htmlFor="sos-contact" className="text-xs font-medium text-slate-600">
                Telefon yoki Telegram @username
              </label>
              <input
                id="sos-contact"
                type="text"
                required
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="+998 90 ... yoki @username"
                className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3.5 text-sm text-[#0F172A] outline-none focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>
          </div>

          {appealType === 'Kredit muammosi' && (
            <div>
              <label htmlFor="sos-bank" className="text-xs font-medium text-slate-600">
                Bank yoki MMT nomi (ixtiyoriy)
              </label>
              <input
                id="sos-bank"
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="Masalan, TBC Bank, Ipoteka-bank..."
                className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3.5 text-sm text-[#0F172A] outline-none focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>
          )}

          <div>
            <label htmlFor="sos-msg" className="text-xs font-medium text-slate-600">
              {appealType === 'Kredit muammosi' ? 'Muammoni tasvirlang' : 'Taklifingizni yozing'}
            </label>
            <textarea
              id="sos-msg"
              required
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={
                appealType === 'Kredit muammosi'
                  ? 'Qanday holat yuz berdi, qaysi bandda kelishmovchilik bor...'
                  : 'Qaysi bank yoki yangi funksiyani qo‘shishimizni xohlaysiz...'
              }
              className="mt-1 w-full rounded-xl bg-[#EEF2F6] p-3.5 text-sm text-[#0F172A] outline-none focus:ring-2 focus:ring-[#1E3A8A]"
            />
          </div>

          {formStatus && (
            <p
              className={`rounded-xl px-3.5 py-2.5 text-xs font-medium ${
                formStatus.kind === 'success'
                  ? 'bg-emerald-50 text-emerald-800'
                  : 'bg-red-50 text-red-700'
              }`}
            >
              {formStatus.text}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
          >
            <Send className="h-4 w-4" />
            <span>{submitting ? 'Yuborilmoqda...' : 'Murojaatni yuborish'}</span>
          </button>
        </form>
      </section>
    </div>
  );
}
