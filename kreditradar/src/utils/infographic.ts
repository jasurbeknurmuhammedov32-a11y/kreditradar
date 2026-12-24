import type { CbuIndicators } from '../types.ts';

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
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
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
        if (lines.length >= maxLines) break;
      }
    }
    if (lines.length >= maxLines) break;
    if (current) lines.push(current);
    if (lines.length >= maxLines) break;
  }

  return lines.slice(0, maxLines);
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

export interface InfographicOptions {
  brandName: string;
  logoUrl: string;
  channelUsername: string;
  badgeLabel: string;
  headline: string;
  bodyText: string;
  sourceDate: string;
  indicators: CbuIndicators;
}

/**
 * Generates a compact, sharp 1200x800 branded PNG card ONLY for AI Marketolog Telegram posts.
 */
export async function generateBrandInfographic(opts: InfographicOptions): Promise<string> {
  const width = 1200;
  const height = 800;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Deep navy gradient backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, '#0B1220');
  bgGrad.addColorStop(0.55, '#0F172A');
  bgGrad.addColorStop(1, '#1E3A8A');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle glow
  const glow = ctx.createRadialGradient(1040, 120, 30, 1040, 120, 460);
  glow.addColorStop(0, 'rgba(37, 99, 235, 0.36)');
  glow.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Concentric radar lines decoration
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 2;
  for (const radius of [120, 200, 280, 360]) {
    ctx.beginPath();
    ctx.arc(1080, 100, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // Brand header
  const logoImg = await loadImage(opts.logoUrl);
  drawRoundedRect(ctx, 64, 50, 70, 70, 18);
  ctx.save();
  ctx.clip();
  if (logoImg) {
    ctx.drawImage(logoImg, 54, 40, 90, 90);
  } else {
    ctx.fillStyle = '#1D4ED8';
    ctx.fillRect(64, 50, 70, 70);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 28px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('KR', 99, 85);
  }
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 30px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(opts.brandName, 152, 82);

  ctx.fillStyle = '#93C5FD';
  ctx.font = '500 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(opts.channelUsername || '@kreditradar', 152, 110);

  // Style label pill top right
  ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
  const badgeText = opts.badgeLabel.toUpperCase();
  const badgeW = Math.min(340, ctx.measureText(badgeText).width + 40);
  drawRoundedRect(ctx, width - 64 - badgeW, 62, badgeW, 44, 14);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.18)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#6EE7B7';
  ctx.textAlign = 'center';
  ctx.fillText(badgeText, width - 64 - badgeW / 2, 91);

  // Crisp compact white content card
  drawRoundedRect(ctx, 64, 154, width - 128, 424, 26);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.97)';
  ctx.fill();

  ctx.textAlign = 'left';
  const cleanTitle = stripMarkdown(opts.headline).slice(0, 110);
  ctx.fillStyle = '#0F172A';
  ctx.font = '800 38px "Plus Jakarta Sans", sans-serif';
  const titleLines = wrapLines(ctx, cleanTitle, width - 220, 2);
  let y = 228;
  for (const line of titleLines) {
    ctx.fillText(line, 110, y);
    y += 48;
  }

  ctx.fillStyle = '#1E3A8A';
  drawRoundedRect(ctx, 110, y - 18, 76, 5, 3);
  ctx.fill();

  const stripped = stripMarkdown(opts.bodyText);
  const bodyWithoutHead = stripped.startsWith(cleanTitle)
    ? stripped.slice(cleanTitle.length).trim()
    : stripped;
  const displayBody = bodyWithoutHead || stripped;

  ctx.fillStyle = '#334155';
  ctx.font = '500 25px "Plus Jakarta Sans", sans-serif';
  const bodyLines = wrapLines(ctx, displayBody, width - 220, 6);
  y += 28;
  for (const line of bodyLines) {
    if (y > 542) break;
    ctx.fillText(line, 110, y);
    y += 38;
  }

  // Bottom CBU metric strip
  const metrics = [
    { label: 'Asosiy stavka', value: `${opts.indicators.policyRate}%` },
    { label: 'Jami kreditlar', value: `${opts.indicators.totalLoansTrln} trln` },
    { label: 'Aholi kreditlari', value: `${opts.indicators.retailLoansTrln} trln` },
    { label: 'Qarz oluvchilar', value: `${opts.indicators.borrowersMln} mln` },
  ];

  const cardGap = 18;
  const cardW = (width - 128 - cardGap * 3) / 4;
  const cardY = 608;

  metrics.forEach((m, idx) => {
    const cx = 64 + idx * (cardW + cardGap);
    drawRoundedRect(ctx, cx, cardY, cardW, 106, 18);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#BFDBFE';
    ctx.font = '500 17px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(m.label, cx + 22, cardY + 39);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 27px "JetBrains Mono", monospace';
    ctx.fillText(m.value, cx + 22, cardY + 80);
  });

  // Footer source and date
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '500 19px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`Manba: cbu.uz · Lex.uz · ${opts.sourceDate}`, 64, 760);

  ctx.fillStyle = '#6EE7B7';
  ctx.font = '700 19px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('Bepul moliyaviy tahlil', width - 64, 760);

  return canvas.toDataURL('image/png');
}
