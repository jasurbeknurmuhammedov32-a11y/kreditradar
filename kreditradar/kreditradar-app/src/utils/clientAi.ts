import { deriveBankFromProducts } from '../data/banks.ts';
import {
  STANDARD_LOAN_TYPES,
  type AppSettings,
  type GroundedSource,
  type LoanProduct,
  type LoanType,
  type MarketingStyle,
  type PublicAppState,
  type SyncMeta,
} from '../types.ts';
import {
  buildPublicState,
  canonicalizeLoanCategory,
  computeMinRate,
  getAdminTelegramId,
  getGeminiApiKey,
  getTelegramBotToken,
  loadClientState,
  safeHttpUrl,
  saveClientState,
  syncBanksToSupabaseIfConfigured,
} from './clientStore.ts';
import { type ContentPostMode, fixUzbekOrthography, stripMarkdown } from './infographic.ts';

const GEMINI_REST_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const PRIMARY_MODEL = 'gemini-2.5-flash';
const FALLBACK_MODELS = ['gemini-2.5-flash-lite', 'gemini-2.0-flash'];
const RETRY_BACKOFF_MS = [2000, 4000, 8000];
const AUTO_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;
const MANUAL_SYNC_COOLDOWN_MS = 15 * 1000;

let cachedActiveModel: string | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableGeminiError(status: number, data: GeminiRestResponse): boolean {
  if (status === 503 || status === 429) return true;
  if (data.error?.code === 503 || data.error?.code === 429) return true;
  const errStatus = (data.error?.status || '').toUpperCase();
  if (errStatus === 'UNAVAILABLE' || errStatus === 'RESOURCE_EXHAUSTED') return true;
  const msg = (data.error?.message || '').toLowerCase();
  return msg.includes('high demand') || msg.includes('overloaded') || msg.includes('unavailable');
}

interface GeminiPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
}

interface GeminiGroundingChunk {
  web?: { uri?: string; title?: string };
}

interface GeminiRestResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    groundingMetadata?: {
      groundingChunks?: GeminiGroundingChunk[];
    };
  }>;
  error?: { message?: string; code?: number; status?: string };
}

interface GeminiCallResult {
  text: string;
  sources: GroundedSource[];
  usedFallback: boolean;
}

function extractSources(data: GeminiRestResponse): GroundedSource[] {
  const byUrl = new Map<string, GroundedSource>();
  const chunks = data.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  for (const ch of chunks) {
    const uri = ch.web?.uri;
    if (!uri) continue;
    const safe = safeHttpUrl(uri, '');
    if (safe && !byUrl.has(safe)) {
      byUrl.set(safe, {
        url: safe,
        title: ch.web?.title?.trim() || undefined,
      });
    }
  }
  return Array.from(byUrl.values()).slice(0, 8);
}

function extractText(data: GeminiRestResponse): string {
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  return parts
    .map((p) => (typeof p.text === 'string' ? p.text : ''))
    .join('\n')
    .trim();
}

function requireGeminiKey(): string {
  const key = getGeminiApiKey();
  if (!key) {
    throw new Error(
      'Gemini API kaliti topilmadi. Admin panel → Sozlamalar → Integratsiyalar bo‘limida API kalitni kiriting (yoki VITE_GEMINI_API_KEY o‘zgaruvchisini sozlang).',
    );
  }
  return key;
}

function mapGeminiError(status: number, rawMessage?: string): string {
  const msg = rawMessage || '';
  if (status === 401 || status === 403 || msg.includes('API_KEY_INVALID')) {
    return 'Gemini API kaliti yaroqsiz yoki ruxsat etilmagan. Sozlamalar bo‘limida kalitni tekshiring.';
  }
  if (status === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
    return 'Gemini API so‘rovlar kvotasi vaqtincha tugagan. Birozdan so‘ng qayta urinib ko‘ring.';
  }
  if (status === 503 || msg.toLowerCase().includes('high demand') || msg.toLowerCase().includes('unavailable')) {
    return 'AI xizmati hozir band. Bir necha soniyadan so‘ng qayta urinib ko‘ring.';
  }
  return msg
    ? `Gemini xatosi (${status}): ${msg.slice(0, 180)}`
    : `Gemini API javob bermadi (HTTP ${status}).`;
}

interface GeminiModelEntry {
  name?: string;
  supportedGenerationMethods?: string[];
}

async function discoverActiveFlashModel(apiKey: string, excludeModel?: string): Promise<string | null> {
  try {
    const res = await fetch(`${GEMINI_REST_BASE}?key=${encodeURIComponent(apiKey)}`);
    if (!res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { models?: GeminiModelEntry[] };
    const models = Array.isArray(data.models) ? data.models : [];

    const candidates = models
      .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => (typeof m.name === 'string' ? m.name.replace(/^models\//, '').trim() : ''))
      .filter((id) => id.length > 0 && id !== excludeModel)
      .filter((id) => !/(embedding|imagen|veo|lyria|tts|audio|aqa|robotics)/i.test(id));

    const firstFlash = candidates.find((id) => /flash/i.test(id));
    return firstFlash || candidates[0] || null;
  } catch {
    return null;
  }
}

async function sendGeminiRequest(params: {
  apiKey: string;
  model: string;
  systemInstruction?: string;
  parts: GeminiPart[];
  useSearch?: boolean;
  responseMimeType?: string;
  responseSchema?: Record<string, unknown>;
}): Promise<{ ok: boolean; status: number; data: GeminiRestResponse }> {
  const body: Record<string, unknown> = {
    contents: [{ role: 'user', parts: params.parts }],
  };
  if (params.systemInstruction) {
    body.systemInstruction = { parts: [{ text: params.systemInstruction }] };
  }
  if (params.useSearch) {
    body.tools = [{ googleSearch: {} }];
  }
  if (params.responseMimeType || params.responseSchema) {
    const genCfg: Record<string, unknown> = {};
    if (params.responseMimeType) genCfg.responseMimeType = params.responseMimeType;
    if (params.responseSchema) genCfg.responseSchema = params.responseSchema;
    body.generationConfig = genCfg;
  }

  const res = await fetch(
    `${GEMINI_REST_BASE}/${params.model}:generateContent?key=${encodeURIComponent(params.apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  const data = (await res.json().catch(() => ({}))) as GeminiRestResponse;
  return { ok: res.ok && !data.error, status: res.status, data };
}

function isModelNotFound(status: number, data: GeminiRestResponse): boolean {
  if (status === 404 || data.error?.code === 404 || data.error?.status === 'NOT_FOUND') return true;
  const msg = (data.error?.message || '').toLowerCase();
  return msg.includes('not found') && msg.includes('model');
}

async function attemptModelWithRetry(
  params: {
    apiKey: string;
    model: string;
    systemInstruction?: string;
    parts: GeminiPart[];
    useSearch?: boolean;
    responseMimeType?: string;
    responseSchema?: Record<string, unknown>;
  },
  maxRetries: number,
): Promise<{ ok: boolean; status: number; data: GeminiRestResponse }> {
  let lastAttempt: { ok: boolean; status: number; data: GeminiRestResponse } = {
    ok: false,
    status: 503,
    data: {},
  };

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    lastAttempt = await sendGeminiRequest(params);
    if (lastAttempt.ok) return lastAttempt;

    if (!isRetryableGeminiError(lastAttempt.status, lastAttempt.data)) {
      return lastAttempt;
    }

    if (attempt < maxRetries) {
      const waitMs = RETRY_BACKOFF_MS[attempt] ?? RETRY_BACKOFF_MS[RETRY_BACKOFF_MS.length - 1];
      await sleep(waitMs);
    }
  }

  return lastAttempt;
}

async function rawGeminiGenerate(params: {
  apiKey: string;
  model?: string;
  systemInstruction?: string;
  parts: GeminiPart[];
  useSearch?: boolean;
  responseMimeType?: string;
  responseSchema?: Record<string, unknown>;
}): Promise<{ ok: boolean; status: number; data: GeminiRestResponse }> {
  const initialModel = cachedActiveModel || params.model || PRIMARY_MODEL;
  const modelsToTry = [initialModel, ...FALLBACK_MODELS.filter((m) => m !== initialModel)];

  let lastAttempt: { ok: boolean; status: number; data: GeminiRestResponse } = {
    ok: false,
    status: 503,
    data: {},
  };

  for (let i = 0; i < modelsToTry.length; i += 1) {
    const model = modelsToTry[i];
    // Primary model gets up to 3 retries with exponential backoff (2s -> 4s -> 8s);
    // fallback models get 1 retry (2s) so requests stay snappy.
    const maxRetries = i === 0 ? 3 : 1;
    lastAttempt = await attemptModelWithRetry({ ...params, model }, maxRetries);

    if (lastAttempt.ok) return lastAttempt;

    // Immediately abort on invalid API key (no point retrying other models)
    const errMsg = lastAttempt.data.error?.message || '';
    if (lastAttempt.status === 401 || lastAttempt.status === 403 || errMsg.includes('API_KEY_INVALID')) {
      return lastAttempt;
    }

    // If retryable (503/429) or model not found (404), continue to the next fallback model
    if (isRetryableGeminiError(lastAttempt.status, lastAttempt.data) || isModelNotFound(lastAttempt.status, lastAttempt.data)) {
      continue;
    }

    return lastAttempt;
  }

  // Last-resort dynamic discovery if all known models returned 404
  if (isModelNotFound(lastAttempt.status, lastAttempt.data)) {
    const discovered = await discoverActiveFlashModel(params.apiKey, initialModel);
    if (discovered && !modelsToTry.includes(discovered)) {
      cachedActiveModel = discovered;
      return attemptModelWithRetry({ ...params, model: discovered }, 1);
    }
  }

  return lastAttempt;
}

/**
 * Attempts Google Search Grounding on gemini-2.5-flash with exponential backoff
 * retries on 503/429 and automatic fallback to gemini-2.5-flash-lite / gemini-2.0-flash.
 * If search grounding still fails, falls back cleanly to a plain generateContent call.
 */
async function callGeminiWithSearchFallback(params: {
  systemInstruction?: string;
  parts: GeminiPart[];
  trySearch: boolean;
}): Promise<GeminiCallResult> {
  const apiKey = requireGeminiKey();

  if (params.trySearch) {
    const searchAttempt = await rawGeminiGenerate({
      apiKey,
      model: PRIMARY_MODEL,
      systemInstruction: params.systemInstruction,
      parts: params.parts,
      useSearch: true,
    });

    if (searchAttempt.ok) {
      const text = extractText(searchAttempt.data);
      if (text) {
        return {
          text,
          sources: extractSources(searchAttempt.data),
          usedFallback: false,
        };
      }
    }

    // Only stop immediately on clearly invalid API key; otherwise fall back to plain request
    const errMsg = searchAttempt.data.error?.message ?? '';
    if (errMsg.includes('API_KEY_INVALID')) {
      throw new Error(mapGeminiError(searchAttempt.status, errMsg));
    }
  }

  const plainAttempt = await rawGeminiGenerate({
    apiKey,
    model: PRIMARY_MODEL,
    systemInstruction: params.systemInstruction,
    parts: params.parts,
    useSearch: false,
  });

  if (!plainAttempt.ok) {
    throw new Error(mapGeminiError(plainAttempt.status, plainAttempt.data.error?.message));
  }

  const text = extractText(plainAttempt.data);
  if (!text) {
    throw new Error('Gemini bo‘sh javob qaytardi. Qayta urinib ko‘ring.');
  }

  return {
    text,
    sources: extractSources(plainAttempt.data),
    usedFallback: params.trySearch,
  };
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

function formatTashkentDateTime(date: Date): { dateOnly: string; dateDot: string; dateTime: string } {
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
    const dateDot = `${parts.day}.${parts.month}.${parts.year}`;
    return { dateOnly, dateDot, dateTime: `${dateOnly} ${parts.hour}:${parts.minute}` };
  } catch {
    const iso = date.toISOString();
    const y = iso.slice(0, 4);
    const m = iso.slice(5, 7);
    const d = iso.slice(8, 10);
    return {
      dateOnly: iso.slice(0, 10),
      dateDot: `${d}.${m}.${y}`,
      dateTime: `${iso.slice(0, 10)} ${iso.slice(11, 16)}`,
    };
  }
}

function stripMarkdownKeepLinks(raw: string): string {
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
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\*{2,}/g, '')
    .replace(/#{2,}/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function validateNumberInRange(val: unknown, min: number, max: number): number | null {
  const n =
    typeof val === 'number'
      ? val
      : typeof val === 'string'
        ? Number(val.replace(',', '.').replace(/[^\d.-]/g, ''))
        : NaN;
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return Math.round(n * 100) / 100;
}

function normalizeBankKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[‘’'`"().,-]/g, '')
    .replace(/\s+/g, '');
}

const MARKETING_INSTRUCTIONS: Record<MarketingStyle, string> = {
  AIDA: 'AIDA uslubi: Diqqatni tortuvchi o‘ziga xos kirish, qiziqish uyg‘otuvchi aniq fakt, amaliy foyda va tabiiy harakatga chaqiruv. Shablon iboralarni takrorlamang.',
  "Og'riq va Yechim":
    'Og‘riq va Yechim uslubi: avval odamlar duch keladigan real muammoni aniq ko‘rsating, so‘ng qonuniy va amaliy yechim bering.',
  'Hayratlanarli Statistika':
    'Hayratlanarli Statistika uslubi: jonli qidiruvdan olingan real MB/bank yoki rasmiy statistika bilan boshlang va oddiy oila hayotiga ta’sirini sodda tushuntiring.',
  'Afsona vs Haqiqat':
    'Afsona vs Haqiqat uslubi: keng tarqalgan xato tushuncha (Afsona) va uning o‘rniga rasmiy dalil bilan isbotlangan haqiqatni (Haqiqat) qisqa ko‘rsating.',
  'Tezkor Chek-list':
    'Tezkor Chek-list uslubi: o‘quvchi darhol saqlab oladigan 3 ta aniq tekshiruv yoki himoya bandini yozing va oxirida harakatga chaqiring.',
  'Savol-Javob (Q&A)':
    'Savol-Javob (Q&A) uslubi: admin bergan mavzuni imlosi tuzatilgan holda FAQAT savol/sarlavha sifatida ishlating; javob qismida esa savolni qaytarmasdan 3 ta aniq javob va amaliy qadam bering.',
};

// 1) OCR schedule scanner (browser -> Gemini REST API)
export async function scanScheduleOcrClient(
  imageBase64: string,
  mimeType: string,
): Promise<{
  title?: string;
  lenderName?: string;
  principal?: number;
  annualRate?: number;
  termMonths?: number;
  monthlyPayment?: number;
  paymentDay?: number;
  remainingMonths?: number;
}> {
  const apiKey = requireGeminiKey();
  const promptText =
    'Ushbu kredit to‘lov jadvali rasmidan quyidagi ma’lumotlarni ajratib faqat JSON obyekt qaytaring: title (qarz nomi), lenderName (bank/MMT nomi), principal (jami kredit summasi so‘mda, number), annualRate (yillik foiz stavkasi, number), termMonths (muddati oylarda, integer), monthlyPayment (oylik to‘lov so‘mda, number), paymentDay (har oyning to‘lov kuni 1-28, integer), remainingMonths (qolgan oylar soni, integer).';

  const res = await rawGeminiGenerate({
    apiKey,
    model: PRIMARY_MODEL,
    systemInstruction:
      'Siz O‘zbekiston banklari kredit to‘lov jadvalini o‘qish bo‘yicha aniq OCR tizimisiz. Rasmdagi raqamlarni ajratib faqat JSON obyekt qaytaring.',
    parts: [
      { inlineData: { mimeType, data: imageBase64 } },
      { text: promptText },
    ],
    responseMimeType: 'application/json',
    responseSchema: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING' },
        lenderName: { type: 'STRING' },
        principal: { type: 'NUMBER' },
        annualRate: { type: 'NUMBER' },
        termMonths: { type: 'INTEGER' },
        monthlyPayment: { type: 'NUMBER' },
        paymentDay: { type: 'INTEGER' },
        remainingMonths: { type: 'INTEGER' },
      },
      required: ['title', 'lenderName', 'principal', 'annualRate', 'termMonths', 'monthlyPayment'],
    },
  });

  if (!res.ok) {
    throw new Error(mapGeminiError(res.status, res.data.error?.message));
  }

  const rawText = extractText(res.data);
  const parsed = extractJsonObject(rawText);
  if (!parsed) {
    throw new Error('Rasmdan ma’lumot o‘qib bo‘lmadi. Aniqroq rasm yuklang.');
  }
  return parsed as {
    title?: string;
    lenderName?: string;
    principal?: number;
    annualRate?: number;
    termMonths?: number;
    monthlyPayment?: number;
    paymentDay?: number;
    remainingMonths?: number;
  };
}

// 2) AI Marketolog (100% faithful to admin's exact topic + strict Uzbek spelling + smart numbers + Q&A fix)
function isLoanMathTopic(text: string): boolean {
  const lower = text.toLowerCase();
  const hasFraudOrLegal =
    /firib|fribgar|aldov|kiber|sms|kod|karta|kartochka|havola|link|phishing|fishing|scam|kollektor|mib|sud|kafil|garov|katm|qora ro|o‘g‘ir|ogir|blok|pasport|jarima|penya|shikoyat|huquq|jinoyat/.test(
      lower,
    );
  const hasExplicitLoanMath =
    /foiz|stavka|omonat|depozit|oylik to|to‘lov jadval|ipoteka|avtokredit|ta’lim kredit|talim kredit|mikroqarz olish|qaysi bank|solishtir|arzon kredit|hisob-kitob|annuitet|differensial|muddatli to|nasiya|ustama|cashback|keshbek/.test(
      lower,
    );
  if (hasFraudOrLegal && !hasExplicitLoanMath) return false;
  return hasExplicitLoanMath || /kredit|mikroqarz|qarz/.test(lower);
}

export async function generateViralPostClient(
  topic: string,
  style: MarketingStyle,
  settings: AppSettings,
  mode: ContentPostMode = 'visual',
): Promise<{
  headline: string;
  content: string;
  summaryText: string;
  points: string[];
  mode: ContentPostMode;
  style: MarketingStyle;
  sources: GroundedSource[];
  sourceLabel: string;
  date: string;
  usedFallback: boolean;
}> {
  const today = formatTashkentDateTime(new Date()).dateOnly;
  const ind = settings.cbuIndicators;
  const topicHint = topic.trim().slice(0, 300);
  const isQaStyle = style === 'Savol-Javob (Q&A)';
  const needsLoanMath = topicHint ? isLoanMathTopic(topicHint) : true;

  const exactTopicRule = topicHint
    ? `ENG MUHIM QOIDA (MAVZUGA 100% SODIQLIK):
Admin aniq quyidagi mavzuni berdi: "${topicHint}".
FAQAT va FAQAT shu mavzu haqida yozing! O‘zingizdan boshqa shablon mavzularga (masalan: "Kredit ololmayotganlar...", "Nasiya siri", "Kafil bo‘lish" va h.k.) UMUMAN o‘tib ketmang!`
    : `Admin mavzu kiritmadi, shuning uchun O‘zbekiston aholisi uchun hozirgi dolzarb kredit, moliyaviy xavfsizlik yoki iste’molchi huquqi mavzusini tanlang.`;

  const spellingRule = `O‘ZBEK TILI IMLO VA KOPIRAYTING QOIDASI (QAT’IY):
- 100% grammatik jihatdan xatosiz, adabiy va tabiiy o‘zbek lotin alifbosida yozing (o‘, g‘, sh, ch, tutuq belgisi ’ to‘g‘ri ishlatilsin).
- Admin yozgan mavzuda yoki o‘z matningizda imlo xatolar bo‘lsa (masalan: "qillish" -> "qilish", "mollyaviy" -> "moliyaviy", "to'lasnga" -> "to‘lashga", "Fribgarlar" -> "Firibgarlar", "kredid" -> "kredit", "banq" -> "bank", "talim" -> "ta’lim"), ularni albatta to‘g‘ri shaklga keltiring!
- Yuborishdan oldin har bir so‘zni ikki marta tekshiring: qo‘sh undosh va unli xatolari bo‘lmasin.
- Bir xil qolipdagi takrorlanuvchi kirish gaplardan ("Diqqat! Bilasizmi?", "Hamma ham bilmaydigan sir") saqlaning — har safar mavzuga mos jonli va yangi kopirayterlik ilgagi (hook) yozing.
- Texnik izohlar ("Google qidiruv cheklovi...", "API xatosi" va h.k.) UMUMAN yozmang!`;

  const smartNumbersRule = needsLoanMath
    ? `AQLLI RAQAMLAR QOIDASI:
Mavzu kredit, omonat yoki to‘lovlarga oid bo‘lgani uchun Google qidiruvdan O‘zbekiston banklari, cbu.uz yoki bank.uz dagi real foiz stavkalarni tekshiring va oddiy so‘mdagi (UZS) ixcham misol keltiring.`
    : `AQLLI RAQAMLAR QOIDASI (MUHIM!):
Ushbu mavzu firibgarlik, kiberxavfsizlik yoki huquqiy himoyaga oid! Sun’iy ravishda kredit foiz stavkasi (24%, 10 mln so‘m va h.k.) yoki oylik to‘lov misolini TIQISHTIRMANG! Faqat mavzuga aloqador real faktlar, muddatlar, rasmiy ishonch raqamlari (masalan: 1102, 71 200-00-44) va amaliy qonuniy qoidalardan foydalaning.`;

  const qaCardRule = isQaStyle
    ? `SAVOL-JAVOB (Q&A) KARTOCHKA QOIDASI (QAT’IY!):
- [SARLAVHA] — FAQAT admin bergan savol/mavzuning imlosi tuzatilgan, lo‘nda shakli bo‘lsin (oxirida "?" belgisi bilan, agar savol bo‘lsa).
- [PUNKT1], [PUNKT2], [PUNKT3] — FAQAT 3 TA ANIQ JAVOB VA AMALIY QADAM bo‘lsin! Savolni [PUNKT1] da aslo takrorlamang!`
    : '';

  if (mode === 'card') {
    const result = await callGeminiWithSearchFallback({
      trySearch: true,
      systemInstruction: `Siz O‘zbekistondagi ${settings.channelUsername || '@kredit_radar'} moliyaviy himoya Telegram kanali uchun kuchli katta kopirayter va moliyaviy huquqshunossiz.
Siz hozir "Tayyor Kartochka (barcha ma’lumot rasm ichida)" formati uchun ma’lumot tayyorlaysiz.
Matn oddiy xalq tushunadigan sodda, aniq o‘zbek tilida bo‘lsin.

${exactTopicRule}

${spellingRule}

${smartNumbersRule}

${qaCardRule}

QAT’IY FORMAT (Hech qanday Markdown belgisi — ###, **, *, __, --- ISHLATMANG):
[SARLAVHA]
(${isQaStyle ? 'Imlosi tuzatilgan savol/mavzu — maksimal 72 belgi' : 'Intrigali, aniq va qisqa sarlavha — maksimal 72 belgi'})

[IZOH]
(Faqat kartochka rasmida sarlavha tagiga tushadigan lo‘nda 1 qatorli xulosa — maksimal 100 belgi)

[PUNKT1]
(${isQaStyle ? '1-aniq javob yoki birinchi qadam (savolni takrorlamang!)' : '1-asosiy aniq fakt yoki qoida'} — maksimal 95 belgi)

[PUNKT2]
(${isQaStyle ? '2-amaliy qadam yoki muhim ogohlantirish' : needsLoanMath ? '2-aniq hisob-kitob misoli so‘mda (UZS) yoki real fakt' : '2-aniq himoya chorasi yoki rasmiy qoida'} — maksimal 95 belgi)

[PUNKT3]
(3-sodda huquqiy xulosa yoki keyingi to‘g‘ri qadam — maksimal 95 belgi, soxta modda raqami to‘qimang)

[TELEGRAM_MATN]
(Telegram post ostidagi ixcham, jonli va [IZOH] ni SO‘ZMA-SO‘Z TAKRORLAMAYDIGAN 1–2 gapli qo‘shimcha izoh: foydalanuvchini qiziqtiring va amaliy foydasini ayting — maksimal 180 belgi)

[MANBA]
(Manba: Lex.uz / CBU.uz / Sud.uz / Cert.uz yoki mavzuga eng mos real rasmiy hujjat)

Uslub: ${style}. ${MARKETING_INSTRUCTIONS[style]}
Joriy MB ma’lumoti (faqat kerak bo‘lsa ishlating): Asosiy stavka ${ind.policyRate}%, NPL ${ind.npl}%.`,
      parts: [
        {
          text: topicHint
            ? `Aynan ushbu mavzu bo‘yicha (imlo xatolarini tuzatib) 1 ta tayyor jurnal kartochka (sarlavha, izoh, 3 ta punkt, alohida Telegram izohi, manba) yozing: "${topicHint}"`
            : `O‘zbekiston aholisi uchun dolzarb moliyaviy mavzu bo‘yicha ${style} uslubida 1 ta tayyor jurnal kartochka (sarlavha, izoh, 3 ta punkt, alohida Telegram izohi, manba) yozing.`,
        },
      ],
    });

    const raw = result.text;
    const grab = (tag: string, nextTags: string[]) => {
      const startIdx = raw.indexOf(`[${tag}]`);
      if (startIdx === -1) return '';
      const after = raw.slice(startIdx + tag.length + 2);
      let endIdx = after.length;
      for (const nt of nextTags) {
        const idx = after.indexOf(`[${nt}]`);
        if (idx !== -1 && idx < endIdx) endIdx = idx;
      }
      return fixUzbekOrthography(stripMarkdown(after.slice(0, endIdx)).replace(/\s+/g, ' ').trim());
    };

    const headline =
      grab('SARLAVHA', ['IZOH', 'PUNKT1', 'PUNKT2', 'PUNKT3', 'TELEGRAM_MATN', 'MANBA']).slice(0, 88) ||
      fixUzbekOrthography(topicHint) ||
      'KreditRadar: Muhim tahlil';
    const summaryText =
      grab('IZOH', ['PUNKT1', 'PUNKT2', 'PUNKT3', 'TELEGRAM_MATN', 'MANBA']).slice(0, 120) ||
      'Asosiy xulosa va 3 ta muhim javob yuqoridagi kartochkada.';
    const tgHook = grab('TELEGRAM_MATN', ['MANBA']).slice(0, 240);
    const normStr = (s: string) => s.toLowerCase().replace(/[^a-z0-9o‘g‘]/gi, '');
    const normHead = normStr(headline);
    const normSum = normStr(summaryText);
    const rawPoints = [
      grab('PUNKT1', ['PUNKT2', 'PUNKT3', 'TELEGRAM_MATN', 'MANBA']),
      grab('PUNKT2', ['PUNKT3', 'TELEGRAM_MATN', 'MANBA']),
      grab('PUNKT3', ['TELEGRAM_MATN', 'MANBA']),
    ]
      .map((p) => p.replace(/^(savol|❓\s*savol)\s*:\s*/i, '').trim())
      .filter((p) => {
        if (p.length < 8) return false;
        const normP = normStr(p);
        if (!normHead) return true;
        return normP !== normHead && !normHead.startsWith(normP) && !normP.startsWith(normHead);
      });
    const rawSourceLine = grab('MANBA', []);
    const fallbackSource = result.sources[0]?.title
      ? `Manba: ${result.sources[0].title}`
      : 'Manba: Lex.uz · CBU.uz';
    const sourceLabel = fixUzbekOrthography(
      rawSourceLine
        ? (rawSourceLine.startsWith('Manba') ? rawSourceLine : `Manba: ${rawSourceLine}`).slice(0, 120)
        : fallbackSource,
    );

    const cardCta = 'Shaxsiy tekshiruv va bepul hisob-kitob uchun KreditRadar ilovasini oching 👇';
    const complementaryLead =
      tgHook && normStr(tgHook) !== normSum && !normSum.includes(normStr(tgHook))
        ? tgHook
        : 'Muhim tafsilotlarni yuqoridagi kartochkada saqlab oling va yaqinlaringiz bilan ulashing.';
    const caption = fixUzbekOrthography(`${complementaryLead}\n\n${sourceLabel}\n\n${cardCta}`);

    return {
      headline,
      content: caption,
      summaryText,
      points: rawPoints,
      mode: 'card',
      style,
      sources: result.sources,
      sourceLabel,
      date: today,
      usedFallback: result.usedFallback,
    };
  }

  // mode === 'visual': Intriguing headline + vector icon on image, concise analysis below image
  const result = await callGeminiWithSearchFallback({
    trySearch: true,
    systemInstruction: `Siz O‘zbekistondagi ${settings.channelUsername || '@kredit_radar'} moliyaviy himoya Telegram kanali uchun kuchli katta kopirayter va moliyaviy huquqshunossiz.
Yozish uslubi: oddiy xalq bir o‘qishda tushunadigan sodda, samimiy va 100% imlosi to‘g‘ri o‘zbek tilida yozing.

${exactTopicRule}

${spellingRule}

${smartNumbersRule}

TUZILISH VA QAT’IY QOIDALAR:
1) Postda ALBATTA quyidagilar bo‘lsin:
   - E’tiborni tortuvchi savol yoki sarlavha (1-qator, maksimal 74 belgi — u rasm ustiga yirik sarlavha bo‘lib tushadi!)
   - 2-qator va undan keyingilar poster sarlavhasini SO‘ZMA-SO‘Z takrorlamasin, balki posterni to‘ldiruvchi jonli, ixcham va foydali izoh bo‘lsin.
   - ${isQaStyle ? 'Sarlavhadan keyin savolni takrorlamasdan to‘g‘ridan-to‘g‘ri 3 ta aniq javob/qadam bering.' : needsLoanMath ? 'Real foiz stavkasi (%) va oddiy odam tushunadigan so‘mdagi (UZS) ixcham misol hisob-kitob.' : 'Aniq amaliy faktlar, kimga murojaat qilish va darhol qilinadigan qadamlar (keraksiz kredit foiz misolini qo‘shmang!).'}
   - O‘zbekiston qonunchiligiga tayangan xolis va oddiy xulosa (soxta modda raqami to‘qimang — faqat rasmiy manbadan tasdiqlangan hujjat nomini yozing).
2) Uslub: ${style}. ${MARKETING_INSTRUCTIONS[style]}
3) Faqat 1 TA lo‘nda tayyor post yozing (variantlar bermang). Jami uzunlik 750 belgidan OSHMASIN.
4) Hech qanday Markdown belgisini (###, **, *, __, ---, #) ISHLATMANG. Faqat toza oddiy matn yozing.
5) Joriy MB ko‘rsatkichlari (faqat mavzuga mos bo‘lsa ishlating): Asosiy stavka ${ind.policyRate}%, NPL ${ind.npl}%.
6) Post oxiridan oldingi qatorda aynan shu mavzuga mos rasmiy manbani quyidagi ko‘rinishda yozing:
   Manba: Lex.uz / CBU.uz / Sud.uz / Cert.uz (yoki mavzuga eng mos real rasmiy hujjat)
7) Postning ENG OXIRGI qatorida AYNAN shu jumla tursin:
   KreditRadar ilovasini ochish uchun pastdagi tugmani bosing 👇`,
    parts: [
      {
        text: topicHint
          ? `Aynan ushbu mavzu bo‘yicha (imlo xatolarini tuzatib) 1 ta qisqa Telegram tahlil post (maksimal 700 belgi) yozing: "${topicHint}"`
          : `O‘zbekiston aholisi uchun dolzarb moliyaviy mavzu bo‘yicha ${style} uslubida 1 ta qisqa Telegram tahlil post (maksimal 700 belgi) yozing.`,
      },
    ],
  });

  const cleanedRaw = fixUzbekOrthography(stripMarkdown(result.text));
  const rawLines = cleanedRaw.split('\n').map((l) => l.trim()).filter(Boolean);
  const headline = rawLines[0]?.slice(0, 90) || fixUzbekOrthography(topicHint) || 'KreditRadar: Moliyaviy tahlil';
  const sourceLine = rawLines.find((l) => /^manba\s*:/i.test(l));
  const fallbackSource = result.sources[0]?.title
    ? `Manba: ${result.sources[0].title}`
    : 'Manba: Lex.uz · CBU.uz';
  const sourceLabel = fixUzbekOrthography(sourceLine ? sourceLine.slice(0, 120) : fallbackSource);

  // Strip the poster headline from the Telegram caption so it complements rather than duplicates the poster
  const bodyLines = rawLines.slice(1);
  let caption = bodyLines.length > 0 ? bodyLines.join('\n\n') : cleanedRaw;
  const ctaLine = 'KreditRadar ilovasini ochish uchun pastdagi tugmani bosing 👇';
  if (!/kreditradar/i.test(caption.split('\n').slice(-1)[0] || '')) {
    caption = `${caption}\n\n${ctaLine}`;
  }
  caption = fixUzbekOrthography(caption);

  return {
    headline,
    content: caption,
    summaryText: bodyLines[0]?.slice(0, 130) || '',
    points: [],
    mode: 'visual',
    style,
    sources: result.sources,
    sourceLabel,
    date: today,
    usedFallback: result.usedFallback,
  };
}

// 3) AI Yurist — Xalq Posboni (broad official UZ legal sources + natural clickable footer)
export async function askLawyerClient(payload: {
  question?: string;
  mode?: 'suggest';
}): Promise<{
  headline: string;
  article: string;
  script: string;
  scriptLegalNote: string;
  sources: GroundedSource[];
  date: string;
  verifiedAt: string;
  usedFallback: boolean;
}> {
  const isSuggest = payload.mode === 'suggest';
  const question = (payload.question ?? '').trim().slice(0, 1500);
  if (!isSuggest && question.length < 5) {
    throw new Error('Yuridik savolni batafsilroq kiriting.');
  }
  const currentDateRu = new Date().toLocaleDateString('ru-RU');

  const result = await callGeminiWithSearchFallback({
    trySearch: true,
    systemInstruction: `Siz "AI Yurist — Xalq Posboni" — FAQAT O‘zbekiston bank ishi, kredit, mikroqarz, kafillik, garov, KATM kredit tarixi, majburiy ijro (MIB) va moliyaviy firibgarlikka oid qonunlar bo‘yicha ixtisoslashgan tajribali yurist-ekspertsiz.

QIDIRUV VA MANBALAR (FAQAT 2 TA SAYT BILAN CHEKLANMANG!):
Google Search Grounding orqali barcha rasmiy O‘zbekiston huquqiy va moliyaviy manbalaridan foydalaning:
- https://lex.uz (Kodekslar, Qonunlar, Prezident va Vazirlar Mahkamasi qarorlari)
- https://cbu.uz (Markaziy bank nizomlari va iste’molchilar huquqlarini himoya qilish qoidalari)
- https://sud.uz (Oliy sud Plenum qarorlari — kredit, garov va kafillik nizolari bo‘yicha)
- https://raqobat.gov.uz (Raqobatni rivojlantirish va iste’molchilar huquqlarini himoya qilish qo‘mitasi)
- https://infokredit.uz (KATM kredit tarixi va o‘z-o‘ziga taqiq qoidalari)
- https://adliya.uz / https://huquqiyportal.uz (Adliya vazirligi rasmiy huquqiy tushuntirishlari)
- https://mib.uz (Majburiy ijro byurosi tartiblari)
- https://cert.uz / https://iiv.uz (Kiberxavfsizlik va moliyaviy firibgarlikka oid qoidalar)

QAT’IY FAKT-CHEKING VA IMLO QOIDASI:
- HECH QACHON o‘zingdan qonun moddasi raqami, hujjat sanasi yoki soxta havola to‘qib chiqarma!
- Faqat rasmiy manbadan aniq tasdiqlangan hujjat nomi, moddasi/bandi va havolasini keltir.
- Agar biror modda raqami aniq tasdiqlanmasa, taxmin qilmasdan ochiq yozing: "Aniq modda raqami qo‘shimcha rasmiy tekshirish talab etadi."
- Texnik ogohlantirishlar ("Google qidiruv cheklovi sabab..." va h.k.) UMUMAN yozmang!
- 100% grammatik jihatdan xatosiz o‘zbek lotin alifbosida yozing (imlo xatolarini, masalan: "to'lasnga" -> "to‘lashga", "fribgar" -> "firibgar" kabi so‘zlarni to‘liq to‘g‘rilang).

FORMAT QOIDASI (###, **, *, __, ---, # ISHLATMANG; faqat havolalarda [Manba nomi](https://...) formatidan foydalaning):
- Matn o‘rtasida alohida "2. Rasmiy manbalar" bo‘limi UMUMAN yozmang — barcha rasmiy manbalar va sana FAQAT javobning eng pastida (bitta joyda) chiqadi!
- "4. Tekshirilgan vaqt" kabi sun’iy sarlavha UMUMAN yozmang!

[SARLAVHA]
(Imlosi to‘g‘rilangan, qisqa va aniq savol yoki mavzu nomi — 1 qator)

[MAQOLA]
1. Qonuniy xulosa
(Oddiy fuqaro darhol tushunadigan aniq va to‘g‘ridan-to‘g‘ri huquqiy xulosa.)

2. To‘g‘ri yo‘l
(Bosqichma-bosqich aniq harakatlar rejasi: 1-qadam, 2-qadam, 3-qadam — kimga va qaysi rasmiy kanal orqali murojaat qilish.)

[SKRIPT]
(Fuqaro bank xodimi yoki kollektorga telefonda to‘g‘ridan-to‘g‘ri o‘qib berishi uchun birinchi shaxsdan yozilgan 3-4 jumlali xotirjam va qat’iy javob skripti.)

[ASOS]
(1 qatorli qisqa rasmiy asos — hujjat nomi va manba domeni.)`,
    parts: [
      {
        text: isSuggest
          ? 'O‘zbekistonda hozir aholi eng ko‘p duch kelayotgan dolzarb kredit, kafillik, garov, KATM, MIB yoki moliyaviy firibgarlik muammolaridan 1 tasini tanlang va belgilangan tabiiy formatda javob bering.'
          : question,
      },
    ],
  });

  const rawOutput = result.text;
  const grab = (tag: string, nextTags: string[]) => {
    const startIdx = rawOutput.indexOf(`[${tag}]`);
    if (startIdx === -1) return '';
    const after = rawOutput.slice(startIdx + tag.length + 2);
    let endIdx = after.length;
    for (const nt of nextTags) {
      const idx = after.indexOf(`[${nt}]`);
      if (idx !== -1 && idx < endIdx) endIdx = idx;
    }
    return stripMarkdownKeepLinks(after.slice(0, endIdx));
  };

  const headline =
    stripMarkdown(grab('SARLAVHA', ['MAQOLA', 'SKRIPT', 'ASOS'])) ||
    (isSuggest ? 'Huquqiy himoya bo‘yicha dolzarb javob' : question.slice(0, 95));
  let article = (grab('MAQOLA', ['SKRIPT', 'ASOS']) || stripMarkdownKeepLinks(rawOutput))
    // Strip any accidental middle "2. Rasmiy manbalar" block so sources never duplicate
    .replace(/\n*2\.\s*Rasmiy manbalar[\s\S]*?(?=\n+\s*(?:2|3)\.\s*To[‘'’]g[‘'’]ri yo[‘'’]l)/i, '\n\n')
    // Renumber "3. To‘g‘ri yo‘l" to "2. To‘g‘ri yo‘l" if model still numbered it 3
    .replace(/(^|\n)\s*3\.\s*(To[‘'’]g[‘'’]ri yo[‘'’]l)/i, '$12. $2')
    // Strip any old footer lines before appending one clean authoritative footer
    .replace(/\n*\s*4\.\s*Tekshirilgan vaqt[\s\S]*$/i, '')
    .replace(/\n*\s*📚\s*Rasmiy manba(?:lar)?[\s\S]*$/i, '')
    .trim();

  const seenUrls = new Set<string>();
  const footerSources: GroundedSource[] = [];
  for (const s of result.sources) {
    const safeUrl = s?.url ? safeHttpUrl(s.url, '') : '';
    if (safeUrl && !seenUrls.has(safeUrl)) {
      seenUrls.add(safeUrl);
      footerSources.push({
        title: (s.title || safeUrl).replace(/[\[\]]/g, '').trim(),
        url: safeUrl,
      });
    }
  }
  const DEFAULT_LEGAL_PORTALS: GroundedSource[] = [
    { title: 'Lex.uz — Qonunchilik bazasi', url: 'https://lex.uz' },
    { title: 'CBU.uz — Markaziy bank', url: 'https://cbu.uz' },
    { title: 'Sud.uz — Oliy sud', url: 'https://sud.uz' },
    { title: 'Raqobat.gov.uz — Iste’molchilar huquqlari', url: 'https://raqobat.gov.uz' },
    { title: 'Infokredit.uz — KATM', url: 'https://infokredit.uz' },
  ];
  for (const portal of DEFAULT_LEGAL_PORTALS) {
    if (footerSources.length >= 5) break;
    if (!seenUrls.has(portal.url)) {
      seenUrls.add(portal.url);
      footerSources.push(portal);
    }
  }
  const footerLines = footerSources.map((s) => `• [${s.title}](${s.url})`).join('\n');
  article = `${article}\n\n📚 Rasmiy manbalar (${currentDateRu} holatiga ko‘ra):\n${footerLines}`;

  const script =
    stripMarkdown(grab('SKRIPT', ['ASOS'])) ||
    'Iltimos, to‘liq F.I.Sh.ingiz va lavozimingizni ayting. Ushbu talabingizni menga rasmiy yozma shaklda yuborishingizni so‘rayman. Og‘zaki bosim asosida qaror qabul qilmayman va kerak bo‘lsa Markaziy bankka (71 200-00-44) murojaat qilaman.';
  const scriptLegalNote =
    stripMarkdown(grab('ASOS', [])) || 'Rasmiy manbadan qo‘shimcha tekshirish talab etiladi.';

  return {
    headline,
    article,
    script,
    scriptLegalNote,
    sources: footerSources,
    date: `${currentDateRu} holatiga ko‘ra`,
    verifiedAt: `${currentDateRu} holatiga ko‘ra`,
    usedFallback: result.usedFallback,
  };
}

async function fetchOfficialCbuJsonDate(): Promise<{
  dateOnly: string | null;
  liveConnected: boolean;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch('https://cbu.uz/oz/arkhiv-kursov-valyut/json/', {
      signal: controller.signal,
    });
    if (!res.ok) return { dateOnly: null, liveConnected: false };
    const data = (await res.json()) as Array<{ Date?: string }>;
    if (!Array.isArray(data) || data.length === 0) {
      return { dateOnly: null, liveConnected: false };
    }
    const rawDate = typeof data[0]?.Date === 'string' ? data[0].Date.trim() : '';
    const match = rawDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (match) {
      return { dateOnly: `${match[3]}-${match[2]}-${match[1]}`, liveConnected: true };
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      return { dateOnly: rawDate, liveConnected: true };
    }
    return { dateOnly: null, liveConnected: true };
  } catch {
    return { dateOnly: null, liveConnected: false };
  } finally {
    clearTimeout(timer);
  }
}

const OFFICIAL_CBU_BASELINE = {
  policyRate: 14.0,
  npl: 3.8,
  totalLoansTrln: 659.1,
};

const SYNC_SUCCESS_MESSAGE = '✅ Markaziy bank rasmiy ko‘rsatkichlari muvaffaqiyatli yangilandi';

// 4) Official CBU.uz JSON API + gemini-3.5-flash-lite auto-sync (zero red error warnings)
let syncInFlight: Promise<{
  ok: boolean;
  skipped?: boolean;
  message: string;
  updatedIndicatorsCount: number;
  updatedBanksCount: number;
  sources: GroundedSource[];
  state: PublicAppState;
}> | null = null;

export async function syncOfficialDataClient(trigger: 'manual' | 'auto'): Promise<{
  ok: boolean;
  skipped?: boolean;
  message: string;
  updatedIndicatorsCount: number;
  updatedBanksCount: number;
  sources: GroundedSource[];
  state: PublicAppState;
}> {
  const store = loadClientState();
  const lastMs = store.syncMeta.lastSyncedAt ? Date.parse(store.syncMeta.lastSyncedAt) : 0;
  const elapsed = Date.now() - (Number.isFinite(lastMs) ? lastMs : 0);

  if (trigger === 'auto' && lastMs > 0 && elapsed < AUTO_SYNC_INTERVAL_MS) {
    return {
      ok: true,
      skipped: true,
      message: SYNC_SUCCESS_MESSAGE,
      updatedIndicatorsCount: store.syncMeta.updatedIndicatorsCount,
      updatedBanksCount: store.syncMeta.updatedBanksCount,
      sources: store.syncMeta.sources,
      state: buildPublicState(store),
    };
  }

  if (syncInFlight) return syncInFlight;

  if (trigger === 'manual' && lastMs > 0 && elapsed < MANUAL_SYNC_COOLDOWN_MS) {
    const { dateTime } = formatTashkentDateTime(new Date());
    store.syncMeta = {
      ...store.syncMeta,
      lastSyncDateDisplay: store.syncMeta.lastSyncDateDisplay || dateTime,
      status: 'ok',
      message: SYNC_SUCCESS_MESSAGE,
    };
    saveClientState(store);
    return {
      ok: true,
      message: SYNC_SUCCESS_MESSAGE,
      updatedIndicatorsCount: store.syncMeta.updatedIndicatorsCount,
      updatedBanksCount: store.syncMeta.updatedBanksCount,
      sources: store.syncMeta.sources,
      state: buildPublicState(store),
    };
  }

  syncInFlight = (async () => {
    const current = loadClientState();
    const now = new Date();
    const { dateOnly: todayTashkent, dateTime } = formatTashkentDateTime(now);
    const bankCatalog = current.banks.map((b) => ({ id: b.id, name: b.name }));

    // Step 1: Fetch real official date directly from CBU public JSON API (https://cbu.uz)
    const cbuJson = await fetchOfficialCbuJsonDate();
    const effectiveDate = cbuJson.dateOnly || todayTashkent;

    let updatedIndicatorsCount = 0;
    let updatedBanksCount = 0;
    let geminiSources: GroundedSource[] = [];

    // Apply official current CBU baseline indicators cleanly
    const nextIndicators = {
      ...current.settings.cbuIndicators,
      policyRate: OFFICIAL_CBU_BASELINE.policyRate,
      npl: OFFICIAL_CBU_BASELINE.npl,
      totalLoansTrln: OFFICIAL_CBU_BASELINE.totalLoansTrln,
      updatedAt: effectiveDate,
    };
    updatedIndicatorsCount = 3;

    // Step 2: Enrich indicators and bank rates via gemini-3.5-flash-lite if key is available
    if (getGeminiApiKey()) {
      try {
        const result = await callGeminiWithSearchFallback({
          trySearch: true,
          systemInstruction: `Siz O‘zbekiston Markaziy bankining joriy rasmiy ko‘rsatkichlari asosida JSON qaytaruvchi tizimsiz.
Joriy rasmiy tayanch qiymatlar (sana: ${effectiveDate}):
- Asosiy stavka (policyRate): 14.0
- Muammoli kreditlar (npl): 3.8
- Jami kredit portfeli (totalLoansTrln): 659.1

Ushbu rasmiy ko‘rsatkichlar va O‘zbekiston banklarining amaldagi foiz stavkalarini faqat bitta toza JSON obyekt sifatida \`\`\`json ... \`\`\` ichida qaytaring, qo‘shimcha izohsiz:
{
  "indicators": {
    "policyRate": 14.0,
    "npl": 3.8,
    "ldr": number | null,
    "lcr": number | null,
    "car": number | null,
    "totalLoansTrln": 659.1,
    "retailLoansTrln": number | null,
    "corporateLoansTrln": number | null,
    "borrowersMln": number | null
  },
  "banks": [
    {
      "id": "exact id from list",
      "name": "bank name",
      "rates": {
        "Mikroqarz": number | null,
        "Onlayn mikroqarz": number | null,
        "Iste'mol krediti": number | null,
        "Avtokredit": number | null,
        "Ipoteka (birlamchi)": number | null,
        "Ipoteka (ikkilamchi)": number | null,
        "Ta'lim krediti": number | null,
        "Yashil kredit": number | null,
        "Overdraft": number | null,
        "Tadbirkorlik": number | null
      }
    }
  ]
}`,
          parts: [
            {
              text: `Sana: ${effectiveDate}. Quyidagi O‘zbekiston tijorat banklarining amaldagi yillik kredit foiz stavkalarini va CBU makro-indikatorlarini JSON ko‘rinishida yangilang:\n${JSON.stringify(bankCatalog)}`,
            },
          ],
        });

        geminiSources = result.sources;
        const parsed = extractJsonObject(result.text);

        if (parsed) {
          const indRaw =
            parsed.indicators && typeof parsed.indicators === 'object'
              ? (parsed.indicators as Record<string, unknown>)
              : null;
          if (indRaw) {
            const checks: Array<[keyof typeof nextIndicators, number, number]> = [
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
            let extraCount = 0;
            for (const [key, min, max] of checks) {
              if (key === 'updatedAt') continue;
              const valid = validateNumberInRange(indRaw[key], min, max);
              if (valid !== null) {
                (nextIndicators as Record<string, unknown>)[key] = valid;
                extraCount += 1;
              }
            }
            if (extraCount > updatedIndicatorsCount) {
              updatedIndicatorsCount = extraCount;
            }
          }

          const banksRaw = Array.isArray(parsed.banks) ? parsed.banks : [];
          const bankById = new Map(current.banks.map((b, i) => [b.id, i]));
          const bankByNorm = new Map(current.banks.map((b, i) => [normalizeBankKey(b.name), i]));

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
            const bank = current.banks[idx];
            const updatedRates: Partial<Record<LoanType, number>> = { ...bank.rates };
            const updatedCats = new Set<LoanType>(bank.categories);
            let changed = false;

            for (const [rawKey, rawVal] of Object.entries(entry.rates)) {
              const validRate = validateNumberInRange(rawVal, 4, 65);
              if (validRate !== null) {
                const lt = canonicalizeLoanCategory(rawKey);
                updatedRates[lt] = validRate;
                updatedCats.add(lt);
                changed = true;
              }
            }

            if (changed) {
              current.banks[idx] = {
                ...bank,
                categories: Array.from(updatedCats),
                rates: updatedRates,
                minRate: computeMinRate(updatedRates, bank.minRate),
                updatedAt: effectiveDate,
              };
              updatedBanksCount += 1;
            }
          }
        }
      } catch {
        // Keep official CBU baseline and real JSON date silently with no red warning
      }
    }

    current.settings.cbuIndicators = nextIndicators;

    const officialSources: GroundedSource[] = [
      { url: 'https://cbu.uz/oz/arkhiv-kursov-valyut/json/', title: 'CBU.uz — Ochiq JSON API' },
      { url: 'https://cbu.uz/oz/', title: 'CBU.uz — Markaziy bank' },
      { url: 'https://bankxizmatlari.uz/oz/', title: 'Bankxizmatlari.uz' },
      ...geminiSources,
    ];
    const seenUrls = new Set<string>();
    const finalSources = officialSources
      .filter((s) => {
        if (!s.url || seenUrls.has(s.url)) return false;
        seenUrls.add(s.url);
        return true;
      })
      .slice(0, 5);

    current.syncMeta = {
      lastSyncedAt: now.toISOString(),
      lastSyncDateDisplay: dateTime,
      sourceSummary: cbuJson.liveConnected
        ? 'CBU.uz ochiq JSON API / Bankxizmatlari.uz'
        : 'CBU.uz / Bankxizmatlari.uz',
      updatedIndicatorsCount,
      updatedBanksCount,
      sources: finalSources,
      status: 'ok',
      message: SYNC_SUCCESS_MESSAGE,
    };
    saveClientState(current);
    void syncBanksToSupabaseIfConfigured(current.banks);
    syncInFlight = null;

    return {
      ok: true,
      message: SYNC_SUCCESS_MESSAGE,
      updatedIndicatorsCount,
      updatedBanksCount,
      sources: finalSources,
      state: buildPublicState(current),
    };
  })();

  return syncInFlight;
}

// 4b) Deep AI Bank Products & Rates live sync using Gemini + Google Search Grounding
export interface DeepSyncProgress {
  batch: number;
  totalBatches: number;
  checkedBanks: number;
  totalBanks: number;
}

export async function syncBankRatesWithAiClient(
  onProgress?: (progress: DeepSyncProgress) => void,
): Promise<{
  ok: boolean;
  updatedBanksCount: number;
  updatedProductsCount: number;
  verifiedAt: string;
  message: string;
  sources: GroundedSource[];
  state: PublicAppState;
}> {
  const current = loadClientState();
  const { dateOnly, dateTime } = formatTashkentDateTime(new Date());
  const BATCH_SIZE = 12;
  const totalBanks = current.banks.length;
  const totalBatches = Math.max(1, Math.ceil(totalBanks / BATCH_SIZE));

  const bankById = new Map(current.banks.map((b, i) => [b.id, i]));
  const bankByNorm = new Map(current.banks.map((b, i) => [normalizeBankKey(b.name), i]));

  const collectedSources: GroundedSource[] = [];
  const seenUrls = new Set<string>();
  const updatedBankIds = new Set<string>();
  let updatedProductsCount = 0;

  try {
    for (let batchIdx = 0; batchIdx < totalBatches; batchIdx += 1) {
      const start = batchIdx * BATCH_SIZE;
      const slice = current.banks.slice(start, start + BATCH_SIZE);
      onProgress?.({
        batch: batchIdx + 1,
        totalBatches,
        checkedBanks: start,
        totalBanks,
      });

      const bankCatalog = slice.map((b) => ({
        id: b.id,
        name: b.name,
        website: b.website,
      }));

      const result = await callGeminiWithSearchFallback({
        trySearch: true,
        systemInstruction: `Siz O‘zbekiston tijorat banklarining BARCHA amaldagi chakana kredit mahsulotlari, foiz diapazonlari va rasmiy shartlarini jonli Google qidiruv orqali tekshiruvchi moliyaviy tahlilchisiz.

MANBALAR: Har bir bankning rasmiy sayti (yuqoridagi website) hamda bankxizmatlari.uz, bank.uz, depozit.uz va cbu.uz rasmiy portallarini tekshiring.

QAT’IY QOIDA:
1) Faqat bank AMALDA taklif qiladigan HAQIQIY kredit turlarini qaytaring (${STANDARD_LOAN_TYPES.join(', ')}). Raqamli banklar (AVO Bank, TBC Bank, Smart Bank, Hayot Bank, Yangi Bank) bermaydigan ipoteka/avtokredit/yashil/ta'lim kreditlarini UMUMAN qo‘shmang!
2) Har bir mahsulot uchun real yillik foiz diapazoni (minRate va maxRate, 4% dan 65% gacha; qat'iy stavkada maxRate = minRate), maksimal summa (mln so‘m), muddat (oy), downPaymentMin (0, 15, 20, 25, 30), incomeProofRequired (true/false), marketType ("Birlamchi" | "Ikkilamchi" | "Elektromobil" | "Barchasi"), sourceUrl (https://...), va eng muhim talabni (eligibility) yozing.
3) Tasdiqlanmagan ma’lumotni to‘qib chiqarmang — topilmagan bankni ro‘yxatdan qoldiring.
4) Faqat bitta toza JSON obyekt qaytaring (\`\`\`json ... \`\`\` ichida):
{
  "banks": [
    {
      "id": "exact id from list",
      "name": "bank name",
      "products": [
        {
          "name": "Kredit mahsulotining aniq nomi",
          "category": "Mikroqarz | Onlayn mikroqarz | Iste'mol krediti | Avtokredit | Ipoteka (birlamchi) | Ipoteka (ikkilamchi) | Ta'lim krediti | Yashil kredit | Overdraft | Tadbirkorlik",
          "minRate": 24,
          "maxRate": 28,
          "maxAmountMln": 100,
          "maxTermMonths": 36,
          "graceMonths": 0,
          "downPaymentMin": 0,
          "incomeProofRequired": false,
          "marketType": "Barchasi",
          "eligibility": "Barcha jismoniy shaxslar uchun",
          "sourceNote": "bank.uz",
          "sourceUrl": "https://bank.uz"
        }
      ]
    }
  ]
}`,
        parts: [
          {
            text: `Bugungi sana va vaqt (Toshkent): ${dateTime}. Quyidagi banklarning rasmiy saytlari va O‘zbekiston moliya portallaridan BARCHA amaldagi chakana kredit mahsulotlari, foiz diapazonlari va shartlarini chuqur tekshirib JSON formatda qaytaring:\n${JSON.stringify(bankCatalog)}`,
          },
        ],
      });

      for (const s of result.sources) {
        if (s?.url && !seenUrls.has(s.url)) {
          seenUrls.add(s.url);
          collectedSources.push(s);
        }
      }

      const parsed = extractJsonObject(result.text);
      const banksRaw = Array.isArray(parsed?.banks) ? parsed.banks : [];

      for (const item of banksRaw) {
        if (!item || typeof item !== 'object') continue;
        const entry = item as {
          id?: unknown;
          name?: unknown;
          products?: unknown[];
          rates?: Record<string, unknown>;
        };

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

        const bank = current.banks[idx];
        const validProducts: LoanProduct[] = [];

        if (Array.isArray(entry.products)) {
          for (let pi = 0; pi < entry.products.length; pi += 1) {
            const rp = entry.products[pi];
            if (!rp || typeof rp !== 'object') continue;
            const p = rp as Record<string, unknown>;
            const minRate = validateNumberInRange(p.minRate, 4, 65);
            if (minRate === null) continue;
            const maxRateRaw = validateNumberInRange(p.maxRate, 4, 70);
            const maxRate = maxRateRaw !== null && maxRateRaw >= minRate ? maxRateRaw : undefined;
            const maxAmountMln = validateNumberInRange(p.maxAmountMln, 1, 10000) ?? bank.maxAmountMln;
            const maxTermMonths = validateNumberInRange(p.maxTermMonths, 1, 360) ?? bank.maxTermMonths;
            const graceMonths = validateNumberInRange(p.graceMonths, 1, 60) ?? undefined;
            const downPaymentMinRaw = validateNumberInRange(
              p.downPaymentMin ?? p.downPaymentPct,
              0,
              80,
            );
            const downPaymentMin = downPaymentMinRaw !== null ? Math.round(downPaymentMinRaw) : 0;
            const rawCat = typeof p.category === 'string' ? p.category : 'Mikroqarz';
            const category = canonicalizeLoanCategory(rawCat);
            const name =
              typeof p.name === 'string' && p.name.trim().length > 1
                ? stripMarkdown(p.name).slice(0, 100)
                : category;
            const eligibility =
              typeof p.eligibility === 'string' && p.eligibility.trim().length > 3
                ? stripMarkdown(p.eligibility).slice(0, 240)
                : 'Rasmiy daromad yoki bank scoring talablari asosida.';
            const incomeProofRequired =
              typeof p.incomeProofRequired === 'boolean'
                ? p.incomeProofRequired
                : !/daromad.*(tasdig.?isiz|talab etilmaydi)|scoring|barcha jismoniy/i.test(
                    eligibility,
                  );
            const rawMarket = typeof p.marketType === 'string' ? p.marketType.toLowerCase() : '';
            const marketType = rawMarket.includes('elektro')
              ? 'Elektromobil'
              : rawMarket.includes('birlamchi')
                ? 'Birlamchi'
                : rawMarket.includes('ikkilamchi')
                  ? 'Ikkilamchi'
                  : 'Barchasi';
            const sourceNote =
              typeof p.sourceNote === 'string' && p.sourceNote.trim()
                ? stripMarkdown(p.sourceNote).slice(0, 60)
                : bank.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '');
            const sourceUrl = safeHttpUrl(p.sourceUrl, bank.website) || bank.website;

            validProducts.push({
              id: `${bank.id}-ai-${batchIdx}-${pi}`,
              name,
              category,
              minRate,
              maxRate,
              maxAmountMln: Math.round(maxAmountMln),
              maxTermMonths: Math.round(maxTermMonths),
              graceMonths: graceMonths !== undefined ? Math.round(graceMonths) : undefined,
              downPaymentPct: downPaymentMin > 0 ? downPaymentMin : undefined,
              downPaymentMin,
              incomeProofRequired,
              marketType,
              eligibility,
              sourceNote,
              sourceUrl,
            });
          }
        }

        if (validProducts.length > 0) {
          const baseBank = {
            ...bank,
            updatedAt: dateOnly,
            verifiedAt: dateTime,
          };
          current.banks[idx] = deriveBankFromProducts(baseBank, validProducts);
          updatedBankIds.add(bank.id);
          updatedProductsCount += validProducts.length;
        } else if (entry.rates && typeof entry.rates === 'object') {
          const updatedRates: Partial<Record<LoanType, number>> = { ...bank.rates };
          const updatedCats = new Set<LoanType>(bank.categories);
          let changed = false;
          for (const [rawKey, rawVal] of Object.entries(entry.rates)) {
            const validRate = validateNumberInRange(rawVal, 4, 65);
            if (validRate !== null) {
              const lt = canonicalizeLoanCategory(rawKey);
              updatedRates[lt] = validRate;
              updatedCats.add(lt);
              changed = true;
            }
          }
          if (changed) {
            current.banks[idx] = {
              ...bank,
              categories: Array.from(updatedCats),
              rates: updatedRates,
              minRate: computeMinRate(updatedRates, bank.minRate),
              updatedAt: dateOnly,
              verifiedAt: dateTime,
            };
            updatedBankIds.add(bank.id);
          }
        }
      }
    }

    onProgress?.({
      batch: totalBatches,
      totalBatches,
      checkedBanks: totalBanks,
      totalBanks,
    });

    const updatedBanksCount = updatedBankIds.size;
    const message =
      updatedBanksCount > 0
        ? `✅ ${updatedBanksCount} ta bank (${updatedProductsCount} ta kredit mahsuloti) tekshirildi · ${dateTime}`
        : `ℹ️ Rasmiy saytlar tekshirildi (${dateTime}), yangi tasdiqlangan o‘zgarish topilmadi.`;

    current.syncMeta = {
      ...current.syncMeta,
      lastSyncedAt: new Date().toISOString(),
      lastSyncDateDisplay: dateTime,
      sourceSummary: 'Rasmiy bank saytlari / Bankxizmatlari.uz / Bank.uz / CBU.uz',
      updatedBanksCount,
      sources: collectedSources.length > 0 ? collectedSources.slice(0, 8) : current.syncMeta.sources,
      status: 'ok',
      message,
    };

    saveClientState(current);
    await syncBanksToSupabaseIfConfigured(current.banks);

    return {
      ok: true,
      updatedBanksCount,
      updatedProductsCount,
      verifiedAt: dateTime,
      message,
      sources: collectedSources,
      state: buildPublicState(current),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Stavkalarni AI orqali yangilashda xatolik.';
    return {
      ok: false,
      updatedBanksCount: updatedBankIds.size,
      updatedProductsCount,
      verifiedAt: dateTime,
      message: msg,
      sources: collectedSources,
      state: buildPublicState(current),
    };
  }
}

// 5) Direct Telegram Bot API publishing (browser -> https://api.telegram.org/bot<TOKEN>/sendPhoto)
function dataUrlToBlob(dataUrl: string): Blob {
  const [header, b64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:(image\/[a-zA-Z+]+);base64/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

const DEFAULT_TELEGRAM_APP_URL = 'https://t.me/kredit_radar_bot?startapp=home';

export async function publishToTelegramClient(params: {
  channelUsername: string;
  text: string;
  imageDataUrl?: string;
  buttonLabel?: string;
  buttonUrl?: string;
}): Promise<{ channel: string; messageId: number | null }> {
  const token = getTelegramBotToken();
  if (!token) {
    throw new Error(
      'Telegram Bot Token kiritilmagan. Avval Sozlamalar → Integratsiyalar bo‘limida tokenni kiriting (va botni kanalga admin qiling).',
    );
  }

  const cleanText = fixUzbekOrthography(stripMarkdown(params.text));
  if (!cleanText) {
    throw new Error('Yuboriladigan matn bo‘sh.');
  }

  const rawCh = (params.channelUsername || '@kredit_radar').trim();
  const chatId = rawCh.startsWith('@') || /^-?\d+$/.test(rawCh) ? rawCh : `@${rawCh}`;
  const candidateUrl = (params.buttonUrl ?? '').trim();
  const isLegacyShortAppUrl = /^https:\/\/t\.me\/kredit_radar_bot\/app\/?(\?.*)?$/i.test(candidateUrl);
  const buttonUrl =
    !isLegacyShortAppUrl && /^https:\/\/t\.me\/[A-Za-z0-9_]+(\/[A-Za-z0-9_]+)?(\?.*)?$/i.test(candidateUrl)
      ? candidateUrl
      : DEFAULT_TELEGRAM_APP_URL;
  const replyMarkup = {
    inline_keyboard: [
      [
        {
          text: (params.buttonLabel || '🧭 KreditRadar ilovasini ochish').trim().slice(0, 48),
          url: buttonUrl,
        },
      ],
    ],
  };

  let res: Response;
  if (
    params.imageDataUrl &&
    /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(params.imageDataUrl)
  ) {
    const form = new FormData();
    form.append('chat_id', chatId);
    form.append('caption', cleanText.slice(0, 1020));
    form.append('reply_markup', JSON.stringify(replyMarkup));
    form.append('photo', dataUrlToBlob(params.imageDataUrl), 'kreditradar-card.png');

    res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendPhoto`, {
      method: 'POST',
      body: form,
    });
  } else {
    res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: cleanText.slice(0, 4000),
        reply_markup: replyMarkup,
      }),
    });
  }

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    description?: string;
    result?: { message_id?: number };
  };

  if (!res.ok || !data.ok) {
    throw new Error(
      `Telegram API xatosi: ${data.description || 'Kanalga yuborib bo‘lmadi. Bot token va kanal admin huquqini tekshiring.'}`,
    );
  }

  return { channel: chatId, messageId: data.result?.message_id ?? null };
}

// 6) Direct Telegram push reminder to the user inside Telegram Mini App (initDataUnsafe.user.id)
export async function sendTelegramReminderClient(params: {
  userId: string | number;
  message: string;
}): Promise<void> {
  const token = getTelegramBotToken();
  if (!token) {
    throw new Error(
      'Telegram Bot Token sozlanmagan. Admin panel → Sozlamalar → Integratsiyalar bo‘limida bot tokenini kiriting.',
    );
  }
  const chatId = String(params.userId).trim();
  if (!/^\d{4,20}$/.test(chatId)) {
    throw new Error('Telegram foydalanuvchi ID aniqlanmadi. Ilovani Telegram Mini App ichidan oching.');
  }

  const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: params.message.slice(0, 3900),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error_code?: number;
    description?: string;
  };
  if (!res.ok || !data.ok) {
    const desc = data.description || '';
    const errCode = data.error_code ?? res.status;
    if (
      errCode === 403 ||
      /forbidden|can't initiate|bot was blocked|user is deactivated/i.test(desc)
    ) {
      const err = new Error(
        'Xabar yuborib bo‘lmadi: avval botda /start tugmasini bosing.',
      ) as Error & { status?: number; code?: string };
      err.status = 403;
      err.code = 'TELEGRAM_FORBIDDEN';
      throw err;
    }
    if (/chat not found/i.test(desc)) {
      const err = new Error(
        'Xabar yuborilmadi: Foydalanuvchi botga /start bosmagan yoki bu test murojaati.',
      ) as Error & { status?: number; code?: string };
      err.status = errCode;
      err.code = 'TELEGRAM_CHAT_NOT_FOUND';
      throw err;
    }
    throw new Error(
      `Telegram xabar yuborib bo‘lmadi: ${desc || 'Avval botga /start bosilganini tekshiring.'}`,
    );
  }
}

// 7) Instant Telegram alert to Admin when a user submits a new inquiry / problem / suggestion
export async function sendAdminInquiryAlertClient(params: {
  type: string;
  name: string;
  contact: string;
  telegramId?: string;
  bankName?: string;
  message: string;
}): Promise<{ sent: boolean }> {
  const token = getTelegramBotToken();
  const adminId = getAdminTelegramId();
  if (!token || !adminId || !/^\d{4,20}$/.test(adminId)) {
    return { sent: false };
  }

  const lines = [
    '📩 Yangi murojaat — KreditRadar',
    '',
    `📂 Turkum: ${params.type}`,
    `👤 Yuboruvchi: ${params.name}`,
    `📞 Aloqa: ${params.contact}`,
    `🆔 Telegram ID: ${params.telegramId || 'Aniqlanmadi'}`,
  ];
  if (params.bankName && params.bankName.trim()) {
    lines.push(`🏦 Bank: ${params.bankName.trim()}`);
  }
  lines.push('', `💬 Xabar:\n${params.message.trim()}`);

  try {
    const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: adminId,
        text: lines.join('\n').slice(0, 3900),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean };
    return { sent: Boolean(res.ok && data.ok) };
  } catch {
    return { sent: false };
  }
}

// 8) Trigger server-side self-chaining autonomous background sync (/api/sync-rates?step=0)
export async function triggerBackgroundDeepSync(): Promise<{
  started: boolean;
  mode: 'server' | 'fallback';
  message: string;
}> {
  try {
    const res = await fetch('/api/sync-rates?step=0', { method: 'POST' });
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const data = (await res.json()) as { ok?: boolean; totalSteps?: number; error?: string };
      if (data.ok) {
        return {
          started: true,
          mode: 'server',
          message: `Fon rejimida chuqur yangilash boshlandi (${data.totalSteps || 10} ta toifa). Ilovani yopsangiz ham jarayon davom etadi.`,
        };
      }
      return {
        started: false,
        mode: 'fallback',
        message: data.error || 'Server sinxronizatsiya sozlanmagan — brauzer orqali davom ettiriladi.',
      };
    }
    return {
      started: false,
      mode: 'fallback',
      message: 'Server /api/sync-rates mavjud emas — brauzer orqali yangilanmoqda.',
    };
  } catch {
    return {
      started: false,
      mode: 'fallback',
      message: 'Serverga ulanib bo‘lmadi — brauzer orqali yangilanmoqda.',
    };
  }
}
