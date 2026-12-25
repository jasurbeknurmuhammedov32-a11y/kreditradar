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
import { type ContentPostMode, stripMarkdown } from './infographic.ts';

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

// 2) AI Marketolog (100% faithful to admin's exact topic + 2 content modes: 'visual' & 'card')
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

  const exactTopicRule = topicHint
    ? `ENG MUHIM QOIDA (MAVZUGA 100% SODIQLIK):
Admin aniq quyidagi mavzuni berdi: "${topicHint}".
FAQAT va FAQAT shu mavzu haqida yozing! O‘zingizdan boshqa shablon mavzularga (masalan: "Kredit ololmayotganlar...", "Nasiya siri", "Kafil bo‘lish" va h.k.) UMUMAN o‘tib ketmang!`
    : `Admin mavzu kiritmadi, shuning uchun O‘zbekiston aholisi uchun hozirgi dolzarb kredit yoki iste’molchi huquqi mavzusini tanlang.`;

  if (mode === 'card') {
    const result = await callGeminiWithSearchFallback({
      trySearch: true,
      systemInstruction: `Siz O‘zbekistondagi ${settings.channelUsername || '@kreditradar'} moliyaviy himoya Telegram kanali uchun kuchli marketolog va moliyaviy huquqshunossiz.
Siz hozir "Tayyor Kartochka (barcha ma’lumot rasm ichida)" formati uchun ma’lumot tayyorlaysiz.

${exactTopicRule}

QAT’IY FORMAT (Hech qanday Markdown belgisi — ###, **, *, __, --- ISHLATMANG):
[SARLAVHA]
(Intrigali, qisqa va kuchli sarlavha — maksimal 68 belgi, 1 qator)

[IZOH]
(Rasm ostiga hamda sarlavha tagiga tushadigan lo‘nda 1 qatorli izoh — maksimal 105 belgi)

[PUNKT1]
(1-asosiy fakt, xavf yoki yechim — maksimal 95 belgi)

[PUNKT2]
(2-asosiy fakt, xavf yoki yechim — maksimal 95 belgi)

[PUNKT3]
(3-huquqiy xulosa yoki amaliy maslahat — maksimal 95 belgi, soxta modda raqami to‘qimang)

[MANBA]
(Manba: Lex.uz — O‘zR Fuqarolik kodeksi / CBU.uz yoki mavzuga mos real rasmiy hujjat)

Qo‘shimcha eslatma: Uslub — ${style}. ${MARKETING_INSTRUCTIONS[style]}. Joriy MB ma’lumoti (faqat mos kelsa): Asosiy stavka ${ind.policyRate}%, NPL ${ind.npl}%.`,
      parts: [
        {
          text: topicHint
            ? `Aynan ushbu mavzu bo‘yicha 1 ta tayyor jurnal kartochka (sarlavha, 1 qator izoh, 3 ta punkt, manba) yozing: "${topicHint}"`
            : `O‘zbekiston aholisi uchun dolzarb moliyaviy mavzu bo‘yicha ${style} uslubida 1 ta tayyor jurnal kartochka (sarlavha, 1 qator izoh, 3 ta punkt, manba) yozing.`,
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
      return stripMarkdown(after.slice(0, endIdx)).replace(/\s+/g, ' ').trim();
    };

    const headline =
      grab('SARLAVHA', ['IZOH', 'PUNKT1', 'PUNKT2', 'PUNKT3', 'MANBA']).slice(0, 82) ||
      topicHint ||
      'KreditRadar: Muhim tahlil';
    const summaryText =
      grab('IZOH', ['PUNKT1', 'PUNKT2', 'PUNKT3', 'MANBA']).slice(0, 125) ||
      'Asosiy xulosa va 3 ta muhim jihat yuqoridagi kartochkada.';
    const p1 = grab('PUNKT1', ['PUNKT2', 'PUNKT3', 'MANBA']);
    const p2 = grab('PUNKT2', ['PUNKT3', 'MANBA']);
    const p3 = grab('PUNKT3', ['MANBA']);
    const points = [p1, p2, p3].filter(Boolean);
    const rawSourceLine = grab('MANBA', []);
    const fallbackSource = result.sources[0]?.title
      ? `Manba: ${result.sources[0].title}`
      : 'Manba: Lex.uz · CBU.uz';
    const sourceLabel = rawSourceLine
      ? (rawSourceLine.startsWith('Manba') ? rawSourceLine : `Manba: ${rawSourceLine}`).slice(0, 120)
      : fallbackSource;

    // For full card mode, Telegram caption is strictly 1 short line + official source (no long body!)
    const caption = `${summaryText}\n\n${sourceLabel}`;

    return {
      headline,
      content: caption,
      summaryText,
      points,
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
    systemInstruction: `Siz O‘zbekistondagi ${settings.channelUsername || '@kreditradar'} moliyaviy himoya Telegram kanali uchun kuchli professional marketolog va moliyaviy huquqshunossiz.

${exactTopicRule}

TUZILISH VA QAT’IY QOIDALAR:
1) Postda quyidagilar bo‘lsin:
   - E’tiborni tortuvchi kuchli savol yoki sarlavha (1-qator, maksimal 72 belgi — u rasm ustiga yirik sarlavha bo‘lib tushadi!)
   - Hayotiy, qiziqarli va qisqa tahlil (aynan mavzu bo‘yicha!)
   - O‘zbekiston qonunchiligiga tayangan xolis va aniq xulosa (soxta modda raqami to‘qimang — faqat aniq bilgan hujjat nomi, masalan: O‘zR Fuqarolik kodeksi, "Banklar va bank faoliyati to‘g‘risida"gi Qonun, Markaziy bank talablari).
2) Uslub: ${style}. ${MARKETING_INSTRUCTIONS[style]}
3) Faqat 1 TA lo‘nda tayyor post yozing (variantlar bermang). Jami uzunlik 750 belgidan OSHMASIN.
4) Hech qanday Markdown belgisini (###, **, *, __, ---, #) ISHLATMANG. Faqat toza oddiy matn yozing.
5) Zarur bo‘lsa (faqat mavzuga mos kelsa) joriy MB ko‘rsatkichlaridan foydalanishingiz mumkin: Asosiy stavka ${ind.policyRate}%, NPL ${ind.npl}%, Jami kreditlar ${ind.totalLoansTrln} trln so‘m.
6) Post oxiridan oldingi qatorda aynan shu mavzuga mos rasmiy manbani quyidagi ko‘rinishda yozing:
   Manba: Lex.uz — O‘zR Fuqarolik kodeksi / CBU.uz (yoki mavzuga eng mos real rasmiy hujjat)
7) Postning ENG OXIRGI qatorida AYNAN shu jumla tursin:
   Shaxsiy hisob-kitob uchun pastdagi tugma orqali KreditRadar ilovasiga kiring 👇`,
    parts: [
      {
        text: topicHint
          ? `Aynan ushbu mavzu bo‘yicha 1 ta qisqa Telegram tahlil post (maksimal 750 belgi) yozing: "${topicHint}"`
          : `O‘zbekiston aholisi uchun dolzarb moliyaviy mavzu bo‘yicha ${style} uslubida 1 ta qisqa Telegram tahlil post (maksimal 750 belgi) yozing.`,
      },
    ],
  });

  let cleaned = stripMarkdown(result.text);
  const ctaLine = 'Shaxsiy hisob-kitob uchun pastdagi tugma orqali KreditRadar ilovasiga kiring 👇';
  if (!cleaned.includes('KreditRadar ilovasiga kiring')) {
    cleaned = `${cleaned}\n\n${ctaLine}`;
  }

  const lines = cleaned.split('\n').map((l) => l.trim()).filter(Boolean);
  const headline = lines[0]?.slice(0, 90) || topicHint || 'KreditRadar: Moliyaviy tahlil';
  const sourceLine = lines.find((l) => /^manba\s*:/i.test(l));
  const fallbackSource = result.sources[0]?.title
    ? `Manba: ${result.sources[0].title}`
    : 'Manba: Lex.uz · CBU.uz';
  const sourceLabel = sourceLine ? sourceLine.slice(0, 120) : fallbackSource;

  return {
    headline,
    content: cleaned,
    summaryText: lines[1]?.slice(0, 130) || '',
    points: [],
    mode: 'visual',
    style,
    sources: result.sources,
    sourceLabel,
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

async function fetchPageTextViaAllOrigins(targetUrl: string): Promise<string | null> {
  const tryFetch = async (proxyUrl: string, isJsonWrap: boolean) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(proxyUrl, { signal: controller.signal });
      if (!res.ok) return null;
      const html = isJsonWrap
        ? String(((await res.json()) as { contents?: string }).contents || '')
        : await res.text();
      if (!html || html.length < 200) return null;
      const plain = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/\s+/g, ' ')
        .trim();
      return plain.slice(0, 14000) || null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  const encoded = encodeURIComponent(targetUrl);
  const rawResult = await tryFetch(`https://api.allorigins.win/raw?url=${encoded}`, false);
  if (rawResult) return rawResult;
  return tryFetch(`https://api.allorigins.win/get?url=${encoded}`, true);
}

// 4) Official CBU.uz / Bankxizmatlari.uz auto-sync via AllOrigins proxy + gemini-3.5-flash-lite JSON parsing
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
      // Read real cbu.uz/oz/ (and bankxizmatlari.uz) HTML text through AllOrigins CORS proxy
      const [cbuText, bxText] = await Promise.all([
        fetchPageTextViaAllOrigins('https://cbu.uz/oz/'),
        fetchPageTextViaAllOrigins('https://bankxizmatlari.uz/oz/'),
      ]);

      const proxySources: GroundedSource[] = [];
      if (cbuText) proxySources.push({ url: 'https://cbu.uz/oz/', title: 'CBU.uz — O‘zbekiston Markaziy banki' });
      if (bxText) proxySources.push({ url: 'https://bankxizmatlari.uz/oz/', title: 'Bankxizmatlari.uz' });

      const hasProxyData = Boolean(cbuText || bxText);
      const userPrompt = hasProxyData
        ? `Bugungi sana: ${dateOnly}.
Quyida https://cbu.uz/oz/ va bankxizmatlari.uz rasmiy sahifalaridan jonli o‘qib olingan haqiqiy matn berilgan. Ushbu matndan Markaziy bank asosiy stavkasi (policyRate, masalan 14.0), NPL, LDR, LCR, CAR, kredit portfeli raqamlari va topilgan bank kredit foiz stavkalarini ajratib olib faqat JSON formatda qaytaring. Matnda yo‘q qiymatlarni null qiling!

[CBU.UZ MATNI]:
${cbuText ? cbuText.slice(0, 10000) : 'Olinmadi'}

[BANKXIZMATLARI.UZ MATNI]:
${bxText ? bxText.slice(0, 4000) : 'Olinmadi'}

[BANKLAR RO'YXATI]:
${JSON.stringify(bankCatalog)}`
        : `Bugungi sana: ${dateOnly}.
1. site:cbu.uz saytidan Markaziy bank asosiy stavkasi (policyRate), NPL (%), LDR (%), LCR (%), CAR (%), jami kreditlar (trln so‘m), jismoniy shaxslar (trln so‘m), yuridik shaxslar (trln so‘m) va qarz oluvchilar soni (mln kishi) ko‘rsatkichlarini tekshiring.
2. site:bankxizmatlari.uz va site:cbu.uz saytlaridan quyidagi banklarning tasdiqlangan eng past yillik foiz stavkalarini (Mikroqarz, Avtokredit, Ipoteka, Ta'lim) JSON formatida qaytaring:
${JSON.stringify(bankCatalog)}`;

      const result = await callGeminiWithSearchFallback({
        trySearch: !hasProxyData,
        systemInstruction: `Siz O‘zbekiston bank-moliya ma’lumotlarini tahlil qilib JSON formatga o‘tkazuvchi tizimsiz.
QAT’IY QOIDA:
1) Faqat berilgan rasmiy matnda (yoki qidiruv natijasida) ANIQ ko‘rsatilgan REAL raqamlarni ajrating.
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
        parts: [{ text: userPrompt }],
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

      const mergedSources = [...proxySources, ...result.sources];
      const preferred = mergedSources.filter(
        (s) => s.url.includes('cbu.uz') || s.url.includes('bankxizmatlari.uz'),
      );
      const finalSources = (preferred.length > 0 ? preferred : mergedSources).slice(0, 6);
      const totalUpdated = updatedIndicatorsCount + updatedBanksCount;
      const status: SyncMeta['status'] =
        totalUpdated > 0 ? 'ok' : finalSources.length > 0 ? 'partial' : 'error';
      const methodNote = hasProxyData
        ? ' (CBU.uz jonli o‘qildi)'
        : result.usedFallback
          ? ' (standart Gemini rejimi)'
          : '';
      const message =
        totalUpdated > 0
          ? `Yangilandi: ${updatedIndicatorsCount} ta MB ko‘rsatkichi, ${updatedBanksCount} ta bank stavkasi${methodNote}.`
          : finalSources.length > 0
            ? `Rasmiy saytlar tekshirildi, tasdiqlangan yangi o‘zgarish topilmadi${methodNote}.`
            : `Rasmiy bazadan tasdiqlangan ma’lumot olinmadi${methodNote}.`;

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
  const replyMarkup = {
    inline_keyboard: [
      [
        {
          text: (params.buttonLabel || '🧭 KreditRadar ilovasini ochish').trim().slice(0, 48),
          url: 'https://t.me',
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
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
  if (!res.ok || !data.ok) {
    throw new Error(
      `Telegram xabar yuborib bo‘lmadi: ${data.description || 'Avval botga /start bosilganini tekshiring.'}`,
    );
  }
}
