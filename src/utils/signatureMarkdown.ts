import React from 'react';
import { isSafeExternalUrl } from '../services/mailService';
import { ConnectedAccount, UserProfile } from '../types/mail';

export type SignatureMarkdownAction = 'bold' | 'italic' | 'link' | 'hr';

export interface ResolvedAccountSignature {
  text: string;
  isAccountOverride: boolean;
  accountKey: string | null;
}

type SignatureInlineToken =
  | { type: 'text'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'italic'; value: string }
  | { type: 'link'; label: string; url: string };

type SignatureLineAst =
  | { type: 'hr' }
  | { type: 'line'; tokens: SignatureInlineToken[] };

const HR_LINE_RE = /^\s*-{3,}\s*$/;
const LINK_RE = /^\[([^\]\n]+)\]\(([^)\s\n]+)\)/;
const BOLD_RE = /^\*\*([^\s*](?:[^*\n]*?[^\s*])?)\*\*/;
const ITALIC_RE = /^\*([^\s*](?:[^*\n]*?[^\s*])?)\*(?!\*)/;

function escapeSignatureHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeSignatureUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  return isSafeExternalUrl(trimmed);
}

export function normalizeSignatureAccountKey(email?: string | null): string {
  return (email || '').trim().toLowerCase();
}

export function getAccountSignatureRaw(
  profile: UserProfile,
  account?: Pick<ConnectedAccount, 'id' | 'email'> | null
): string {
  const map = profile.accountSignatures;
  if (!map || !account) return '';

  const emailKey = normalizeSignatureAccountKey(account.email);
  if (emailKey) {
    if (typeof map[emailKey] === 'string') {
      return map[emailKey];
    }
    for (const [k, v] of Object.entries(map)) {
      if (k.trim().toLowerCase() === emailKey && typeof v === 'string') {
        return v;
      }
    }
  }

  const idKey = (account.id || '').trim();
  if (idKey && typeof map[idKey] === 'string') {
    return map[idKey];
  }

  return '';
}

export function resolveSignatureForAccount(
  profile: UserProfile,
  account?: Pick<ConnectedAccount, 'id' | 'email'> | null
): ResolvedAccountSignature {
  const emailKey = normalizeSignatureAccountKey(account?.email);
  const idKey = (account?.id || '').trim();
  const accountKey = emailKey || idKey || null;
  const rawOverride = getAccountSignatureRaw(profile, account);

  if (rawOverride.trim().length > 0) {
    return {
      text: rawOverride,
      isAccountOverride: true,
      accountKey,
    };
  }

  return {
    text: profile.signature || '',
    isAccountOverride: false,
    accountKey,
  };
}

function pushTextToken(tokens: SignatureInlineToken[], chunk: string): void {
  if (!chunk) return;
  const last = tokens[tokens.length - 1];
  if (last && last.type === 'text') {
    last.value += chunk;
  } else {
    tokens.push({ type: 'text', value: chunk });
  }
}

function tokenizeSignatureLine(line: string): SignatureInlineToken[] {
  const tokens: SignatureInlineToken[] = [];
  let i = 0;

  while (i < line.length) {
    const ch = line[i];

    if (ch === '[') {
      const linkMatch = LINK_RE.exec(line.slice(i));
      if (linkMatch) {
        const label = linkMatch[1];
        const url = linkMatch[2].trim();
        if (label.trim().length > 0 && isSafeSignatureUrl(url)) {
          tokens.push({ type: 'link', label, url });
          i += linkMatch[0].length;
          continue;
        }
        // Unsafe scheme (e.g. javascript:, data:) degrades to literal text and is never rendered as <a>
        pushTextToken(tokens, linkMatch[0]);
        i += linkMatch[0].length;
        continue;
      }
    }

    if (ch === '*') {
      if (line.startsWith('**', i)) {
        const boldMatch = BOLD_RE.exec(line.slice(i));
        if (boldMatch) {
          tokens.push({ type: 'bold', value: boldMatch[1] });
          i += boldMatch[0].length;
          continue;
        }
      } else {
        const italicMatch = ITALIC_RE.exec(line.slice(i));
        if (italicMatch) {
          tokens.push({ type: 'italic', value: italicMatch[1] });
          i += italicMatch[0].length;
          continue;
        }
      }
    }

    let nextIdx = i + 1;
    while (nextIdx < line.length && line[nextIdx] !== '[' && line[nextIdx] !== '*') {
      nextIdx += 1;
    }
    pushTextToken(tokens, line.slice(i, nextIdx));
    i = nextIdx;
  }

  return tokens;
}

function parseSignatureLines(raw: string): SignatureLineAst[] {
  const normalized = (raw || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized) return [];
  return normalized.split('\n').map((line) => {
    if (HR_LINE_RE.test(line)) {
      return { type: 'hr' as const };
    }
    return {
      type: 'line' as const,
      tokens: tokenizeSignatureLine(line),
    };
  });
}

export function hasSignatureMarkdownSyntax(raw: string): boolean {
  const lines = parseSignatureLines(raw);
  for (const item of lines) {
    if (item.type === 'hr') return true;
    for (const token of item.tokens) {
      if (token.type !== 'text') return true;
    }
  }
  return false;
}

export function renderSignatureToInlineHtml(raw: string): string {
  const lines = parseSignatureLines(raw);
  if (lines.length === 0) return '';

  const parts: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const item = lines[i];
    if (item.type === 'hr') {
      parts.push('<hr style="border:none;border-top:1px solid #E5D5CB;margin:6px 0;" />');
      continue;
    }

    const prev = i > 0 ? lines[i - 1] : null;
    if (prev && prev.type !== 'hr') {
      parts.push('<br />');
    }

    const lineHtml = item.tokens
      .map((token) => {
        switch (token.type) {
          case 'bold':
            return `<strong style="font-weight:600;color:#231914;">${escapeSignatureHtml(token.value)}</strong>`;
          case 'italic':
            return `<em style="font-style:italic;">${escapeSignatureHtml(token.value)}</em>`;
          case 'link':
            return `<a href="${escapeSignatureHtml(token.url)}" target="_blank" rel="noopener noreferrer" style="color:#903F00;text-decoration:underline;">${escapeSignatureHtml(token.label)}</a>`;
          default:
            return escapeSignatureHtml(token.value);
        }
      })
      .join('');
    parts.push(lineHtml);
  }

  return parts.join('');
}

export function renderSignatureToPlainText(raw: string): string {
  const lines = parseSignatureLines(raw);
  if (lines.length === 0) return '';

  return lines
    .map((item) => {
      if (item.type === 'hr') return '────────';
      return item.tokens
        .map((token) => {
          switch (token.type) {
            case 'bold':
            case 'italic':
              return token.value;
            case 'link': {
              const strippedUrl = token.url.replace(/^mailto:/i, '');
              if (
                token.label.trim() === token.url.trim() ||
                token.label.trim() === strippedUrl.trim()
              ) {
                return token.label;
              }
              return `${token.label} (${strippedUrl})`;
            }
            default:
              return token.value;
          }
        })
        .join('');
    })
    .join('\n');
}

export function renderSignatureToReactNodes(raw: string): React.ReactNode {
  const lines = parseSignatureLines(raw);
  if (lines.length === 0) return null;

  return lines.map((item, lineIdx) => {
    if (item.type === 'hr') {
      return React.createElement('hr', {
        key: `sig-hr-${lineIdx}`,
        className: 'border-0 border-t border-light-outline-variant/55 my-1.5',
      });
    }

    if (item.tokens.length === 0) {
      return React.createElement('div', {
        key: `sig-empty-${lineIdx}`,
        className: 'h-3',
      });
    }

    const children = item.tokens.map((token, tokIdx) => {
      const key = `sig-${lineIdx}-${tokIdx}`;
      switch (token.type) {
        case 'bold':
          return React.createElement(
            'strong',
            { key, className: 'font-semibold text-light-on-surface' },
            token.value
          );
        case 'italic':
          return React.createElement('em', { key, className: 'italic' }, token.value);
        case 'link':
          return React.createElement(
            'a',
            {
              key,
              href: token.url,
              target: '_blank',
              rel: 'noopener noreferrer',
              className: 'text-light-primary underline underline-offset-2 hover:opacity-80',
            },
            token.label
          );
        default:
          return React.createElement(React.Fragment, { key }, token.value);
      }
    });

    return React.createElement(
      'div',
      { key: `sig-line-${lineIdx}`, className: 'leading-relaxed break-words' },
      children
    );
  });
}

export function applySignatureMarkdownAction(
  textarea: HTMLTextAreaElement | null,
  currentValue: string,
  action: SignatureMarkdownAction
): { nextValue: string; selectionStart: number; selectionEnd: number } {
  const start = textarea && typeof textarea.selectionStart === 'number'
    ? textarea.selectionStart
    : currentValue.length;
  const end = textarea && typeof textarea.selectionEnd === 'number'
    ? textarea.selectionEnd
    : start;
  const before = currentValue.slice(0, start);
  const selected = currentValue.slice(start, end);
  const after = currentValue.slice(end);

  if (action === 'bold') {
    const inner = selected || '加粗文字';
    const inserted = `**${inner}**`;
    return {
      nextValue: `${before}${inserted}${after}`,
      selectionStart: start + 2,
      selectionEnd: start + 2 + inner.length,
    };
  }

  if (action === 'italic') {
    const inner = selected || '斜体文字';
    const inserted = `*${inner}*`;
    return {
      nextValue: `${before}${inserted}${after}`,
      selectionStart: start + 1,
      selectionEnd: start + 1 + inner.length,
    };
  }

  if (action === 'link') {
    const label = selected || '官网';
    const urlPlaceholder = 'https://';
    const inserted = `[${label}](${urlPlaceholder})`;
    const urlStart = start + label.length + 3;
    return {
      nextValue: `${before}${inserted}${after}`,
      selectionStart: urlStart,
      selectionEnd: urlStart + urlPlaceholder.length,
    };
  }

  // 'hr'
  const needsLeadingNewline = before.length > 0 && !before.endsWith('\n');
  const needsTrailingNewline = !after.startsWith('\n');
  const prefix = needsLeadingNewline ? '\n' : '';
  const suffix = needsTrailingNewline ? '\n' : '';
  const inserted = `${prefix}---${suffix}`;
  const caret = start + inserted.length;
  return {
    nextValue: `${before}${inserted}${after}`,
    selectionStart: caret,
    selectionEnd: caret,
  };
}
