import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { INITIAL_BANKS } from './src/data/banks.ts';
import {
  DEFAULT_LOGO_URL,
  NEUTRAL_EXTRA_COSTS_WARNING,
  type AdBanner,
  type AppealItem,
  type AppSettings,
  type BankOffer,
  type CollectorScript,
  type GroundedSource,
  type LoanType,
  type MarketingStyle,
  type QaCard,
  type SyncMeta,
  type ThemePreset,
  type VideoLesson,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Shared Gemini client initialized strictly on the server
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Salted scrypt verifier for default Admin PIN (overridden automatically when ADMIN_PIN env var is set)
const DEFAULT_PIN_SALT = 'kreditradar-pin-v1';
const DEFAULT_PIN_HASH_HEX = '9be1f179c2a0119dc39bc37bb5f694e73c0161bcfd030680ddc70fdb7c1fb199';

function verifyAdminPin(pin: string): boolean {
  if (typeof pin !== 'string' || pin.length < 4 || pin.length > 16) return false;
  const envPin = process.env.ADMIN_PIN?.trim();
  if (envPin) {
    const a = Buffer.from(pin, 'utf8');
    const b = Buffer.from(envPin, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
  const candidate = crypto.scryptSync(pin, DEFAULT_PIN_SALT, 32);
  const expected = Buffer.from(DEFAULT_PIN_HASH_HEX, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

// Memory-only admin session tokens (8-hour expiry)
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const adminSessions = new Map<string, number>();

// Lightweight brute-force guard for PIN login
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function checkLoginRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 12) return false;
  entry.count += 1;
  return true;
}

function issueSessionToken(): string {
  const token = crypto.randomBytes(32).toString('hex');
  adminSessions.set(token, Date.now() + SESSION_TTL_MS);
  return token;
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Ruxsat etilmadi. Admin PIN-kod bilan kiring.' });
    return;
  }
  const token = auth.slice(7).trim();
  const expiry = adminSessions.get(token);
  if (!expiry || Date.now() > expiry) {
    adminSessions.delete(token);
    res.status(401).json({ error: 'Sessiya muddati tugagan. Qayta kiring.' });
    return;
  }
  next();
}

function safeHttpUrl(input: unknown, fallback = ''): string {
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

function safeImageSource(input: unknown, fallback = ''): string {
  if (typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('/assets/') || trimmed.startsWith('/src/assets/')) return trimmed;
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    if (trimmed.length > 3_500_000) return fallback;
    return trimmed;
  }
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
    return fallback;
  } catch {
    return fallback;
  }
}

function stripMarkdownServer(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[a-zA-Z]*\n?/g, '').replace(/```/g, ''))
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/\*(?!\s)(.*?)(?<!\s)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1 ($2)')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\*{2,}/g, '')
    .replace(/#{2,}/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Extract real grounded citation URLs from Gemini Interactions API steps
function extractGroundedSources(interaction: { steps?: Array<Record<string, unknown>> }): GroundedSource[] {
  const byUrl = new Map<string, GroundedSource>();
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content as Array<Record<string, unknown>>) {
        if (block.type === 'text' && Array.isArray(block.annotations)) {
          for (const ann of block.annotations as Array<Record<string, unknown>>) {
            if (ann.type === 'url_citation' && typeof ann.url === 'string') {
              const safe = safeHttpUrl(ann.url, '');
              if (safe && !byUrl.has(safe)) {
                byUrl.set(safe, {
                  url: safe,
                  title: typeof ann.title === 'string' && ann.title.trim() ? ann.title.trim() : undefined,
                });
              }
            }
          }
        }
      }
    }
  }
  return Array.from(byUrl.values()).slice(0, 8);
}

// Non-secret persisted store
const DATA_DIR = path.resolve(__dirname, 'data');
const STATE_FILE = path.resolve(DATA_DIR, 'kreditradar-state.json');

interface StoredState {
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

const DEFAULT_SYNC_META: SyncMeta = {
  lastSyncedAt: null,
  lastSyncDateDisplay: null,
  sourceSummary: 'CBU.uz / Bankxizmatlari.uz',
  updatedIndicatorsCount: 0,
  updatedBanksCount: 0,
  sources: [],
  status: 'idle',
};

let runtimeTelegramToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';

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
    policyRate: 13.5,
    npl: 4.1,
    ldr: 171.2,
    lcr: 148.6,
    car: 17.4,
    totalLoansTrln: 528.4,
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

function loadInitialState(): StoredState {
  try {
    if (fs.existsSync(STATE_FILE) && STATE_FILE.startsWith(DATA_DIR + path.sep)) {
      const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as Record<string, unknown>;
      const rawSettings = (raw.settings ?? {}) as Record<string, unknown>;
      const legacyBanner = rawSettings.banner as Partial<AdBanner> | undefined;
      const migratedBanners: AdBanner[] = Array.isArray(rawSettings.banners)
        ? (rawSettings.banners as AdBanner[])
        : legacyBanner
          ? [
              {
                id: 'bnr-migrated',
                enabled: Boolean(legacyBanner.enabled),
                title: legacyBanner.title || DEFAULT_BANNERS[0].title,
                subtitle: legacyBanner.subtitle || DEFAULT_BANNERS[0].subtitle,
                imageUrl: DEFAULT_BANNERS[0].imageUrl,
                ctaLabel: legacyBanner.ctaLabel || DEFAULT_BANNERS[0].ctaLabel,
                ctaUrl: legacyBanner.ctaUrl || 'internal:kalkulyator',
                expiresAt: '2027-12-31',
              },
            ]
          : structuredClone(DEFAULT_BANNERS);

      if (Array.isArray(raw.banks) && raw.banks.length > 0) {
        const rawCbu = (rawSettings.cbuIndicators ?? {}) as Record<string, unknown>;
        // Normalize extra costs warnings on all existing stored banks to neutral text
        const normalizedBanks = (raw.banks as BankOffer[]).map((bank) => ({
          ...bank,
          extraCostsWarning: NEUTRAL_EXTRA_COSTS_WARNING,
        }));

        return {
          banks: normalizedBanks,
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
              typeof rawSettings.channelUsername === 'string' &&
              rawSettings.channelUsername &&
              rawSettings.channelUsername !== '@KreditRadarUZ'
                ? rawSettings.channelUsername
                : '@kreditradar',
            banners: migratedBanners,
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
                Number(rawCbu.corporateLoansTrln) ||
                DEFAULT_SETTINGS.cbuIndicators.corporateLoansTrln,
              borrowersMln:
                Number(rawCbu.borrowersMln) || DEFAULT_SETTINGS.cbuIndicators.borrowersMln,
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
          appeals: Array.isArray(raw.appeals) ? (raw.appeals as AppealItem[]) : [],
          stats: {
            totalUsers: Number((raw.stats as Record<string, unknown> | undefined)?.totalUsers) || 14820,
            activeToday: Number((raw.stats as Record<string, unknown> | undefined)?.activeToday) || 1264,
            calculationsCount:
              Number((raw.stats as Record<string, unknown> | undefined)?.calculationsCount) || 49312,
          },
        };
      }
    }
  } catch {
    // Fallback to clean defaults on corrupt file
  }

  return {
    banks: structuredClone(INITIAL_BANKS),
    settings: structuredClone(DEFAULT_SETTINGS),
    customQaCards: [],
    customScripts: [],
    customVideos: [],
    syncMeta: structuredClone(DEFAULT_SYNC_META),
    appeals: [
      {
        id: 'app-1',
        type: 'Kredit muammosi',
        name: 'Dilshod Karimov',
        contact: '@dilshod_k',
        bankName: 'TBC Bank',
        message: 'Shartnomada ko‘rsatilmagan qo‘shimcha SMS/sug‘urta xizmati haqida aniqlashtirish kerak.',
        createdAt: '2026-12-22 14:18',
      },
      {
        id: 'app-2',
        type: 'Ilova taklifi',
        name: 'Madina Tursunova',
        contact: '+998 90 412-**-**',
        message: 'Muddatidan oldin qisman yopish (dosrochnoe pogashenie) jadvalini ham qo‘shsangiz juda foydali bo‘lardi.',
        createdAt: '2026-12-23 09:45',
      },
    ],
    stats: {
      totalUsers: 14820,
      activeToday: 1264,
      calculationsCount: 49312,
    },
  };
}

let state: StoredState = loadInitialState();

function persistState(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    const target = path.resolve(DATA_DIR, 'kreditradar-state.json');
    if (!target.startsWith(DATA_DIR + path.sep)) return;
    fs.writeFileSync(target, JSON.stringify(state, null, 2), 'utf8');
  } catch {
    // Keep serving from memory if disk is read-only
  }
}

function computeMinRate(rates: Partial<Record<LoanType, number>>, fallback: number): number {
  const vals = Object.values(rates).filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
  if (vals.length === 0) return fallback;
  return Math.min(...vals);
}

function getPublicState() {
  const sortedBanks = [...state.banks].sort((a, b) => a.minRate - b.minRate);
  const bankCount = sortedBanks.filter((b) => b.orgType === 'Bank').length;
  const mmtCount = sortedBanks.filter((b) => b.orgType === 'MMT').length;
  return {
    banks: sortedBanks,
    settings: {
      ...state.settings,
      telegramBotConfigured: Boolean(runtimeTelegramToken),
    },
    customQaCards: state.customQaCards,
    customScripts: state.customScripts,
    customVideos: state.customVideos,
    syncMeta: state.syncMeta,
    stats: {
      totalUsers: state.stats.totalUsers,
      activeToday: state.stats.activeToday,
      calculationsCount: state.stats.calculationsCount,
      appealsCount: state.appeals.length,
      bankCount,
      mmtCount,
    },
  };
}

const AUTO_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;
const MANUAL_SYNC_COOLDOWN_MS = 20 * 1000;

let syncInFlight: Promise<{
  ok: boolean;
  status: number;
  skipped?: boolean;
  message: string;
  updatedIndicatorsCount: number;
  updatedBanksCount: number;
  sources: GroundedSource[];
  state: ReturnType<typeof getPublicState>;
}> | null = null;

function formatTashkentDateTime(date: Date): { dateOnly: string; dateTime: string } {
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Tashkent',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = Object.fromEntries(formatter.formatToParts(date).map((p) => [p.type, p.value]));
    const dateOnly = `${parts.year}-${parts.month}-${parts.day}`;
    return { dateOnly, dateTime: `${dateOnly} ${parts.hour}:${parts.minute}` };
  } catch {
    const iso = date.toISOString();
    return { dateOnly: iso.slice(0, 10), dateTime: `${iso.slice(0, 10)} ${iso.slice(11, 16)}` };
  }
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw.trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function validateNumberInRange(val: unknown, min: number, max: number): number | null {
  const n = typeof val === 'number' ? val : typeof val === 'string' ? Number(val.replace(',', '.').replace(/[^\d.-]/g, '')) : NaN;
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return Math.round(n * 100) / 100;
}

function normalizeBankKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[‘’'`"().,-]/g, '')
    .replace(/\s+/g, '');
}

async function runOfficialSync(trigger: 'manual' | 'auto') {
  const lastMs = state.syncMeta.lastSyncedAt ? Date.parse(state.syncMeta.lastSyncedAt) : 0;
  const elapsed = Date.now() - (Number.isFinite(lastMs) ? lastMs : 0);

  if (trigger === 'auto' && lastMs > 0 && elapsed < AUTO_SYNC_INTERVAL_MS) {
    return {
      ok: true,
      status: 200,
      skipped: true,
      message: 'So‘nggi 24 soat ichida allaqachon yangilangan.',
      updatedIndicatorsCount: state.syncMeta.updatedIndicatorsCount,
      updatedBanksCount: state.syncMeta.updatedBanksCount,
      sources: state.syncMeta.sources,
      state: getPublicState(),
    };
  }

  if (syncInFlight) {
    return syncInFlight;
  }

  if (trigger === 'manual' && lastMs > 0 && elapsed < MANUAL_SYNC_COOLDOWN_MS) {
    const waitSec = Math.ceil((MANUAL_SYNC_COOLDOWN_MS - elapsed) / 1000);
    return {
      ok: false,
      status: 429,
      message: `Iltimos, ${waitSec} soniyadan so‘ng qayta urinib ko‘ring.`,
      updatedIndicatorsCount: state.syncMeta.updatedIndicatorsCount,
      updatedBanksCount: state.syncMeta.updatedBanksCount,
      sources: state.syncMeta.sources,
      state: getPublicState(),
    };
  }

  if (!process.env.GEMINI_API_KEY) {
    return {
      ok: false,
      status: 503,
      message: 'GEMINI_API_KEY sozlanmagan. Settings > Secrets bo‘limida API kalitni ulang.',
      updatedIndicatorsCount: 0,
      updatedBanksCount: 0,
      sources: [],
      state: getPublicState(),
    };
  }

  syncInFlight = (async () => {
    const now = new Date();
    const { dateOnly, dateTime } = formatTashkentDateTime(now);
    const bankCatalog = state.banks.map((b) => ({ id: b.id, name: b.name }));

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        tools: [{ type: 'google_search' }],
        system_instruction: `Siz O‘zbekiston bank-moliya ma’lumotlarini faqat rasmiy portallardan tekshiruvchi avto-sinxronizatsiya tizimisiz.
QAT’IY QOIDA:
1) Faqat Google Search orqali site:cbu.uz va site:bankxizmatlari.uz rasmiy saytlaridan eng so‘nggi REAL ma’lumotlarni qidiring.
2) HECH QACHON raqam to‘qib chiqarmang yoki taxmin qilmang! Agar qaysidir indikator yoki bank stavkasi qidiruv natijasida aniq tasdiqlanmagan bo‘lsa, uni null qiling yoki ro‘yxatga kiritmang.
3) Javobni FAQAT bitta toza JSON obyekt sifatida \`\`\`json ... \`\`\` ichida qaytaring, qo‘shimcha izohsiz:
{
  "indicators": {
    "policyRate": number | null,
    "npl": number | null,
    "ldr": number | null,
    "lcr": number | null,
    "car": number | null,
    "totalLoansTrln": number | null,
    "retailLoansTrln": number | null,
    "corporateLoansTrln": number | null,
    "borrowersMln": number | null,
    "sourceDate": "YYYY-MM-DD" | null
  },
  "banks": [
    {
      "id": "exact id from list",
      "name": "bank name",
      "rates": {
        "Mikroqarz": number | null,
        "Avtokredit": number | null,
        "Ipoteka": number | null,
        "Ta'lim": number | null
      }
    }
  ]
}`,
        input: `Bugungi sana: ${dateOnly}.
1. site:cbu.uz saytidan O‘zbekiston Markaziy bankining eng so‘nggi asosiy stavkasi (policyRate), NPL (muammoli kreditlar %), LDR (%), LCR (%), CAR (%), jami kredit portfeli (trln so‘m), jismoniy shaxslar kreditlari (trln so‘m), yuridik shaxslar kreditlari (trln so‘m) va qarz oluvchilar soni (mln kishi) ko‘rsatkichlarini tekshiring.
2. site:bankxizmatlari.uz va site:cbu.uz saytlaridan quyidagi 35 ta tijorat banki bo‘yicha tasdiqlangan eng past yillik foiz stavkalarini (Mikroqarz, Avtokredit, Ipoteka, Ta'lim) tekshirib, faqat aniq topilganlarini JSON formatida qaytaring:
${JSON.stringify(bankCatalog)}`,
      });

      const rawText = interaction.output_text ?? '';
      const sources = extractGroundedSources(interaction as { steps?: Array<Record<string, unknown>> });
      const parsed = extractJsonObject(rawText);

      let updatedIndicatorsCount = 0;
      let updatedBanksCount = 0;

      if (parsed) {
        const indRaw = parsed.indicators && typeof parsed.indicators === 'object' ? (parsed.indicators as Record<string, unknown>) : null;
        if (indRaw) {
          const cur = state.settings.cbuIndicators;
          const next = { ...cur };
          const checks: Array<[keyof typeof cur, number, number]> = [
            ['policyRate', 5, 30],
            ['npl', 0.5, 40],
            ['ldr', 30, 400],
            ['lcr', 30, 500],
            ['car', 5, 60],
            ['totalLoansTrln', 50, 2000],
            ['retailLoansTrln', 10, 1500],
            ['corporateLoansTrln', 10, 1500],
            ['borrowersMln', 0.5, 40],
          ];
          for (const [key, min, max] of checks) {
            if (key === 'updatedAt') continue;
            const valid = validateNumberInRange(indRaw[key], min, max);
            if (valid !== null) {
              (next as Record<string, unknown>)[key] = valid;
              updatedIndicatorsCount += 1;
            }
          }
          if (updatedIndicatorsCount > 0) {
            const rawDate = typeof indRaw.sourceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(indRaw.sourceDate)
              ? indRaw.sourceDate
              : dateOnly;
            next.updatedAt = rawDate;
            state.settings.cbuIndicators = next;
          }
        }

        const banksRaw = Array.isArray(parsed.banks) ? parsed.banks : [];
        const validLoanTypes: LoanType[] = ['Mikroqarz', 'Avtokredit', 'Ipoteka', "Ta'lim"];
        const bankById = new Map(state.banks.map((b, i) => [b.id, i]));
        const bankByNorm = new Map(state.banks.map((b, i) => [normalizeBankKey(b.name), i]));

        for (const item of banksRaw) {
          if (!item || typeof item !== 'object') continue;
          const entry = item as { id?: unknown; name?: unknown; rates?: Record<string, unknown> };
          if (!entry.rates || typeof entry.rates !== 'object') continue;

          let idx: number | undefined;
          if (typeof entry.id === 'string' && bankById.has(entry.id)) {
            idx = bankById.get(entry.id);
          } else if (typeof entry.name === 'string') {
            const key = normalizeBankKey(entry.name);
            idx = bankByNorm.get(key);
            if (idx === undefined) {
              for (const [norm, i] of bankByNorm.entries()) {
                if (norm.length >= 4 && (norm.includes(key) || key.includes(norm))) {
                  idx = i;
                  break;
                }
              }
            }
          }

          if (idx === undefined) continue;
          const bank = state.banks[idx];
          const updatedRates: Partial<Record<LoanType, number>> = { ...bank.rates };
          const updatedCats = new Set<LoanType>(bank.categories);
          let changed = false;

          for (const lt of validLoanTypes) {
            const validRate = validateNumberInRange(entry.rates[lt], 4, 65);
            if (validRate !== null) {
              updatedRates[lt] = validRate;
              updatedCats.add(lt);
              changed = true;
            }
          }

          if (changed) {
            state.banks[idx] = {
              ...bank,
              categories: Array.from(updatedCats),
              rates: updatedRates,
              minRate: computeMinRate(updatedRates, bank.minRate),
              updatedAt: dateOnly,
            };
            updatedBanksCount += 1;
          }
        }
      }

      const preferredSources = sources.filter(
        (s) => s.url.includes('cbu.uz') || s.url.includes('bankxizmatlari.uz'),
      );
      const finalSources = (preferredSources.length > 0 ? preferredSources : sources).slice(0, 6);

      const totalUpdated = updatedIndicatorsCount + updatedBanksCount;
      const syncStatus: SyncMeta['status'] = totalUpdated > 0 ? 'ok' : sources.length > 0 ? 'partial' : 'error';
      const message =
        totalUpdated > 0
          ? `Yangilandi: ${updatedIndicatorsCount} ta MB ko‘rsatkichi, ${updatedBanksCount} ta bank stavkasi.`
          : sources.length > 0
            ? 'Rasmiy saytlar tekshirildi, tasdiqlangan yangi o‘zgarish topilmadi.'
            : 'Rasmiy bazadan tasdiqlangan JSON ma’lumot olinmadi.';

      state.syncMeta = {
        lastSyncedAt: now.toISOString(),
        lastSyncDateDisplay: dateTime,
        sourceSummary: 'CBU.uz / Bankxizmatlari.uz',
        updatedIndicatorsCount,
        updatedBanksCount,
        sources: finalSources,
        status: syncStatus,
        message,
      };
      persistState();

      return {
        ok: syncStatus !== 'error',
        status: syncStatus === 'error' ? 502 : 200,
        message,
        updatedIndicatorsCount,
        updatedBanksCount,
        sources: finalSources,
        state: getPublicState(),
      };
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      state.syncMeta = {
        ...state.syncMeta,
        status: 'error',
        message,
      };
      return {
        ok: false,
        status,
        message,
        updatedIndicatorsCount: 0,
        updatedBanksCount: 0,
        sources: state.syncMeta.sources,
        state: getPublicState(),
      };
    } finally {
      syncInFlight = null;
    }
  })();

  return syncInFlight;
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403') || raw.includes('401')) {
    return {
      status: 403,
      message: 'AI kaliti sozlanmagan yoki yaroqsiz. Iltimos, Settings > Secrets bo‘limida GEMINI_API_KEY ni tekshiring.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'AI so‘rovlar kvotasi vaqtincha tugagan. Birozdan so‘ng qayta urinib ko‘ring.',
    };
  }
  return {
    status: 500,
    message: `AI xizmati vaqtincha javob bermadi: ${raw.slice(0, 180)}`,
  };
}

const MARKETING_INSTRUCTIONS: Record<MarketingStyle, string> = {
  AIDA: 'AIDA formulasi bo‘yicha yozing: Diqqatni tortuvchi kirish, Qiziqish uyg‘otuvchi fakt, Foyda va Aniq harakatga chaqiruv.',
  "Og'riq va Yechim":
    'Og‘riq va Yechim uslubida yozing: avval fuqaroning real moliyaviy og‘rig‘ini ko‘rsating, so‘ng qonuniy va amaliy yechim bering.',
  'Hayratlanarli Statistika':
    'Hayratlanarli Statistika uslubida yozing: faqat rasmiy qidiruvdan topilgan yoki berilgan real MB raqami bilan boshlang va uning oddiy oila byudjetiga ta’sirini tushuntiring.',
  'Afsona vs Haqiqat':
    'Afsona vs Haqiqat uslubida yozing: keng tarqalgan xato tushuncha (Afsona) va uning o‘rniga rasmiy manbaga tayangan haqiqatni (Haqiqat) qisqa ko‘rsating.',
  'Tezkor Chek-list':
    'Tezkor Chek-list uslubida yozing: odamlar darhol saqlab oladigan 3–4 ta aniq tekshiruv bandini berib, oxirida harakatga chaqiring.',
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.get('/api/state', (_req, res) => {
    res.json(getPublicState());
  });

  // Public 24-hour background auto-sync trigger (strictly rate-gated to once per 24h)
  app.post('/api/sync/auto', async (_req, res) => {
    const result = await runOfficialSync('auto');
    res.status(result.ok ? 200 : result.status).json({
      ok: result.ok,
      skipped: Boolean(result.skipped),
      message: result.message,
      updatedIndicatorsCount: result.updatedIndicatorsCount,
      updatedBanksCount: result.updatedBanksCount,
      sources: result.sources,
      state: result.state,
    });
  });

  // Admin manual official sync button (CBU.uz / Bankxizmatlari.uz)
  app.post('/api/admin/sync-official', requireAdmin, async (_req, res) => {
    const result = await runOfficialSync('manual');
    res.status(result.status).json({
      ok: result.ok,
      message: result.message,
      updatedIndicatorsCount: result.updatedIndicatorsCount,
      updatedBanksCount: result.updatedBanksCount,
      sources: result.sources,
      state: result.state,
    });
  });

  app.post('/api/events/calc', (_req, res) => {
    state.stats.calculationsCount += 1;
    persistState();
    res.json({ calculationsCount: state.stats.calculationsCount });
  });

  app.post('/api/appeals', (req, res) => {
    const { type, name, contact, bankName, message } = req.body ?? {};
    const validType = type === 'Kredit muammosi' || type === 'Ilova taklifi' ? type : null;
    if (!validType) {
      res.status(400).json({ error: 'Murojaat turini tanlang.' });
      return;
    }
    const cleanName = typeof name === 'string' ? name.trim().slice(0, 80) : '';
    const cleanContact = typeof contact === 'string' ? contact.trim().slice(0, 80) : '';
    const cleanBank = typeof bankName === 'string' ? bankName.trim().slice(0, 80) : '';
    const cleanMessage = typeof message === 'string' ? message.trim().slice(0, 1200) : '';

    if (!cleanName || !cleanContact || cleanMessage.length < 5) {
      res.status(400).json({ error: 'Ism, aloqa ma’lumoti va batafsil xabar kiriting.' });
      return;
    }

    const now = new Date();
    const formattedDate = `${now.toISOString().slice(0, 10)} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    const entry: AppealItem = {
      id: `app-${crypto.randomBytes(5).toString('hex')}`,
      type: validType,
      name: cleanName,
      contact: cleanContact,
      bankName: cleanBank || undefined,
      message: cleanMessage,
      createdAt: formattedDate,
    };

    state.appeals.unshift(entry);
    if (state.appeals.length > 200) state.appeals.length = 200;
    persistState();
    res.status(201).json({ ok: true, id: entry.id });
  });

  // OCR endpoint
  app.post('/api/ocr/schedule', async (req, res) => {
    const { imageBase64, mimeType } = req.body ?? {};
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
    if (
      typeof imageBase64 !== 'string' ||
      imageBase64.length < 100 ||
      imageBase64.length > 7_000_000 ||
      !allowedMimes.includes(mimeType)
    ) {
      res.status(400).json({ error: 'Yaroqli rasm yuklang (JPG, PNG yoki WEBP, 5 MB gacha).' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'GEMINI_API_KEY sozlanmagan. Iltimos, AI Studio Settings > Secrets bo‘limida kalitni ulang.',
      });
      return;
    }

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'Siz O‘zbekiston banklari kredit to‘lov jadvalini o‘qish bo‘yicha aniq OCR tizimisiz. Rasmdagi qog‘oz jadvaldan asosiy raqamlarni ajratib oling va faqat belgilangan JSON formatida qaytaring.',
        input: [
          { type: 'image', mime_type: mimeType, data: imageBase64 },
          {
            type: 'text',
            text: 'Ushbu kredit to‘lov jadvali rasmidan quyidagi ma’lumotlarni ajratib oling: qarz nomi (title), bank/MMT nomi (lenderName), jami kredit summasi so‘mda (principal), yillik foiz stavkasi (annualRate), muddati oylarda (termMonths), oylik to‘lov so‘mda (monthlyPayment), har oyning to‘lov kuni 1-28 (paymentDay), qolgan oylar soni (remainingMonths).',
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              lenderName: { type: 'string' },
              principal: { type: 'number' },
              annualRate: { type: 'number' },
              termMonths: { type: 'integer' },
              monthlyPayment: { type: 'number' },
              paymentDay: { type: 'integer' },
              remainingMonths: { type: 'integer' },
            },
            required: ['title', 'lenderName', 'principal', 'annualRate', 'termMonths', 'monthlyPayment'],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Rasmdan ma’lumot o‘qib bo‘lmadi. Aniqroq rasm yuklang.' });
        return;
      }
      res.json({ extracted: JSON.parse(rawText) });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Admin Auth
  app.post('/api/admin/login', (req, res) => {
    const ip = req.ip || 'local';
    if (!checkLoginRateLimit(ip)) {
      res.status(429).json({ error: 'Juda ko‘p urinish. 1 daqiqadan so‘ng qayta urinib ko‘ring.' });
      return;
    }
    const { pin } = req.body ?? {};
    if (!verifyAdminPin(String(pin ?? ''))) {
      res.status(401).json({ error: 'PIN-kod noto‘g‘ri.' });
      return;
    }
    res.json({ token: issueSessionToken() });
  });

  app.post('/api/admin/logout', requireAdmin, (req, res) => {
    const token = req.headers.authorization?.slice(7).trim();
    if (token) adminSessions.delete(token);
    res.json({ ok: true });
  });

  // Appeals
  app.get('/api/admin/appeals', requireAdmin, (_req, res) => {
    res.json({ appeals: state.appeals });
  });

  app.delete('/api/admin/appeals/:id', requireAdmin, (req, res) => {
    state.appeals = state.appeals.filter((a) => a.id !== req.params.id);
    persistState();
    res.json({ ok: true });
  });

  // Banks / MMT CRUD
  app.post('/api/admin/banks', requireAdmin, (req, res) => {
    const b = req.body ?? {};
    const name = typeof b.name === 'string' ? b.name.trim().slice(0, 80) : '';
    if (!name) {
      res.status(400).json({ error: 'Tashkilot nomini kiriting.' });
      return;
    }
    const validCategories: LoanType[] = ['Mikroqarz', 'Avtokredit', 'Ipoteka', "Ta'lim"];
    const categories: LoanType[] = Array.isArray(b.categories)
      ? b.categories.filter((c: unknown): c is LoanType => validCategories.includes(c as LoanType))
      : ['Mikroqarz'];
    if (categories.length === 0) categories.push('Mikroqarz');

    const baseRate = Number(b.minRate) > 0 ? Number(b.minRate) : 24.0;
    const rates: Partial<Record<LoanType, number>> = {};
    if (b.rates && typeof b.rates === 'object') {
      for (const cat of categories) {
        const val = Number(b.rates[cat]);
        rates[cat] = Number.isFinite(val) && val > 0 ? val : baseRate;
      }
    } else {
      for (const cat of categories) rates[cat] = baseRate;
    }

    const shortCode =
      typeof b.shortCode === 'string' && b.shortCode.trim()
        ? b.shortCode.trim().slice(0, 2).toUpperCase()
        : name.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || 'BK';

    const entry: BankOffer = {
      id: `org-${crypto.randomBytes(4).toString('hex')}`,
      name,
      shortCode,
      orgType: b.orgType === 'MMT' ? 'MMT' : 'Bank',
      accentColor: /^#[0-9a-fA-F]{6}$/.test(String(b.accentColor)) ? String(b.accentColor) : '#1E3A8A',
      categories,
      rates,
      minRate: computeMinRate(rates, baseRate),
      maxAmountMln: Math.max(1, Number(b.maxAmountMln) || 100),
      maxTermMonths: Math.max(1, Number(b.maxTermMonths) || 36),
      graceMonths: Math.max(0, Number(b.graceMonths) || 0),
      phone: typeof b.phone === 'string' ? b.phone.trim().slice(0, 40) : '+998 71 200-00-00',
      website: safeHttpUrl(b.website, 'https://cbu.uz'),
      description:
        typeof b.description === 'string' && b.description.trim()
          ? b.description.trim().slice(0, 500)
          : 'KreditRadar bazasiga qo‘shilgan moliyaviy tashkilot.',
      documents:
        Array.isArray(b.documents) && b.documents.length > 0
          ? b.documents.map((d: unknown) => String(d).trim()).filter(Boolean).slice(0, 10)
          : ['Pasport yoki ID-karta', 'Daromad haqida ma’lumotnoma (zarur bo‘lsa)'],
      extraCostsWarning: NEUTRAL_EXTRA_COSTS_WARNING,
      updatedAt: new Date().toISOString().slice(0, 10),
    };

    state.banks.push(entry);
    persistState();
    res.status(201).json(getPublicState());
  });

  app.put('/api/admin/banks/:id', requireAdmin, (req, res) => {
    const idx = state.banks.findIndex((x) => x.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Bank topilmadi.' });
      return;
    }
    const existing = state.banks[idx];
    const b = req.body ?? {};
    const validCategories: LoanType[] = ['Mikroqarz', 'Avtokredit', 'Ipoteka', "Ta'lim"];
    const categories: LoanType[] = Array.isArray(b.categories)
      ? b.categories.filter((c: unknown): c is LoanType => validCategories.includes(c as LoanType))
      : existing.categories;

    const rates: Partial<Record<LoanType, number>> = { ...existing.rates };
    if (b.rates && typeof b.rates === 'object') {
      for (const cat of validCategories) {
        if (categories.includes(cat)) {
          const val = Number(b.rates[cat]);
          if (Number.isFinite(val) && val > 0) rates[cat] = val;
        } else {
          delete rates[cat];
        }
      }
    }

    state.banks[idx] = {
      ...existing,
      name: typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 80) : existing.name,
      orgType: b.orgType === 'MMT' ? 'MMT' : b.orgType === 'Bank' ? 'Bank' : existing.orgType,
      categories: categories.length > 0 ? categories : existing.categories,
      rates,
      minRate: computeMinRate(rates, Number(b.minRate) > 0 ? Number(b.minRate) : existing.minRate),
      maxAmountMln: Number(b.maxAmountMln) > 0 ? Number(b.maxAmountMln) : existing.maxAmountMln,
      maxTermMonths: Number(b.maxTermMonths) > 0 ? Number(b.maxTermMonths) : existing.maxTermMonths,
      graceMonths: Number.isFinite(Number(b.graceMonths)) ? Math.max(0, Number(b.graceMonths)) : existing.graceMonths,
      phone: typeof b.phone === 'string' ? b.phone.trim().slice(0, 40) : existing.phone,
      website: b.website ? safeHttpUrl(b.website, existing.website) : existing.website,
      description: typeof b.description === 'string' ? b.description.trim().slice(0, 500) : existing.description,
      extraCostsWarning: NEUTRAL_EXTRA_COSTS_WARNING,
      updatedAt: new Date().toISOString().slice(0, 10),
    };

    persistState();
    res.json(getPublicState());
  });

  app.delete('/api/admin/banks/:id', requireAdmin, (req, res) => {
    const idx = state.banks.findIndex((x) => x.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Bank topilmadi.' });
      return;
    }
    state.banks.splice(idx, 1);
    persistState();
    res.json(getPublicState());
  });

  // Admin Settings
  app.put('/api/admin/settings', requireAdmin, (req, res) => {
    const s = req.body ?? {};
    const validThemes: ThemePreset[] = ['navy', 'emerald', 'slate'];

    if (typeof s.brandLogo === 'string' && s.brandLogo.trim()) {
      state.settings.brandLogo = s.brandLogo.trim().slice(0, 3).toUpperCase();
    }
    if (typeof s.brandLogoUrl === 'string') {
      const safeLogo = safeImageSource(s.brandLogoUrl, DEFAULT_LOGO_URL);
      if (safeLogo) state.settings.brandLogoUrl = safeLogo;
    }
    if (typeof s.brandName === 'string' && s.brandName.trim()) {
      state.settings.brandName = s.brandName.trim().slice(0, 40);
    }
    if (validThemes.includes(s.theme)) {
      state.settings.theme = s.theme;
    }
    if (typeof s.channelUsername === 'string') {
      const ch = s.channelUsername.trim().slice(0, 60);
      state.settings.channelUsername = ch ? (ch.startsWith('@') ? ch : `@${ch}`) : '@kreditradar';
    }
    if (Array.isArray(s.banners)) {
      state.settings.banners = s.banners
        .filter((b: unknown) => b && typeof b === 'object')
        .map((b: Partial<AdBanner>) => {
          const rawUrl = typeof b.ctaUrl === 'string' ? b.ctaUrl.trim() : '';
          const safeUrl = rawUrl.startsWith('internal:')
            ? rawUrl
            : safeHttpUrl(rawUrl, 'internal:kalkulyator');
          return {
            id: typeof b.id === 'string' && b.id ? b.id : `bnr-${crypto.randomBytes(4).toString('hex')}`,
            enabled: Boolean(b.enabled),
            title: typeof b.title === 'string' ? b.title.trim().slice(0, 120) : '',
            subtitle: typeof b.subtitle === 'string' ? b.subtitle.trim().slice(0, 220) : '',
            imageUrl: b.imageUrl ? safeImageSource(b.imageUrl, '') : undefined,
            ctaLabel: typeof b.ctaLabel === 'string' && b.ctaLabel.trim() ? b.ctaLabel.trim().slice(0, 40) : 'Batafsil',
            ctaUrl: safeUrl,
            expiresAt: typeof b.expiresAt === 'string' ? b.expiresAt.slice(0, 10) : '',
          };
        })
        .filter((b: AdBanner) => b.title.length > 0)
        .slice(0, 12);
    }
    if (s.cbuIndicators && typeof s.cbuIndicators === 'object') {
      const ind = s.cbuIndicators;
      const cur = state.settings.cbuIndicators;
      state.settings.cbuIndicators = {
        policyRate: Number.isFinite(Number(ind.policyRate)) ? Number(ind.policyRate) : cur.policyRate,
        npl: Number.isFinite(Number(ind.npl)) ? Number(ind.npl) : cur.npl,
        ldr: Number.isFinite(Number(ind.ldr)) ? Number(ind.ldr) : cur.ldr,
        lcr: Number.isFinite(Number(ind.lcr)) ? Number(ind.lcr) : cur.lcr,
        car: Number.isFinite(Number(ind.car)) ? Number(ind.car) : cur.car,
        totalLoansTrln: Number.isFinite(Number(ind.totalLoansTrln)) ? Number(ind.totalLoansTrln) : cur.totalLoansTrln,
        retailLoansTrln: Number.isFinite(Number(ind.retailLoansTrln)) ? Number(ind.retailLoansTrln) : cur.retailLoansTrln,
        corporateLoansTrln: Number.isFinite(Number(ind.corporateLoansTrln)) ? Number(ind.corporateLoansTrln) : cur.corporateLoansTrln,
        borrowersMln: Number.isFinite(Number(ind.borrowersMln)) ? Number(ind.borrowersMln) : cur.borrowersMln,
        updatedAt: new Date().toISOString().slice(0, 10),
      };
    }
    if (Array.isArray(s.admins)) {
      state.settings.admins = s.admins
        .filter((a: unknown) => a && typeof a === 'object' && 'telegramId' in a)
        .map((a: { id?: string; telegramId: string; label?: string; addedAt?: string }) => ({
          id: typeof a.id === 'string' ? a.id : `adm-${crypto.randomBytes(4).toString('hex')}`,
          telegramId: String(a.telegramId).replace(/[^\d]/g, '').slice(0, 20),
          label: typeof a.label === 'string' ? a.label.trim().slice(0, 40) : 'Admin',
          addedAt: typeof a.addedAt === 'string' ? a.addedAt.slice(0, 10) : new Date().toISOString().slice(0, 10),
        }))
        .filter((a: { telegramId: string }) => a.telegramId.length >= 4)
        .slice(0, 25);
    }

    persistState();
    res.json(getPublicState());
  });

  app.post('/api/admin/telegram-token', requireAdmin, (req, res) => {
    const { token } = req.body ?? {};
    if (typeof token !== 'string' || !token.trim()) {
      res.status(400).json({ error: 'Token bo‘sh bo‘lmasligi kerak.' });
      return;
    }
    runtimeTelegramToken = token.trim().slice(0, 160);
    res.json({ ok: true, telegramBotConfigured: true });
  });

  // 1. AI Marketolog (Kanal Post Generatori) — Google Search Grounding + <= 850 chars + real URLs
  app.post('/api/admin/ai/viral-post', requireAdmin, async (req, res) => {
    const { topic, style } = req.body ?? {};
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'GEMINI_API_KEY sozlanmagan. Settings > Secrets bo‘limida API kalitni ulang.',
      });
      return;
    }

    const validStyles: MarketingStyle[] = [
      'AIDA',
      "Og'riq va Yechim",
      'Hayratlanarli Statistika',
      'Afsona vs Haqiqat',
      'Tezkor Chek-list',
    ];
    const chosenStyle: MarketingStyle = validStyles.includes(style as MarketingStyle)
      ? (style as MarketingStyle)
      : 'AIDA';

    const today = new Date().toISOString().slice(0, 10);
    const topicHint = typeof topic === 'string' ? topic.trim().slice(0, 300) : '';
    const ind = state.settings.cbuIndicators;

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        tools: [{ type: 'google_search' }],
        system_instruction: `Siz O‘zbekistondagi ${state.settings.channelUsername} moliyaviy himoya Telegram kanali uchun bosh marketologsiz.
QAT’IY FAKT-CHEKING VA FORMAT QOIDALARI:
1) HECH QACHON o‘zingizdan raqam, foiz, qonun moddasi yoki soxta havola (URL) to‘qib chiqarmang! Faqat jonli Google qidiruv orqali O‘zbekistonning rasmiy saytlaridan (lex.uz, cbu.uz, bankxizmatlari.uz, sud.uz, mib.uz, raqobat.gov.uz, my.gov.uz, infokredit.uz va tijorat banklari rasmiy saytlari) topilgan REAL fakt, sana va haqiqiy URL havolani keltiring.
2) Faqat 1 TA lo‘nda tayyor post yozing (variantlar bermang). Jami matn uzunligi 850 belgidan OSHMASIN.
3) Hech qanday Markdown belgisini (###, **, *, __, ---, #) ISHLATMANG. Faqat toza oddiy matn yozing.
4) Uslub: ${chosenStyle}. ${MARKETING_INSTRUCTIONS[chosenStyle]}
5) Agar mavzuga mos kelsa, Admin kiritgan joriy MB indikatorlaridan foydalanishingiz mumkin: Asosiy stavka ${ind.policyRate}%, NPL ${ind.npl}%, Jami kreditlar ${ind.totalLoansTrln} trln so‘m, Aholi kreditlari ${ind.retailLoansTrln} trln so‘m, Biznes kreditlari ${ind.corporateLoansTrln} trln so‘m, Qarz oluvchilar ${ind.borrowersMln} mln kishi.
6) Postning birinchi qatori qisqa kuchli sarlavha bo‘lsin. Oxirida haqiqiy rasmiy manba URL va sanani (${today}) yozing.`,
        input: topicHint
          ? `Mavzu: "${topicHint}". Jonli qidiruv orqali rasmiy O‘zbekiston manbalarini tekshirib, ${chosenStyle} uslubida 1 ta tayyor Telegram post (maksimal 850 belgi) yozing.`
          : `O‘zbekiston aholisi uchun hozirgi eng dolzarb kredit yoki iste’molchi huquqi mavzusini jonli qidiruvdan topib, ${chosenStyle} uslubida 1 ta tayyor Telegram post (maksimal 850 belgi) yozing.`,
      });

      const cleaned = stripMarkdownServer(interaction.output_text ?? '');
      const sources = extractGroundedSources(interaction as { steps?: Array<Record<string, unknown>> });
      const lines = cleaned.split('\n').filter((l) => l.trim().length > 0);
      const headline = lines[0]?.slice(0, 95) || 'KreditRadar: Moliyaviy tahlil';

      res.json({
        headline,
        content: cleaned,
        style: chosenStyle,
        sources,
        date: today,
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 2. AI Yurist (Xalq Posboni) — Strict Fact-Checking + Google Search Grounding + Article AND Live Phone Script
  app.post('/api/admin/ai/lawyer', requireAdmin, async (req, res) => {
    const { question, mode } = req.body ?? {};
    const isSuggest = mode === 'suggest';
    if (!isSuggest && (typeof question !== 'string' || question.trim().length < 5)) {
      res.status(400).json({ error: 'Yuridik savolni batafsilroq kiriting.' });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'GEMINI_API_KEY sozlanmagan. Settings > Secrets bo‘limida API kalitni ulang.',
      });
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    const userPrompt = isSuggest
      ? 'O‘zbekistonda hozir aholi eng ko‘p duch kelayotgan dolzarb kredit/bank/kollektor muammolaridan 1 tasini jonli qidiruv orqali tanlang va quyidagi qat’iy formatda javob bering.'
      : question.trim().slice(0, 1500);

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        tools: [{ type: 'google_search' }],
        system_instruction: `Siz "AI Yurist — Xalq Posboni" — O‘zbekiston bank va iste’molchi huquqlari bo‘yicha xolis huquqshunossiz.

QAT’IY FAKT-CHEKING QOIDASI:
HECH QACHON o‘zingdan qonun moddasi, raqam yoki soxta havola to‘qib chiqarma! Faqat jonli qidiruv orqali O‘zbekistonning rasmiy saytlaridan (Lex.uz, Cbu.uz, Bankxizmatlari.uz, Sud.uz, Mib.uz, Raqobat.gov.uz, My.gov.uz, Infokredit.uz va tijorat banklari rasmiy saytlari) topilgan REAL hujjat nomi, moddasi, sanasi va haqiqiy ishlaydigan havolasini (URL) keltir. Agar rasmiy manbadan aniq tasdiq topilmasa, o‘zingdan to‘qimasdan ochiqchasiga: "Bu masala bo‘yicha rasmiy bazadan aniq hujjat topilmadi, qo‘shimcha tekshirish talab etiladi." deb yoz.

FORMAT QOIDASI:
Hech qanday Markdown belgisini (###, **, *, __, ---, #) ISHLATMANG. Faqat toza oddiy matn yozing va javobni aniq quyidagi 4 ta belgi bilan ajrating:

[SARLAVHA]
(Qisqa tushunarli savol yoki mavzu nomi, 1 qator)

[MAQOLA]
(Oddiy xalq tushunadigan sodda va qisqa tilda 3-4 abzats tushuntirish. Oxirida real rasmiy hujjat nomi, ishlaydigan URL va sana ${today} ni yozing.)

[SKRIPT]
(Fuqaro bank xodimi yoki kollektorga telefonda to‘g‘ridan-to‘g‘ri o‘qib berishi uchun birinchi shaxsdan yozilgan 3-4 jumlali xotirjam va qat’iy javob skripti. Masalan: "Iltimos, F.I.Sh.ingizni va lavozimingizni ayting...", "Sizning bunga haqqingiz yo‘q...")

[ASOS]
(1 qatorli qisqa qonuniy asos yoki rasmiy hujjat nomi; tasdiq topilmagan bo‘lsa, qo‘shimcha tekshirish talab etilishini yozing.)`,
        input: userPrompt,
      });

      const rawOutput = interaction.output_text ?? '';
      const sources = extractGroundedSources(interaction as { steps?: Array<Record<string, unknown>> });

      const grab = (tag: string, nextTags: string[]) => {
        const startIdx = rawOutput.indexOf(`[${tag}]`);
        if (startIdx === -1) return '';
        const after = rawOutput.slice(startIdx + tag.length + 2);
        let endIdx = after.length;
        for (const nt of nextTags) {
          const idx = after.indexOf(`[${nt}]`);
          if (idx !== -1 && idx < endIdx) endIdx = idx;
        }
        return stripMarkdownServer(after.slice(0, endIdx));
      };

      const parsedHeadline =
        grab('SARLAVHA', ['MAQOLA', 'SKRIPT', 'ASOS']) ||
        (isSuggest ? 'Huquqiy himoya bo‘yicha dolzarb javob' : question.trim().slice(0, 95));
      const parsedArticle = grab('MAQOLA', ['SKRIPT', 'ASOS']) || stripMarkdownServer(rawOutput);
      const parsedScript =
        grab('SKRIPT', ['ASOS']) ||
        'Iltimos, to‘liq F.I.Sh.ingiz va lavozimingizni ayting. Ushbu talabingizni menga rasmiy yozma shaklda yuborishingizni so‘rayman. Og‘zaki bosim asosida qaror qabul qilmayman va kerak bo‘lsa Markaziy bankka (71 200-00-44) murojaat qilaman.';
      const parsedLegalNote =
        grab('ASOS', []) || 'Rasmiy manbadan qo‘shimcha tekshirish talab etiladi.';

      res.json({
        headline: parsedHeadline,
        article: parsedArticle,
        script: parsedScript,
        scriptLegalNote: parsedLegalNote,
        sources,
        date: today,
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Save AI Yurist / Marketolog article directly to Himoya
  app.post('/api/admin/protection/posts', requireAdmin, (req, res) => {
    const { category, question, content, sourceTitle, sourceUrl, date } = req.body ?? {};
    const cleanText = stripMarkdownServer(typeof content === 'string' ? content : '');
    const cleanTitle = stripMarkdownServer(typeof question === 'string' ? question : '');
    if (!cleanTitle || cleanText.length < 15) {
      res.status(400).json({ error: 'Sarlavha va matn bo‘sh bo‘lmasligi kerak.' });
      return;
    }

    const paragraphs = cleanText
      .split('\n')
      .map((p) => p.trim())
      .filter(Boolean);

    const card: QaCard = {
      id: `qa-custom-${crypto.randomBytes(4).toString('hex')}`,
      category: typeof category === 'string' && category.trim() ? category.trim().slice(0, 40) : 'Huquqiy tahlil',
      question: cleanTitle.slice(0, 160),
      shortAnswer: (paragraphs[0] ?? cleanText).slice(0, 260),
      details: paragraphs.slice(1).length > 0 ? paragraphs.slice(1, 10) : [cleanText],
      sourceTitle:
        typeof sourceTitle === 'string' && sourceTitle.trim()
          ? sourceTitle.trim().slice(0, 90)
          : 'Rasmiy manba (cbu.uz / Lex.uz)',
      sourceUrl: safeHttpUrl(sourceUrl, 'https://cbu.uz/oz/consumer-protection/'),
      date: typeof date === 'string' && date.trim() ? date.slice(0, 10) : new Date().toISOString().slice(0, 10),
    };

    state.customQaCards.unshift(card);
    if (state.customQaCards.length > 50) state.customQaCards.length = 50;
    persistState();
    res.status(201).json(getPublicState());
  });

  app.delete('/api/admin/protection/posts/:id', requireAdmin, (req, res) => {
    state.customQaCards = state.customQaCards.filter((q) => q.id !== req.params.id);
    persistState();
    res.json(getPublicState());
  });

  // Save AI Yurist live phone script directly to Yordam (SOS)
  app.post('/api/admin/sos/scripts', requireAdmin, (req, res) => {
    const { situation, legalNote, script } = req.body ?? {};
    const cleanSituation = stripMarkdownServer(typeof situation === 'string' ? situation : '');
    const cleanScript = stripMarkdownServer(typeof script === 'string' ? script : '');
    const cleanNote = stripMarkdownServer(typeof legalNote === 'string' ? legalNote : '');

    if (!cleanSituation || cleanScript.length < 15) {
      res.status(400).json({ error: 'Vaziyat va javob skripti bo‘sh bo‘lmasligi kerak.' });
      return;
    }

    const entry: CollectorScript = {
      id: `scr-custom-${crypto.randomBytes(4).toString('hex')}`,
      situation: cleanSituation.slice(0, 120),
      legalNote: cleanNote.slice(0, 160) || 'Rasmiy manba asosida',
      script: cleanScript.slice(0, 800),
    };

    state.customScripts.unshift(entry);
    if (state.customScripts.length > 40) state.customScripts.length = 40;
    persistState();
    res.status(201).json(getPublicState());
  });

  app.delete('/api/admin/sos/scripts/:id', requireAdmin, (req, res) => {
    state.customScripts = state.customScripts.filter((s) => s.id !== req.params.id);
    persistState();
    res.json(getPublicState());
  });

  // Admin Video Lessons manager (YouTube / Telegram video URL)
  app.post('/api/admin/videos', requireAdmin, (req, res) => {
    const { title, topic, videoUrl, duration, summary } = req.body ?? {};
    const cleanTitle = stripMarkdownServer(typeof title === 'string' ? title : '');
    const cleanTopic = stripMarkdownServer(typeof topic === 'string' ? topic : '');
    const safeUrl = safeHttpUrl(videoUrl, '');

    if (!cleanTitle || !safeUrl) {
      res.status(400).json({ error: 'Video sarlavhasi va to‘g‘ri havola (https://...) kiriting.' });
      return;
    }

    const lesson: VideoLesson = {
      id: `vid-custom-${crypto.randomBytes(4).toString('hex')}`,
      title: cleanTitle.slice(0, 120),
      topic: cleanTopic.slice(0, 50) || 'Video qo‘llanma',
      duration: typeof duration === 'string' && duration.trim() ? duration.trim().slice(0, 12) : 'Video',
      summary:
        stripMarkdownServer(typeof summary === 'string' ? summary : '').slice(0, 300) ||
        'KreditRadar jamoasi tomonidan qo‘shilgan foydali video dars.',
      keyTakeaways: ['Video darsni ko‘rish uchun pastdagi tugmani bosing.'],
      thumbnail: '/src/assets/images/video_thumb_interest_1798143843993.jpg',
      videoUrl: safeUrl,
    };

    state.customVideos.unshift(lesson);
    if (state.customVideos.length > 30) state.customVideos.length = 30;
    persistState();
    res.status(201).json(getPublicState());
  });

  app.delete('/api/admin/videos/:id', requireAdmin, (req, res) => {
    state.customVideos = state.customVideos.filter((v) => v.id !== req.params.id);
    persistState();
    res.json(getPublicState());
  });

  // Publish AI Marketolog post + 1200x800 image to Telegram channel via sendPhoto
  app.post('/api/admin/publish/telegram', requireAdmin, async (req, res) => {
    if (!runtimeTelegramToken) {
      res.status(400).json({
        error: 'Telegram Bot Token kiritilmagan. Avval Sozlamalar bo‘limida tokenni ulang (va botni kanalga admin qiling).',
      });
      return;
    }

    const { text, imageDataUrl, buttonLabel } = req.body ?? {};
    const cleanText = stripMarkdownServer(typeof text === 'string' ? text : '');
    if (!cleanText) {
      res.status(400).json({ error: 'Yuboriladigan matn bo‘sh.' });
      return;
    }

    const channel = state.settings.channelUsername.trim() || '@kreditradar';
    const chatId = channel.startsWith('@') || /^-?\d+$/.test(channel) ? channel : `@${channel}`;
    const appUrl = safeHttpUrl(
      process.env.APP_URL,
      'https://t.me/' + chatId.replace(/^@/, ''),
    );
    const replyMarkup = JSON.stringify({
      inline_keyboard: [
        [
          {
            text:
              typeof buttonLabel === 'string' && buttonLabel.trim()
                ? buttonLabel.trim().slice(0, 48)
                : 'KreditRadar ilovasini ochish',
            url: appUrl,
          },
        ],
      ],
    });

    try {
      let tgRes: globalThis.Response;
      if (
        typeof imageDataUrl === 'string' &&
        /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(imageDataUrl) &&
        imageDataUrl.length < 5_000_000
      ) {
        const b64 = imageDataUrl.split(',')[1];
        const buffer = Buffer.from(b64, 'base64');
        const form = new FormData();
        form.append('chat_id', chatId);
        form.append('caption', cleanText.slice(0, 1020));
        form.append('reply_markup', replyMarkup);
        form.append('photo', new Blob([buffer], { type: 'image/png' }), 'kreditradar-card.png');

        tgRes = await fetch(`https://api.telegram.org/bot${runtimeTelegramToken}/sendPhoto`, {
          method: 'POST',
          body: form,
        });
      } else {
        tgRes = await fetch(`https://api.telegram.org/bot${runtimeTelegramToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text: cleanText.slice(0, 4000),
            reply_markup: JSON.parse(replyMarkup),
          }),
        });
      }

      const tgData = (await tgRes.json()) as { ok?: boolean; description?: string; result?: { message_id?: number } };
      if (!tgRes.ok || !tgData.ok) {
        res.status(502).json({
          error: `Telegram API xatosi: ${tgData.description || 'Kanalga yuborib bo‘lmadi. Bot token va kanal admin huquqini tekshiring.'}`,
        });
        return;
      }

      res.json({ ok: true, channel: chatId, messageId: tgData.result?.message_id ?? null });
    } catch {
      res.status(502).json({
        error: 'Telegram serveri bilan bog‘lanib bo‘lmadi. Internet yoki bot tokenni tekshiring.',
      });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KreditRadar server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start KreditRadar server:', err);
  process.exit(1);
});
