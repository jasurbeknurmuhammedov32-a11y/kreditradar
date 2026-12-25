import { INITIAL_BANKS } from '../data/banks.ts';
import {
  DEFAULT_LOGO_URL,
  NEUTRAL_EXTRA_COSTS_WARNING,
  type AdBanner,
  type AppealItem,
  type AppSettings,
  type BankOffer,
  type CollectorScript,
  type LoanType,
  type PublicAppState,
  type QaCard,
  type SyncMeta,
  type ThemePreset,
  type VideoLesson,
} from '../types.ts';
import { stripMarkdown } from './infographic.ts';

const STATE_STORAGE_KEY = 'kreditradar_state_v1';
const KEYS_STORAGE_KEY = 'kreditradar_client_keys_v1';

const DEFAULT_PIN_SALT = 'kreditradar-pin-v1';
const DEFAULT_PIN_SHA256 = '2560be23d764e3c4abf014be2b1f50af1fee5cc805dab45a15cfaeb6df313b96';

export interface ClientStoredState {
  banks: BankOffer[];
  settings: Omit<AppSettings, 'telegramBotConfigured'>;
  customQaCards: QaCard[];
  customScripts: CollectorScript[];
  customVideos: VideoLesson[];
  syncMeta: SyncMeta;
  appeals: AppealItem[];
  stats: {
    totalUsers: number;
    activeToday: number;
    calculationsCount: number;
  };
}

interface StoredClientKeys {
  geminiApiKey?: string;
  telegramBotToken?: string;
}

const DEFAULT_BANNERS: AdBanner[] = [
  {
    id: 'bnr-main',
    enabled: true,
    title: 'Kredit olishdan oldin haqiqiy stavkani tekshiring',
    subtitle: '35 ta bank bo‘yicha shaffof foizlar va 50% qarz yuki nazorati — mutlaqo bepul.',
    imageUrl: '/src/assets/images/fintech_hero_banner_1798143844339.jpg',
    ctaLabel: 'Kalkulyatorga o‘tish',
    ctaUrl: 'internal:kalkulyator',
    expiresAt: '2027-12-31',
  },
  {
    id: 'bnr-katm',
    enabled: true,
    title: 'Nomingizga yashirin kredit olinishidan himoyalaning',
    subtitle: 'KATM kredit taqiqini (stop-kredit) my.gov.uz orqali 1 daqiqada bepul yoqing.',
    ctaLabel: 'SOS markazga o‘tish',
    ctaUrl: 'internal:sos',
    expiresAt: '2027-12-31',
  },
];

const DEFAULT_SETTINGS: Omit<AppSettings, 'telegramBotConfigured'> = {
  brandLogo: 'KR',
  brandLogoUrl: DEFAULT_LOGO_URL,
  brandName: 'KreditRadar',
  theme: 'navy',
  channelUsername: '@kreditradar',
  banners: DEFAULT_BANNERS,
  cbuIndicators: {
    policyRate: 14.0,
    npl: 3.8,
    ldr: 171.2,
    lcr: 148.6,
    car: 17.4,
    totalLoansTrln: 659.1,
    retailLoansTrln: 176.2,
    corporateLoansTrln: 352.2,
    borrowersMln: 6.4,
    updatedAt: '2026-12-20',
  },
  admins: [
    {
      id: 'adm-root',
      telegramId: '100428910',
      label: 'Asosiy boshqaruvchi',
      addedAt: '2026-12-01',
    },
  ],
};

const DEFAULT_SYNC_META: SyncMeta = {
  lastSyncedAt: null,
  lastSyncDateDisplay: null,
  sourceSummary: 'CBU.uz / Bankxizmatlari.uz',
  updatedIndicatorsCount: 0,
  updatedBanksCount: 0,
  sources: [],
  status: 'idle',
};

const DEFAULT_APPEALS: AppealItem[] = [];

export function safeHttpUrl(input: unknown, fallback = ''): string {
  if (typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (!trimmed) return fallback;
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
    return fallback;
  } catch {
    return fallback;
  }
}

export function safeImageSource(input: unknown, fallback = ''): string {
  if (typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('/assets/') || trimmed.startsWith('/src/assets/')) return trimmed;
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    if (trimmed.length > 3_500_000) return fallback;
    return trimmed;
  }
  return safeHttpUrl(trimmed, fallback);
}

export function computeMinRate(rates: Partial<Record<LoanType, number>>, fallback: number): number {
  const vals = Object.values(rates).filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0,
  );
  if (vals.length === 0) return fallback;
  return Math.min(...vals);
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

// Stored browser-level keys (optional overrides for Vite env vars on static hosting)
function readStoredKeys(): StoredClientKeys {
  try {
    const raw = localStorage.getItem(KEYS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as StoredClientKeys) : {};
  } catch {
    return {};
  }
}

function writeStoredKeys(next: StoredClientKeys): void {
  try {
    localStorage.setItem(KEYS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function getGeminiApiKey(): string {
  const stored = readStoredKeys().geminiApiKey?.trim();
  if (stored) return stored;
  const envKey = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim();
  return envKey || '';
}

export function hasStoredGeminiKey(): boolean {
  return Boolean(readStoredKeys().geminiApiKey?.trim());
}

export function saveGeminiApiKey(key: string): void {
  const current = readStoredKeys();
  const trimmed = key.trim();
  if (trimmed) {
    current.geminiApiKey = trimmed.slice(0, 200);
  } else {
    delete current.geminiApiKey;
  }
  writeStoredKeys(current);
}

export function getTelegramBotToken(): string {
  const stored = readStoredKeys().telegramBotToken?.trim();
  if (stored) return stored;
  const envToken = (import.meta.env.VITE_TELEGRAM_BOT_TOKEN as string | undefined)?.trim();
  return envToken || '';
}

export function saveTelegramBotToken(token: string): void {
  const current = readStoredKeys();
  const trimmed = token.trim();
  if (trimmed) {
    current.telegramBotToken = trimmed.slice(0, 200);
  } else {
    delete current.telegramBotToken;
  }
  writeStoredKeys(current);
}

export async function verifyAdminPinLocal(pin: string): Promise<boolean> {
  const ok = await checkPin(pin);
  if (ok) await syncAppeals();
  return ok;
}

async function checkPin(pin: string): Promise<boolean> {
  if (typeof pin !== 'string' || pin.length < 4 || pin.length > 16) return false;
  const envPin = (import.meta.env.VITE_ADMIN_PIN as string | undefined)?.trim();
  if (envPin) {
    return pin === envPin;
  }
  const encoder = new TextEncoder();
  const data = encoder.encode(`${DEFAULT_PIN_SALT}:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return hex === DEFAULT_PIN_SHA256;
}

export function issueLocalSessionToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function defaultClientState(): ClientStoredState {
  return {
    banks: INITIAL_BANKS.map((b) => ({ ...b, extraCostsWarning: NEUTRAL_EXTRA_COSTS_WARNING })),
    settings: structuredClone(DEFAULT_SETTINGS),
    customQaCards: [],
    customScripts: [],
    customVideos: [],
    syncMeta: structuredClone(DEFAULT_SYNC_META),
    appeals: structuredClone(DEFAULT_APPEALS),
    stats: {
      totalUsers: 0,
      activeToday: 0,
      calculationsCount: 0,
    },
  };
}

export function loadClientState(): ClientStoredState {
  try {
    const rawStr = localStorage.getItem(STATE_STORAGE_KEY);
    if (!rawStr) return defaultClientState();
    const raw = JSON.parse(rawStr) as Record<string, unknown>;
    if (Array.isArray(raw.appeals)) {
      raw.appeals = (raw.appeals as AppealItem[]).filter((a) => a.id !== 'app-1' && a.id !== 'app-2');
    }
    const st = raw.stats as Record<string, number> | undefined;
    if (st && st.totalUsers === 14820) {
      st.totalUsers = 0;
      st.activeToday = 0;
      st.calculationsCount = Math.max(0, Number(st.calculationsCount) - 49312) || 0;
    }
    const rawSettings = (raw.settings ?? {}) as Record<string, unknown>;
    const rawCbu = (rawSettings.cbuIndicators ?? {}) as Record<string, unknown>;

    const banks =
      Array.isArray(raw.banks) && raw.banks.length > 0
        ? (raw.banks as BankOffer[]).map((b) => ({
            ...b,
            extraCostsWarning: NEUTRAL_EXTRA_COSTS_WARNING,
          }))
        : defaultClientState().banks;

    return {
      banks,
      settings: {
        ...DEFAULT_SETTINGS,
        brandLogo:
          typeof rawSettings.brandLogo === 'string' && rawSettings.brandLogo
            ? rawSettings.brandLogo
            : DEFAULT_SETTINGS.brandLogo,
        brandLogoUrl:
          typeof rawSettings.brandLogoUrl === 'string' && rawSettings.brandLogoUrl
            ? safeImageSource(rawSettings.brandLogoUrl, DEFAULT_LOGO_URL)
            : DEFAULT_LOGO_URL,
        brandName:
          typeof rawSettings.brandName === 'string' && rawSettings.brandName
            ? rawSettings.brandName
            : DEFAULT_SETTINGS.brandName,
        theme:
          rawSettings.theme === 'emerald' || rawSettings.theme === 'slate'
            ? rawSettings.theme
            : 'navy',
        channelUsername:
          typeof rawSettings.channelUsername === 'string' && rawSettings.channelUsername.trim()
            ? rawSettings.channelUsername.trim()
            : '@kreditradar',
        banners: Array.isArray(rawSettings.banners)
          ? (rawSettings.banners as AdBanner[])
          : structuredClone(DEFAULT_BANNERS),
        cbuIndicators: {
          ...DEFAULT_SETTINGS.cbuIndicators,
          policyRate: Number(rawCbu.policyRate) || DEFAULT_SETTINGS.cbuIndicators.policyRate,
          npl: Number(rawCbu.npl) || DEFAULT_SETTINGS.cbuIndicators.npl,
          ldr: Number(rawCbu.ldr) || DEFAULT_SETTINGS.cbuIndicators.ldr,
          lcr: Number(rawCbu.lcr) || DEFAULT_SETTINGS.cbuIndicators.lcr,
          car: Number(rawCbu.car) || DEFAULT_SETTINGS.cbuIndicators.car,
          totalLoansTrln:
            Number(rawCbu.totalLoansTrln) || DEFAULT_SETTINGS.cbuIndicators.totalLoansTrln,
          retailLoansTrln:
            Number(rawCbu.retailLoansTrln) || DEFAULT_SETTINGS.cbuIndicators.retailLoansTrln,
          corporateLoansTrln:
            Number(rawCbu.corporateLoansTrln) || DEFAULT_SETTINGS.cbuIndicators.corporateLoansTrln,
          borrowersMln: Number(rawCbu.borrowersMln) || DEFAULT_SETTINGS.cbuIndicators.borrowersMln,
          updatedAt:
            typeof rawCbu.updatedAt === 'string'
              ? rawCbu.updatedAt
              : DEFAULT_SETTINGS.cbuIndicators.updatedAt,
        },
        admins: Array.isArray(rawSettings.admins)
          ? (rawSettings.admins as AppSettings['admins'])
          : DEFAULT_SETTINGS.admins,
      },
      customQaCards: Array.isArray(raw.customQaCards) ? (raw.customQaCards as QaCard[]) : [],
      customScripts: Array.isArray(raw.customScripts)
        ? (raw.customScripts as CollectorScript[])
        : [],
      customVideos: Array.isArray(raw.customVideos) ? (raw.customVideos as VideoLesson[]) : [],
      syncMeta:
        raw.syncMeta && typeof raw.syncMeta === 'object'
          ? {
              ...DEFAULT_SYNC_META,
              ...(raw.syncMeta as Partial<SyncMeta>),
              sources: Array.isArray((raw.syncMeta as Partial<SyncMeta>).sources)
                ? ((raw.syncMeta as Partial<SyncMeta>).sources ?? [])
                : [],
            }
          : structuredClone(DEFAULT_SYNC_META),
      appeals: Array.isArray(raw.appeals)
        ? (raw.appeals as AppealItem[])
        : structuredClone(DEFAULT_APPEALS),
      stats: {
        totalUsers: Number((raw.stats as Record<string, unknown> | undefined)?.totalUsers) || 0,
        activeToday: Number((raw.stats as Record<string, unknown> | undefined)?.activeToday) || 0,
        calculationsCount:
          Number((raw.stats as Record<string, unknown> | undefined)?.calculationsCount) || 0,
      },
    };
  } catch {
    return defaultClientState();
  }
}

export function saveClientState(next: ClientStoredState): void {
  try {
    localStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Keep app functional even if localStorage quota is reached
  }
}

export function buildPublicState(store: ClientStoredState): PublicAppState {
  const sortedBanks = [...store.banks].sort((a, b) => a.minRate - b.minRate);
  const bankCount = sortedBanks.filter((b) => b.orgType === 'Bank').length;
  const mmtCount = sortedBanks.filter((b) => b.orgType === 'MMT').length;
  return {
    banks: sortedBanks,
    settings: {
      ...store.settings,
      telegramBotConfigured: Boolean(getTelegramBotToken()),
    },
    customQaCards: store.customQaCards,
    customScripts: store.customScripts,
    customVideos: store.customVideos,
    syncMeta: store.syncMeta,
    stats: {
      totalUsers: store.stats.totalUsers,
      activeToday: store.stats.activeToday,
      calculationsCount: store.stats.calculationsCount,
      appealsCount: store.appeals.length,
      bankCount,
      mmtCount,
    },
  };
}

export function getPublicStateFromStorage(): PublicAppState {
  return buildPublicState(loadClientState());
}

export function recordCalculationLocally(): PublicAppState {
  const store = loadClientState();
  store.stats.calculationsCount += 1;
  saveClientState(store);
  return buildPublicState(store);
}

export function addAppealLocally(input: {
  type: 'Kredit muammosi' | 'Ilova taklifi';
  name: string;
  contact: string;
  bankName?: string;
  message: string;
}): { ok: boolean; error?: string; state?: PublicAppState } {
  const cleanName = input.name.trim().slice(0, 80);
  const cleanContact = input.contact.trim().slice(0, 80);
  const cleanBank = (input.bankName ?? '').trim().slice(0, 80);
  const cleanMessage = input.message.trim().slice(0, 1200);
  if (!cleanName || !cleanContact || cleanMessage.length < 5) {
    return { ok: false, error: 'Ism, aloqa ma’lumoti va batafsil xabar kiriting.' };
  }
  const now = new Date();
  const createdAt = `${now.toISOString().slice(0, 10)} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const store = loadClientState();
  const appealId = makeId('app');
  void rpc('kr_add_appeal', {
    p: { id: appealId, type: input.type, name: cleanName, contact: cleanContact, bankName: cleanBank, message: cleanMessage, createdAt },
  });
  store.appeals.unshift({
    id: appealId,
    type: input.type,
    name: cleanName,
    contact: cleanContact,
    bankName: cleanBank || undefined,
    message: cleanMessage,
    createdAt,
  });
  if (store.appeals.length > 200) store.appeals.length = 200;
  saveClientState(store);
  return { ok: true, state: buildPublicState(store) };
}

export function loadAppealsLocally(): AppealItem[] {
  return loadClientState().appeals;
}

export function deleteAppealLocally(id: string): AppealItem[] {
  const store = loadClientState();
  store.appeals = store.appeals.filter((a) => a.id !== id);
  const secret = localStorage.getItem(SECRET_KEY);
  if (secret) void rpc('kr_delete_appeal', { p_secret: secret, p_id: id });
  saveClientState(store);
  return store.appeals;
}

export function updateSettingsLocally(patch: Partial<AppSettings>): PublicAppState {
  const store = loadClientState();
  const validThemes: ThemePreset[] = ['navy', 'emerald', 'slate'];
  if (typeof patch.brandLogo === 'string' && patch.brandLogo.trim()) {
    store.settings.brandLogo = patch.brandLogo.trim().slice(0, 3).toUpperCase();
  }
  if (typeof patch.brandLogoUrl === 'string') {
    const safeLogo = safeImageSource(patch.brandLogoUrl, DEFAULT_LOGO_URL);
    if (safeLogo) store.settings.brandLogoUrl = safeLogo;
  }
  if (typeof patch.brandName === 'string' && patch.brandName.trim()) {
    store.settings.brandName = patch.brandName.trim().slice(0, 40);
  }
  if (patch.theme && validThemes.includes(patch.theme)) {
    store.settings.theme = patch.theme;
  }
  if (typeof patch.channelUsername === 'string') {
    const ch = patch.channelUsername.trim().slice(0, 60);
    store.settings.channelUsername = ch ? (ch.startsWith('@') ? ch : `@${ch}`) : '@kreditradar';
  }
  if (Array.isArray(patch.banners)) {
    store.settings.banners = patch.banners
      .map((b) => {
        const rawUrl = typeof b.ctaUrl === 'string' ? b.ctaUrl.trim() : '';
        const safeUrl = rawUrl.startsWith('internal:')
          ? rawUrl
          : safeHttpUrl(rawUrl, 'internal:kalkulyator');
        return {
          id: b.id || makeId('bnr'),
          enabled: Boolean(b.enabled),
          title: (b.title || '').trim().slice(0, 120),
          subtitle: (b.subtitle || '').trim().slice(0, 220),
          imageUrl: b.imageUrl ? safeImageSource(b.imageUrl, '') : undefined,
          ctaLabel: (b.ctaLabel || '').trim().slice(0, 40) || 'Batafsil',
          ctaUrl: safeUrl,
          expiresAt: (b.expiresAt || '').slice(0, 10),
        };
      })
      .filter((b) => b.title.length > 0)
      .slice(0, 12);
  }
  if (patch.cbuIndicators) {
    const ind = patch.cbuIndicators;
    const cur = store.settings.cbuIndicators;
    store.settings.cbuIndicators = {
      policyRate: Number.isFinite(Number(ind.policyRate)) ? Number(ind.policyRate) : cur.policyRate,
      npl: Number.isFinite(Number(ind.npl)) ? Number(ind.npl) : cur.npl,
      ldr: Number.isFinite(Number(ind.ldr)) ? Number(ind.ldr) : cur.ldr,
      lcr: Number.isFinite(Number(ind.lcr)) ? Number(ind.lcr) : cur.lcr,
      car: Number.isFinite(Number(ind.car)) ? Number(ind.car) : cur.car,
      totalLoansTrln: Number.isFinite(Number(ind.totalLoansTrln))
        ? Number(ind.totalLoansTrln)
        : cur.totalLoansTrln,
      retailLoansTrln: Number.isFinite(Number(ind.retailLoansTrln))
        ? Number(ind.retailLoansTrln)
        : cur.retailLoansTrln,
      corporateLoansTrln: Number.isFinite(Number(ind.corporateLoansTrln))
        ? Number(ind.corporateLoansTrln)
        : cur.corporateLoansTrln,
      borrowersMln: Number.isFinite(Number(ind.borrowersMln))
        ? Number(ind.borrowersMln)
        : cur.borrowersMln,
      updatedAt: new Date().toISOString().slice(0, 10),
    };
  }
  if (Array.isArray(patch.admins)) {
    store.settings.admins = patch.admins
      .map((a) => ({
        id: a.id || makeId('adm'),
        telegramId: String(a.telegramId).replace(/[^\d]/g, '').slice(0, 20),
        label: (a.label || 'Admin').trim().slice(0, 40),
        addedAt: (a.addedAt || new Date().toISOString().slice(0, 10)).slice(0, 10),
      }))
      .filter((a) => a.telegramId.length >= 4)
      .slice(0, 25);
  }
  saveClientState(store);
  return buildPublicState(store);
}

export function upsertBankLocally(
  editingId: string | null,
  payload: {
    name: string;
    shortCode: string;
    orgType: 'Bank' | 'MMT';
    categories: LoanType[];
    rates: Partial<Record<LoanType, number>>;
    minRate: number;
    maxAmountMln: number;
    maxTermMonths: number;
    phone: string;
    website: string;
    description: string;
  },
): PublicAppState {
  const store = loadClientState();
  const validCategories: LoanType[] = ['Mikroqarz', 'Avtokredit', 'Ipoteka', "Ta'lim"];
  const cats = payload.categories.filter((c) => validCategories.includes(c));
  if (cats.length === 0) cats.push('Mikroqarz');
  const today = new Date().toISOString().slice(0, 10);

  if (editingId) {
    const idx = store.banks.findIndex((b) => b.id === editingId);
    if (idx !== -1) {
      const existing = store.banks[idx];
      store.banks[idx] = {
        ...existing,
        name: payload.name.trim().slice(0, 80) || existing.name,
        orgType: payload.orgType,
        categories: cats,
        rates: payload.rates,
        minRate: computeMinRate(payload.rates, payload.minRate || existing.minRate),
        maxAmountMln: Math.max(1, payload.maxAmountMln || existing.maxAmountMln),
        maxTermMonths: Math.max(1, payload.maxTermMonths || existing.maxTermMonths),
        phone: payload.phone.trim().slice(0, 40) || existing.phone,
        website: safeHttpUrl(payload.website, existing.website),
        description: payload.description.trim().slice(0, 500) || existing.description,
        extraCostsWarning: NEUTRAL_EXTRA_COSTS_WARNING,
        updatedAt: today,
      };
    }
  } else {
    const shortCode =
      payload.shortCode.trim().slice(0, 2).toUpperCase() ||
      payload.name.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() ||
      'BK';
    store.banks.push({
      id: makeId('org'),
      name: payload.name.trim().slice(0, 80),
      shortCode,
      orgType: payload.orgType,
      accentColor: '#1E3A8A',
      categories: cats,
      rates: payload.rates,
      minRate: computeMinRate(payload.rates, payload.minRate || 24),
      maxAmountMln: Math.max(1, payload.maxAmountMln || 100),
      maxTermMonths: Math.max(1, payload.maxTermMonths || 36),
      graceMonths: 0,
      phone: payload.phone.trim().slice(0, 40) || '+998 71 200-00-00',
      website: safeHttpUrl(payload.website, 'https://cbu.uz'),
      description:
        payload.description.trim().slice(0, 500) ||
        'KreditRadar bazasiga qo‘shilgan moliyaviy tashkilot.',
      documents: ['Pasport yoki ID-karta', 'Daromad haqida ma’lumotnoma (zarur bo‘lsa)'],
      extraCostsWarning: NEUTRAL_EXTRA_COSTS_WARNING,
      updatedAt: today,
    });
  }
  saveClientState(store);
  return buildPublicState(store);
}

export function deleteBankLocally(id: string): PublicAppState {
  const store = loadClientState();
  store.banks = store.banks.filter((b) => b.id !== id);
  saveClientState(store);
  return buildPublicState(store);
}

export function addProtectionPostLocally(input: {
  category: string;
  question: string;
  content: string;
  sourceTitle: string;
  sourceUrl: string;
  date: string;
}): PublicAppState {
  const store = loadClientState();
  const cleanText = stripMarkdown(input.content);
  const cleanTitle = stripMarkdown(input.question);
  const paragraphs = cleanText
    .split('\n')
    .map((p) => p.trim())
    .filter(Boolean);

  store.customQaCards.unshift({
    id: makeId('qa-custom'),
    category: input.category.trim().slice(0, 40) || 'Huquqiy tahlil',
    question: cleanTitle.slice(0, 160),
    shortAnswer: (paragraphs[0] ?? cleanText).slice(0, 260),
    details: paragraphs.slice(1).length > 0 ? paragraphs.slice(1, 10) : [cleanText],
    sourceTitle: input.sourceTitle.trim().slice(0, 90) || 'Rasmiy manba (cbu.uz / Lex.uz)',
    sourceUrl: safeHttpUrl(input.sourceUrl, 'https://cbu.uz/oz/consumer-protection/'),
    date: input.date.slice(0, 10) || new Date().toISOString().slice(0, 10),
  });
  if (store.customQaCards.length > 50) store.customQaCards.length = 50;
  saveClientState(store);
  return buildPublicState(store);
}

export function deleteProtectionPostLocally(id: string): PublicAppState {
  const store = loadClientState();
  store.customQaCards = store.customQaCards.filter((q) => q.id !== id);
  saveClientState(store);
  return buildPublicState(store);
}

export function addSosScriptLocally(input: {
  situation: string;
  legalNote: string;
  script: string;
}): PublicAppState {
  const store = loadClientState();
  store.customScripts.unshift({
    id: makeId('scr-custom'),
    situation: stripMarkdown(input.situation).slice(0, 120),
    legalNote: stripMarkdown(input.legalNote).slice(0, 160) || 'Rasmiy manba asosida',
    script: stripMarkdown(input.script).slice(0, 800),
  });
  if (store.customScripts.length > 40) store.customScripts.length = 40;
  saveClientState(store);
  return buildPublicState(store);
}

export function deleteSosScriptLocally(id: string): PublicAppState {
  const store = loadClientState();
  store.customScripts = store.customScripts.filter((s) => s.id !== id);
  saveClientState(store);
  return buildPublicState(store);
}

export function addVideoLessonLocally(input: {
  title: string;
  topic: string;
  videoUrl: string;
  duration: string;
  summary: string;
}): { ok: boolean; error?: string; state?: PublicAppState } {
  const cleanTitle = stripMarkdown(input.title);
  const safeUrl = safeHttpUrl(input.videoUrl, '');
  if (!cleanTitle || !safeUrl) {
    return { ok: false, error: 'Video sarlavhasi va to‘g‘ri havola (https://...) kiriting.' };
  }
  const store = loadClientState();
  store.customVideos.unshift({
    id: makeId('vid-custom'),
    title: cleanTitle.slice(0, 120),
    topic: stripMarkdown(input.topic).slice(0, 50) || 'Video qo‘llanma',
    duration: input.duration.trim().slice(0, 12) || 'Video',
    summary:
      stripMarkdown(input.summary).slice(0, 300) ||
      'KreditRadar jamoasi tomonidan qo‘shilgan foydali video dars.',
    keyTakeaways: ['Video darsni ko‘rish uchun pastdagi tugmani bosing.'],
    thumbnail: '/src/assets/images/video_thumb_interest_1798143843993.jpg',
    videoUrl: safeUrl,
  });
  if (store.customVideos.length > 30) store.customVideos.length = 30;
  saveClientState(store);
  return { ok: true, state: buildPublicState(store) };
}

export function deleteVideoLessonLocally(id: string): PublicAppState {
  const store = loadClientState();
  store.customVideos = store.customVideos.filter((v) => v.id !== id);
  saveClientState(store);
  return buildPublicState(store);
}

// Haqiqiy foydalanuvchilar soni (Supabase). Xato bo'lsa ilova avvalgidek ishlayveradi.
async function syncUserStats(): Promise<void> {
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/+$/, '');
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();
  if (!url || !key) return;
  try {
    const tg = (window as unknown as { Telegram?: { WebApp?: { initDataUnsafe?: { user?: { id?: number } } } } }).Telegram;
    const res = await fetch(`${url}/rest/v1/rpc/kr_ping`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_id: tg?.WebApp?.initDataUnsafe?.user?.id ?? null }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as { total: number; today: number };
    const state = loadClientState();
    state.stats.totalUsers = data.total;
    state.stats.activeToday = data.today;
    localStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // tarmoq xatosi: eski qiymat qoladi
  }
}
void syncUserStats();

const SECRET_KEY = 'kr_admin_secret';

async function rpc(name: string, body: unknown): Promise<unknown> {
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/+$/, '');
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();
  if (!url || !key) return null;
  try {
    const res = await fetch(`${url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
    });
    return res.ok ? await res.json().catch(() => null) : null;
  } catch {
    return null;
  }
}

// Admin paroli kodda saqlanmaydi: har bir qurilmada bir marta kiritiladi
function askSecret(): Promise<string> {
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,.85);display:flex;align-items:center;justify-content:center;padding:24px';
    box.innerHTML = '<div style="background:#fff;color:#0F172A;border-radius:16px;padding:20px;width:100%;max-width:320px"><b>Murojaatlar paroli</b><input type="password" style="display:block;width:100%;margin:12px 0;padding:12px;border:1px solid #CBD5E1;border-radius:10px"><button style="width:100%;padding:12px;border-radius:10px;background:#0F172A;color:#fff">Kirish</button></div>';
    box.querySelector('button')!.onclick = () => {
      const value = box.querySelector('input')!.value.trim();
      box.remove();
      resolve(value);
    };
    document.body.appendChild(box);
  });
}

async function syncAppeals(): Promise<void> {
  if (!import.meta.env.VITE_SUPABASE_URL) return;
  const secret = localStorage.getItem(SECRET_KEY) || (await askSecret());
  if (!secret) return;
  const list = await rpc('kr_list_appeals', { p_secret: secret });
  if (!Array.isArray(list)) {
    localStorage.removeItem(SECRET_KEY); // parol noto'g'ri: keyingi safar qayta so'raladi
    return;
  }
  localStorage.setItem(SECRET_KEY, secret);
  const state = loadClientState();
  state.appeals = list as AppealItem[];
  localStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(state));
}
