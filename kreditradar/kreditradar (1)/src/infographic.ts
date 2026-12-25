import type { CbuIndicators } from '../types.ts';

export type ContentPostMode = 'visual' | 'card';
export type InfographicThemeId = 'risk' | 'benefit' | 'law';
export type IllustrationId =
  | 'shieldAlert'
  | 'scales'
  | 'coinsGrowth'
  | 'bankBuilding'
  | 'warningDocument';

/**
 * Strips all Markdown syntax (###, **, *, __, ---, backticks, blockquotes)
 * so AI outputs render as 100% clean plain text ready for Telegram and Himoya.
 */
export function stripMarkdown(raw: string): string {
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

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function truncateToWidth(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 0 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return out ? `${out.trimEnd()}…` : '';
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const paragraphs = text.split('\n').map((p) => p.trim()).filter(Boolean);
  const lines: string[] = [];
  let truncated = false;

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx += 1) {
    const words = paragraphs[pIdx].split(/\s+/);
    let current = '';
    for (let wIdx = 0; wIdx < words.length; wIdx += 1) {
      const word = words[wIdx];
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        if (current) {
          lines.push(current);
          if (lines.length >= maxLines) {
            truncated = true;
            break;
          }
          current =
            ctx.measureText(word).width <= maxWidth ? word : truncateToWidth(ctx, word, maxWidth);
        } else {
          lines.push(truncateToWidth(ctx, word, maxWidth));
          current = '';
          if (lines.length >= maxLines) {
            truncated = true;
            break;
          }
        }
      }
    }
    if (lines.length >= maxLines) {
      if (pIdx < paragraphs.length - 1 || current) truncated = true;
      break;
    }
    if (current) {
      lines.push(current);
      if (lines.length >= maxLines && pIdx < paragraphs.length - 1) {
        truncated = true;
        break;
      }
    }
  }

  const finalLines = lines.slice(0, maxLines).map((line) => truncateToWidth(ctx, line, maxWidth));
  if (truncated && finalLines.length > 0) {
    const lastIdx = finalLines.length - 1;
    const base = finalLines[lastIdx].replace(/…$/, '').replace(/[.!?,;:\s]+$/, '');
    finalLines[lastIdx] = truncateToWidth(ctx, `${base}…`, maxWidth);
  }
  return finalLines;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

interface ThemePalette {
  id: InfographicThemeId;
  bgStops: [string, string, string];
  glowColor: string;
  secondaryGlow: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
  cardBg: string;
  cardBorder: string;
  numBg: string;
  numText: string;
  divider: string;
  metaText: string;
  sourceText: string;
  taglineText: string;
  lineColor: string;
  label: string;
}

const THEMES: Record<InfographicThemeId, ThemePalette> = {
  risk: {
    id: 'risk',
    bgStops: ['#1A060B', '#3B0A14', '#7C1D16'],
    glowColor: 'rgba(245, 158, 11, 0.34)',
    secondaryGlow: 'rgba(239, 68, 68, 0.24)',
    accent: '#F59E0B',
    accentSoft: 'rgba(245, 158, 11, 0.16)',
    accentText: '#FDE68A',
    badgeBg: 'rgba(245, 158, 11, 0.2)',
    badgeBorder: 'rgba(253, 224, 71, 0.5)',
    badgeText: '#FEF08A',
    cardBg: 'rgba(255, 251, 245, 0.97)',
    cardBorder: 'rgba(251, 191, 36, 0.32)',
    numBg: '#7F1D1D',
    numText: '#FEF08A',
    divider: '#D97706',
    metaText: '#FECACA',
    sourceText: '#FDE68A',
    taglineText: '#FCD34D',
    lineColor: 'rgba(253, 224, 71, 0.08)',
    label: 'OGOHLANTIRISH',
  },
  benefit: {
    id: 'benefit',
    bgStops: ['#032018', '#064E3B', '#047857'],
    glowColor: 'rgba(52, 211, 153, 0.32)',
    secondaryGlow: 'rgba(16, 185, 129, 0.22)',
    accent: '#34D399',
    accentSoft: 'rgba(52, 211, 153, 0.18)',
    accentText: '#A7F3D0',
    badgeBg: 'rgba(16, 185, 129, 0.22)',
    badgeBorder: 'rgba(110, 231, 183, 0.5)',
    badgeText: '#A7F3D0',
    cardBg: 'rgba(248, 255, 252, 0.97)',
    cardBorder: 'rgba(52, 211, 153, 0.32)',
    numBg: '#065F46',
    numText: '#A7F3D0',
    divider: '#059669',
    metaText: '#A7F3D0',
    sourceText: '#D1FAE5',
    taglineText: '#6EE7B7',
    lineColor: 'rgba(167, 243, 208, 0.08)',
    label: 'FOYDALI TAVSIYA',
  },
  law: {
    id: 'law',
    bgStops: ['#091020', '#0F172A', '#1E3A8A'],
    glowColor: 'rgba(59, 130, 246, 0.34)',
    secondaryGlow: 'rgba(99, 102, 241, 0.22)',
    accent: '#60A5FA',
    accentSoft: 'rgba(96, 165, 250, 0.16)',
    accentText: '#BFDBFE',
    badgeBg: 'rgba(59, 130, 246, 0.22)',
    badgeBorder: 'rgba(147, 197, 253, 0.5)',
    badgeText: '#BFDBFE',
    cardBg: 'rgba(255, 255, 255, 0.97)',
    cardBorder: 'rgba(147, 197, 253, 0.35)',
    numBg: '#1E3A8A',
    numText: '#DBEAFE',
    divider: '#2563EB',
    metaText: '#BFDBFE',
    sourceText: '#CBD5E1',
    taglineText: '#93C5FD',
    lineColor: 'rgba(255, 255, 255, 0.07)',
    label: 'HUQUQIY TAHLIL',
  },
};

function detectThemeAndIllustration(
  topic: string,
  headline: string,
  body: string,
): { themeId: InfographicThemeId; illustration: IllustrationId } {
  const combined = `${topic} ${headline} ${body}`.toLowerCase();

  const riskScore = (
    combined.match(
      /xavf|firib|aldov|kollektor|jarima|penya|sud|blok|musodara|alkash|spirt|mast|ichkilik|qarz|muammoli|npl|kafil|tuzoq|yashirin|komissiya|sir|taqiq|zarar|inqiroz|xato|aldang|qismat|shartnoma buz|bosh tort/g,
    ) || []
  ).length;

  const benefitScore = (
    combined.match(
      /foyda|tejash|teja|subsidiya|imtiyoz|chegirma|omonat|jamg|depozit|daromad|cashback|keshbek|arzon|qulay|yutuq|foizsiz|reja|byudjet|qaytar|talim|ta'lim|yoshlar|startap|investitsiya|daromad/g,
    ) || []
  ).length;

  const lawScore = (
    combined.match(
      /qonun|kodeks|modda|huquq|lex\.uz|cbu|markaziy bank|farmon|qaror|ariza|shikoyat|rasmiy|litsenziya|konstitutsiya|fuqarolik|iste’molchi|iste'molchi|majburiyat|nizom/g,
    ) || []
  ).length;

  let themeId: InfographicThemeId = 'law';
  if (riskScore > benefitScore && riskScore >= lawScore && riskScore > 0) {
    themeId = 'risk';
  } else if (benefitScore > riskScore && benefitScore >= lawScore && benefitScore > 0) {
    themeId = 'benefit';
  } else if (lawScore > 0) {
    themeId = 'law';
  } else if (riskScore > 0) {
    themeId = 'risk';
  }

  // Pick a topic-matched vector illustration
  let illustration: IllustrationId = 'scales';
  if (/alkash|spirt|mast|shartnoma|tuzoq|yashirin|komissiya|nasiya|hujjat|izoh/.test(combined)) {
    illustration = 'warningDocument';
  } else if (/firib|aldov|kollektor|xavf|kafil|jarima|penya|blok|musodara/.test(combined)) {
    illustration = 'shieldAlert';
  } else if (/foyda|tejash|omonat|jamg|depozit|subsidiya|cashback|keshbek|daromad|byudjet|imtiyoz/.test(combined)) {
    illustration = 'coinsGrowth';
  } else if (/qonun|kodeks|modda|sud|huquq|shikoyat|ariza|lex/.test(combined)) {
    illustration = 'scales';
  } else if (/bank|ipoteka|avtokredit|mikroqarz|kredit|stavka|foiz/.test(combined)) {
    illustration = themeId === 'risk' ? 'shieldAlert' : themeId === 'benefit' ? 'coinsGrowth' : 'bankBuilding';
  } else {
    illustration = themeId === 'risk' ? 'shieldAlert' : themeId === 'benefit' ? 'coinsGrowth' : 'scales';
  }

  return { themeId, illustration };
}

function drawVectorIllustration(
  ctx: CanvasRenderingContext2D,
  kind: IllustrationId,
  cx: number,
  cy: number,
  size: number,
  accent: string,
  accentSoft: string,
  highlight: string,
) {
  ctx.save();
  ctx.translate(cx, cy);
  const s = size / 240;
  ctx.scale(s, s);

  // Outer halo rings
  ctx.strokeStyle = accentSoft;
  ctx.lineWidth = 3;
  for (const r of [112, 134, 154]) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Translucent pedestal circle
  const discGrad = ctx.createRadialGradient(-25, -35, 10, 0, 0, 106);
  discGrad.addColorStop(0, accentSoft);
  discGrad.addColorStop(1, 'rgba(255,255,255,0.04)');
  ctx.fillStyle = discGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 104, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.globalAlpha = 1;

  if (kind === 'shieldAlert') {
    // Bold shield outline
    ctx.beginPath();
    ctx.moveTo(0, -68);
    ctx.lineTo(54, -46);
    ctx.lineTo(54, 6);
    ctx.bezierCurveTo(54, 44, 24, 64, 0, 76);
    ctx.bezierCurveTo(-24, 64, -54, 44, -54, 6);
    ctx.lineTo(-54, -46);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    ctx.strokeStyle = highlight;
    ctx.lineWidth = 7;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Inner exclamation mark
    ctx.strokeStyle = accent;
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -28);
    ctx.lineTo(0, 16);
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(0, 38, 7.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'scales') {
    // Pillar & base
    ctx.strokeStyle = highlight;
    ctx.fillStyle = highlight;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -56);
    ctx.lineTo(0, 56);
    ctx.stroke();
    drawRoundedRect(ctx, -40, 54, 80, 12, 6);
    ctx.fill();

    // Crossbar
    ctx.strokeStyle = accent;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-64, -38);
    ctx.lineTo(64, -38);
    ctx.stroke();

    // Center pivot ring
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(0, -38, 9, 0, Math.PI * 2);
    ctx.fill();

    // Left & right pans
    ctx.strokeStyle = highlight;
    ctx.lineWidth = 4;
    for (const side of [-1, 1]) {
      const px = side * 56;
      const py = side === -1 ? 14 : 2;
      ctx.beginPath();
      ctx.moveTo(px, -38);
      ctx.lineTo(px - 22, py);
      ctx.moveTo(px, -38);
      ctx.lineTo(px + 22, py);
      ctx.stroke();

      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(px, py, 24, 0, Math.PI, false);
      ctx.closePath();
      ctx.fill();
    }
  } else if (kind === 'coinsGrowth') {
    // Ascending bars
    const bars = [
      { x: -58, h: 36 },
      { x: -24, h: 58 },
      { x: 10, h: 80 },
      { x: 44, h: 104 },
    ];
    bars.forEach((b, i) => {
      drawRoundedRect(ctx, b.x, 58 - b.h, 24, b.h, 7);
      ctx.fillStyle = i === 3 ? highlight : accent;
      ctx.globalAlpha = 0.55 + i * 0.15;
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    // Upward trend arrow
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-56, -4);
    ctx.lineTo(-10, -30);
    ctx.lineTo(18, -14);
    ctx.lineTo(54, -56);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(32, -56);
    ctx.lineTo(56, -58);
    ctx.lineTo(54, -34);
    ctx.stroke();

    // Accent coin circle top-left
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(-40, -44, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  } else if (kind === 'bankBuilding') {
    // Triangular pediment
    ctx.beginPath();
    ctx.moveTo(0, -64);
    ctx.lineTo(68, -24);
    ctx.lineTo(-68, -24);
    ctx.closePath();
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.strokeStyle = highlight;
    ctx.lineWidth = 4;
    ctx.stroke();

    // Columns
    ctx.fillStyle = highlight;
    for (const cxPos of [-46, -16, 16, 46]) {
      drawRoundedRect(ctx, cxPos - 8, -14, 16, 56, 4);
      ctx.fill();
    }

    // Steps
    drawRoundedRect(ctx, -64, 44, 128, 12, 4);
    ctx.fillStyle = accent;
    ctx.fill();
    drawRoundedRect(ctx, -74, 58, 148, 12, 4);
    ctx.fillStyle = highlight;
    ctx.fill();
  } else {
    // warningDocument — contract card with seal & caution badge
    drawRoundedRect(ctx, -50, -62, 92, 122, 12);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fill();
    ctx.strokeStyle = highlight;
    ctx.lineWidth = 5;
    ctx.stroke();

    // Document lines
    ctx.strokeStyle = highlight;
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i += 1) {
      const ly = -34 + i * 18;
      ctx.beginPath();
      ctx.moveTo(-30, ly);
      ctx.lineTo(i === 3 ? 6 : 22, ly);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Corner warning circle badge
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(36, 40, 29, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.strokeStyle = '#1A060B';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(36, 25);
    ctx.lineTo(36, 42);
    ctx.stroke();
    ctx.fillStyle = '#1A060B';
    ctx.beginPath();
    ctx.arc(36, 53, 3.8, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function deriveKeyPoints(headline: string, bodyText: string, explicitPoints?: string[]): string[] {
  const cleanedExplicit = (explicitPoints || [])
    .map((p) => stripMarkdown(p).replace(/^[•\-*\d.)\s]+/, '').trim())
    .filter((p) => p.length > 6);
  if (cleanedExplicit.length >= 3) {
    return cleanedExplicit.slice(0, 3);
  }

  const cleanBody = stripMarkdown(bodyText)
    .replace(/shaxsiy hisob-kitob uchun.*$/i, '')
    .replace(/manba\s*:.*$/im, '')
    .trim();

  const sentences = cleanBody
    .split(/[\n]+|(?<=[.!?])\s+/)
    .map((s) => s.replace(/^[•\-*\d.)\s]+/, '').trim())
    .filter((s) => s.length >= 18 && s !== stripMarkdown(headline).trim());

  const picked: string[] = [...cleanedExplicit];
  for (const s of sentences) {
    if (picked.length >= 3) break;
    if (!picked.includes(s)) picked.push(s.slice(0, 120));
  }

  while (picked.length < 3) {
    picked.push(
      picked.length === 0
        ? 'Har qanday shartnomani imzolashdan oldin to‘liq qiymat (EFO) va jarimalarni tekshiring.'
        : picked.length === 1
          ? 'Yozma talab va rasmiy bank hujjatlarini saqlab qo‘yish huquqingizni himoya qiladi.'
          : 'Shaxsiy hisob-kitob va tekshiruv uchun KreditRadar ilovasidan bepul foydalaning.',
    );
  }

  return picked.slice(0, 3);
}

export interface InfographicOptions {
  brandName: string;
  logoUrl: string;
  channelUsername: string;
  badgeLabel: string;
  headline: string;
  bodyText: string;
  sourceDate: string;
  sourceLabel?: string;
  topic?: string;
  mode?: ContentPostMode;
  summaryText?: string;
  points?: string[];
  indicators: CbuIndicators;
}

export interface InfographicResult {
  dataUrl: string;
  themeId: InfographicThemeId;
  illustration: IllustrationId;
}

/**
 * Generates a unique 1200x800 magazine-grade branded PNG card for AI Marketolog.
 * - mode === 'visual': Intriguing headline + large vector illustration (short analysis goes in caption).
 * - mode === 'card': All key info + 3 styled points drawn inside the card (caption stays 1 line + source).
 */
export async function generateBrandInfographicDetailed(
  opts: InfographicOptions,
): Promise<InfographicResult> {
  const width = 1200;
  const height = 800;
  const mode: ContentPostMode = opts.mode || 'visual';
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: '', themeId: 'law', illustration: 'scales' };
  }

  const { themeId, illustration } = detectThemeAndIllustration(
    opts.topic || '',
    opts.headline,
    opts.bodyText,
  );
  const theme = THEMES[themeId];
  const seed = hashSeed(`${opts.topic || ''}|${opts.headline}`);

  // Dynamic themed gradient background
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, theme.bgStops[0]);
  bgGrad.addColorStop(0.55, theme.bgStops[1]);
  bgGrad.addColorStop(1, theme.bgStops[2]);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Primary & secondary radial glows shifted subtly by seed
  const glowX = 960 + ((seed % 160) - 80);
  const glowY = 200 + ((seed % 120) - 60);
  const glow = ctx.createRadialGradient(glowX, glowY, 30, glowX, glowY, 520);
  glow.addColorStop(0, theme.glowColor);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  const glow2 = ctx.createRadialGradient(140, 700, 20, 140, 700, 380);
  glow2.addColorStop(0, theme.secondaryGlow);
  glow2.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, width, height);

  // Subtle geometric editorial grid / radar rings
  ctx.save();
  ctx.strokeStyle = theme.lineColor;
  ctx.lineWidth = 2;
  const ringCx = mode === 'visual' ? 915 : 1060;
  const ringCy = mode === 'visual' ? 400 : 120;
  for (const radius of [140, 220, 300, 390]) {
    ctx.beginPath();
    ctx.arc(ringCx, ringCy, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.lineWidth = 1;
  ctx.strokeStyle = theme.lineColor;
  for (let gx = 80; gx < width; gx += 120) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, height);
    ctx.stroke();
  }
  ctx.restore();

  // Brand header (top-left)
  const logoImg = await loadImage(opts.logoUrl);
  drawRoundedRect(ctx, 64, 48, 66, 66, 17);
  ctx.save();
  ctx.clip();
  if (logoImg) {
    ctx.drawImage(logoImg, 54, 38, 86, 86);
  } else {
    ctx.fillStyle = theme.accent;
    ctx.fillRect(64, 48, 66, 66);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 26px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('KR', 97, 81);
  }
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 28px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(opts.brandName, 148, 79);

  ctx.fillStyle = theme.metaText;
  ctx.font = '500 17px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(opts.channelUsername || '@kreditradar', 148, 106);

  // Top-right badge pill
  ctx.font = '700 16px "Plus Jakarta Sans", sans-serif';
  const badgeText = `${theme.label} · ${opts.badgeLabel.toUpperCase()}`;
  const badgeW = Math.min(420, ctx.measureText(badgeText).width + 44);
  drawRoundedRect(ctx, width - 64 - badgeW, 58, badgeW, 44, 22);
  ctx.fillStyle = theme.badgeBg;
  ctx.fill();
  ctx.strokeStyle = theme.badgeBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = theme.badgeText;
  ctx.textAlign = 'center';
  ctx.fillText(truncateToWidth(ctx, badgeText, badgeW - 24), width - 64 - badgeW / 2, 86);

  const cleanTitle = stripMarkdown(opts.headline).slice(0, 120);

  if (mode === 'visual') {
    // --- MODE 1: VIZUAL POST (ONLY intriguing headline + large vector illustration) ---
    ctx.textAlign = 'left';

    // Thin vertical accent rule next to editorial headline
    drawRoundedRect(ctx, 64, 206, 8, 250, 4);
    ctx.fillStyle = theme.accent;
    ctx.fill();

    // Small section tag
    ctx.fillStyle = theme.accentText;
    ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('MUHIM SAVOL VA TAHLIL', 94, 232);

    // Big intriguing headline (max 4 lines, left column)
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 54px "Plus Jakarta Sans", sans-serif';
    const headlineLines = wrapLines(ctx, cleanTitle, 610, 4);
    let hy = 304;
    for (const line of headlineLines) {
      ctx.fillText(line, 94, hy);
      hy += 66;
    }

    // Subtle bottom prompt pill pointing down to caption
    const pillY = Math.max(hy + 22, 540);
    drawRoundedRect(ctx, 94, pillY, 390, 52, 26);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Batafsil tahlil — post ostida ↓', 124, pillY + 33);

    // Large custom vector illustration on the right
    drawVectorIllustration(
      ctx,
      illustration,
      925,
      406,
      340,
      theme.accent,
      theme.accentSoft,
      theme.accentText,
    );
  } else {
    // --- MODE 2: TAYYOR KARTOCHKA (Full magazine card with headline + lead + 3 styled points) ---
    drawRoundedRect(ctx, 64, 140, width - 128, 566, 28);
    ctx.fillStyle = theme.cardBg;
    ctx.fill();
    ctx.strokeStyle = theme.cardBorder;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Accent top stripe across card
    ctx.save();
    drawRoundedRect(ctx, 64, 140, width - 128, 12, 6);
    ctx.clip();
    ctx.fillStyle = theme.divider;
    ctx.fillRect(64, 140, width - 128, 12);
    ctx.restore();

    // Small decorative illustration inside card top-right corner
    ctx.save();
    drawRoundedRect(ctx, width - 252, 174, 152, 152, 24);
    ctx.fillStyle = theme.numBg;
    ctx.fill();
    drawVectorIllustration(
      ctx,
      illustration,
      width - 176,
      250,
      128,
      theme.accent,
      'rgba(255,255,255,0.12)',
      '#FFFFFF',
    );
    ctx.restore();

    // Magazine headline (left of illustration)
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0F172A';
    ctx.font = '800 38px "Plus Jakarta Sans", sans-serif';
    const titleLines = wrapLines(ctx, cleanTitle, width - 392, 2);
    let y = 216;
    for (const line of titleLines) {
      ctx.fillText(line, 104, y);
      y += 46;
    }

    // 1-2 line summary lead
    const leadSource = stripMarkdown(opts.summaryText || opts.bodyText);
    const leadLines = wrapLines(ctx, leadSource, width - 392, 2);
    ctx.fillStyle = '#475569';
    ctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
    let ly = y + 8;
    for (const line of leadLines) {
      ctx.fillText(line, 104, ly);
      ly += 30;
    }

    // Divider line
    const divY = 348;
    drawRoundedRect(ctx, 104, divY, width - 208, 2, 1);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.1)';
    ctx.fill();

    // 3 Styled key points (01, 02, 03)
    const keyPoints = deriveKeyPoints(opts.headline, opts.bodyText, opts.points);
    const rowStartY = 372;
    const rowH = 92;
    const rowGap = 14;

    keyPoints.forEach((pt, idx) => {
      const ry = rowStartY + idx * (rowH + rowGap);
      drawRoundedRect(ctx, 104, ry, width - 208, rowH, 18);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.08)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Numbered badge
      drawRoundedRect(ctx, 122, ry + 18, 56, 56, 14);
      ctx.fillStyle = theme.numBg;
      ctx.fill();

      ctx.fillStyle = theme.numText;
      ctx.font = '800 24px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`0${idx + 1}`, 150, ry + 46);

      // Point text (max 2 clean wrapped lines, zero clipping)
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#0F172A';
      ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
      const pLines = wrapLines(ctx, pt, width - 320, 2);
      if (pLines.length === 1) {
        ctx.fillText(pLines[0], 198, ry + 54);
      } else {
        ctx.fillText(pLines[0], 198, ry + 39);
        ctx.fillText(pLines[1], 198, ry + 68);
      }
    });
  }

  // Footer exact post source (bottom-left) and brand tagline (bottom-right)
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = theme.sourceText;
  ctx.font = '500 18px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'left';
  const rawSource = opts.sourceLabel?.trim();
  const footerSource = rawSource
    ? `${rawSource.startsWith('Manba') ? rawSource : `Manba: ${rawSource}`} · ${opts.sourceDate}`
    : `Manba: Lex.uz · CBU.uz · ${opts.sourceDate}`;
  ctx.fillText(truncateToWidth(ctx, footerSource, width - 400), 64, 758);

  ctx.fillStyle = theme.taglineText;
  ctx.font = '700 19px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('Bepul moliyaviy tahlil', width - 64, 758);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    themeId,
    illustration,
  };
}

/**
 * Convenience wrapper returning only the PNG data URL.
 */
export async function generateBrandInfographic(opts: InfographicOptions): Promise<string> {
  const result = await generateBrandInfographicDetailed(opts);
  return result.dataUrl;
}
