// Vercel Serverless Function: Self-Chaining Autonomous Background Deep Sync (/api/sync-rates)
// Processes ONE Uzbekistan retail loan category per invocation with Gemini + Google Search Grounding,
// persists verified tariffs & live sync_status into Supabase, and auto-chains to ?step=(step+1).

export const maxDuration = 60;

declare const process: { env: Record<string, string | undefined> };

interface SyncRequest {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  headers?: Record<string, string | string[] | undefined>;
  url?: string;
}

interface SyncResponse {
  status: (code: number) => SyncResponse;
  json: (payload: Record<string, unknown>) => void;
}

type LoanMarketType = 'Birlamchi' | 'Ikkilamchi' | 'Elektromobil' | 'Barchasi';

interface TariffRecord {
  id: string;
  name: string;
  category: string;
  minRate: number;
  maxRate?: number;
  maxAmountMln: number;
  maxTermMonths: number;
  graceMonths?: number;
  downPaymentPct?: number;
  downPaymentMin: number;
  incomeProofRequired: boolean;
  marketType: LoanMarketType;
  eligibility: string;
  sourceNote?: string;
  sourceUrl?: string;
}

interface SupabaseBankRow {
  id: string;
  name: string;
  rates?: Record<string, number> | null;
  products?: TariffRecord[] | null;
  min_rate?: number | null;
  updated_at?: string | null;
  verified_at?: string | null;
}

interface SyncStatusRow {
  id: string;
  status: 'idle' | 'running' | 'completed' | 'error';
  current_step: number;
  total_steps: number;
  current_category: string | null;
  updated_banks_count: number;
  updated_tariffs_count: number;
  started_at: string | null;
  updated_at: string;
  completed_at: string | null;
  message: string;
  sources: Array<{ url: string; title?: string }>;
}

const SELF_BASE_URL = 'https://kreditradar-sooty.vercel.app';
const GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_FALLBACK_MODELS = ['gemini-2.5-flash-lite', 'gemini-2.0-flash'];
const GEMINI_RETRY_DELAYS_MS = [2000, 4000, 8000];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status: number, bodyText: string): boolean {
  if (status === 503 || status === 429) return true;
  const lower = bodyText.toLowerCase();
  return (
    lower.includes('unavailable') ||
    lower.includes('resource_exhausted') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  );
}

async function fetchGeminiWithRetryAndFallback(
  apiKey: string,
  payload: Record<string, unknown>,
  primaryMaxRetries = 3,
  fallbackMaxRetries = 1,
): Promise<{ ok: boolean; status: number; bodyText: string }> {
  const models = [GEMINI_MODEL, ...GEMINI_FALLBACK_MODELS];
  let lastResult = { ok: false, status: 503, bodyText: '' };

  for (let i = 0; i < models.length; i += 1) {
    const model = models[i];
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const maxRetries = i === 0 ? primaryMaxRetries : fallbackMaxRetries;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const bodyText = await res.text().catch(() => '');
      lastResult = { ok: res.ok, status: res.status, bodyText };

      if (res.ok) return lastResult;
      if (res.status === 401 || res.status === 403 || bodyText.includes('API_KEY_INVALID')) {
        return lastResult;
      }

      if (!isRetryableStatus(res.status, bodyText)) {
        break;
      }

      if (attempt < maxRetries) {
        const delayMs = GEMINI_RETRY_DELAYS_MS[attempt] ?? GEMINI_RETRY_DELAYS_MS[GEMINI_RETRY_DELAYS_MS.length - 1];
        await sleep(delayMs);
      }
    }

    // Fall through to next fallback model on 503/429/404
    if (!isRetryableStatus(lastResult.status, lastResult.bodyText) && lastResult.status !== 404) {
      return lastResult;
    }
  }

  return lastResult;
}

const BASE_SYNC_CATEGORIES = [
  'Avtokredit',
  'Ipoteka (birlamchi)',
  'Ipoteka (ikkilamchi)',
  'Mikroqarz',
  'Onlayn mikroqarz',
  "Iste'mol krediti",
  "Ta'lim krediti",
  'Yashil kredit',
  'Tadbirkorlik',
  'Overdraft',
];

const KNOWN_UZ_BANKS: Array<{ id: string; name: string; website: string }> = [
  { id: 'nbu', name: "O‘zmilliybank (NBU)", website: 'https://nbu.uz' },
  { id: 'sqb', name: 'SQB (O‘zsanoatqurilishbank)', website: 'https://sqb.uz' },
  { id: 'agrobank', name: 'Agrobank', website: 'https://agrobank.uz' },
  { id: 'asakabank', name: 'Asakabank', website: 'https://asakabank.uz' },
  { id: 'xalqbanki', name: 'Xalq banki', website: 'https://xb.uz' },
  { id: 'ipotekabank', name: 'Ipoteka-bank', website: 'https://ipotekabank.uz' },
  { id: 'brb', name: 'BRB (Qishloq qurilish bank)', website: 'https://brb.uz' },
  { id: 'mkbank', name: 'Mikrokreditbank', website: 'https://mkbank.uz' },
  { id: 'turonbank', name: 'Turonbank', website: 'https://turonbank.uz' },
  { id: 'aloqabank', name: 'Aloqabank', website: 'https://aloqabank.uz' },
  { id: 'hamkorbank', name: 'Hamkorbank', website: 'https://hamkorbank.uz' },
  { id: 'kapitalbank', name: 'Kapitalbank', website: 'https://kapitalbank.uz' },
  { id: 'ipakyoli', name: "Ipak Yo‘li banki", website: 'https://ipakyulibank.uz' },
  { id: 'trustbank', name: 'Trustbank', website: 'https://trustbank.uz' },
  { id: 'ofb', name: 'Orient Finans Bank', website: 'https://ofb.uz' },
  { id: 'infinbank', name: 'InFinBank', website: 'https://infinbank.com' },
  { id: 'aab', name: 'Asia Alliance Bank', website: 'https://aab.uz' },
  { id: 'davrbank', name: 'Davr Bank', website: 'https://davrbank.uz' },
  { id: 'octobank', name: 'Octobank (Ravnaq-bank)', website: 'https://octobank.uz' },
  { id: 'universalbank', name: 'Universal Bank', website: 'https://universalbank.uz' },
  { id: 'ziraat', name: 'Ziraat Bank Uzbekistan', website: 'https://ziraatbank.uz' },
  { id: 'kdb', name: "KDB Bank O‘zbekiston", website: 'https://kdb.uz' },
  { id: 'soderot', name: 'Soderot Bank', website: 'https://saderatbank.uz' },
  { id: 'poytaxt', name: 'Poytaxt Bank', website: 'https://poytaxtbank.uz' },
  { id: 'tengebank', name: 'Tenge Bank', website: 'https://tengebank.uz' },
  { id: 'tbcbank', name: 'TBC Bank', website: 'https://tbcbank.uz' },
  { id: 'anorbank', name: 'Anorbank', website: 'https://anorbank.uz' },
  { id: 'smartbank', name: 'Smart Bank', website: 'https://smartbank.uz' },
  { id: 'hayotbank', name: 'Hayot Bank', website: 'https://hayotbank.uz' },
  { id: 'yangibank', name: 'Yangi Bank', website: 'https://yangi.uz' },
  { id: 'apexbank', name: 'Apex Bank', website: 'https://apexbank.uz' },
  { id: 'avobank', name: 'AVO Bank', website: 'https://avo.uz' },
  { id: 'garantbank', name: 'Garant Bank', website: 'https://garantbank.uz' },
  { id: 'madadinvest', name: 'Madad Invest Bank', website: 'https://madadinvestbank.uz' },
  { id: 'euroasia', name: 'Euroasia Bank', website: 'https://euroasiabank.uz' },
];

function getEnv(name: string, fallbackName?: string): string {
  return (
    process.env[name]?.trim() ||
    (fallbackName ? process.env[fallbackName]?.trim() : '') ||
    ''
  );
}

function getHeader(req: SyncRequest, key: string): string {
  const val = req.headers?.[key] ?? req.headers?.[key.toLowerCase()];
  if (Array.isArray(val)) return (val[0] || '').trim();
  return typeof val === 'string' ? val.trim() : '';
}

function safeHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
    return undefined;
  } catch {
    return undefined;
  }
}

function canonicalizeCategory(raw: string): string {
  const lower = raw.trim().replace(/[‘’`]/g, "'").toLowerCase();
  if (!lower) return 'Mikroqarz';
  if (lower.includes('onlayn') && lower.includes('mikro')) return 'Onlayn mikroqarz';
  if (lower.includes('mikroqarz') || lower.includes('mikrokredit')) return 'Mikroqarz';
  if (lower.includes("iste'mol") || lower.includes('istemol')) return "Iste'mol krediti";
  if (lower.includes('avto')) return 'Avtokredit';
  if (lower.includes('ipoteka')) {
    return lower.includes('ikkilamchi') ? 'Ipoteka (ikkilamchi)' : 'Ipoteka (birlamchi)';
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
  return raw.trim().slice(0, 60);
}

function normalizeMarketType(raw: unknown): LoanMarketType {
  if (typeof raw !== 'string') return 'Barchasi';
  const lower = raw.trim().toLowerCase();
  if (lower.includes('elektro') || lower.includes('ev')) return 'Elektromobil';
  if (lower.includes('birlamchi') || lower.includes('yangi')) return 'Birlamchi';
  if (lower.includes('ikkilamchi') || lower.includes('used')) return 'Ikkilamchi';
  return 'Barchasi';
}

function validateNumber(raw: unknown, min: number, max: number): number | null {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Math.round(num * 10) / 10;
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text.trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function formatTashkentNow(): { dateOnly: string; dateTime: string } {
  const now = new Date();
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
    const parts = Object.fromEntries(formatter.formatToParts(now).map((p) => [p.type, p.value]));
    const dateOnly = `${parts.year}-${parts.month}-${parts.day}`;
    return { dateOnly, dateTime: `${dateOnly} ${parts.hour}:${parts.minute}` };
  } catch {
    const iso = now.toISOString();
    return { dateOnly: iso.slice(0, 10), dateTime: `${iso.slice(0, 10)} ${iso.slice(11, 16)}` };
  }
}

function getSupabaseConfig(): { url: string; key: string } | null {
  const url = getEnv('SUPABASE_URL', 'VITE_SUPABASE_URL').replace(/\/+$/, '');
  const key =
    getEnv('SUPABASE_SERVICE_ROLE_KEY') ||
    getEnv('SUPABASE_ANON_KEY', 'VITE_SUPABASE_ANON_KEY');
  if (!url || !key) return null;
  return { url, key };
}

async function supabaseRequest<T>(
  cfg: { url: string; key: string },
  path: string,
  options: { method?: string; body?: unknown; prefer?: string } = {},
): Promise<T | null> {
  const headers: Record<string, string> = {
    apikey: cfg.key,
    Authorization: `Bearer ${cfg.key}`,
    'Content-Type': 'application/json',
  };
  if (options.prefer) headers.Prefer = options.prefer;
  const res = await fetch(`${cfg.url}/rest/v1/${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  if (!res.ok) return null;
  if (res.status === 204) return null;
  return (await res.json().catch(() => null)) as T | null;
}

async function loadAllBanks(cfg: { url: string; key: string }): Promise<SupabaseBankRow[]> {
  const rows = await supabaseRequest<SupabaseBankRow[]>(
    cfg,
    'banks?select=id,name,rates,products,min_rate,updated_at,verified_at',
  );
  return Array.isArray(rows) ? rows : [];
}

async function loadSyncStatus(cfg: { url: string; key: string }): Promise<SyncStatusRow | null> {
  const rows = await supabaseRequest<SyncStatusRow[]>(
    cfg,
    'sync_status?id=eq.global&select=*',
  );
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function saveSyncStatus(
  cfg: { url: string; key: string },
  row: SyncStatusRow,
): Promise<void> {
  await supabaseRequest(cfg, 'sync_status?on_conflict=id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: [row],
  }).catch(() => {
    // Non-blocking if sync_status table schema differs
  });
}

async function callGeminiCategorySearch(
  apiKey: string,
  category: string,
  bankCatalog: Array<{ id: string; name: string; website: string }>,
  dateTime: string,
): Promise<{
  text: string;
  sources: Array<{ url: string; title?: string }>;
}> {
  const systemInstruction = `Siz O‘zbekiston bank kredit bozorining rasmiy tahlilchisisiz.
Vazifa: FAQAT "${category}" kredit turi bo‘yicha quyidagi O‘zbekiston banklarining HAQIQIY, amaldagi chakana tariflarini Google Search orqali chuqur tekshiring.

MAJBURIY MANBALAR: bank.uz, bankxizmatlari.uz, depozit.uz, cbu.uz va har bir bankning rasmiy sayti (website).

QAT’IY QOIDA:
1) Faqat "${category}" mahsulotini HAQIQATAN taklif qiladigan banklarni qaytaring! Masalan, raqamli banklar (AVO Bank, TBC Bank, Smart Bank, Hayot Bank, Yangi Bank) ipoteka/avtokredit/yashil/ta'lim bermasa, ularni UMUMAN qo‘shmang.
2) Har bir haqiqiy tarif uchun to‘liq agregator maydonlarini to‘ldiring:
   - minRate, maxRate (yillik %, 4..65 oralig‘ida)
   - maxAmountMln (mln so‘m)
   - maxTermMonths (oy)
   - graceMonths (imtiyozli davr, oy; bo‘lmasa 0)
   - downPaymentMin (minimal dastlabki to‘lov %, masalan 0, 15, 20, 25, 30)
   - incomeProofRequired (true — rasmiy daromad talab etilsa; false — daromad tasdig‘isiz/scoring bilan)
   - marketType ("Birlamchi" | "Ikkilamchi" | "Elektromobil" | "Barchasi")
   - eligibility (qisqa aniq talab o‘zbek tilida)
   - sourceNote (manba domeni, masalan "bank.uz")
   - sourceUrl (aniq https:// havola)
3) Hech qanday taxmin yoki soxta stavka to‘qib chiqarmang.
4) Faqat toza JSON obyekt qaytaring (\`\`\`json ... \`\`\` ichida):
{
  "banks": [
    {
      "id": "exact id from list",
      "name": "bank name",
      "products": [
        {
          "name": "Tarifning aniq nomi",
          "category": "${category}",
          "minRate": 22.0,
          "maxRate": 26.0,
          "maxAmountMln": 300,
          "maxTermMonths": 60,
          "graceMonths": 0,
          "downPaymentMin": 20,
          "incomeProofRequired": true,
          "marketType": "Birlamchi",
          "eligibility": "Rasmiy daromad asosida",
          "sourceNote": "bank.uz",
          "sourceUrl": "https://bank.uz"
        }
      ]
    }
  ]
}`;

  const bodyWithSearch = {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: `Bugungi sana (Toshkent): ${dateTime}. Faqat "${category}" kredit turi bo‘yicha quyidagi banklarning amaldagi tariflarini bank.uz, bankxizmatlari.uz, depozit.uz, cbu.uz va rasmiy saytlardan tekshirib JSON qaytaring:\n${JSON.stringify(bankCatalog)}`,
          },
        ],
      },
    ],
    tools: [{ google_search: {} }],
    generationConfig: { temperature: 0.1 },
  };

  let result = await fetchGeminiWithRetryAndFallback(apiKey, bodyWithSearch);

  if (!result.ok && (result.status === 429 || result.status === 400 || result.status === 503)) {
    // Fallback retry without search tool (lean retries to stay safely within 60s maxDuration)
    const { tools: _ignored, ...bodyNoSearch } = bodyWithSearch;
    result = await fetchGeminiWithRetryAndFallback(apiKey, bodyNoSearch, 1, 0);
  }

  if (!result.ok) {
    throw new Error(`Gemini API ${result.status}: ${result.bodyText.slice(0, 180)}`);
  }

  let data: {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      groundingMetadata?: {
        groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
      };
    }>;
  } = {};
  try {
    data = JSON.parse(result.bodyText) as typeof data;
  } catch {
    data = {};
  }

  const cand = data.candidates?.[0];
  const text = (cand?.content?.parts || []).map((p) => p.text || '').join('\n').trim();
  const sources: Array<{ url: string; title?: string }> = [];
  const seen = new Set<string>();
  for (const chunk of cand?.groundingMetadata?.groundingChunks || []) {
    const safeUrl = safeHttpUrl(chunk.web?.uri);
    if (safeUrl && !seen.has(safeUrl)) {
      seen.add(safeUrl);
      sources.push({ url: safeUrl, title: chunk.web?.title });
    }
  }
  return { text, sources };
}

async function sendAdminTelegramSummary(text: string): Promise<void> {
  const token = getEnv('TELEGRAM_BOT_TOKEN', 'VITE_TELEGRAM_BOT_TOKEN');
  const adminId = getEnv('VITE_ADMIN_TELEGRAM_ID', 'ADMIN_TELEGRAM_ID');
  if (!token || !adminId || !/^\d{4,20}$/.test(adminId)) return;

  await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: adminId,
      text: text.slice(0, 3900),
    }),
  }).catch(() => {
    // Non-blocking notification
  });
}

async function triggerNextStep(nextStep: number, secret: string): Promise<boolean> {
  const url = `${SELF_BASE_URL}/api/sync-rates?step=${nextStep}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const headers: Record<string, string> = {};
    if (secret) headers['x-sync-secret'] = secret;
    await fetch(url, {
      method: 'POST',
      headers,
      signal: controller.signal,
    });
    return true;
  } catch {
    // AbortError is expected once the request is dispatched and next function starts running
    return true;
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req: SyncRequest, res: SyncResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const configuredSecret = getEnv('SYNC_CRON_SECRET');
  if (configuredSecret) {
    const provided = getHeader(req, 'x-sync-secret');
    if (provided !== configuredSecret) {
      res.status(401).json({ ok: false, error: 'Unauthorized' });
      return;
    }
  }

  const supabaseCfg = getSupabaseConfig();
  const geminiKey = getEnv('GEMINI_API_KEY', 'VITE_GEMINI_API_KEY');
  if (!supabaseCfg) {
    res.status(503).json({
      ok: false,
      error: 'Supabase env variables (VITE_SUPABASE_URL / key) are not configured on server.',
    });
    return;
  }
  if (!geminiKey) {
    res.status(503).json({
      ok: false,
      error: 'Gemini API key is not configured on server.',
    });
    return;
  }

  const rawStep = Array.isArray(req.query?.step) ? req.query?.step[0] : req.query?.step;
  const parsedStep = Number.parseInt(String(rawStep ?? '0'), 10);
  const step = Number.isFinite(parsedStep) && parsedStep >= 0 ? parsedStep : 0;

  const { dateOnly, dateTime } = formatTashkentNow();
  const dbBanks = await loadAllBanks(supabaseCfg);

  // Build full category list: base Uzbekistan categories + any custom categories found in DB
  const customCategories = new Set<string>();
  for (const bank of dbBanks) {
    if (!Array.isArray(bank.products)) continue;
    for (const p of bank.products) {
      if (p?.category) {
        const canon = canonicalizeCategory(p.category);
        if (!BASE_SYNC_CATEGORIES.includes(canon)) customCategories.add(canon);
      }
    }
  }
  const allCategories = [...BASE_SYNC_CATEGORIES, ...Array.from(customCategories).slice(0, 10)];
  const totalSteps = allCategories.length;

  const prevStatus = step === 0 ? null : await loadSyncStatus(supabaseCfg);
  const startedAt = prevStatus?.started_at || new Date().toISOString();
  let runningBanksCount = prevStatus?.updated_banks_count || 0;
  let runningTariffsCount = prevStatus?.updated_tariffs_count || 0;
  const mergedSources = new Map<string, { url: string; title?: string }>();
  for (const s of prevStatus?.sources || []) {
    if (s?.url) mergedSources.set(s.url, s);
  }

  // Final completion step
  if (step >= totalSteps) {
    const completedAt = new Date().toISOString();
    const summaryText = `✅ KreditRadar fon rejimida chuqur yangilash yakunlandi!\n\n📊 Yangilangan banklar: ${runningBanksCount} ta\n🗂️ Tekshirilgan real tariflar: ${runningTariffsCount} ta\n📚 Qamrab olingan toifalar: ${totalSteps} ta\n🕒 Sana: ${dateTime}`;
    await saveSyncStatus(supabaseCfg, {
      id: 'global',
      status: 'completed',
      current_step: totalSteps,
      total_steps: totalSteps,
      current_category: null,
      updated_banks_count: runningBanksCount,
      updated_tariffs_count: runningTariffsCount,
      started_at: startedAt,
      updated_at: completedAt,
      completed_at: completedAt,
      message: `Yakunlandi: ${runningBanksCount} ta bank, ${runningTariffsCount} ta real tarif tekshirildi (${dateTime}).`,
      sources: Array.from(mergedSources.values()).slice(0, 12),
    });
    await sendAdminTelegramSummary(summaryText);
    res.status(200).json({
      ok: true,
      status: 'completed',
      totalSteps,
      updatedBanksCount: runningBanksCount,
      updatedTariffsCount: runningTariffsCount,
    });
    return;
  }

  const category = allCategories[step];

  await saveSyncStatus(supabaseCfg, {
    id: 'global',
    status: 'running',
    current_step: step,
    total_steps: totalSteps,
    current_category: category,
    updated_banks_count: runningBanksCount,
    updated_tariffs_count: runningTariffsCount,
    started_at: startedAt,
    updated_at: new Date().toISOString(),
    completed_at: null,
    message: `Tekshirilmoqda (${step + 1}/${totalSteps}): ${category}...`,
    sources: Array.from(mergedSources.values()).slice(0, 12),
  });

  const dbBankById = new Map(dbBanks.map((b) => [b.id, b]));
  const catalogById = new Map(KNOWN_UZ_BANKS.map((b) => [b.id, b]));
  const bankCatalog = KNOWN_UZ_BANKS.map((b) => ({
    id: b.id,
    name: dbBankById.get(b.id)?.name || b.name,
    website: b.website,
  }));

  let stepUpdatedBanks = 0;
  let stepUpdatedTariffs = 0;

  try {
    const aiResult = await callGeminiCategorySearch(geminiKey, category, bankCatalog, dateTime);
    for (const src of aiResult.sources) {
      mergedSources.set(src.url, src);
    }

    const parsed = extractJsonObject(aiResult.text);
    const banksArray = Array.isArray(parsed?.banks) ? parsed.banks : [];
    const upserts: SupabaseBankRow[] = [];

    for (const item of banksArray) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as { id?: unknown; name?: unknown; products?: unknown[] };
      const bankId = typeof entry.id === 'string' ? entry.id.trim() : '';
      if (!bankId || (!catalogById.has(bankId) && !dbBankById.has(bankId))) continue;
      if (!Array.isArray(entry.products) || entry.products.length === 0) continue;

      const meta = catalogById.get(bankId);
      const existing = dbBankById.get(bankId);
      const host = (meta?.website || 'https://cbu.uz')
        .replace(/^https?:\/\/(www\.)?/, '')
        .replace(/\/.*$/, '');

      const verifiedCategoryProducts: TariffRecord[] = [];
      for (let i = 0; i < entry.products.length; i += 1) {
        const rawP = entry.products[i];
        if (!rawP || typeof rawP !== 'object') continue;
        const p = rawP as Record<string, unknown>;
        const minRate = validateNumber(p.minRate, 4, 65);
        if (minRate === null) continue;
        const maxRateRaw = validateNumber(p.maxRate, 4, 70);
        const maxRate = maxRateRaw !== null && maxRateRaw >= minRate ? maxRateRaw : undefined;
        const maxAmountMln = Math.round(validateNumber(p.maxAmountMln, 1, 10000) ?? 100);
        const maxTermMonths = Math.round(validateNumber(p.maxTermMonths, 1, 360) ?? 36);
        const graceMonths = validateNumber(p.graceMonths, 1, 60);
        const downPaymentMin = Math.round(validateNumber(p.downPaymentMin ?? p.downPaymentPct, 0, 80) ?? 0);
        const incomeProofRequired =
          typeof p.incomeProofRequired === 'boolean'
            ? p.incomeProofRequired
            : !/daromad.*(tasdig.?isiz|talab etilmaydi)|scoring|barcha jismoniy/i.test(
                String(p.eligibility || ''),
              );
        const marketType = normalizeMarketType(p.marketType);
        const cleanName =
          typeof p.name === 'string' && p.name.trim().length > 1
            ? p.name.trim().slice(0, 120)
            : category;
        const eligibility =
          typeof p.eligibility === 'string' && p.eligibility.trim().length > 3
            ? p.eligibility.trim().slice(0, 260)
            : 'Bank rasmiy shartlari va scoring asosida.';
        const sourceNote =
          typeof p.sourceNote === 'string' && p.sourceNote.trim()
            ? p.sourceNote.trim().slice(0, 60)
            : host;
        const sourceUrl = safeHttpUrl(p.sourceUrl) || meta?.website;

        verifiedCategoryProducts.push({
          id: `${bankId}-${step}-${i}`,
          name: cleanName,
          category,
          minRate,
          maxRate,
          maxAmountMln,
          maxTermMonths,
          graceMonths: graceMonths !== null ? Math.round(graceMonths) : undefined,
          downPaymentPct: downPaymentMin > 0 ? downPaymentMin : undefined,
          downPaymentMin,
          incomeProofRequired,
          marketType,
          eligibility,
          sourceNote,
          sourceUrl,
        });
      }

      if (verifiedCategoryProducts.length === 0) continue;

      // Replace ONLY this category's tariffs; preserve all other real categories
      const existingOthers = Array.isArray(existing?.products)
        ? existing!.products.filter((p) => canonicalizeCategory(p.category) !== category)
        : [];
      const combinedProducts = [...existingOthers, ...verifiedCategoryProducts];

      const rates: Record<string, number> = {};
      let overallMin = Number.POSITIVE_INFINITY;
      for (const p of combinedProducts) {
        const cat = canonicalizeCategory(p.category);
        if (rates[cat] === undefined || p.minRate < rates[cat]) {
          rates[cat] = p.minRate;
        }
        if (p.minRate < overallMin) overallMin = p.minRate;
      }

      upserts.push({
        id: bankId,
        name: existing?.name || meta?.name || bankId,
        rates,
        products: combinedProducts,
        min_rate: Number.isFinite(overallMin) ? overallMin : existing?.min_rate ?? 24,
        updated_at: dateOnly,
        verified_at: dateTime,
      });

      stepUpdatedBanks += 1;
      stepUpdatedTariffs += verifiedCategoryProducts.length;
    }

    if (upserts.length > 0) {
      await supabaseRequest(supabaseCfg, 'banks?on_conflict=id', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: upserts,
      });
    }

    runningBanksCount += stepUpdatedBanks;
    runningTariffsCount += stepUpdatedTariffs;

    await saveSyncStatus(supabaseCfg, {
      id: 'global',
      status: 'running',
      current_step: step + 1,
      total_steps: totalSteps,
      current_category: step + 1 < totalSteps ? allCategories[step + 1] : null,
      updated_banks_count: runningBanksCount,
      updated_tariffs_count: runningTariffsCount,
      started_at: startedAt,
      updated_at: new Date().toISOString(),
      completed_at: null,
      message: `${category}: ${stepUpdatedBanks} ta bank / ${stepUpdatedTariffs} ta tarif saqlandi (${step + 1}/${totalSteps}).`,
      sources: Array.from(mergedSources.values()).slice(0, 12),
    });

    // Self-chain to the next category before returning so Vercel executes the full pipeline autonomously
    await triggerNextStep(step + 1, configuredSecret);

    res.status(200).json({
      ok: true,
      status: 'chaining',
      step,
      nextStep: step + 1,
      totalSteps,
      category,
      stepUpdatedBanks,
      stepUpdatedTariffs,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Step sync error';
    await saveSyncStatus(supabaseCfg, {
      id: 'global',
      status: 'running',
      current_step: step + 1,
      total_steps: totalSteps,
      current_category: step + 1 < totalSteps ? allCategories[step + 1] : null,
      updated_banks_count: runningBanksCount,
      updated_tariffs_count: runningTariffsCount,
      started_at: startedAt,
      updated_at: new Date().toISOString(),
      completed_at: null,
      message: `${category} bosqichida xatolik (${errMsg.slice(0, 80)}) — keyingi toifaga o‘tilmoqda.`,
      sources: Array.from(mergedSources.values()).slice(0, 12),
    });
    // Still chain to the next step so a single transient failure never stalls the pipeline
    await triggerNextStep(step + 1, configuredSecret);
    res.status(200).json({
      ok: false,
      status: 'chaining_after_error',
      step,
      nextStep: step + 1,
      category,
      error: errMsg,
    });
  }
}
