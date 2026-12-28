// Vercel Serverless Function: Telegram Bot Webhook (/api/bot)
// Handles /start and /start reminders with the app logo and a persistent WebApp launch button.

declare const process: { env: Record<string, string | undefined> };

interface WebhookRequest {
  method?: string;
  body?: unknown;
}

interface WebhookResponse {
  status: (code: number) => WebhookResponse;
  json: (payload: Record<string, unknown>) => void;
}

interface TelegramUpdate {
  message?: {
    chat?: { id?: number | string };
    text?: string;
    from?: { first_name?: string };
  };
}

const APP_URL = 'https://kreditradar-sooty.vercel.app';
const LOGO_URL = `${APP_URL}/assets/aistudio/image_52383250_460af1af.jpg`;

const INLINE_LAUNCH_KEYBOARD = {
  inline_keyboard: [
    [
      {
        text: '📱 ILOVANI OCHISH',
        web_app: { url: APP_URL },
      },
    ],
  ],
};

const PERSISTENT_KEYBOARD = {
  keyboard: [
    [
      {
        text: '🚀 ILOVANI ISHGA TUSHIRISH',
        web_app: { url: APP_URL },
      },
    ],
  ],
  resize_keyboard: true,
  is_persistent: true,
};

function parseUpdate(body: unknown): TelegramUpdate {
  if (!body) return {};
  if (typeof body === 'string') {
    try {
      return JSON.parse(body) as TelegramUpdate;
    } catch {
      return {};
    }
  }
  return typeof body === 'object' ? (body as TelegramUpdate) : {};
}

export default async function handler(req: WebhookRequest, res: WebhookResponse) {
  if (req.method === 'GET') {
    res.status(200).json({ ok: true, service: 'kreditradar-bot-webhook' });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const token =
    process.env.VITE_TELEGRAM_BOT_TOKEN?.trim() || process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  if (!token) {
    res.status(500).json({ ok: false, error: 'Bot token is not configured' });
    return;
  }

  const update = parseUpdate(req.body);
  const message = update.message;
  const chatId = message?.chat?.id;
  const text = (message?.text ?? '').trim();

  if (!chatId) {
    res.status(200).json({ ok: true });
    return;
  }

  const isStart = /^\/start(@[A-Za-z0-9_]+)?(\s|$)/i.test(text);
  const payload = isStart
    ? text.replace(/^\/start(@[A-Za-z0-9_]+)?\s*/i, '').trim().toLowerCase()
    : '';
  const isReminders = payload.startsWith('reminders');
  const firstName = message?.from?.first_name?.trim();
  const greeting = firstName ? `Assalomu alaykum, ${firstName}!` : 'Assalomu alaykum!';

  const caption = isReminders
    ? `${greeting}\n\n✅ Bildirishnomalar muvaffaqiyatli yoqildi! Endi kredit to‘lov kunlari va savollaringiz javobini shu yerda o‘z vaqtida olasiz.\n\nPastdagi tugma orqali KreditRadar ilovasini istalgan vaqtda ochishingiz mumkin 👇`
    : `${greeting}\n\n🧭 KreditRadar — O‘zbekistondagi barcha 35 ta bank kredit stavkalarini taqqoslash, aniq moliyaviy kalkulyatorlar, huquqiy himoya va to‘lov eslatmalari ilovasiga xush kelibsiz!\n\nIlovani ochish uchun pastdagi tugmani bosing 👇`;

  const apiBase = `https://api.telegram.org/bot${encodeURIComponent(token)}`;

  try {
    const photoRes = await fetch(`${apiBase}/sendPhoto`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        photo: LOGO_URL,
        caption,
        reply_markup: INLINE_LAUNCH_KEYBOARD,
      }),
    });

    const photoData = (await photoRes.json().catch(() => ({}))) as { ok?: boolean };
    if (!photoRes.ok || !photoData.ok) {
      await fetch(`${apiBase}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: caption,
          reply_markup: INLINE_LAUNCH_KEYBOARD,
        }),
      });
    }

    // Telegram allows one reply_markup per message, so attach the persistent bottom keyboard separately.
    await fetch(`${apiBase}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: '⚡ Tezkor kirish tugmasi pastda saqlandi.',
        reply_markup: PERSISTENT_KEYBOARD,
      }),
    }).catch(() => {
      // Non-fatal if keyboard follow-up fails
    });
  } catch {
    await fetch(`${apiBase}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: caption,
        reply_markup: INLINE_LAUNCH_KEYBOARD,
      }),
    }).catch(() => {
      // Acknowledge webhook to avoid retry loops
    });
  }

  res.status(200).json({ ok: true });
}
