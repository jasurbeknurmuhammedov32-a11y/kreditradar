import type { CbuIndicators } from '../types.ts';

export type ContentPostMode = 'visual' | 'card';
export type InfographicThemeId = 'emerald' | 'navy' | 'amber' | 'crimson' | 'purple';
export type LayoutVariantId = 'split' | 'editorial' | 'spotlight';
export type IllustrationId =
  | 'shieldAlert'
  | 'scales'
  | 'coinsGrowth'
  | 'bankBuilding'
  | 'warningDocument'
  | 'qaBubble'
  | 'calculatorBars';

/**
 * Strips all Markdown syntax (###, **, *, __, ---, backticks, blockquotes)
 * so AI outputs render as 100% clean plain text ready for Telegram and Himoya.
 */
/**
 * Fixes common Uzbek Latin spelling mistakes so posters and Telegram posts stay error-free.
 */
export function fixUzbekOrthography(raw: string): string {
  if (!raw) return '';
  const matchCase = (source: string, replacement: string): string => {
    if (source === source.toUpperCase() && source.length > 1) return replacement.toUpperCase();
    if (source[0] && source[0] === source[0].toUpperCase()) {
      return replacement[0].toUpperCase() + replacement.slice(1);
    }
    return replacement;
  };

  const rules: Array<[RegExp, string]> = [
    [/\bqillish(ni|ga|da|dan|i|ingiz)?\b/gi, 'qilish'],
    [/\bmollyaviy\b/gi, 'moliyaviy'],
    [/\bmolliaviy\b/gi, 'moliyaviy'],
    [/\bmoliaviy\b/gi, 'moliyaviy'],
    [/\bto['‘’`]?lasnga\b/gi, 'to‘lashga'],
    [/\bto['‘’`]?lasn\b/gi, 'to‘lash'],
    [/\bfribgar(lar|lik|lardan|larga|ni|ning|ga|da)?\b/gi, 'firibgar'],
    [/\bkredid(lar|ni|ga|da|dan|ning|i)?\b/gi, 'kredit'],
    [/\bbanq(lar|ni|ga|da|dan|ning|i)?\b/gi, 'bank'],
    [/\btalim\b/gi, 'ta’lim'],
    [/\bmaslaxat(lar|i)?\b/gi, 'maslahat'],
    [/\bshartnoma\s+shartoma\b/gi, 'shartnoma'],
    [/\bxavfsizlig\b/gi, 'xavfsizlik'],
    [/\bqonuniy\s+qonuniy\b/gi, 'qonuniy'],
    [/\bfoizsız\b/gi, 'foizsiz'],
  ];

  let out = raw;
  for (const [pattern, base] of rules) {
    out = out.replace(pattern, (matched, suffix?: string) => {
      const full = typeof suffix === 'string' && suffix ? `${base}${suffix}` : base;
      return matchCase(matched, full);
    });
  }
  return out;
}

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

/**
 * Wraps text strictly WITHOUT cutting off with ellipsis by shrinking font size down to minSize.
 */
function wrapLinesStrict(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const paragraphs = text.split('\n').map((p) => p.trim()).filter(Boolean);
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function fitWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
  startSize: number,
  minSize: number,
  fontWeight: number | string,
  fontFamily: string,
  lineHeightRatio = 1.24,
): { lines: string[]; fontSize: number; lineHeight: number } {
  const clean = text.replace(/\s+/g, ' ').trim();
  for (let size = startSize; size >= minSize; size -= 1) {
    ctx.font = `${fontWeight} ${size}px ${fontFamily}`;
    const lines = wrapLinesStrict(ctx, clean, maxWidth);
    const allFitWidth = lines.every((l) => ctx.measureText(l).width <= maxWidth + 0.5);
    if (lines.length <= maxLines && allFitWidth) {
      return {
        lines,
        fontSize: size,
        lineHeight: Math.round(size * lineHeightRatio),
      };
    }
  }
  ctx.font = `${fontWeight} ${minSize}px ${fontFamily}`;
  const fallback = wrapLinesStrict(ctx, clean, maxWidth);
  return {
    lines: fallback.slice(0, maxLines),
    fontSize: minSize,
    lineHeight: Math.round(minSize * lineHeightRatio),
  };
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
  crimson: {
    id: 'crimson',
    bgStops: ['#1A060B', '#450A14', '#881337'],
    glowColor: 'rgba(251, 146, 60, 0.34)',
    secondaryGlow: 'rgba(239, 68, 68, 0.28)',
    accent: '#FB923C',
    accentSoft: 'rgba(251, 146, 60, 0.18)',
    accentText: '#FED7AA',
    badgeBg: 'rgba(249, 115, 22, 0.22)',
    badgeBorder: 'rgba(253, 186, 116, 0.5)',
    badgeText: '#FFEDD5',
    cardBg: 'rgba(255, 251, 247, 0.97)',
    cardBorder: 'rgba(251, 146, 60, 0.34)',
    numBg: '#881337',
    numText: '#FED7AA',
    divider: '#EA580C',
    metaText: '#FECDD3',
    sourceText: '#FED7AA',
    taglineText: '#FDBA74',
    lineColor: 'rgba(254, 215, 170, 0.08)',
    label: 'MOLIYAVIY XAVFSIZLIK',
  },
  emerald: {
    id: 'emerald',
    bgStops: ['#022017', '#064E3B', '#047857'],
    glowColor: 'rgba(52, 211, 153, 0.34)',
    secondaryGlow: 'rgba(16, 185, 129, 0.24)',
    accent: '#34D399',
    accentSoft: 'rgba(52, 211, 153, 0.18)',
    accentText: '#A7F3D0',
    badgeBg: 'rgba(16, 185, 129, 0.22)',
    badgeBorder: 'rgba(110, 231, 183, 0.5)',
    badgeText: '#D1FAE5',
    cardBg: 'rgba(246, 255, 251, 0.97)',
    cardBorder: 'rgba(52, 211, 153, 0.32)',
    numBg: '#065F46',
    numText: '#A7F3D0',
    divider: '#059669',
    metaText: '#A7F3D0',
    sourceText: '#D1FAE5',
    taglineText: '#6EE7B7',
    lineColor: 'rgba(167, 243, 208, 0.08)',
    label: 'KREDIT MASLAHATI',
  },
  navy: {
    id: 'navy',
    bgStops: ['#081020', '#0F172A', '#1E3A8A'],
    glowColor: 'rgba(59, 130, 246, 0.34)',
    secondaryGlow: 'rgba(14, 165, 233, 0.22)',
    accent: '#60A5FA',
    accentSoft: 'rgba(96, 165, 250, 0.16)',
    accentText: '#BFDBFE',
    badgeBg: 'rgba(59, 130, 246, 0.22)',
    badgeBorder: 'rgba(147, 197, 253, 0.5)',
    badgeText: '#DBEAFE',
    cardBg: 'rgba(255, 255, 255, 0.97)',
    cardBorder: 'rgba(147, 197, 253, 0.35)',
    numBg: '#1E3A8A',
    numText: '#DBEAFE',
    divider: '#2563EB',
    metaText: '#BFDBFE',
    sourceText: '#CBD5E1',
    taglineText: '#93C5FD',
    lineColor: 'rgba(255, 255, 255, 0.07)',
    label: 'HUQUQIY HIMOYA',
  },
  amber: {
    id: 'amber',
    bgStops: ['#1C1104', '#452006', '#92400E'],
    glowColor: 'rgba(251, 191, 36, 0.36)',
    secondaryGlow: 'rgba(245, 158, 11, 0.22)',
    accent: '#FBBF24',
    accentSoft: 'rgba(251, 191, 36, 0.18)',
    accentText: '#FEF08A',
    badgeBg: 'rgba(245, 158, 11, 0.24)',
    badgeBorder: 'rgba(253, 224, 71, 0.52)',
    badgeText: '#FEF9C3',
    cardBg: 'rgba(255, 253, 245, 0.97)',
    cardBorder: 'rgba(245, 158, 11, 0.34)',
    numBg: '#92400E',
    numText: '#FEF08A',
    divider: '#D97706',
    metaText: '#FDE68A',
    sourceText: '#FEF08A',
    taglineText: '#FCD34D',
    lineColor: 'rgba(253, 224, 71, 0.08)',
    label: 'SAVOL VA JAVOB',
  },
  purple: {
    id: 'purple',
    bgStops: ['#140826', '#2E1065', '#5B21B6'],
    glowColor: 'rgba(167, 139, 250, 0.36)',
    secondaryGlow: 'rgba(192, 132, 252, 0.24)',
    accent: '#C084FC',
    accentSoft: 'rgba(192, 132, 252, 0.18)',
    accentText: '#E9D5FF',
    badgeBg: 'rgba(168, 85, 247, 0.24)',
    badgeBorder: 'rgba(216, 180, 254, 0.52)',
    badgeText: '#F3E8FF',
    cardBg: 'rgba(252, 250, 255, 0.97)',
    cardBorder: 'rgba(192, 132, 252, 0.34)',
    numBg: '#4C1D95',
    numText: '#E9D5FF',
    divider: '#7C3AED',
    metaText: '#DDD6FE',
    sourceText: '#E9D5FF',
    taglineText: '#C4B5FD',
    lineColor: 'rgba(233, 213, 255, 0.08)',
    label: 'MOLIYAVIY TAHLIL',
  },
};

function detectDesignSpec(
  styleLabel: string,
  topic: string,
  headline: string,
  body: string,
): { themeId: InfographicThemeId; illustration: IllustrationId; layout: LayoutVariantId } {
  const styleLower = styleLabel.toLowerCase();
  const combined = `${topic} ${headline} ${body}`.toLowerCase();
  const seed = hashSeed(`${styleLabel}|${topic}|${headline}`);

  // 1) Determine palette using BOTH selected style and topic keywords
  const riskScore = (
    combined.match(
      /xavf|firib|aldov|kollektor|jarima|penya|sud|blok|musodara|alkash|spirt|mast|ichkilik|muammoli|npl|kafil|tuzoq|yashirin|komissiya|taqiq|zarar|inqiroz|xato|aldang/g,
    ) || []
  ).length;
  const benefitScore = (
    combined.match(
      /foyda|tejash|teja|subsidiya|imtiyoz|chegirma|omonat|jamg|depozit|daromad|cashback|keshbek|arzon|qulay|yutuq|foizsiz|reja|byudjet|qaytar|ta'lim|talim|yoshlar/g,
    ) || []
  ).length;
  const qaScore = (styleLower.includes('savol') || styleLower.includes('q&a') ? 4 : 0) +
    (headline.includes('?') ? 1 : 0);

  let themeId: InfographicThemeId = 'navy';
  if (styleLower.includes('statistika') || styleLower.includes('afsona')) {
    themeId = 'purple';
  } else if (styleLower.includes('savol') || styleLower.includes('q&a')) {
    themeId = 'amber';
  } else if (styleLower.includes('og‘riq') || styleLower.includes("og'riq") || riskScore >= 2) {
    themeId = 'crimson';
  } else if (styleLower.includes('chek-list') || benefitScore >= 2) {
    themeId = 'emerald';
  } else if (riskScore > benefitScore && riskScore > 0) {
    themeId = 'crimson';
  } else if (benefitScore > riskScore && benefitScore > 0) {
    themeId = 'emerald';
  } else if (qaScore >= 3) {
    themeId = 'amber';
  } else {
    const cycle: InfographicThemeId[] = ['navy', 'emerald', 'purple', 'amber', 'crimson'];
    themeId = cycle[seed % cycle.length];
  }

  // 2) Pick topic/style-matched vector illustration
  let illustration: IllustrationId = 'scales';
  if (styleLower.includes('savol') || styleLower.includes('q&a')) {
    illustration = 'qaBubble';
  } else if (styleLower.includes('statistika') || /foiz|hisob|kalkul|raqam|mln|trln/.test(combined)) {
    illustration = themeId === 'emerald' ? 'coinsGrowth' : 'calculatorBars';
  } else if (/shartnoma|tuzoq|yashirin|komissiya|nasiya|hujjat|alkash|spirt/.test(combined)) {
    illustration = 'warningDocument';
  } else if (/firib|aldov|kollektor|xavf|kafil|jarima|penya|blok|musodara/.test(combined)) {
    illustration = 'shieldAlert';
  } else if (/foyda|tejash|omonat|jamg|depozit|subsidiya|cashback|daromad|byudjet/.test(combined)) {
    illustration = 'coinsGrowth';
  } else if (/qonun|kodeks|modda|sud|huquq|shikoyat|ariza|lex/.test(combined)) {
    illustration = 'scales';
  } else if (/bank|ipoteka|avtokredit|mikroqarz|kredit|stavka/.test(combined)) {
    illustration = 'bankBuilding';
  }

  // 3) Rotate visual layout composition so cards never look identical
  const layouts: LayoutVariantId[] = ['split', 'editorial', 'spotlight'];
  const layout = layouts[seed % layouts.length];

  return { themeId, illustration, layout };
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
  } else if (kind === 'qaBubble') {
    // Primary speech bubble
    drawRoundedRect(ctx, -64, -56, 108, 82, 22);
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fill();
    ctx.strokeStyle = highlight;
    ctx.lineWidth = 5;
    ctx.stroke();

    // Big question mark inside
    ctx.fillStyle = accent;
    ctx.font = '800 58px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', -10, -14);

    // Reply bubble bottom-right
    drawRoundedRect(ctx, -18, 8, 84, 58, 18);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Checkmark inside reply bubble
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(6, 37);
    ctx.lineTo(20, 50);
    ctx.lineTo(44, 24);
    ctx.stroke();
  } else if (kind === 'calculatorBars') {
    drawRoundedRect(ctx, -56, -64, 112, 128, 16);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fill();
    ctx.strokeStyle = highlight;
    ctx.lineWidth = 5;
    ctx.stroke();

    // Screen
    drawRoundedRect(ctx, -40, -48, 80, 32, 8);
    ctx.fillStyle = accent;
    ctx.fill();

    // Keys grid
    ctx.fillStyle = highlight;
    for (let r = 0; r < 3; r += 1) {
      for (let c = 0; c < 3; c += 1) {
        drawRoundedRect(ctx, -38 + c * 28, -2 + r * 20, 20, 13, 4);
        ctx.fill();
      }
    }
  } else if (kind === 'scales') {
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

    ctx.strokeStyle = accent;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-64, -38);
    ctx.lineTo(64, -38);
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(0, -38, 9, 0, Math.PI * 2);
    ctx.fill();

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

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(-40, -44, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  } else if (kind === 'bankBuilding') {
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

    ctx.fillStyle = highlight;
    for (const cxPos of [-46, -16, 16, 46]) {
      drawRoundedRect(ctx, cxPos - 8, -14, 16, 56, 4);
      ctx.fill();
    }

    drawRoundedRect(ctx, -64, 44, 128, 12, 4);
    ctx.fillStyle = accent;
    ctx.fill();
    drawRoundedRect(ctx, -74, 58, 148, 12, 4);
    ctx.fillStyle = highlight;
    ctx.fill();
  } else {
    drawRoundedRect(ctx, -50, -62, 92, 122, 12);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fill();
    ctx.strokeStyle = highlight;
    ctx.lineWidth = 5;
    ctx.stroke();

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
  const normText = (s: string) =>
    stripMarkdown(s)
      .toLowerCase()
      .replace(/^(savol|javob|❓\s*savol|✅\s*javob)\s*:\s*/i, '')
      .replace(/[^a-z0-9o‘g‘а-яё]/gi, '');
  const normHead = normText(headline);
  const isDuplicateOfHeadline = (candidate: string) => {
    const nc = normText(candidate);
    if (!nc || !normHead) return false;
    return nc === normHead || (nc.length > 14 && (normHead.includes(nc) || nc.includes(normHead)));
  };

  const cleanedExplicit = (explicitPoints || [])
    .map((p) =>
      stripMarkdown(p)
        .replace(/^[•\-*\d.)\s]+/, '')
        .replace(/^(savol|❓\s*savol)\s*:\s*/i, '')
        .trim(),
    )
    .filter((p) => p.length > 6 && !isDuplicateOfHeadline(p));
  if (cleanedExplicit.length >= 3) {
    return cleanedExplicit.slice(0, 3);
  }

  const cleanBody = stripMarkdown(bodyText)
    .replace(/shaxsiy hisob-kitob uchun.*$/i, '')
    .replace(/manba\s*:.*$/im, '')
    .trim();

  const sentences = cleanBody
    .split(/[\n]+|(?<=[.!?])\s+/)
    .map((s) =>
      s
        .replace(/^[•\-*\d.)\s]+/, '')
        .replace(/^(savol|javob|❓\s*savol|✅\s*javob)\s*:\s*/i, '')
        .trim(),
    )
    .filter((s) => s.length >= 16 && !isDuplicateOfHeadline(s));

  const picked: string[] = [...cleanedExplicit];
  for (const s of sentences) {
    if (picked.length >= 3) break;
    const ns = normText(s);
    if (!picked.some((existing) => normText(existing) === ns)) {
      picked.push(s);
    }
  }

  while (picked.length < 3) {
    picked.push(
      picked.length === 0
        ? 'Har qanday shartnomani imzolashdan oldin rasmiy shartlarni va majburiyatlarni tekshiring.'
        : picked.length === 1
          ? 'Yozma talab va rasmiy hujjatlarni saqlab qo‘yish huquqingizni himoya qiladi.'
          : 'Shaxsiy tekshiruv va yordam uchun KreditRadar ilovasidan bepul foydalaning.',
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
  layout: LayoutVariantId;
}

/**
 * Generates a unique 1200x800 magazine-grade branded PNG card for AI Marketolog.
 * Varies palette (5 themes), layout composition (3 layouts), and vector icons per style & topic.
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
    return { dataUrl: '', themeId: 'navy', illustration: 'scales', layout: 'split' };
  }

  const { themeId, illustration, layout } = detectDesignSpec(
    opts.badgeLabel || '',
    opts.topic || '',
    opts.headline,
    opts.bodyText,
  );
  const theme = THEMES[themeId];
  const seed = hashSeed(`${opts.badgeLabel}|${opts.topic || ''}|${opts.headline}`);

  // Dynamic gradient angle shifted by layout
  const bgGrad =
    layout === 'editorial'
      ? ctx.createLinearGradient(0, height, width, 0)
      : layout === 'spotlight'
        ? ctx.createLinearGradient(width / 2, 0, width / 2, height)
        : ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, theme.bgStops[0]);
  bgGrad.addColorStop(0.55, theme.bgStops[1]);
  bgGrad.addColorStop(1, theme.bgStops[2]);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Primary & secondary radial glows
  const glowX = layout === 'editorial' ? 280 : layout === 'spotlight' ? 600 : 940;
  const glowY = layout === 'spotlight' ? 300 : 220 + ((seed % 100) - 50);
  const glow = ctx.createRadialGradient(glowX, glowY, 30, glowX, glowY, 540);
  glow.addColorStop(0, theme.glowColor);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  const glow2 = ctx.createRadialGradient(width - glowX, 680, 20, width - glowX, 680, 420);
  glow2.addColorStop(0, theme.secondaryGlow);
  glow2.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, width, height);

  // Decorative background pattern varies by layout
  ctx.save();
  ctx.strokeStyle = theme.lineColor;
  if (layout === 'editorial') {
    // Diagonal sleek stripes
    ctx.lineWidth = 2;
    for (let i = -height; i < width + height; i += 88) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i - 220, height);
      ctx.stroke();
    }
  } else if (layout === 'spotlight') {
    // Subtle dot matrix
    ctx.fillStyle = theme.lineColor;
    for (let gx = 48; gx < width; gx += 64) {
      for (let gy = 48; gy < height; gy += 64) {
        ctx.beginPath();
        ctx.arc(gx, gy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    // Concentric radar rings + light grid
    ctx.lineWidth = 2;
    const ringCx = mode === 'visual' ? 915 : 1060;
    const ringCy = mode === 'visual' ? 400 : 120;
    for (const radius of [140, 220, 300, 390]) {
      ctx.beginPath();
      ctx.arc(ringCx, ringCy, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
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
  ctx.fillText(opts.channelUsername || '@kredit_radar', 148, 106);

  // Top-right editorial badge (clean single label, no internal style tags)
  ctx.font = '700 16px "Plus Jakarta Sans", sans-serif';
  const badgeText = theme.label;
  const badgeW = Math.min(360, ctx.measureText(badgeText).width + 44);
  drawRoundedRect(ctx, width - 64 - badgeW, 58, badgeW, 44, 22);
  ctx.fillStyle = theme.badgeBg;
  ctx.fill();
  ctx.strokeStyle = theme.badgeBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = theme.badgeText;
  ctx.textAlign = 'center';
  ctx.fillText(truncateToWidth(ctx, badgeText, badgeW - 24), width - 64 - badgeW / 2, 86);

  const cleanTitle = fixUzbekOrthography(stripMarkdown(opts.headline)).trim();

  if (mode === 'visual') {
    if (layout === 'editorial') {
      // Illustration on LEFT, bold editorial headline on RIGHT
      drawVectorIllustration(
        ctx,
        illustration,
        265,
        410,
        320,
        theme.accent,
        theme.accentSoft,
        theme.accentText,
      );

      ctx.textAlign = 'left';
      ctx.fillStyle = theme.accentText;
      ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('MUHIM TAHLIL', 490, 232);

      drawRoundedRect(ctx, 490, 250, 96, 6, 3);
      ctx.fillStyle = theme.accent;
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      const fittedHeadline = fitWrappedText(
        ctx,
        cleanTitle,
        640,
        4,
        50,
        28,
        800,
        '"Plus Jakarta Sans", sans-serif',
        1.2,
      );
      ctx.font = `800 ${fittedHeadline.fontSize}px "Plus Jakarta Sans", sans-serif`;
      let hy = 318;
      for (const line of fittedHeadline.lines) {
        ctx.fillText(line, 490, hy);
        hy += fittedHeadline.lineHeight;
      }

      const pillY = Math.min(Math.max(hy + 22, 540), 638);
      drawRoundedRect(ctx, 490, pillY, 390, 52, 26);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Batafsil tahlil — post ostida ↓', 520, pillY + 33);
    } else if (layout === 'spotlight') {
      // Centered spotlight emblem + bold centered headline below
      drawVectorIllustration(
        ctx,
        illustration,
        width / 2,
        270,
        215,
        theme.accent,
        theme.accentSoft,
        theme.accentText,
      );

      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFFFF';
      const fittedHeadline = fitWrappedText(
        ctx,
        cleanTitle,
        width - 180,
        3,
        48,
        28,
        800,
        '"Plus Jakarta Sans", sans-serif',
        1.22,
      );
      ctx.font = `800 ${fittedHeadline.fontSize}px "Plus Jakarta Sans", sans-serif`;
      let hy = 446;
      for (const line of fittedHeadline.lines) {
        ctx.fillText(line, width / 2, hy);
        hy += fittedHeadline.lineHeight;
      }

      const pillY = Math.min(Math.max(hy + 18, 560), 636);
      drawRoundedRect(ctx, width / 2 - 200, pillY, 400, 50, 25);
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fill();
      ctx.strokeStyle = theme.badgeBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 19px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Javob va tahlil — post ostida ↓', width / 2, pillY + 32);
    } else {
      // Classic split: Headline on LEFT, large vector illustration on RIGHT
      ctx.textAlign = 'left';
      drawRoundedRect(ctx, 64, 206, 8, 250, 4);
      ctx.fillStyle = theme.accent;
      ctx.fill();

      ctx.fillStyle = theme.accentText;
      ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('MUHIM SAVOL VA TAHLIL', 94, 232);

      ctx.fillStyle = '#FFFFFF';
      const fittedHeadline = fitWrappedText(
        ctx,
        cleanTitle,
        610,
        4,
        52,
        28,
        800,
        '"Plus Jakarta Sans", sans-serif',
        1.2,
      );
      ctx.font = `800 ${fittedHeadline.fontSize}px "Plus Jakarta Sans", sans-serif`;
      let hy = 304;
      for (const line of fittedHeadline.lines) {
        ctx.fillText(line, 94, hy);
        hy += fittedHeadline.lineHeight;
      }

      const pillY = Math.min(Math.max(hy + 22, 540), 638);
      drawRoundedRect(ctx, 94, pillY, 390, 52, 26);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Batafsil tahlil — post ostida ↓', 124, pillY + 33);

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
    }
  } else {
    // --- MODE 2: TAYYOR KARTOCHKA (Full magazine card with headline + lead + 3 auto-fit points, ZERO truncation) ---
    drawRoundedRect(ctx, 64, 134, width - 128, 578, 28);
    ctx.fillStyle = theme.cardBg;
    ctx.fill();
    ctx.strokeStyle = theme.cardBorder;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Accent top stripe across card
    ctx.save();
    drawRoundedRect(ctx, 64, 134, width - 128, 12, 6);
    ctx.clip();
    ctx.fillStyle = theme.divider;
    ctx.fillRect(64, 134, width - 128, 12);
    ctx.restore();

    // Decorative illustration box inside card (switches side in editorial layout)
    const illuBoxX = layout === 'editorial' ? 104 : width - 252;
    const textStartX = layout === 'editorial' ? 286 : 104;
    const headerTextWidth = width - 396;
    ctx.save();
    drawRoundedRect(ctx, illuBoxX, 166, 152, 152, 24);
    ctx.fillStyle = theme.numBg;
    ctx.fill();
    drawVectorIllustration(
      ctx,
      illustration,
      illuBoxX + 76,
      242,
      128,
      theme.accent,
      'rgba(255,255,255,0.12)',
      '#FFFFFF',
    );
    ctx.restore();

    // Magazine headline (auto-fit font size, never cut off with ...)
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0F172A';
    const fittedTitle = fitWrappedText(
      ctx,
      cleanTitle,
      headerTextWidth,
      2,
      36,
      22,
      800,
      '"Plus Jakarta Sans", sans-serif',
      1.2,
    );
    ctx.font = `800 ${fittedTitle.fontSize}px "Plus Jakarta Sans", sans-serif`;
    let y = 204;
    for (const line of fittedTitle.lines) {
      ctx.fillText(line, textStartX, y);
      y += fittedTitle.lineHeight;
    }

    // 1-2 line summary lead (auto-fit font size, never cut off with ...)
    const leadSource = fixUzbekOrthography(stripMarkdown(opts.summaryText || opts.bodyText));
    const maxLeadLines = fittedTitle.lines.length >= 2 ? 2 : 3;
    const fittedLead = fitWrappedText(
      ctx,
      leadSource,
      headerTextWidth,
      maxLeadLines,
      20,
      14,
      500,
      '"Plus Jakarta Sans", sans-serif',
      1.28,
    );
    ctx.fillStyle = '#475569';
    ctx.font = `500 ${fittedLead.fontSize}px "Plus Jakarta Sans", sans-serif`;
    let ly = y + 8;
    for (const line of fittedLead.lines) {
      ctx.fillText(line, textStartX, ly);
      ly += fittedLead.lineHeight;
    }

    // Divider line
    const divY = 336;
    drawRoundedRect(ctx, 104, divY, width - 208, 2, 1);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.1)';
    ctx.fill();

    // 3 Styled key points (01, 02, 03) with taller boxes + auto-fit up to 3 lines (ZERO ... truncation!)
    const keyPoints = deriveKeyPoints(opts.headline, opts.bodyText, opts.points).map(fixUzbekOrthography);
    const rowStartY = 352;
    const rowH = 104;
    const rowGap = 12;
    const pointTextMaxWidth = width - 324;

    keyPoints.forEach((pt, idx) => {
      const ry = rowStartY + idx * (rowH + rowGap);
      drawRoundedRect(ctx, 104, ry, width - 208, rowH, 18);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.08)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      drawRoundedRect(ctx, 122, ry + 24, 56, 56, 14);
      ctx.fillStyle = theme.numBg;
      ctx.fill();

      ctx.fillStyle = theme.numText;
      ctx.font = '800 24px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`0${idx + 1}`, 150, ry + 52);

      const fittedPoint = fitWrappedText(
        ctx,
        pt,
        pointTextMaxWidth,
        3,
        21,
        13,
        600,
        '"Plus Jakarta Sans", sans-serif',
        1.28,
      );
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#0F172A';
      ctx.font = `600 ${fittedPoint.fontSize}px "Plus Jakarta Sans", sans-serif`;
      const blockH = (fittedPoint.lines.length - 1) * fittedPoint.lineHeight;
      const startTextY = ry + rowH / 2 - blockH / 2;
      fittedPoint.lines.forEach((line, lIdx) => {
        ctx.fillText(line, 198, startTextY + lIdx * fittedPoint.lineHeight);
      });
    });
  }

  // Footer exact post source (bottom-left, auto-shrink if long) and brand tagline (bottom-right)
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = theme.sourceText;
  ctx.textAlign = 'left';
  const rawSource = opts.sourceLabel?.trim();
  const footerSource = fixUzbekOrthography(
    rawSource
      ? `${rawSource.startsWith('Manba') ? rawSource : `Manba: ${rawSource}`} · ${opts.sourceDate}`
      : `Manba: Lex.uz · CBU.uz · ${opts.sourceDate}`,
  );
  let footerFontSize = 18;
  ctx.font = `500 ${footerFontSize}px "Plus Jakarta Sans", sans-serif`;
  while (footerFontSize > 12 && ctx.measureText(footerSource).width > width - 380) {
    footerFontSize -= 1;
    ctx.font = `500 ${footerFontSize}px "Plus Jakarta Sans", sans-serif`;
  }
  ctx.fillText(footerSource, 64, 760);

  ctx.fillStyle = theme.taglineText;
  ctx.font = '700 19px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('Bepul moliyaviy tahlil', width - 64, 760);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    themeId,
    illustration,
    layout,
  };
}

/**
 * Convenience wrapper returning only the PNG data URL.
 */
export async function generateBrandInfographic(opts: InfographicOptions): Promise<string> {
  const result = await generateBrandInfographicDetailed(opts);
  return result.dataUrl;
}
