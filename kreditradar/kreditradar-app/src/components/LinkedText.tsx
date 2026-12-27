import { ExternalLink } from 'lucide-react';
import { Fragment } from 'react';
import { openExternalLink } from './VideoCover.tsx';

const LINK_TOKEN_REGEX = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s)]+)/g;

function safeUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

interface LinkedTextProps {
  text: string;
  className?: string;
}

/**
 * Safely renders plain text containing markdown links ([Title](https://...))
 * or raw URLs as clickable external links without using raw HTML injection.
 */
export function LinkedText({ text, className }: LinkedTextProps) {
  const parts: Array<string | { label: string; url: string }> = [];
  let lastIndex = 0;
  LINK_TOKEN_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null = LINK_TOKEN_REGEX.exec(text);
  while (match !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const mdLabel = match[1];
    const mdUrl = match[2];
    const rawUrl = match[3];
    const targetUrl = safeUrl(mdUrl || rawUrl || '');
    if (targetUrl) {
      parts.push({
        label: mdLabel ? mdLabel.trim() : rawUrl.replace(/^https?:\/\//i, '').replace(/\/$/, ''),
        url: targetUrl,
      });
    } else {
      parts.push(match[0]);
    }
    lastIndex = match.index + match[0].length;
    match = LINK_TOKEN_REGEX.exec(text);
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return (
    <span className={className}>
      {parts.map((part, idx) => {
        if (typeof part === 'string') {
          return <Fragment key={idx}>{part}</Fragment>;
        }
        return (
          <button
            key={idx}
            type="button"
            onClick={() => openExternalLink(part.url)}
            className="inline-flex items-baseline gap-0.5 font-semibold text-[#1E3A8A] underline decoration-blue-300 underline-offset-2 hover:text-[#0F172A]"
          >
            <span className="break-words">{part.label}</span>
            <ExternalLink className="h-3 w-3 shrink-0 self-center" />
          </button>
        );
      })}
    </span>
  );
}
