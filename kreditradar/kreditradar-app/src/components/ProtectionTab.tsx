import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileText,
  Play,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { GLOSSARY_ITEMS, LETTER_TEMPLATES, QA_CARDS } from '../data/protection.ts';
import type { QaCard, VideoLesson } from '../types.ts';
import { openExternalLink, VideoCover } from './VideoCover.tsx';
import { LinkedText } from './LinkedText.tsx';

interface ProtectionTabProps {
  customQaCards: QaCard[];
  customVideos: VideoLesson[];
  onCopy: (text: string, label: string) => void;
}

export function ProtectionTab({ customQaCards, customVideos, onCopy }: ProtectionTabProps) {
  const allQaCards = useMemo(() => [...customQaCards, ...QA_CARDS], [customQaCards]);
  const allVideos = useMemo(() => customVideos, [customVideos]);

  const [search, setSearch] = useState('');
  const [openQaId, setOpenQaId] = useState<string | null>((customQaCards[0] ?? QA_CARDS[0])?.id ?? null);
  const topCustomId = customQaCards[0]?.id ?? null;

  useEffect(() => {
    if (topCustomId) setOpenQaId(topCustomId);
  }, [topCustomId]);
  const [showAllQa, setShowAllQa] = useState(false);
  const [openTemplateId, setOpenTemplateId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeVideo, setActiveVideo] = useState<VideoLesson | null>(null);
  const [openGlossary, setOpenGlossary] = useState<string | null>(null);

  const q = search.trim().toLowerCase();

  const filteredQa = useMemo(
    () =>
      allQaCards.filter(
        (item) =>
          !q ||
          item.question.toLowerCase().includes(q) ||
          item.shortAnswer.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          item.sourceTitle.toLowerCase().includes(q),
      ),
    [allQaCards, q],
  );

  const visibleQa = q || showAllQa ? filteredQa : filteredQa.slice(0, 4);

  const filteredTemplates = useMemo(
    () =>
      LETTER_TEMPLATES.filter(
        (t) =>
          !q ||
          t.title.toLowerCase().includes(q) ||
          t.purpose.toLowerCase().includes(q) ||
          t.body.toLowerCase().includes(q),
      ),
    [q],
  );

  const filteredGlossary = useMemo(
    () =>
      GLOSSARY_ITEMS.filter(
        (g) =>
          !q ||
          g.term.toLowerCase().includes(q) ||
          g.short.toLowerCase().includes(q) ||
          g.explanation.toLowerCase().includes(q),
      ),
    [q],
  );

  const filteredVideos = useMemo(
    () =>
      allVideos.filter(
        (v) =>
          !q ||
          v.title.toLowerCase().includes(q) ||
          v.topic.toLowerCase().includes(q) ||
          v.summary.toLowerCase().includes(q),
      ),
    [allVideos, q],
  );

  const handleCopy = (id: string, text: string, label: string) => {
    onCopy(text, label);
    setCopiedId(id);
    setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
  };

  return (
    <div className="space-y-6">
      {/* Search bar */}
      <div className="relative max-w-xl">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Savol, ariza, atama yoki qonun bo‘yicha qidirish..."
          className="h-12 w-full rounded-xl bg-white pl-10 pr-4 text-sm text-[#0F172A] shadow-sm outline-none ring-1 ring-slate-200/80 transition-all placeholder:text-slate-400 focus:ring-2 focus:ring-[#1E3A8A]"
        />
      </div>

      {/* 1. Legal Q&A Cards (compact: max 4 initially) */}
      <section className="space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1E3A8A] text-white">
            <ShieldAlert className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#0F172A]">Hayotiy huquqiy savol-javoblar</h2>
            <p className="text-xs text-slate-500">
              Rasmiy manbalar (Lex.uz, cbu.uz, sud.uz, raqobat.gov.uz) · Jami {filteredQa.length} ta
            </p>
          </div>
        </div>

        <div className="space-y-2.5">
          {visibleQa.map((item) => {
            const expanded = openQaId === item.id;
            return (
              <div key={item.id} className="kr-card overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenQaId(expanded ? null : item.id)}
                  className="flex w-full items-start justify-between gap-4 p-4 text-left transition-colors hover:bg-slate-50/70"
                >
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500">
                      {item.category} · {item.date}
                    </p>
                    <h3 className="mt-1 text-[15px] font-bold leading-snug text-[#0F172A]">
                      {item.question}
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                      {item.shortAnswer}
                    </p>
                  </div>
                  <span className="mt-1 shrink-0 text-slate-400">
                    {expanded ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
                  </span>
                </button>

                {expanded && (
                  <div className="border-t border-slate-100 bg-slate-50/60 px-4 pb-4 pt-3 space-y-3">
                    <ul className="space-y-2 text-sm text-slate-700">
                      {item.details.map((line, i) => (
                        <li key={i} className="flex items-start gap-2.5">
                          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1E3A8A]" />
                          <LinkedText text={line} className="leading-relaxed break-words" />
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      onClick={() => openExternalLink(item.sourceUrl)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E3A8A] hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>{item.sourceTitle}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {!q && filteredQa.length > 4 && (
          <button
            type="button"
            onClick={() => setShowAllQa((prev) => !prev)}
            className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-white text-xs font-semibold text-[#1E3A8A] shadow-sm transition-colors hover:bg-blue-50"
          >
            {showAllQa ? (
              <>
                <ChevronUp className="h-4 w-4" />
                <span>Qisqartirish (dastlabki 4 ta)</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-4 w-4" />
                <span>Barchasini ko‘rish ({filteredQa.length})</span>
              </>
            )}
          </button>
        )}
      </section>

      {/* 2. Ready formal application templates */}
      <section className="space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0F766E] text-white">
            <FileText className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#0F172A]">Tayyor rasmiy ariza shablonlari</h2>
            <p className="text-xs text-slate-500">4 ta shablon · 1 bosishda nusxa olish</p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filteredTemplates.map((tpl) => {
            const expanded = openTemplateId === tpl.id;
            const isCopied = copiedId === tpl.id;
            return (
              <div key={tpl.id} className="kr-card flex flex-col justify-between p-4">
                <div>
                  <h3 className="text-[15px] font-bold text-[#0F172A]">{tpl.title}</h3>
                  <p className="mt-1 text-xs text-slate-500">{tpl.purpose}</p>
                  <p className="mt-1 text-[11px] text-[#1E3A8A]">{tpl.legalBasis}</p>

                  {expanded && (
                    <pre className="mt-3 max-h-60 overflow-y-auto whitespace-pre-wrap rounded-xl bg-[#EEF2F6] p-3 font-sans text-xs leading-relaxed text-slate-800">
                      {tpl.body}
                    </pre>
                  )}
                </div>

                <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => handleCopy(tpl.id, tpl.body, 'Ariza shabloni nusxalandi')}
                    className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0F172A] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A]"
                  >
                    {isCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{isCopied ? 'Nusxalandi' : 'Nusxa olish'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpenTemplateId(expanded ? null : tpl.id)}
                    className="inline-flex h-10 items-center justify-center rounded-xl bg-[#EEF2F6] px-3.5 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-slate-200 whitespace-nowrap"
                  >
                    {expanded ? 'Yashirish' : 'Ko‘rish'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Video lessons */}
      <section className="space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#B45309] text-white">
            <Play className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#0F172A]">Ta’limiy video darslar</h2>
            <p className="text-xs text-slate-500">
              Qisqa va lo‘nda moliyaviy savodxonlik qo‘llanmalari · {filteredVideos.length} ta
            </p>
          </div>
        </div>

        {filteredVideos.length === 0 ? (
          <div className="kr-card p-6 text-center text-xs text-slate-500">
            Hozircha video darslar qo‘shilmagan. Admin paneldan YouTube yoki Telegram video havolasini qo‘shishingiz mumkin.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {filteredVideos.map((vid) => (
              <button
                key={vid.id}
                type="button"
                onClick={() => setActiveVideo(vid)}
                className="kr-card kr-card-hover overflow-hidden text-left"
              >
                <div className="relative aspect-video w-full overflow-hidden bg-slate-900">
                  <VideoCover
                    title={vid.title}
                    videoUrl={vid.videoUrl}
                    thumbnailUrl={vid.thumbnailUrl || vid.thumbnail}
                    coverTemplate={vid.coverTemplate}
                    topic={vid.topic}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent" />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/90 text-[#0F172A] shadow-lg backdrop-blur-sm">
                      <Play className="h-5 w-5 fill-current pl-0.5" />
                    </div>
                  </div>
                  <span className="absolute bottom-2.5 right-3 font-mono text-xs font-semibold text-white">
                    {vid.duration}
                  </span>
                </div>
                <div className="p-4">
                  <p className="text-xs text-slate-500">{vid.topic}</p>
                  <h3 className="mt-1 text-sm font-bold leading-snug text-[#0F172A]">{vid.title}</h3>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* 4. Glossary (with 10 newly added banking terms) */}
      <section className="space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#334155] text-white">
            <BookOpen className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#0F172A]">Bank atamalari lug‘ati</h2>
            <p className="text-xs text-slate-500">
              {filteredGlossary.length} ta muhim atama · Oddiy xalq tushunadigan izohlar
            </p>
          </div>
        </div>

        <div className="kr-card divide-y divide-slate-100 overflow-hidden">
          {filteredGlossary.map((g) => {
            const expanded = openGlossary === g.term;
            return (
              <div key={g.term}>
                <button
                  type="button"
                  onClick={() => setOpenGlossary(expanded ? null : g.term)}
                  className="flex w-full items-center justify-between gap-4 px-4 py-3.5 text-left transition-colors hover:bg-slate-50"
                >
                  <div>
                    <p className="text-sm font-bold text-[#0F172A]">{g.term}</p>
                    <p className="text-xs text-slate-500">{g.short}</p>
                  </div>
                  <span className="shrink-0 text-slate-400">
                    {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </span>
                </button>
                {expanded && (
                  <p className="bg-slate-50/70 px-4 pb-4 pt-2 text-sm leading-relaxed text-slate-600">
                    {g.explanation}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Lesson detail modal */}
      {activeVideo && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-sm md:items-center md:p-4 animate-fade-in"
          onClick={() => setActiveVideo(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-t-3xl bg-white shadow-2xl md:rounded-2xl animate-sheet-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative aspect-video w-full bg-[#0F172A]">
              <VideoCover
                title={activeVideo.title}
                videoUrl={activeVideo.videoUrl}
                thumbnailUrl={activeVideo.thumbnailUrl || activeVideo.thumbnail}
                coverTemplate={activeVideo.coverTemplate}
                topic={activeVideo.topic}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />
              <button
                type="button"
                onClick={() => setActiveVideo(null)}
                aria-label="Yopish"
                className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm"
              >
                <X className="h-5 w-5" />
              </button>
              <div className="absolute bottom-4 left-5 right-5 text-white">
                <p className="text-xs text-slate-200">
                  {activeVideo.topic} · {activeVideo.duration}
                </p>
                <h3 className="mt-1 text-lg font-bold leading-snug">{activeVideo.title}</h3>
              </div>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm leading-relaxed text-slate-600">{activeVideo.summary}</p>
              <div>
                <h4 className="text-xs font-semibold text-[#0F172A]">Asosiy xulosalar</h4>
                <ul className="mt-2 space-y-2 text-sm text-slate-700">
                  {activeVideo.keyTakeaways.map((point, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1E3A8A]" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex flex-wrap gap-2">
                {activeVideo.videoUrl && (
                  <button
                    type="button"
                    onClick={() => openExternalLink(activeVideo.videoUrl!)}
                    className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#1E3A8A] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#0F172A]"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>Videoni ochish</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveVideo(null)}
                  className="h-11 flex-1 rounded-xl bg-[#0F172A] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A]"
                >
                  Yopish
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
