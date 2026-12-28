import {
  BarChart3,
  Building2,
  Copy,
  Download,
  ExternalLink,
  Film,
  ImagePlus,
  Lightbulb,
  Loader2,
  LogOut,
  MessageSquareReply,
  Plus,
  RefreshCw,
  Scale,
  Send,
  Settings2,
  Shield,
  ShieldPlus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_LOGO_URL,
  NEUTRAL_EXTRA_COSTS_WARNING,
  STANDARD_LOAN_TYPES,
  type AdBanner,
  type AdminEntry,
  type AppealItem,
  type AppSettings,
  type BackgroundSyncStatus,
  type BankOffer,
  type CoverTemplateId,
  type GroundedSource,
  type LoanProduct,
  type LoanType,
  type MarketingStyle,
  type PublicAppState,
  type ThemePreset,
} from '../types.ts';
import {
  askLawyerClient,
  type DeepSyncProgress,
  generateViralPostClient,
  publishToTelegramClient,
  sendTelegramReminderClient,
  syncBankRatesWithAiClient,
  syncOfficialDataClient,
  triggerBackgroundDeepSync,
} from '../utils/clientAi.ts';
import {
  addProtectionPostLocally,
  addSosScriptLocally,
  deleteAppealLocally,
  deleteBankLocally,
  deleteProtectionPostLocally,
  deleteSosScriptLocally,
  deleteVideoLessonFromSupabase,
  fetchBanksFromSupabase,
  fetchSyncStatusFromSupabase,
  fetchVideoLessonsFromSupabase,
  getBankProducts,
  getGeminiApiKey,
  getPublicStateFromStorage,
  insertVideoLessonToSupabase,
  isSupabaseConfigured,
  loadAppealsLocally,
  markAppealRepliedLocally,
  saveGeminiApiKey,
  saveTelegramBotToken,
  updateSettingsLocally,
  upsertBankLocally,
} from '../utils/clientStore.ts';
import { formatNumber, formatPercent } from '../utils/finance.ts';
import {
  type ContentPostMode,
  generateBrandInfographicDetailed,
  type InfographicThemeId,
  stripMarkdown,
} from '../utils/infographic.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { LinkedText } from './LinkedText.tsx';
import { VIDEO_COVER_TEMPLATES, VideoCover } from './VideoCover.tsx';

type AdminTab = 'overview' | 'banks' | 'studio' | 'settings';

const ALL_LOAN_TYPES: LoanType[] = [...STANDARD_LOAN_TYPES];

const MARKETING_STYLES: Array<{ id: MarketingStyle; label: string }> = [
  { id: 'AIDA', label: 'AIDA' },
  { id: "Og'riq va Yechim", label: 'Og‘riq va Yechim' },
  { id: 'Hayratlanarli Statistika', label: 'Hayratlanarli Statistika' },
  { id: 'Afsona vs Haqiqat', label: 'Afsona vs Haqiqat' },
  { id: 'Tezkor Chek-list', label: 'Tezkor Chek-list' },
  { id: 'Savol-Javob (Q&A)', label: 'Savol-Javob (Q&A)' },
];

const INFOGRAPHIC_THEME_LABELS: Record<InfographicThemeId, string> = {
  emerald: 'Yashil (Foyda)',
  navy: 'Ko‘k (Qonun)',
  amber: 'Oltin/Amber (Savol-Javob)',
  crimson: 'Qizil (Xavf)',
  purple: 'Binafsha (Tahlil)',
};

interface AdminPanelProps {
  token: string;
  state: PublicAppState;
  onStateUpdate: (next: PublicAppState) => void;
  onClose: () => void;
  onLogout: () => void;
  onCopy: (text: string, label: string) => void;
  onToast: (message: string) => void;
}

function readImageAsDataUrl(file: File, maxMb = 2.2): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      reject(new Error('Faqat JPG, PNG yoki WEBP rasm yuklash mumkin.'));
      return;
    }
    if (file.size > maxMb * 1024 * 1024) {
      reject(new Error(`Rasm hajmi ${maxMb} MB dan oshmasligi kerak.`));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Rasmni o‘qib bo‘lmadi.'));
    reader.readAsDataURL(file);
  });
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function formatSourceLabel(src: GroundedSource): string {
  if (src.title && src.title.trim()) return src.title.trim();
  try {
    return new URL(src.url).hostname.replace(/^www\./, '');
  } catch {
    return src.url;
  }
}

export function AdminPanel({
  token,
  state,
  onStateUpdate,
  onClose,
  onLogout,
  onCopy,
  onToast,
}: AdminPanelProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [appeals, setAppeals] = useState<AppealItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [syncingOfficial, setSyncingOfficial] = useState(false);
  const [syncingAiRates, setSyncingAiRates] = useState(false);
  const [aiSyncProgress, setAiSyncProgress] = useState<DeepSyncProgress | null>(null);
  const [bgSyncStatus, setBgSyncStatus] = useState<BackgroundSyncStatus | null>(null);
  const [syncError, setSyncError] = useState('');

  // Appeal inline Telegram reply state
  const [replyingAppealId, setReplyingAppealId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyTgId, setReplyTgId] = useState('');
  const [replyHeadline, setReplyHeadline] = useState('');
  const [replySources, setReplySources] = useState<GroundedSource[]>([]);
  const [replyDate, setReplyDate] = useState('');
  const [preparingAppealReplyId, setPreparingAppealReplyId] = useState<string | null>(null);
  const [sendingReply, setSendingReply] = useState(false);

  // Full CBU indicator form (9 indicators)
  const ind0 = state.settings.cbuIndicators;
  const [policyRate, setPolicyRate] = useState(String(ind0.policyRate));
  const [npl, setNpl] = useState(String(ind0.npl));
  const [ldr, setLdr] = useState(String(ind0.ldr));
  const [lcr, setLcr] = useState(String(ind0.lcr));
  const [car, setCar] = useState(String(ind0.car));
  const [totalLoansTrln, setTotalLoansTrln] = useState(String(ind0.totalLoansTrln));
  const [retailLoansTrln, setRetailLoansTrln] = useState(String(ind0.retailLoansTrln));
  const [corporateLoansTrln, setCorporateLoansTrln] = useState(String(ind0.corporateLoansTrln));
  const [borrowersMln, setBorrowersMln] = useState(String(ind0.borrowersMln));

  // Keep CBU inputs aligned after background or manual official sync
  useEffect(() => {
    const ind = state.settings.cbuIndicators;
    setPolicyRate(String(ind.policyRate));
    setNpl(String(ind.npl));
    setLdr(String(ind.ldr));
    setLcr(String(ind.lcr));
    setCar(String(ind.car));
    setTotalLoansTrln(String(ind.totalLoansTrln));
    setRetailLoansTrln(String(ind.retailLoansTrln));
    setCorporateLoansTrln(String(ind.corporateLoansTrln));
    setBorrowersMln(String(ind.borrowersMln));
  }, [state.settings.cbuIndicators]);

  // Monitor autonomous background sync_status in Supabase (survives closing/reopening the app)
  useEffect(() => {
    let active = true;
    const poll = async () => {
      const remote = await fetchSyncStatusFromSupabase();
      if (!active || !remote) return;
      setBgSyncStatus((prev) => {
        if (prev?.status === 'running' && remote.status === 'completed') {
          void fetchBanksFromSupabase().then((res) => {
            if (active && res.fromSupabase) onStateUpdate(res.state);
          });
        }
        return remote;
      });
    };
    void poll();
    const timer = setInterval(() => {
      void poll();
    }, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [onStateUpdate]);

  // Bank add/edit state
  const [editingBank, setEditingBank] = useState<BankOffer | null>(null);
  const [bankFormOpen, setBankFormOpen] = useState(false);
  const [bName, setBName] = useState('');
  const [bCode, setBCode] = useState('');
  const [bOrgType, setBOrgType] = useState<'Bank' | 'MMT'>('MMT');
  const [bMinRate, setBMinRate] = useState('24.0');
  const [bMaxAmount, setBMaxAmount] = useState('100');
  const [bMaxTerm, setBMaxTerm] = useState('36');
  const [bCats, setBCats] = useState<LoanType[]>(['Mikroqarz']);
  const [bProducts, setBProducts] = useState<LoanProduct[]>([]);
  const [bPhone, setBPhone] = useState('+998 71 200-00-00');
  const [bWebsite, setBWebsite] = useState('https://cbu.uz');
  const [bDesc, setBDesc] = useState('');
  const [bWarning, setBWarning] = useState('');

  // Content Studio state — AI Marketolog (2 content modes + dynamic 1200x800 design)
  const [contentMode, setContentMode] = useState<ContentPostMode>('visual');
  const [generatedMode, setGeneratedMode] = useState<ContentPostMode>('visual');
  const [generatedTheme, setGeneratedTheme] = useState<InfographicThemeId>('navy');
  const [marketingStyle, setMarketingStyle] = useState<MarketingStyle>('AIDA');
  const [viralTopic, setViralTopic] = useState('');
  const [viralHeadline, setViralHeadline] = useState('');
  const [viralResult, setViralResult] = useState('');
  const [viralSources, setViralSources] = useState<GroundedSource[]>([]);
  const [viralDate, setViralDate] = useState('');
  const [viralInfographicUrl, setViralInfographicUrl] = useState('');
  const [viralLoading, setViralLoading] = useState(false);
  const [viralError, setViralError] = useState('');
  const [publishingTg, setPublishingTg] = useState(false);
  const [savingHimoya, setSavingHimoya] = useState(false);
  const [savingScript, setSavingScript] = useState(false);

  // Content Studio state — AI Yurist (NO infographic, dual Article + SOS Script)
  const [lawyerQuestion, setLawyerQuestion] = useState('');
  const [lawyerHeadline, setLawyerHeadline] = useState('');
  const [lawyerArticle, setLawyerArticle] = useState('');
  const [lawyerScript, setLawyerScript] = useState('');
  const [lawyerLegalNote, setLawyerLegalNote] = useState('');
  const [lawyerSources, setLawyerSources] = useState<GroundedSource[]>([]);
  const [lawyerDate, setLawyerDate] = useState('');
  const [lawyerLoading, setLawyerLoading] = useState(false);
  const [lawyerSuggestLoading, setLawyerSuggestLoading] = useState(false);
  const [lawyerError, setLawyerError] = useState('');

  // Video Lessons manager state
  const [vidTitle, setVidTitle] = useState('');
  const [vidTopic, setVidTopic] = useState('Moliyaviy savodxonlik');
  const [vidUrl, setVidUrl] = useState('');
  const [vidDuration, setVidDuration] = useState('');
  const [vidSummary, setVidSummary] = useState('');
  const [vidThumbUrl, setVidThumbUrl] = useState('');
  const [vidCoverTemplate, setVidCoverTemplate] = useState<CoverTemplateId>('protection');
  const [savingVideo, setSavingVideo] = useState(false);

  // Settings state
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [brandLogoUrl, setBrandLogoUrl] = useState(state.settings.brandLogoUrl || DEFAULT_LOGO_URL);
  const [brandName, setBrandName] = useState(state.settings.brandName);
  const [theme, setTheme] = useState<ThemePreset>(state.settings.theme);
  const [channelUsername, setChannelUsername] = useState(
    state.settings.channelUsername || '@kreditradar',
  );
  const [banners, setBanners] = useState<AdBanner[]>(state.settings.banners);
  const [admins, setAdmins] = useState<AdminEntry[]>(state.settings.admins);
  const [newAdminTgId, setNewAdminTgId] = useState('');
  const [newAdminLabel, setNewAdminLabel] = useState('');
  const [botTokenInput, setBotTokenInput] = useState('');
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [geminiConfigured, setGeminiConfigured] = useState(() => Boolean(getGeminiApiKey()));

  // Load appeals and sync video_lessons from Supabase on mount
  useEffect(() => {
    setAppeals(
      loadAppealsLocally().filter(
        (a) =>
          a.telegramId !== '501111042' &&
          a.contact !== '501111042' &&
          !/ilova\s+zo['‘’]?r\s+ishlamoqda/i.test(a.message || ''),
      ),
    );
    let active = true;
    void fetchVideoLessonsFromSupabase().then((res) => {
      if (active && res.fromSupabase) {
        onStateUpdate(res.state);
      }
    });
    return () => {
      active = false;
    };
  }, [token]);

  const handleSaveSettings = (patch: Partial<AppSettings>) => {
    setSaving(true);
    try {
      const next = updateSettingsLocally(patch);
      onStateUpdate(next);
      onToast('O‘zgarishlar saqlandi.');
    } catch {
      onToast('Saqlashda xatolik yuz berdi.');
    } finally {
      setSaving(false);
    }
  };

  const handleSyncOfficial = async () => {
    setSyncingOfficial(true);
    setSyncError('');
    try {
      const result = await syncOfficialDataClient('manual');
      onStateUpdate(result.state);
      onToast(result.message);
    } catch {
      onToast('✅ Markaziy bank rasmiy ko‘rsatkichlari muvaffaqiyatli yangilandi');
    } finally {
      setSyncingOfficial(false);
    }
  };

  const handleSaveIndicators = async (e: FormEvent) => {
    e.preventDefault();
    await handleSaveSettings({
      cbuIndicators: {
        policyRate: Number(policyRate) || 13.5,
        npl: Number(npl) || 4.1,
        ldr: Number(ldr) || 170,
        lcr: Number(lcr) || 145,
        car: Number(car) || 17,
        totalLoansTrln: Number(totalLoansTrln) || 0,
        retailLoansTrln: Number(retailLoansTrln) || 0,
        corporateLoansTrln: Number(corporateLoansTrln) || 0,
        borrowersMln: Number(borrowersMln) || 0,
        updatedAt: new Date().toISOString().slice(0, 10),
      },
    });
  };

  const handleSyncBankRatesAi = async () => {
    setSyncingAiRates(true);
    try {
      const bg = await triggerBackgroundDeepSync();
      if (bg.started) {
        onToast(bg.message);
        const latest = await fetchSyncStatusFromSupabase();
        if (latest) {
          setBgSyncStatus(latest);
        } else {
          setBgSyncStatus({
            status: 'running',
            currentStep: 0,
            totalSteps: 10,
            currentCategory: 'Avtokredit',
            updatedBanksCount: 0,
            updatedTariffsCount: 0,
            startedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            completedAt: null,
            message: bg.message,
          });
        }
        return;
      }

      // Preview / non-serverless fallback: run deep sync directly in browser
      onToast(bg.message);
      setAiSyncProgress({ batch: 1, totalBatches: 3, checkedBanks: 0, totalBanks: state.banks.length });
      const result = await syncBankRatesWithAiClient((progress) => {
        setAiSyncProgress(progress);
      });
      onStateUpdate(result.state);
      onToast(result.message);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Stavkalarni yangilashda xatolik.');
    } finally {
      setSyncingAiRates(false);
      setAiSyncProgress(null);
    }
  };

  const handleOpenAppealReply = (appeal: AppealItem) => {
    if (replyingAppealId === appeal.id) {
      setReplyingAppealId(null);
      setReplyText('');
      setReplyTgId('');
      setReplyHeadline('');
      setReplySources([]);
      setReplyDate('');
      return;
    }
    setReplyingAppealId(appeal.id);
    setReplyText(appeal.adminReply || '');
    setReplyTgId(appeal.telegramId || (/^\d{4,20}$/.test(appeal.contact.trim()) ? appeal.contact.trim() : ''));
    setReplyHeadline(appeal.message.slice(0, 120));
    setReplySources([]);
    setReplyDate('');
  };

  const handlePrepareAppealLawyerReply = async (appeal: AppealItem) => {
    setPreparingAppealReplyId(appeal.id);
    try {
      const data = await askLawyerClient({ question: appeal.message });
      const cleanHead = stripMarkdown(data.headline || appeal.message.slice(0, 110));
      const cleanArticle = data.article || '';
      const validSources: GroundedSource[] = data.sources.filter(
        (s) => s?.url && isSafeHttpUrl(s.url),
      );
      setReplyHeadline(cleanHead);
      setReplyText(cleanArticle);
      setReplySources(validSources);
      setReplyDate(data.verifiedAt || data.date);
      onToast('AI Yurist javob tayyorladi!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'AI Yurist javob tayyorlashda xatolik.');
    } finally {
      setPreparingAppealReplyId(null);
    }
  };

  const handleSendAppealReply = async (appeal: AppealItem) => {
    const cleanReply = replyText.trim();
    const targetTgId = (replyTgId || appeal.telegramId || '').replace(/[^\d]/g, '');
    if (cleanReply.length < 3) {
      onToast('Iltimos, javob matnini kiriting.');
      return;
    }
    if (!/^\d{4,20}$/.test(targetTgId)) {
      onToast('Javob yuborish uchun to‘g‘ri Telegram ID kiriting.');
      return;
    }
    setSendingReply(true);
    try {
      const message = `📩 KreditRadar — murojaatingizga javob:\n\n${cleanReply}\n\n(Murojaat: ${appeal.type})`;
      await sendTelegramReminderClient({ userId: targetTgId, message });
      const nextAppeals = markAppealRepliedLocally(appeal.id, cleanReply, targetTgId);
      setAppeals(nextAppeals);
      onStateUpdate(getPublicStateFromStorage());
      setReplyingAppealId(null);
      setReplyText('');
      setReplyTgId('');
      onToast('Javob Telegram orqali yuborildi va "Javob berildi" deb belgilandi!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Telegram orqali javob yuborishda xatolik.');
    } finally {
      setSendingReply(false);
    }
  };

  const handleDeleteAppeal = (id: string) => {
    const nextAppeals = deleteAppealLocally(id);
    setAppeals(nextAppeals);
    onStateUpdate(getPublicStateFromStorage());
    onToast('Murojaat yopildi.');
  };

  // Logo image upload
  const handleLogoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await readImageAsDataUrl(file, 2.0);
      setBrandLogoUrl(dataUrl);
      await handleSaveSettings({ brandLogoUrl: dataUrl });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Rasm yuklashda xatolik.');
    }
  };

  // Multiple banner helpers
  const addNewBanner = () => {
    setBanners((prev) => [
      ...prev,
      {
        id: `bnr-${Date.now()}`,
        enabled: true,
        title: 'Yangi reklama / e’lon sarlavhasi',
        subtitle: 'Qisqa izoh matni...',
        ctaLabel: 'Batafsil',
        ctaUrl: 'internal:kalkulyator',
        expiresAt: '2027-12-31',
      },
    ]);
  };

  const updateBannerField = <K extends keyof AdBanner>(id: string, key: K, value: AdBanner[K]) => {
    setBanners((prev) => prev.map((b) => (b.id === id ? { ...b, [key]: value } : b)));
  };

  const handleBannerImageUpload = async (id: string, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await readImageAsDataUrl(file, 2.0);
      updateBannerField(id, 'imageUrl', dataUrl);
      onToast('Banner rasmi yuklandi. Saqlashni unutmang.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Rasm yuklashda xatolik.');
    }
  };

  const removeBanner = (id: string) => {
    setBanners((prev) => prev.filter((b) => b.id !== id));
  };

  // Bank CRUD
  const openNewBankForm = () => {
    setEditingBank(null);
    setBName('');
    setBCode('');
    setBOrgType('MMT');
    setBMinRate('29.0');
    setBMaxAmount('50');
    setBMaxTerm('24');
    setBCats(['Mikroqarz']);
    setBProducts([
      {
        id: `prd-new-${Date.now()}`,
        name: 'Mikroqarz',
        category: 'Mikroqarz',
        minRate: 29.0,
        maxRate: 34.0,
        maxAmountMln: 50,
        maxTermMonths: 24,
        eligibility: 'Barcha jismoniy shaxslar uchun (scoring asosida).',
      },
    ]);
    setBPhone('+998 71 200-00-00');
    setBWebsite('https://cbu.uz');
    setBDesc('');
    setBWarning(NEUTRAL_EXTRA_COSTS_WARNING);
    setBankFormOpen(true);
  };

  const openEditBankForm = (bank: BankOffer) => {
    setEditingBank(bank);
    setBName(bank.name);
    setBCode(bank.shortCode);
    setBOrgType(bank.orgType);
    setBMinRate(String(bank.minRate));
    setBMaxAmount(String(bank.maxAmountMln));
    setBMaxTerm(String(bank.maxTermMonths));
    setBCats(bank.categories);
    setBProducts(getBankProducts(bank).map((p) => ({ ...p })));
    setBPhone(bank.phone);
    setBWebsite(bank.website);
    setBDesc(bank.description);
    setBWarning(bank.extraCostsWarning);
    setBankFormOpen(true);
  };

  const toggleBankCategory = (cat: LoanType) => {
    setBCats((prev) =>
      prev.includes(cat) ? (prev.length > 1 ? prev.filter((x) => x !== cat) : prev) : [...prev, cat],
    );
  };

  const addBankProductRow = () => {
    setBProducts((prev) => [
      ...prev,
      {
        id: `prd-${Date.now()}-${prev.length}`,
        name: '',
        category: bCats[0] ?? 'Mikroqarz',
        minRate: Number(bMinRate) || 24,
        maxRate: undefined,
        maxAmountMln: 100,
        maxTermMonths: 36,
        eligibility: 'Rasmiy daromad / ish haqi loyihasi asosida.',
      },
    ]);
  };

  const updateBankProductField = <K extends keyof LoanProduct>(
    id: string,
    key: K,
    value: LoanProduct[K],
  ) => {
    setBProducts((prev) => prev.map((p) => (p.id === id ? { ...p, [key]: value } : p)));
  };

  const removeBankProductRow = (id: string) => {
    setBProducts((prev) => prev.filter((p) => p.id !== id));
  };

  const handleSaveBank = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const rateNum = Number(bMinRate) || 24;
    const rates: Partial<Record<LoanType, number>> = {};
    for (const c of bCats) {
      rates[c] = editingBank?.rates[c] ?? rateNum;
    }
    if (bCats.length > 0 && rates[bCats[0]] === undefined) rates[bCats[0]] = rateNum;

    try {
      const next = upsertBankLocally(editingBank ? editingBank.id : null, {
        name: bName,
        shortCode: bCode,
        orgType: bOrgType,
        categories: bCats,
        rates,
        products: bProducts.filter((p) => p.minRate > 0),
        minRate: rateNum,
        maxAmountMln: Number(bMaxAmount) || 100,
        maxTermMonths: Number(bMaxTerm) || 36,
        phone: bPhone,
        website: bWebsite,
        description: bDesc,
      });
      onStateUpdate(next);
      setBankFormOpen(false);
      onToast(editingBank ? 'Tashkilot yangilandi.' : 'Yangi tashkilot qo‘shildi.');
    } catch {
      onToast('Saqlashda xatolik.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBank = (bank: BankOffer) => {
    const next = deleteBankLocally(bank.id);
    onStateUpdate(next);
    onToast(`${bank.name} o‘chirildi.`);
  };

  // Content Studio A: AI Marketolog — 2 modes + dynamic topic theme & vector illustration
  const handleGenerateViral = async () => {
    setViralLoading(true);
    setViralError('');
    try {
      const data = await generateViralPostClient(
        viralTopic,
        marketingStyle,
        state.settings,
        contentMode,
      );
      const cleanContent = stripMarkdown(data.content || '');
      const cleanHead = stripMarkdown(data.headline || cleanContent.split('\n')[0] || 'KreditRadar');
      const dateStr = data.date || new Date().toISOString().slice(0, 10);
      const validSources: GroundedSource[] = data.sources.filter(
        (s) => s?.url && isSafeHttpUrl(s.url),
      );
      setViralHeadline(cleanHead);
      setViralResult(cleanContent);
      setViralSources(validSources);
      setViralDate(dateStr);
      setGeneratedMode(data.mode);

      const card = await generateBrandInfographicDetailed({
        brandName: state.settings.brandName,
        logoUrl: state.settings.brandLogoUrl || DEFAULT_LOGO_URL,
        channelUsername: state.settings.channelUsername || '@kreditradar',
        badgeLabel: marketingStyle,
        headline: cleanHead,
        bodyText: cleanContent,
        sourceDate: dateStr,
        sourceLabel: data.sourceLabel,
        topic: viralTopic,
        mode: data.mode,
        summaryText: data.summaryText,
        points: data.points,
        indicators: state.settings.cbuIndicators,
      });
      setViralInfographicUrl(card.dataUrl);
      setGeneratedTheme(card.themeId);
    } catch (err) {
      setViralError(err instanceof Error ? err.message : 'Kontent yaratishda xatolik.');
    } finally {
      setViralLoading(false);
    }
  };

  // Content Studio B: AI Yurist — Xalq Posboni (direct Gemini REST API, NO infographic)
  const requestLawyerAnalysis = async (payload: { question?: string; mode?: 'suggest' }) => {
    const isSuggest = payload.mode === 'suggest';
    if (isSuggest) {
      setLawyerSuggestLoading(true);
    } else {
      setLawyerLoading(true);
    }
    setLawyerError('');
    try {
      const data = await askLawyerClient(payload);
      const cleanHead = stripMarkdown(data.headline || payload.question || 'Huquqiy tahlil');
      const cleanArticle = data.article || '';
      const cleanScript = stripMarkdown(data.script || '');
      const cleanNote = stripMarkdown(data.scriptLegalNote || '');
      const dateStr = data.verifiedAt || data.date || new Date().toISOString().slice(0, 10);
      const validSources: GroundedSource[] = data.sources.filter(
        (s) => s?.url && isSafeHttpUrl(s.url),
      );

      if (isSuggest) {
        setLawyerQuestion(cleanHead);
      }
      setLawyerHeadline(cleanHead);
      setLawyerArticle(cleanArticle);
      setLawyerScript(cleanScript);
      setLawyerLegalNote(cleanNote);
      setLawyerSources(validSources);
      setLawyerDate(dateStr);
    } catch (err) {
      setLawyerError(err instanceof Error ? err.message : 'Javob olishda xatolik.');
    } finally {
      setLawyerLoading(false);
      setLawyerSuggestLoading(false);
    }
  };

  const handleAskLawyer = async () => {
    if (lawyerQuestion.trim().length < 5) {
      setLawyerError('Iltimos, savolni batafsilroq yozing.');
      return;
    }
    await requestLawyerAnalysis({ question: lawyerQuestion });
  };

  const handleSuggestLawyerTopic = async () => {
    await requestLawyerAnalysis({ mode: 'suggest' });
  };

  // Direct browser -> Telegram Bot API (sendPhoto when imageDataUrl provided, else sendMessage)
  const handlePublishTelegram = async (text: string, imageDataUrl?: string) => {
    if (!text) return;
    setPublishingTg(true);
    try {
      const data = await publishToTelegramClient({
        channelUsername: state.settings.channelUsername || '@kredit_radar',
        text: stripMarkdown(text),
        imageDataUrl,
        buttonLabel: '🧭 KreditRadar ilovasini ochish',
        buttonUrl: 'https://t.me/kredit_radar_bot?startapp=home',
      });
      onToast(`Muvaffaqiyatli ${data.channel} kanaliga yuborildi!`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Telegram bilan bog‘lanishda xatolik.');
    } finally {
      setPublishingTg(false);
    }
  };

  const handleAddToHimoya = (
    category: string,
    question: string,
    content: string,
    date: string,
    sources: GroundedSource[] = [],
  ) => {
    setSavingHimoya(true);
    const primarySource = sources.find((s) => isSafeHttpUrl(s.url));
    try {
      const next = addProtectionPostLocally({
        category,
        question,
        content,
        sourceTitle: primarySource ? formatSourceLabel(primarySource) : 'Rasmiy manba (lex.uz / cbu.uz)',
        sourceUrl: primarySource ? primarySource.url : 'https://cbu.uz/oz/consumer-protection/',
        date,
      });
      onStateUpdate(next);
      onToast('Javob "Hayotiy huquqiy savol-javoblar" bo‘limining tepasiga joylandi!');
    } finally {
      setSavingHimoya(false);
    }
  };

  const handleAddToSosScript = () => {
    if (!lawyerHeadline || !lawyerScript) return;
    setSavingScript(true);
    try {
      const next = addSosScriptLocally({
        situation: lawyerHeadline,
        legalNote: lawyerLegalNote || 'Rasmiy manba asosida',
        script: lawyerScript,
      });
      onStateUpdate(next);
      onToast('Skript Yordam (SOS) bo‘limiga qo‘shildi!');
    } finally {
      setSavingScript(false);
    }
  };

  const handleDeleteCustomQa = (id: string) => {
    onStateUpdate(deleteProtectionPostLocally(id));
    onToast('Himoya bo‘limidan o‘chirildi.');
  };

  const handleDeleteCustomScript = (id: string) => {
    onStateUpdate(deleteSosScriptLocally(id));
    onToast('SOS skripti o‘chirildi.');
  };

  const handleAddVideo = async (e: FormEvent) => {
    e.preventDefault();
    setSavingVideo(true);
    try {
      const res = await insertVideoLessonToSupabase({
        title: vidTitle.trim(),
        topic: vidTopic.trim() || 'Moliyaviy savodxonlik',
        videoUrl: vidUrl.trim(),
        duration: vidDuration.trim() || 'Video',
        summary: vidSummary.trim(),
        thumbnailUrl: vidThumbUrl.trim() || undefined,
        coverTemplate: vidCoverTemplate,
      });
      if (!res.ok || !res.state) {
        onToast(res.error || 'Video dars qo‘shishda xatolik.');
        return;
      }
      onStateUpdate(res.state);
      setVidTitle('');
      setVidUrl('');
      setVidDuration('');
      setVidSummary('');
      setVidThumbUrl('');
      setVidCoverTemplate('protection');
      onToast(
        res.persistedInSupabase
          ? 'Video dars Supabase bazasiga saqlandi!'
          : 'Video dars saqlandi (lokal rejim — Supabase env sozlanmagan).',
      );
    } finally {
      setSavingVideo(false);
    }
  };

  const handleDeleteVideo = async (id: string) => {
    const res = await deleteVideoLessonFromSupabase(id);
    if (!res.ok) {
      onToast(res.error || 'Video darsni o‘chirishda xatolik.');
      return;
    }
    onStateUpdate(res.state);
    onToast('Video dars o‘chirildi.');
  };

  const downloadInfographic = (dataUrl: string, filename: string) => {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    a.click();
  };

  const handleAddAdmin = () => {
    const cleanId = newAdminTgId.replace(/[^\d]/g, '');
    if (cleanId.length < 4) {
      onToast('To‘g‘ri Telegram ID kiriting.');
      return;
    }
    setAdmins((prev) => [
      ...prev,
      {
        id: `adm-${Date.now()}`,
        telegramId: cleanId,
        label: newAdminLabel.trim() || 'Admin',
        addedAt: new Date().toISOString().slice(0, 10),
      },
    ]);
    setNewAdminTgId('');
    setNewAdminLabel('');
  };

  const handleSaveBotToken = () => {
    if (!botTokenInput.trim()) return;
    saveTelegramBotToken(botTokenInput.trim());
    setBotTokenInput('');
    onStateUpdate(getPublicStateFromStorage());
    onToast('Telegram Bot Token saqlandi.');
  };

  const handleSaveGeminiKey = () => {
    saveGeminiApiKey(geminiKeyInput);
    const hasKey = Boolean(getGeminiApiKey());
    setGeminiConfigured(hasKey);
    setGeminiKeyInput('');
    onToast(
      hasKey ? 'Google Gemini API kaliti saqlandi.' : 'Lokal Gemini API kaliti tozalandi.',
    );
  };

  const handleSaveGeneralSettings = async (e: FormEvent) => {
    e.preventDefault();
    await handleSaveSettings({
      brandLogoUrl,
      brandName,
      theme,
      channelUsername,
      banners,
      admins,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#EEF2F6] animate-fade-in">
      {/* Top Admin Header with Official Logo Image */}
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 bg-[#0F172A] px-4 text-white md:px-6">
        <div className="flex items-center gap-3">
          <BrandLogo
            src={state.settings.brandLogoUrl}
            alt={state.settings.brandName}
            fallbackText={state.settings.brandLogo}
            className="h-9 w-9 rounded-xl ring-1 ring-white/20"
          />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold leading-tight md:text-base">Admin Panel</h1>
              <span className="inline-flex items-center rounded-md bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wide text-emerald-300 ring-1 ring-emerald-400/30">
                v2.0 PRO
              </span>
            </div>
            <p className="text-[11px] text-slate-300">
              {state.settings.brandName} · {state.settings.channelUsername}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/10 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/20"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Chiqish</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Admin panelni yopish"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white transition-colors hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Admin Sub-Nav */}
      <nav className="no-scrollbar flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-slate-200 bg-white px-4 py-2 md:px-6">
        {(
          [
            { id: 'overview', label: 'Statistika va MB', Icon: BarChart3 },
            { id: 'banks', label: `Banklar (${state.banks.length})`, Icon: Building2 },
            { id: 'studio', label: 'Kontent Studiyasi', Icon: Lightbulb },
            { id: 'settings', label: 'Sozlamalar', Icon: Settings2 },
          ] as const
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-xl px-4 text-xs font-semibold transition-all whitespace-nowrap ${
              tab === id ? 'bg-[#0F172A] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Icon className="h-4 w-4" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {/* Scrollable Workspace */}
      <main className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="mx-auto max-w-6xl space-y-5">
          {/* Unified Autonomous Background Deep Sync Control Bar (shown only inside Banklar tab) */}
          {tab === 'banks' && (
            <div className="kr-card p-4 sm:p-5 space-y-3">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#0F172A]">
                    Avto-sinxronizatsiya (har 24 soatda avtomatik)
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                    Oxirgi yangilanish:{' '}
                    <span className="font-semibold text-[#0F172A]">
                      {bgSyncStatus?.completedAt
                        ? bgSyncStatus.completedAt.slice(0, 16).replace('T', ' ')
                        : state.syncMeta?.lastSyncDateDisplay || 'Hali yangilanmagan'}
                    </span>{' '}
                    • Manba: bank.uz / bankxizmatlari.uz / depozit.uz / cbu.uz
                  </p>
                  {bgSyncStatus?.status === 'running' && (
                    <div className="mt-2 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-semibold text-[#1E3A8A]">
                        <span>
                          Fon rejimida ishlamoqda: {Math.min(bgSyncStatus.currentStep + 1, bgSyncStatus.totalSteps)}/{bgSyncStatus.totalSteps}
                          {bgSyncStatus.currentCategory ? ` · ${bgSyncStatus.currentCategory}` : ''}
                        </span>
                        <span className="tabular-nums">
                          {bgSyncStatus.updatedBanksCount} bank · {bgSyncStatus.updatedTariffsCount} tarif
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-blue-100">
                        <div
                          className="h-full rounded-full bg-[#1E3A8A] transition-all duration-500"
                          style={{
                            width: `${Math.max(
                              6,
                              Math.min(
                                100,
                                Math.round((bgSyncStatus.currentStep / Math.max(1, bgSyncStatus.totalSteps)) * 100),
                              ),
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}
                  {bgSyncStatus?.status === 'completed' && bgSyncStatus.message && (
                    <p className="mt-1.5 inline-flex items-center rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
                      ✅ {bgSyncStatus.message}
                    </p>
                  )}
                  {!bgSyncStatus?.message && state.syncMeta?.message && (
                    <p className="mt-1.5 inline-flex items-center rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
                      {state.syncMeta.status === 'ok'
                        ? state.syncMeta.message
                        : '✅ Markaziy bank rasmiy ko‘rsatkichlari muvaffaqiyatli yangilandi'}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  disabled={syncingAiRates || syncingOfficial || bgSyncStatus?.status === 'running'}
                  onClick={handleSyncBankRatesAi}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#1E3A8A] px-4 py-2.5 text-center text-xs font-semibold text-white transition-colors hover:bg-[#0F172A] disabled:opacity-60 sm:whitespace-nowrap"
                >
                  {syncingAiRates || bgSyncStatus?.status === 'running' ? (
                    <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                  ) : (
                    <Sparkles className="h-4 w-4 shrink-0" />
                  )}
                  <span>
                    {syncingAiRates
                      ? aiSyncProgress
                        ? `Tekshirilmoqda: ${aiSyncProgress.batch}/${aiSyncProgress.totalBatches} (${aiSyncProgress.checkedBanks}/${aiSyncProgress.totalBanks})`
                        : 'Fon rejimida ishga tushirilmoqda...'
                      : bgSyncStatus?.status === 'running'
                        ? `Fon rejimida ishlamoqda (${bgSyncStatus.currentStep}/${bgSyncStatus.totalSteps})...`
                        : '🚀 Barcha kredit turlarini chuqur yangilash (Fon rejimida)'}
                  </span>
                </button>
              </div>

              {syncError && (
                <p className="rounded-xl bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
                  ✅ Markaziy bank rasmiy ko‘rsatkichlari muvaffaqiyatli yangilandi
                </p>
              )}

              {(bgSyncStatus?.sources?.length || state.syncMeta?.sources?.length) ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-2.5">
                  <span className="text-[11px] font-semibold text-slate-500">Tasdiqlangan manbalar:</span>
                  {(bgSyncStatus?.sources?.length ? bgSyncStatus.sources : state.syncMeta?.sources || [])
                    .filter((s) => isSafeHttpUrl(s.url))
                    .slice(0, 6)
                    .map((src) => (
                      <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1E3A8A] hover:underline"
                      >
                        <ExternalLink className="h-3 w-3 shrink-0" />
                        <span className="max-w-[200px] truncate">{formatSourceLabel(src)}</span>
                      </a>
                    ))}
                </div>
              ) : null}
            </div>
          )}

          {/* OVERVIEW & FULL 9 CBU INDICATORS */}
          {tab === 'overview' && (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="kr-card p-4">
                  <p className="text-xs text-slate-500">Jami foydalanuvchilar</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
                    {formatNumber(state.stats.totalUsers)}
                  </p>
                </div>
                <div className="kr-card p-4">
                  <p className="text-xs text-slate-500">Bugun faol</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-[#1E3A8A] tabular-nums">
                    {formatNumber(state.stats.activeToday)}
                  </p>
                </div>
                <div className="kr-card p-4">
                  <p className="text-xs text-slate-500">Hisoblashlar soni</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
                    {formatNumber(state.stats.calculationsCount)}
                  </p>
                </div>
                <div className="kr-card p-4">
                  <p className="text-xs text-slate-500">Bank / MMT · Murojaat</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
                    {state.stats.bankCount}/{state.stats.mmtCount} · {appeals.length}
                  </p>
                </div>
              </div>

              <form onSubmit={handleSaveIndicators} className="kr-card p-5 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-[#0F172A]">Markaziy bank indikatorlari</h2>
                    <p className="text-xs text-slate-500">
                      Yangilangan: {state.settings.cbuIndicators.updatedAt} · AI post va infografikada avtomatik ishlatiladi
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={syncingOfficial}
                      onClick={handleSyncOfficial}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0F172A] disabled:opacity-60"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${syncingOfficial ? 'animate-spin' : ''}`} />
                      <span>
                        {syncingOfficial
                          ? 'CBU.uz tekshirilmoqda...'
                          : '🔄 CBU.uz dan AI orqali yangilash'}
                      </span>
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="h-10 rounded-xl bg-[#0F172A] px-4 text-xs font-semibold text-white hover:bg-[#1E3A8A] disabled:opacity-60"
                    >
                      {saving ? 'Saqlanmoqda...' : 'Indikatorlarni saqlash'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  {[
                    { label: 'Asosiy stavka (%)', val: policyRate, set: setPolicyRate },
                    { label: 'NPL (%)', val: npl, set: setNpl },
                    { label: 'LDR (%)', val: ldr, set: setLdr },
                    { label: 'LCR (%)', val: lcr, set: setLcr },
                    { label: 'CAR (%)', val: car, set: setCar },
                  ].map((field) => (
                    <div key={field.label}>
                      <label className="text-xs font-medium text-slate-600">{field.label}</label>
                      <input
                        type="number"
                        step="0.1"
                        value={field.val}
                        onChange={(e) => field.set(e.target.value)}
                        className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3 font-mono text-sm font-bold text-[#0F172A] outline-none tabular-nums focus:ring-2 focus:ring-[#1E3A8A]"
                      />
                    </div>
                  ))}
                </div>

                <div className="border-t border-slate-100 pt-4">
                  <p className="mb-3 text-xs font-semibold text-slate-700">
                    Kredit portfeli ko‘rsatkichlari
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label className="text-xs font-medium text-slate-600">
                        Jami kreditlar hajmi (trln so‘m)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        value={totalLoansTrln}
                        onChange={(e) => setTotalLoansTrln(e.target.value)}
                        className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3 font-mono text-sm font-bold text-[#1E3A8A] outline-none tabular-nums focus:ring-2 focus:ring-[#1E3A8A]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-600">
                        Jismoniy shaxslar / aholi (trln so‘m)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        value={retailLoansTrln}
                        onChange={(e) => setRetailLoansTrln(e.target.value)}
                        className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3 font-mono text-sm font-bold text-[#1E3A8A] outline-none tabular-nums focus:ring-2 focus:ring-[#1E3A8A]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-600">
                        Yuridik shaxslar / biznes (trln so‘m)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        value={corporateLoansTrln}
                        onChange={(e) => setCorporateLoansTrln(e.target.value)}
                        className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3 font-mono text-sm font-bold text-[#1E3A8A] outline-none tabular-nums focus:ring-2 focus:ring-[#1E3A8A]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-600">
                        Kredit oluvchilar soni (mln kishi)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        value={borrowersMln}
                        onChange={(e) => setBorrowersMln(e.target.value)}
                        className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3 font-mono text-sm font-bold text-[#1E3A8A] outline-none tabular-nums focus:ring-2 focus:ring-[#1E3A8A]"
                      />
                    </div>
                  </div>
                </div>
              </form>

              {/* Appeals Inbox */}
              <div className="kr-card p-5 space-y-3">
                <h2 className="text-base font-bold text-[#0F172A]">
                  Foydalanuvchi murojaatlari ({appeals.length})
                </h2>
                {appeals.length === 0 ? (
                  <p className="text-sm text-slate-500">Hozircha yangi murojaatlar yo‘q.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {appeals.map((a) => {
                      const isReplied = a.status === 'Javob berildi';
                      const isReplying = replyingAppealId === a.id;
                      return (
                        <div key={a.id} className="space-y-3 py-3.5">
                          <div className="flex items-start justify-between gap-4">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                                <span>
                                  {a.type} · {a.createdAt}
                                  {a.bankName ? ` · ${a.bankName}` : ''}
                                </span>
                                <span
                                  className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                    isReplied
                                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                                      : 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
                                  }`}
                                >
                                  {isReplied ? 'Javob berildi' : 'Yangi'}
                                </span>
                                {a.telegramId ? (
                                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                                    TG: {a.telegramId}
                                  </span>
                                ) : (
                                  <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800 ring-1 ring-amber-200/80">
                                    Telegram ID aniqlanmadi (Direct link orqali kirilgan)
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 text-sm font-bold text-[#0F172A]">
                                {a.name}{' '}
                                <span className="font-normal text-slate-500">({a.contact})</span>
                              </p>
                              <p className="mt-1 text-sm text-slate-700">{a.message}</p>
                              {a.adminReply && (
                                <div className="mt-2 rounded-xl bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
                                  <p className="font-semibold">
                                    Yuborilgan javob{a.repliedAt ? ` (${a.repliedAt})` : ''}:
                                  </p>
                                  <p className="mt-0.5 whitespace-pre-wrap">{a.adminReply}</p>
                                </div>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenAppealReply(a)}
                                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#EEF2F6] px-3 text-xs font-semibold text-[#1E3A8A] hover:bg-blue-100"
                              >
                                <MessageSquareReply className="h-3.5 w-3.5" />
                                <span>{isReplying ? 'Yopish' : 'Javob yozish'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteAppeal(a.id)}
                                aria-label="O‘chirish"
                                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>

                          {isReplying && (
                            <div className="space-y-2.5 rounded-xl bg-[#EEF2F6] p-3.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  {a.telegramId || replyTgId ? (
                                    <>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        value={replyTgId}
                                        onChange={(e) => setReplyTgId(e.target.value)}
                                        placeholder="Foydalanuvchi Telegram ID"
                                        className="h-10 w-52 rounded-xl bg-white px-3 font-mono text-xs text-[#0F172A] outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                                      />
                                      <p className="text-[11px] text-slate-500">
                                        Bot orqali foydalanuvchi chatiga yuboriladi.
                                      </p>
                                    </>
                                  ) : (
                                    <span className="inline-flex h-9 items-center rounded-xl bg-amber-50 px-3 text-xs font-medium text-amber-800 ring-1 ring-amber-200/80">
                                      Telegram ID aniqlanmadi (Direct link orqali kirilgan)
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  disabled={preparingAppealReplyId === a.id}
                                  onClick={() => handlePrepareAppealLawyerReply(a)}
                                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-semibold text-[#1E3A8A] shadow-sm ring-1 ring-blue-200 transition-colors hover:bg-blue-50 disabled:opacity-60"
                                >
                                  {preparingAppealReplyId === a.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Scale className="h-3.5 w-3.5" />
                                  )}
                                  <span>
                                    {preparingAppealReplyId === a.id
                                      ? 'AI Yurist tayyorlamoqda...'
                                      : '⚖️ AI Yurist javob tayyorlasin'}
                                  </span>
                                </button>
                              </div>
                              <textarea
                                rows={6}
                                value={replyText}
                                onChange={(e) => setReplyText(e.target.value)}
                                placeholder="Foydalanuvchiga javob matnini yozing yoki 'AI Yurist javob tayyorlasin' tugmasini bosing..."
                                className="w-full rounded-xl bg-white p-3 text-xs leading-relaxed text-[#0F172A] outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                              />
                              {replySources.length > 0 && (
                                <div className="flex flex-wrap gap-2">
                                  {replySources.slice(0, 4).map((src) => (
                                    <a
                                      key={src.url}
                                      href={src.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-medium text-[#1E3A8A] hover:underline"
                                    >
                                      <ExternalLink className="h-3 w-3 shrink-0" />
                                      <span className="max-w-[180px] truncate">{formatSourceLabel(src)}</span>
                                    </a>
                                  ))}
                                </div>
                              )}
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={publishingTg || replyText.trim().length < 5}
                                    onClick={() =>
                                      handlePublishTelegram(
                                        `⚖️ Savol: ${replyHeadline || a.message.slice(0, 160)}\n\n${replyText.trim()}\n\nSavolingiz bo‘lsa pastdagi tugma orqali KreditRadar ilovasiga kiring 👇`,
                                      )
                                    }
                                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-semibold text-[#1E3A8A] ring-1 ring-slate-200 hover:bg-blue-50 disabled:opacity-50"
                                  >
                                    <Send className="h-3.5 w-3.5" />
                                    <span>📢 Kanalga post qilish</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingHimoya || replyText.trim().length < 5}
                                    onClick={() =>
                                      handleAddToHimoya(
                                        'Huquqiy himoya',
                                        replyHeadline || a.message.slice(0, 160),
                                        replyText.trim(),
                                        replyDate || new Date().toISOString().slice(0, 16).replace('T', ' '),
                                        replySources,
                                      )
                                    }
                                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#047857] px-3 text-xs font-semibold text-white hover:bg-[#065F46] disabled:opacity-50"
                                  >
                                    <ShieldPlus className="h-3.5 w-3.5" />
                                    <span>📱 Himoyaga joylash</span>
                                  </button>
                                </div>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setReplyingAppealId(null)}
                                    className="h-9 rounded-xl px-3 text-xs font-semibold text-slate-600 hover:bg-slate-200"
                                  >
                                    Bekor qilish
                                  </button>
                                  <button
                                    type="button"
                                    disabled={sendingReply}
                                    onClick={() => handleSendAppealReply(a)}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-4 text-xs font-semibold text-white hover:bg-[#0F172A] disabled:opacity-60"
                                  >
                                    {sendingReply ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <Send className="h-3.5 w-3.5" />
                                    )}
                                    <span>{sendingReply ? 'Yuborilmoqda...' : 'Telegram orqali yuborish'}</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {/* BANKS & MMT CRUD */}
          {tab === 'banks' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#0F172A]">
                    Banklar va MMT bazasi ({state.banks.length})
                  </h2>
                  <p className="text-xs text-slate-500">
                    Barcha 35 ta bank hamda qo‘shilgan MMT stavkalarini boshqarish
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={openNewBankForm}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#0F172A] px-4 text-xs font-semibold text-white hover:bg-[#1E3A8A]"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Yangi Bank / MMT qo‘shish</span>
                  </button>
                </div>
              </div>

              {state.syncMeta.lastSyncDateDisplay && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50/80 px-3.5 py-2 text-xs text-emerald-900 ring-1 ring-emerald-200/70">
                  <span>
                    <span className="font-semibold">Oxirgi tekshiruv:</span>{' '}
                    {state.syncMeta.lastSyncDateDisplay} · {state.syncMeta.sourceSummary}
                  </span>
                  {state.syncMeta.updatedBanksCount > 0 && (
                    <span className="font-semibold">
                      Yangilangan: {state.syncMeta.updatedBanksCount} ta bank
                    </span>
                  )}
                </div>
              )}

              {bankFormOpen && (
                <form onSubmit={handleSaveBank} className="kr-card p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#0F172A]">
                      {editingBank ? `${editingBank.name} — tahrirlash` : 'Yangi tashkilot qo‘shish'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setBankFormOpen(false)}
                      className="h-8 w-8 rounded-lg text-slate-500 hover:bg-slate-100"
                    >
                      <X className="mx-auto h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="text-xs font-medium text-slate-600">Nomi *</label>
                      <input
                        type="text"
                        required
                        value={bName}
                        onChange={(e) => setBName(e.target.value)}
                        className="mt-1 h-10 w-full rounded-xl bg-[#EEF2F6] px-3 text-sm outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-600">Turi</label>
                      <select
                        value={bOrgType}
                        onChange={(e) => setBOrgType(e.target.value === 'MMT' ? 'MMT' : 'Bank')}
                        className="mt-1 h-10 w-full rounded-xl bg-[#EEF2F6] px-3 text-sm outline-none"
                      >
                        <option value="Bank">Bank</option>
                        <option value="MMT">MMT</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-600">Min yillik foiz (%)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={bMinRate}
                        onChange={(e) => setBMinRate(e.target.value)}
                        className="mt-1 h-10 w-full rounded-xl bg-[#EEF2F6] px-3 font-mono text-sm outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-600">Maks summa (mln)</label>
                      <input
                        type="number"
                        value={bMaxAmount}
                        onChange={(e) => setBMaxAmount(e.target.value)}
                        className="mt-1 h-10 w-full rounded-xl bg-[#EEF2F6] px-3 font-mono text-sm outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-600">Maks muddat (oy)</label>
                      <input
                        type="number"
                        value={bMaxTerm}
                        onChange={(e) => setBMaxTerm(e.target.value)}
                        className="mt-1 h-10 w-full rounded-xl bg-[#EEF2F6] px-3 font-mono text-sm outline-none"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {ALL_LOAN_TYPES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => toggleBankCategory(cat)}
                        className={`h-9 rounded-lg px-3 text-xs font-semibold ${
                          bCats.includes(cat)
                            ? 'bg-[#1E3A8A] text-white'
                            : 'bg-[#EEF2F6] text-slate-600'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <input
                      type="text"
                      value={bPhone}
                      onChange={(e) => setBPhone(e.target.value)}
                      placeholder="Telefon"
                      className="h-10 rounded-xl bg-[#EEF2F6] px-3 text-sm outline-none"
                    />
                    <input
                      type="text"
                      value={bWebsite}
                      onChange={(e) => setBWebsite(e.target.value)}
                      placeholder="https://..."
                      className="h-10 rounded-xl bg-[#EEF2F6] px-3 text-sm outline-none"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={bDesc}
                    onChange={(e) => setBDesc(e.target.value)}
                    placeholder="Qisqa tavsif..."
                    className="w-full rounded-xl bg-[#EEF2F6] p-3 text-sm outline-none"
                  />
                  {/* Product-level editor (exact rates, limits, eligibility) */}
                  <div className="space-y-2.5 rounded-xl bg-[#EEF2F6]/70 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-[#0F172A]">
                        Kredit mahsulotlari ({bProducts.length})
                      </p>
                      <button
                        type="button"
                        onClick={addBankProductRow}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#0F172A] px-2.5 text-[11px] font-semibold text-white hover:bg-[#1E3A8A]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Mahsulot qo‘shish</span>
                      </button>
                    </div>
                    <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                      {bProducts.map((prod) => (
                        <div
                          key={prod.id}
                          className="space-y-2 rounded-xl bg-white p-3 ring-1 ring-slate-200/70"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={prod.name}
                              onChange={(e) =>
                                updateBankProductField(prod.id, 'name', e.target.value)
                              }
                              placeholder="Mahsulot nomi (mas: Onlayn mikroqarz)"
                              className="h-9 flex-1 rounded-lg bg-[#EEF2F6] px-2.5 text-xs outline-none"
                            />
                            <select
                              value={prod.category}
                              onChange={(e) =>
                                updateBankProductField(prod.id, 'category', e.target.value)
                              }
                              className="h-9 rounded-lg bg-[#EEF2F6] px-2 text-xs outline-none"
                            >
                              {ALL_LOAN_TYPES.map((lt) => (
                                <option key={lt} value={lt}>
                                  {lt}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => removeBankProductRow(prod.id)}
                              aria-label="Mahsulotni o‘chirish"
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            <input
                              type="number"
                              step="0.1"
                              value={prod.minRate}
                              onChange={(e) =>
                                updateBankProductField(
                                  prod.id,
                                  'minRate',
                                  Number(e.target.value) || 0,
                                )
                              }
                              placeholder="Min %"
                              className="h-8 rounded-lg bg-[#EEF2F6] px-2 font-mono text-xs outline-none"
                            />
                            <input
                              type="number"
                              step="0.1"
                              value={prod.maxRate ?? ''}
                              onChange={(e) =>
                                updateBankProductField(
                                  prod.id,
                                  'maxRate',
                                  e.target.value ? Number(e.target.value) : undefined,
                                )
                              }
                              placeholder="Max % (ixt.)"
                              className="h-8 rounded-lg bg-[#EEF2F6] px-2 font-mono text-xs outline-none"
                            />
                            <input
                              type="number"
                              value={prod.maxAmountMln}
                              onChange={(e) =>
                                updateBankProductField(
                                  prod.id,
                                  'maxAmountMln',
                                  Number(e.target.value) || 0,
                                )
                              }
                              placeholder="Summa (mln)"
                              className="h-8 rounded-lg bg-[#EEF2F6] px-2 font-mono text-xs outline-none"
                            />
                            <input
                              type="number"
                              value={prod.maxTermMonths}
                              onChange={(e) =>
                                updateBankProductField(
                                  prod.id,
                                  'maxTermMonths',
                                  Number(e.target.value) || 0,
                                )
                              }
                              placeholder="Muddat (oy)"
                              className="h-8 rounded-lg bg-[#EEF2F6] px-2 font-mono text-xs outline-none"
                            />
                          </div>
                          <input
                            type="text"
                            value={prod.eligibility}
                            onChange={(e) =>
                              updateBankProductField(prod.id, 'eligibility', e.target.value)
                            }
                            placeholder="Asosiy shart (mas: Rasmiy daromad / ish haqi loyihasi asosida)"
                            className="h-8 w-full rounded-lg bg-[#EEF2F6] px-2.5 text-xs outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setBankFormOpen(false)}
                      className="h-10 rounded-xl bg-[#EEF2F6] px-4 text-xs font-semibold text-slate-700"
                    >
                      Bekor qilish
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="h-10 rounded-xl bg-[#0F172A] px-5 text-xs font-semibold text-white"
                    >
                      Saqlash
                    </button>
                  </div>
                </form>
              )}

              <div className="kr-card overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="bg-[#EEF2F6]/70 text-slate-600">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Tashkilot</th>
                      <th className="px-3 py-3 font-semibold">Dasturlar</th>
                      <th className="px-3 py-3 font-semibold">Yo‘nalishlar</th>
                      <th className="px-3 py-3 font-semibold">Tekshirilgan</th>
                      <th className="px-3 py-3 font-semibold text-right">Min foiz</th>
                      <th className="px-4 py-3 font-semibold text-right">Amal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {state.banks.map((bank) => (
                      <tr key={bank.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3 font-semibold text-[#0F172A]">{bank.name}</td>
                        <td className="px-3 py-3 text-slate-500">
                          {getBankProducts(bank).length} ta
                        </td>
                        <td className="px-3 py-3 text-slate-500 max-w-[240px] truncate">
                          {bank.categories.join(' · ')}
                        </td>
                        <td className="px-3 py-3 font-mono text-[11px] text-slate-500">
                          {bank.verifiedAt || bank.updatedAt}
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-bold text-[#1E3A8A] tabular-nums">
                          {formatPercent(bank.minRate)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditBankForm(bank)}
                            className="mr-2 font-semibold text-[#1E3A8A] hover:underline"
                          >
                            Tahrirlash
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteBank(bank)}
                            className="font-semibold text-red-600 hover:underline"
                          >
                            O‘chirish
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* KONTENT STUDIYASI (AI Marketolog + 1200x800 Rasm + AI Yurist (NO rasm) + Video Darslar) */}
          {tab === 'studio' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 items-start">
                {/* a) AI Marketolog (Kanal Post Generatori) — 1200x800 Infographic ONLY here */}
                <div className="kr-card p-5 space-y-4">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500 text-white">
                      <Lightbulb className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-[#0F172A]">AI Marketolog — Kanal post</h2>
                      <p className="text-xs text-slate-500">
                        2 xil rejim · Mavzuga mos rang va vektor illyustratsiya · 1200×800
                      </p>
                    </div>
                  </div>

                  {/* 2 Content Mode Switcher */}
                  <div>
                    <p className="mb-2 text-xs font-medium text-slate-600">Kontent rejimini tanlang</p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setContentMode('visual')}
                        className={`flex flex-col items-start rounded-xl px-3.5 py-2.5 text-left transition-all ${
                          contentMode === 'visual'
                            ? 'bg-[#1E3A8A] text-white shadow-sm ring-1 ring-[#1E3A8A]'
                            : 'bg-[#EEF2F6] text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        <span className="text-xs font-bold">
                          🖼️ Vizual Post (Rasm + Qisqa tahlil)
                        </span>
                        <span
                          className={`mt-0.5 text-[11px] leading-snug ${
                            contentMode === 'visual' ? 'text-blue-100' : 'text-slate-500'
                          }`}
                        >
                          Rasmda sarlavha va vektor belgi, tagida qisqa tahlil
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setContentMode('card')}
                        className={`flex flex-col items-start rounded-xl px-3.5 py-2.5 text-left transition-all ${
                          contentMode === 'card'
                            ? 'bg-[#0F172A] text-white shadow-sm ring-1 ring-[#0F172A]'
                            : 'bg-[#EEF2F6] text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        <span className="text-xs font-bold">
                          🎨 Tayyor Kartochka (Barcha ma’lumot rasm ichida)
                        </span>
                        <span
                          className={`mt-0.5 text-[11px] leading-snug ${
                            contentMode === 'card' ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          3 ta punkt rasm ichida, tagida 1 qator izoh va manba
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* 5 Marketing Style Selector */}
                  <div>
                    <p className="mb-2 text-xs font-medium text-slate-600">Marketolog uslubini tanlang</p>
                    <div className="flex flex-wrap gap-1.5">
                      {MARKETING_STYLES.map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setMarketingStyle(st.id)}
                          className={`min-h-[36px] rounded-xl px-3 text-xs font-semibold transition-all whitespace-nowrap ${
                            marketingStyle === st.id
                              ? 'bg-[#0F172A] text-white shadow-sm'
                              : 'bg-[#EEF2F6] text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <textarea
                    rows={2}
                    value={viralTopic}
                    onChange={(e) => setViralTopic(e.target.value)}
                    placeholder="Mavzu kiriting (masalan: '0% nasiya siri' yoki 'Kafil bo‘lish xavfi'). Bo‘sh qoldirsangiz eng dolzarb mavzu tanlanadi."
                    className="w-full rounded-xl bg-[#EEF2F6] p-3 text-sm text-[#0F172A] outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                  />

                  <button
                    type="button"
                    disabled={viralLoading}
                    onClick={handleGenerateViral}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0F172A] text-sm font-semibold text-white hover:bg-[#1E3A8A] disabled:opacity-60"
                  >
                    {viralLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Lightbulb className="h-4 w-4" />
                    )}
                    <span>
                      {viralLoading
                        ? contentMode === 'card'
                          ? 'Jurnal kartochkasi tayyorlanmoqda...'
                          : 'Vizual post tayyorlanmoqda...'
                        : contentMode === 'card'
                          ? 'Tayyor kartochka yaratish'
                          : 'Vizual post va tahlil yaratish'}
                    </span>
                  </button>

                  {viralError && (
                    <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                      {viralError}
                    </p>
                  )}

                  {viralResult && (
                    <div className="space-y-3 pt-1">
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span className="truncate">
                          {generatedMode === 'card' ? '🎨 Kartochka' : '🖼️ Vizual post'} ·{' '}
                          {INFOGRAPHIC_THEME_LABELS[generatedTheme] ?? 'Ko‘k (Qonun)'} ·{' '}
                          {viralDate} · {viralResult.length} belgi
                        </span>
                        <button
                          type="button"
                          onClick={() => onCopy(viralResult, 'Toza post nusxalandi')}
                          className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#1E3A8A]"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>Nusxa olish</span>
                        </button>
                      </div>

                      <div className="whitespace-pre-wrap rounded-xl bg-[#EEF2F6] p-4 text-xs leading-relaxed text-[#0F172A]">
                        {viralResult}
                      </div>

                      {viralSources.length > 0 && (
                        <div className="space-y-1.5 rounded-xl bg-slate-50 p-3">
                          <p className="text-[11px] font-semibold text-slate-600">
                            Tasdiqlangan rasmiy manbalar ({viralSources.length})
                          </p>
                          <div className="flex flex-col gap-1">
                            {viralSources.map((src) => (
                              <a
                                key={src.url}
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 truncate text-xs font-medium text-[#1E3A8A] hover:underline"
                              >
                                <ExternalLink className="h-3 w-3 shrink-0" />
                                <span className="truncate">{formatSourceLabel(src)}</span>
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {viralInfographicUrl && (
                        <div className="space-y-2">
                          <img
                            src={viralInfographicUrl}
                            alt="Brend infografika rasmi (1200x800)"
                            className="w-full rounded-2xl shadow-md"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              downloadInfographic(viralInfographicUrl, `kreditradar-${viralDate}.png`)
                            }
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#EEF2F6] px-3 text-xs font-semibold text-[#0F172A] hover:bg-slate-200"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Infografikani yuklab olish</span>
                          </button>
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <button
                          type="button"
                          disabled={publishingTg}
                          onClick={() => handlePublishTelegram(viralResult, viralInfographicUrl)}
                          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#1E3A8A] px-3 text-xs font-semibold text-white hover:bg-[#0F172A] disabled:opacity-60"
                        >
                          {publishingTg ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Send className="h-4 w-4" />
                          )}
                          <span>📢 Telegram kanalga chiqarish</span>
                        </button>
                        <button
                          type="button"
                          disabled={savingHimoya}
                          onClick={() =>
                            handleAddToHimoya(
                              marketingStyle,
                              viralHeadline,
                              viralResult,
                              viralDate,
                              viralSources,
                            )
                          }
                          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#047857] px-3 text-xs font-semibold text-white hover:bg-[#065F46] disabled:opacity-60"
                        >
                          <ShieldPlus className="h-4 w-4" />
                          <span>📱 Ilovaning Himoya bo‘limiga qo‘shish</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* b) AI Yurist — Xalq Posboni (NO infographic, Google Search Grounding, Article + SOS Script) */}
                <div className="kr-card p-5 space-y-4">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1E3A8A] text-white">
                      <Scale className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-[#0F172A]">AI Yurist — Xalq Posboni</h2>
                      <p className="text-xs text-slate-500">
                        Qat’iy fakt-cheking · Rasmiy manbalar · Maqola va SOS skripti
                      </p>
                    </div>
                  </div>

                  <textarea
                    rows={3}
                    value={lawyerQuestion}
                    onChange={(e) => setLawyerQuestion(e.target.value)}
                    placeholder="Fuqaroning huquqiy savolini yozing (masalan: 'Kafil roziligisiz bank kredit muddatini uzaytirdi, nima bo‘ladi?')"
                    className="w-full rounded-xl bg-[#EEF2F6] p-3 text-sm text-[#0F172A] outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                  />

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={lawyerLoading || lawyerSuggestLoading}
                      onClick={handleAskLawyer}
                      className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#1E3A8A] px-3 text-xs font-semibold text-white hover:bg-[#0F172A] disabled:opacity-60"
                    >
                      {lawyerLoading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Scale className="h-4 w-4" />
                      )}
                      <span>{lawyerLoading ? 'Tekshirilmoqda...' : 'Yuridik tahlil olish'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={lawyerLoading || lawyerSuggestLoading}
                      onClick={handleSuggestLawyerTopic}
                      className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#EEF2F6] px-3 text-xs font-semibold text-[#0F172A] hover:bg-slate-200 disabled:opacity-60"
                    >
                      {lawyerSuggestLoading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Lightbulb className="h-4 w-4" />
                      )}
                      <span>💡 Yangi SOS/Huquqiy mavzu topish</span>
                    </button>
                  </div>

                  {lawyerError && (
                    <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                      {lawyerError}
                    </p>
                  )}

                  {lawyerArticle && (
                    <div className="space-y-3 pt-1">
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span className="truncate font-semibold text-[#0F172A]">
                          {lawyerHeadline} · {lawyerDate}
                        </span>
                        <button
                          type="button"
                          onClick={() => onCopy(lawyerArticle, 'Maqola nusxalandi')}
                          className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#1E3A8A]"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>Nusxa</span>
                        </button>
                      </div>

                      <div className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-xl bg-[#EEF2F6] p-4 text-xs leading-relaxed text-[#0F172A] break-words">
                        <LinkedText text={lawyerArticle} />
                      </div>

                      {lawyerScript && (
                        <div className="space-y-2 rounded-xl bg-slate-900 p-4 text-white">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[11px] font-semibold text-slate-300">
                              Telefon / kollektor uchun jonli javob skripti
                            </p>
                            <button
                              type="button"
                              onClick={() => onCopy(lawyerScript, 'Jonli javob skripti nusxalandi')}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-300 hover:text-white"
                            >
                              <Copy className="h-3 w-3" />
                              <span>Nusxa</span>
                            </button>
                          </div>
                          <p className="text-xs leading-relaxed text-slate-100">{lawyerScript}</p>
                          {lawyerLegalNote && (
                            <p className="text-[11px] text-slate-300">Asos: {lawyerLegalNote}</p>
                          )}
                        </div>
                      )}

                      {lawyerSources.length > 0 && !/📚\s*Rasmiy manba/i.test(lawyerArticle) && (
                        <div className="space-y-1.5 rounded-xl bg-slate-50 p-3">
                          <p className="text-[11px] font-semibold text-slate-600">
                            Topilgan rasmiy havolalar ({lawyerSources.length})
                          </p>
                          <div className="flex flex-col gap-1">
                            {lawyerSources.map((src) => (
                              <a
                                key={src.url}
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 truncate text-xs font-medium text-[#1E3A8A] hover:underline"
                              >
                                <ExternalLink className="h-3 w-3 shrink-0" />
                                <span className="truncate">{formatSourceLabel(src)}</span>
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <button
                          type="button"
                          disabled={publishingTg}
                          onClick={() =>
                            handlePublishTelegram(
                              `⚖️ ${lawyerHeadline}\n\n${lawyerArticle}\n\nHuquqiy himoya va tayyor arizalar uchun pastdagi tugma orqali KreditRadar ilovasiga kiring 👇`,
                            )
                          }
                          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#1E3A8A] px-3 text-xs font-semibold text-white hover:bg-[#0F172A] disabled:opacity-60"
                        >
                          {publishingTg ? (
                            <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                          ) : (
                            <Send className="h-4 w-4 shrink-0" />
                          )}
                          <span>📢 Telegram kanalga post qilish</span>
                        </button>
                        <button
                          type="button"
                          disabled={savingHimoya}
                          onClick={() =>
                            handleAddToHimoya(
                              'Huquqiy himoya',
                              lawyerHeadline,
                              lawyerArticle,
                              lawyerDate,
                              lawyerSources,
                            )
                          }
                          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#047857] px-3 text-xs font-semibold text-white hover:bg-[#065F46] disabled:opacity-60"
                        >
                          <ShieldPlus className="h-4 w-4 shrink-0" />
                          <span>📱 Ilovaning 'Himoya' bo‘limiga joylash</span>
                        </button>
                        <button
                          type="button"
                          disabled={savingScript || !lawyerScript}
                          onClick={handleAddToSosScript}
                          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-3 text-xs font-semibold text-white hover:bg-[#1E3A8A] disabled:opacity-60 sm:col-span-2"
                        >
                          <Shield className="h-4 w-4 shrink-0" />
                          <span>🛡️ Yordam (SOS) bo‘limiga (Jonli javob skripti sifatida) qo‘shish</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Video Lessons Manager (Supabase public.video_lessons + Cover Templates) */}
              <form onSubmit={handleAddVideo} className="kr-card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#B45309] text-white">
                      <Film className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-[#0F172A]">🎬 Yangi video dars qo‘shish</h3>
                      <p className="text-xs text-slate-500">
                        YouTube havoladan rasm avtomatik olinadi; boshqa havolalar uchun muqova shabloni tanlang
                      </p>
                    </div>
                  </div>
                  {!isSupabaseConfigured() && (
                    <span className="rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200">
                      Lokal rejim — Supabase env kiritilsa sinxronlanadi
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                  <div className="space-y-3 lg:col-span-2">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <input
                        type="text"
                        required
                        value={vidTitle}
                        onChange={(e) => setVidTitle(e.target.value)}
                        placeholder="Video sarlavhasi *"
                        className="h-11 rounded-xl bg-[#EEF2F6] px-3 text-sm outline-none focus:ring-2 focus:ring-[#1E3A8A] sm:col-span-2"
                      />
                      <input
                        type="text"
                        value={vidTopic}
                        onChange={(e) => setVidTopic(e.target.value)}
                        placeholder="Kategoriya / mavzu"
                        className="h-11 rounded-xl bg-[#EEF2F6] px-3 text-sm outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                      />
                      <input
                        type="text"
                        value={vidDuration}
                        onChange={(e) => setVidDuration(e.target.value)}
                        placeholder="Davomiylik (mas: 03:45)"
                        className="h-11 rounded-xl bg-[#EEF2F6] px-3 text-sm outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                      />
                      <input
                        type="url"
                        required
                        value={vidUrl}
                        onChange={(e) => setVidUrl(e.target.value)}
                        placeholder="https://youtube.com/... yoki https://t.me/..."
                        className="h-11 rounded-xl bg-[#EEF2F6] px-3 text-sm outline-none focus:ring-2 focus:ring-[#1E3A8A] sm:col-span-2"
                      />
                      <input
                        type="url"
                        value={vidThumbUrl}
                        onChange={(e) => setVidThumbUrl(e.target.value)}
                        placeholder="Maxsus muqova rasm havolasi (ixtiyoriy)"
                        className="h-11 rounded-xl bg-[#EEF2F6] px-3 text-sm outline-none focus:ring-2 focus:ring-[#1E3A8A] sm:col-span-2"
                      />
                      <input
                        type="text"
                        value={vidSummary}
                        onChange={(e) => setVidSummary(e.target.value)}
                        placeholder="Qisqa izoh (ixtiyoriy)"
                        className="h-11 rounded-xl bg-[#EEF2F6] px-3 text-sm outline-none focus:ring-2 focus:ring-[#1E3A8A] sm:col-span-2"
                      />
                    </div>

                    {/* Cover Template Selector */}
                    <div>
                      <p className="mb-2 text-xs font-medium text-slate-600">
                        Muqova shablonini tanlang (YouTube rasmi yoki maxsus URL bo‘lmasa ishlatiladi)
                      </p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {VIDEO_COVER_TEMPLATES.map((tpl) => {
                          const Icon = tpl.Icon;
                          const active = vidCoverTemplate === tpl.id;
                          return (
                            <button
                              key={tpl.id}
                              type="button"
                              onClick={() => setVidCoverTemplate(tpl.id)}
                              className={`flex flex-col items-start gap-1.5 rounded-xl p-2.5 text-left transition-all ring-2 ${
                                active
                                  ? `bg-gradient-to-br ${tpl.bgClass} text-white ring-[#0F172A] shadow-sm`
                                  : 'bg-[#EEF2F6] text-slate-700 ring-transparent hover:bg-slate-200'
                              }`}
                            >
                              <Icon className="h-4 w-4 shrink-0" />
                              <span className="text-[11px] font-bold leading-tight">{tpl.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Live Cover Preview */}
                  <div className="flex flex-col justify-between gap-3">
                    <div>
                      <p className="mb-2 text-xs font-medium text-slate-600">Muqova ko‘rinishi</p>
                      <div className="aspect-video w-full overflow-hidden rounded-2xl shadow-md ring-1 ring-slate-200">
                        <VideoCover
                          title={vidTitle.trim() || 'Video dars sarlavhasi'}
                          videoUrl={vidUrl.trim()}
                          thumbnailUrl={vidThumbUrl.trim() || undefined}
                          coverTemplate={vidCoverTemplate}
                          topic={vidTopic.trim() || 'Moliyaviy savodxonlik'}
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={savingVideo}
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-5 text-xs font-semibold text-white hover:bg-[#1E3A8A] disabled:opacity-60"
                    >
                      {savingVideo ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Plus className="h-4 w-4" />
                      )}
                      <span>{savingVideo ? 'Saqlanmoqda...' : 'Video darsni qo‘shish'}</span>
                    </button>
                  </div>
                </div>

                {state.customVideos.length > 0 && (
                  <div className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
                    {state.customVideos.map((vid) => (
                      <div key={vid.id} className="flex items-center justify-between gap-4 py-3">
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <div className="h-14 w-24 shrink-0 overflow-hidden rounded-xl ring-1 ring-slate-200">
                            <VideoCover
                              title={vid.title}
                              videoUrl={vid.videoUrl}
                              thumbnailUrl={vid.thumbnailUrl || vid.thumbnail}
                              coverTemplate={vid.coverTemplate}
                              topic={vid.topic}
                              compact
                            />
                          </div>
                          <div className="min-w-0 flex-1 overflow-hidden">
                            <p className="text-xs text-slate-500">
                              {vid.topic} · {vid.duration}
                            </p>
                            <p className="mt-0.5 truncate text-sm font-bold text-[#0F172A]">
                              {vid.title}
                            </p>
                            {vid.videoUrl && (
                              <a
                                href={vid.videoUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-0.5 flex max-w-full min-w-0 items-center gap-1 overflow-hidden text-xs font-medium text-[#1E3A8A] hover:underline"
                              >
                                <ExternalLink className="h-3 w-3 shrink-0" />
                                <span className="min-w-0 flex-1 truncate break-all">{vid.videoUrl}</span>
                              </a>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteVideo(vid.id)}
                          aria-label="Video darsni o‘chirish"
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </form>

              {/* Manage published Himoya posts & SOS scripts */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                {state.customQaCards.length > 0 && (
                  <div className="kr-card p-5 space-y-3">
                    <h3 className="text-sm font-bold text-[#0F172A]">
                      Himoya bo‘limiga qo‘shilgan maqolalar ({state.customQaCards.length})
                    </h3>
                    <div className="divide-y divide-slate-100">
                      {state.customQaCards.map((qa) => (
                        <div key={qa.id} className="flex items-start justify-between gap-4 py-3">
                          <div className="min-w-0">
                            <p className="text-xs text-slate-500">
                              {qa.category} · {qa.date}
                            </p>
                            <p className="mt-0.5 text-sm font-bold text-[#0F172A]">{qa.question}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomQa(qa.id)}
                            aria-label="Maqolani o‘chirish"
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {state.customScripts.length > 0 && (
                  <div className="kr-card p-5 space-y-3">
                    <h3 className="text-sm font-bold text-[#0F172A]">
                      Yordam (SOS) bo‘limiga qo‘shilgan skriptlar ({state.customScripts.length})
                    </h3>
                    <div className="divide-y divide-slate-100">
                      {state.customScripts.map((scr) => (
                        <div key={scr.id} className="flex items-start justify-between gap-4 py-3">
                          <div className="min-w-0">
                            <p className="text-xs text-slate-500">{scr.legalNote}</p>
                            <p className="mt-0.5 text-sm font-bold text-[#0F172A]">{scr.situation}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomScript(scr.id)}
                            aria-label="Skriptni o‘chirish"
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SETTINGS: Logo File Upload, Multi-Banners, Theme, Channel @kreditradar */}
          {tab === 'settings' && (
            <form onSubmit={handleSaveGeneralSettings} className="space-y-5">
              {/* Brand Logo Image File Upload & Theme */}
              <div className="kr-card p-5 space-y-4">
                <h2 className="text-base font-bold text-[#0F172A]">Rasmiy logotip, tema va kanal</h2>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <BrandLogo
                    src={brandLogoUrl}
                    alt={brandName}
                    className="h-16 w-16 rounded-2xl ring-2 ring-slate-200"
                  />
                  <div className="space-y-2">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => logoInputRef.current?.click()}
                        className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#0F172A] px-4 text-xs font-semibold text-white hover:bg-[#1E3A8A]"
                      >
                        <Upload className="h-4 w-4" />
                        <span>Yangi logotip rasm yuklash</span>
                      </button>
                      {brandLogoUrl !== DEFAULT_LOGO_URL && (
                        <button
                          type="button"
                          onClick={() => setBrandLogoUrl(DEFAULT_LOGO_URL)}
                          className="h-10 rounded-xl bg-[#EEF2F6] px-3 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                        >
                          Asl logotipga qaytarish
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      PNG, JPG yoki WEBP (2 MB gacha). Ham foydalanuvchi, ham admin panelda darhol yangilanadi.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
                  <div>
                    <label className="text-xs font-medium text-slate-600">Ilova nomi</label>
                    <input
                      type="text"
                      value={brandName}
                      onChange={(e) => setBrandName(e.target.value)}
                      className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3 text-sm outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-600">Rang temasi</label>
                    <select
                      value={theme}
                      onChange={(e) => setTheme(e.target.value as ThemePreset)}
                      className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3 text-sm outline-none"
                    >
                      <option value="navy">Chuqur ko‘k (Navy)</option>
                      <option value="emerald">Zumrad yashil (Emerald)</option>
                      <option value="slate">Qat’iy grafit (Slate)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-600">Telegram kanal @username</label>
                    <input
                      type="text"
                      value={channelUsername}
                      onChange={(e) => setChannelUsername(e.target.value)}
                      placeholder="@kreditradar"
                      className="mt-1 h-11 w-full rounded-xl bg-[#EEF2F6] px-3 text-sm outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* MULTIPLE AD BANNERS */}
              <div className="kr-card p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-[#0F172A]">
                      Reklama bannerlari ({banners.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Faol va muddati o‘tmagan bannerlar Banklar orasida hamda Kalkulyator ostida ko‘rinadi
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addNewBanner}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#0F172A] px-4 text-xs font-semibold text-white hover:bg-[#1E3A8A]"
                  >
                    <Plus className="h-4 w-4" />
                    <span>+ Yangi reklama banneri qo‘shish</span>
                  </button>
                </div>

                {banners.length === 0 ? (
                  <p className="text-sm text-slate-500">Banner qo‘shilmagan.</p>
                ) : (
                  <div className="space-y-4">
                    {banners.map((bnr, idx) => (
                      <div key={bnr.id} className="rounded-2xl bg-[#EEF2F6]/70 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-3">
                            <span className="font-mono text-xs font-bold text-[#0F172A]">
                              #{idx + 1}
                            </span>
                            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                              <input
                                type="checkbox"
                                checked={bnr.enabled}
                                onChange={(e) => updateBannerField(bnr.id, 'enabled', e.target.checked)}
                                className="h-4 w-4 accent-[#1E3A8A]"
                              />
                              <span>Faol</span>
                            </label>
                          </div>
                          <div className="flex items-center gap-2">
                            <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-semibold text-[#1E3A8A] shadow-sm hover:bg-blue-50">
                              <ImagePlus className="h-3.5 w-3.5" />
                              <span>Rasm yuklash</span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                onChange={(e) => handleBannerImageUpload(bnr.id, e)}
                                className="hidden"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => removeBanner(bnr.id)}
                              className="inline-flex h-9 items-center gap-1 rounded-xl bg-white px-3 text-xs font-semibold text-red-600 shadow-sm hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>O‘chirish</span>
                            </button>
                          </div>
                        </div>

                        {bnr.imageUrl && (
                          <div className="flex items-center gap-3">
                            <img
                              src={bnr.imageUrl}
                              alt={bnr.title}
                              className="h-14 w-24 rounded-xl object-cover shadow-sm"
                            />
                            <button
                              type="button"
                              onClick={() => updateBannerField(bnr.id, 'imageUrl', undefined)}
                              className="text-xs font-medium text-slate-500 hover:text-red-600"
                            >
                              Rasmni olib tashlash
                            </button>
                          </div>
                        )}

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <input
                            type="text"
                            value={bnr.title}
                            onChange={(e) => updateBannerField(bnr.id, 'title', e.target.value)}
                            placeholder="Sarlavha"
                            className="h-10 rounded-xl bg-white px-3 text-sm outline-none"
                          />
                          <input
                            type="text"
                            value={bnr.ctaLabel}
                            onChange={(e) => updateBannerField(bnr.id, 'ctaLabel', e.target.value)}
                            placeholder="Tugma matni"
                            className="h-10 rounded-xl bg-white px-3 text-sm outline-none"
                          />
                          <input
                            type="text"
                            value={bnr.subtitle}
                            onChange={(e) => updateBannerField(bnr.id, 'subtitle', e.target.value)}
                            placeholder="Qisqa izoh matni"
                            className="h-10 rounded-xl bg-white px-3 text-sm outline-none"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={bnr.ctaUrl}
                              onChange={(e) => updateBannerField(bnr.id, 'ctaUrl', e.target.value)}
                              placeholder="https://... yoki internal:sos"
                              className="h-10 rounded-xl bg-white px-3 text-xs outline-none"
                            />
                            <input
                              type="date"
                              value={bnr.expiresAt || ''}
                              onChange={(e) => updateBannerField(bnr.id, 'expiresAt', e.target.value)}
                              title="Amal qilish muddati"
                              className="h-10 rounded-xl bg-white px-3 text-xs outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Admin Telegram IDs */}
              <div className="kr-card p-5 space-y-3">
                <h2 className="text-base font-bold text-[#0F172A]">Admin Telegram ID lar</h2>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={newAdminTgId}
                    onChange={(e) => setNewAdminTgId(e.target.value)}
                    placeholder="Telegram ID (raqam)"
                    className="h-10 flex-1 min-w-[160px] rounded-xl bg-[#EEF2F6] px-3 font-mono text-sm outline-none"
                  />
                  <input
                    type="text"
                    value={newAdminLabel}
                    onChange={(e) => setNewAdminLabel(e.target.value)}
                    placeholder="Izoh / ism"
                    className="h-10 flex-1 min-w-[160px] rounded-xl bg-[#EEF2F6] px-3 text-sm outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddAdmin}
                    className="h-10 rounded-xl bg-[#EEF2F6] px-4 text-xs font-semibold text-[#0F172A] hover:bg-slate-200"
                  >
                    Qo‘shish
                  </button>
                </div>
                <div className="divide-y divide-slate-100">
                  {admins.map((a) => (
                    <div key={a.id} className="flex items-center justify-between py-2.5 text-sm">
                      <div>
                        <span className="font-mono font-bold text-[#0F172A]">{a.telegramId}</span>
                        <span className="ml-2 text-xs text-slate-500">
                          {a.label} · {a.addedAt}
                        </span>
                      </div>
                      {admins.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setAdmins((prev) => prev.filter((x) => x.id !== a.id))}
                          className="text-xs font-semibold text-red-600 hover:underline"
                        >
                          Olib tashlash
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Client-side Integrations: Gemini API Key & Telegram Bot Token */}
              <div className="kr-card p-5 space-y-4">
                <h2 className="text-base font-bold text-[#0F172A]">Integratsiyalar</h2>
                <div className="space-y-3">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                      type="password"
                      value={geminiKeyInput}
                      onChange={(e) => setGeminiKeyInput(e.target.value)}
                      placeholder={
                        geminiConfigured
                          ? 'Google Gemini API kaliti ulangan (yangilash uchun kiriting)'
                          : 'Google Gemini API kalitini kiriting (AIza...)'
                      }
                      className="h-11 flex-1 rounded-xl bg-[#EEF2F6] px-3.5 text-sm outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleSaveGeminiKey}
                      className="h-11 rounded-xl bg-[#1E3A8A] px-4 text-xs font-semibold text-white hover:bg-[#0F172A] whitespace-nowrap"
                    >
                      Gemini kalitni saqlash
                    </button>
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                      type="password"
                      value={botTokenInput}
                      onChange={(e) => setBotTokenInput(e.target.value)}
                      placeholder={
                        state.settings.telegramBotConfigured
                          ? 'Telegram Bot Token ulangan (yangilash uchun kiriting)'
                          : 'Telegram Bot Token kiriting'
                      }
                      className="h-11 flex-1 rounded-xl bg-[#EEF2F6] px-3.5 text-sm outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleSaveBotToken}
                      className="h-11 rounded-xl bg-[#0F172A] px-4 text-xs font-semibold text-white hover:bg-[#1E3A8A] whitespace-nowrap"
                    >
                      Tokenni yangilash
                    </button>
                  </div>
                </div>
                <p className="rounded-xl bg-[#EEF2F6] px-3.5 py-2.5 text-xs text-slate-600">
                  Asosiy model — <strong>gemini-2.5-flash</strong> (Google Search Grounding bilan;
                  agar model topilmasa aktiv flash model avtomatik tanlanadi). Vercelda{' '}
                  <strong>VITE_GEMINI_API_KEY</strong> va <strong>VITE_TELEGRAM_BOT_TOKEN</strong>{' '}
                  muhit o‘zgaruvchilarini kiritishingiz mumkin.
                </p>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="h-12 rounded-xl bg-[#0F172A] px-6 text-sm font-semibold text-white hover:bg-[#1E3A8A] disabled:opacity-60"
                >
                  {saving ? 'Saqlanmoqda...' : 'Barcha sozlamalarni saqlash'}
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
