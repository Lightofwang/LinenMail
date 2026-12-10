import React, { useMemo } from 'react';

export interface ReleaseNotesMarkdownProps {
  content: string;
  onOpenLink?: (url: string) => void;
  className?: string;
}

interface ListItemData {
  text: string;
  indent: number;
}

type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'ul'; items: ListItemData[] }
  | { type: 'ol'; items: ListItemData[] }
  | { type: 'code'; lang: string; code: string }
  | { type: 'quote'; lines: string[] }
  | { type: 'hr' }
  | { type: 'paragraph'; lines: string[] };

const MAX_INLINE_DEPTH = 4;
const ESCAPABLE_CHARS = new Set(['\\', '*', '_', '`', '~', '[', ']', '(', ')', '#', '+', '-', '!']);
const TRAILING_STRIP_RE = /[.,;:!?。，；：！？、》」』】〉》"'`]+$/;

/**
 * Strips HTML comments linearly (no backtracking regexes) and normalizes line endings.
 */
function preprocessMarkdown(raw: string): string {
  const normalized = String(raw || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');

  let out = '';
  let idx = 0;
  while (idx < normalized.length) {
    const start = normalized.indexOf('<!--', idx);
    if (start === -1) {
      out += normalized.slice(idx);
      break;
    }
    out += normalized.slice(idx, start);
    const end = normalized.indexOf('-->', start + 4);
    if (end === -1) {
      // Unclosed comment: drop remainder safely
      break;
    }
    idx = end + 3;
  }

  return out.trim();
}

/**
 * Validates that a link target uses http:// or https:// with a real hostname.
 * Blocks javascript:, data:, vbscript:, file:, etc.
 */
function parseSafeHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

/**
 * Scans a bare http(s):// URL starting at `startIdx`, trimming trailing punctuation
 * and unbalanced closing brackets/parens.
 */
function scanBareUrl(text: string, startIdx: number): string {
  let end = startIdx;
  while (end < text.length) {
    const ch = text[end];
    const code = text.charCodeAt(end);
    if (
      /\s/.test(ch) ||
      ch === '<' ||
      ch === '>' ||
      ch === '"' ||
      ch === "'" ||
      ch === '`' ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      break;
    }
    end += 1;
  }

  let candidate = text.slice(startIdx, end).replace(TRAILING_STRIP_RE, '');

  // Trim unbalanced trailing closing delimiters while preserving balanced pairs in URLs
  let trimmed = true;
  while (trimmed && candidate.length > 0) {
    trimmed = false;
    const last = candidate[candidate.length - 1];
    if (last === ')' || last === ']' || last === '}') {
      const open = last === ')' ? '(' : last === ']' ? '[' : '{';
      let openCount = 0;
      let closeCount = 0;
      for (let k = 0; k < candidate.length; k += 1) {
        if (candidate[k] === open) openCount += 1;
        else if (candidate[k] === last) closeCount += 1;
      }
      if (closeCount > openCount) {
        candidate = candidate.slice(0, -1).replace(TRAILING_STRIP_RE, '');
        trimmed = true;
      }
    }
  }

  return candidate;
}

/**
 * Finds the matching closing `)` for a Markdown link `[label](url)` starting after `(`.
 * Supports one or more balanced parenthesis pairs inside the URL.
 */
function findClosingLinkParen(text: string, openParenIdx: number): number {
  let depth = 1;
  for (let idx = openParenIdx + 1; idx < text.length; idx += 1) {
    const ch = text[idx];
    if (ch === '\\' && idx + 1 < text.length) {
      idx += 1;
      continue;
    }
    if (ch === '\n') return -1;
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return idx;
    }
  }
  return -1;
}

function isWordChar(ch: string | undefined): boolean {
  return Boolean(ch && /[0-9A-Za-z]/.test(ch));
}

function renderLinkElement(
  url: string,
  labelNode: React.ReactNode,
  onOpenLink: ((url: string) => void) | undefined,
  key: string
): React.ReactNode {
  if (!onOpenLink) {
    return (
      <span key={key} className="text-light-primary font-medium break-all">
        {labelNode}
      </span>
    );
  }
  return (
    <button
      key={key}
      type="button"
      onClick={() => onOpenLink(url)}
      title={url}
      className="linen-touch-compact inline text-left text-light-primary underline decoration-light-primary/40 hover:decoration-light-primary active:opacity-80 break-all rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
    >
      {labelNode}
    </button>
  );
}

/**
 * Linear single-pass inline Markdown renderer returning pure React nodes.
 * Guarantees strictly monotonic index progression and zero raw HTML injection.
 */
function renderInlineNodes(
  text: string,
  onOpenLink: ((url: string) => void) | undefined,
  keyPrefix: string,
  depth = 0
): React.ReactNode[] {
  if (!text) return [];
  if (depth >= MAX_INLINE_DEPTH) {
    return [text];
  }

  const nodes: React.ReactNode[] = [];
  let plainBuf = '';
  let tokenIdx = 0;
  let i = 0;

  const flushPlain = () => {
    if (plainBuf) {
      nodes.push(plainBuf);
      plainBuf = '';
    }
  };

  while (i < text.length) {
    const ch = text[i];

    // 1. Backslash escape
    if (ch === '\\' && i + 1 < text.length && ESCAPABLE_CHARS.has(text[i + 1])) {
      plainBuf += text[i + 1];
      i += 2;
      continue;
    }

    // 2. Inline code `...`
    if (ch === '`') {
      const closeIdx = text.indexOf('`', i + 1);
      if (closeIdx > i + 1) {
        flushPlain();
        const codeText = text.slice(i + 1, closeIdx);
        nodes.push(
          <code
            key={`${keyPrefix}-code-${tokenIdx++}`}
            className="font-mono text-[11px] bg-light-surface-container-low text-light-primary px-1.5 py-0.5 rounded border border-light-outline-variant/25 break-all"
          >
            {codeText}
          </code>
        );
        i = closeIdx + 1;
        continue;
      }
      plainBuf += ch;
      i += 1;
      continue;
    }

    // 3. Markdown link [label](https://...)
    if (ch === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket > i + 1 && text[closeBracket + 1] === '(') {
        const closeParen = findClosingLinkParen(text, closeBracket + 1);
        if (closeParen > closeBracket + 2) {
          const labelText = text.slice(i + 1, closeBracket);
          const rawTarget = text.slice(closeBracket + 2, closeParen);
          const safeUrl = parseSafeHttpUrl(rawTarget);
          if (safeUrl) {
            flushPlain();
            const key = `${keyPrefix}-link-${tokenIdx++}`;
            const labelNodes = renderInlineNodes(labelText, undefined, `${key}-lbl`, depth + 1);
            nodes.push(renderLinkElement(safeUrl, labelNodes, onOpenLink, key));
            i = closeParen + 1;
            continue;
          }
        }
      }
      plainBuf += ch;
      i += 1;
      continue;
    }

    // 4. Bare http:// or https:// URL
    if (
      (ch === 'h' || ch === 'H') &&
      (text.slice(i, i + 8).toLowerCase() === 'https://' ||
        text.slice(i, i + 7).toLowerCase() === 'http://')
    ) {
      const candidate = scanBareUrl(text, i);
      const safeUrl = parseSafeHttpUrl(candidate);
      if (safeUrl) {
        flushPlain();
        const key = `${keyPrefix}-url-${tokenIdx++}`;
        nodes.push(renderLinkElement(safeUrl, safeUrl, onOpenLink, key));
        i += candidate.length;
        continue;
      }
    }

    // 5. Bold **...** or __...__
    if ((ch === '*' && text[i + 1] === '*') || (ch === '_' && text[i + 1] === '_')) {
      const delim = ch === '*' ? '**' : '__';
      const canOpen = delim === '**' || !isWordChar(text[i - 1]);
      if (canOpen) {
        const closeIdx = text.indexOf(delim, i + 2);
        if (closeIdx > i + 2) {
          const inner = text.slice(i + 2, closeIdx);
          const canClose =
            inner.trim().length > 0 &&
            inner[0] !== ' ' &&
            inner[inner.length - 1] !== ' ' &&
            (delim === '**' || !isWordChar(text[closeIdx + 2]));
          if (canClose) {
            flushPlain();
            const key = `${keyPrefix}-strong-${tokenIdx++}`;
            nodes.push(
              <strong key={key} className="font-semibold text-light-on-surface">
                {renderInlineNodes(inner, onOpenLink, `${key}-in`, depth + 1)}
              </strong>
            );
            i = closeIdx + 2;
            continue;
          }
        }
      }
      plainBuf += ch;
      i += 1;
      continue;
    }

    // 6. Strikethrough ~~...~~
    if (ch === '~' && text[i + 1] === '~') {
      const closeIdx = text.indexOf('~~', i + 2);
      if (closeIdx > i + 2) {
        const inner = text.slice(i + 2, closeIdx);
        if (inner.trim().length > 0) {
          flushPlain();
          const key = `${keyPrefix}-del-${tokenIdx++}`;
          nodes.push(
            <del key={key} className="line-through opacity-75">
              {renderInlineNodes(inner, onOpenLink, `${key}-in`, depth + 1)}
            </del>
          );
          i = closeIdx + 2;
          continue;
        }
      }
      plainBuf += ch;
      i += 1;
      continue;
    }

    // 7. Italic *...* (single asterisk, not **)
    if (ch === '*' && text[i + 1] !== '*' && text[i + 1] !== ' ') {
      let searchFrom = i + 1;
      let closeIdx = -1;
      while (searchFrom < text.length) {
        const found = text.indexOf('*', searchFrom);
        if (found === -1) break;
        if (text[found + 1] === '*') {
          searchFrom = found + 2;
          continue;
        }
        if (found > i + 1 && text[found - 1] !== ' ') {
          closeIdx = found;
          break;
        }
        searchFrom = found + 1;
      }
      if (closeIdx > i + 1) {
        const inner = text.slice(i + 1, closeIdx);
        if (inner.trim().length > 0) {
          flushPlain();
          const key = `${keyPrefix}-em-${tokenIdx++}`;
          nodes.push(
            <em key={key} className="italic">
              {renderInlineNodes(inner, onOpenLink, `${key}-in`, depth + 1)}
            </em>
          );
          i = closeIdx + 1;
          continue;
        }
      }
      plainBuf += ch;
      i += 1;
      continue;
    }

    plainBuf += ch;
    i += 1;
  }

  flushPlain();
  return nodes;
}

function isHorizontalRule(trimmed: string): boolean {
  if (trimmed.length < 3) return false;
  const compact = trimmed.replace(/\s+/g, '');
  if (compact.length < 3) return false;
  return /^-+$/.test(compact) || /^\*+$/.test(compact) || /^_+$/.test(compact);
}

function parseBlocks(cleaned: string): MarkdownBlock[] {
  if (!cleaned) return [];
  const lines = cleaned.split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block ```
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim().startsWith('```')) {
        i += 1;
      }
      blocks.push({ type: 'code', lang, code: codeLines.join('\n') });
      continue;
    }

    // Heading (# .. ####)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4;
      blocks.push({ type: 'heading', level, text: headingMatch[2].trim() });
      i += 1;
      continue;
    }

    // Horizontal rule
    if (isHorizontalRule(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Blockquote (> ...)
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'quote', lines: quoteLines });
      continue;
    }

    // Unordered list (- / * / +)
    const ulMatch = /^(\s*)[-*+]\s+(.+)$/.exec(line);
    if (ulMatch) {
      const items: ListItemData[] = [];
      while (i < lines.length) {
        const m = /^(\s*)[-*+]\s+(.+)$/.exec(lines[i]);
        if (!m) break;
        items.push({ indent: m[1].length, text: m[2].trim() });
        i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // Ordered list (1. ...)
    const olMatch = /^(\s*)\d+\.\s+(.+)$/.exec(line);
    if (olMatch) {
      const items: ListItemData[] = [];
      while (i < lines.length) {
        const m = /^(\s*)\d+\.\s+(.+)$/.exec(lines[i]);
        if (!m) break;
        items.push({ indent: m[1].length, text: m[2].trim() });
        i += 1;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // Paragraph (consecutive plain lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (
        !curTrim ||
        curTrim.startsWith('```') ||
        /^(#{1,4})\s+/.test(curTrim) ||
        isHorizontalRule(curTrim) ||
        /^>\s?/.test(curTrim) ||
        /^(\s*)[-*+]\s+/.test(cur) ||
        /^(\s*)\d+\.\s+/.test(cur)
      ) {
        break;
      }
      paraLines.push(curTrim);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', lines: paraLines });
    } else {
      // Defensive guarantee of forward progress
      i += 1;
    }
  }

  return blocks;
}

export const ReleaseNotesMarkdown: React.FC<ReleaseNotesMarkdownProps> = ({
  content,
  onOpenLink,
  className = '',
}) => {
  const blocks = useMemo(() => parseBlocks(preprocessMarkdown(content)), [content]);

  if (blocks.length === 0) {
    return null;
  }

  return (
    <div
      className={`font-body text-body-sm text-light-on-surface leading-relaxed break-words space-y-2.5 ${className}`.trim()}
    >
      {blocks.map((block, bIdx) => {
        const blockKey = `rn-b-${bIdx}`;

        if (block.type === 'heading') {
          const isMajor = block.level <= 2;
          const spacing = bIdx === 0 ? '' : isMajor ? 'pt-2' : 'pt-1.5';
          const HeadingTag = block.level === 1 ? 'h3' : block.level === 2 ? 'h4' : 'h5';
          return (
            <HeadingTag
              key={blockKey}
              className={
                isMajor
                  ? `font-headline text-title-sm font-semibold text-light-on-surface ${spacing}`.trim()
                  : `font-title text-label-lg font-semibold text-light-primary ${spacing}`.trim()
              }
            >
              {renderInlineNodes(block.text, onOpenLink, blockKey)}
            </HeadingTag>
          );
        }

        if (block.type === 'ul') {
          const baseIndent = Math.min(...block.items.map((item) => item.indent));
          return (
            <ul key={blockKey} className="space-y-1.5 list-none pl-0">
              {block.items.map((item, itemIdx) => {
                const isNested = item.indent - baseIndent >= 2;
                return (
                  <li
                    key={`${blockKey}-li-${itemIdx}`}
                    className={`flex items-start gap-2 min-w-0 ${isNested ? 'pl-4' : ''}`}
                  >
                    <span
                      className={`shrink-0 mt-[7px] rounded-full ${
                        isNested
                          ? 'w-1.5 h-1.5 border border-light-primary/60'
                          : 'w-1.5 h-1.5 bg-light-primary/70'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 break-words">
                      {renderInlineNodes(item.text, onOpenLink, `${blockKey}-li-${itemIdx}`)}
                    </span>
                  </li>
                );
              })}
            </ul>
          );
        }

        if (block.type === 'ol') {
          const baseIndent = Math.min(...block.items.map((item) => item.indent));
          let topIndex = 0;
          return (
            <ol key={blockKey} className="space-y-1.5 list-none pl-0">
              {block.items.map((item, itemIdx) => {
                const isNested = item.indent - baseIndent >= 2;
                if (!isNested) topIndex += 1;
                return (
                  <li
                    key={`${blockKey}-ol-${itemIdx}`}
                    className={`flex items-start gap-2 min-w-0 ${isNested ? 'pl-5' : ''}`}
                  >
                    <span className="font-mono text-[11px] text-light-primary/80 tabular-nums shrink-0 mt-[2px]">
                      {isNested ? '•' : `${topIndex}.`}
                    </span>
                    <span className="min-w-0 flex-1 break-words">
                      {renderInlineNodes(item.text, onOpenLink, `${blockKey}-ol-${itemIdx}`)}
                    </span>
                  </li>
                );
              })}
            </ol>
          );
        }

        if (block.type === 'code') {
          return (
            <pre
              key={blockKey}
              className="overflow-x-auto bg-light-surface-container-low rounded-lg p-2.5 font-mono text-[11px] text-light-on-surface border border-light-outline-variant/20 leading-relaxed"
            >
              <code>{block.code}</code>
            </pre>
          );
        }

        if (block.type === 'quote') {
          return (
            <blockquote
              key={blockKey}
              className="border-l-2 border-light-primary/35 pl-3 py-0.5 text-light-on-surface-variant space-y-1"
            >
              {block.lines.map((qLine, qIdx) => (
                <p key={`${blockKey}-q-${qIdx}`} className="break-words">
                  {renderInlineNodes(qLine, onOpenLink, `${blockKey}-q-${qIdx}`)}
                </p>
              ))}
            </blockquote>
          );
        }

        if (block.type === 'hr') {
          return (
            <hr
              key={blockKey}
              className="border-0 border-t border-light-surface-container-high my-1"
            />
          );
        }

        return (
          <p key={blockKey} className="break-words leading-relaxed">
            {block.lines.map((pLine, pIdx) => (
              <React.Fragment key={`${blockKey}-p-${pIdx}`}>
                {pIdx > 0 && <br />}
                {renderInlineNodes(pLine, onOpenLink, `${blockKey}-p-${pIdx}`)}
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
};
