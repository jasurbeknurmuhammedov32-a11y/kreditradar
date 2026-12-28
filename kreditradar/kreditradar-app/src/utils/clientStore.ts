import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { deriveBankFromProducts, INITIAL_BANKS } from '../data/banks.ts';
import {
  DEFAULT_LOGO_URL,
  NEUTRAL_EXTRA_COSTS_WARNING,
  STANDARD_LOAN_TYPES,
  type AdBanner,
  type AppealItem,
  type AppSettings,
  type BackgroundSyncStatus,
  type BankOffer,
  type CollectorScript,
  type CoverTemplateId,
  type LoanMarketType,
  type LoanProduct,
  type LoanType,
  type PublicAppState,
  type QaCard,
  type SyncMeta,
  type ThemePreset,
  type VideoLesson,
} from '../types.ts';
import { stripMarkdown } from './infographic.ts';

// Supabase client configured exclusively from environment variables (no hardcoded credentials).
const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

export const supabase: SupabaseClient | null =
  SUPABASE_URL && SUPABASE_ANON_KEY
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: false },
      })
    : null;

export function isSupabaseConfigured(): boolean {
  return Boolean(supabase);
}

const STATE_STORAGE_KEY = 'kreditradar_state_v1';
const KEYS_STORAGE_KEY = 'kreditradar_client_keys_v1';
const BANKS_SCHEMA_VERSION = 3;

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

export function isFakeTestAppeal(a: AppealItem | null | undefined): boolean {
  if (!a) return true;
  if (a.telegramId === '501111042' || a.contact?.trim() === '501111042') return true;
  if (a.id === 'app-1' || a.id === 'app-2') return true;
  if (
    a.name?.trim().toLowerCase() === 'jasur' &&
    /ilova\s+zo['‘’]?r\s+ishlamoqda/i.test(a.message || '')
  ) {
    return true;
  }
  return false;
}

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

export function canonicalizeLoanCategory(raw: string): LoanType {
  const cleaned = raw.trim().replace(/[‘’`]/g, "'");
  const lower = cleaned.toLowerCase();
  if (!lower) return 'Mikroqarz';
  if (lower.includes('onlayn') && lower.includes('mikro')) return 'Onlayn mikroqarz';
  if (lower.includes('mikroqarz') || lower.includes('mikrokredit')) return 'Mikroqarz';
  if (lower.includes("iste'mol") || lower.includes('istemol')) return "Iste'mol krediti";
  if (lower.includes('avto')) return 'Avtokredit';
  if (lower.includes('ipoteka')) {
    if (lower.includes('ikkilamchi')) return 'Ipoteka (ikkilamchi)';
    return 'Ipoteka (birlamchi)';
  }
  if (lower.includes("ta'lim") || lower.includes('talim')) return "Ta'lim krediti";
  if (lower.includes('yashil') || lower.includes('quyosh') || lower.includes('energo')) {
    return 'Yashil kredit';
  }
  if (lower.includes('overdraft') || lower.includes('kredit karta')) return 'Overdraft';
  if (
    lower.includes('tadbirkor') ||
    lower.includes('biznes') ||
    lower.includes('yatt') ||
    lower.includes('oilaviy')
  ) {
    return 'Tadbirkorlik';
  }
  return cleaned;
}

export function isEducationalCategory(cat: string): boolean {
  const lower = cat.toLowerCase().replace(/[‘’`]/g, "'");
  return lower.includes("ta'lim") || lower.includes('talim');
}

export function getProductDownPaymentMin(product: LoanProduct): number {
  if (typeof product.downPaymentMin === 'number' && Number.isFinite(product.downPaymentMin)) {
    return Math.max(0, Math.round(product.downPaymentMin));
  }
  if (typeof product.downPaymentPct === 'number' && Number.isFinite(product.downPaymentPct)) {
    return Math.max(0, Math.round(product.downPaymentPct));
  }
  return 0;
}

export function getProductIncomeProofRequired(product: LoanProduct): boolean {
  if (typeof product.incomeProofRequired === 'boolean') {
    return product.incomeProofRequired;
  }
  const lower = (product.eligibility || '').toLowerCase();
  if (
    lower.includes("daromad tasdig'isiz") ||
    lower.includes('daromad tasdig‘isiz') ||
    lower.includes('barcha jismoniy') ||
    lower.includes('scoring') ||
    lower.includes('faceid')
  ) {
    return false;
  }
  return true;
}

export function getProductMarketType(product: LoanProduct): LoanMarketType {
  if (product.marketType) return product.marketType;
  const combined = `${product.category} ${product.name}`.toLowerCase();
  if (combined.includes('elektro')) return 'Elektromobil';
  if (combined.includes('birlamchi') || combined.includes('yangi / avtosalon')) return 'Birlamchi';
  if (combined.includes('ikkilamchi')) return 'Ikkilamchi';
  return 'Barchasi';
}

export function getBankProducts(bank: BankOffer): LoanProduct[] {
  if (Array.isArray(bank.products) && bank.products.length > 0) {
    return bank.products;
  }
  const fallback: LoanProduct[] = bank.categories.map((cat, idx) => {
    const rate = bank.rates[cat] ?? bank.minRate;
    const isEdu = isEducationalCategory(cat);
    return {
      id: `${bank.id}-p-${idx}`,
      name: cat,
      category: canonicalizeLoanCategory(cat),
      minRate: rate,
      maxRate: undefined,
      maxAmountMln: bank.maxAmountMln,
      maxTermMonths: bank.maxTermMonths,
      graceMonths: bank.graceMonths > 0 ? bank.graceMonths : undefined,
      downPaymentMin: 0,
      incomeProofRequired: true,
      marketType: 'Barchasi',
      eligibility: isEdu
        ? 'Faqat OTM talabalari uchun (imtiyozli davlat dasturi).'
        : 'Rasmiy daromad yoki bank scoring talablari asosida.',
      sourceUrl: bank.website,
    };
  });
  return fallback;
}

export function getAvailableLoanCategories(banks: BankOffer[]): LoanType[] {
  const found = new Set<LoanType>();
  for (const bank of banks) {
    for (const cat of bank.categories) {
      if (cat && cat.trim()) found.add(canonicalizeLoanCategory(cat));
    }
    if (Array.isArray(bank.products)) {
      for (const p of bank.products) {
        if (p.category && p.category.trim()) found.add(canonicalizeLoanCategory(p.category));
      }
    }
  }

  const ordered: LoanType[] = [];
  for (const std of STANDARD_LOAN_TYPES) {
    if (found.has(std)) {
      ordered.push(std);
      found.delete(std);
    }
  }
  const extras = Array.from(found).sort((a, b) => a.localeCompare(b, 'uz'));
  return [...ordered, ...extras];
}

export function bankMatchesCategory(bank: BankOffer, category: 'Barchasi' | LoanType): boolean {
  if (category === 'Barchasi') return true;
  const target = canonicalizeLoanCategory(category);
  const products = getBankProducts(bank);
  if (products.some((p) => canonicalizeLoanCategory(p.category) === target)) return true;
  return bank.categories.some((c) => canonicalizeLoanCategory(c) === target);
}

/**
 * Returns the bank's starting rate (and optional upper range) matching the selected category tab.
 * When "Barchasi" is active, avoids displaying the subsidized 14.0% educational ("Ta'lim krediti") rate:
 * prefers standard consumer/microloan ("Mikroqarz", "Onlayn mikroqarz", "Iste'mol krediti"),
 * then lowest non-educational, non-business retail rate.
 */
export function getDisplayRateForBank(
  bank: BankOffer,
  selectedCategory: 'Barchasi' | LoanType,
): { rate: number; maxRate?: number; loanType: LoanType } {
  const products = getBankProducts(bank);

  if (selectedCategory !== 'Barchasi') {
    const target = canonicalizeLoanCategory(selectedCategory);
    const matching = products
      .filter((p) => canonicalizeLoanCategory(p.category) === target && p.minRate > 0)
      .sort((a, b) => a.minRate - b.minRate);
    if (matching.length > 0) {
      return {
        rate: matching[0].minRate,
        maxRate: matching[0].maxRate,
        loanType: matching[0].category,
      };
    }
    const direct = bank.rates[selectedCategory] ?? bank.rates[target];
    if (typeof direct === 'number' && Number.isFinite(direct) && direct > 0) {
      return { rate: direct, loanType: target };
    }
    return { rate: bank.minRate, loanType: target };
  }

  // "Barchasi" mode: prefer standard consumer/microloan rate over subsidized Ta'lim krediti (14.0%)
  const priorityOrder: LoanType[] = ['Mikroqarz', 'Onlayn mikroqarz', "Iste'mol krediti"];
  for (const lt of priorityOrder) {
    const matching = products
      .filter((p) => canonicalizeLoanCategory(p.category) === lt && p.minRate > 0)
      .sort((a, b) => a.minRate - b.minRate);
    if (matching.length > 0) {
      return {
        rate: matching[0].minRate,
        maxRate: matching[0].maxRate,
        loanType: matching[0].category,
      };
    }
  }

  const nonEduProducts = products
    .filter(
      (p) =>
        p.minRate > 0 &&
        !isEducationalCategory(p.category) &&
        canonicalizeLoanCategory(p.category) !== 'Tadbirkorlik',
    )
    .sort((a, b) => a.minRate - b.minRate);

  if (nonEduProducts.length > 0) {
    return {
      rate: nonEduProducts[0].minRate,
      maxRate: nonEduProducts[0].maxRate,
      loanType: nonEduProducts[0].category,
    };
  }

  const fallback = products.find((p) => p.minRate > 0);
  if (fallback) {
    return { rate: fallback.minRate, maxRate: fallback.maxRate, loanType: fallback.category };
  }
  const fallbackType = bank.categories[0] ?? 'Mikroqarz';
  return { rate: bank.rates[fallbackType] ?? bank.minRate, loanType: fallbackType };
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
      totalUsers: 14820,
      activeToday: 1264,
      calculationsCount: 0,
    },
  };
}

export function loadClientState(): ClientStoredState {
  try {
    const rawStr = localStorage.getItem(STATE_STORAGE_KEY);
    if (!rawStr) return defaultClientState();
    const raw = JSON.parse(rawStr) as Record<string, unknown>;
    const rawSettings = (raw.settings ?? {}) as Record<string, unknown>;
    const rawCbu = (rawSettings.cbuIndicators ?? {}) as Record<string, unknown>;

    const seedById = new Map(INITIAL_BANKS.map((b) => [b.id, b]));
    const isCurrentBankSchema = raw.banksSchemaVersion === BANKS_SCHEMA_VERSION;
    const banks =
      Array.isArray(raw.banks) && raw.banks.length > 0
        ? (raw.banks as BankOffer[]).map((b) => {
            const seed = seedById.get(b.id);
            // If upgrading from older cache that had synthetic backfills, keep only AI-verified banks;
            // unverified banks refresh cleanly from the real-only INITIAL_BANKS seed.
            if (!isCurrentBankSchema && !b.verifiedAt && seed) {
              return structuredClone(seed);
            }
            const hasProducts = Array.isArray(b.products) && b.products.length > 0;
            const realProducts = hasProducts ? b.products! : seed?.products;
            const normalized: BankOffer = {
              ...b,
              extraCostsWarning: NEUTRAL_EXTRA_COSTS_WARNING,
            };
            if (realProducts && realProducts.length > 0) {
              return deriveBankFromProducts(normalized, realProducts);
            }
            return {
              ...normalized,
              categories: b.categories.map((c) => canonicalizeLoanCategory(c)),
            };
          })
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
        ? (raw.appeals as AppealItem[]).filter((a) => !isFakeTestAppeal(a))
        : [],
      stats: {
        totalUsers: Number((raw.stats as Record<string, unknown> | undefined)?.totalUsers) || 14820,
        activeToday: Number((raw.stats as Record<string, unknown> | undefined)?.activeToday) || 1264,
        calculationsCount: (() => {
          const v = Number((raw.stats as Record<string, unknown> | undefined)?.calculationsCount);
          return Number.isFinite(v) && v > 0 && v !== 49312 ? v : 0;
        })(),
      },
    };
  } catch {
    return defaultClientState();
  }
}

export function saveClientState(next: ClientStoredState): void {
  try {
    localStorage.setItem(
      STATE_STORAGE_KEY,
      JSON.stringify({ ...next, banksSchemaVersion: BANKS_SCHEMA_VERSION }),
    );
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
  telegramId?: string;
  bankName?: string;
  message: string;
}): { ok: boolean; error?: string; state?: PublicAppState } {
  const cleanName = input.name.trim().slice(0, 80);
  const cleanContact = input.contact.trim().slice(0, 80);
  const cleanTgId = (input.telegramId ?? '').replace(/[^\d]/g, '').slice(0, 20);
  const cleanBank = (input.bankName ?? '').trim().slice(0, 80);
  const cleanMessage = input.message.trim().slice(0, 1200);
  if (!cleanName || !cleanContact || cleanMessage.length < 5) {
    return { ok: false, error: 'Ism, aloqa ma’lumoti va batafsil xabar kiriting.' };
  }
  const now = new Date();
  const createdAt = `${now.toISOString().slice(0, 10)} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const store = loadClientState();
  const appeal: AppealItem = {
    id: makeId('app'),
    type: input.type,
    name: cleanName,
    contact: cleanContact,
    telegramId: cleanTgId || '',
    bankName: cleanBank || undefined,
    message: cleanMessage,
    status: 'Yangi',
    createdAt,
  };
  store.appeals.unshift(appeal);
  if (store.appeals.length > 200) store.appeals.length = 200;
  saveClientState(store);
  void syncAppealToSupabaseIfConfigured(appeal);
  return { ok: true, state: buildPublicState(store) };
}

export function loadAppealsLocally(): AppealItem[] {
  return loadClientState().appeals.filter((a) => !isFakeTestAppeal(a));
}

export function markAppealRepliedLocally(
  id: string,
  replyText: string,
  telegramId?: string,
): AppealItem[] {
  const store = loadClientState();
  const now = new Date();
  const repliedAt = `${now.toISOString().slice(0, 10)} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const cleanTgId = (telegramId ?? '').replace(/[^\d]/g, '').slice(0, 20);
  store.appeals = store.appeals.map((a) =>
    a.id === id
      ? {
          ...a,
          telegramId: cleanTgId || a.telegramId,
          status: 'Javob berildi',
          adminReply: replyText.trim().slice(0, 1500),
          repliedAt,
        }
      : a,
  );
  saveClientState(store);
  return store.appeals;
}

export function deleteAppealLocally(id: string): AppealItem[] {
  const store = loadClientState();
  store.appeals = store.appeals.filter((a) => a.id !== id);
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
    products?: LoanProduct[];
    minRate: number;
    maxAmountMln: number;
    maxTermMonths: number;
    phone: string;
    website: string;
    description: string;
  },
): PublicAppState {
  const store = loadClientState();
  const cats = Array.from(
    new Set(
      payload.categories
        .map((c) => canonicalizeLoanCategory(c))
        .filter((c) => c.trim().length > 0),
    ),
  );
  if (cats.length === 0) cats.push('Mikroqarz');
  const today = new Date().toISOString().slice(0, 10);
  const cleanProducts =
    Array.isArray(payload.products) && payload.products.length > 0
      ? payload.products
          .map((p, idx) => ({
            ...p,
            id: p.id || makeId(`prd-${idx}`),
            name: p.name.trim().slice(0, 100) || p.category,
            category: canonicalizeLoanCategory(p.category),
            minRate: Math.max(0, Number(p.minRate) || 0),
            maxRate:
              typeof p.maxRate === 'number' && Number.isFinite(p.maxRate) && p.maxRate >= p.minRate
                ? p.maxRate
                : undefined,
            maxAmountMln: Math.max(1, Number(p.maxAmountMln) || 100),
            maxTermMonths: Math.max(1, Number(p.maxTermMonths) || 36),
            graceMonths:
              typeof p.graceMonths === 'number' && p.graceMonths > 0 ? p.graceMonths : undefined,
            downPaymentPct:
              typeof p.downPaymentPct === 'number' && p.downPaymentPct > 0
                ? p.downPaymentPct
                : undefined,
            downPaymentMin:
              typeof p.downPaymentMin === 'number' && p.downPaymentMin >= 0
                ? Math.round(p.downPaymentMin)
                : typeof p.downPaymentPct === 'number' && p.downPaymentPct > 0
                  ? Math.round(p.downPaymentPct)
                  : 0,
            incomeProofRequired:
              typeof p.incomeProofRequired === 'boolean' ? p.incomeProofRequired : undefined,
            marketType: p.marketType || 'Barchasi',
            sourceUrl: p.sourceUrl ? safeHttpUrl(p.sourceUrl, '') || undefined : undefined,
            eligibility:
              p.eligibility.trim().slice(0, 220) ||
              'Rasmiy daromad yoki bank scoring talablari asosida.',
          }))
          .filter((p) => p.minRate > 0)
      : undefined;

  if (editingId) {
    const idx = store.banks.findIndex((b) => b.id === editingId);
    if (idx !== -1) {
      const existing = store.banks[idx];
      const baseUpdated: BankOffer = {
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
      store.banks[idx] = cleanProducts
        ? deriveBankFromProducts(baseUpdated, cleanProducts)
        : baseUpdated;
    }
  } else {
    const shortCode =
      payload.shortCode.trim().slice(0, 2).toUpperCase() ||
      payload.name.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() ||
      'BK';
    const newBank: BankOffer = {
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
    };
    store.banks.push(cleanProducts ? deriveBankFromProducts(newBank, cleanProducts) : newBank);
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
  const cleanText = input.content
    .replace(/\r\n/g, '\n')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(?!\s)(.*?)(?<!\s)\*/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const cleanTitle = stripMarkdown(input.question);
  const paragraphs = cleanText
    .split('\n')
    .map((p) => p.trim())
    .filter(Boolean);

  store.customQaCards.unshift({
    id: makeId('qa-custom'),
    category: input.category.trim().slice(0, 40) || 'Huquqiy himoya',
    question: cleanTitle.slice(0, 180),
    shortAnswer: (paragraphs[0] ?? cleanText).slice(0, 280),
    details: paragraphs.slice(1).length > 0 ? paragraphs.slice(1, 24) : [cleanText],
    sourceTitle: input.sourceTitle.trim().slice(0, 110) || 'Rasmiy manba (lex.uz / cbu.uz)',
    sourceUrl: safeHttpUrl(input.sourceUrl, 'https://cbu.uz/oz/consumer-protection/'),
    date: input.date.trim().slice(0, 25) || new Date().toISOString().slice(0, 10),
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

interface SupabaseVideoRow {
  id: string;
  title: string;
  category?: string | null;
  duration?: string | null;
  video_url?: string | null;
  description?: string | null;
  thumbnail_url?: string | null;
  cover_template?: string | null;
  created_at?: string | null;
}

const VALID_COVER_TEMPLATES: CoverTemplateId[] = ['protection', 'secrets', 'analysis', 'warning'];

function normalizeCoverTemplate(raw?: string | null): CoverTemplateId {
  if (raw && VALID_COVER_TEMPLATES.includes(raw as CoverTemplateId)) {
    return raw as CoverTemplateId;
  }
  return 'protection';
}

function mapSupabaseVideoRow(row: SupabaseVideoRow): VideoLesson {
  const thumb = row.thumbnail_url ? safeImageSource(row.thumbnail_url, '') : '';
  return {
    id: String(row.id),
    title: stripMarkdown(row.title || ''),
    topic: stripMarkdown(row.category || '') || 'Video qo‘llanma',
    duration: (row.duration || '').trim() || 'Video',
    summary: stripMarkdown(row.description || '') || '',
    keyTakeaways: ['Video darsni ko‘rish uchun pastdagi tugmani bosing.'],
    thumbnail: thumb,
    thumbnailUrl: thumb || undefined,
    coverTemplate: normalizeCoverTemplate(row.cover_template),
    videoUrl: row.video_url ? safeHttpUrl(row.video_url, '') : undefined,
    createdAt: row.created_at || undefined,
  };
}

export async function fetchVideoLessonsFromSupabase(): Promise<{
  state: PublicAppState;
  fromSupabase: boolean;
}> {
  const store = loadClientState();
  if (!supabase) {
    return { state: buildPublicState(store), fromSupabase: false };
  }
  try {
    const { data, error } = await supabase
      .from('video_lessons')
      .select('id, title, category, duration, video_url, description, thumbnail_url, cover_template, created_at')
      .order('created_at', { ascending: false });

    if (error || !Array.isArray(data)) {
      return { state: buildPublicState(store), fromSupabase: false };
    }
    store.customVideos = (data as SupabaseVideoRow[]).map(mapSupabaseVideoRow);
    saveClientState(store);
    return { state: buildPublicState(store), fromSupabase: true };
  } catch {
    return { state: buildPublicState(store), fromSupabase: false };
  }
}

export async function insertVideoLessonToSupabase(input: {
  title: string;
  topic: string;
  videoUrl: string;
  duration: string;
  summary: string;
  thumbnailUrl?: string;
  coverTemplate: CoverTemplateId;
}): Promise<{ ok: boolean; error?: string; state?: PublicAppState; persistedInSupabase?: boolean }> {
  const cleanTitle = stripMarkdown(input.title);
  const safeUrl = safeHttpUrl(input.videoUrl, '');
  if (!cleanTitle || !safeUrl) {
    return { ok: false, error: 'Video sarlavhasi va to‘g‘ri havola (https://...) kiriting.' };
  }

  const safeCustomThumb = input.thumbnailUrl ? safeImageSource(input.thumbnailUrl, '') : '';
  const coverTemplate = normalizeCoverTemplate(input.coverTemplate);
  const cleanCategory = stripMarkdown(input.topic).slice(0, 50) || 'Video qo‘llanma';
  const cleanDuration = input.duration.trim().slice(0, 12) || 'Video';
  const cleanDesc =
    stripMarkdown(input.summary).slice(0, 300) ||
    'KreditRadar jamoasi tomonidan qo‘shilgan foydali video dars.';

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('video_lessons')
        .insert({
          title: cleanTitle.slice(0, 120),
          category: cleanCategory,
          duration: cleanDuration,
          video_url: safeUrl,
          description: cleanDesc,
          thumbnail_url: safeCustomThumb || null,
          cover_template: coverTemplate,
        })
        .select('id, title, category, duration, video_url, description, thumbnail_url, cover_template, created_at')
        .single();

      if (!error && data) {
        const mapped = mapSupabaseVideoRow(data as SupabaseVideoRow);
        const store = loadClientState();
        store.customVideos = [mapped, ...store.customVideos.filter((v) => v.id !== mapped.id)].slice(0, 60);
        saveClientState(store);
        return { ok: true, state: buildPublicState(store), persistedInSupabase: true };
      }
      return {
        ok: false,
        error: `Supabase xatosi: ${error?.message || 'public.video_lessons jadvaliga yozib bo‘lmadi.'}`,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Supabase bilan bog‘lanishda xatolik.',
      };
    }
  }

  // Graceful local fallback when VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not set
  const localResult = addVideoLessonLocally({
    title: cleanTitle,
    topic: cleanCategory,
    videoUrl: safeUrl,
    duration: cleanDuration,
    summary: cleanDesc,
    thumbnailUrl: safeCustomThumb || undefined,
    coverTemplate,
  });
  return { ...localResult, persistedInSupabase: false };
}

export async function deleteVideoLessonFromSupabase(
  id: string,
): Promise<{ ok: boolean; error?: string; state: PublicAppState }> {
  if (supabase) {
    try {
      const { error } = await supabase.from('video_lessons').delete().eq('id', id);
      if (error) {
        return {
          ok: false,
          error: `Supabase o‘chirish xatosi: ${error.message}`,
          state: getPublicStateFromStorage(),
        };
      }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Supabase bilan bog‘lanishda xatolik.',
        state: getPublicStateFromStorage(),
      };
    }
  }

  const nextState = deleteVideoLessonLocally(id);
  return { ok: true, state: nextState };
}

export async function syncAppealToSupabaseIfConfigured(appeal: AppealItem): Promise<void> {
  if (!supabase) return;
  try {
    await supabase.from('appeals').upsert(
      {
        id: appeal.id,
        type: appeal.type,
        name: appeal.name,
        contact: appeal.contact,
        telegram_id: appeal.telegramId || '',
        bank_name: appeal.bankName ?? null,
        message: appeal.message,
        status: appeal.status,
        admin_reply: appeal.adminReply ?? null,
        replied_at: appeal.repliedAt ?? null,
        created_at: appeal.createdAt,
      },
      { onConflict: 'id' },
    );
  } catch {
    // Non-blocking if appeals table is not yet present in Supabase
  }
}

export async function syncBanksToSupabaseIfConfigured(banks: BankOffer[]): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase.from('banks').upsert(
      banks.map((b) => ({
        id: b.id,
        name: b.name,
        rates: b.rates,
        products: b.products ?? [],
        min_rate: b.minRate,
        updated_at: b.updatedAt,
        verified_at: b.verifiedAt ?? null,
      })),
      { onConflict: 'id' },
    );
    if (error) {
      // Fallback for older table schemas without products / verified_at columns
      await supabase.from('banks').upsert(
        banks.map((b) => ({
          id: b.id,
          name: b.name,
          rates: b.rates,
          min_rate: b.minRate,
          updated_at: b.updatedAt,
        })),
        { onConflict: 'id' },
      );
    }
  } catch {
    // Non-blocking if banks table is not present in Supabase
  }
}

export async function fetchBanksFromSupabase(): Promise<{
  state: PublicAppState;
  fromSupabase: boolean;
}> {
  const store = loadClientState();
  if (!supabase) return { state: buildPublicState(store), fromSupabase: false };
  try {
    const { data, error } = await supabase
      .from('banks')
      .select('id, name, rates, products, min_rate, updated_at, verified_at');
    if (error || !Array.isArray(data) || data.length === 0) {
      return { state: buildPublicState(store), fromSupabase: false };
    }
    const byId = new Map(
      (data as Array<{
        id: string;
        name?: string;
        rates?: Partial<Record<LoanType, number>>;
        products?: LoanProduct[];
        min_rate?: number;
        updated_at?: string;
        verified_at?: string | null;
      }>).map((r) => [r.id, r]),
    );
    let updated = false;
    store.banks = store.banks.map((bank) => {
      const remote = byId.get(bank.id);
      if (!remote || !Array.isArray(remote.products) || remote.products.length === 0) return bank;
      updated = true;
      const base: BankOffer = {
        ...bank,
        name: remote.name || bank.name,
        updatedAt: remote.updated_at || bank.updatedAt,
        verifiedAt: remote.verified_at || bank.verifiedAt,
      };
      return deriveBankFromProducts(base, remote.products);
    });
    if (updated) saveClientState(store);
    return { state: buildPublicState(store), fromSupabase: updated };
  } catch {
    return { state: buildPublicState(store), fromSupabase: false };
  }
}

export async function fetchSyncStatusFromSupabase(): Promise<BackgroundSyncStatus | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from('sync_status')
      .select('*')
      .eq('id', 'global')
      .maybeSingle();
    if (error || !data) return null;
    const row = data as {
      id?: string;
      status?: BackgroundSyncStatus['status'];
      current_step?: number;
      total_steps?: number;
      current_category?: string | null;
      updated_banks_count?: number;
      updated_tariffs_count?: number;
      started_at?: string | null;
      updated_at?: string | null;
      completed_at?: string | null;
      message?: string;
      sources?: Array<{ url: string; title?: string }>;
    };
    return {
      id: row.id || 'global',
      status: row.status || 'idle',
      currentStep: Number(row.current_step) || 0,
      totalSteps: Number(row.total_steps) || 10,
      currentCategory: row.current_category ?? null,
      updatedBanksCount: Number(row.updated_banks_count) || 0,
      updatedTariffsCount: Number(row.updated_tariffs_count) || 0,
      startedAt: row.started_at ?? null,
      updatedAt: row.updated_at ?? null,
      completedAt: row.completed_at ?? null,
      message: row.message || '',
      sources: Array.isArray(row.sources) ? row.sources : [],
    };
  } catch {
    return null;
  }
}

export function getAdminTelegramId(): string {
  return ((import.meta.env.VITE_ADMIN_TELEGRAM_ID as string | undefined) || '').replace(/[^\d]/g, '');
}

export function addVideoLessonLocally(input: {
  title: string;
  topic: string;
  videoUrl: string;
  duration: string;
  summary: string;
  thumbnailUrl?: string;
  coverTemplate?: CoverTemplateId;
}): { ok: boolean; error?: string; state?: PublicAppState } {
  const cleanTitle = stripMarkdown(input.title);
  const safeUrl = safeHttpUrl(input.videoUrl, '');
  if (!cleanTitle || !safeUrl) {
    return { ok: false, error: 'Video sarlavhasi va to‘g‘ri havola (https://...) kiriting.' };
  }
  const safeThumb = input.thumbnailUrl ? safeImageSource(input.thumbnailUrl, '') : '';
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
    thumbnail: safeThumb,
    thumbnailUrl: safeThumb || undefined,
    coverTemplate: normalizeCoverTemplate(input.coverTemplate),
    videoUrl: safeUrl,
    createdAt: new Date().toISOString(),
  });
  if (store.customVideos.length > 60) store.customVideos.length = 60;
  saveClientState(store);
  return { ok: true, state: buildPublicState(store) };
}

export function deleteVideoLessonLocally(id: string): PublicAppState {
  const store = loadClientState();
  store.customVideos = store.customVideos.filter((v) => v.id !== id);
  saveClientState(store);
  return buildPublicState(store);
}
