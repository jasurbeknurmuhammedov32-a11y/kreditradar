import type {
  AppSettings,
  GroundedSource,
  LoanType,
  MarketingStyle,
  PublicAppState,
  SyncMeta,
} from '../types.ts';
import {
  buildPublicState,
  computeMinRate,
  getGeminiApiKey,
  getTelegramBotToken,
  loadClientState,
  safeHttpUrl,
  saveClientState,
} from './clientStore.ts';
import { stripMarkdown } from './infographic.ts';

const GEMINI_REST_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const AUTO_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;
const MANUAL_SYNC_COOLDOWN_MS = 15 * 1000;

let cachedActiveModel: string | null = null;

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
    body.tools = [{ google_search: {} }];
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

async function rawGeminiGenerate(params: {
  apiKey: string;
  model?: string;
  systemInstruction?: string;
  parts: GeminiPart[];
  useSearch?: boolean;
  responseMimeType?: string;
  responseSchema?: Record<string, unknown>;
}): Promise<{ ok: boolean; status: number; data: GeminiRestResponse }> {
  const chosenModel = cachedActiveModel || params.model || PRIMARY_MODEL;
  const firstAttempt = await sendGeminiRequest({ ...params, model: chosenModel });

  if (firstAttempt.ok || !isModelNotFound(firstAttempt.status, firstAttempt.data)) {
    return firstAttempt;
  }

  // Model returned 404 -> discover the first active flash model supporting generateContent and retry
  const discovered = await discoverActiveFlashModel(params.apiKey, chosenModel);
  if (!discovered) {
    return firstAttempt;
  }

  cachedActiveModel = discovered;
  return sendGeminiRequest({ ...params, model: discovered });
}

/**
 * First attempts Google Search Grounding on gemini-3.5-flash-lite
 * (with automatic 404 discovery fallback via ListModels).
 * If the API rejects google_search or hits a search restriction/quota limit,
 * automatically falls back to a plain generateContent call.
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

// 2) AI Marketolog (browser -> Gemini REST API with google_search -> automatic fallback)
export async function generateViralPostClient(
  topic: string,
  style: MarketingStyle,
  settings: AppSettings,
): Promise<{
  headline: string;
  content: string;
  style: MarketingStyle;
  sources: GroundedSource[];
  date: string;
  usedFallback: boolean;
}> {
  const today = formatTashkentDateTime(new Date()).dateOnly;
  const ind = settings.cbuIndicators;
  const topicHint = topic.trim().slice(0, 300);

  const result = await callGeminiWithSearchFallback({
    trySearch: true,
    systemInstruction: `Siz O‘zbekistondagi ${settings.channelUsername || '@kreditradar'} moliyaviy himoya Telegram kanali uchun bosh marketologsiz.
QAT’IY FAKT-CHEKING VA FORMAT QOIDALARI:
1) HECH QACHON o‘zingizdan raqam, foiz, qonun moddasi yoki soxta havola (URL) to‘qib chiqarmang! Faqat rasmiy O‘zbekiston saytlaridan (lex.uz, cbu.uz, bankxizmatlari.uz, sud.uz, mib.uz, raqobat.gov.uz, my.gov.uz, infokredit.uz va tijorat banklari rasmiy saytlari) tasdiqlangan REAL fakt va havolani keltiring.
2) Faqat 1 TA lo‘nda tayyor post yozing (variantlar bermang). Jami matn uzunligi 850 belgidan OSHMASIN.
3) Hech qanday Markdown belgisini (###, **, *, __, ---, #) ISHLATMANG. Faqat toza oddiy matn yozing.
4) Uslub: ${style}. ${MARKETING_INSTRUCTIONS[style]}
5) Admin kiritgan joriy MB indikatorlaridan foydalanishingiz mumkin: Asosiy stavka ${ind.policyRate}%, NPL ${ind.npl}%, Jami kreditlar ${ind.totalLoansTrln} trln so‘m, Aholi kreditlari ${ind.retailLoansTrln} trln so‘m, Biznes kreditlari ${ind.corporateLoansTrln} trln so‘m, Qarz oluvchilar ${ind.borrowersMln} mln kishi.
6) Postning birinchi qatori qisqa kuchli sarlavha bo‘lsin. Oxirida rasmiy manba va sanani (${today}) yozing.`,
    parts: [
      {
        text: topicHint
          ? `Mavzu: "${topicHint}". Rasmiy O‘zbekiston manbalariga tayangan holda ${style} uslubida 1 ta tayyor Telegram post (maksimal 850 belgi) yozing.`
          : `O‘zbekiston aholisi uchun hozirgi eng dolzarb kredit yoki iste’molchi huquqi mavzusida ${style} uslubida 1 ta tayyor Telegram post (maksimal 850 belgi) yozing.`,
      },
    ],
  });

  const cleaned = stripMarkdown(result.text);
  const lines = cleaned.split('\n').filter((l) => l.trim().length > 0);
  const headline = lines[0]?.slice(0, 95) || 'KreditRadar: Moliyaviy tahlil';

  return {
    headline,
    content: cleaned,
    style,
    sources: result.sources,
    date: today,
    usedFallback: result.usedFallback,
  };
}

// 3) AI Yurist — Xalq Posboni (browser -> Gemini REST API with google_search -> automatic fallback)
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
  usedFallback: boolean;
}> {
  const isSuggest = payload.mode === 'suggest';
  const question = (payload.question ?? '').trim().slice(0, 1500);
  if (!isSuggest && question.length < 5) {
    throw new Error('Yuridik savolni batafsilroq kiriting.');
  }
  const today = formatTashkentDateTime(new Date()).dateOnly;

  const result = await callGeminiWithSearchFallback({
    trySearch: true,
    systemInstruction: `Siz "AI Yurist — Xalq Posboni" — O‘zbekiston bank va iste’molchi huquqlari bo‘yicha xolis huquqshunossiz.

QAT’IY FAKT-CHEKING QOIDASI:
HECH QACHON o‘zingdan qonun moddasi, raqam yoki soxta havola to‘qib chiqarma! Faqat O‘zbekistonning rasmiy saytlaridan (Lex.uz, Cbu.uz, Bankxizmatlari.uz, Sud.uz, Mib.uz, Raqobat.gov.uz, My.gov.uz, Infokredit.uz va tijorat banklari rasmiy saytlari) topilgan REAL hujjat nomi, moddasi, sanasi va haqiqiy ishlaydigan havolasini (URL) keltir. Agar rasmiy manbadan aniq tasdiq topilmasa, o‘zingdan to‘qimasdan ochiqchasiga: "Bu masala bo‘yicha rasmiy bazadan aniq hujjat topilmadi, qo‘shimcha tekshirish talab etiladi." deb yoz.

FORMAT QOIDASI:
Hech qanday Markdown belgisini (###, **, *, __, ---, #) ISHLATMANG. Faqat toza oddiy matn yozing va javobni aniq quyidagi 4 ta belgi bilan ajrating:

[SARLAVHA]
(Qisqa tushunarli savol yoki mavzu nomi, 1 qator)

[MAQOLA]
(Oddiy xalq tushunadigan sodda va qisqa tilda 3-4 abzats tushuntirish. Oxirida real rasmiy hujjat nomi, ishlaydigan URL va sana ${today} ni yozing.)

[SKRIPT]
(Fuqaro bank xodimi yoki kollektorga telefonda to‘g‘ridan-to‘g‘ri o‘qib berishi uchun birinchi shaxsdan yozilgan 3-4 jumlali xotirjam va qat’iy javob skripti.)

[ASOS]
(1 qatorli qisqa qonuniy asos yoki rasmiy hujjat nomi; tasdiq topilmagan bo‘lsa, qo‘shimcha tekshirish talab etilishini yozing.)`,
    parts: [
      {
        text: isSuggest
          ? 'O‘zbekistonda hozir aholi eng ko‘p duch kelayotgan dolzarb kredit/bank/kollektor muammolaridan 1 tasini tanlang va belgilangan formatda javob bering.'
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
    return stripMarkdown(after.slice(0, endIdx));
  };

  const headline =
    grab('SARLAVHA', ['MAQOLA', 'SKRIPT', 'ASOS']) ||
    (isSuggest ? 'Huquqiy himoya bo‘yicha dolzarb javob' : question.slice(0, 95));
  const article = grab('MAQOLA', ['SKRIPT', 'ASOS']) || stripMarkdown(rawOutput);
  const script =
    grab('SKRIPT', ['ASOS']) ||
    'Iltimos, to‘liq F.I.Sh.ingiz va lavozimingizni ayting. Ushbu talabingizni menga rasmiy yozma shaklda yuborishingizni so‘rayman. Og‘zaki bosim asosida qaror qabul qilmayman va kerak bo‘lsa Markaziy bankka (71 200-00-44) murojaat qilaman.';
  const scriptLegalNote =
    grab('ASOS', []) || 'Rasmiy manbadan qo‘shimcha tekshirish talab etiladi.';

  return {
    headline,
    article,
    script,
    scriptLegalNote,
    sources: result.sources,
    date: today,
    usedFallback: result.usedFallback,
  };
}

// 4) Official CBU.uz / Bankxizmatlari.uz auto-sync (browser -> Gemini REST API)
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

  if (trigger === 'auto') {
    if (!getGeminiApiKey()) {
      return {
        ok: true,
        skipped: true,
        message: 'Gemini API kaliti sozlanmagan.',
        updatedIndicatorsCount: store.syncMeta.updatedIndicatorsCount,
        updatedBanksCount: store.syncMeta.updatedBanksCount,
        sources: store.syncMeta.sources,
        state: buildPublicState(store),
      };
    }
    if (lastMs > 0 && elapsed < AUTO_SYNC_INTERVAL_MS) {
      return {
        ok: true,
        skipped: true,
        message: 'So‘nggi 24 soat ichida allaqachon yangilangan.',
        updatedIndicatorsCount: store.syncMeta.updatedIndicatorsCount,
        updatedBanksCount: store.syncMeta.updatedBanksCount,
        sources: store.syncMeta.sources,
        state: buildPublicState(store),
      };
    }
  }

  if (syncInFlight) return syncInFlight;

  if (trigger === 'manual' && lastMs > 0 && elapsed < MANUAL_SYNC_COOLDOWN_MS) {
    const waitSec = Math.ceil((MANUAL_SYNC_COOLDOWN_MS - elapsed) / 1000);
    return {
      ok: false,
      message: `Iltimos, ${waitSec} soniyadan so‘ng qayta urinib ko‘ring.`,
      updatedIndicatorsCount: store.syncMeta.updatedIndicatorsCount,
      updatedBanksCount: store.syncMeta.updatedBanksCount,
      sources: store.syncMeta.sources,
      state: buildPublicState(store),
    };
  }

  syncInFlight = (async () => {
    const current = loadClientState();
    const now = new Date();
    const { dateOnly, dateTime } = formatTashkentDateTime(now);
    const bankCatalog = current.banks.map((b) => ({ id: b.id, name: b.name }));

    try {
      const result = await callGeminiWithSearchFallback({
        trySearch: true,
        systemInstruction: `Siz O‘zbekiston bank-moliya ma’lumotlarini faqat rasmiy portallardan tekshiruvchi avto-sinxronizatsiya tizimisiz.
QAT’IY QOIDA:
1) site:cbu.uz va site:bankxizmatlari.uz rasmiy saytlaridan eng so‘nggi REAL ma’lumotlarni tekshiring.
2) HECH QACHON raqam to‘qib chiqarmang yoki taxmin qilmang! Tasdiqlanmagan qiymatni null qiling.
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
        parts: [
          {
            text: `Bugungi sana: ${dateOnly}.
1. site:cbu.uz saytidan Markaziy bank asosiy stavkasi (policyRate), NPL (%), LDR (%), LCR (%), CAR (%), jami kreditlar (trln so‘m), jismoniy shaxslar (trln so‘m), yuridik shaxslar (trln so‘m) va qarz oluvchilar soni (mln kishi) ko‘rsatkichlarini tekshiring.
2. site:bankxizmatlari.uz va site:cbu.uz saytlaridan quyidagi banklarning tasdiqlangan eng past yillik foiz stavkalarini (Mikroqarz, Avtokredit, Ipoteka, Ta'lim) JSON formatida qaytaring:
${JSON.stringify(bankCatalog)}`,
          },
        ],
      });

      const parsed = extractJsonObject(result.text);
      let updatedIndicatorsCount = 0;
      let updatedBanksCount = 0;

      if (parsed) {
        const indRaw =
          parsed.indicators && typeof parsed.indicators === 'object'
            ? (parsed.indicators as Record<string, unknown>)
            : null;
        if (indRaw) {
          const cur = current.settings.cbuIndicators;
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
            const rawDate =
              typeof indRaw.sourceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(indRaw.sourceDate)
                ? indRaw.sourceDate
                : dateOnly;
            next.updatedAt = rawDate;
            current.settings.cbuIndicators = next;
          }
        }

        const banksRaw = Array.isArray(parsed.banks) ? parsed.banks : [];
        const validLoanTypes: LoanType[] = ['Mikroqarz', 'Avtokredit', 'Ipoteka', "Ta'lim"];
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

          for (const lt of validLoanTypes) {
            const validRate = validateNumberInRange(entry.rates[lt], 4, 65);
            if (validRate !== null) {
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
            };
            updatedBanksCount += 1;
          }
        }
      }

      const preferred = result.sources.filter(
        (s) => s.url.includes('cbu.uz') || s.url.includes('bankxizmatlari.uz'),
      );
      const finalSources = (preferred.length > 0 ? preferred : result.sources).slice(0, 6);
      const totalUpdated = updatedIndicatorsCount + updatedBanksCount;
      const status: SyncMeta['status'] =
        totalUpdated > 0 ? 'ok' : result.sources.length > 0 ? 'partial' : 'error';
      const fallbackNote = result.usedFallback ? ' (standart Gemini rejimi)' : '';
      const message =
        totalUpdated > 0
          ? `Yangilandi: ${updatedIndicatorsCount} ta MB ko‘rsatkichi, ${updatedBanksCount} ta bank stavkasi${fallbackNote}.`
          : result.sources.length > 0
            ? `Rasmiy saytlar tekshirildi, tasdiqlangan yangi o‘zgarish topilmadi${fallbackNote}.`
            : `Rasmiy bazadan tasdiqlangan ma’lumot olinmadi${fallbackNote}.`;

      current.syncMeta = {
        lastSyncedAt: now.toISOString(),
        lastSyncDateDisplay: dateTime,
        sourceSummary: 'CBU.uz / Bankxizmatlari.uz',
        updatedIndicatorsCount,
        updatedBanksCount,
        sources: finalSources,
        status,
        message,
      };
      saveClientState(current);

      return {
        ok: status !== 'error',
        message,
        updatedIndicatorsCount,
        updatedBanksCount,
        sources: finalSources,
        state: buildPublicState(current),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Rasmiy bazadan yangilashda xatolik.';
      current.syncMeta = { ...current.syncMeta, status: 'error', message: msg };
      saveClientState(current);
      return {
        ok: false,
        message: msg,
        updatedIndicatorsCount: 0,
        updatedBanksCount: 0,
        sources: current.syncMeta.sources,
        state: buildPublicState(current),
      };
    } finally {
      syncInFlight = null;
    }
  })();

  return syncInFlight;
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

export async function publishToTelegramClient(params: {
  channelUsername: string;
  text: string;
  imageDataUrl?: string;
  buttonLabel?: string;
}): Promise<{ channel: string; messageId: number | null }> {
  const token = getTelegramBotToken();
  if (!token) {
    throw new Error(
      'Telegram Bot Token kiritilmagan. Avval Sozlamalar → Integratsiyalar bo‘limida tokenni kiriting (va botni kanalga admin qiling).',
    );
  }

  const cleanText = stripMarkdown(params.text);
  if (!cleanText) {
    throw new Error('Yuboriladigan matn bo‘sh.');
  }

  const rawCh = (params.channelUsername || '@kreditradar').trim();
  const chatId = rawCh.startsWith('@') || /^-?\d+$/.test(rawCh) ? rawCh : `@${rawCh}`;
  const currentUrl =
    typeof window !== 'undefined' && /^https?:\/\//.test(window.location.origin)
      ? window.location.origin
      : `https://t.me/${chatId.replace(/^@/, '')}`;

  const replyMarkup = {
    inline_keyboard: [
      [
        {
          text: (params.buttonLabel || 'KreditRadar ilovasini ochish').trim().slice(0, 48),
          url: safeHttpUrl(currentUrl, `https://t.me/${chatId.replace(/^@/, '')}`),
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
