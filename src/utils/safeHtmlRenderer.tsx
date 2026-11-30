import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isSafeExternalUrl } from '../services/mailService';
import { splitTextByHighlightTerms } from './searchHighlight';

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;
const RAW_URL_TEXT_RE = /^<?\s*https?:\/\/[^\s<>]+\s*>?$/i;
const UNSAFE_CSS_VALUE_RE = /(?:url\s*\(|expression\s*\(|javascript\s*:|vbscript\s*:|@import|behavior\s*:|-moz-binding)/i;

const BLOCKED_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'svg',
  'math',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'meta',
  'link',
  'base',
  'title',
  'head',
  'noscript',
  'template',
  'audio',
  'video',
  'source',
  'canvas',
  'portal',
]);

const ALLOWED_TAGS = new Set([
  'div',
  'p',
  'section',
  'article',
  'header',
  'footer',
  'main',
  'aside',
  'blockquote',
  'pre',
  'center',
  'figure',
  'figcaption',
  'address',
  'details',
  'summary',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  'caption',
  'colgroup',
  'col',
  'span',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'ins',
  'mark',
  'small',
  'sub',
  'sup',
  'code',
  'kbd',
  'abbr',
  'cite',
  'q',
  'time',
  'font',
  'br',
  'hr',
  'a',
  'img',
]);

const ALLOWED_DISPLAY_VALUES = new Set([
  'block',
  'inline',
  'inline-block',
  'table',
  'table-row',
  'table-cell',
  'flex',
  'inline-flex',
  'none',
]);

export function isSafeEmailImageSrc(rawSrc?: string | null): boolean {
  if (!rawSrc) return false;
  const trimmed = rawSrc.trim();
  if (!trimmed) return false;
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function extractUrlHost(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

export function inferActionLinkMeta(
  rawUrl: string,
  contextHint?: string
): { label: string; icon: string; host: string } {
  const host = extractUrlHost(rawUrl);
  const combined = `${rawUrl} ${contextHint || ''}`.toLowerCase();

  if (/(?:disavow|unlink|remove|revoke|不是本人|移除|取消关联)/.test(combined)) {
    return { label: '移除此账号 / 前往确认', icon: 'shield', host };
  }
  if (/(?:verify|confirm|activate|validate|验证|确认邮箱|激活)/.test(combined)) {
    return { label: '立即验证', icon: 'verified_user', host };
  }
  if (/(?:reset|password|recover|forgot|密码|找回)/.test(combined)) {
    return { label: '重置密码', icon: 'lock_reset', host };
  }
  if (/(?:unsubscribe|optout|opt-out|退订|取消订阅)/.test(combined)) {
    return { label: '退订邮件', icon: 'unsubscribe', host };
  }
  if (/(?:security|alert|activity|device|安全|登录活动|检查活动)/.test(combined)) {
    return { label: '查看安全活动', icon: 'security', host };
  }
  if (/(?:signin|login|oauth|sso|authorize|登录|授权)/.test(combined)) {
    return { label: '前往登录', icon: 'login', host };
  }
  if (/(?:invoice|receipt|billing|order|pay|账单|发票|订单|付款)/.test(combined)) {
    return { label: '查看账单详情', icon: 'receipt_long', host };
  }
  if (/(?:invite|join|accept|rsvp|邀请|加入)/.test(combined)) {
    return { label: '查看邀请', icon: 'mail', host };
  }
  if (/(?:download|export|attachment|下载|导出)/.test(combined)) {
    return { label: '前往下载', icon: 'download', host };
  }
  if (/(?:github\.com|gitlab\.com|pull|issues|commit)/.test(combined)) {
    return { label: '查看代码与动态', icon: 'code', host };
  }
  if (/(?:docs\.google|drive\.google|notion|figma|feishu|dingtalk|docs\.qq)/.test(combined)) {
    return { label: '打开在线文档', icon: 'description', host };
  }
  return { label: '打开链接', icon: 'open_in_new', host };
}

export const SmartActionLinkButton: React.FC<{
  url: string;
  label?: string;
  contextHint?: string;
  inline?: boolean;
}> = ({ url, label, contextHint, inline = false }) => {
  if (!isSafeExternalUrl(url)) {
    return <span className="break-all">{label || url}</span>;
  }

  const meta = inferActionLinkMeta(url, contextHint);
  const displayLabel = label?.trim() || meta.label;

  if (inline) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        title={url}
        className="inline-flex max-w-full flex-wrap items-center gap-1.5 mx-1 px-2.5 py-0.5 rounded-md bg-light-primary/10 hover:bg-light-primary/18 text-light-primary border border-light-primary/25 font-label text-label-md no-underline align-baseline transition-colors duration-state-change"
      >
        <span className="material-symbols-outlined text-[15px] leading-none shrink-0" aria-hidden="true">
          {meta.icon}
        </span>
        <span className="break-words">{displayLabel}</span>
        {meta.host && (
          <span className="text-label-sm text-light-on-surface-variant/80 font-normal truncate max-w-[22ch]">
            · {meta.host}
          </span>
        )}
        <span className="material-symbols-outlined text-[14px] leading-none opacity-75 shrink-0" aria-hidden="true">
          open_in_new
        </span>
      </a>
    );
  }

  return (
    <div className="my-1.5 flex flex-wrap items-center gap-2">
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        title={url}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md no-underline shadow-xs transition-colors duration-state-change"
      >
        <span className="material-symbols-outlined text-[18px] leading-none" aria-hidden="true">
          {meta.icon}
        </span>
        <span>{displayLabel}</span>
        <span className="material-symbols-outlined text-[15px] leading-none opacity-85" aria-hidden="true">
          open_in_new
        </span>
      </a>
      {meta.host && (
        <span
          title={url}
          className="font-mono text-mono-sm text-light-on-surface-variant/75 truncate max-w-[36ch]"
        >
          {meta.host}
        </span>
      )}
    </div>
  );
};

function sanitizeCssValue(val: string): string | null {
  const cleaned = val.replace(/!important/gi, '').trim();
  if (!cleaned || cleaned.length > 160 || UNSAFE_CSS_VALUE_RE.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function parseHtmlLength(val?: string | null): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return `${trimmed}px`;
  }
  if (/^\d+(?:\.\d+)?(?:px|%|em|rem)$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function parsePurePxValue(val?: string | number | null): number | null {
  if (val === undefined || val === null) return null;
  const str = String(val).trim();
  const m = str.match(/^(\d+(?:\.\d+)?)px$/i);
  if (!m) return null;
  const num = Number(m[1]);
  return Number.isFinite(num) ? num : null;
}

function clampSingleHorizontalPx(token: string, minPx: number, vwPercent: number): string {
  const px = parsePurePxValue(token);
  if (px === null || px <= 24) return token;
  return `clamp(${minPx}px, ${vwPercent}vw, ${px}px)`;
}

/**
 * Clamps large fixed horizontal padding/margin values (e.g. "30px 48px" in 163/enterprise emails)
 * using CSS clamp() so desktop keeps its full spacing while mobile viewports stay compact.
 */
export function clampHorizontalBoxShorthand(
  val: string,
  kind: 'padding' | 'margin'
): string {
  const parts = val.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0 || parts.length > 4) return val;
  const minPx = kind === 'padding' ? 12 : 0;
  const vwPercent = kind === 'padding' ? 4 : 3;

  if (parts.length === 1) {
    const px = parsePurePxValue(parts[0]);
    if (px === null || px <= 24) return val;
    return `${parts[0]} ${clampSingleHorizontalPx(parts[0], minPx, vwPercent)}`;
  }
  if (parts.length === 2) {
    return `${parts[0]} ${clampSingleHorizontalPx(parts[1], minPx, vwPercent)}`;
  }
  if (parts.length === 3) {
    return `${parts[0]} ${clampSingleHorizontalPx(parts[1], minPx, vwPercent)} ${parts[2]}`;
  }
  return `${parts[0]} ${clampSingleHorizontalPx(parts[1], minPx, vwPercent)} ${parts[2]} ${clampSingleHorizontalPx(parts[3], minPx, vwPercent)}`;
}

/**
 * Converts fixed desktop pixel widths (> thresholdPx) into fluid responsive widths:
 * width: 100%; max-width: min(100%, Npx) — preserving exact desktop width while shrinking cleanly on phones.
 */
export function normalizeResponsiveContainerWidth(
  style: React.CSSProperties,
  thresholdPx = 200
): React.CSSProperties {
  const next: React.CSSProperties = { ...style };
  const widthPx = parsePurePxValue(next.width);
  const maxWidthPx = parsePurePxValue(next.maxWidth);

  if (widthPx !== null && widthPx > thresholdPx) {
    const capPx = maxWidthPx !== null ? Math.min(widthPx, maxWidthPx) : widthPx;
    next.width = '100%';
    next.maxWidth = `min(100%, ${capPx}px)`;
    next.boxSizing = 'border-box';
  } else if (maxWidthPx !== null && maxWidthPx > thresholdPx) {
    next.maxWidth = `min(100%, ${maxWidthPx}px)`;
    next.boxSizing = 'border-box';
  } else if (next.width !== undefined && next.maxWidth === undefined) {
    next.maxWidth = '100%';
    next.boxSizing = 'border-box';
  }
  return next;
}

function getDirectTableRows(tableEl: Element): Element[] {
  const rows: Element[] = [];
  for (let i = 0; i < tableEl.children.length; i++) {
    const child = tableEl.children[i];
    const cTag = child.tagName.toLowerCase();
    if (cTag === 'tr') {
      rows.push(child);
    } else if (cTag === 'tbody' || cTag === 'thead' || cTag === 'tfoot') {
      for (let j = 0; j < child.children.length; j++) {
        if (child.children[j].tagName.toLowerCase() === 'tr') {
          rows.push(child.children[j]);
        }
      }
    }
  }
  return rows;
}

function isSpacerTableCell(cellEl: Element): boolean {
  if (cellEl.querySelector('img, table, a, p, div, h1, h2, h3, h4, h5, h6, ul, ol')) {
    return false;
  }
  const text = (cellEl.textContent || '').replace(/[\s\u00a0\u200b\ufeff]+/g, '');
  return text.length === 0;
}

function analyzeRowCells(trEl: Element | null): {
  cellCount: number;
  allHavePxWidth: boolean;
  totalPxWidth: number;
} {
  if (!trEl || trEl.tagName.toLowerCase() !== 'tr') {
    return { cellCount: 0, allHavePxWidth: false, totalPxWidth: 0 };
  }
  let cellCount = 0;
  let allHavePxWidth = true;
  let totalPxWidth = 0;

  for (let i = 0; i < trEl.children.length; i++) {
    const child = trEl.children[i];
    const tag = child.tagName.toLowerCase();
    if (tag !== 'td' && tag !== 'th') continue;
    cellCount += 1;

    const attrW = parseHtmlLength(child.getAttribute('width'));
    const rawStyle = child.getAttribute('style') || '';
    const styleWidthMatch = rawStyle.match(/(?:^|;)\s*width\s*:\s*([^;]+)/i);
    const styleW = styleWidthMatch ? styleWidthMatch[1].replace(/!important/gi, '').trim() : null;
    const px = parsePurePxValue(styleW) ?? parsePurePxValue(attrW);
    if (px !== null && px > 0) {
      totalPxWidth += px;
    } else {
      allHavePxWidth = false;
    }
  }

  return { cellCount, allHavePxWidth: cellCount > 0 && allHavePxWidth, totalPxWidth };
}

interface ParsedCssRule {
  selector: string;
  specificity: number;
  order: number;
  declarations: string;
}

interface TableRenderContext {
  isDataTable: boolean;
  colCount: number;
  defaultCellBorder?: string;
  defaultCellPadding?: string;
}

const CSS_BG_NON_COLOR_KEYWORDS = new Set([
  'none',
  'transparent',
  'inherit',
  'initial',
  'unset',
  'revert',
  'repeat',
  'no-repeat',
  'repeat-x',
  'repeat-y',
  'space',
  'round',
  'scroll',
  'fixed',
  'local',
  'left',
  'right',
  'top',
  'bottom',
  'center',
  'cover',
  'contain',
  'auto',
  'border-box',
  'padding-box',
  'content-box',
]);

function normalizeExcelCssValue(val: string): string {
  return val
    .replace(/\bwindowtext\b/gi, '#262626')
    .replace(/\bwindow\b/gi, '#ffffff');
}

export function extractSafeSolidBackgroundColor(val: string): string | null {
  if (!val || UNSAFE_CSS_VALUE_RE.test(val)) return null;
  const normalized = normalizeExcelCssValue(val);
  // 1. Hex / rgb() / rgba() / hsl() / hsla() anywhere in shorthand (e.g. "#FFFF00 none repeat scroll 0% 0%")
  const funcOrHex = normalized.match(
    /(#[0-9a-f]{3,8}\b|rgba?\([^)]+\)|hsla?\([^)]+\))/i
  );
  if (funcOrHex) {
    return funcOrHex[1];
  }
  // 2. Named CSS color token (e.g. "yellow", "lightblue", "white")
  for (const token of normalized.split(/\s+/)) {
    const lower = token.trim().toLowerCase();
    if (
      /^[a-z]{3,24}$/.test(lower) &&
      !CSS_BG_NON_COLOR_KEYWORDS.has(lower)
    ) {
      return lower;
    }
  }
  return null;
}

function computeSelectorSpecificity(selector: string): number {
  const ids = (selector.match(/#[a-zA-Z0-9_-]+/g) || []).length;
  const classes = (selector.match(/\.[a-zA-Z0-9_-]+|\[[^\]]+\]/g) || []).length;
  const stripped = selector
    .replace(/#[a-zA-Z0-9_-]+/g, ' ')
    .replace(/\.[a-zA-Z0-9_-]+/g, ' ')
    .replace(/\[[^\]]+\]/g, ' ');
  const tags = (stripped.match(/\b[a-zA-Z][a-zA-Z0-9-]*\b/g) || []).length;
  return ids * 10000 + classes * 100 + tags;
}

/**
 * Safely parses top-level CSS rules from `<style>` tags inside an email HTML document
 * (stripping comments, `<!-- -->` wrappers, and `@media`/`@page`/`@font-face` blocks).
 * All declarations are later filtered through our strict React CSSProperties whitelist.
 */
export function extractSafeCssRulesFromText(rawCssText: string): ParsedCssRule[] {
  if (!rawCssText || !rawCssText.trim()) return [];
  const capped = rawCssText.slice(0, 150_000);
  const cleaned = capped
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--/g, '')
    .replace(/-->/g, '');

  const rules: ParsedCssRule[] = [];
  let i = 0;
  const len = cleaned.length;
  let order = 0;

  while (i < len && rules.length < 600) {
    while (i < len && /\s/.test(cleaned[i])) i += 1;
    if (i >= len) break;

    // Skip @-rules (@media, @page, @font-face, @keyframes, @import, @charset)
    if (cleaned[i] === '@') {
      const semi = cleaned.indexOf(';', i);
      const brace = cleaned.indexOf('{', i);
      if (semi !== -1 && (brace === -1 || semi < brace)) {
        i = semi + 1;
        continue;
      }
      if (brace !== -1) {
        let depth = 1;
        i = brace + 1;
        while (i < len && depth > 0) {
          if (cleaned[i] === '{') depth += 1;
          else if (cleaned[i] === '}') depth -= 1;
          i += 1;
        }
        continue;
      }
      break;
    }

    const braceStart = cleaned.indexOf('{', i);
    if (braceStart === -1) break;
    const selectorChunk = cleaned.slice(i, braceStart).trim();

    let depth = 1;
    let j = braceStart + 1;
    while (j < len && depth > 0) {
      if (cleaned[j] === '{') depth += 1;
      else if (cleaned[j] === '}') depth -= 1;
      j += 1;
    }
    const declChunk = cleaned.slice(braceStart + 1, Math.max(braceStart + 1, j - 1)).trim();
    i = j;

    if (!selectorChunk || !declChunk) continue;

    for (const rawSel of selectorChunk.split(',')) {
      const sel = rawSel.trim();
      if (
        !sel ||
        sel.length > 140 ||
        sel.includes(':') ||
        sel.includes('@') ||
        sel === '*'
      ) {
        continue;
      }
      rules.push({
        selector: sel,
        specificity: computeSelectorSpecificity(sel),
        order: order++,
        declarations: declChunk,
      });
      if (rules.length >= 600) break;
    }
  }

  return rules;
}

function extractSafeCssRulesFromDoc(doc: Document): ParsedCssRule[] {
  const styleEls = doc.querySelectorAll('style');
  if (styleEls.length === 0) return [];
  let combined = '';
  styleEls.forEach((sEl) => {
    if (combined.length < 150_000 && sEl.textContent) {
      combined += '\n' + sEl.textContent;
    }
  });
  return extractSafeCssRulesFromText(combined);
}

function applySafeCssDeclarations(
  rawDecls: string,
  style: React.CSSProperties,
  tag: string,
  clampSpacing: boolean
): void {
  for (const decl of rawDecls.split(';')) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const rawVal = sanitizeCssValue(decl.slice(colonIdx + 1));
    if (!rawVal) continue;
    const val = normalizeExcelCssValue(rawVal);

    switch (prop) {
      case 'color':
        style.color = val;
        break;
      case 'background-color': {
        const bgColor = extractSafeSolidBackgroundColor(val) || val;
        style.backgroundColor = bgColor;
        break;
      }
      case 'background': {
        const bgColor = extractSafeSolidBackgroundColor(val);
        if (bgColor) {
          style.backgroundColor = bgColor;
        }
        break;
      }
      case 'font-size':
        style.fontSize = val;
        break;
      case 'font-weight':
        style.fontWeight = val;
        break;
      case 'font-style':
        style.fontStyle = val;
        break;
      case 'text-align':
        if (val === 'left' || val === 'center' || val === 'right' || val === 'justify') {
          style.textAlign = val;
        }
        break;
      case 'text-decoration':
        style.textDecoration = val;
        break;
      case 'line-height':
        style.lineHeight = val;
        break;
      case 'letter-spacing':
        style.letterSpacing = val;
        break;
      case 'padding':
        style.padding = clampSpacing ? clampHorizontalBoxShorthand(val, 'padding') : val;
        break;
      case 'padding-top':
        style.paddingTop = val;
        break;
      case 'padding-right':
        style.paddingRight = clampSpacing ? clampSingleHorizontalPx(val, 12, 4) : val;
        break;
      case 'padding-bottom':
        style.paddingBottom = val;
        break;
      case 'padding-left':
        style.paddingLeft = clampSpacing ? clampSingleHorizontalPx(val, 12, 4) : val;
        break;
      case 'margin':
        style.margin = clampSpacing ? clampHorizontalBoxShorthand(val, 'margin') : val;
        break;
      case 'margin-top':
        style.marginTop = val;
        break;
      case 'margin-right':
        style.marginRight = clampSpacing ? clampSingleHorizontalPx(val, 0, 3) : val;
        break;
      case 'margin-bottom':
        style.marginBottom = val;
        break;
      case 'margin-left':
        style.marginLeft = clampSpacing ? clampSingleHorizontalPx(val, 0, 3) : val;
        break;
      case 'border':
        style.border = val;
        break;
      case 'border-top':
        style.borderTop = val;
        break;
      case 'border-right':
        style.borderRight = val;
        break;
      case 'border-bottom':
        style.borderBottom = val;
        break;
      case 'border-left':
        style.borderLeft = val;
        break;
      case 'border-color':
        style.borderColor = val;
        break;
      case 'border-width':
        style.borderWidth = val;
        break;
      case 'border-style':
        style.borderStyle = val;
        break;
      case 'border-collapse':
        if (val === 'collapse' || val === 'separate') {
          style.borderCollapse = val;
        }
        break;
      case 'border-radius':
        style.borderRadius = val;
        break;
      case 'width':
        style.width = val;
        break;
      case 'max-width':
        style.maxWidth = val;
        break;
      case 'height':
        if (tag !== 'img') {
          style.height = val;
        }
        break;
      case 'display':
        if (ALLOWED_DISPLAY_VALUES.has(val.toLowerCase())) {
          style.display = val;
        }
        break;
      case 'vertical-align':
        style.verticalAlign = val;
        break;
      case 'white-space':
        style.whiteSpace = val;
        break;
      case 'word-break':
        style.wordBreak = val as React.CSSProperties['wordBreak'];
        break;
      case 'overflow-wrap':
        style.overflowWrap = val as React.CSSProperties['overflowWrap'];
        break;
      case 'list-style-type':
        style.listStyleType = val;
        break;
      default:
        break;
    }
  }
}

function parseSafeInlineStyle(
  el: Element,
  cssRules: ParsedCssRule[] = [],
  clampSpacing = true
): React.CSSProperties {
  const style: React.CSSProperties = {};
  const tag = el.tagName.toLowerCase();

  // 1. Apply matched <style> rules in ascending specificity + source order
  if (cssRules.length > 0 && typeof el.matches === 'function') {
    const matched: ParsedCssRule[] = [];
    for (const rule of cssRules) {
      try {
        if (el.matches(rule.selector)) {
          matched.push(rule);
        }
      } catch {
        // Ignore unsupported CSS selectors
      }
    }
    if (matched.length > 1) {
      matched.sort((a, b) => a.specificity - b.specificity || a.order - b.order);
    }
    for (const rule of matched) {
      applySafeCssDeclarations(rule.declarations, style, tag, clampSpacing);
    }
  }

  // 2. Map safe legacy HTML email presentation attributes
  const bgcolor = el.getAttribute('bgcolor');
  if (bgcolor && /^#[0-9a-f]{3,8}$|^[a-z]{3,20}$/i.test(bgcolor.trim())) {
    style.backgroundColor = bgcolor.trim();
  }
  const widthAttr = parseHtmlLength(el.getAttribute('width'));
  if (widthAttr && (tag === 'table' || tag === 'td' || tag === 'th' || tag === 'div')) {
    style.width = widthAttr;
  }
  const align = el.getAttribute('align')?.trim().toLowerCase();
  if (tag !== 'table' && (align === 'left' || align === 'center' || align === 'right' || align === 'justify')) {
    style.textAlign = align;
  }
  const valign = el.getAttribute('valign')?.trim().toLowerCase();
  if (valign === 'top' || valign === 'middle' || valign === 'bottom' || valign === 'baseline') {
    style.verticalAlign = valign;
  }
  if (tag === 'font') {
    const colorAttr = el.getAttribute('color');
    if (colorAttr && /^#[0-9a-f]{3,8}$|^[a-z]{3,20}$/i.test(colorAttr.trim())) {
      style.color = colorAttr.trim();
    }
  }

  // 3. Apply inline style="" last so inline rules always take precedence
  const rawStyle = el.getAttribute('style') || '';
  if (rawStyle) {
    applySafeCssDeclarations(rawStyle, style, tag, clampSpacing);
  }

  return style;
}

function parsePixelHint(val?: string | null): number | null {
  if (!val) return null;
  const m = val.trim().match(/^(\d+(?:\.\d+)?)(?:px)?$/i);
  if (!m) return null;
  const num = Number(m[1]);
  return Number.isFinite(num) ? num : null;
}

const SafeEmailImage: React.FC<{
  src: string;
  alt: string;
  widthAttr?: number | null;
  heightAttr?: number | null;
  style?: React.CSSProperties;
}> = ({ src, alt, widthAttr, heightAttr, style }) => {
  const [failed, setFailed] = useState(false);

  // Skip 1x1 / 2x2 invisible tracking pixels
  if (
    (widthAttr !== null && widthAttr !== undefined && widthAttr <= 2) &&
    (heightAttr !== null && heightAttr !== undefined && heightAttr <= 2)
  ) {
    return null;
  }

  if (failed) {
    if (!alt.trim()) return null;
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-light-surface-container-low text-light-on-surface-variant font-label text-label-sm">
        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
          broken_image
        </span>
        <span>{alt.trim()}</span>
      </span>
    );
  }

  const styleWidthPx = parsePurePxValue(style?.width);
  const effectivePxWidth = styleWidthPx ?? (widthAttr && widthAttr > 2 ? widthAttr : null);

  const mergedStyle: React.CSSProperties = {
    ...style,
    maxWidth: '100%',
    height: 'auto',
  };

  if (effectivePxWidth !== null && effectivePxWidth > 180) {
    // Use fluid width capped at the declared pixel size so wide banners/images
    // inside <td> cells never force table-layout: auto to stretch past mobile screens.
    mergedStyle.width = '100%';
    mergedStyle.maxWidth = `min(100%, ${effectivePxWidth}px)`;
  } else if (effectivePxWidth !== null && effectivePxWidth > 2 && !mergedStyle.width) {
    mergedStyle.width = `${effectivePxWidth}px`;
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      style={mergedStyle}
      className="inline-block max-w-full h-auto rounded-sm align-middle"
    />
  );
};

type AlignmentContext = 'none' | 'center' | 'left' | 'right';

function hasExplicitSideMargin(style: React.CSSProperties): boolean {
  const isZeroOrEmpty = (v?: string | number) => {
    if (v === undefined || v === null) return true;
    const s = String(v).trim().toLowerCase();
    return s === '' || s === '0' || s === '0px';
  };
  if (!isZeroOrEmpty(style.marginLeft) || !isZeroOrEmpty(style.marginRight)) {
    return true;
  }
  if (style.margin !== undefined && style.margin !== null) {
    const parts = String(style.margin).trim().toLowerCase().split(/\s+/);
    if (parts.some((p) => p === 'auto')) return true;
    // 1-value ("0" or "16px"): if non-zero, only treat as explicit if >0
    if (parts.length === 1) return !isZeroOrEmpty(parts[0]);
    // 2-value ("16px 0") or 3-value ("16px 0 8px"): horizontal is parts[1]
    if (parts.length === 2 || parts.length === 3) return !isZeroOrEmpty(parts[1]);
    // 4-value ("16px 0 8px 0"): right is parts[1], left is parts[3]
    if (parts.length >= 4) return !isZeroOrEmpty(parts[1]) || !isZeroOrEmpty(parts[3]);
  }
  return false;
}

function applyHorizontalAlignMargin(
  style: React.CSSProperties,
  align: 'center' | 'left' | 'right'
): React.CSSProperties {
  const next: React.CSSProperties = { ...style };
  if (next.margin !== undefined && next.margin !== null) {
    const parts = String(next.margin).trim().split(/\s+/);
    const top = parts[0];
    const bottom = parts.length >= 3 ? parts[2] : parts[0];
    delete next.margin;
    if (next.marginTop === undefined && top) next.marginTop = top;
    if (next.marginBottom === undefined && bottom) next.marginBottom = bottom;
  }
  if (align === 'center') {
    next.marginLeft = 'auto';
    next.marginRight = 'auto';
  } else if (align === 'right') {
    next.marginLeft = 'auto';
    next.marginRight = 0;
  } else {
    next.marginLeft = 0;
    next.marginRight = 'auto';
  }
  return next;
}

function convertDomNodeToReact(
  node: ChildNode,
  keyPrefix: string,
  depth: number,
  parentAlign: AlignmentContext = 'none',
  tableDepth = 0,
  highlightTerms?: string[],
  cssRules: ParsedCssRule[] = [],
  tableCtx: TableRenderContext | null = null
): React.ReactNode {
  if (depth > 48) return null;

  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent || '';
    if (!text) return null;
    if (highlightTerms && highlightTerms.length > 0) {
      const segments = splitTextByHighlightTerms(text, highlightTerms);
      if (segments.some((s) => s.highlighted)) {
        return (
          <React.Fragment key={keyPrefix}>
            {segments.map((seg, sIdx) =>
              seg.highlighted ? (
                <mark
                  key={`${keyPrefix}-h-${sIdx}`}
                  data-search-hit="true"
                  className="linen-search-hit"
                >
                  {seg.text}
                </mark>
              ) : (
                <React.Fragment key={`${keyPrefix}-t-${sIdx}`}>{seg.text}</React.Fragment>
              )
            )}
          </React.Fragment>
        );
      }
    }
    return text;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as Element;
  const tag = el.tagName.toLowerCase();

  if (BLOCKED_TAGS.has(tag)) {
    return null;
  }

  // Handle void elements first
  if (tag === 'br') {
    return <br key={keyPrefix} />;
  }
  if (tag === 'hr') {
    return <hr key={keyPrefix} className="my-4 border-light-outline-variant/35" />;
  }

  if (tag === 'img') {
    const src = el.getAttribute('src')?.trim() || '';
    if (!isSafeEmailImageSrc(src)) {
      return null;
    }
    const alt = el.getAttribute('alt') || '';
    const style = parseSafeInlineStyle(el, cssRules, !tableCtx?.isDataTable);
    const widthAttr = parsePixelHint(el.getAttribute('width')) ?? parsePixelHint(String(style.width || ''));
    const heightAttr = parsePixelHint(el.getAttribute('height')) ?? parsePixelHint(String(style.height || ''));
    return (
      <SafeEmailImage
        key={keyPrefix}
        src={src}
        alt={alt}
        widthAttr={widthAttr}
        heightAttr={heightAttr}
        style={style}
      />
    );
  }

  // Pre-compute table context BEFORE rendering children so td/th inherit data-table & legacy border/padding rules
  let nextTableCtx: TableRenderContext | null = tableCtx;
  let tableMaxCellsPerRow = 0;
  if (tag === 'table') {
    const rows = getDirectTableRows(el);
    for (const row of rows) {
      let cellsInRow = 0;
      for (let c = 0; c < row.children.length; c++) {
        const cTag = row.children[c].tagName.toLowerCase();
        if (cTag === 'td' || cTag === 'th') cellsInRow += 1;
      }
      if (cellsInRow > tableMaxCellsPerRow) tableMaxCellsPerRow = cellsInRow;
    }

    const borderAttr = el.getAttribute('border');
    const borderNum = borderAttr !== null ? Number(borderAttr.trim() || '1') : 0;
    const defaultCellBorder =
      Number.isFinite(borderNum) && borderNum > 0
        ? `${Math.min(borderNum, 2)}px solid #8c8c8c`
        : undefined;

    const cpNum = parsePixelHint(el.getAttribute('cellpadding'));
    const defaultCellPadding =
      cpNum !== null && cpNum >= 0 ? `${Math.min(cpNum, 16)}px` : undefined;

    nextTableCtx = {
      isDataTable: tableMaxCellsPerRow >= 4,
      colCount: tableMaxCellsPerRow,
      defaultCellBorder,
      defaultCellPadding,
    };
  }

  const style = parseSafeInlineStyle(
    el,
    cssRules,
    !(tag === 'table' ? nextTableCtx?.isDataTable : tableCtx?.isDataTable)
  );
  const explicitAlignAttr = el.getAttribute('align')?.trim().toLowerCase();
  const nextParentAlign: AlignmentContext =
    tag === 'center' || explicitAlignAttr === 'center' || style.textAlign === 'center'
      ? 'center'
      : explicitAlignAttr === 'left' || style.textAlign === 'left'
      ? 'left'
      : explicitAlignAttr === 'right' || style.textAlign === 'right'
      ? 'right'
      : parentAlign;

  const nextTableDepth = tag === 'table' ? tableDepth + 1 : tableDepth;

  // Convert children
  const children: React.ReactNode[] = [];
  el.childNodes.forEach((child, idx) => {
    const rendered = convertDomNodeToReact(
      child,
      `${keyPrefix}-${idx}`,
      depth + 1,
      nextParentAlign,
      nextTableDepth,
      highlightTerms,
      cssRules,
      nextTableCtx
    );
    if (rendered !== null && rendered !== undefined && rendered !== false) {
      children.push(rendered);
    }
  });

  // Unwrap unknown non-blocked tags while preserving their safe text/children
  if (!ALLOWED_TAGS.has(tag)) {
    return children.length > 0 ? <React.Fragment key={keyPrefix}>{children}</React.Fragment> : null;
  }

  if (tag === 'a') {
    const href = el.getAttribute('href')?.trim() || '';
    const linkStyle = normalizeResponsiveContainerWidth(style, 200);
    if (!isSafeExternalUrl(href)) {
      return (
        <span key={keyPrefix} style={linkStyle}>
          {children}
        </span>
      );
    }

    const rawText = (el.textContent || '').trim();
    const hasChildImg = Boolean(el.querySelector('img'));
    const hasButtonBg = Boolean(linkStyle.backgroundColor);

    // If the anchor text itself is a raw URL (e.g. <https://accounts.google.com/...>), render as a crisp button
    if (!hasChildImg && !hasButtonBg && RAW_URL_TEXT_RE.test(rawText) && rawText.length > 36) {
      const parentText = el.parentElement?.textContent || '';
      const isStandalone = parentText.replace(rawText, '').trim().length < 4;
      return (
        <SmartActionLinkButton
          key={keyPrefix}
          url={href}
          contextHint={parentText}
          inline={!isStandalone}
        />
      );
    }

    const linkClass = hasButtonBg
      ? 'inline-block max-w-full no-underline hover:opacity-90 transition-opacity'
      : hasChildImg
      ? 'inline-block max-w-full no-underline'
      : 'text-light-primary underline decoration-light-primary/40 hover:decoration-light-primary break-words';

    return (
      <a
        key={keyPrefix}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title={href}
        style={linkStyle}
        className={linkClass}
      >
        {children.length > 0 ? children : href}
      </a>
    );
  }

  if (tag === 'table') {
    const isDataTable = Boolean(nextTableCtx?.isDataTable);

    if (isDataTable) {
      const dataTableStyle: React.CSSProperties = {
        ...style,
        borderCollapse: 'collapse',
        boxSizing: 'border-box',
        maxWidth: 'none',
      };
      if (nextTableCtx?.defaultCellBorder && !dataTableStyle.border) {
        dataTableStyle.border = nextTableCtx.defaultCellBorder;
      }
      return (
        <div
          key={keyPrefix}
          className="email-data-table-wrap w-full max-w-full overflow-x-auto my-2 linen-scroll"
        >
          <table style={dataTableStyle} className="email-data-table">
            {children}
          </table>
        </div>
      );
    }

    const responsiveTableBase = normalizeResponsiveContainerWidth(style, 200);
    const hasCustomHorizontalMargin = hasExplicitSideMargin(responsiveTableBase);
    const shouldAutoCenterTable =
      !hasCustomHorizontalMargin &&
      explicitAlignAttr !== 'left' &&
      explicitAlignAttr !== 'right' &&
      (explicitAlignAttr === 'center' ||
        parentAlign === 'center' ||
        (tableDepth <= 1 && parentAlign !== 'left' && parentAlign !== 'right'));

    let resolvedTableStyle: React.CSSProperties = responsiveTableBase;
    if (shouldAutoCenterTable) {
      resolvedTableStyle = applyHorizontalAlignMargin(responsiveTableBase, 'center');
    } else if (!hasCustomHorizontalMargin && (explicitAlignAttr === 'left' || explicitAlignAttr === 'right')) {
      resolvedTableStyle = applyHorizontalAlignMargin(responsiveTableBase, explicitAlignAttr);
    }

    const tableStyle: React.CSSProperties = {
      ...resolvedTableStyle,
      maxWidth: resolvedTableStyle.maxWidth || '100%',
      borderCollapse: 'collapse',
      boxSizing: 'border-box',
    };
    if (nextTableCtx?.defaultCellBorder && !tableStyle.border) {
      tableStyle.border = nextTableCtx.defaultCellBorder;
    }

    // Single-column layout wrapper tables (common in 163/QQ/enterprise security emails)
    // can safely use table-layout: fixed so child images/long tokens never blow past viewport width.
    if (tableMaxCellsPerRow <= 1) {
      tableStyle.tableLayout = 'fixed';
      if (!tableStyle.width) {
        tableStyle.width = '100%';
      }
    }

    return (
      <table
        key={keyPrefix}
        style={tableStyle}
        className="max-w-full my-1"
      >
        {children}
      </table>
    );
  }

  if (tag === 'td' || tag === 'th') {
    const colSpan = Number(el.getAttribute('colspan'));
    const rowSpan = Number(el.getAttribute('rowspan'));
    const rowInfo = analyzeRowCells(el.parentElement);
    const cellStyle: React.CSSProperties = {
      ...style,
      boxSizing: 'border-box',
    };

    const hasOwnBorder = Boolean(
      cellStyle.border ||
        cellStyle.borderTop ||
        cellStyle.borderRight ||
        cellStyle.borderBottom ||
        cellStyle.borderLeft
    );
    if (!hasOwnBorder && tableCtx?.defaultCellBorder) {
      cellStyle.border = tableCtx.defaultCellBorder;
    }

    const hasOwnPadding = Boolean(
      cellStyle.padding ||
        cellStyle.paddingTop ||
        cellStyle.paddingRight ||
        cellStyle.paddingBottom ||
        cellStyle.paddingLeft
    );
    if (!hasOwnPadding && tableCtx?.defaultCellPadding) {
      cellStyle.padding = tableCtx.defaultCellPadding;
    }

    let cellClassName: string | undefined;

    if (tableCtx?.isDataTable) {
      // Preserve crisp grid layout for wide Excel/OA data tables without crushing dates/numbers
      if (!hasOwnPadding && (hasOwnBorder || tableCtx.defaultCellBorder || cellStyle.backgroundColor)) {
        cellStyle.padding = '4px 8px';
      }
      const trimmedText = (el.textContent || '').trim();
      const isCompactSingleValue =
        trimmedText.length <= 24 && !el.querySelector('table, p, div, br');
      cellClassName = isCompactSingleValue
        ? 'email-data-cell email-data-cell-nowrap'
        : 'email-data-cell';
    } else {
      const cellWidthPx = parsePurePxValue(cellStyle.width);
      const isSpacer = rowInfo.cellCount >= 2 && isSpacerTableCell(el);
      if (isSpacer) {
        cellClassName = 'email-spacer-cell';
      }

      if (rowInfo.cellCount <= 1) {
        // Single-cell layout row: drop fixed desktop pixel widths (e.g. width="680")
        if (cellWidthPx !== null && cellWidthPx > 200) {
          delete cellStyle.width;
          cellStyle.maxWidth = '100%';
        }
      } else if (cellWidthPx !== null) {
        if (rowInfo.allHavePxWidth && rowInfo.totalPxWidth > 300) {
          // Convert fixed multi-column pixel widths (e.g. 120px + 500px) into proportional percentages
          const pct = Math.max(4, (cellWidthPx / rowInfo.totalPxWidth) * 100);
          cellStyle.width = `${pct.toFixed(2)}%`;
        } else if (cellWidthPx > 200) {
          delete cellStyle.width;
          cellStyle.maxWidth = '100%';
        }
      }
    }

    const cellProps: React.TdHTMLAttributes<HTMLTableCellElement> & React.Attributes = {
      key: keyPrefix,
      style: Object.keys(cellStyle).length > 0 ? cellStyle : undefined,
      className: cellClassName,
      colSpan: Number.isInteger(colSpan) && colSpan > 1 && colSpan <= 20 ? colSpan : undefined,
      rowSpan: Number.isInteger(rowSpan) && rowSpan > 1 && rowSpan <= 50 ? rowSpan : undefined,
    };
    return React.createElement(tag, cellProps, ...children);
  }

  if (tag === 'blockquote') {
    const bqStyle = normalizeResponsiveContainerWidth(style, 200);
    return (
      <blockquote
        key={keyPrefix}
        style={Object.keys(bqStyle).length > 0 ? bqStyle : undefined}
        className="max-w-full border-l-2 border-light-outline-variant/60 pl-3.5 my-2 text-light-on-surface-variant"
      >
        {children}
      </blockquote>
    );
  }

  if (tag === 'pre') {
    const preStyle = normalizeResponsiveContainerWidth(style, 200);
    return (
      <pre
        key={keyPrefix}
        style={Object.keys(preStyle).length > 0 ? preStyle : undefined}
        className="max-w-full my-2 p-3 rounded-lg bg-light-surface-container-low font-mono text-mono-sm overflow-x-auto whitespace-pre-wrap break-words"
      >
        {children}
      </pre>
    );
  }

  if (tag === 'ul') {
    const ulStyle = normalizeResponsiveContainerWidth(style, 200);
    return (
      <ul
        key={keyPrefix}
        style={Object.keys(ulStyle).length > 0 ? ulStyle : undefined}
        className="max-w-full list-disc pl-5 my-2 space-y-1"
      >
        {children}
      </ul>
    );
  }

  if (tag === 'ol') {
    const olStyle = normalizeResponsiveContainerWidth(style, 200);
    return (
      <ol
        key={keyPrefix}
        style={Object.keys(olStyle).length > 0 ? olStyle : undefined}
        className="max-w-full list-decimal pl-5 my-2 space-y-1"
      >
        {children}
      </ol>
    );
  }

  // Normalize deprecated <center> / <font> to clean standard tags
  const safeTag = tag === 'center' ? 'div' : tag === 'font' ? 'span' : tag;
  if (tag === 'center' && !style.textAlign) {
    style.textAlign = 'center';
  }

  // Prevent overly wide fixed container divs from forcing horizontal scroll
  // and center fixed-width/max-width top-level card divs (whose <style> margin: 0 auto may have been stripped)
  if (safeTag === 'div') {
    const responsiveDivBase = normalizeResponsiveContainerWidth(style, 200);
    const hasConstrainedWidth =
      (responsiveDivBase.width &&
        responsiveDivBase.width !== '100%' &&
        responsiveDivBase.width !== 'auto') ||
      (responsiveDivBase.maxWidth &&
        responsiveDivBase.maxWidth !== '100%' &&
        responsiveDivBase.maxWidth !== 'none');
    const hasCustomHorizontalMargin = hasExplicitSideMargin(responsiveDivBase);
    let divStyle = responsiveDivBase;
    if (
      hasConstrainedWidth &&
      !hasCustomHorizontalMargin &&
      explicitAlignAttr !== 'left' &&
      explicitAlignAttr !== 'right' &&
      (parentAlign === 'center' ||
        explicitAlignAttr === 'center' ||
        (tableDepth === 0 && depth <= 2 && parentAlign !== 'left' && parentAlign !== 'right'))
    ) {
      divStyle = applyHorizontalAlignMargin(responsiveDivBase, 'center');
    }
    return React.createElement(
      safeTag,
      {
        key: keyPrefix,
        style: Object.keys(divStyle).length > 0 ? divStyle : undefined,
      },
      ...children
    );
  }

  const normalizedStyle = normalizeResponsiveContainerWidth(style, 200);

  const extraClass =
    safeTag === 'p'
      ? 'my-1.5 leading-relaxed break-words'
      : safeTag === 'h1'
      ? 'text-headline-sm font-semibold my-3 leading-snug'
      : safeTag === 'h2'
      ? 'text-title-lg font-semibold my-2.5 leading-snug'
      : safeTag === 'h3'
      ? 'text-title-md font-semibold my-2 leading-snug'
      : undefined;

  return React.createElement(
    safeTag,
    {
      key: keyPrefix,
      style: Object.keys(normalizedStyle).length > 0 ? normalizedStyle : undefined,
      className: extraClass,
    },
    ...children
  );
}

export const SafeEmailHtml: React.FC<{ html: string; highlightTerms?: string[] }> = ({
  html,
  highlightTerms,
}) => {
  const highlightKey = highlightTerms?.join('\u0001') || '';
  const outerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [preferOriginalWidth, setPreferOriginalWidth] = useState(false);
  const [fitMetrics, setFitMetrics] = useState<{
    scale: number;
    naturalWidth: number | null;
    scaledHeight: number | null;
    hasOverflow: boolean;
  }>({
    scale: 1,
    naturalWidth: null,
    scaledHeight: null,
    hasOverflow: false,
  });

  useEffect(() => {
    setPreferOriginalWidth(false);
  }, [html]);

  const renderedNodes = useMemo(() => {
    if (!html || !html.trim() || typeof DOMParser === 'undefined') {
      return null;
    }
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(html, 'text/html');
      const cssRules = extractSafeCssRulesFromDoc(doc);
      const out: React.ReactNode[] = [];
      doc.body.childNodes.forEach((child, idx) => {
        const node = convertDomNodeToReact(
          child,
          `eh-${idx}`,
          0,
          'none',
          0,
          highlightTerms,
          cssRules,
          null
        );
        if (node !== null && node !== undefined && node !== false) {
          out.push(node);
        }
      });
      return out.length > 0 ? out : null;
    } catch {
      return null;
    }
  }, [html, highlightKey]);

  const measureAndFit = useCallback(() => {
    const outer = outerRef.current;
    const inner = contentRef.current;
    if (!outer || !inner) return;

    const availableWidth = Math.floor(outer.clientWidth);
    if (availableWidth <= 0) return;

    // Synchronously measure natural unscaled dimensions without flicker
    const prevTransform = inner.style.transform;
    const prevWidth = inner.style.width;
    inner.style.transform = '';
    inner.style.width = '';

    const naturalW = Math.ceil(inner.scrollWidth);
    const naturalH = Math.ceil(inner.scrollHeight);

    inner.style.transform = prevTransform;
    inner.style.width = prevWidth;

    const overflows = naturalW > availableWidth + 4;
    if (!overflows) {
      setFitMetrics((prev) =>
        prev.scale === 1 && !prev.hasOverflow && prev.naturalWidth === null
          ? prev
          : { scale: 1, naturalWidth: null, scaledHeight: null, hasOverflow: false }
      );
      return;
    }

    if (preferOriginalWidth) {
      setFitMetrics((prev) =>
        prev.scale === 1 && prev.hasOverflow && prev.naturalWidth === null
          ? prev
          : { scale: 1, naturalWidth: null, scaledHeight: null, hasOverflow: true }
      );
      return;
    }

    const nextScale = Math.max(0.42, Math.min(1, availableWidth / naturalW));
    const nextHeight = Math.ceil(naturalH * nextScale);

    setFitMetrics((prev) => {
      if (
        Math.abs(prev.scale - nextScale) < 0.005 &&
        prev.naturalWidth === naturalW &&
        prev.scaledHeight !== null &&
        Math.abs(prev.scaledHeight - nextHeight) <= 2 &&
        prev.hasOverflow
      ) {
        return prev;
      }
      return {
        scale: nextScale,
        naturalWidth: naturalW,
        scaledHeight: nextHeight,
        hasOverflow: true,
      };
    });
  }, [preferOriginalWidth]);

  useEffect(() => {
    if (!renderedNodes) return;
    let rafId = requestAnimationFrame(() => {
      measureAndFit();
    });

    const outer = outerRef.current;
    if (!outer || typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(rafId);
    }

    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        measureAndFit();
      });
    });
    observer.observe(outer);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [renderedNodes, measureAndFit]);

  if (!renderedNodes) return null;

  const isScaled = !preferOriginalWidth && fitMetrics.scale < 0.995 && fitMetrics.naturalWidth !== null;

  return (
    <div className="w-full max-w-full flex flex-col gap-2">
      {fitMetrics.hasOverflow && (
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-light-surface-container-low/75 border border-light-outline-variant/25 text-label-sm font-label text-light-on-surface-variant">
          <span className="truncate">
            {isScaled
              ? `原邮件排版较宽，已自动缩放适配屏幕（${Math.round(fitMetrics.scale * 100)}%）`
              : '当前按原始宽度展示，可左右滑动查看'}
          </span>
          <button
            type="button"
            onClick={() => setPreferOriginalWidth((prev) => !prev)}
            className="shrink-0 px-2 py-0.5 rounded-md text-light-primary hover:bg-light-surface-container transition-colors cursor-pointer"
          >
            {isScaled ? '查看原宽' : '自适应屏幕'}
          </button>
        </div>
      )}

      <div
        ref={outerRef}
        data-original-width={preferOriginalWidth ? 'true' : undefined}
        onLoadCapture={() => {
          requestAnimationFrame(() => measureAndFit());
        }}
        style={
          isScaled && fitMetrics.scaledHeight !== null
            ? { height: `${fitMetrics.scaledHeight}px` }
            : undefined
        }
        className={`email-rich-html w-full max-w-full font-body text-body-md text-light-on-surface leading-relaxed break-words ${
          preferOriginalWidth ? 'overflow-x-auto linen-scroll' : 'overflow-x-hidden'
        }`}
      >
        <div
          ref={contentRef}
          style={
            isScaled && fitMetrics.naturalWidth !== null
              ? {
                  width: `${fitMetrics.naturalWidth}px`,
                  transform: `scale(${fitMetrics.scale})`,
                  transformOrigin: 'top left',
                }
              : undefined
          }
        >
          {renderedNodes}
        </div>
      </div>
    </div>
  );
};
