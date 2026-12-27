export const STANDARD_LOAN_TYPES = [
  'Mikroqarz',
  'Onlayn mikroqarz',
  "Iste'mol krediti",
  'Avtokredit',
  'Ipoteka (birlamchi)',
  'Ipoteka (ikkilamchi)',
  "Ta'lim krediti",
  'Yashil kredit',
  'Overdraft',
  'Tadbirkorlik',
] as const;

export type StandardLoanType = (typeof STANDARD_LOAN_TYPES)[number];

export type LoanType = StandardLoanType | (string & {});

export type OrgType = 'Bank' | 'MMT';

export type NavTab = 'banklar' | 'kalkulyator' | 'himoya' | 'sos' | 'qarzlarim';

export type CalcMode = 'jadval' | 'nasiya' | 'qarzyuki';

export type ThemePreset = 'navy' | 'emerald' | 'slate';

export type MarketingStyle =
  | 'AIDA'
  | "Og'riq va Yechim"
  | 'Hayratlanarli Statistika'
  | 'Afsona vs Haqiqat'
  | 'Tezkor Chek-list'
  | 'Savol-Javob (Q&A)';

export type CoverTemplateId = 'protection' | 'secrets' | 'analysis' | 'warning';

export const DEFAULT_LOGO_URL = '/assets/aistudio/image_52383250_460af1af.jpg';

export const NEUTRAL_EXTRA_COSTS_WARNING =
  'E’tibor bering: ushbu kredit turida garov mulkini sug‘urtalash, mustaqil baholash va notarial rasmiylashtirish kabi qo‘shimcha xarajatlar bo‘lishi mumkin. Shartnomani imzolashdan oldin bank xodimidan ularning aniq miqdorini so‘rab oling.';

export interface GroundedSource {
  url: string;
  title?: string;
}

export type LoanMarketType = 'Birlamchi' | 'Ikkilamchi' | 'Elektromobil' | 'Barchasi';

export interface LoanProduct {
  id: string;
  name: string;
  category: LoanType;
  minRate: number;
  maxRate?: number;
  maxAmountMln: number;
  maxTermMonths: number;
  graceMonths?: number;
  downPaymentPct?: number;
  downPaymentMin?: number; // 0, 15, 20, 25, 30...
  incomeProofRequired?: boolean;
  marketType?: LoanMarketType;
  eligibility: string;
  sourceNote?: string;
  sourceUrl?: string;
}

export interface BackgroundSyncStatus {
  id?: string;
  status: 'idle' | 'running' | 'completed' | 'error';
  currentStep: number;
  totalSteps: number;
  currentCategory: string | null;
  updatedBanksCount: number;
  updatedTariffsCount: number;
  startedAt: string | null;
  updatedAt: string | null;
  completedAt: string | null;
  message: string;
  sources?: GroundedSource[];
}

export interface BankOffer {
  id: string;
  name: string;
  shortCode: string;
  orgType: OrgType;
  accentColor: string;
  categories: LoanType[];
  rates: Partial<Record<LoanType, number>>; // min annual % rate per loan type
  products?: LoanProduct[]; // all active retail loan products with ranges & eligibility
  minRate: number; // overall lowest annual %
  maxAmountMln: number; // million UZS
  maxTermMonths: number;
  graceMonths: number;
  phone: string;
  website: string;
  description: string;
  documents: string[];
  extraCostsWarning: string;
  updatedAt: string;
  verifiedAt?: string; // exact YYYY-MM-DD HH:mm timestamp of last AI Google Search verification
}

export interface CbuIndicators {
  policyRate: number; // Asosiy stavka (%)
  npl: number; // Muammoli kreditlar ulushi (%)
  ldr: number; // Kredit-depozit nisbati (%)
  lcr: number; // Likvidlik qoplash koeffitsienti (%)
  car: number; // Kapital yetarliligi (%)
  totalLoansTrln: number; // Jami kreditlar hajmi (trln so‘m)
  retailLoansTrln: number; // Jismoniy shaxslar kreditlari (trln so‘m)
  corporateLoansTrln: number; // Yuridik shaxslar kreditlari (trln so‘m)
  borrowersMln: number; // Kredit oluvchilar soni (mln kishi)
  updatedAt: string;
}

export interface AdBanner {
  id: string;
  enabled: boolean;
  title: string;
  subtitle: string;
  imageUrl?: string;
  ctaLabel: string;
  ctaUrl: string;
  expiresAt?: string; // YYYY-MM-DD
}

export interface AdminEntry {
  id: string;
  telegramId: string;
  label: string;
  addedAt: string;
}

export interface AppSettings {
  brandLogo: string;
  brandLogoUrl: string;
  brandName: string;
  theme: ThemePreset;
  channelUsername: string;
  telegramBotConfigured: boolean;
  banners: AdBanner[];
  cbuIndicators: CbuIndicators;
  admins: AdminEntry[];
}

export interface AppealItem {
  id: string;
  type: 'Kredit muammosi' | 'Ilova taklifi';
  name: string;
  contact: string;
  telegramId?: string;
  bankName?: string;
  message: string;
  status?: 'Yangi' | 'Javob berildi';
  adminReply?: string;
  repliedAt?: string;
  createdAt: string;
}

export interface UserDebt {
  id: string;
  title: string;
  lenderName: string;
  principal: number; // UZS
  annualRate: number; // %
  termMonths: number;
  monthlyPayment: number; // UZS
  paymentDay: number; // 1..28
  remainingMonths: number;
  remind3Days: boolean;
  remind1Day: boolean;
  createdAt: string;
}

export interface QaCard {
  id: string;
  category: string;
  question: string;
  shortAnswer: string;
  details: string[];
  sourceTitle: string;
  sourceUrl: string;
  date: string;
}

export interface LetterTemplate {
  id: string;
  title: string;
  purpose: string;
  legalBasis: string;
  body: string;
}

export interface GlossaryItem {
  term: string;
  short: string;
  explanation: string;
}

export interface VideoLesson {
  id: string;
  title: string;
  duration: string;
  topic: string;
  summary: string;
  keyTakeaways: string[];
  thumbnail: string;
  thumbnailUrl?: string;
  coverTemplate?: CoverTemplateId;
  videoUrl?: string;
  createdAt?: string;
}

export interface SosContact {
  id: string;
  name: string;
  role: string;
  phone?: string;
  phoneDisplay?: string;
  url: string;
  urlLabel: string;
  description: string;
  accent: string;
}

export interface CollectorScript {
  id: string;
  situation: string;
  legalNote: string;
  script: string;
}

export interface SyncMeta {
  lastSyncedAt: string | null;
  lastSyncDateDisplay: string | null;
  sourceSummary: string;
  updatedIndicatorsCount: number;
  updatedBanksCount: number;
  sources: GroundedSource[];
  status: 'idle' | 'ok' | 'partial' | 'error';
  message?: string;
}

export interface PublicAppState {
  banks: BankOffer[];
  settings: AppSettings;
  customQaCards: QaCard[];
  customScripts: CollectorScript[];
  customVideos: VideoLesson[];
  syncMeta: SyncMeta;
  stats: {
    totalUsers: number;
    activeToday: number;
    calculationsCount: number;
    appealsCount: number;
    bankCount: number;
    mmtCount: number;
  };
}

export interface ScheduleRow {
  month: number;
  payment: number;
  principalPart: number;
  interestPart: number;
  balance: number;
}
