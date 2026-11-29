import React, { useMemo, useState } from 'react';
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
        className="inline-flex items-center gap-1.5 mx-1 px-2.5 py-0.5 rounded-md bg-light-primary/10 hover:bg-light-primary/18 text-light-primary border border-light-primary/25 font-label text-label-md no-underline align-baseline transition-colors duration-state-change"
      >
        <span className="material-symbols-outlined text-[15px] leading-none" aria-hidden="true">
          {meta.icon}
        </span>
        <span>{displayLabel}</span>
        {meta.host && (
          <span className="text-label-sm text-light-on-surface-variant/80 font-normal">
            · {meta.host}
          </span>
        )}
        <span className="material-symbols-outlined text-[14px] leading-none opacity-75" aria-hidden="true">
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

function parseSafeInlineStyle(el: Element): React.CSSProperties {
  const style: React.CSSProperties = {};
  const tag = el.tagName.toLowerCase();
  const rawStyle = el.getAttribute('style') || '';

  // Map safe legacy HTML email presentation attributes first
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

  if (rawStyle) {
    for (const decl of rawStyle.split(';')) {
      const colonIdx = decl.indexOf(':');
      if (colonIdx <= 0) continue;
      const prop = decl.slice(0, colonIdx).trim().toLowerCase();
      const val = sanitizeCssValue(decl.slice(colonIdx + 1));
      if (!val) continue;

      switch (prop) {
        case 'color':
          style.color = val;
          break;
        case 'background-color':
          style.backgroundColor = val;
          break;
        case 'background':
          // Allow solid colors only (never url() gradients/images)
          if (/^(?:#[0-9a-f]{3,8}|rgb\([^)]+\)|rgba\([^)]+\)|hsl\([^)]+\)|[a-z]{3,20})$/i.test(val)) {
            style.backgroundColor = val;
          }
          break;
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
          style.padding = val;
          break;
        case 'padding-top':
          style.paddingTop = val;
          break;
        case 'padding-right':
          style.paddingRight = val;
          break;
        case 'padding-bottom':
          style.paddingBottom = val;
          break;
        case 'padding-left':
          style.paddingLeft = val;
          break;
        case 'margin':
          style.margin = val;
          break;
        case 'margin-top':
          style.marginTop = val;
          break;
        case 'margin-right':
          style.marginRight = val;
          break;
        case 'margin-bottom':
          style.marginBottom = val;
          break;
        case 'margin-left':
          style.marginLeft = val;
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
          if (el.tagName.toLowerCase() !== 'img') {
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

  const mergedStyle: React.CSSProperties = {
    ...style,
    maxWidth: '100%',
    height: 'auto',
  };
  if (widthAttr && widthAttr > 2 && !mergedStyle.width) {
    mergedStyle.width = `${widthAttr}px`;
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
  highlightTerms?: string[]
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
    const style = parseSafeInlineStyle(el);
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

  const style = parseSafeInlineStyle(el);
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
      highlightTerms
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
    if (!isSafeExternalUrl(href)) {
      return (
        <span key={keyPrefix} style={style}>
          {children}
        </span>
      );
    }

    const rawText = (el.textContent || '').trim();
    const hasChildImg = Boolean(el.querySelector('img'));
    const hasButtonBg = Boolean(style.backgroundColor);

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
      ? 'inline-block no-underline hover:opacity-90 transition-opacity'
      : hasChildImg
      ? 'inline-block no-underline'
      : 'text-light-primary underline decoration-light-primary/40 hover:decoration-light-primary break-words';

    return (
      <a
        key={keyPrefix}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title={href}
        style={style}
        className={linkClass}
      >
        {children.length > 0 ? children : href}
      </a>
    );
  }

  if (tag === 'table') {
    const hasCustomHorizontalMargin = hasExplicitSideMargin(style);
    const shouldAutoCenterTable =
      !hasCustomHorizontalMargin &&
      explicitAlignAttr !== 'left' &&
      explicitAlignAttr !== 'right' &&
      (explicitAlignAttr === 'center' ||
        parentAlign === 'center' ||
        (tableDepth <= 1 && parentAlign !== 'left' && parentAlign !== 'right'));

    let resolvedTableStyle: React.CSSProperties = style;
    if (shouldAutoCenterTable) {
      resolvedTableStyle = applyHorizontalAlignMargin(style, 'center');
    } else if (!hasCustomHorizontalMargin && (explicitAlignAttr === 'left' || explicitAlignAttr === 'right')) {
      resolvedTableStyle = applyHorizontalAlignMargin(style, explicitAlignAttr);
    }

    const tableStyle: React.CSSProperties = {
      ...resolvedTableStyle,
      maxWidth: '100%',
      borderCollapse: 'collapse',
    };
    return (
      <div key={keyPrefix} className="w-full max-w-full overflow-x-auto my-1">
        <table style={tableStyle} className="max-w-full">
          {children}
        </table>
      </div>
    );
  }

  if (tag === 'td' || tag === 'th') {
    const colSpan = Number(el.getAttribute('colspan'));
    const rowSpan = Number(el.getAttribute('rowspan'));
    const cellProps: React.TdHTMLAttributes<HTMLTableCellElement> & React.Attributes = {
      key: keyPrefix,
      style,
      colSpan: Number.isInteger(colSpan) && colSpan > 1 && colSpan <= 20 ? colSpan : undefined,
      rowSpan: Number.isInteger(rowSpan) && rowSpan > 1 && rowSpan <= 50 ? rowSpan : undefined,
    };
    return React.createElement(tag, cellProps, ...children);
  }

  if (tag === 'blockquote') {
    return (
      <blockquote
        key={keyPrefix}
        style={style}
        className="border-l-2 border-light-outline-variant/60 pl-3.5 my-2 text-light-on-surface-variant"
      >
        {children}
      </blockquote>
    );
  }

  if (tag === 'pre') {
    return (
      <pre
        key={keyPrefix}
        style={style}
        className="my-2 p-3 rounded-lg bg-light-surface-container-low font-mono text-mono-sm overflow-x-auto whitespace-pre-wrap break-words"
      >
        {children}
      </pre>
    );
  }

  if (tag === 'ul') {
    return (
      <ul key={keyPrefix} style={style} className="list-disc pl-5 my-2 space-y-1">
        {children}
      </ul>
    );
  }

  if (tag === 'ol') {
    return (
      <ol key={keyPrefix} style={style} className="list-decimal pl-5 my-2 space-y-1">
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
    if (style.width && !style.maxWidth) {
      style.maxWidth = '100%';
    }
    const hasConstrainedWidth =
      (style.width && style.width !== '100%' && style.width !== 'auto') ||
      (style.maxWidth && style.maxWidth !== '100%' && style.maxWidth !== 'none');
    const hasCustomHorizontalMargin = hasExplicitSideMargin(style);
    let divStyle = style;
    if (
      hasConstrainedWidth &&
      !hasCustomHorizontalMargin &&
      explicitAlignAttr !== 'left' &&
      explicitAlignAttr !== 'right' &&
      (parentAlign === 'center' ||
        explicitAlignAttr === 'center' ||
        (tableDepth === 0 && depth <= 2 && parentAlign !== 'left' && parentAlign !== 'right'))
    ) {
      divStyle = applyHorizontalAlignMargin(style, 'center');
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
      style: Object.keys(style).length > 0 ? style : undefined,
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
  const renderedNodes = useMemo(() => {
    if (!html || !html.trim() || typeof DOMParser === 'undefined') {
      return null;
    }
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(html, 'text/html');
      const out: React.ReactNode[] = [];
      doc.body.childNodes.forEach((child, idx) => {
        const node = convertDomNodeToReact(
          child,
          `eh-${idx}`,
          0,
          'none',
          0,
          highlightTerms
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

  if (!renderedNodes) return null;

  return (
    <div className="email-rich-html w-full font-body text-body-md text-light-on-surface leading-relaxed break-words overflow-x-auto max-w-full">
      {renderedNodes}
    </div>
  );
};
